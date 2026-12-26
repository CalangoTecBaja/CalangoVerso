'use client';

import Image from 'next/image';
import type { ReactNode } from 'react';
import { useHub } from '@/lib/store';

export default function AuthFrame({ title, children }: { title: string; children: ReactNode }) {
  const { mode } = useHub();
  return (
    <div className="min-h-dvh bg-carbon-950 text-neutral-100">
      <div className="hazard-stripe h-2" aria-hidden />
      {mode === 'demo' && (
        <div className="border-b border-amber-500/60 bg-amber-950 px-4 py-1.5 text-center text-xs font-bold text-amber-100" role="status">
          MODO DEMONSTRAÇÃO: dados fictícios [DEMO] neste navegador.
        </div>
      )}
      <main className="mx-auto flex min-h-[calc(100dvh-8px)] w-full max-w-5xl flex-col items-center justify-center gap-8 px-4 py-10 lg:flex-row lg:gap-14">
        <section className="max-w-md text-center lg:text-left">
          <Image
            src="/logo-calangotec-baja.png"
            alt="Logo oficial da CalangoTec Baja"
            width={180}
            height={165}
            priority
            className="mx-auto h-32 w-auto lg:mx-0"
          />
          <h1 className="mt-4 whitespace-nowrap font-title text-[clamp(2.25rem,12vw,3rem)] leading-none">
            Calango<span className="text-calango">verso</span>
          </h1>
          <p className="mt-2 font-display text-xl font-semibold uppercase tracking-widest text-calango">
            Toda equipe tem uma história. A nossa tem um verso.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-neutral-300">
            Plataforma privada da CalangoTec Baja (Baja SAE, SENAI CIMATEC), desde 2017.
          </p>
          <Image
            src="/mascote-calangotec.png"
            alt="Mascote oficial da CalangoTec"
            width={160}
            height={240}
            sizes="112px"
            className="mx-auto mt-6 hidden h-52 w-auto rounded-2xl border border-carbon-700 object-cover lg:block"
          />
        </section>
        <section className="w-full max-w-md rounded-2xl border border-carbon-700 bg-carbon-850 p-6 shadow-2xl">
          <h2 className="mb-4 font-title text-[clamp(1.75rem,9vw,2.25rem)] leading-tight">{title}</h2>
          {children}
        </section>
      </main>
    </div>
  );
}
