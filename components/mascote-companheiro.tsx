'use client';

// Mascote companheiro (P3 + ondas A/B): botão flutuante "Dicas" no
// canto inferior esquerdo com painel de dicas contextuais da tela,
// derivadas de registros reais e filtradas pela permissão da pessoa em
// lib/mascote.ts. Não é conversa e não duplica o CalangoGPT (direita,
// z-40; aqui z-30). Coordenação com o widget: um painel por vez via
// PAINEL_FLUTUANTE_EVENT, mesmo Esc/clique fora/foco, fecha ao trocar
// de tela e some em /cali para não cobrir o compositor. Preferências
// unificadas por usuário (components/mascote-prefs.tsx): oculto ou
// desligado não calcula dica nenhuma. Painel nunca abre sozinho.

import { ArrowRight, Clock, MessageCircleQuestion, X } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { screenContext } from '@/lib/contexto-tela';
import {
  MASCOT_MAX_TIPS, applyTipDismissals, filterTipsByFrequency,
  mascotBadgeCount, mascoteTips, questionForTip, type MascotTip,
} from '@/lib/mascote';
import {
  PAINEL_FLUTUANTE_EVENT, PERGUNTAR_DICA_EVENT,
  PERGUNTA_DICA_STORAGE_KEY, TIP_SNOOZE_DAYS,
  type PainelFlutuanteDetail, type PerguntaDicaDetail,
} from '@/lib/mascote-prefs';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import {
  MascotePrefsFields, useMascotePrefs, useTipDismissals,
} from './mascote-prefs';

const DAY_MS = 24 * 60 * 60 * 1000;

function announcePanelOpen() {
  window.dispatchEvent(new CustomEvent<PainelFlutuanteDetail>(
    PAINEL_FLUTUANTE_EVENT, { detail: { panel: 'dicas' } },
  ));
}

/** Foco não se perde quando o botão some: vai para o conteúdo principal. */
function focusMain() {
  const main = document.querySelector('main');
  if (!main) return;
  if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
  (main as HTMLElement).focus({ preventScroll: true });
}

