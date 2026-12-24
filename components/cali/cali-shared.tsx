'use client';

// Peças compartilhadas do CalangoGPT: mascote com estados reais, selo de modo
// honesto, cards/citações, botão "Perguntar ao CalangoGPT" e status do provedor.

import Image from 'next/image';
import Link from 'next/link';
import { Bot, ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CaliProviderStatus } from '@/lib/cali';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import type { AiCard, AiCitation } from '@/lib/types';
import { cardCls } from '../ui';

export type MascotState =
  | 'idle' | 'greeting' | 'listening' | 'thinking' | 'searching'
  | 'analyzing' | 'writing' | 'success' | 'warning' | 'error' | 'celebration';

export const MASCOT_LABELS: Record<MascotState, string> = {
  idle: 'CalangoGPT pronta',
  greeting: 'CalangoGPT cumprimentando',
  listening: 'CalangoGPT ouvindo você digitar',
  thinking: 'CalangoGPT consultando ferramentas',
  searching: 'CalangoGPT buscando na base indexada',
  analyzing: 'CalangoGPT analisando registros',
  writing: 'CalangoGPT escrevendo a resposta',
  success: 'CalangoGPT concluiu',
  warning: 'CalangoGPT com um aviso',
  error: 'CalangoGPT encontrou um erro',
  celebration: 'CalangoGPT celebrando',
};

const MASCOT_ANIM: Record<MascotState, string> = {
  idle: '', greeting: 'cali-bob', listening: 'cali-tilt',
  thinking: 'cali-pulse', searching: 'cali-scan', analyzing: 'cali-pulse',
  writing: 'cali-bob', success: 'cali-pop', warning: 'cali-shake',
  error: 'cali-shake', celebration: 'cali-jump',
};

/** Mascote transparente oficial como avatar. Estado vem de evento real
 *  (digitando, ferramenta rodando, streaming, erro) — nunca finge
 *  processamento. Movimento reduzido: preferência do sistema ou do usuário. */
export function CaliMascot({
  state, size = 72, reducedMotion = false,
}: {
  state: MascotState; size?: number; reducedMotion?: boolean;
}) {
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full border-2 border-calango bg-carbon-900 ${
        reducedMotion ? '' : MASCOT_ANIM[state]}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={MASCOT_LABELS[state]}
      title={MASCOT_LABELS[state]}
    >
      <Image
        src="/mascote-calangotec.png"
        alt=""
        width={size}
        height={Math.round(size * 1.4)}
        className="h-[92%] w-auto object-contain"
        priority={size > 90}
      />
      {(state === 'thinking' || state === 'searching' || state === 'analyzing') && (
        <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-calango text-[10px] font-bold text-black" aria-hidden>
          …
        </span>
      )}
    </span>
  );
}

export function useCaliStatus(): CaliProviderStatus | null {
  const [status, setStatus] = useState<CaliProviderStatus | null>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/cali/status')
      .then(async (r) => {
        // Status exige ai.use com Supabase: sem sessão/permissão, o modo
        // declarado na UI é o local (nunca provedor presumido).
        if (!r.ok) {
          return {
            mode: 'local', externalSearchConfigured: false,
            embeddingsConfigured: false,
          } as CaliProviderStatus;
        }
        return await r.json() as CaliProviderStatus;
      })
      .then((json) => { if (alive) setStatus(json); })
      .catch(() => {
        if (alive) {
          setStatus({ mode: 'local', externalSearchConfigured: false, embeddingsConfigured: false });
        }
      });
    return () => { alive = false; };
  }, []);
  return status;
}

export function CaliModeBadge({ status }: { status: CaliProviderStatus | null }) {
  if (!status) {
    return (
      <span className="inline-flex max-w-full items-center gap-1.5 break-words rounded-full border border-neutral-400 px-2.5 py-1 text-left text-[11px] font-bold uppercase leading-snug tracking-wide text-neutral-600 dark:text-neutral-400">
        Verificando modo…
      </span>
    );
  }
  if (status.mode === 'local') {
    return (
      <span className="inline-flex max-w-full items-center gap-1.5 break-words rounded-full border border-calango/60 bg-calango/15 px-2.5 py-1 text-left text-[11px] font-bold uppercase leading-snug tracking-wide text-yellow-800 dark:text-calango"
        title="Sem provedor configurado no servidor: respostas determinísticas das ferramentas internas, custo zero.">
        Modo local · sem provedor · custo zero
      </span>
    );
  }
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 break-words rounded-full border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-left text-[11px] font-bold uppercase leading-snug tracking-wide text-emerald-700 dark:text-emerald-300"
      title={status.externalProcessingNotice}>
      Provedor: {status.provider} · {status.model}
    </span>
  );
}

const SOURCE_LABELS: Record<AiCitation['kind'], string> = {
  interno: 'Registro interno',
  documento: 'Documento',
  conhecimento_geral: 'Conhecimento geral',
  externo: 'Fonte externa',
  inferencia: 'Inferência',
};

