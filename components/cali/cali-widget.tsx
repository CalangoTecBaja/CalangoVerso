'use client';

// Painel flutuante do CalangoGPT: mascote expansível em qualquer tela, com
// visibilidade e movimento reduzido configuráveis (preferência local,
// sem nenhum segredo). Responde com as mesmas ferramentas/permissões da
// página /cali; conversa completa fica no hub.

import { Expand, Send, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  answerLocal, caliActor, contextualSuggestions,
} from '@/lib/cali';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import { btnGhost, btnPrimary, inputCls } from '../ui';
import {
  CaliCards, CaliCitations, CaliMascot, CaliModeBadge, useCaliStatus,
  type MascotState,
} from './cali-shared';
import { CaliMarkdown } from './markdown';

const PREF_KEY = 'calangoverso-cali-widget-v1';

export function CaliWidget() {
  const { data, currentUser } = useHub();
  const pathname = usePathname();
  const { status } = useCaliStatus();
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<ReturnType<typeof answerLocal> | null>(null);
  const [mascot, setMascot] = useState<MascotState>('idle');
  const actor = useMemo(() => caliActor(currentUser), [currentUser]);

  useEffect(() => {
    try {
      const prefs = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as {
        hidden?: boolean; reducedMotion?: boolean;
      };
      setHidden(Boolean(prefs.hidden));
      setReducedMotion(Boolean(prefs.reducedMotion));
    } catch { /* preferência ilegível: padrão visível */ }
  }, []);

  function savePrefs(next: { hidden: boolean; reducedMotion: boolean }) {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(next)); } catch { /* ignora */ }
  }

  if (!can(currentUser, 'ai.use')) return null;
  if (pathname?.startsWith('/cali')) return null;

  if (hidden) {
    return (
      <button type="button"
        className="fixed bottom-20 right-3 z-40 rounded-full border border-calango/60 bg-carbon-900 px-3 py-1.5 text-xs font-bold text-calango shadow-lg lg:bottom-4"
        onClick={() => {
          setHidden(false);
          savePrefs({ hidden: false, reducedMotion });
        }}>
        Mostrar CalangoGPT
      </button>
    );
  }

  // Sugestões reais da tela atual, filtradas pela permissão (sem dado
  // de registro na pergunta).
  const screenSuggestions = contextualSuggestions(pathname, actor, 4);

  function ask(raw?: string) {
    const text = (raw ?? question).trim();
    if (!text) return;
    setMascot('thinking');
    // Ferramenta local determinística; com provedor, a conversa completa
    // (streaming) fica em /cali — o painel não finge processamento.
    const result = answerLocal(data, actor, text, 'automatico', [
      { kind: 'geral', label: 'Geral' },
    ]);
    setAnswer(result);
    setQuestion('');
    setMascot(result.deniedTools.length ? 'warning' : 'success');
    setTimeout(() => setMascot('idle'), 2200);
  }

  return (
    <div className="fixed bottom-20 right-3 z-40 flex flex-col items-end gap-2 lg:bottom-4">
      {open && (
        <section
          aria-label="Painel rápido do CalangoGPT"
          className="w-[min(92vw,380px)] rounded-2xl border border-calango/50 bg-white p-4 shadow-2xl dark:bg-carbon-850"
        >
          <div className="flex items-center gap-3">
            <CaliMascot state={mascot} size={52} reducedMotion={reducedMotion} />
            <div className="min-w-0 flex-1">
              <p className="font-display text-lg font-bold uppercase leading-none">CalangoGPT</p>
              <p className="truncate text-xs text-neutral-500">
                A inteligência por trás de cada conquista.
              </p>
              <CaliModeBadge status={status} />
              <p className="mt-1 break-words text-[11px] leading-snug text-neutral-500">
                Painel rápido responde em modo local identificado
                (ferramentas internas, custo zero)
                {status?.mode === 'provedor'
                  ? '; o provedor é usado na conversa completa.'
                  : '.'}
              </p>
            </div>
            <Link href="/cali" className={btnGhost} aria-label="Abrir CalangoGPT completa" title="Abrir CalangoGPT completa">
              <Expand size={15} />
            </Link>
            <button type="button" className={btnGhost} aria-label="Fechar painel do CalangoGPT"
              onClick={() => setOpen(false)}>
              <X size={15} />
            </button>
          </div>
          {screenSuggestions.length > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-widest text-neutral-500">
                Sugestões desta tela, para o seu acesso
              </p>
              <div className="flex flex-wrap gap-1.5">
                {screenSuggestions.map((s) => (
                  <button key={s.question} type="button"
                    className="max-w-full break-words rounded-full border border-neutral-300 px-2.5 py-1 text-left text-xs leading-snug hover:border-calango-dark dark:border-carbon-600"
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
                Modo local · ferramentas: {answer.toolsUsed.join(', ') || 'nenhuma'}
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
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-neutral-500">
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={reducedMotion}
                onChange={(e) => {
                  setReducedMotion(e.target.checked);
                  savePrefs({ hidden, reducedMotion: e.target.checked });
                }} />
              Movimento reduzido
            </label>
            <button type="button" className="hover:text-yellow-800 dark:hover:text-calango"
              onClick={() => {
                setHidden(true);
                setOpen(false);
                savePrefs({ hidden: true, reducedMotion });
              }}>
              Ocultar CalangoGPT
            </button>
            <Link href="/cali" className="font-semibold text-yellow-800 underline dark:text-calango">
              Conversa completa, memória e ações
            </Link>
          </div>
        </section>
      )}
      <button type="button"
        aria-label={open ? 'Fechar CalangoGPT' : 'Abrir CalangoGPT'}
        aria-expanded={open}
        className="rounded-full shadow-xl ring-2 ring-calango/60 transition hover:scale-105"
        onClick={() => {
          setOpen((o) => !o);
          setMascot('greeting');
          setTimeout(() => setMascot('idle'), 1800);
        }}>
        <CaliMascot state={mascot} size={60} reducedMotion={reducedMotion} />
      </button>
    </div>
  );
}
