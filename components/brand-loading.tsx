import Image from 'next/image';

/**
 * Padrão único de espera da CalangoTec: logotipo real da equipe
 * (public/logo-calangotec-baja.png, amarelo sobre preto), aviso
 * "carregando" estilizado na identidade e barra indeterminada.
 * Três tamanhos, sem transformar espera curta em tela cheia:
 * - BrandLoadingScreen: abertura do app (shell), logotipo protagonista.
 * - BrandLoading: painel de aba/módulo e de dados do hub.
 * - LoadingNotice: espera curta dentro de um cartão, logo em selo.
 * Animação leve em app/globals.css, desligada com
 * prefers-reduced-motion. Leitor de tela ouve o aviso uma vez
 * (role=status); pontos e barra são decorativos.
 */

function LoadingDots() {
  return (
    <span aria-hidden className="inline-flex items-baseline gap-0.5">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="brand-loading-dot inline-block h-1.5 w-1.5 rounded-full bg-calango"
          style={{ animationDelay: `${i * 0.18}s` }}
        />
      ))}
    </span>
  );
}

function LoadingBar({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={`h-1.5 overflow-hidden rounded-full bg-white/10 ${className}`}
    >
      <div className="brand-loading-bar-segment h-full w-1/3 rounded-full bg-calango shadow-[0_0_12px_rgba(255,204,0,0.55)]" />
    </div>
  );
}

export function BrandLoadingScreen() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="relative flex min-h-dvh flex-col overflow-hidden bg-carbon-950 text-neutral-100"
    >
      <div className="hazard-stripe h-2 shrink-0" aria-hidden />
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-96 w-96 max-w-[90vw] -translate-x-1/2 -translate-y-1/2 rounded-full bg-calango/10 blur-3xl"
      />
      <main className="relative flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
        <Image
          src="/logo-calangotec-baja.png"
          alt="Logo oficial da CalangoTec Baja"
          width={280}
          height={257}
          priority
          className="brand-loading-logo h-36 w-auto sm:h-44"
        />
        <p className="mt-5 whitespace-nowrap font-title text-[clamp(2rem,10vw,3rem)] leading-none">
          Calango<span className="text-calango">verso</span>
        </p>
        <p className="mt-2 max-w-md break-words font-display text-base font-semibold uppercase tracking-widest text-neutral-400">
          Toda equipe tem uma história. A nossa tem um verso.
        </p>
        <p className="mt-10 flex items-center gap-2.5 font-display text-2xl font-bold uppercase tracking-[0.35em] text-calango">
          <span className="sr-only">Carregando o Calangoverso</span>
          <span aria-hidden>Carregando</span>
          <LoadingDots />
        </p>
        <LoadingBar className="mt-4 w-64 max-w-full" />
      </main>
      <div className="hazard-stripe h-2 shrink-0" aria-hidden />
    </div>
  );
}

export function BrandLoading({
  label, className = '',
}: {
  label: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`relative flex min-h-48 flex-col items-center justify-center gap-3 overflow-hidden rounded-xl border border-carbon-700 bg-carbon-950 px-4 py-8 text-center ${className}`}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-48 w-48 -translate-x-1/2 -translate-y-1/2 rounded-full bg-calango/10 blur-3xl"
      />
      <Image
        src="/logo-calangotec-baja.png"
        alt=""
        aria-hidden
        width={120}
        height={110}
        className="brand-loading-logo relative h-16 w-auto"
      />
      <p className="relative flex max-w-full flex-wrap items-center justify-center gap-2 break-words font-display text-lg font-bold uppercase tracking-[0.25em] text-calango">
        <span>Carregando {label}</span>
        <LoadingDots />
      </p>
      <LoadingBar className="relative w-48 max-w-full" />
    </div>
  );
}

export function LoadingNotice({ message }: { message: string }) {
  return (
    <p
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex items-center gap-2.5 text-sm font-semibold text-neutral-700 dark:text-neutral-300"
    >
      <span
        aria-hidden
        className="inline-flex shrink-0 items-center rounded-md border border-carbon-700 bg-carbon-950 px-1.5 py-1"
      >
        <Image
          src="/logo-calangotec-baja.png"
          alt=""
          aria-hidden
          width={28}
          height={26}
          className="h-5 w-auto"
        />
      </span>
      <span className="min-w-0 break-words">{message}</span>
      <LoadingDots />
    </p>
  );
}
