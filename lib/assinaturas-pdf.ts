// Gerador de PDF manual das assinaturas (0073), sem dependência nova.
//
// PDF 1.4 simples, fontes padrão (Helvetica, Helvetica-Bold e
// Times-Italic para assinatura digitada declarada), texto escapado e
// codificado em WinAnsi, paginação simples, cabeçalho da equipe,
// respostas, assinantes, assinatura desenhada como vetor a partir
// dos strokes guardados, código de verificação, resumo curto e a
// declaração de limite da assinatura interna. A mesma lib roda no
// servidor (app/api/assinaturas/pdf) e no cliente demo.

import {
  ACEITE_TEXTO, DECLARACAO_LIMITE, answerText, shortHash,
  type SignatureAnswers, type SignatureCampaign, type SignatureField,
  type SignatureParticipant, type SignatureRecord, type SignatureStrokes,
} from './assinaturas';

export interface PdfSigner {
  participant: SignatureParticipant;
  name: string;
  roleLabel?: string;
  answers?: SignatureAnswers;
  signature?: SignatureRecord | null;
}

export interface SignaturePdfInput {
  campaign: SignatureCampaign;
  signers: PdfSigner[];
  /** Participação dona do PDF individual, quando houver. */
  ownParticipantId?: string | null;
  versionNumber?: number | null;
  generatedAt?: Date;
  /** Coleta ainda aberta: o PDF declara coleta em andamento. */
  inProgress?: boolean;
}

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 48;
const CONTENT_W = PAGE_W - MARGIN * 2;

// WinAnsi: cobre o português comum. Caractere fora do mapa vira '?',
// nunca quebra o arquivo nem injeta operador de PDF.
const WINANSI_EXTRA: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86,
  '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c,
  'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95,
  '\u2013': 0x96, '\u2014': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b,
  'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};

export function pdfEscapeText(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 63;
    if (ch === '\\' || ch === '(' || ch === ')') out += `\\${ch}`;
    else if (code >= 32 && code <= 126) out += ch;
    else if (code >= 160 && code <= 255) {
      out += `\\${code.toString(8).padStart(3, '0')}`;
    } else if (WINANSI_EXTRA[ch] !== undefined) {
      out += `\\${WINANSI_EXTRA[ch].toString(8).padStart(3, '0')}`;
    } else if (ch === '\n' || ch === '\r' || ch === '\t') out += ' ';
    else out += '?';
  }
  return out;
}

function textWidth(text: string, size: number): number {
  // Largura média aproximada da Helvetica; basta para quebrar linha
  // sem estourar a margem.
  return text.length * size * 0.5;
}

export function wrapPdfText(text: string, size: number, width = CONTENT_W): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\n+/)) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (textWidth(candidate, size) <= width || !line) line = candidate;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
  }
  return lines;
}

type FontKey = 'regular' | 'bold' | 'italic';
const FONT_RESOURCE: Record<FontKey, string> = {
  regular: 'F1', bold: 'F2', italic: 'F3',
};

class PdfBuilder {
  pages: string[] = [];
  private ops: string[] = [];
  private y = PAGE_H - MARGIN;

  constructor(private headerLine: string, private footerLine: string) {
    this.newPage(true);
  }

  private newPage(first = false) {
    if (!first) this.pages.push(this.ops.join('\n'));
    this.ops = [];
    this.y = PAGE_H - MARGIN;
    // Faixa da equipe e cabeçalho em toda página.
    this.ops.push('0.05 0.05 0.05 rg');
    this.ops.push(`0 ${PAGE_H - 26} ${PAGE_W} 26 re f`);
    this.ops.push('1 0.8 0 rg');
    this.ops.push(`0 ${PAGE_H - 30} ${PAGE_W} 4 re f`);
    this.ops.push('1 1 1 rg');
    this.rawText(MARGIN, PAGE_H - 18, 'CalangoTec Baja', 11, 'bold');
    this.rawText(PAGE_W - MARGIN - textWidth(this.headerLine, 8),
      PAGE_H - 18, this.headerLine, 8, 'regular');
    this.ops.push('0 0 0 rg');
    this.y = PAGE_H - 58;
  }

  private rawText(x: number, y: number, text: string, size: number, font: FontKey) {
    this.ops.push(
      `BT /${FONT_RESOURCE[font]} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} `
      + `Td (${pdfEscapeText(text)}) Tj ET`);
  }

  private ensure(height: number) {
    if (this.y - height < MARGIN + 28) this.newPage();
  }

  text(text: string, size = 10.5, font: FontKey = 'regular', gap = 4) {
    const lineHeight = size * 1.35;
    for (const line of wrapPdfText(text, size)) {
      this.ensure(lineHeight);
      if (line) this.rawText(MARGIN, this.y, line, size, font);
      this.y -= lineHeight;
    }
    this.y -= gap;
  }

