'use client';

import Link from 'next/link';
import { useState } from 'react';
import AuthFrame from '@/components/auth-frame';
import { btnPrimary, Field, inputCls } from '@/components/ui';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useHub } from '@/lib/store';

export default function RecuperarSenhaPage() {
  const { mode } = useHub();
  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (mode === 'demo') {
    return (
      <AuthFrame title="Recuperar senha">
        <p className="text-sm text-neutral-300">
          No modo demonstração não há senha: a entrada é por seleção de perfil fictício.
          Com o Supabase configurado, esta tela envia o e-mail de recuperação e permite
          definir a nova senha pelo link recebido.
        </p>
        <Link href="/login" className={`${btnPrimary} mt-5`}>Voltar à entrada demo</Link>
      </AuthFrame>
    );
  }

  const requestReset = async () => {
    setBusy(true); setError(null); setMessage(null);
    const supabase = getSupabaseBrowserClient()!;
    const { error: err } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/recuperar-senha`,
    });
    setBusy(false);
    if (err) setError(err.message);
    else setMessage('Se o e-mail tiver conta, o link de recuperação foi enviado. Abra o link e defina a nova senha abaixo.');
  };

  const updatePassword = async () => {
    if (newPassword !== confirmPassword) {
      setMessage(null);
      setError('As senhas não conferem. Digite a mesma senha nos dois campos.');
      return;
    }
    setBusy(true); setError(null); setMessage(null);
    const supabase = getSupabaseBrowserClient()!;
    const { error: err } = await supabase.auth.updateUser({ password: newPassword });
    setBusy(false);
    if (err) setError(`Não foi possível trocar a senha (abra esta página pelo link do e-mail): ${err.message}`);
    else setMessage('Senha atualizada. Você já pode entrar com a nova senha.');
  };

  return (
    <AuthFrame title="Recuperar senha">
      <div className="space-y-4">
        <Field label="E-mail da conta">
          <input type="email" autoComplete="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <button type="button" disabled={busy || !email} onClick={requestReset} className={`${btnPrimary} w-full justify-center`}>
          Enviar link de recuperação
        </button>
        <hr className="border-carbon-700" />
        <Field label="Nova senha (após abrir o link do e-mail)">
          <input type="password" autoComplete="new-password" className={inputCls} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
        </Field>
        <Field label="Confirmar nova senha">
          <input type="password" autoComplete="new-password" className={inputCls} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
          {confirmPassword && newPassword !== confirmPassword && (
            <span className="mt-1 block text-xs text-red-400" role="alert">As senhas não conferem. Digite a mesma senha nos dois campos.</span>
          )}
        </Field>
        <button type="button" disabled={busy || newPassword.length < 8 || !confirmPassword} onClick={updatePassword} className={`${btnPrimary} w-full justify-center`}>
          Definir nova senha
        </button>
        {error && <p className="rounded-lg border border-red-500/50 bg-red-950 px-3 py-2 text-sm text-red-100" role="alert">{error}</p>}
        {message && <p className="rounded-lg border border-emerald-500/50 bg-emerald-950 px-3 py-2 text-sm text-emerald-100" role="status">{message}</p>}
      </div>
      <p className="mt-5 text-sm">
        Lembrou a senha? <Link href="/login" className="font-semibold text-calango hover:underline">Entrar</Link>
      </p>
    </AuthFrame>
  );
}
