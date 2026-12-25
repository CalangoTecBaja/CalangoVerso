'use client';

// Mascote companheiro (P3, Fase 9): botão flutuante discreto com o
// mascote oficial (public/mascote-calangotec.png, sem redesenho) que
// abre um painel de dicas contextuais da tela atual — derivadas de
// registros reais e filtradas pela permissão da pessoa em
// lib/mascote.ts. Não é conversa e não duplica o CalangoGPT: fica no
// canto inferior ESQUERDO (o CalangoGPT é o direito, z-40; aqui z-30,
// abaixo dele e do drawer mobile), acima da barra de navegação mobile
// e ao lado da sidebar no desktop. Sem animação própria: só o hover
// do botão, desligado com movimento reduzido (media query global em
// app/globals.css + classes motion-reduce aqui).

import { ArrowRight, X } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  filterTipsByFrequency, mascotBadgeCount, mascoteTips,
} from '@/lib/mascote';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import { MascotePrefsFields, useMascotePrefs } from './mascote-prefs';

export function MascoteCompanheiro({
  sidebarCollapsed = false,
}: {
  /** Desktop: o botão acompanha a largura da sidebar p/ nunca ficar
   *  sobre ela (expandida w-64, recolhida 68px). */
  sidebarCollapsed?: boolean;
}) {
  const {
    mode, data, currentUser, pendingRegistrations, loadedCollections,
  } = useHub();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const aba = searchParams.get('aba');
  const { prefs, prefsLoaded, updatePrefs } = useMascotePrefs(currentUser?.id);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const routeRef = useRef<string | null>(null);

  const screen = useMemo(() => {
    if (!currentUser) return null;
    return mascoteTips({
      data,
      user: currentUser,
      has: (permission) => can(currentUser, permission),
      pathname: pathname ?? '/',
      aba,
      // Mesma contagem da sidebar/dashboard: fila sem perfil no modo
      // real, membros pendentes no demo. Só vira dica com admin.access.
      pendingRegistrationsCount: mode === 'supabase'
        ? pendingRegistrations.length
        : data.members.filter((m) => m.status === 'pendente').length,
      loadedCollections,
    });
  }, [data, currentUser, pathname, aba, mode, pendingRegistrations,
    loadedCollections]);

  // Trocar de tela fecha o painel: a dica é da tela anterior e, no
  // celular, painel aberto cobriria o conteúdo novo.
  useEffect(() => {
    const route = `${pathname ?? ''}?aba=${aba ?? ''}`;
    if (routeRef.current === null) {
      routeRef.current = route;
      return;
    }
    if (routeRef.current !== route) {
      routeRef.current = route;
      setOpen(false);
    }
  }, [pathname, aba]);

  // Abrir leva o foco ao fechar do painel; Esc e clique fora fecham e
  // devolvem o foco ao botão (quem navega por teclado não se perde).
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const close = () => {
      setOpen(false);
      toggleRef.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Modal/drawer aberto por cima: o Esc é dele, não do companheiro.
      if (document.querySelector('[aria-modal="true"]')) return;
      close();
    };
    const onClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  if (!currentUser || currentUser.status !== 'ativo'
    || currentUser.roles.length === 0 || !screen) {
    return null;
  }
  if (!prefsLoaded || !prefs.visible) return null;

  const badge = mascotBadgeCount(screen.tips, prefs.frequency);
  const visibleTips = filterTipsByFrequency(screen.tips, prefs.frequency);
  const hiddenNormalCount = screen.tips.length - visibleTips.length;
  const toggleLabel = open
    ? 'Fechar companheiro do mascote'
    : badge > 0
      ? `Abrir companheiro do mascote — ${badge} ${badge === 1 ? 'dica' : 'dicas'} em ${screen.screenLabel}`
      : 'Abrir companheiro do mascote';

  return (
    <div
      ref={rootRef}
      className={`fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-3 z-30 flex flex-col items-start gap-2 transition-[left] motion-reduce:transition-none lg:bottom-4 ${
        sidebarCollapsed ? 'lg:left-20' : 'lg:left-[17rem]'
      }`}
    >
      {open && (
        <section
          id="mascote-companheiro-painel"
          role="dialog"
          aria-label={`Dicas do mascote em ${screen.screenLabel}`}
          className="max-h-[min(70dvh,560px)] w-[min(92vw,340px)] overflow-y-auto rounded-2xl border border-calango/50 bg-white p-4 shadow-2xl dark:bg-carbon-850"
        >
          <div className="flex items-start gap-3">
            <Image
              src="/mascote-calangotec.png"
              alt=""
              width={96}
              height={178}
              className="h-14 w-auto shrink-0 object-contain"
            />
            <div className="min-w-0 flex-1">
              <p className="break-words font-display text-lg font-bold uppercase leading-none tracking-wide">
                Companheiro
              </p>
              <p className="mt-1 break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                Dicas de {screen.screenLabel}, dos registros que você
                pode abrir.
              </p>
            </div>
            <button
              ref={closeRef}
              type="button"
              aria-label="Fechar painel do mascote"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 text-neutral-700 dark:border-carbon-700 dark:text-neutral-300"
              onClick={() => {
                setOpen(false);
                toggleRef.current?.focus();
              }}
            >
              <X size={16} aria-hidden />
            </button>
          </div>

          {prefs.frequency === 'desligado' ? (
            <div className="mt-3">
              <p className="break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                As dicas estão desligadas nas suas preferências, então o
                companheiro não mostra selo nem dicas.
              </p>
              <button
                type="button"
                className="mt-2 inline-flex min-h-10 items-center rounded-lg bg-calango px-4 py-2 text-sm font-bold text-black hover:brightness-110"
                onClick={() => updatePrefs({ frequency: 'sempre' })}
              >
                Reativar dicas
              </button>
            </div>
          ) : visibleTips.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {visibleTips.map((tip) => (
                <li
                  key={tip.id}
                  className={`min-w-0 rounded-xl border border-neutral-200 border-l-4 p-3 dark:border-carbon-700 ${
                    tip.importance === 'importante'
                      ? 'border-l-calango'
                      : 'border-l-neutral-300 dark:border-l-carbon-600'
                  }`}
                >
                  <p className="break-words text-sm font-bold leading-snug">
                    {tip.title}
                    {tip.importance === 'importante' && (
                      <span className="ml-2 inline-flex rounded-full bg-calango px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase leading-none tracking-wide text-black">
                        Importante
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {tip.detail}
                  </p>
                  <Link
                    href={tip.href}
                    onClick={() => setOpen(false)}
                    className="mt-1 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-yellow-800 underline-offset-2 hover:underline dark:text-calango"
                  >
                    {tip.actionLabel}
                    <ArrowRight size={14} aria-hidden className="shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-3">
              <p className="break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                {hiddenNormalCount > 0
                  ? `Nada importante agora em ${screen.screenLabel}. Há ${hiddenNormalCount} ${hiddenNormalCount === 1 ? 'dica comum escondida' : 'dicas comuns escondidas'} pela frequência “Só importantes”.`
                  : screen.emptyText}
              </p>
              {hiddenNormalCount > 0 && (
                <button
                  type="button"
                  className="mt-2 inline-flex min-h-10 items-center rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium dark:border-carbon-700"
                  onClick={() => updatePrefs({ frequency: 'sempre' })}
                >
                  Ver todas as dicas
                </button>
              )}
            </div>
          )}

          <div className="mt-4 border-t border-neutral-200 pt-3 dark:border-carbon-700">
            <MascotePrefsFields
              prefs={prefs}
              compact
              onChange={(patch) => {
                updatePrefs(patch);
                if (patch.visible === false) setOpen(false);
              }}
            />
            <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Ocultou sem querer? Mostre de novo em{' '}
              <Link
                href="/administracao?aba=configuracoes"
                onClick={() => setOpen(false)}
                className="font-semibold text-yellow-800 underline-offset-2 hover:underline dark:text-calango"
              >
                Administração › Configurações
              </Link>
              . Conversa continua sendo com o CalangoGPT, no canto
              inferior direito.
            </p>
          </div>
        </section>
      )}
      <button
        ref={toggleRef}
        type="button"
        aria-label={toggleLabel}
        title={toggleLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="mascote-companheiro-painel"
        className="relative grid h-14 w-14 place-items-center rounded-full border-2 border-calango/70 bg-carbon-900 shadow-xl transition hover:scale-105 motion-reduce:transition-none motion-reduce:hover:scale-100"
        onClick={() => setOpen((value) => !value)}
      >
        <Image
          src="/mascote-calangotec.png"
          alt=""
          width={96}
          height={178}
          className="h-11 w-auto object-contain"
        />
        {badge > 0 && (
          <span
            aria-hidden
            className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-calango px-1 text-[11px] font-bold leading-none text-black ring-2 ring-white dark:ring-carbon-950"
          >
            {badge > 9 ? '9+' : badge}
          </span>
        )}
      </button>
    </div>
  );
}
