import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { safeInternalNext } from './lib/safe-next';

// Em modo demonstração (sem credenciais Supabase) não há sessão de servidor:
// a entrada é por seleção de perfil demo, guardada no cliente e declarada como
// NÃO sendo login real. Com Supabase, o middleware renova a sessão e protege
// as rotas internas; a autorização fina é RLS + server actions.
//
// Fail-fast (0018): produção (VERCEL_ENV=production ou
// NODE_ENV=production) sem credenciais Supabase responde 503 explícito
// — nunca demo público. Demo em build de produção só com opt-in
// NEXT_PUBLIC_ALLOW_DEMO=true (preview de homologação declarado).
const PUBLIC_PATHS = ['/login', '/cadastro', '/recuperar-senha', '/auth/callback'];

export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    const isProduction = process.env.VERCEL_ENV === 'production'
      || process.env.NODE_ENV === 'production';
    if (isProduction && process.env.NEXT_PUBLIC_ALLOW_DEMO !== 'true') {
      return new NextResponse(
        'Calangoverso indisponível: configuração do Supabase ausente '
        + 'neste ambiente de produção (NEXT_PUBLIC_SUPABASE_URL / '
        + 'NEXT_PUBLIC_SUPABASE_ANON_KEY). Modo demonstração não é '
        + 'servido em produção.',
        {
          status: 503,
          headers: {
            'content-type': 'text/plain; charset=utf-8',
            'cache-control': 'no-store',
          },
        },
      );
    }
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet: { name: string; value: string; options: CookieOptions }[]) => {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  const { data: { user } } = await supabase.auth.getUser();
  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!user && !isPublic) {
    // Link profundo inteiro (caminho + query) volta após o login,
    // validado pelo validador único de destino interno.
    const destino = safeInternalNext(`${pathname}${request.nextUrl.search}`);
    const redirect = request.nextUrl.clone();
    redirect.pathname = '/login';
    redirect.search = '';
    redirect.searchParams.set('next', destino);
    return NextResponse.redirect(redirect);
  }
  if (user && (pathname === '/login' || pathname === '/cadastro')) {
    const destino = safeInternalNext(request.nextUrl.searchParams.get('next'));
    const redirect = new URL(destino, request.nextUrl.origin);
    return NextResponse.redirect(redirect);
  }
  // Conta criada por administrador (0069): com a senha padrão inicial
  // ainda vigente, toda rota interna cai na tela de troca. A cerca de
  // verdade é has_permission false no banco; aqui é o caminho da tela.
  // API fica fora do redirect: a permissão negada responde por lá.
  if (user && pathname !== '/trocar-senha' && !pathname.startsWith('/api/')) {
    const { data: mustChange } = await supabase
      .rpc('own_must_change_password');
    if (mustChange) {
      const redirect = request.nextUrl.clone();
      redirect.pathname = '/trocar-senha';
      redirect.search = '';
      const destino = safeInternalNext(`${pathname}${request.nextUrl.search}`);
      if (destino !== '/inicio') redirect.searchParams.set('next', destino);
      return NextResponse.redirect(redirect);
    }
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|icons/|.*\\.(?:png|jpg|jpeg|svg|webp)$).*)'],
};
