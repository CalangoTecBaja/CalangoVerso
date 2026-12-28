'use client';

// Folha A4 no papel timbrado CalangoTec (Guia 3DEXPERIENCE de
// referência), compartilhada pelo documento por empresa da aba
// Patrocínios e pela folha de conquistas de Competições, Protótipos
// e painel do carro. Um template só para não existirem dois
// documentos de patrocinador com visuais diferentes. A geometria
// vive nos SVG abaixo e em app/globals.css (.sponsor-doc).

import {
  useId, useLayoutEffect, useRef, useState, type ReactNode,
} from 'react';
import type { SponsorDocument } from '@/lib/documento-patrocinador';
import { btnGhost, btnPrimary, Modal } from '../ui';

/** Imprime ou salva em PDF pelo navegador sugerindo o nome do
 *  arquivo pelo título temporário da página, restaurado ao fim. */
export function printSponsorDocument(fileName: string) {
  const previous = document.title;
  document.title = fileName;
  const restore = () => {
    document.title = previous;
    window.removeEventListener('afterprint', restore);
  };
  window.addEventListener('afterprint', restore);
  window.print();
  // afterprint nem sempre dispara (cancelar em alguns navegadores):
  // o título volta de qualquer forma, sem prender o nome do arquivo.
  window.setTimeout(restore, 1000);
}

/** Losangos finos na escala da referência (D1): textura de fundo,
 *  sem competir com o conteúdo. Desenhados como linhas recortadas
 *  pelo polígono do timbrado, sem pattern de SVG: pattern deixa
 *  costura branca entre os ladrilhos na impressão. */
function DiamondField({ id, points, y, height }: {
  id: string; points: string; y: number; height: number;
}) {
  const slope = height * 3.2 / 8.7;
  const lines: string[] = [];
  for (let x = -slope - 6.4; x <= 210 + slope; x += 6.4) {
    lines.push(`M${x.toFixed(1)} ${y} L${(x + slope).toFixed(1)} ${y + height}`);
    lines.push(`M${x.toFixed(1)} ${y} L${(x - slope).toFixed(1)} ${y + height}`);
  }
  return (
    <>
      <defs>
        <clipPath id={id}>
          <polygon points={points} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect x="0" y={y} width="210" height={height} fill="#1C1C1C" />
        <path d={lines.join(' ')} fill="none" stroke="#2E2E2E"
          strokeWidth="0.4" />
      </g>
    </>
  );
}

/** Topo do timbrado: faixa escura com diagonal e filete amarelo,
 *  lateral esquerda descendo até sumir, logo e cabeçalho à direita. */
