'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import AuthFrame from '@/components/auth-frame';
import { btnPrimary, Field, inputCls } from '@/components/ui';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useHub } from '@/lib/store';

const schema = z.object({
  full_name: z.string().min(3, 'Informe seu nome completo.'),
  email: z.string().email('Informe um e-mail válido.'),
  password: z.string().min(8, 'Use ao menos 8 caracteres.'),
  confirm_password: z.string().min(1, 'Digite a senha novamente.'),
}).refine((values) => values.password === values.confirm_password, {
  message: 'As senhas não conferem.',
  path: ['confirm_password'],
});
type FormValues = z.infer<typeof schema>;

export default function CadastroPage() {
  const { mode } = useHub();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const form = useForm<FormValues>({ resolver: zodResolver(schema) });

  if (mode === 'demo') {
    return (
      <AuthFrame title="Cadastro">
        <p className="text-sm text-neutral-300">
          Sem cadastro real no demo: use um perfil fictício na entrada.
        </p>
        <Link href="/login" className={`${btnPrimary} mt-5`}>Ir para a entrada demo</Link>
      </AuthFrame>
    );
  }

  const onSubmit = async (values: FormValues) => {
    setSubmitting(true);
    setError(null);
    setMessage(null);
    const supabase = getSupabaseBrowserClient()!;
    const { error: err } = await supabase.auth.signUp({
      email: values.email,
      password: values.password,
      options: {
        data: { full_name: values.full_name },
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    setSubmitting(false);
    if (err) {
      setError(`Não foi possível cadastrar: ${err.message}`);
      return;
    }
    setMessage(
      'Cadastro recebido. Confirme o e-mail, se pedido, e aguarde aprovação: sem acesso até lá.',
    );
    form.reset();
  };

  return (
    <AuthFrame title="Solicitar cadastro">
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Field label="Nome completo">
          <input autoComplete="name" className={inputCls} {...form.register('full_name')} />
          {form.formState.errors.full_name && (
            <span className="mt-1 block text-xs text-red-400">{form.formState.errors.full_name.message}</span>
          )}
        </Field>
        <Field label="E-mail">
          <input type="email" autoComplete="email" className={inputCls} {...form.register('email')} />
          {form.formState.errors.email && (
            <span className="mt-1 block text-xs text-red-400">{form.formState.errors.email.message}</span>
          )}
        </Field>
        <Field label="Senha">
          <input type="password" autoComplete="new-password" className={inputCls} {...form.register('password')} />
          {form.formState.errors.password && (
            <span className="mt-1 block text-xs text-red-400">{form.formState.errors.password.message}</span>
          )}
        </Field>
        <Field label="Confirmar senha">
          <input type="password" autoComplete="new-password" className={inputCls} {...form.register('confirm_password')} />
          {form.formState.errors.confirm_password && (
            <span className="mt-1 block text-xs text-red-400" role="alert">{form.formState.errors.confirm_password.message}</span>
          )}
        </Field>
        {error && <p className="rounded-lg border border-red-500/50 bg-red-950 px-3 py-2 text-sm text-red-100" role="alert">{error}</p>}
        {message && <p className="rounded-lg border border-emerald-500/50 bg-emerald-950 px-3 py-2 text-sm text-emerald-100" role="status">{message}</p>}
        <button type="submit" disabled={submitting} className={`${btnPrimary} w-full justify-center`}>
          {submitting ? 'Enviando…' : 'Solicitar cadastro'}
        </button>
      </form>
      <p className="mt-5 text-sm">
        Já tem conta? <Link href="/login" className="font-semibold text-calango hover:underline">Entrar</Link>
      </p>
    </AuthFrame>
  );
}
