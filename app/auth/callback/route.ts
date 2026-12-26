import { NextResponse, type NextRequest } from 'next/server';
import { getSupabaseServerClient } from '@/lib/supabase/server';
import { safeInternalNext } from '@/lib/safe-next';

// Callback de confirmação de e-mail / convite do Supabase Auth:
// troca o código por sessão e manda para o dashboard (perfil pendente vê a
// tela de aguardando aprovação até receber cargo).
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  // Destino validado: `next` externo ou inválido cai na rota segura,
  // nunca vira open redirect a partir do link de confirmação.
  const next = safeInternalNext(searchParams.get('next'));
  const supabase = await getSupabaseServerClient();
  if (code && supabase) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${next}`);
  }
  return NextResponse.redirect(`${origin}/login?erro=confirmacao`);
}
