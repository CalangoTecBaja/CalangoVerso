// CSV único do Calangoverso (Operação Refinamento OR1): toda exportação
// em planilha passa por aqui. Antes eram quatro implementações (membros,
// estoque, relatórios e mapa) e nenhuma neutralizava fórmula.
//
// Regras:
// - Separador ';' (Excel pt-BR) e quebra de linha CRLF.
// - Aspas só quando a célula contém separador, aspas, quebra de linha ou
//   espaço nas pontas; aspas internas são duplicadas.
// - Antifórmula: célula de TEXTO começando com '=', '+', '-', '@', tab ou
//   CR (mesmo depois de espaços/tabs) ganha apóstrofo inicial, que a
//   planilha lê como marcador de texto e não executa. Número de verdade
//   (tipo number) não é fórmula e sai como está, inclusive negativo.
// - Download com BOM UTF-8, para o Excel abrir acento sem mojibake.
//   O texto gerado por toCsv NÃO leva BOM: quem baixa adiciona uma vez
//   (downloadCsv/downloadCsvText), e parseCsv ignora BOM na leitura.

export const CSV_SEPARATOR = ';';
export const CSV_BOM = '\uFEFF';

const FORMULA_START = /^[\t\r ]*[=+\-@]/;
const LEADING_TAB_OR_CR = /^[\t\r]/;

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  if (typeof value === 'boolean') return value ? 'sim' : 'não';
  let text = String(value);
  if (FORMULA_START.test(text) || LEADING_TAB_OR_CR.test(text)) {
    text = `'${text}`;
  }
  if (/[";\r\n]/.test(text) || text !== text.trim()) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(
  headers: readonly string[],
  rows: readonly (readonly unknown[])[],
): string {
  return [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(CSV_SEPARATOR))
    .join('\r\n');
}

/** Leitura de CSV importado: aspas, separador ';' ou ',' detectado no
 *  cabeçalho, BOM ignorado. O arquivo não é retido por quem chama. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = (firstLine.match(/;/g)?.length ?? 0)
    >= (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

/** Baixa texto CSV já montado, com BOM UTF-8 uma única vez. */
export function downloadCsvText(filename: string, csv: string): void {
  const text = csv.startsWith(CSV_BOM) ? csv : `${CSV_BOM}${csv}`;
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadCsv(
  filename: string,
  headers: readonly string[],
  rows: readonly (readonly unknown[])[],
): void {
  downloadCsvText(filename, toCsv(headers, rows));
}
