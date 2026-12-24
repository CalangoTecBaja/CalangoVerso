import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Sem URL/chave públicas o app roda em modo demonstração isolado. */
export const IS_DEMO_MODE = !SUPABASE_URL || !SUPABASE_ANON_KEY;

let cached: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (IS_DEMO_MODE) return null;
  if (!cached) cached = createBrowserClient(SUPABASE_URL!, SUPABASE_ANON_KEY!);
  return cached;
}
