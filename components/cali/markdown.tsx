'use client';

// Markdown seguro do CalangoGPT: renderiza só os blocos de parseMarkdownSafe
// (lib/cali.ts) com elementos próprios. HTML/JS do modelo nunca vira DOM;
// link só interno (começando com /) ou https explícito com rel seguro.

import Link from 'next/link';
import type { ReactNode } from 'react';
import { parseMarkdownSafe } from '@/lib/cali';
import type { AiCitation } from '@/lib/types';

function inline(
  text: string, keyPrefix: string, citations: AiCitation[] = [],
): ReactNode[] {
  const parts: ReactNode[] = [];
  // [n] só vira link quando existe a fonte n da resposta (citação
  // numerada); marcador sem fonte continua texto — nada é inventado.
  const re = /(\*\*[^*]+\*\*|\*[^*\n]+\*|(?<![\w])_[^_\n]+_(?![\w])|`[^`]+`|\[[^\]]+\]\([^)]+\)|\[\d+\])/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${i++}`;
    if (token.startsWith('**')) {
      parts.push(<strong key={key}>{inline(token.slice(2, -2), key, citations)}</strong>);
    } else if ((token.startsWith('*') && token.endsWith('*'))
      || (token.startsWith('_') && token.endsWith('_'))) {
      parts.push(<em key={key}>{inline(token.slice(1, -1), key, citations)}</em>);
    } else if (token.startsWith('`')) {
      parts.push(
        <code key={key} className="rounded bg-neutral-200 px-1 py-0.5 text-[0.85em] dark:bg-carbon-800">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (/^\[\d+\]$/.test(token)) {
      const citation = citations[Number(token.slice(1, -1)) - 1];
      const href = citation?.href;
      if (citation && href?.startsWith('/')) {
        parts.push(
          <Link key={key} href={href} title={`Fonte: ${citation.label}`}
            className="font-bold text-yellow-800 underline dark:text-calango">
            {token}
          </Link>,
        );
      } else if (citation && href && /^https:\/\//.test(href)) {
        parts.push(
          <a key={key} href={href} target="_blank" rel="noreferrer noopener"
            title={`Fonte externa: ${citation.label}`}
            className="font-bold text-yellow-800 underline dark:text-calango">
            {token}
          </a>,
        );
      } else {
        parts.push(token);
      }
    } else {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const href = link?.[2] ?? '';
      if (link && href.startsWith('/')) {
        parts.push(
          <Link key={key} href={href} className="font-semibold text-yellow-800 underline dark:text-calango">
            {link[1]}
          </Link>,
        );
      } else if (link && /^https:\/\//.test(href)) {
        parts.push(
          <a key={key} href={href} target="_blank" rel="noreferrer noopener"
            className="font-semibold text-yellow-800 underline dark:text-calango">
            {link[1]}
          </a>,
        );
      } else {
        parts.push(token);
      }
    }
    last = match.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function CaliMarkdown({
  text, citations = [],
}: {
  text: string;
  /** Fontes numeradas da resposta: [n] no texto linka para citations[n-1]. */
  citations?: AiCitation[];
}) {
  const blocks = parseMarkdownSafe(text);
  return (
    <div className="space-y-3 text-[15px] leading-[1.7] sm:text-base">
      {blocks.map((block, i) => {
        const key = `b-${i}`;
        switch (block.type) {
          case 'heading': {
            // Título semântico para leitor de tela (G1): a resposta
            // vive dentro da página, então o topo vira h3 e o resto h4.
            // V2: título discreto em caixa normal, sem fonte display.
            // Display fica na marca e no estado de abertura.
            const cls = block.level <= 2
              ? 'pt-1 text-base font-bold leading-snug sm:text-lg'
              : 'pt-0.5 font-bold leading-snug';
            const Tag = block.level <= 2 ? 'h3' : 'h4';
            return <Tag key={key} className={cls}>{inline(block.text, key, citations)}</Tag>;
          }
          case 'list': {
            const Tag = block.ordered ? 'ol' : 'ul';
            const cls = block.ordered
              ? 'list-decimal space-y-1.5 pl-5' : 'list-disc space-y-1.5 pl-5';
            // Lista aninhada de verdade: item de nível maior entra
            // como sublista do item anterior.
            const renderItems = (
              items: typeof block.items, level: number, prefix: string,
            ): ReactNode[] => {
              const out: ReactNode[] = [];
              let j = 0;
              while (j < items.length) {
                const item = items[j];
                const children: typeof block.items = [];
                let k = j + 1;
                while (k < items.length && items[k].level > level) {
                  children.push(items[k]);
                  k += 1;
                }
                out.push(
                  <li key={`${prefix}-${j}`}>
                    {inline(item.text, `${prefix}-${j}`, citations)}
                    {children.length > 0 && (
                      <Tag className={cls}>
                        {renderItems(
                          children,
                          Math.min(...children.map((c) => c.level)),
                          `${prefix}-${j}`,
                        )}
                      </Tag>
                    )}
                  </li>,
                );
                j = k;
              }
              return out;
            };
            const baseLevel = block.items.length
              ? Math.min(...block.items.map((item) => item.level)) : 0;
            return (
              <Tag key={key} className={cls}>
                {renderItems(block.items, baseLevel, key)}
              </Tag>
            );
          }
          case 'quote':
            return (
              <blockquote key={key} className="border-l-4 border-calango bg-calango/10 px-3 py-2 text-neutral-700 dark:text-neutral-200">
                {inline(block.text, key, citations)}
              </blockquote>
            );
          case 'code':
            return (
              <pre key={key} className="overflow-x-auto rounded-lg bg-carbon-900 p-3 text-xs text-neutral-100">
                <code>{block.text}</code>
              </pre>
            );
          case 'table':
            return (
              <div key={key} className="overflow-x-auto">
                <table className="w-full min-w-[420px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-neutral-300 text-[11px] uppercase tracking-widest text-neutral-600 dark:text-neutral-400 dark:border-carbon-700">
                      {block.headers.map((h, j) => (
                        <th key={j} scope="col" className="py-1.5 pr-3">{inline(h, `${key}-h${j}`, citations)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r} className="border-b border-neutral-200 dark:border-carbon-800">
                        {row.map((cell, c) => (
                          <td key={c} className="py-1.5 pr-3">{inline(cell, `${key}-${r}-${c}`, citations)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          default:
            return <p key={key}>{inline(block.text, key, citations)}</p>;
        }
      })}
    </div>
  );
}