export function MascoteCompanheiro({
  sidebarCollapsed = false,
}: {
  /** Desktop: o botão acompanha a largura da sidebar p/ nunca ficar
   *  sobre ela (expandida w-64, recolhida 68px). */
  sidebarCollapsed?: boolean;
}) {
  const {
    mode, data, currentUser, pendingRegistrations, loadedCollections,
    loading, loadError,
  } = useHub();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const aba = searchParams.get('aba');
  const { prefs, prefsLoaded, updatePrefs } = useMascotePrefs(currentUser?.id);
  const { dismissals, saveDismissal } = useTipDismissals(currentUser?.id);
  const [open, setOpen] = useState(false);
  // Relógio preguiçoso: recalcula ao retomar o foco e de hora em hora,
  // para dica de virada de dia aparecer sem trocar de tela.
  const [tick, setTick] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const routeRef = useRef<string | null>(null);

  const inCali = pathname?.startsWith('/cali') ?? false;
  const userOk = Boolean(
    currentUser && currentUser.status === 'ativo'
    && currentUser.roles.length > 0,
  );
  // Sem cálculo quando oculto, desligado, em /cali ou sem usuário:
  // só o rótulo da tela, que é barato e não lê registro nenhum.
  const active = userOk && prefsLoaded && prefs.visible
    && prefs.frequency !== 'desligado' && !inCali;
  const screenLabel = useMemo(() => {
    if (!currentUser) return 'Calangoverso';
    return screenContext({
      pathname: pathname ?? '/',
      aba,
      has: (permission) => can(currentUser, permission),
    }).screenLabel;
  }, [currentUser, pathname, aba]);

  const screen = useMemo(() => {
    if (!active || !currentUser) return null;
    void tick;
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
      loading,
      loadError: Boolean(loadError),
    });
  }, [active, data, currentUser, pathname, aba, mode,
    pendingRegistrations, loadedCollections, loading, loadError, tick]);

  const now = Date.now();
  const liveTips = useMemo(
    () => (screen ? applyTipDismissals(screen.tips, dismissals, now) : []),
    // now muda a cada render; a dispensa só precisa do valor do cálculo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [screen, dismissals, tick],
  );
  const frequencyTips = filterTipsByFrequency(liveTips, prefs.frequency);
  const visibleTips = frequencyTips.slice(0, MASCOT_MAX_TIPS);
  const extraCount = frequencyTips.length - visibleTips.length;
  const silencedCount = screen ? screen.tips.length - liveTips.length : 0;
  const hiddenNormalCount = liveTips.length - frequencyTips.length;
  const badge = mascotBadgeCount(liveTips, prefs.frequency);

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

  // Exclusão mútua: o CalangoGPT abriu, este fecha sem roubar o foco.
  useEffect(() => {
    const onPanel = (event: Event) => {
      const detail = (event as CustomEvent<PainelFlutuanteDetail>).detail;
      if (detail?.panel === 'calangogpt') setOpen(false);
    };
    window.addEventListener(PAINEL_FLUTUANTE_EVENT, onPanel);
    return () => window.removeEventListener(PAINEL_FLUTUANTE_EVENT, onPanel);
  }, []);

  // Recálculo por foco e por hora, só quando há o que calcular.
  useEffect(() => {
    if (!active) return;
    const bump = () => setTick((value) => value + 1);
    const onVisible = () => {
      if (document.visibilityState === 'visible') bump();
    };
    window.addEventListener('focus', bump);
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(bump, 60 * 60 * 1000);
    return () => {
      window.removeEventListener('focus', bump);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [active]);

  const closeAndRefocus = useCallback(() => {
    setOpen(false);
    toggleRef.current?.focus();
  }, []);

  // Abrir leva o foco ao fechar do painel; Esc e clique fora fecham.
  // Clique fora só devolve o foco se ele estava dentro do painel.
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Modal/drawer aberto por cima: o Esc é dele, não do companheiro.
      if (document.querySelector('[aria-modal="true"]')) return;
      closeAndRefocus();
    };
    const onClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        const focusInside = rootRef.current.contains(document.activeElement);
        setOpen(false);
        if (focusInside) toggleRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open, closeAndRefocus]);

  if (!userOk || !prefsLoaded || !prefs.visible || inCali) return null;

  const toggleLabel = open
    ? 'Fechar dicas do mascote'
    : badge > 0
      ? `Abrir dicas do mascote (${badge} ${badge === 1 ? 'dica acionável' : 'dicas acionáveis'} em ${screenLabel})`
      : 'Abrir dicas do mascote';

  function togglePanel() {
    if (!open) announcePanelOpen();
    setOpen((value) => !value);
  }

  function dismissTip(tip: MascotTip, snooze: boolean) {
    const at = Date.now();
    saveDismissal({
      id: tip.id,
      dismissedAt: at,
      count: tip.count,
      ...(snooze ? { snoozeUntil: at + TIP_SNOOZE_DAYS * DAY_MS } : {}),
    });
    // A dica some da lista: foco volta ao botão, nunca se perde.
    toggleRef.current?.focus();
  }

  function askAboutTip(tip: MascotTip) {
    // Pergunta só do catálogo fixo, nunca título/detalhe da dica.
    const detail: PerguntaDicaDetail = {
      question: questionForTip(tip.id),
      tipId: tip.id,
      createdAt: Date.now(),
    };
    setOpen(false);
    if (prefs.widgetVisible && can(currentUser, 'ai.use')) {
      // Widget visível: abre e responde na hora, no modo local. O
      // clique no botão já declara o envio.
      window.dispatchEvent(new CustomEvent<PerguntaDicaDetail>(
        PERGUNTAR_DICA_EVENT, { detail },
      ));
    } else {
      // Widget oculto não ressuscita: a pergunta pronta espera na
      // conversa completa, que lê e apaga a chave (contrato em
      // lib/mascote-prefs.ts). Enviar lá é ato da pessoa.
      try {
        sessionStorage.setItem(
          PERGUNTA_DICA_STORAGE_KEY, JSON.stringify(detail),
        );
      } catch { /* sem sessionStorage: abre a conversa sem pergunta */ }
      router.push('/cali');
    }
  }

  return (
    <div
      ref={rootRef}
      className={`fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-3 z-30 flex flex-col items-start gap-2 transition-[left] motion-reduce:transition-none print:hidden lg:bottom-4 ${
        sidebarCollapsed ? 'lg:left-20' : 'lg:left-[17rem]'
      }`}
    >
      {open && (
        <section
          id="mascote-companheiro-painel"
          role="dialog"
          aria-label={`Dicas do mascote em ${screenLabel}`}
          className="density-card max-h-[min(560px,calc(100dvh-10rem-env(safe-area-inset-bottom)))] w-[min(calc(100vw-1.5rem),340px)] overflow-y-auto rounded-2xl border border-calango/50 bg-white shadow-2xl dark:bg-carbon-850"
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
              <h2 className="break-words font-display text-lg font-bold uppercase leading-none tracking-wide">
                Dicas
                {mode === 'demo' && (
                  <span className="ml-2 inline-flex rounded-full border border-calango px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase leading-none tracking-wide text-yellow-800 dark:text-calango">
                    [DEMO]
                  </span>
                )}
              </h2>
              <p className="mt-1 break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                {screenLabel}. Dicas dos registros que você pode abrir,
                sem conversa e sem provedor.
              </p>
            </div>
            <button
              ref={closeRef}
              type="button"
              aria-label="Fechar painel de dicas"
              className="density-target grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 text-neutral-700 dark:border-carbon-700 dark:text-neutral-300"
              onClick={closeAndRefocus}
            >
              <X size={16} aria-hidden />
            </button>
          </div>

          {prefs.frequency === 'desligado' ? (
            <div className="mt-3">
              <p className="break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                {prefs.silenced
                  ? 'Silêncio ligado: sem dicas, sem selo e sem sugestões do CalangoGPT.'
                  : 'Dicas desligadas.'}
              </p>
              <button
                type="button"
                className="density-target mt-2 inline-flex min-h-10 items-center rounded-lg bg-calango px-4 py-2 text-sm font-bold text-black hover:brightness-110"
                onClick={() => updatePrefs({ frequency: 'sempre' })}
              >
                Reativar dicas
              </button>
            </div>
          ) : visibleTips.length > 0 ? (
            <>
              <ul className="density-list mt-3">
                {visibleTips.map((tip) => (
                  <li
                    key={tip.id}
                    className={`density-row min-w-0 rounded-xl border border-neutral-200 border-l-4 px-3 dark:border-carbon-700 ${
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
                    <div className="flex flex-wrap items-center gap-x-3">
                      <Link
                        href={tip.href}
                        onClick={() => setOpen(false)}
                        aria-label={tip.actionLabel}
                        className="density-target inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-yellow-800 underline-offset-2 hover:underline dark:text-calango"
                      >
                        {tip.actionLabel
                          .replace(/^(Abrir|Ver|Ir ao|Ir à) /, '')
                          .replace(/^./, (c) => c.toUpperCase())}
                        <ArrowRight size={14} aria-hidden className="shrink-0" />
                      </Link>
                      {can(currentUser, 'ai.use') && (
                        <button
                          type="button"
                          title="Abre o CalangoGPT com uma pergunta pronta sobre este assunto. A pergunta é fixa e não leva nome de registro."
                          className="density-target inline-flex min-h-10 items-center gap-1 text-sm font-medium text-neutral-600 underline-offset-2 hover:underline dark:text-neutral-400"
                          onClick={() => askAboutTip(tip)}
                        >
                          <MessageCircleQuestion size={14} aria-hidden className="shrink-0" />
                          Perguntar sobre esta dica
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 border-t border-neutral-100 dark:border-carbon-800">
                      <button
                        type="button"
                        title={`Adia por ${TIP_SNOOZE_DAYS} dias`}
                        aria-label={`Adiar esta dica por ${TIP_SNOOZE_DAYS} dias`}
                        className="density-target inline-flex min-h-10 items-center gap-1 text-xs font-medium text-neutral-500 underline-offset-2 hover:underline dark:text-neutral-400"
                        onClick={() => dismissTip(tip, true)}
                      >
                        <Clock size={12} aria-hidden className="shrink-0" />
                        Adiar {TIP_SNOOZE_DAYS} dias
                      </button>
                      <button
                        type="button"
                        title="Dispensa até piorar ou por 30 dias"
                        aria-label="Dispensar esta dica até piorar ou por 30 dias"
                        className="density-target inline-flex min-h-10 items-center text-xs font-medium text-neutral-500 underline-offset-2 hover:underline dark:text-neutral-400"
                        onClick={() => dismissTip(tip, false)}
                      >
                        Dispensar
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {extraCount > 0 && (
                <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Mais {extraCount} {extraCount === 1 ? 'dica' : 'dicas'} nesta
                  tela ({frequencyTips.length} no total). As importantes
                  vêm primeiro.
                </p>
              )}
            </>
          ) : (
            <div className="mt-3">
              <p className="break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                {hiddenNormalCount > 0
                  ? `Nada importante agora em ${screenLabel}. Há ${hiddenNormalCount} ${hiddenNormalCount === 1 ? 'dica comum escondida' : 'dicas comuns escondidas'} pela escolha “Só importantes”.`
                  : silencedCount > 0
                    ? `Nada novo em ${screenLabel}. ${silencedCount} ${silencedCount === 1 ? 'dica dispensada ou adiada' : 'dicas dispensadas ou adiadas'} por você.`
                    : screen?.emptyText}
              </p>
              {hiddenNormalCount > 0 && (
                <button
                  type="button"
                  className="density-target mt-2 inline-flex min-h-10 items-center rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium dark:border-carbon-700"
                  onClick={() => updatePrefs({ frequency: 'sempre' })}
                >
                  Ver todas as dicas
                </button>
              )}
            </div>
          )}

          {screen && screen.dataState !== 'pronto' && visibleTips.length > 0 && (
            <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              {screen.dataState === 'carregando'
                ? 'Ainda carregando registros: pode haver mais dicas.'
                : screen.dataState === 'erro'
                  ? 'Parte dos registros não foi lida: pode haver mais dicas.'
                  : 'Parte dos registros ainda não foi carregada nesta sessão: pode haver mais dicas.'}
            </p>
          )}

          <div className="mt-4 border-t border-neutral-200 pt-3 dark:border-carbon-700">
            <MascotePrefsFields
              prefs={prefs}
              compact
              onChange={(patch) => {
                updatePrefs(patch);
                if (patch.visible === false) {
                  setOpen(false);
                  focusMain();
                }
              }}
            />
            <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Reative em{' '}
              <Link
                href="/administracao?aba=configuracoes"
                onClick={() => setOpen(false)}
                className="font-semibold text-yellow-800 underline-offset-2 hover:underline dark:text-calango"
              >
                Administração › Configurações
              </Link>
              .
            </p>
          </div>
        </section>
      )}
      <button
        ref={toggleRef}
        type="button"
        aria-label={toggleLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="mascote-companheiro-painel"
        className="relative flex flex-col items-center gap-0.5"
        onClick={togglePanel}
      >
        <span className="relative grid h-14 w-14 place-items-center rounded-full border-2 border-calango/70 bg-carbon-900 shadow-xl transition hover:scale-105 motion-reduce:transition-none motion-reduce:hover:scale-100">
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
        </span>
        <span
          aria-hidden
          className="rounded-full bg-carbon-900 px-2 py-0.5 text-[10px] font-bold uppercase leading-none tracking-wide text-calango shadow"
        >
          Dicas
        </span>
      </button>
    </div>
  );
}
