// Guarda das rotas /api/cali/* (servidor) — fronteira de confiança P0 §4+§6.
//
// - Com Supabase configurado: exige sessão e devolve userId + cliente
//   Supabase ESCOPADO AO USUÁRIO (anon key + cookies da sessão). Toda
//   leitura/escrita das rotas usa esse cliente: a RLS de quem pergunta é
//   a barreira. Service role nunca é usada para dado do CalangoGPT.
// - Permissões são verificadas no banco (has_permission, a mesma função
//   das políticas RLS), não na matriz da UI.
// - Rate limit persistente via RPC public.cali_consume_rate_limit
//   (migration 0018): chamada com o cliente do usuário, por rota. Se a
//   RPC não existir/falhar, cai para o limite em memória por rota+usuário
//   e declara o modo (rateLimitMode + header nas rotas) — nunca bucket
//   compartilhado, nunca sem limite.
// - Modo demonstração (sem Supabase, sem sessão de servidor): fail-closed.
//   Provedor só com CALI_ALLOW_DEMO_PROVIDER=true. Mesmo com a flag, as
//   rotas que queimam cota sem identidade (test, external-search,
//   embeddings, actions/confirm) exigem CALI_DEMO_PROVIDER_SECRET
//   configurado e o header x-cali-demo-secret correspondente — o
//   navegador demo não conhece o segredo, então na prática elas ficam
//   desligadas sem autenticação (declarado na resposta). O chat demo com
//   a flag segue funcionando (comportamento documentado), com rate limit
//   por IP+rota; se o segredo estiver configurado, o chat também o exige.

import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { serverRateLimit } from './cali-server';
import { getSupabaseServerClient } from './supabase/server';
import type { Permission } from './types';

export interface CaliGuardOk {
  ok: true;
  /** auth.uid() quando há sessão; null só no demo autorizado. */
  userId: string | null;
  /** Cliente escopado ao usuário (RLS dele). Null só no demo. */
  supabase: SupabaseClient | null;
  demo: boolean;
  actorKey: string;
  rateLimitMode: 'rpc' | 'memoria';
  /** has_permission no banco (com cache por requisição). No demo, false:
   *  sem identidade não há permissão a conceder. */
  hasPermission: (permission: Permission) => Promise<boolean>;
}

export type CaliGuardResult =
  | CaliGuardOk
  | { ok: false; response: NextResponse };

export interface CaliGuardOptions {
  /** Nome estável da rota p/ rate limit/auditoria (ex.: 'chat'). */
  route: string;
  /** Permissões exigidas (todas). Vazio = só sessão (status). */
  permissions?: Permission[];
  perMinute?: number;
  /** Rota que queima cota/age sem identidade no demo: exige segredo. */
  demoRequiresSecret?: boolean;
}

function jsonError(error: string, status: number, extra?: object) {
  return NextResponse.json({ error, ...extra }, { status });
}

function demoSecretOk(request: Request): boolean {
  const secret = process.env.CALI_DEMO_PROVIDER_SECRET?.trim();
  if (!secret) return false;
  const given = request.headers.get('x-cali-demo-secret') ?? '';
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function guardCaliRoute(
  request: Request, options: CaliGuardOptions,
): Promise<CaliGuardResult> {
  const perMinute = options.perMinute ?? 20;
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || 'local';
  const supabase = await getSupabaseServerClient();

  if (!supabase) {
    // Demo sem sessão de servidor: fail-closed.
    if (process.env.CALI_ALLOW_DEMO_PROVIDER !== 'true') {
      return {
        ok: false,
        response: jsonError(
          'Modo demonstração sem sessão de servidor: provedor desligado '
          + 'até CALI_ALLOW_DEMO_PROVIDER=true ou Supabase configurado. '
          + 'O CalangoGPT segue em modo local.', 403, { mode: 'local' }),
      };
    }
    const secretConfigured = Boolean(
      process.env.CALI_DEMO_PROVIDER_SECRET?.trim());
    if ((options.demoRequiresSecret || secretConfigured)
      && !demoSecretOk(request)) {
      return {
        ok: false,
        response: jsonError(
          'Rota indisponível sem autenticação: no modo demonstração ela '
          + 'exige CALI_DEMO_PROVIDER_SECRET no servidor e o header '
          + 'x-cali-demo-secret. Faça login (Supabase) para usar.', 403,
          { mode: 'local' }),
      };
    }
    const actorKey = `demo:${ip}`;
    if (!serverRateLimit(`${options.route}:${actorKey}`, perMinute)) {
      return {
        ok: false,
        response: jsonError(
          'Limite de requisições por minuto atingido.', 429),
      };
    }
    return {
      ok: true, userId: null, supabase: null, demo: true, actorKey,
      rateLimitMode: 'memoria', hasPermission: async () => false,
    };
  }

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, response: jsonError('Sessão necessária.', 401) };
  }

  const cache = new Map<Permission, boolean>();
  const hasPermission = async (permission: Permission): Promise<boolean> => {
    const cached = cache.get(permission);
    if (cached !== undefined) return cached;
    const { data, error } = await supabase.rpc('has_permission', {
      p_permission: permission,
    });
    const allowed = !error && data === true;
    if (error) {
      console.error(`[cali] has_permission(${permission}) falhou:`, error.message);
    }
    cache.set(permission, allowed);
    return allowed;
  };

  for (const permission of options.permissions ?? []) {
    if (!(await hasPermission(permission))) {
      return {
        ok: false,
        response: jsonError(`Sem ${permission}.`, 403),
      };
    }
  }

  // Rate limit persistente (0018). Erro/ausência da RPC => fallback em
  // memória por rota+usuário, declarado — nunca sem limite.
  let rateLimitMode: 'rpc' | 'memoria' = 'rpc';
  const { data: withinLimit, error: rateError } = await supabase.rpc(
    'cali_consume_rate_limit', {
      p_route: options.route,
      p_limit: perMinute,
      p_window_seconds: 60,
    });
  if (rateError || typeof withinLimit !== 'boolean') {
    rateLimitMode = 'memoria';
    console.warn(
      '[cali] cali_consume_rate_limit indisponível '
      + `(${rateError?.message ?? 'resposta inesperada'}): `
      + 'rate limit em memória por rota+usuário nesta requisição.');
    if (!serverRateLimit(`${options.route}:user:${user.id}`, perMinute)) {
      return {
        ok: false,
        response: jsonError(
          'Limite de requisições por minuto atingido.', 429),
      };
    }
  } else if (!withinLimit) {
    return {
      ok: false,
      response: jsonError(
        'Limite de requisições por minuto atingido.', 429),
    };
  }

  return {
    ok: true, userId: user.id, supabase, demo: false,
    actorKey: `user:${user.id}`, rateLimitMode, hasPermission,
  };
}

/** JSON do corpo com erro 400 consistente (nunca 500 por corpo inválido). */
export async function readJsonBody(
  request: Request,
): Promise<{ ok: true; body: unknown } | { ok: false; response: NextResponse }> {
  try {
    return { ok: true, body: await request.json() };
  } catch {
    return { ok: false, response: jsonError('JSON inválido.', 400) };
  }
}

/** Erro interno genérico: detalhe só no log do servidor. */
export function caliServerError(context: string, err: unknown): NextResponse {
  console.error(`[cali] ${context}:`, err);
  return jsonError(
    'Falha interna do CalangoGPT. Tente de novo; o modo local continua '
    + 'disponível.', 502);
}
