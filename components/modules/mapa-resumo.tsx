'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import {
  embeddedWaitingSummary, ENTITY_LABELS, getGraph,
  type EmbeddedWaitingEntry, type EmbeddedWaitingSummary,
} from '@/lib/graph';
import { fmtDate } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { Pill, SectionBlock } from './shared';

// MP2: resumo embutido onde se decide. Lista calculada do mesmo motor
// da aba Mapa (lib/graph.ts), sem desenho novo. O link leva à cadeia
// completa já recortada neste escopo. Sem permissão da aba, a lista
// continua valendo pelo cadastro visível e o link some, sem botão morto.

const linkCls = 'font-bold text-yellow-800 hover:underline dark:text-calango';

function dueLabel(entry: EmbeddedWaitingEntry): string | null {
  if (!entry.waiting.dueAt) return null;
  return Number.isNaN(new Date(entry.waiting.dueAt).getTime())
    ? null
    : `prazo ${fmtDate(entry.waiting.dueAt)}`;
}

function EntryList({
  title, entries, emptyText, render,
}: {
  title: string;
  entries: EmbeddedWaitingEntry[];
  emptyText: string;
  render: (entry: EmbeddedWaitingEntry) => string;
}) {
  const shown = entries.slice(0, 6);
  return (
    <div className="min-w-0">
      <h3 className="mb-1.5 text-xs font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
        {title} ({entries.length})
      </h3>
      {entries.length === 0 ? (
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          {emptyText}
        </p>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {shown.map((entry) => (
            <li
              key={`${entry.blocker.id}|${entry.waiting.id}`}
              className="flex flex-wrap items-center gap-1.5"
            >
              <span className="min-w-0 break-words">{render(entry)}</span>
              {entry.active && <Pill tone="red">travando agora</Pill>}
              {entry.waiting.overdue && <Pill tone="red">em atraso</Pill>}
              {dueLabel(entry) && (
                <span className="text-xs text-neutral-600 dark:text-neutral-400">
                  {dueLabel(entry)}
                </span>
              )}
            </li>
          ))}
          {entries.length > shown.length && (
            <li className="text-xs text-neutral-600 dark:text-neutral-400">
              Mais {entries.length - shown.length} na cadeia completa.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Resumo do escopo, para quem precisa decidir se a seção aparece
 *  (legado de aposentado só mostra com resíduo aberto). */
export function useEmbeddedWaitingSummary(
  kind: 'subsistema' | 'prototipo', id: string,
): EmbeddedWaitingSummary {
  const { data, currentUser } = useHub();
  return useMemo(() => {
    const graph = getGraph(data, {
      has: (permission) => can(currentUser, permission),
      userId: currentUser?.id,
    });
    return embeddedWaitingSummary(graph, { kind, id });
  }, [data, currentUser, kind, id]);
}

export function TravandoTravadoPor({
  kind, id, label, summary: provided, note,
}: {
  kind: 'subsistema' | 'prototipo';
  id: string;
  label: string;
  summary?: EmbeddedWaitingSummary;
  /** Declaração acima das listas, ex.: resíduo de carro aposentado. */
  note?: string;
}) {
  const { currentUser } = useHub();
  const computed = useEmbeddedWaitingSummary(kind, id);
  const summary = provided ?? computed;
  const canOpenMap = can(currentUser, 'engineering.view');

  return (
    <SectionBlock
      title="Travando / travado por"
      subtitle={summary.blocked.length
        ? `${summary.blocked.length} ${summary.blocked.length === 1 ? 'item bloqueado' : 'itens bloqueados'} em ${label}, pelo cadastro de dependências.`
        : `Nada bloqueado em ${label} pelo cadastro de dependências.`}
      action={canOpenMap ? (
        <Link href={summary.href} className={linkCls}>
          Ver a cadeia completa no Mapa
        </Link>
      ) : undefined}
    >
      {note && (
        <p className="mb-3 rounded-lg border border-amber-500/70 bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950">
          {note}
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <EntryList
          title="Travando"
          entries={summary.travando}
          emptyText="Nada daqui segura outra coisa no cadastro."
          render={(entry) => (
            `${entry.blocker.label} segura ${entry.waiting.label}`
            + ` (${ENTITY_LABELS[entry.waiting.type].toLowerCase()})`
          )}
        />
        <EntryList
          title="Travado por"
          entries={summary.travadoPor}
          emptyText="Nada daqui espera por outra coisa no cadastro."
          render={(entry) => (
            `${entry.waiting.label} espera ${entry.blocker.label}`
            + ` (${ENTITY_LABELS[entry.blocker.type].toLowerCase()})`
          )}
        />
      </div>
      {summary.travando.length === 0 && summary.travadoPor.length === 0 && (
        <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
          Sem dependência cadastrada, esta lista fica vazia. Ela não
          inventa espera que ninguém registrou.
        </p>
      )}
    </SectionBlock>
  );
}

