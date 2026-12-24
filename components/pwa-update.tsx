'use client';

// Registro do service worker + aviso de versão nova (Fase 10).
//
// O SW novo fica em "waiting" (lib/pwa.ts não chama skipWaiting na
// instalação). Quando ele aparece e já há um SW controlando a página,
// mostramos o aviso; a troca — e o recarregar — só acontecem se a
// pessoa clicar em "Recarregar agora". Nada recarrega sozinho no meio
// de um formulário. "Depois" dispensa o aviso nesta sessão.
// Checagem de atualização: ao abrir, a cada hora e ao voltar para a
// aba (com respiro de 5 min entre checagens).

import { useEffect, useRef, useState } from 'react';
import { shouldOfferUpdate } from '@/lib/pwa';

const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const MIN_CHECK_GAP_MS = 5 * 60 * 1000;

export function PwaUpdate() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [applying, setApplying] = useState(false);
  const reloadArmedRef = useRef(false);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let registration: ServiceWorkerRegistration | null = null;
    let lastCheck = 0;
    let disposed = false;

    const offer = (worker: ServiceWorker | null) => {
      if (disposed || !worker) return;
      if (shouldOfferUpdate({
        hasWaitingWorker: true,
        hasController: Boolean(navigator.serviceWorker.controller),
        dismissed: false,
      })) {
        setWaiting(worker);
      }
    };

    const checkForUpdate = () => {
      const now = Date.now();
      if (!registration || now - lastCheck < MIN_CHECK_GAP_MS) return;
      lastCheck = now;
      void registration.update().catch(() => { /* offline: tenta depois */ });
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkForUpdate();
    };
    const onControllerChange = () => {
      // Só recarrega se foi a pessoa que pediu (botão do aviso).
      if (reloadArmedRef.current) window.location.reload();
    };

    navigator.serviceWorker.addEventListener(
      'controllerchange', onControllerChange);
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(checkForUpdate, CHECK_INTERVAL_MS);

    void navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        if (disposed) return;
        registration = reg;
        offer(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed') offer(reg.waiting ?? installing);
          });
        });
        lastCheck = Date.now();
      })
      .catch(() => { /* sem SW o app segue normal, só sem aviso/cache */ });

    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      navigator.serviceWorker.removeEventListener(
        'controllerchange', onControllerChange);
    };
  }, []);

  if (!waiting || dismissed) return null;

  const apply = () => {
    setApplying(true);
    reloadArmedRef.current = true;
    waiting.postMessage({ type: 'SKIP_WAITING' });
    // Se o controllerchange não vier (SW já ativo), recarrega mesmo
    // assim — foi clique explícito da pessoa.
    window.setTimeout(() => window.location.reload(), 1500);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 bottom-20 z-[95] mx-auto flex max-w-md flex-wrap items-center gap-2 rounded-xl border border-calango/60 bg-carbon-900 px-4 py-3 text-sm text-neutral-100 shadow-2xl lg:bottom-4"
    >
      <p className="min-w-0 flex-1 break-words leading-snug">
        <strong className="font-bold text-calango">Nova versão do Calangoverso.</strong>{' '}
        Recarregue quando terminar o que está fazendo — nada recarrega sozinho.
      </p>
      <button
        type="button"
        onClick={apply}
        disabled={applying}
        className="inline-flex min-h-10 shrink-0 items-center rounded-lg bg-calango px-3 py-1.5 font-bold text-black hover:brightness-110 disabled:opacity-60"
      >
        {applying ? 'Recarregando…' : 'Recarregar agora'}
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        disabled={applying}
        className="inline-flex min-h-10 shrink-0 items-center rounded-lg border border-carbon-600 px-3 py-1.5 font-semibold text-neutral-200 hover:bg-carbon-800 disabled:opacity-60"
      >
        Depois
      </button>
    </div>
  );
}
