'use client';

// Peças compartilhadas do CalangoGPT: mascote com estados reais, selo de modo
// honesto, cards/citações e status do provedor. Sem botão de perguntar
// próprio: a porta única é o launcher, que envia especialidade e
// referência da entidade em tela (G3).

import Image from 'next/image';
import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  describeCaliLimits, type CaliProviderStatus,
} from '@/lib/cali';
import type { AiCard, AiCitation } from '@/lib/types';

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
        sizes={`${Math.max(24, Math.round(size * 0.55))}px`}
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

/** Status do servidor (modo e limites restantes em agregados).
 *  Sob demanda (OR4): só busca quando enabled, para o launcher não
 *  chamar /api/cali/status em toda tela; a conversa e os painéis do
 *  CalangoGPT habilitam ao montar, o painel Perguntar ao abrir.
 *  refresh() relê após cada resposta e devolve o status lido, para
 *  quem pergunta sem status carregado usar o valor real. Falha ao
 *  ler o status é modo não verificado declarado (G1), nunca modo
 *  local com custo zero presumido. */
export function useCaliStatus(enabled = true): {
  status: CaliProviderStatus | null;
  refresh: () => Promise<CaliProviderStatus | null>;
} {
  const [status, setStatus] = useState<CaliProviderStatus | null>(null);
  const refresh = useCallback(async () => {
    const unverified = {
      mode: 'nao-verificado', externalSearchConfigured: false,
      embeddingsConfigured: false,
    } as CaliProviderStatus;
    try {
      const r = await fetch('/api/cali/status');
      const json = r.ok
        ? await r.json() as CaliProviderStatus
        : unverified;
      setStatus(json);
      return json;
    } catch {
      setStatus(unverified);
      return unverified;
    }
  }, []);
  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);
  return { status, refresh };
}

/** Limites restantes do servidor, em agregados: usos de provedor
 *  da pessoa hoje e orçamento global da equipe. O cliente não conta
 *  mensagem própria nem soma subconjunto: contagem oficial é a da
 *  reserva atômica no banco, e mensagem local não consome cota.
 *  Desconhecido é declarado, nunca vira número. */
export function CaliLimitsStrip({
  status,
}: {
  status: CaliProviderStatus | null;
}) {
  const lines = describeCaliLimits(status?.limits);
  const summary = [
    lines.some((line) => line.includes('não verificados'))
      ? 'provedor não verificado' : null,
    lines.some((line) => line.includes('não calculável'))
      ? 'custo desconhecido' : null,
  ].filter(Boolean).join(' · ');
  return (
    <details className="rounded-lg border border-neutral-300 px-3 py-2 text-xs leading-relaxed text-neutral-600 dark:border-carbon-700 dark:text-neutral-300">
      <summary className="cursor-pointer break-words">
        <span className="font-bold uppercase tracking-widest">Limites</span>
        {summary ? ` · ${summary}` : ''}
      </summary>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {lines.map((line) => (
          <li key={line} className="break-words">{line}</li>
        ))}
      </ul>
    </details>
  );
}