  rule() {
    this.ensure(12);
    this.ops.push('0.75 0.75 0.75 RG 0.7 w');
    this.ops.push(`${MARGIN} ${this.y.toFixed(1)} m `
      + `${PAGE_W - MARGIN} ${this.y.toFixed(1)} l S`);
    this.ops.push('0 0 0 RG');
    this.y -= 12;
  }

  /** Assinatura desenhada como vetor, na caixa de assinatura. */
  drawnSignature(strokes: SignatureStrokes) {
    const boxW = 240;
    const boxH = 64;
    this.ensure(boxH + 8);
    const top = this.y;
    const bottom = top - boxH;
    this.ops.push('0.85 0.85 0.85 RG 0.7 w');
    this.ops.push(`${MARGIN} ${bottom.toFixed(1)} ${boxW} ${boxH} re S`);
    this.ops.push('0.08 0.08 0.08 RG 1.6 w 1 J 1 j');
    for (const stroke of strokes) {
      if (!stroke.length) continue;
      const points = stroke.map((point) => ({
        x: MARGIN + 6 + Math.min(1, Math.max(0, point.x)) * (boxW - 12),
        y: bottom + 6 + (1 - Math.min(1, Math.max(0, point.y))) * (boxH - 12),
      }));
      this.ops.push(`${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} m`);
      if (points.length === 1) {
        this.ops.push(`${(points[0].x + 0.1).toFixed(1)} `
          + `${points[0].y.toFixed(1)} l`);
      } else {
        for (const point of points.slice(1)) {
          this.ops.push(`${point.x.toFixed(1)} ${point.y.toFixed(1)} l`);
        }
      }
      this.ops.push('S');
    }
    this.ops.push('0 0 0 RG 1 w');
    this.y = bottom - 6;
  }

  typedSignature(name: string) {
    this.ensure(40);
    this.rawText(MARGIN, this.y - 22, name, 20, 'italic');
    this.y -= 34;
    this.text('Assinatura digitada, renderizada em fonte itálica.', 8.5);
  }

  finish(): string[] {
    this.pages.push(this.ops.join('\n'));
    const total = this.pages.length;
    return this.pages.map((page, index) => {
      const footer = `${this.footerLine}  |  Página ${index + 1} de ${total}`;
      return `${page}\n0.35 0.35 0.35 rg\nBT /F1 8 Tf ${MARGIN} 32 Td `
        + `(${pdfEscapeText(footer)}) Tj ET\n0 0 0 rg`;
    });
  }
}

