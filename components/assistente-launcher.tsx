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
  CALI_READY_QUESTION_KEY, EXTERNAL_PROCESSING_NOTICE,
  LOCAL_PROCESSING_NOTICE, answerLocal, caliActor, caliToolAreaLabels,
  caliWaitingLabel, checkRateLimit, contextualSuggestions,
  detectReadTools, detectWriteIntent, resolveContextRefs,
  visibleCaliCards,
  specialtyDef, type CaliContextRef,
} from '@/lib/cali';
import {
  caliQuestionError, requestCaliAnswer,
} from '@/lib/cali-client';
import {
  SCREEN_ENTITY_EVENT, screenContext, screenEntityReferences,
} from '@/lib/contexto-tela';
import {
  MASCOT_MAX_TIPS, applyTipDismissals, briefingFromTips,
  filterTipsByFrequency, mascotBadgeCount, mascoteTips, questionForTip,
  type MascotTip,
} from '@/lib/mascote';
import {
  ABRIR_ASSISTENTE_EVENT, TIP_SNOOZE_DAYS,
  type AbrirAssistenteDetail, type AssistenteModo,
} from '@/lib/mascote-prefs';
import { canHierarquia as can } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { pendingRegistrationsCount } from '@/lib/cadastros-pendentes';
import type { AiCard, AiCitation, AiSpecialty } from '@/lib/types';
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
  /** Pergunta que gerou a resposta, para o cartão só aparecer quando
   *  acionável ou com número pedido diferente de zero (V2). */
  question?: string;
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
    loading, loadError, selectedSeasonId, selectedPrototypeId,
  } = useHub();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const aba = searchParams.get('aba');
  const { prefs, prefsLoaded, updatePrefs } = useMascotePrefs(currentUser?.id);
  const { dismissals, saveDismissal } = useTipDismissals(currentUser?.id);
  const [open, setOpen] = useState(false);
  const [panelMode, setPanelMode] = useState<AssistenteModo>('dicas');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<PanelAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [mascot, setMascot] = useState<MascotState>('idle');
  const [tick, setTick] = useState(0);
  // OR6: mascote menos interruptivo. Com modal aberto ou digitando
  // num formulário fora do painel, o botão recolhe; volta ao sair.
  // Painel já aberto por escolha da pessoa não é fechado.
  const [suppressed, setSuppressed] = useState(false);
  useEffect(() => {
    const check = () => {
      const modalOpen = Boolean(
        document.querySelector('[aria-modal="true"]'));
      const active = document.activeElement;
      const typing = active instanceof HTMLElement
        && !rootRef.current?.contains(active)
        && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA'
          || active.tagName === 'SELECT' || active.isContentEditable);
      setSuppressed(modalOpen || typing);
    };
    check();
    document.addEventListener('focusin', check);
    document.addEventListener('focusout', check);
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener('focusin', check);
      document.removeEventListener('focusout', check);
      observer.disconnect();
    };
  }, []);
  const rateRef = useRef<number[]>([]);
  // Status sob demanda (OR4): só com o painel aberto no modo
  // Perguntar; fechado, nenhuma tela chama /api/cali/status.
  const { status, refresh: refreshStatus } = useCaliStatus(
    open && panelMode === 'perguntar');
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const touchStartYRef = useRef<number | null>(null);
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

  // Entidade em tela registrada pelo módulo (G3), sem porta duplicada:
  // o launcher escuta o registro e envia só kind + id. Temporada e
  // protótipo do cabeçalho entram onde o recorte filtra de verdade
  // (aba Projetos fora do Mapa, mesma regra do seletor).
  const [entityTick, setEntityTick] = useState(0);
  useEffect(() => {
    const bump = () => setEntityTick((value) => value + 1);
    window.addEventListener(SCREEN_ENTITY_EVENT, bump);
    return () => window.removeEventListener(SCREEN_ENTITY_EVENT, bump);
  }, []);
  const screenCtx = useMemo(() => {
    void entityTick;
    if (!currentUser) return null;
    const cutHere = pathname === '/projetos'
      && aba !== 'mapa-dependencias';
    const cutRefs = cutHere ? [
      ...(selectedSeasonId
        ? [{ kind: 'temporada', id: selectedSeasonId }] : []),
      ...(selectedPrototypeId
        ? [{ kind: 'prototipo', id: selectedPrototypeId }] : []),
    ] : [];
    return screenContext({
      pathname: pathname ?? '/',
      aba,
      has: (permission) => can(currentUser, permission),
      entityReferences: [...screenEntityReferences(), ...cutRefs],
    });
  }, [currentUser, pathname, aba, entityTick,
    selectedSeasonId, selectedPrototypeId]);
  const screenLabel = screenCtx?.screenLabel ?? 'Calangoverso';
  // Especialidade sugerida da tela e referências resolvidas contra o
  // registro real: rótulo nasce do dado, fora do acesso cai aqui e é
  // revalidado no servidor. Sem referência, contexto geral declarado.
  const suggestedSpecialty: AiSpecialty =
    screenCtx?.suggestedSpecialty ?? 'automatico';
  const screenRefs: CaliContextRef[] = useMemo(() => {
    if (!screenCtx?.references.length) {
      return [{ kind: 'geral', label: 'Geral' }];
    }
    const resolved = resolveContextRefs(
      data, actor,
      screenCtx.references.map((ref) => ({
        kind: ref.kind as CaliContextRef['kind'], id: ref.id, label: '',
      })));
    return resolved;
  }, [screenCtx, data, actor]);
  const cutLabels = screenRefs
    .filter((ref) => ref.kind !== 'geral')
    .map((ref) => ref.label);

  const screen = useMemo(() => {
    if (!tipsActive || !currentUser) return null;
    void tick;
    return mascoteTips({
      data,
      user: currentUser,
      has: (permission) => can(currentUser, permission),
      pathname: pathname ?? '/',
      aba,
      pendingRegistrationsCount: pendingRegistrationsCount({
        mode, currentUser, pendingRegistrations, members: data.members,
      }),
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

  const ask = useCallback(async (
    raw?: string, specialtyOverride?: AiSpecialty,
  ) => {
    // Especialidade da tela (ou da sugestão clicada) e recorte da
    // entidade em tela vão junto da pergunta (G3). Especialidade só
    // roteia; referência só recorta; nenhum dos dois amplia acesso.
    const askSpecialty = specialtyOverride ?? suggestedSpecialty;
    const text = (raw ?? question).trim();
    if (!text || busy) return;
    // Mesma validação da conversa completa (pipeline único): tamanho
    // e ritmo no cliente; limite diário e orçamento são só do
    // servidor, sem contagem própria bloqueando antes.
    const questionError = caliQuestionError(text);
    if (questionError) {
      setAnswer({
        markdown: questionError, cards: [], citations: [],
        origin: 'Pergunta não enviada', deniedTools: [],
      });
      setMascot('warning');
      return;
    }
    const rate = checkRateLimit(rateRef.current);
    if (!rate.ok) {
      setAnswer({
        markdown: rate.message ?? 'Aguarde um instante.',
        cards: [], citations: [],
        origin: 'Pergunta não enviada', deniedTools: [],
      });
      setMascot('warning');
      return;
    }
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
    rateRef.current.push(Date.now());
    setBusy(true);
    setMascot('thinking');
    const local = answerLocal(data, actor, text, askSpecialty, screenRefs);
    let result: PanelAnswer = {
      markdown: local.markdown,
      cards: local.cards,
      citations: local.citations,
      origin: `Local · custo zero${caliToolAreaLabels(local.toolsUsed).length ? ` · ${caliToolAreaLabels(local.toolsUsed).join(', ')}` : ''}`,
      question: text,
      deniedTools: local.deniedTools,
    };
    try {
      // Status sob demanda: painel fechado não busca status em toda
      // tela; ao perguntar sem status carregado, lê o real agora.
      const currentStatus = status ?? await refreshStatus();
      const useProvider = currentStatus?.mode === 'provedor'
        && mode === 'supabase';
      const answer = await requestCaliAnswer({
        mode,
        useProvider,
        question: text,
        specialty: askSpecialty,
        contextRefs: screenRefs,
        onDelta: (streamed) => setAnswer({
          markdown: streamed,
          cards: local.cards,
          citations: local.citations,
          origin: `Provedor: ${currentStatus?.provider} · ${currentStatus?.model} · pergunta avulsa, fora do histórico`,
          deniedTools: local.deniedTools,
          question: text,
        }),
        local,
      });
      result = {
        markdown: answer.answerText,
        cards: answer.cards,
        citations: answer.citations,
        origin: answer.answerMode === 'provedor'
          ? `Provedor: ${answer.providerName ?? currentStatus?.provider} · ${answer.modelName ?? currentStatus?.model} · pergunta avulsa, fora do histórico`
          : `Local · custo zero${caliToolAreaLabels(answer.toolsUsed).length ? ` · ${caliToolAreaLabels(answer.toolsUsed).join(', ')}` : ''}`,
        deniedTools: answer.deniedTools,
        question: text,
      };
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
    void refreshStatus();
  }, [question, busy, currentUser, data, actor, status, mode, refreshStatus,
    suggestedSpecialty, screenRefs]);

  // Ctrl+K: ação explícita abre o painel no modo pedido. Modo ocultado
  // não ressuscita aqui; quem chama decide o caminho alternativo.
  // Em /cali o painel não existe (G1): o listener ignora o evento,
  // para nenhuma pergunta sair invisível fora do histórico. Quem
  // chama em /cali preenche a conversa completa, sem enviar.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<AbrirAssistenteDetail>).detail;
      if (!detail?.mode || inCali || !prefs.visible) return;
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
  }, [perguntarAvailable, dicasAvailable, switchMode, ask, inCali,
    prefs.visible]);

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
    // Foco fica na lista: próxima dica, anterior ou fechar, nunca
    // volta ao launcher perdendo a posição (G1).
    const items = rootRef.current
      ? [...rootRef.current.querySelectorAll<HTMLElement>('[data-tip-id]')]
      : [];
    const index = items.findIndex((el) => el.dataset.tipId === tip.id);
    const target = items[index + 1] ?? items[index - 1];
    saveDismissal({
      id: tip.id,
      dismissedAt: at,
      count: tip.count,
      ...(snooze ? { snoozeUntil: at + TIP_SNOOZE_DAYS * DAY_MS } : {}),
    });
    window.setTimeout(() => {
      const next = target?.isConnected
        ? target.querySelector<HTMLElement>('a, button')
        : null;
      (next ?? closeRef.current ?? toggleRef.current)?.focus();
    }, 0);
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
        // Pergunta pronta com especialidade da tela e referências só
        // kind + id: a conversa completa resolve o rótulo contra o
        // registro e não envia sem clique (autoSend ausente).
        sessionStorage.setItem(
          CALI_READY_QUESTION_KEY,
          JSON.stringify({
            question: text,
            specialty: suggestedSpecialty,
            contextRefs: screenRefs
              .filter((ref) => ref.kind !== 'geral')
              .map((ref) => ({ kind: ref.kind, id: ref.id })),
          }),
        );
      } catch { /* sem sessionStorage: abre a conversa sem pergunta */ }
    }
    setOpen(false);
    if (text) {
      router.push('/cali?aba=conversa');
    } else {
      // Sem pergunta digitada, especialidade e recorte vão na URL só
      // com tipo e id: a conversa resolve o rótulo contra o registro.
      const params = new URLSearchParams({
        aba: 'conversa', especialidade: suggestedSpecialty,
      });
      const refs = screenRefs.filter((ref) => ref.kind !== 'geral');
      if (refs.length) {
        params.set('contexto', JSON.stringify(
          refs.map((ref) => ({ kind: ref.kind, id: ref.id }))));
      }
      router.push(`/cali?${params.toString()}`);
    }
  }

  // Sugestão pela tela real (hub e aba permitida), não só pelo
  // pathname (G6): aba fora por desenho, como Pilotos e NAAB,
  // resolve para nenhuma sugestão em vez de herdar a do hub.
  const screenSuggestions = prefs.silenced || !perguntarAvailable
    ? []
    : contextualSuggestions(screenLabel, actor, 4);

  const tabCls = (active: boolean, disabled: boolean) =>
    `density-target inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold ${
      active
        ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-black'
        : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-carbon-800'
    } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`;

  return (
    <div
      ref={rootRef}
      className="relative z-40 shrink-0 print:hidden"
    >
      {open && (
        <section
          id="assistente-painel"
          role="dialog"
          aria-label={`Assistente em ${screenLabel}: Dicas e CalangoGPT`}
          onTouchStart={(e) => {
            touchStartYRef.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchEnd={(e) => {
            // Gesto de fechar no mobile: arrastar para baixo a partir
            // do topo do painel, além de X, Esc e clique fora.
            const start = touchStartYRef.current;
            touchStartYRef.current = null;
            const end = e.changedTouches[0]?.clientY;
            if (start !== null && end !== undefined && end - start > 90
              && e.currentTarget.scrollTop <= 0) {
              closeAndRefocus();
            }
          }}
          className="density-card absolute right-0 top-full mt-2 max-h-[min(600px,calc(100dvh-14rem-env(safe-area-inset-bottom)))] w-[min(calc(100vw-1.5rem),380px)] overflow-y-auto sm:max-h-[min(600px,calc(100dvh-9rem-env(safe-area-inset-bottom)))] rounded-2xl border border-calango/50 bg-white shadow-2xl dark:bg-carbon-850"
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
            role="group"
            aria-label="Modos do assistente"
            className="mt-3 flex gap-1 rounded-xl border border-neutral-200 p-1 dark:border-carbon-700"
          >
            <button
              type="button"
              aria-pressed={effectiveMode === 'dicas'}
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
              aria-pressed={effectiveMode === 'perguntar'}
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
            <div aria-label="Dicas desta tela">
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
                        data-tip-id={tip.id}
                        className={`density-row min-w-0 rounded-xl border border-neutral-200 border-l-4 px-3 dark:border-carbon-700 ${
                          tip.importance === 'importante'
                            ? 'border-l-calango'
                            : 'border-l-neutral-300 dark:border-l-carbon-600'
                        }`}
                      >
                        <p className="break-words text-sm font-bold leading-snug">
                          {tip.title}
                          {tip.importance === 'importante' && (
                            <span className="ml-2 inline-flex rounded-full border border-amber-500/70 bg-amber-100 px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase leading-none tracking-wide text-amber-900 dark:bg-amber-950 dark:text-amber-100">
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
            <div aria-label="Perguntar ao CalangoGPT">
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <CaliModeBadge status={status} />
                <Link
                  href={`/cali?aba=conversa&especialidade=${suggestedSpecialty}${screenRefs.some((ref) => ref.kind !== 'geral') ? `&contexto=${encodeURIComponent(JSON.stringify(screenRefs.filter((ref) => ref.kind !== 'geral').map((ref) => ({ kind: ref.kind, id: ref.id }))))}` : ''}`}
                  className={btnGhost}
                  aria-label="Abrir CalangoGPT completa"
                  title="Abrir CalangoGPT completa"
                >
                  <Expand size={15} />
                </Link>
              </div>
              <p className="mt-1 break-words text-[11px] leading-snug text-neutral-600 dark:text-neutral-400">
                Pergunta avulsa, fora do histórico, na especialidade{' '}
                {specialtyDef(suggestedSpecialty).label
                  .replace('CalangoGPT ', '')} desta tela
                {cutLabels.length
                  ? `, com recorte: ${cutLabels.join('; ')}`
                  : ', sem recorte de entidade'}.
                Especialidade e recorte não ampliam seu acesso.
                Ações de escrita ficam na conversa completa.
              </p>
              {status?.mode === 'provedor' ? (
                <p className="mt-1 break-words text-[11px] leading-snug text-neutral-600 dark:text-neutral-400">
                  {EXTERNAL_PROCESSING_NOTICE}
                </p>
              ) : status?.mode === 'local' ? (
                <p className="mt-1 break-words text-[11px] leading-snug text-neutral-600 dark:text-neutral-400">
                  {LOCAL_PROCESSING_NOTICE}
                </p>
              ) : null}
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
                      onClick={() => void ask(s.question, s.specialty)}
                    >
                      {s.question}
                    </button>
                  ))}
                </div>
              )}
              <p className="sr-only" role="status">
                {busy ? 'Consultando o CalangoGPT.'
                  : answer ? 'Resposta pronta no painel.' : ''}
              </p>
              {busy && !answer && (
                <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
                  {caliWaitingLabel({
                    tools: detectReadTools(question, suggestedSpecialty),
                  })}…
                </p>
              )}
              {answer && (
                <div className="mt-3 max-h-[42vh] overflow-y-auto pr-1">
                  <p className="mb-1 break-words text-[11px] font-bold uppercase tracking-widest text-yellow-800 dark:text-calango">
                    {answer.origin}
                    {caliToolAreaLabels(answer.deniedTools).length
                      ? ` · sem acesso: ${caliToolAreaLabels(answer.deniedTools).join(', ')}` : ''}
                  </p>
                  <CaliMarkdown text={answer.markdown} citations={answer.citations} />
                  <CaliCards cards={visibleCaliCards(answer.cards, answer.question ?? '')} />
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
      {(!suppressed || open) && (
      <button
        ref={toggleRef}
        type="button"
        aria-label={toggleLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="assistente-painel"
        title="Assistente: Dicas e CalangoGPT"
        className="relative flex items-center gap-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-calango"
        onClick={() => {
          setOpen((value) => !value);
          if (!open) {
            setMascot('greeting');
            setTimeout(() => setMascot('idle'), 1800);
          }
        }}
      >
        <span className="relative grid h-11 w-11 place-items-center rounded-lg border border-calango/70 bg-carbon-900 transition hover:scale-105 motion-reduce:transition-none motion-reduce:hover:scale-100">
          <Image
            src="/mascote-calangotec.png"
            alt=""
            width={96}
            height={178}
            sizes="24px"
            className="h-8 w-auto object-contain"
          />
          {badge > 0 && (
            <span
              aria-hidden
              className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white dark:ring-carbon-950"
            >
              {badge > 9 ? '9+' : badge}
            </span>
          )}
        </span>
        <span
          aria-hidden
          className="hidden text-xs font-semibold text-neutral-800 dark:text-neutral-100 2xl:block"
        >
          Assistente
        </span>
      </button>
      )}
    </div>
  );
}
