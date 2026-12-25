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

/**
 * Erro do Supabase Auth traduzido para quem está se cadastrando. A
 * confirmação de e-mail está desligada e não há SMTP próprio: nada
 * aqui promete e-mail de confirmação, e a mensagem crua em inglês
 * nunca chega à tela. Só nome, e-mail e senha são pedidos nesta
 * etapa; dado sensível só depois da aprovação, na ficha do perfil.
 */
function signupErrorMessage(error: { code?: string; message?: string }): string {
  const code = error.code ?? '';
  const raw = (error.message ?? '').toLowerCase();
  if (
    code.includes('rate_limit')
    || raw.includes('rate limit')
    || raw.includes('too many requests')
  ) {
    return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.';
  }
  if (
    code === 'user_already_exists'
    || code === 'email_exists'
    || raw.includes('already registered')
    || raw.includes('already exists')
  ) {
    return 'Este e-mail já tem cadastro. Se aguarda aprovação, é só aguardar a gestão. Se já foi aprovado, entre pela tela de entrada.';
  }
  if (
    code === 'weak_password'
    || raw.includes('password should be')
    || raw.includes('password is too weak')
    || raw.includes('weak password')
  ) {
    return 'Senha fraca ou curta demais. Use uma senha mais forte, com ao menos 8 caracteres.';
  }
  if (
    code === 'email_address_invalid'
    || code === 'validation_failed'
    || raw.includes('invalid email')
    || raw.includes('unable to validate email')
  ) {
    return 'Informe um e-mail válido.';
  }
  if (
    raw.includes('fetch')
    || raw.includes('network')
    || raw.includes('failed to load')
  ) {
    return 'Sem conexão com o servidor. Confira sua internet e tente de novo.';
  }
  return 'Não foi possível enviar o cadastro agora. Tente de novo em alguns minutos. Se persistir, fale com a gestão da equipe.';
}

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
    try {
      const { error: err } = await supabase.auth.signUp({
        email: values.email,
        password: values.password,
        options: { data: { full_name: values.full_name } },
      });
      if (err) {
        setError(signupErrorMessage(err));
        return;
      }
    } catch {
      setError('Sem conexão com o servidor. Confira sua internet e tente de novo.');
      return;
    } finally {
      setSubmitting(false);
    }
    setMessage(
      'Cadastro recebido e em análise. A gestão aprova com cargo e subsistema. Depois da aprovação, entre com este e-mail e senha e complete sua ficha de membro.',
    );
    form.reset();
  };

  return (
    <AuthFrame title="Solicitar cadastro">
      <p className="mb-4 text-sm text-neutral-300">
        O cadastro entra em análise e o perfil só nasce após aprovação da
        gestão. Sem acesso até lá. Depois de aprovado, você completa a
        ficha no seu perfil.
      </p>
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