function fmtDateTime(iso?: string | null): string {
  if (!iso) return 'sem registro';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'sem registro';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Bahia', day: '2-digit', month: '2-digit',
    year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

const STATUS_PT: Record<string, string> = {
  aguardando: 'Aguardando', lido: 'Lido',
  em_preenchimento: 'Em preenchimento', assinado: 'Assinado',
  recusado: 'Recusado', dispensado: 'Dispensado', anulado: 'Anulado',
  expirado: 'Expirado', cancelado: 'Cancelado',
};

function answersBlock(
  pdf: PdfBuilder, fields: SignatureField[], answers: SignatureAnswers,
) {
  const visible = fields.filter((field) => field.type !== 'aceite');
  if (!visible.length) return;
  pdf.text('Respostas preenchidas', 11, 'bold', 2);
  for (const field of visible) {
    pdf.text(`${field.label}: ${answerText(field, answers)}`, 10.5, 'regular', 1);
  }
  pdf.text('', 6, 'regular', 2);
}

function signerBlock(pdf: PdfBuilder, signer: PdfSigner, fields: SignatureField[]) {
  const { participant, signature } = signer;
  pdf.rule();
  pdf.text(signer.name, 11.5, 'bold', 1);
  const meta = [
    signer.roleLabel,
    `Estado: ${STATUS_PT[participant.status] ?? participant.status}`,
    participant.signed_at
      ? `Assinado em ${fmtDateTime(participant.signed_at)}` : null,
  ].filter(Boolean).join('  |  ');
  pdf.text(meta, 9.5, 'regular', 3);
  if (signer.answers) answersBlock(pdf, fields, signer.answers);
  if (signature && participant.status === 'assinado') {
    if (signature.method === 'desenhada' && signature.strokes?.length) {
      pdf.drawnSignature(signature.strokes);
      pdf.text('Assinatura desenhada no ato, guardada como traço vetorial.', 8.5);
    } else {
      pdf.typedSignature(signature.typed_name || signer.name);
    }
    pdf.text(`Aceite registrado: ${signature.acceptance_text || ACEITE_TEXTO}`, 9);
    if (signature.verification_code) {
      pdf.text(`Código de verificação da assinatura: ${signature.verification_code}`, 9);
    }
  }
  if (participant.status === 'recusado') {
    pdf.text(`Recusa registrada em ${fmtDateTime(participant.refused_at)}`
      + `${participant.refusal_reason ? `: ${participant.refusal_reason}` : '.'}`, 10);
  }
  if (participant.status === 'dispensado') {
    pdf.text(`Dispensa registrada em ${fmtDateTime(participant.dispensed_at)}`
      + `${participant.dispense_reason ? `: ${participant.dispense_reason}` : '.'}`, 10);
  }
  if (participant.status === 'anulado') {
    pdf.text(`Participação anulada em ${fmtDateTime(participant.annulled_at)}`
      + `${participant.annul_reason ? `: ${participant.annul_reason}` : '.'}`, 10);
  }
}

/**
 * Monta o PDF final (ou parcial declarado) da coleta. Individual com
 * ownParticipantId traz só a via da pessoa; coletivo traz a tabela de
 * assinantes com as assinaturas válidas.
 */
export function buildSignaturePdf(input: SignaturePdfInput): Uint8Array {
  const { campaign } = input;
  const generatedAt = input.generatedAt ?? new Date();
  const verification = campaign.verification_code ?? 'sem código registrado';
  const pdf = new PdfBuilder(
    'Documentos e assinaturas',
    `Verificação ${verification}`,
  );
  pdf.text(campaign.title, 17, 'bold', 2);
  pdf.text(
    `${campaign.category}  |  ${campaign.mode === 'coletivo' ? 'Lista coletiva' : 'Individual'}`
    + `${input.versionNumber ? `  |  Versão ${input.versionNumber} do modelo` : ''}`
    + `  |  Prazo ${fmtDateTime(campaign.deadline_at)}`,
    9.5, 'regular', 2);
  if (input.inProgress || campaign.status === 'aberta') {
    pdf.text('Coleta em andamento: este PDF é parcial e não é o arquivo final.', 10, 'bold', 4);
  }
  if (campaign.status === 'cancelada') {
    pdf.text(`Coleta cancelada${campaign.cancel_reason ? `: ${campaign.cancel_reason}` : '.'}`, 10, 'bold', 4);
  }
  pdf.rule();
  pdf.text(campaign.body_snapshot || 'Texto do documento não registrado.', 10.5);
  pdf.rule();

  const signers = input.ownParticipantId
    ? input.signers.filter((s) => s.participant.id === input.ownParticipantId)
    : input.signers;
  const signed = signers.filter((s) => s.participant.status === 'assinado');
  pdf.text(
    campaign.mode === 'coletivo' && !input.ownParticipantId
      ? `Assinantes (${signed.length} de ${signers.length})`
      : 'Assinatura',
    12, 'bold', 2);
  if (!signers.length) {
    pdf.text('Nenhuma participação registrada neste recorte.', 10.5);
  }
  for (const signer of signers) {
    signerBlock(pdf, signer, campaign.fields_snapshot);
  }

  pdf.rule();
  pdf.text('Verificação e prova do ato', 11, 'bold', 2);
  pdf.text(`Código de verificação: ${verification}`, 10, 'bold');
  pdf.text(
    'Para conferir este documento, abra Documentos e assinaturas '
    + 'no Calangoverso, toque em Verificar código e informe o '
    + 'código acima. Caminho direto: '
    + `calango-verso.vercel.app/documentos-e-assinaturas?verificar=${verification}`,
    9.5);
  pdf.text(
    'A verificação mostra título, coleta, versão, estado e resumo, '
    + 'sem mostrar o conteúdo do documento.', 9.5);
  pdf.text(`Resumo do conteúdo assinado (início): ${shortHash(campaign.content_hash)}`, 10);
  pdf.text(`Gerado em ${fmtDateTime(generatedAt.toISOString())} (America/Bahia).`, 10);
  pdf.text(DECLARACAO_LIMITE, 9.5);

  const pages = pdf.finish();
  return assemblePdf(pages, campaign.title);
}

function assemblePdf(pages: string[], title: string): Uint8Array {
  const objects: string[] = [];
  const add = (body: string) => { objects.push(body); return objects.length; };
  // 1 catálogo, 2 páginas, 3 a 5 fontes; páginas e conteúdos depois.
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(''); // placeholder das páginas
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic /Encoding /WinAnsiEncoding >>');
  const pageIds: number[] = [];
  for (const content of pages) {
    const contentId = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const pageId = add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] `
      + `/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> `
      + `/Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] `
    + `/Count ${pageIds.length} >>`;
  const infoId = add(
    `<< /Title (${pdfEscapeText(title)}) /Producer (Calangoverso) >>`);

  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${infoId} 0 R >>\n`
    + `startxref\n${xref}\n%%EOF\n`;
  // Latin-1: cada caractere escapado já está no intervalo de byte.
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i += 1) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}

export function signaturePdfFileName(campaign: SignatureCampaign): string {
  const slug = campaign.title.normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
    || 'documento';
  return `${slug}.pdf`;
}