function LetterheadTop() {
  const patternId = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <div className="doc-letterhead-top" aria-hidden="true">
      <svg viewBox="0 0 210 160" preserveAspectRatio="none"
        focusable="false">
        <DiamondField id={patternId} y={0} height={160} points={
          '0,0 210,0 210,21.6 112.3,21.6 95,39.6 13.2,39.6 '
          + '13.2,140.6 0,153.8'} />
        <polygon fill="#FFC20E" points={
          '13.4,39.6 95,39.6 112.3,21.6 210,21.6 210,23.9 '
          + '110,23.9 92.7,41.8 13.4,41.8'} />
        <polygon fill="#FFC20E" points={
          '13.4,41.8 14.7,41.8 14.7,140.6 13.4,153.8'} />
      </svg>
      {/* Logo amarela com fundo transparente, a mesma identidade do
          restante do sistema. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-calangotec-baja.png" alt="" className="doc-logo" />
      <div className="doc-header-text">
        <p className="doc-header-team">CalangoTec Baja SAE</p>
        <p className="doc-header-place">
          Universidade SENAI CIMATEC · Salvador - BA
        </p>
      </div>
    </div>
  );
}

/** Rodapé do timbrado: canto inferior direito escuro com filete,
 *  faixa amarela e faixa escura de largura total com os contatos
 *  públicos da equipe. Sem número de página, como no original. */
function LetterheadBottom() {
  const patternId = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <div className="doc-letterhead-bottom" aria-hidden="true">
      <svg viewBox="0 247 210 50" preserveAspectRatio="none"
        focusable="false">
        <DiamondField id={patternId} y={247} height={50} points={
          '210,247 210,297 0,297 0,285.1 196.5,285.1 196.5,260.5'} />
        <polygon fill="#FFC20E" points={
          '195.2,285.1 195.2,261.8 210,247 196.5,260.5 196.5,285.1'} />
        <rect x="0" y="283.1" width="196.5" height="1.9"
          fill="#FFC20E" />
      </svg>
      <div className="doc-footer-text">
        <span className="doc-footer-team">CalangoTec Baja SAE</span>
        <span className="doc-footer-contact">
          calangotecbaja@gmail.com · @calangotecbaja
        </span>
      </div>
    </div>
  );
}

export interface SponsorDocumentSheetData extends SponsorDocument {
  dataTitle?: string;
}

/** A folha em si. Na tela ela escala para caber no modal; na
 *  impressão volta ao A4 exato pelo CSS de print. */
export function SponsorDocumentSheet({
  doc, cover, coverCaption, coverCompact = false,
}: {
  doc: SponsorDocumentSheetData;
  cover?: ReactNode;
  coverCaption?: string;
  /** Foto pequena do protótipo atual no documento por empresa (D3),
   *  sem empurrar o conteúdo para outra página. */
  coverCompact?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const [scale, setScale] = useState(1);
  const [sheetHeight, setSheetHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const sheet = sheetRef.current;
    if (!wrap || !sheet) return undefined;
    const measure = () => {
      const available = wrap.clientWidth;
      const natural = sheet.offsetWidth;
      if (available > 0 && natural > 0) {
        setScale(Math.min(1, available / natural));
      }
      setSheetHeight(sheet.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(wrap);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, []);

  const firstSectionNumber = doc.dataRows.length ? 2 : 1;
  return (
    <div ref={wrapRef} className="doc-preview"
      style={sheetHeight
        ? { height: sheetHeight * scale } : undefined}>
      <div className="doc-preview-scale"
        style={{
          transform: `scale(${scale})`,
          height: sheetHeight ?? undefined,
        }}>
        <article ref={sheetRef}
          className={coverCompact
            ? 'print-export sponsor-doc doc-has-compact-cover'
            : 'print-export sponsor-doc'}>
          <LetterheadTop />
          <LetterheadBottom />
          <div className="doc-content">
            <h3 className="doc-title">{doc.title}</h3>
            <p className="doc-subtitle">{doc.subtitle}</p>
            <p className="doc-issued">{doc.issuedLabel}</p>
            {cover ? (
              <figure className={coverCompact
                ? 'doc-cover doc-cover-compact' : 'doc-cover'}>
                {cover}
                {coverCaption && (
                  <figcaption>{coverCaption}</figcaption>
                )}
              </figure>
            ) : null}
            {doc.opening && (
              <p className="doc-opening">
                <strong>{doc.opening.strong}</strong>{doc.opening.text}
              </p>
            )}
            {doc.highlights && doc.highlights.length > 0 && (
              <div className="doc-highlights">
                {doc.highlights.map((fact) => (
                  <div key={fact.label} className="doc-highlight">
                    <strong>{fact.value}</strong>
                    <span>{fact.label}</span>
                  </div>
                ))}
              </div>
            )}
            {doc.dataRows.length > 0 && (
              <section className="doc-section">
                <h4 className="doc-section-title">
                  1. {doc.dataTitle ?? 'Dados do patrocínio'}
                </h4>
                <div className="doc-data">
                  {doc.dataRows.map((row) => (
                    <p key={row.label}
                      className={row.label.length > 34
                        || row.value.length > 55
                        ? 'doc-data-wide' : undefined}>
                      <strong>{row.label}:</strong> {row.value}
                    </p>
                  ))}
                </div>
              </section>
            )}
            {doc.sections.map((section, index) => (
              <section key={section.title} className="doc-section">
                <h4 className="doc-section-title">
                  {firstSectionNumber + index}. {section.title}
                </h4>
                {section.intro && (
                  <p className="doc-intro">{section.intro}</p>
                )}
                {section.highlights && (
                  <div className="doc-highlights">
                    {section.highlights.map((fact) => (
                      <div key={fact.label} className="doc-highlight">
                        <strong>{fact.value}</strong>
                        <span>{fact.label}</span>
                      </div>
                    ))}
                  </div>
                )}
                {section.table && (
                  <table className="doc-table">
                    <colgroup>
                      <col style={{ width: '58mm' }} />
                      <col style={{ width: '112mm' }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th scope="col">{section.table.head[0]}</th>
                        <th scope="col">{section.table.head[1]}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {section.table.rows.map((row, rowIndex) => (
                        <tr key={`${row[0]}-${rowIndex}`}>
                          <td>{row[0]}</td>
                          <td>
                            {typeof row[1] === 'string'
                              ? row[1]
                              : row[1].map((line, lineIndex) => (
                                <span key={lineIndex}
                                  className={line.strong
                                    ? 'doc-cell-line doc-cell-strong'
                                    : 'doc-cell-line'}>
                                  {line.text}
                                </span>
                              ))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {section.counterparties && (
                  <ol className="doc-counterparties">
                    {section.counterparties.map((item, itemIndex) => (
                      <li key={`${item.title}-${itemIndex}`}>
                        <span className="doc-counterparty-title">
                          {item.title}
                          {item.detail ? `. ${item.detail}` : ''}
                        </span>
                        {(item.status || item.origin) && (
                          <span className="doc-counterparty-meta">
                            {[item.status, item.origin]
                              .filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
                {section.history && (
                  <div className="doc-history">
                    {section.history.map((item, itemIndex) => (
                      <div key={`${item.title}-${itemIndex}`}
                        className="doc-history-item">
                        <p className="doc-history-title">{item.title}</p>
                        <p>{item.result}</p>
                        <p className="doc-history-awards">
                          {item.awards}
                          {item.sourceUrl && (
                            <>
                              {' '}
                              <a href={item.sourceUrl}
                                target="_blank" rel="noreferrer">
                                Fonte oficial
                              </a>
                            </>
                          )}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                {section.notes?.map((note) => (
                  <p key={note} className="doc-note">{note}</p>
                ))}
              </section>
            ))}
            <div className="doc-closing">
              <p className="doc-closing-slogan">{doc.closing.slogan}</p>
              <p className="doc-closing-contact">{doc.closing.contact}</p>
            </div>
          </div>
        </article>
      </div>
    </div>
  );
}

/** Modal da folha com a ação de imprimir ou salvar em PDF. Quem
 *  chama pode pôr controles próprios acima da folha (recorte da
 *  exportação de conquistas, por exemplo). */
export function SponsorDocumentDialog({
  open, onClose, title, note, doc, cover, coverCaption,
  coverCompact, children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  note: string;
  doc: SponsorDocumentSheetData;
  cover?: ReactNode;
  coverCaption?: string;
  coverCompact?: boolean;
  children?: ReactNode;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} wide>
      <div className="space-y-4">
        {children}
        <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          {note}
        </p>
        <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          O PDF em tela é a via principal deste documento. Na
          impressão em preto e branco, título, tabela e rodapé
          continuam legíveis sem a cor.
        </p>
        <SponsorDocumentSheet doc={doc} cover={cover}
          coverCaption={coverCaption} coverCompact={coverCompact} />
        <div className="flex flex-wrap justify-end gap-2 print:hidden">
          <button type="button" className={btnGhost} onClick={onClose}>
            Fechar
          </button>
          <button type="button" className={btnPrimary}
            onClick={() => printSponsorDocument(doc.fileName)}>
            Imprimir ou salvar em PDF
          </button>
        </div>
      </div>
    </Modal>
  );
}