export function CaliModeBadge({ status }: { status: CaliProviderStatus | null }) {
  if (!status) {
    return (
      <span className="inline-flex max-w-full items-center gap-1.5 break-words rounded-full border border-neutral-400 px-2.5 py-1 text-left text-[11px] font-bold uppercase leading-snug tracking-wide text-neutral-600 dark:text-neutral-400">
        Verificando modo…
      </span>
    );
  }
  if (status.mode === 'nao-verificado') {
    return (
      <span className="inline-flex max-w-full items-center gap-1.5 break-words rounded-full border border-red-500/60 bg-red-500/10 px-2.5 py-1 text-left text-[11px] font-bold uppercase leading-snug tracking-wide text-red-700 dark:text-red-300"
        title="A leitura do status do servidor falhou: não foi possível confirmar se há provedor configurado. Nada aqui declara modo local nem custo zero.">
        Modo não verificado · status indisponível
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

/** Fontes numeradas e clicáveis em chip pequeno (V2): [n] no texto da
 *  resposta aponta para o item [n] daqui, que abre o registro de
 *  origem. Link só interno (/) ou https; href gravado fora disso vira
 *  texto, nunca link clicável. */
export function CaliCitations({ citations }: { citations: AiCitation[] }) {
  if (!citations.length) return null;
  return (
    <div className="mt-3">
      <p className="sr-only">Fontes da resposta</p>
      <ol className="flex flex-wrap gap-1.5" aria-label="Fontes">
        {citations.map((c, i) => {
          const inner = (
            <>
              <span className="font-bold">[{i + 1}]</span>{' '}
              {c.kind !== 'interno' && <>{SOURCE_LABELS[c.kind]}: </>}{c.label}
              {c.detail ? <span className="text-neutral-600 dark:text-neutral-400"> · {c.detail}</span> : null}
            </>
          );
          const cls = 'inline-flex min-h-8 max-w-full items-center gap-1 rounded-full border border-neutral-300 px-2.5 py-1 text-left text-xs leading-snug dark:border-carbon-600';
          return (
            <li key={`${c.label}-${i}`} className="min-w-0 max-w-full">
              {c.href?.startsWith('/') ? (
                <Link href={c.href} className={`${cls} hover:border-calango-dark hover:text-yellow-800 dark:hover:text-calango`}>
                  <span className="min-w-0 break-words">{inner}</span>
                </Link>
              ) : c.href && /^https:\/\//.test(c.href) ? (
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
      </ol>
    </div>
  );
}

/** Cartão de dados em faixa integrada ao fluxo (V2): números em linha,
 *  Abrir à direita, sem moldura pesada nem título repetindo o texto.
 *  Quem decide se o cartão aparece é visibleCaliCards, na conversa:
 *  só acionável ou número pedido diferente de zero. A prévia de
 *  escrita continua o único cartão destacado do centro. */
export function CaliCards({ cards }: { cards: AiCard[] }) {
  if (!cards.length) return null;
  return (
    <div className="mt-3 space-y-2">
      {cards.map((card, i) => (
        <section key={`${card.title}-${i}`}
          aria-label={card.title}
          className="min-w-0 rounded-xl border-l-4 border-calango bg-neutral-100/80 px-3 py-2.5 dark:bg-carbon-850">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
            {card.indicators && card.indicators.length > 0 && (
              <dl className="flex min-w-0 flex-wrap gap-x-5 gap-y-1.5">
                {card.indicators.map((ind) => (
                  <div key={ind.label} className="min-w-0">
                    <dt className="break-words text-[11px] uppercase leading-snug tracking-wide text-neutral-600 dark:text-neutral-400">{ind.label}</dt>
                    <dd className="break-words text-lg font-bold leading-tight">{ind.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {card.href && (
              <Link href={card.href} className="ml-auto inline-flex min-h-10 shrink-0 items-center px-2 text-sm font-semibold text-yellow-800 underline dark:text-calango">
                Abrir
              </Link>
            )}
          </div>
          {card.lines && card.lines.length > 0 && (
            <ul className="mt-1.5 space-y-1 text-sm text-neutral-700 dark:text-neutral-300">
              {card.lines.map((line, j) => <li key={j} className="break-words leading-relaxed">{line}</li>)}
            </ul>
          )}
          {card.bars && card.bars.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {card.bars.map((bar) => (
                <li key={bar.label} className="text-xs">
                  <span className="mb-0.5 flex flex-wrap justify-between gap-2">
                    <span className="min-w-0 break-words">{bar.label}</span>
                    <span className="shrink-0 font-bold">{bar.value}/{bar.max}</span>
                  </span>
                  <span
                    role="progressbar"
                    aria-label={bar.label}
                    aria-valuemin={0}
                    aria-valuemax={bar.max}
                    aria-valuenow={bar.value}
                    className="block h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-700">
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
            <div className="mt-2 max-w-full overflow-x-auto">
              <table className="w-full min-w-[320px] text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-300 text-[10px] uppercase tracking-widest text-neutral-600 dark:text-neutral-400 dark:border-carbon-700">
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
