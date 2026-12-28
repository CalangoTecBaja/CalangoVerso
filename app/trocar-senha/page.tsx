'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { changeInitialPassword } from '@/app/actions';
import AuthFrame from '@/components/auth-frame';
import { btnGhost, btnPrimary, Field, inputCls } from '@/components/ui';
import { validarNovaSenha } from '@/lib/conta-criada';
import { safeInternalNext } from '@/lib/safe-next';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useHub } from '@/lib/store';

// Primeiro acesso da conta criada por administrador (0069): a senha
// padrão inicial só serve para chegar até aqui. Trocar libera o
// sistema e leva ao perfil para completar a ficha; sair sem trocar
// encerra a sessão sem entrar.
function TrocarSenhaInner() {
  const { mode } = useHub();
  const router = useRouter();
  const searchParams = useSearchParams();
  const destino = safeInternalNext(searchParams.get('next'));
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (mode === 'demo') {
    return (
      <AuthFrame title="Trocar senha">
        <p className="text-sm text-neutral-300">
          Sem senha no demo: a entrada é por perfil fictício.
        </p>
        <Link href="/login" className={`${btnPrimary} mt-5`}>Voltar à entrada demo</Link>
      </AuthFrame>
    );
  }

  const submit = async () => {
    const invalida = validarNovaSenha(newPassword);
    if (invalida) { setError(invalida); return; }
    if (newPassword !== confirmPassword) {
      setError('As senhas não conferem.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await changeInitialPassword(newPassword, confirmPassword);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      // Ficha incompleta declarada: depois da troca, o caminho é o
      // próprio perfil para finalizar o preenchimento.
      const supabase = getSupabaseBrowserClient();
      const { data: { user } } = supabase
        ? await supabase.auth.getUser()
        : { data: { user: null } };
      const perfil = user ? `/equipe/membros/${user.id}` : destino;
      router.push(destino === '/inicio' ? perfil : destino);
      router.refresh();
    } catch {
      setError('Sem conexão com o servidor. Confira sua internet e tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  const sair = async () => {
    setBusy(true);
    const supabase = getSupabaseBrowserClient();
    if (supabase) await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  };

  return (
    <AuthFrame title="Troque sua senha">
      <p className="mb-4 text-sm leading-relaxed text-neutral-300">
        Sua conta foi criada por um administrador com uma senha padrão
        inicial. Para usar o sistema, defina agora uma senha só sua.
        Depois disso, complete sua ficha no perfil: ela nasceu
        incompleta, com os dados que a equipe já tinha.
      </p>
      <div className="space-y-4">
        <Field label="Nova senha">
          <input
            type="password" autoComplete="new-password" className={inputCls}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <span className="mt-1 block text-xs text-neutral-300">
            Ao menos 8 caracteres, diferente da senha padrão inicial.
          </span>
        </Field>
        <Field label="Confirmar nova senha">
          <input
            type="password" autoComplete="new-password" className={inputCls}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
          {confirmPassword && newPassword !== confirmPassword && (
            <span className="mt-1 block text-xs text-red-400" role="alert">
              As senhas não conferem.
            </span>
          )}
        </Field>
        {error && (
          <p className="rounded-lg border border-red-500/50 bg-red-950 px-3 py-2 text-sm text-red-100" role="alert">
            {error}
          </p>
        )}
        <button
          type="button" disabled={busy || !newPassword || !confirmPassword}
          onClick={() => void submit()}
          className={`${btnPrimary} w-full justify-center`}
        >
          {busy ? 'Trocando…' : 'Trocar senha e entrar'}
        </button>
        <button
          type="button" disabled={busy} onClick={() => void sair()}
          className={`${btnGhost} w-full justify-center`}
        >
          Sair sem trocar agora
        </button>
      </div>
    </AuthFrame>
  );
}

export default function TrocarSenhaPage() {
  return (
    <Suspense fallback={null}>
      <TrocarSenhaInner />
    </Suspense>
  );
}
