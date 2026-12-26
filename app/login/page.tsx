'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import AuthFrame from '@/components/auth-frame';
import { LoadingNotice } from '@/components/brand-loading';
import { btnPrimary, inputCls, labelCls } from '@/components/ui';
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
  const [showPassword, setShowPassword] = useState(false);
  const emailId = useId();
  const passwordId = useId();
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
        <p className="mb-4 rounded-lg border border-amber-500/70 bg-amber-950 px-3 py-2 text-sm text-amber-100">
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
                    <span className="block truncate text-xs text-neutral-300">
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
          <p className="mt-4 text-sm text-neutral-300">
            Perfil atual: <strong className="text-neutral-100">{currentUser.full_name}</strong>.{' '}
            <Link href={destino} className="font-bold text-calango hover:underline">Continuar</Link>
          </p>
        )}
        <button
          type="button"
          onClick={resetDemo}
          className="mt-5 min-h-10 text-xs font-semibold text-neutral-300 underline-offset-2 hover:text-calango hover:underline"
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
        {/* OR6: erro associado ao campo (aria-describedby/aria-invalid),
            mostrar senha e contraste AA sobre o cartão escuro. */}
        <div>
          <label htmlFor={emailId} className={labelCls}>E-mail</label>
          <input
            id={emailId} type="email" autoComplete="email" className={inputCls}
            aria-invalid={Boolean(form.formState.errors.email)}
            aria-describedby={form.formState.errors.email ? `${emailId}-erro` : undefined}
            {...form.register('email')}
          />
          {form.formState.errors.email && (
            <span id={`${emailId}-erro`} role="alert" className="mt-1 block text-xs font-semibold text-red-300">{form.formState.errors.email.message}</span>
          )}
        </div>
        <div>
          <label htmlFor={passwordId} className={labelCls}>Senha</label>
          <div className="relative">
            <input
              id={passwordId}
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              className={`${inputCls} pr-11`}
              aria-invalid={Boolean(form.formState.errors.password)}
              aria-describedby={form.formState.errors.password ? `${passwordId}-erro` : undefined}
              {...form.register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-pressed={showPassword}
              aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-neutral-600 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-white"
            >
              {showPassword ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
            </button>
          </div>
          {form.formState.errors.password && (
            <span id={`${passwordId}-erro`} role="alert" className="mt-1 block text-xs font-semibold text-red-300">{form.formState.errors.password.message}</span>
          )}
        </div>
        {error && <p className="rounded-lg border border-red-500/50 bg-red-950 px-3 py-2 text-sm text-red-100" role="alert">{error}</p>}
        <button type="submit" disabled={submitting} className={`${btnPrimary} w-full justify-center`}>
          {submitting ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
      <div className="mt-5 flex flex-wrap justify-between gap-2 text-sm">
        <Link href="/recuperar-senha" className="font-semibold text-calango hover:underline">Esqueci minha senha</Link>
        <Link href={`/cadastro?next=${encodeURIComponent(destino)}`} className="font-semibold text-calango hover:underline">Solicitar cadastro</Link>
      </div>
      <p className="mt-4 text-xs leading-relaxed text-neutral-300">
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
