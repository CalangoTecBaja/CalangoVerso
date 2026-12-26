'use client';

// Launcher único do assistente (onda C): um botão flutuante com o
// mascote oficial e um painel com dois modos, Dicas e Perguntar.
// Dicas é o antigo companheiro (dicas contextuais gated por
// permissão, vazio honesto, dispensar/adiar, aniversário/competição,
// briefing das dicas acionáveis). Perguntar é o CalangoGPT no painel:
// modo local no servidor quando há sessão (memórias e auditoria da
// onda A), provedor em streaming quando configurado, selo de modo e
// fontes citadas. Escrita não executa no painel: a prévia exata e a
// confirmação vivem na conversa completa em /cali, e o painel leva a
// pergunta pronta para lá sem enviar. Em /cali o launcher some para
// não cobrir o compositor. Painel nunca abre sozinho: só pelo clique
// no launcher, em "Perguntar sobre esta dica" ou na ação explícita do
// Ctrl+K. Preferências migradas sem ressuscitar modo ocultado
// (lib/preferences.ts, launcherState).

import {
  ArrowRight, Clock, Expand, Lightbulb, MessageCircleQuestion, Send, X,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import {
  answerLocal, caliActor, contextualSuggestions, detectWriteIntent,
} from '@/lib/cali';
import { screenContext } from '@/lib/contexto-tela';
import {
  MASCOT_MAX_TIPS, applyTipDismissals, briefingFromTips,
  filterTipsByFrequency, mascotBadgeCount, mascoteTips, questionForTip,
  type MascotTip,
} from '@/lib/mascote';
import {
  ABRIR_ASSISTENTE_EVENT, PERGUNTA_DICA_STORAGE_KEY, TIP_SNOOZE_DAYS,
  type AbrirAssistenteDetail, type AssistenteModo,
} from '@/lib/mascote-prefs';
import { canHierarquia as can } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import type { AiCard, AiCitation } from '@/lib/types';
import {
  CaliCards, CaliCitations, CaliMascot, CaliModeBadge, useCaliStatus,
  type MascotState,
} from './cali/cali-shared';
import { CaliMarkdown } from './cali/markdown';
import {
  MascotePrefsFields, useMascotePrefs, useTipDismissals,
} from './mascote-prefs';
import { btnGhost, btnPrimary, inputCls } from './ui';

const DAY_MS = 24 * 60 * 60 * 1000;

interface PanelAnswer {
  markdown: string;
  cards: AiCard[];
  citations: AiCitation[];
  /** Rótulo honesto da origem: local, provedor ou briefing das dicas. */
  origin: string;
  deniedTools: string[];
}

/** Foco não se perde quando o botão some: vai para o conteúdo principal. */
function focusMain() {
  const main = document.querySelector('main');
  if (!main) return;
  if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
  (main as HTMLElement).focus({ preventScroll: true });
}

export function AssistenteLauncher() {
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
  const { status, refresh: refreshStatus } = useCaliStatus();
  const [open, setOpen] = useState(false);
  const [panelMode, setPanelMode] = useState<AssistenteModo>('dicas');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<PanelAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [mascot, setMascot] = useState<MascotState>('idle');
  const [tick, setTick] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const routeRef = useRef<string | null>(null);
  const userRef = useRef<string | null>(null);
  const modeInitRef = useRef<string | null>(null);
  const actor = useMemo(() => caliActor(currentUser), [currentUser]);

  const inCali = pathname?.startsWith('/cali') ?? false;
  const userOk = Boolean(
    currentUser && currentUser.status === 'ativo'
    && currentUser.roles.length > 0,
  );
  const canAsk = can(currentUser, 'ai.use');
  const dicasAvailable = prefs.dicasVisible;
  const perguntarAvailable = prefs.perguntarVisible && canAsk;
  // Sem cálculo de dica quando o modo Dicas está oculto, desligado, em
  // /cali ou sem usuário: selo e briefing nascem das mesmas dicas.
  const tipsActive = userOk && prefsLoaded && dicasAvailable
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
    if (!tipsActive || !currentUser) return null;
    void tick;
    return mascoteTips({
      data,
      user: currentUser,
      has: (permission) => can(currentUser, permission),
      pathname: pathname ?? '/',
      aba,
      pendingRegistrationsCount: mode === 'supabase'
        ? pendingRegistrations.length
        : data.members.filter((m) => m.status === 'pendente').length,
      loadedCollections,
      loading,
      loadError: Boolean(loadError),
    });
  }, [tipsActive, data, currentUser, pathname, aba, mode,
    pendingRegistrations, loadedCollections, loading, loadError, tick]);

  const now = Date.now();
  const liveTips = useMemo(
    () => (screen ? applyTipDismissals(screen.tips, dismissals, now) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [screen, dismissals, tick],
  );
  const frequencyTips = filterTipsByFrequency(liveTips, prefs.frequency);
  const visibleTips = frequencyTips.slice(0, MASCOT_MAX_TIPS);
  const extraCount = frequencyTips.length - visibleTips.length;
  const silencedCount = screen ? screen.tips.length - liveTips.length : 0;
  const hiddenNormalCount = liveTips.length - frequencyTips.length;
  const badge = mascotBadgeCount(liveTips, prefs.frequency);
  const briefing = useMemo(
    () => briefingFromTips(frequencyTips, {
      screenLabel, dataState: screen?.dataState,
    }),
    [frequencyTips, screenLabel, screen?.dataState],
  );

  // Abrir lembra o último modo usado por usuário (preferência). Se o
  // modo lembrado foi ocultado depois, cai para o modo visível.
  useEffect(() => {
    if (!prefsLoaded || !currentUser) return;
    if (modeInitRef.current === currentUser.id) return;
    modeInitRef.current = currentUser.id;
    setPanelMode(prefs.ultimoModo);
  }, [prefsLoaded, currentUser, prefs.ultimoModo]);

  const switchMode = useCallback((next: AssistenteModo) => {
    setPanelMode(next);
    updatePrefs({ ultimoModo: next });
  }, [updatePrefs]);

  // Trocar de tela fecha e limpa: dica e resposta são da tela anterior.
  useEffect(() => {
    const route = `${pathname ?? ''}?aba=${aba ?? ''}`;
    if (routeRef.current === null) {
      routeRef.current = route;
      return;
    }
    if (routeRef.current !== route) {
      routeRef.current = route;
      setOpen(false);
      setAnswer(null);
      setQuestion('');
    }
  }, [pathname, aba]);

  // Estado chaveado por usuário: trocar de conta limpa tudo.
  useEffect(() => {
    const id = currentUser?.id ?? null;
    if (userRef.current !== null && userRef.current !== id) {
      setOpen(false);
      setAnswer(null);
      setQuestion('');
      modeInitRef.current = null;
    }
    userRef.current = id;
  }, [currentUser?.id]);

  // Recálculo de dicas por foco e por hora, só quando há o que calcular.
  useEffect(() => {
    if (!tipsActive) return;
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
  }, [tipsActive]);

  const closeAndRefocus = useCallback(() => {
    setOpen(false);
    toggleRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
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

  const ask = useCallback(async (raw?: string) => {
    const text = (raw ?? question).trim();
    if (!text || busy) return;
    // Escrita não executa no painel: prévia exata e confirmação vivem
    // na conversa completa. O painel declara e leva a pergunta pronta,
    // sem enviar.
    if (detectWriteIntent(text) && can(currentUser, 'ai.execute_actions')) {
      setAnswer({
        markdown: 'Isso é uma ação de escrita. A prévia exata e a '
          + 'confirmação ficam na conversa completa do CalangoGPT, '
          + 'para você conferir cada campo antes de gravar. Nada foi '
          + 'gravado ainda.',
        cards: [],
        citations: [],
        origin: 'Ação de escrita: prévia na conversa completa',
        deniedTools: [],
      });
      setMascot('warning');
      return;
    }
    setBusy(true);
    setMascot('thinking');
    const local = answerLocal(data, actor, text, 'automatico', [
      { kind: 'geral', label: 'Geral' },
    ]);
    let result: PanelAnswer = {
      markdown: local.markdown,
      cards: local.cards,
      citations: local.citations,
      origin: `Local · custo zero · ${local.toolsUsed.join(', ') || 'sem ferramentas'}`,
      deniedTools: local.deniedTools,
    };
    try {
      if (status?.mode === 'provedor' && mode === 'supabase') {
        // Provedor em streaming, pergunta avulsa: sem conversationId,
        // nada entra no histórico. O servidor monta system, memórias e
        // ferramentas com a RLS de quem pergunta; o cliente envia só a
        // pergunta e a referência tipada.
        const res = await fetch('/api/cali/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            question: text,
            specialty: 'automatico',
            contextRefs: [{ kind: 'geral', label: 'Geral' }],
          }),
        });
        if (!res.ok || !res.body) {
          const json = await res.json().catch(() => ({})) as { error?: string };
          throw new Error(json.error ?? `HTTP ${res.status}`);
        }
        const serverCitations = res.headers.get('x-cali-citations');
        let citations = local.citations;
        let sourcesOk = false;
        if (serverCitations) {
          try {
            const parsed = JSON.parse(
              decodeURIComponent(serverCitations)) as AiCitation[];
            if (Array.isArray(parsed)) {
              citations = parsed;
              sourcesOk = true;
            }
          } catch { /* mantém as locais e declara abaixo */ }
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let streamed = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          streamed += decoder.decode(value, { stream: true });
          setAnswer({
            markdown: streamed,
            cards: local.cards,
            citations,
            origin: `Provedor: ${res.headers.get('x-cali-provider') ?? status.provider} · ${res.headers.get('x-cali-model') ?? status.model} · pergunta avulsa, fora do histórico`,
            deniedTools: local.deniedTools,
          });
        }
        if (streamed.trim()) {
          result = {
            markdown: streamed + (sourcesOk
              ? ''
              : '\n\n> Fontes do servidor não vieram; citações abaixo são das ferramentas locais.'),
            cards: local.cards,
            citations,
            origin: `Provedor: ${res.headers.get('x-cali-provider') ?? status.provider} · ${res.headers.get('x-cali-model') ?? status.model} · pergunta avulsa, fora do histórico`,
            deniedTools: local.deniedTools,
          };
        }
      } else if (mode === 'supabase') {
        // Modo local no servidor: ferramentas com RLS, memórias
        // aprovadas citadas e uso/auditoria gravados pelo servidor.
        const res = await fetch('/api/cali/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            mode: 'local',
            question: text,
            specialty: 'automatico',
            contextRefs: [{ kind: 'geral', label: 'Geral' }],
          }),
        });
        const json = await res.json().catch(() => ({})) as {
          markdown?: string; citations?: AiCitation[]; cards?: AiCard[];
          toolsUsed?: string[]; deniedTools?: string[];
          usageRecorded?: boolean; error?: string;
        };
        if (res.ok && json.markdown) {
          result = {
            markdown: json.markdown + (json.usageRecorded === false
              ? '\n\n> Uso desta consulta não foi gravado: registro no servidor não configurado.'
              : ''),
            cards: json.cards ?? [],
            citations: json.citations ?? [],
            origin: `Local · custo zero · ${(json.toolsUsed ?? []).join(', ') || 'sem ferramentas'}`,
            deniedTools: json.deniedTools ?? [],
          };
        }
      }
      // Demo sem sessão: resposta local do cliente, declarada no selo.
    } catch (err) {
      result = {
        ...result,
        markdown: `${local.markdown}\n\n> Provedor indisponível `
          + `(${err instanceof Error ? err.message : 'erro'}): resposta local.`,
      };
      setMascot('warning');
    }
    setAnswer(result);
    setQuestion('');
    setBusy(false);
    setMascot((m) => (m === 'warning' || result.deniedTools.length
      ? 'warning' : 'success'));
    setTimeout(() => setMascot('idle'), 2200);
    refreshStatus();
  }, [question, busy, currentUser, data, actor, status, mode, refreshStatus]);

  // Ctrl+K: ação explícita abre o painel no modo pedido. Modo ocultado
  // não ressuscita aqui; quem chama decide o caminho alternativo.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<AbrirAssistenteDetail>).detail;
      if (!detail?.mode) return;
      if (detail.mode === 'perguntar' && !perguntarAvailable) return;
      if (detail.mode === 'dicas' && !dicasAvailable) return;
      switchMode(detail.mode);
      setOpen(true);
      if (detail.mode === 'perguntar' && detail.question?.trim()) {
        void ask(detail.question);
      }
    };
    window.addEventListener(ABRIR_ASSISTENTE_EVENT, onOpen);
    return () => window.removeEventListener(ABRIR_ASSISTENTE_EVENT, onOpen);
  }, [perguntarAvailable, dicasAvailable, switchMode, ask]);

  if (!userOk || !prefsLoaded || !prefs.visible || inCali) return null;

  const effectiveMode: AssistenteModo = panelMode === 'perguntar'
    && !perguntarAvailable
    ? 'dicas'
    : panelMode === 'dicas' && !dicasAvailable
      ? 'perguntar'
      : panelMode;

  const toggleLabel = open
    ? 'Fechar assistente'
    : badge > 0
      ? `Abrir assistente (${badge} ${badge === 1 ? 'dica acionável' : 'dicas acionáveis'} em ${screenLabel})`
      : 'Abrir assistente: Dicas e CalangoGPT';

  function dismissTip(tip: MascotTip, snooze: boolean) {
    const at = Date.now();
    saveDismissal({
      id: tip.id,
      dismissedAt: at,
      count: tip.count,
      ...(snooze ? { snoozeUntil: at + TIP_SNOOZE_DAYS * DAY_MS } : {}),
    });
    toggleRef.current?.focus();
  }

  function askAboutTip(tip: MascotTip) {
    // Pergunta só do catálogo fixo, nunca título/detalhe da dica. Troca
    // de modo dentro do mesmo painel; o clique já declara o envio.
    switchMode('perguntar');
    void ask(questionForTip(tip.id));
  }

  function openFullConversation() {
    const text = question.trim();
    if (text) {
      try {
        sessionStorage.setItem(
          PERGUNTA_DICA_STORAGE_KEY,
          JSON.stringify({ question: text, tipId: '', createdAt: Date.now() }),
        );
      } catch { /* sem sessionStorage: abre a conversa sem pergunta */ }
    }
    setOpen(false);
    router.push('/cali');
  }

  const screenSuggestions = prefs.silenced || !perguntarAvailable
    ? []
    : contextualSuggestions(pathname, actor, 4);

  const tabCls = (active: boolean, disabled: boolean) =>
    `density-target inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold ${
      active
        ? 'bg-calango text-black'
        : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-carbon-800'
    } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`;

  return (
    <div
      ref={rootRef}
      className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-3 z-40 flex flex-col items-end gap-2 print:hidden lg:bottom-4"
    >
      {open && (
        <section
          id="assistente-painel"
          role="dialog"
          aria-label={`Assistente em ${screenLabel}: Dicas e CalangoGPT`}
          className="density-card max-h-[min(600px,calc(100dvh-10rem-env(safe-area-inset-bottom)))] w-[min(calc(100vw-1.5rem),380px)] overflow-y-auto rounded-2xl border border-calango/50 bg-white shadow-2xl dark:bg-carbon-850"
        >
          <div className="flex items-start gap-3">
            <CaliMascot
              state={effectiveMode === 'perguntar' ? mascot : 'idle'}
              size={52}
              reducedMotion={prefs.reducedMotion}
            />
            <div className="min-w-0 flex-1">
              <h2 className="font-title text-xl leading-none ">
                Assistente
                {mode === 'demo' && (
                  <span className="ml-2 inline-flex rounded-full border border-calango px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase leading-none tracking-wide text-yellow-800 dark:text-calango">
                    [DEMO]
                  </span>
                )}
              </h2>
              <p className="mt-1 break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                {screenLabel}
              </p>
            </div>
            <button
              ref={closeRef}
              type="button"
              aria-label="Fechar assistente"
              className="density-target grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 text-neutral-700 dark:border-carbon-700 dark:text-neutral-300"
              onClick={closeAndRefocus}
            >
              <X size={16} aria-hidden />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Modos do assistente"
            className="mt-3 flex gap-1 rounded-xl border border-neutral-200 p-1 dark:border-carbon-700"
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectiveMode === 'dicas'}
              disabled={!dicasAvailable}
              title={dicasAvailable
                ? 'Dicas contextuais desta tela'
                : 'Modo Dicas oculto nas preferências. Reative em Administração, Configurações.'}
              className={tabCls(effectiveMode === 'dicas', !dicasAvailable)}
              onClick={() => switchMode('dicas')}
            >
              <Lightbulb size={15} aria-hidden />
              Dicas
              {badge > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-black px-1 text-[11px] font-bold leading-none text-calango">
                  {badge > 9 ? '9+' : badge}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={effectiveMode === 'perguntar'}
              disabled={!perguntarAvailable}
              title={perguntarAvailable
                ? 'Perguntar ao CalangoGPT'
                : canAsk
                  ? 'Modo Perguntar oculto nas preferências. Reative em Administração, Configurações.'
                  : 'Sem permissão para usar o CalangoGPT.'}
              className={tabCls(effectiveMode === 'perguntar', !perguntarAvailable)}
              onClick={() => switchMode('perguntar')}
            >
              <MessageCircleQuestion size={15} aria-hidden />
              Perguntar
            </button>
          </div>

          {effectiveMode === 'dicas' ? (
            <div role="tabpanel" aria-label="Dicas desta tela">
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
                  {briefing.actionableCount > 0 && (
                    <p className="mt-3 break-words rounded-xl border border-calango/40 bg-calango/10 px-3 py-2 text-sm leading-relaxed text-neutral-800 dark:text-neutral-100">
                      {briefing.headline}
                    </p>
                  )}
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
                          {perguntarAvailable && (
                            <button
                              type="button"
                              title="Pergunta pronta sobre este assunto, fixa e sem nome de registro."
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
                            className="density-target inline-flex min-h-10 items-center gap-1 text-xs font-medium text-neutral-600 underline-offset-2 hover:underline dark:text-neutral-400"
                            onClick={() => dismissTip(tip, true)}
                          >
                            <Clock size={12} aria-hidden className="shrink-0" />
                            Adiar {TIP_SNOOZE_DAYS} dias
                          </button>
                          <button
                            type="button"
                            title="Dispensa até piorar ou por 30 dias"
                            aria-label="Dispensar esta dica até piorar ou por 30 dias"
                            className="density-target inline-flex min-h-10 items-center text-xs font-medium text-neutral-600 underline-offset-2 hover:underline dark:text-neutral-400"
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
            </div>
          ) : (
            <div role="tabpanel" aria-label="Perguntar ao CalangoGPT">
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <CaliModeBadge status={status} />
                <Link
                  href="/cali"
                  className={btnGhost}
                  aria-label="Abrir CalangoGPT completa"
                  title="Abrir CalangoGPT completa"
                >
                  <Expand size={15} />
                </Link>
              </div>
              <p className="mt-1 break-words text-[11px] leading-snug text-neutral-600 dark:text-neutral-400">
                Pergunta avulsa, fora do histórico. Conversa completa,
                especialidades e ações de escrita ficam no hub CalangoGPT.
              </p>
              {!prefs.silenced && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    className="density-target max-w-full break-words rounded-full border border-calango/60 px-2.5 py-1 text-left text-xs font-semibold leading-snug hover:border-calango-dark dark:border-calango/50"
                    onClick={() => {
                      setAnswer({
                        markdown: briefing.markdown,
                        cards: [],
                        citations: [],
                        origin: 'Local · das dicas acionáveis desta tela · custo zero',
                        deniedTools: [],
                      });
                      setMascot('success');
                      setTimeout(() => setMascot('idle'), 2200);
                    }}
                  >
                    Resumo do dia
                  </button>
                  {screenSuggestions.map((s) => (
                    <button
                      key={s.question}
                      type="button"
                      className="density-target max-w-full break-words rounded-full border border-neutral-300 px-2.5 py-1 text-left text-xs leading-snug hover:border-calango-dark dark:border-carbon-600"
                      onClick={() => void ask(s.question)}
                    >
                      {s.question}
                    </button>
                  ))}
                </div>
              )}
              {busy && !answer && (
                <p role="status" className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
                  Consultando…
                </p>
              )}
              {answer && (
                <div className="mt-3 max-h-[42vh] overflow-y-auto pr-1">
                  <p className="mb-1 break-words text-[11px] font-bold uppercase tracking-widest text-yellow-800 dark:text-calango">
                    {answer.origin}
                    {answer.deniedTools.length
                      ? ` · sem acesso: ${answer.deniedTools.join(', ')}` : ''}
                  </p>
                  <CaliMarkdown text={answer.markdown} citations={answer.citations} />
                  <CaliCards cards={answer.cards} />
                  <CaliCitations citations={answer.citations} />
                </div>
              )}
              <div className="mt-3 flex gap-1.5">
                <input
                  value={question}
                  className={inputCls}
                  placeholder="Pergunte ao CalangoGPT…"
                  aria-label="Pergunta para o CalangoGPT"
                  onChange={(e) => {
                    setQuestion(e.target.value);
                    setMascot(e.target.value ? 'listening' : 'idle');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void ask();
                  }}
                />
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={!question.trim() || busy}
                  onClick={() => void ask()}
                  aria-label="Perguntar"
                >
                  <Send size={15} />
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-neutral-200 pt-3 text-xs text-neutral-600 dark:text-neutral-400 dark:border-carbon-700">
                <label className="density-target flex min-h-10 items-center gap-1">
                  <input
                    type="checkbox"
                    checked={prefs.reducedMotion}
                    onChange={(e) => updatePrefs({
                      reducedMotion: e.target.checked,
                    })}
                  />
                  Movimento reduzido
                </label>
                <button
                  type="button"
                  className="density-target inline-flex min-h-10 items-center font-semibold text-yellow-800 underline dark:text-calango"
                  onClick={openFullConversation}
                >
                  Conversa completa
                </button>
                <button
                  type="button"
                  className="density-target inline-flex min-h-10 items-center font-medium text-neutral-600 underline-offset-2 hover:underline dark:text-neutral-400"
                  onClick={() => {
                    updatePrefs({ visible: false });
                    setOpen(false);
                    focusMain();
                  }}
                >
                  Ocultar assistente
                </button>
              </div>
            </div>
          )}
        </section>
      )}
      <button
        ref={toggleRef}
        type="button"
        aria-label={toggleLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="assistente-painel"
        className="relative flex flex-col items-center gap-0.5"
        onClick={() => {
          setOpen((value) => !value);
          if (!open) {
            setMascot('greeting');
            setTimeout(() => setMascot('idle'), 1800);
          }
        }}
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
          Assistente
        </span>
      </button>
    </div>
  );
}
