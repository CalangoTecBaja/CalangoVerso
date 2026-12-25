'use client';

// Painel flutuante do CalangoGPT (ondas A/B): botão "CalangoGPT" no
// canto inferior direito, sempre em modo local e sem histórico. Responde
// com as mesmas ferramentas/permissões da página /cali; conversa
// completa fica no hub. Coordenação com o mascote de Dicas: um painel
// por vez (PAINEL_FLUTUANTE_EVENT), Esc/clique fora com foco devolvido,
// fecha e limpa ao trocar de tela, estado chaveado por usuário.
// Preferências unificadas por usuário: mostrar/ocultar, silêncio
// (some com as sugestões) e movimento reduzido
// valem aqui e no companheiro. Painel nunca abre sozinho, exceto pelo
// clique declarado em "Perguntar sobre esta dica".

import { Expand, Send, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import {
  answerLocal, caliActor, contextualSuggestions,
} from '@/lib/cali';
import { screenContext } from '@/lib/contexto-tela';
import {
  PAINEL_FLUTUANTE_EVENT, PERGUNTAR_DICA_EVENT,
  type PainelFlutuanteDetail, type PerguntaDicaDetail,
} from '@/lib/mascote-prefs';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import { MascotePrefsFields, useMascotePrefs } from '../mascote-prefs';
import { btnGhost, btnPrimary, inputCls } from '../ui';
import {
  CaliCards, CaliCitations, CaliMascot, CaliModeBadge, useCaliStatus,
  type MascotState,
} from './cali-shared';
import { CaliMarkdown } from './markdown';

function announcePanelOpen() {
  window.dispatchEvent(new CustomEvent<PainelFlutuanteDetail>(
    PAINEL_FLUTUANTE_EVENT, { detail: { panel: 'calangogpt' } },
  ));
}

/** Foco não se perde quando o botão some: vai para o conteúdo principal. */
function focusMain() {
  const main = document.querySelector('main');
  if (!main) return;
  if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
  (main as HTMLElement).focus({ preventScroll: true });
}

export function CaliWidget() {
  const { data, currentUser } = useHub();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { status } = useCaliStatus();
  const { prefs, prefsLoaded, updatePrefs } = useMascotePrefs(currentUser?.id);
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<ReturnType<typeof answerLocal> | null>(null);
  const [mascot, setMascot] = useState<MascotState>('idle');
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const routeRef = useRef<string | null>(null);
  const userRef = useRef<string | null>(null);
  const actor = useMemo(() => caliActor(currentUser), [currentUser]);
  const silenced = prefs.silenced;

  const ask = useCallback((raw?: string) => {
    const text = (raw ?? question).trim();
    if (!text) return;
    setMascot('thinking');
    // Ferramenta local determinística; com provedor, a conversa completa
    // (streaming) fica em /cali. O painel não finge processamento.
    const result = answerLocal(data, actor, text, 'automatico', [
      { kind: 'geral', label: 'Geral' },
    ]);
    setAnswer(result);
    setQuestion('');
    setMascot(result.deniedTools.length ? 'warning' : 'success');
    setTimeout(() => setMascot('idle'), 2200);
  }, [data, actor, question]);

  // Trocar de tela fecha e limpa: resposta da tela anterior não fica
  // pendurada sobre o conteúdo novo.
  useEffect(() => {
    if (routeRef.current === null) {
      routeRef.current = pathname ?? '';
      return;
    }
    if (routeRef.current !== (pathname ?? '')) {
      routeRef.current = pathname ?? '';
      setOpen(false);
      setAnswer(null);
      setQuestion('');
    }
  }, [pathname]);

  // Estado chaveado por usuário: trocar de conta limpa pergunta/resposta.
  useEffect(() => {
    const id = currentUser?.id ?? null;
    if (userRef.current !== null && userRef.current !== id) {
      setOpen(false);
      setAnswer(null);
      setQuestion('');
    }
    userRef.current = id;
  }, [currentUser?.id]);

  // Exclusão mútua: o painel de Dicas abriu, este fecha sem roubar foco.
  useEffect(() => {
    const onPanel = (event: Event) => {
      const detail = (event as CustomEvent<PainelFlutuanteDetail>).detail;
      if (detail?.panel === 'dicas') setOpen(false);
    };
    window.addEventListener(PAINEL_FLUTUANTE_EVENT, onPanel);
    return () => window.removeEventListener(PAINEL_FLUTUANTE_EVENT, onPanel);
  }, []);

  // "Perguntar sobre esta dica": pergunta fixa de catálogo, clique
  // declarado no companheiro. Abre e responde no modo local.
  useEffect(() => {
    const onAsk = (event: Event) => {
      const detail = (event as CustomEvent<PerguntaDicaDetail>).detail;
      if (!detail?.question) return;
      announcePanelOpen();
      setOpen(true);
      ask(detail.question);
    };
    window.addEventListener(PERGUNTAR_DICA_EVENT, onAsk);
    return () => window.removeEventListener(PERGUNTAR_DICA_EVENT, onAsk);
  }, [ask]);

  const closeAndRefocus = useCallback(() => {
    setOpen(false);
    toggleRef.current?.focus();
  }, []);

  // Esc e clique fora fecham, com o mesmo comportamento do companheiro.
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

  if (!can(currentUser, 'ai.use')) return null;
  if (pathname?.startsWith('/cali')) return null;
  // Oculto é oculto: reativação em Administração › Configurações,
  // sem botão de ressurreição ocupando a tela.
  if (!prefsLoaded || !prefs.widgetVisible) return null;

  // Sugestões reais da tela atual, filtradas pela permissão (sem dado
  // de registro na pergunta). Silêncio compartilhado some com elas, e
  // aba restrita não gera sugestão do módulo (contexto de tela único).
  const screen = screenContext({
    pathname: pathname ?? '/',
    aba: searchParams.get('aba'),
    has: (permission) => can(currentUser, permission),
  });
  const screenSuggestions = silenced || !screen.permitted
    ? []
    : contextualSuggestions(pathname, actor, 4);

  return (
    <div
      ref={rootRef}
      className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-3 z-40 flex flex-col items-end gap-2 print:hidden lg:bottom-4"
    >
      {open && (
        <section
          id="calangogpt-widget-painel"
          role="dialog"
          aria-label="Painel rápido do CalangoGPT"
          className="density-card max-h-[min(560px,calc(100dvh-10rem-env(safe-area-inset-bottom)))] w-[min(calc(100vw-1.5rem),380px)] overflow-y-auto rounded-2xl border border-calango/50 bg-white shadow-2xl dark:bg-carbon-850"
        >
          <div className="flex items-center gap-3">
            <CaliMascot state={mascot} size={52} reducedMotion={prefs.reducedMotion} />
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-lg font-bold uppercase leading-none">CalangoGPT</h2>
              <CaliModeBadge status={status} />
              <p className="mt-1 break-words text-[11px] leading-snug text-neutral-500">
                Aqui, só modo local. Provedor na conversa completa.
              </p>
            </div>
            <Link href="/cali" className={btnGhost} aria-label="Abrir CalangoGPT completa" title="Abrir CalangoGPT completa">
              <Expand size={15} />
            </Link>
            <button
              ref={closeRef}
              type="button"
              className={btnGhost}
              aria-label="Fechar painel do CalangoGPT"
              onClick={closeAndRefocus}
            >
              <X size={15} />
            </button>
          </div>
          {screenSuggestions.length > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-widest text-neutral-500">
                Sugestões desta tela
              </p>
              <div className="flex flex-wrap gap-1.5">
                {screenSuggestions.map((s) => (
                  <button key={s.question} type="button"
                    className="density-target max-w-full break-words rounded-full border border-neutral-300 px-2.5 py-1 text-left text-xs leading-snug hover:border-calango-dark dark:border-carbon-600"
                    onClick={() => ask(s.question)}>
                    {s.question}
                  </button>
                ))}
              </div>
            </div>
          )}
          {answer && (
            <div className="mt-3 max-h-[42vh] overflow-y-auto pr-1">
              <p className="mb-1 text-[11px] font-bold uppercase tracking-widest text-yellow-800 dark:text-calango">
                Local · custo zero · {answer.toolsUsed.join(', ') || 'sem ferramentas'}
                {answer.deniedTools.length
                  ? ` · sem acesso: ${answer.deniedTools.join(', ')}` : ''}
              </p>
              <CaliMarkdown text={answer.markdown} citations={answer.citations} />
              <CaliCards cards={answer.cards} />
              <CaliCitations citations={answer.citations} />
            </div>
          )}
          <div className="mt-3 flex gap-1.5">
            <input value={question} className={inputCls}
              placeholder="Pergunte ao CalangoGPT…"
              aria-label="Pergunta rápida para o CalangoGPT"
              onChange={(e) => {
                setQuestion(e.target.value);
                setMascot(e.target.value ? 'listening' : 'idle');
              }}
              onKeyDown={(e) => { if (e.key === 'Enter') ask(); }} />
            <button type="button" className={btnPrimary} disabled={!question.trim()}
              onClick={() => ask()} aria-label="Perguntar">
              <Send size={15} />
            </button>
          </div>
          <div className="mt-3 border-t border-neutral-200 pt-3 dark:border-carbon-700">
            <MascotePrefsFields
              prefs={prefs}
              compact
              compactHideLabel="Ocultar CalangoGPT"
              onChange={(patch) => {
                // No widget, "ocultar" do bloco compacto é o próprio
                // widget; a frequência é o silêncio compartilhado.
                if (patch.visible === false) {
                  updatePrefs({ widgetVisible: false });
                  setOpen(false);
                  focusMain();
                  return;
                }
                updatePrefs(patch);
              }}
            />
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-neutral-500">
              <label className="density-target flex min-h-10 items-center gap-1">
                <input type="checkbox" checked={prefs.reducedMotion}
                  onChange={(e) => updatePrefs({
                    reducedMotion: e.target.checked,
                  })} />
                Movimento reduzido
              </label>
              <Link href="/cali" className="density-target inline-flex min-h-10 items-center font-semibold text-yellow-800 underline dark:text-calango">
                Conversa completa
              </Link>
            </div>
            <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Reative em{' '}
              <Link
                href="/administracao?aba=configuracoes"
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
        aria-label={open ? 'Fechar CalangoGPT' : 'Abrir CalangoGPT'}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="calangogpt-widget-painel"
        className="flex flex-col items-center gap-0.5"
        onClick={() => {
          if (!open) announcePanelOpen();
          setOpen((value) => !value);
          setMascot('greeting');
          setTimeout(() => setMascot('idle'), 1800);
        }}
      >
        <span className="rounded-full shadow-xl ring-2 ring-calango/60 transition hover:scale-105 motion-reduce:transition-none motion-reduce:hover:scale-100">
          <CaliMascot state={mascot} size={60} reducedMotion={prefs.reducedMotion} />
        </span>
        <span
          aria-hidden
          className="rounded-full bg-carbon-900 px-2 py-0.5 text-[10px] font-bold uppercase leading-none tracking-wide text-calango shadow"
        >
          CalangoGPT
        </span>
      </button>
    </div>
  );
}
