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

function DiamondPattern({ id }: { id: string }) {
  return (
    <defs>
      <pattern id={id} width="9.6" height="13"
        patternUnits="userSpaceOnUse">
        <rect width="9.6" height="13" fill="#1C1C1C" />
        <path d="M0 6.5 L4.8 0 L9.6 6.5 M0 6.5 L4.8 13 L9.6 6.5"
          fill="none" stroke="#3C3C3C" strokeWidth="1.2" />
      </pattern>
    </defs>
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
        <DiamondPattern id={patternId} />
        <polygon fill={`url(#${patternId})`} points={
          '0,0 210,0 210,21.6 112.3,21.6 95,39.6 13.2,39.6 '
          + '13.2,140.6 0,153.8'} />
        <polygon fill="#F5C518" points={
          '13.4,39.6 95,39.6 112.3,21.6 210,21.6 210,23.9 '
          + '110,23.9 92.7,41.8 13.4,41.8'} />
        <polygon fill="#F5C518" points={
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
        <DiamondPattern id={patternId} />
        <polygon fill={`url(#${patternId})`} points={
          '210,247 210,297 0,297 0,285.1 196.5,285.1 196.5,260.5'} />
        <polygon fill="#F5C518" points={
          '195.2,285.1 195.2,261.8 210,247 196.5,260.5 196.5,285.1'} />
        <rect x="0" y="283.1" width="196.5" height="1.9"
          fill="#F5C518" />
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
  doc, cover,
}: {
  doc: SponsorDocumentSheetData;
  cover?: ReactNode;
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
        <article ref={sheetRef} className="print-export sponsor-doc">
          <LetterheadTop />
          <LetterheadBottom />
          <div className="doc-content">
            <h3 className="doc-title">{doc.title}</h3>
            <p className="doc-subtitle">{doc.subtitle}</p>
            <p className="doc-issued">{doc.issuedLabel}</p>
            {cover ? <div className="doc-cover">{cover}</div> : null}
            {doc.dataRows.length > 0 && (
              <section className="doc-section">
                <h4 className="doc-section-title">
                  1. {doc.dataTitle ?? 'Dados do patrocínio'}
                </h4>
                <div className="doc-data">
                  {doc.dataRows.map((row) => (
                    <p key={row.label}>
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
                          <td>{row[1]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {section.groups?.map((group) => (
                  <div key={group.title}>
                    <h5 className="doc-group-title">{group.title}</h5>
                    {group.items.length ? (
                      <ol className="doc-numbered">
                        {group.items.map((item, itemIndex) => (
                          <li key={`${item}-${itemIndex}`}>{item}</li>
                        ))}
                      </ol>
                    ) : (
                      <p className="doc-note">{group.emptyNote}</p>
                    )}
                  </div>
                ))}
                {section.numbered && section.numbered.length > 0 && (
                  <ol className="doc-numbered">
                    {section.numbered.map((item, itemIndex) => (
                      <li key={`${item}-${itemIndex}`}>{item}</li>
                    ))}
                  </ol>
                )}
                {section.notes?.map((note) => (
                  <p key={note} className="doc-note">{note}</p>
                ))}
              </section>
            ))}
            <p className="doc-closing">{doc.closing}</p>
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
  open, onClose, title, note, doc, cover, children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  note: string;
  doc: SponsorDocumentSheetData;
  cover?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} wide>
      <div className="space-y-4">
        {children}
        <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          {note}
        </p>
        <SponsorDocumentSheet doc={doc} cover={cover} />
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