export function CaliCitations({ citations }: { citations: AiCitation[] }) {
  if (!citations.length) return null;
  return (
    <div className="mt-3 border-t border-neutral-200 pt-2 dark:border-carbon-700">
      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
        Fontes
      </p>
      <ul className="flex flex-wrap gap-1.5">
        {citations.map((c, i) => {
          const inner = (
            <>
              <span className="font-bold">{SOURCE_LABELS[c.kind]}:</span> {c.label}
              {c.detail ? <span className="text-neutral-600 dark:text-neutral-400"> · {c.detail}</span> : null}
            </>
          );
          const cls = 'inline-flex max-w-full items-center gap-1 rounded-full border border-neutral-300 px-2.5 py-1 text-left text-xs leading-snug dark:border-carbon-600';
          return (
            <li key={`${c.label}-${i}`} className="min-w-0 max-w-full">
              {c.href?.startsWith('/') ? (
                <Link href={c.href} className={`${cls} hover:border-calango-dark hover:text-yellow-800 dark:hover:text-calango`}>
                  <span className="min-w-0 break-words">{inner}</span>
                </Link>
              ) : c.href ? (
                <a href={c.href} target="_blank" rel="noreferrer noopener" className={`${cls} hover:border-calango-dark`}>
                  <span className="min-w-0 break-words">{inner}</span>
                  <ExternalLink size={12} aria-hidden className="shrink-0" />
                </a>
              ) : (
                <span className={cls}><span className="min-w-0 break-words">{inner}</span></span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function CaliCards({ cards }: { cards: AiCard[] }) {
  if (!cards.length) return null;
  return (
    <div className="mt-3 grid gap-2 sm:grid-cols-2">
      {cards.map((card, i) => (
        <section key={`${card.title}-${i}`} className={`${cardCls} min-w-0 p-3`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h4 className="min-w-0 flex-1 basis-40 break-words text-sm font-bold leading-snug">{card.title}</h4>
            {card.href && (
              <Link href={card.href} className="shrink-0 text-xs font-semibold text-yellow-800 underline dark:text-calango">
                Abrir
              </Link>
            )}
          </div>
          {card.indicators && (
            <dl className="mt-2 grid grid-cols-2 gap-2">
              {card.indicators.map((ind) => (
                <div key={ind.label} className="min-w-0">
                  <dt className="break-words text-[11px] uppercase leading-snug tracking-wide text-neutral-600 dark:text-neutral-400">{ind.label}</dt>
                  <dd className="break-words font-display text-xl font-bold leading-tight">{ind.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {card.lines && (
            <ul className="mt-1.5 space-y-1 text-sm text-neutral-600 dark:text-neutral-300">
              {card.lines.map((line, j) => <li key={j} className="break-words leading-relaxed">{line}</li>)}
            </ul>
          )}
          {card.bars && (
            <ul className="mt-2 space-y-1.5">
              {card.bars.map((bar) => (
                <li key={bar.label} className="text-xs">
                  <span className="mb-0.5 flex flex-wrap justify-between gap-2">
                    <span className="min-w-0 break-words">{bar.label}</span>
                    <span className="shrink-0 font-bold">{bar.value}/{bar.max}</span>
                  </span>
                  <span className="block h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-700">
                    <span
                      className="block h-full bg-calango"
                      style={{ width: `${bar.max ? Math.min(100, (bar.value / bar.max) * 100) : 0}%` }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          )}
          {card.table && (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[360px] text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-300 text-[10px] uppercase tracking-widest text-neutral-500 dark:border-carbon-700">
                    {card.table.headers.map((h) => <th key={h} scope="col" className="min-w-24 break-words py-1 pr-2 leading-snug">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {card.table.rows.map((row, r) => (
                    <tr key={r} className="border-b border-neutral-200 dark:border-carbon-800">
                      {row.map((cell, c) => <td key={c} className="min-w-24 break-words py-1 pr-2 leading-snug">{cell}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

/** Botão "Perguntar ao CalangoGPT" com contexto do módulo. Some sem ai.use. */
export function AskCaliButton({
  contextKind, contextId, contextLabel, question, specialty,
}: {
  contextKind: string;
  contextId?: string;
  contextLabel: string;
  question?: string;
  specialty?: string;
}) {
  const { currentUser } = useHub();
  if (!can(currentUser, 'ai.use')) return null;
  const params = new URLSearchParams({
    aba: 'conversa',
    contexto: JSON.stringify([{ kind: contextKind, id: contextId, label: contextLabel }]),
  });
  if (question) params.set('pergunta', question);
  if (specialty) params.set('especialidade', specialty);
  return (
    <Link
      href={`/cali?${params.toString()}`}
      className="inline-flex min-h-10 max-w-full items-center justify-center gap-2 rounded-lg border border-calango/60 bg-calango/10 px-3 py-2 text-center text-sm font-bold leading-snug text-yellow-800 transition hover:bg-calango hover:text-black dark:text-calango dark:hover:text-black"
      title={`Perguntar ao CalangoGPT sobre ${contextLabel}`}
    >
      <Bot size={16} aria-hidden className="shrink-0" /> Perguntar ao CalangoGPT
    </Link>
  );
}
