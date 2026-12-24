// Guarda das rotas /api/cali/* (servidor).
// - Com Supabase configurado: exige sessão + has_permission no banco
//   (a mesma função das políticas RLS). Esconder botão não é barreira.
// - Em modo demonstração (sem Supabase) não há sessão de servidor: o
//   provedor só é usado se a administração ligar explicitamente
//   CALI_ALLOW_DEMO_PROVIDER=true, para uma implantação demo não queimar
//   cota sem autenticação. Sem isso, o CalangoGPT fica no modo local declarado.

import { NextResponse } from 'next/server';
import { serverRateLimit } from './cali-server';
import { getSupabaseServerClient } from './supabase/server';
import type { Permission } from './types';

export async function guardCaliRoute(
  request: Request, permission: Permission, perMinute = 20,
): Promise<{ ok: true; actorKey: string } | { ok: false; response: NextResponse }> {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || 'local';
  const supabase = await getSupabaseServerClient();
  let actorKey = `demo:${ip}`;
  if (supabase) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'Sessão necessária.' }, { status: 401 }),
      };
    }
    const { data: allowed, error } = await supabase.rpc('has_permission', {
      p_permission: permission,
    });
    if (error || !allowed) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: `Sem ${permission}.` }, { status: 403 }),
      };
    }
    actorKey = `user:${user.id}`;
  } else if (process.env.CALI_ALLOW_DEMO_PROVIDER !== 'true') {
    return {
      ok: false,
      response: NextResponse.json({
        error: 'Modo demonstração sem sessão de servidor: provedor '
          + 'desligado até CALI_ALLOW_DEMO_PROVIDER=true ou Supabase '
          + 'configurado. O CalangoGPT segue em modo local.',
        mode: 'local',
      }, { status: 403 }),
    };
  }
  if (!serverRateLimit(actorKey, perMinute)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Limite de requisições por minuto atingido.' },
        { status: 429 }),
    };
  }
  return { ok: true, actorKey };
}
