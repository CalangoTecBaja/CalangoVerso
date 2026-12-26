// Destino interno seguro pós-login (OR1): validador único usado pelo
// middleware, pela tela de login, pelo callback de autenticação e pela
// casca quando a sessão cai no cliente. Link profundo interno com query
// é preservado; qualquer destino externo, ambíguo ou que volte para as
// telas públicas de entrada cai na rota interna segura.

export const SAFE_NEXT_FALLBACK = '/inicio?aba=dashboard';

const PUBLIC_ENTRY_PATHS = [
  '/login',
  '/cadastro',
  '/recuperar-senha',
  '/auth/callback',
];

/**
 * Devolve `value` somente se for um caminho interno inequívoco
 * (começa com uma barra, sem esquema, sem host, sem barra invertida,
 * sem caracteres de controle e sem barra codificada que possa ser
 * reinterpretada como separador). Caso contrário, devolve o destino
 * seguro. Query e fragmento internos são preservados.
 */
export function safeInternalNext(
  value: string | null | undefined,
  fallback: string = SAFE_NEXT_FALLBACK,
): string {
  if (!value) return fallback;
  const candidate = value.trim();
  if (!candidate || candidate !== value) return fallback;
  // Controle, espaço e barra invertida: navegadores e proxies tratam
  // alguns desses como separador, o que reabriria o open redirect.
  if (/[\u0000-\u0020\u007f\\]/.test(candidate)) return fallback;
  if (!candidate.startsWith('/') || candidate.startsWith('//')) {
    return fallback;
  }
  let url: URL;
  try {
    url = new URL(candidate, 'http://calangoverso.interno');
  } catch {
    return fallback;
  }
  if (url.origin !== 'http://calangoverso.interno') return fallback;
  const { pathname } = url;
  if (pathname.startsWith('//') || /%(?:2f|5c|00)/i.test(pathname)) {
    return fallback;
  }
  // Raiz e telas públicas de entrada não são destino pós-login:
  // voltar para elas criaria laço ou tela morta.
  if (pathname === '/') return fallback;
  if (PUBLIC_ENTRY_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  )) {
    return fallback;
  }
  return `${pathname}${url.search}${url.hash}`;
}
