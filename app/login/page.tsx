'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import AuthFrame from '@/components/auth-frame';
import { LoadingNotice } from '@/components/brand-loading';
import { btnPrimary, Field, inputCls } from '@/components/ui';
import {
  getSupabaseBrowserClient, SUPABASE_CONFIG_ERROR,
} from '@/lib/supabase/client';
import { useHub } from '@/lib/store';
import { memberRoleSummary } from '@/lib/hierarquia';
import { safeInternalNext } from '@/lib/safe-next';

const schema = z.object({
  email: z.string().email('Informe um e-mail válido.'),
  password: z.string().min(6, 'A senha tem ao menos 6 caracteres.'),
});
type FormValues = z.infer<typeof schema>;

function LoginInner() {
  const { mode, data, loading, currentUser, selectDemoProfile, resetDemo } = useHub();
  const router = useRouter();
  const searchParams = useSearchParams();
  // Link profundo preservado após entrar; destino externo ou inválido
  // cai na rota interna segura (validador único, lib/safe-next.ts).
  const destino = safeInternalNext(searchParams.get('next'));
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const form = useForm<FormValues>({ resolver: zodResolver(schema) });

  // Produção sem Supabase (0018): indisponibilidade explícita, sem demo.
  if (SUPABASE_CONFIG_ERROR) {
    return (
      <AuthFrame title="Indisponível">
        <p className="rounded-lg border border-red-500/50 bg-red-950 px-3 py-2 text-sm text-red-100" role="alert">
          {SUPABASE_CONFIG_ERROR}
        </p>
      </AuthFrame>
    );
  }

  if (mode === 'demo') {
    return (
      <AuthFrame title="Entrar (demonstração)">
        <p className="mb-4 rounded-lg border border-calango/50 bg-calango/10 px-3 py-2 text-sm text-calango-light">
          <strong>Não é login real</strong>: escolha um perfil [DEMO] para testar cada cargo.
        </p>
        {loading ? (
          <LoadingNotice message="Carregando perfis" />
        ) : (
          <ul className="space-y-2">
            {data.members.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => { selectDemoProfile(m.id); router.push(destino); }}
                  className="flex w-full items-center gap-3 rounded-xl border border-carbon-700 bg-carbon-900 px-3 py-2.5 text-left transition hover:border-calango"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-calango font-display text-base font-bold text-black">
                    {m.full_name.slice(0, 1)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">{m.full_name}</span>
                    <span className="block truncate text-xs text-neutral-400">
                      {m.status === 'pendente'
                        ? 'Cadastro pendente, sem acesso até aprovação'
                        : m.status === 'arquivado'
                          ? 'Arquivado, sem acesso'
                          : memberRoleSummary(m) || 'Sem cargo'}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {currentUser && (
          <p className="mt-4 text-sm text-neutral-400">
            Perfil atual: <strong className="text-neutral-100">{currentUser.full_name}</strong>.{' '}
            <Link href={destino} className="font-bold text-calango hover:underline">Continuar</Link>
          </p>
        )}
        <button
          type="button"
          onClick={resetDemo}
          className="mt-5 text-xs font-semibold text-neutral-400 underline-offset-2 hover:text-calango hover:underline"
        >
          Restaurar dados de demonstração
        </button>
      </AuthFrame>
    );
  }

  const onSubmit = async (values: FormValues) => {
    setSubmitting(true);
    setError(null);
    const supabase = getSupabaseBrowserClient()!;
    const { error: err } = await supabase.auth.signInWithPassword(values);
    setSubmitting(false);
    if (err) {
      setError('Não foi possível entrar. Confira e-mail e senha.');
      return;
    }
    router.push(destino);
    router.refresh();
  };

  return (
    <AuthFrame title="Entrar">
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Field label="E-mail">
          <input type="email" autoComplete="email" className={inputCls} {...form.register('email')} />
          {form.formState.errors.email && (
            <span className="mt-1 block text-xs text-red-400">{form.formState.errors.email.message}</span>
          )}
        </Field>
        <Field label="Senha">
          <input type="password" autoComplete="current-password" className={inputCls} {...form.register('password')} />
          {form.formState.errors.password && (
            <span className="mt-1 block text-xs text-red-400">{form.formState.errors.password.message}</span>
          )}
        </Field>
        {error && <p className="rounded-lg border border-red-500/50 bg-red-950 px-3 py-2 text-sm text-red-100" role="alert">{error}</p>}
        <button type="submit" disabled={submitting} className={`${btnPrimary} w-full justify-center`}>
          {submitting ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
      <div className="mt-5 flex flex-wrap justify-between gap-2 text-sm">
        <Link href="/recuperar-senha" className="font-semibold text-calango hover:underline">Esqueci minha senha</Link>
        <Link href={`/cadastro?next=${encodeURIComponent(destino)}`} className="font-semibold text-calango hover:underline">Solicitar cadastro</Link>
      </div>
      <p className="mt-4 text-xs text-neutral-400">
        Acesso restrito. Cadastro novo só entra após aprovação da Capitania ou da Vice-capitania.
      </p>
    </AuthFrame>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  );
}
