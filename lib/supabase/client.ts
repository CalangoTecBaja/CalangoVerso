import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// Fail-fast (0018): produção sem credenciais Supabase NÃO sobe demo
// público por seleção de perfil. Demo só em dev/local, ou com opt-in
// explícito NEXT_PUBLIC_ALLOW_DEMO=true (ex.: preview de homologação).
// No cliente, VERCEL_ENV não é exposto (só NEXT_PUBLIC_*); o build de
// produção da Vercel tem NODE_ENV=production, que cobre o caso — e o
// middleware repete a trava no servidor lendo VERCEL_ENV direto.
const IS_PRODUCTION_BUILD = process.env.NODE_ENV === 'production'
  || process.env.NEXT_PUBLIC_VERCEL_ENV === 'production';
const DEMO_EXPLICITLY_ALLOWED = process.env.NEXT_PUBLIC_ALLOW_DEMO === 'true';
const HAS_SUPABASE_ENV = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

/** Sem URL/chave públicas (e fora de produção travada): demonstração. */
export const IS_DEMO_MODE = !HAS_SUPABASE_ENV
  && (!IS_PRODUCTION_BUILD || DEMO_EXPLICITLY_ALLOWED);

/** Produção sem Supabase: indisponibilidade explícita, nunca demo. */
export const SUPABASE_CONFIG_ERROR = !HAS_SUPABASE_ENV && !IS_DEMO_MODE
  ? 'Configuração ausente: NEXT_PUBLIC_SUPABASE_URL e '
    + 'NEXT_PUBLIC_SUPABASE_ANON_KEY não definidas neste ambiente de '
    + 'produção. O Calangoverso está indisponível até a configuração '
    + 'ser corrigida (modo demonstração não é servido em produção).'
  : null;

let cached: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (!HAS_SUPABASE_ENV) return null;
  if (!cached) cached = createBrowserClient(SUPABASE_URL!, SUPABASE_ANON_KEY!);
  return cached;
}
