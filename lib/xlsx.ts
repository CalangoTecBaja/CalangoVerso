// Gerador mínimo de .xlsx (OOXML) sem dependência nova.
//
// O projeto não tem biblioteca de planilha e a exportação do RIC
// precisa de arquivo real com abas, não de CSV. Este módulo monta o
// pacote OOXML na mão: zip sem compressão (método store, com CRC32),
// workbook, estilos e uma folha por aba, com texto inline
// (inlineStr). Texto nunca vira fórmula: célula de texto é sempre
// inlineStr e, quando começa com caractere de fórmula (=, +, -, @,
// tab ou CR, mesmo depois de espaços), ganha ainda o estilo com
// quotePrefix, o marcador nativo de texto do OOXML. A única fórmula
// possível é a que quem chama declara explicitamente no campo
// `formula` (no RIC, o envelhecimento, como no molde original).
//
// Limites declarados: sem imagens, sem gráficos, sem compressão
// (arquivo maior, ainda pequeno para as coleções do Calangoverso) e
// estilos fixos do conjunto abaixo, pensado para o molde do RIC.

export type XlsxStyle =
  | 'padrao'
  | 'titulo'
  | 'cabecalho'
  | 'cabecalhoQuebra'
  | 'textoCentro'
  | 'textoEsquerda'
  | 'data'
  | 'dataHora'
  | 'numeroCentro'
  | 'formCabecalho'
  | 'formTexto'
  | 'formDataHora'
  | 'formNumero';

export interface XlsxCell {
  /** Texto da célula. Sai como inlineStr, nunca como fórmula. */
  text?: string | null;
  /** Número de verdade (inclusive serial de data do Excel). */
  number?: number | null;
  /** Fórmula declarada por quem chama, sem o sinal de igual. */
  formula?: string;
  style?: XlsxStyle;
}

export interface XlsxRow {
  height?: number;
  cells: (XlsxCell | null)[];
}

export interface XlsxSheet {
  name: string;
  /** Largura de cada coluna, na ordem. */
  widths: number[];
  rows: XlsxRow[];
  merges?: string[];
  /** Linhas congeladas no topo (painel). */
  freezeRows?: number;
  autoFilter?: string;
  showGridLines?: boolean;
  /** Listas suspensas de validação: intervalo e opções. */
  validations?: { sqref: string; options: string[] }[];
  /** Formatação condicional simples sobre números da coluna. */
  conditional?: {
    sqref: string;
    rules: { operator: 'greaterThanOrEqual' | 'lessThan'; value: number; fill: string }[];
  }[];
}

const FORMULA_START = /^[\t\r ]*[=+\-@]/;
const LEADING_TAB_OR_CR = /^[\t\r]/;

/** Texto que uma planilha poderia ler como fórmula ao editar a célula. */
export function isFormulaLikeText(text: string): boolean {
  return FORMULA_START.test(text) || LEADING_TAB_OR_CR.test(text);
}

// Índices de estilo no styles.xml gerado. Cada estilo tem um irmão
// com quotePrefix logo depois (índice ímpar), para o antifórmula.
const STYLE_INDEX: Record<XlsxStyle, number> = {
  padrao: 0,
  titulo: 2,
  cabecalho: 4,
  cabecalhoQuebra: 6,
  textoCentro: 8,
  textoEsquerda: 10,
  data: 12,
  dataHora: 14,
  numeroCentro: 16,
  formCabecalho: 18,
  formTexto: 20,
  formDataHora: 22,
  formNumero: 24,
};

function stylesXml(): string {
  // Fontes: 0 Arial 10, 1 Arial 47 (título), 2 Arial 10 branco,
  // 3 Arial 10 negrito.
  // Preenchimentos: 0 nenhum, 1 cinza (exigido pelo formato),
  // 2 amarelo do RIC (F1C232), 3 cinza do cabeçalho (666666),
  // 4 branco.
  // Bordas: 0 nenhuma, 1 fina em volta.
  const xf = (
    fontId: number, fillId: number, borderId: number, numFmtId: number,
    alignment: string, quotePrefix = false,
  ) => `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" `
    + `borderId="${borderId}" xfId="0" applyNumberFormat="1" applyFont="1" `
    + `applyFill="1" applyBorder="1" applyAlignment="1"`
    + `${quotePrefix ? ' quotePrefix="1"' : ''}>${alignment}</xf>`;
  const centro = '<alignment horizontal="center" vertical="center"/>';
  const centroQuebra = '<alignment horizontal="center" vertical="center" wrapText="1"/>';
  const esquerda = '<alignment horizontal="left" vertical="center" wrapText="1"/>';
  const esquerdaSemQuebra = '<alignment horizontal="left" vertical="center"/>';
  const base: [number, number, number, number, string][] = [
    [0, 0, 0, 0, esquerdaSemQuebra], // padrao
    [1, 2, 1, 0, esquerda], // titulo
    [2, 3, 1, 0, centro], // cabecalho
    [2, 3, 1, 0, centroQuebra], // cabecalhoQuebra
    [0, 4, 1, 0, centro], // textoCentro
    [0, 4, 1, 0, esquerda], // textoEsquerda
    [0, 4, 1, 164, centro], // data dd/MM/yyyy
    [0, 4, 1, 165, centro], // dataHora dd/MM/yyyy hh:mm:ss
    [0, 4, 1, 0, centro], // numeroCentro
    [3, 0, 0, 0, esquerdaSemQuebra], // formCabecalho
    [0, 0, 0, 0, esquerdaSemQuebra], // formTexto
    [0, 0, 0, 165, esquerdaSemQuebra], // formDataHora
    [0, 0, 0, 0, esquerdaSemQuebra], // formNumero
  ];
  const xfs = base.flatMap(([f, fill, b, fmt, align]) => [
    xf(f, fill, b, fmt, align),
    xf(f, fill, b, fmt, align, true),
  ]).join('');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<numFmts count="2">'
    + '<numFmt numFmtId="164" formatCode="dd/MM/yyyy"/>'
    + '<numFmt numFmtId="165" formatCode="dd/MM/yyyy hh:mm:ss"/>'
    + '</numFmts>'
    + '<fonts count="4">'
    + '<font><sz val="10"/><color rgb="FF000000"/><name val="Arial"/></font>'
    + '<font><sz val="47"/><color rgb="FF000000"/><name val="Arial"/></font>'
    + '<font><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>'
    + '<font><b/><sz val="10"/><color rgb="FF000000"/><name val="Arial"/></font>'
    + '</fonts>'
    + '<fills count="5">'
    + '<fill><patternFill patternType="none"/></fill>'
    + '<fill><patternFill patternType="gray125"/></fill>'
    + '<fill><patternFill patternType="solid"><fgColor rgb="FFF1C232"/><bgColor rgb="FFF1C232"/></patternFill></fill>'
    + '<fill><patternFill patternType="solid"><fgColor rgb="FF666666"/><bgColor rgb="FF666666"/></patternFill></fill>'
    + '<fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/><bgColor rgb="FFFFFFFF"/></patternFill></fill>'
    + '</fills>'
    + '<borders count="2">'
    + '<border><left/><right/><top/><bottom/><diagonal/></border>'
    + '<border>'
    + '<left style="thin"><color rgb="FF000000"/></left>'
    + '<right style="thin"><color rgb="FF000000"/></right>'
    + '<top style="thin"><color rgb="FF000000"/></top>'
    + '<bottom style="thin"><color rgb="FF000000"/></bottom>'
    + '<diagonal/></border>'
    + '</borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${base.length * 2}">${xfs}</cellXfs>`
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + '<dxfs count="2">'
    + '<dxf><fill><patternFill patternType="solid"><fgColor rgb="FFEA4335"/><bgColor rgb="FFEA4335"/></patternFill></fill></dxf>'
    + '<dxf><fill><patternFill patternType="solid"><fgColor rgb="FF34A853"/><bgColor rgb="FF34A853"/></patternFill></fill></dxf>'
    + '</dxfs>'
    + '</styleSheet>';
}

const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

export function escapeXmlText(value: string): string {
  return value
    .replace(XML_INVALID, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlAttr(value: string): string {
  return escapeXmlText(value).replace(/"/g, '&quot;');
}

function columnLetter(index: number): string {
  let n = index + 1;
  let letter = '';
  while (n > 0) {
    const rest = (n - 1) % 26;
    letter = String.fromCharCode(65 + rest) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

function cellXml(cell: XlsxCell, ref: string): string {
  const style = cell.style ?? 'padrao';
  const dangerous = typeof cell.text === 'string' && isFormulaLikeText(cell.text);
  const styleIndex = STYLE_INDEX[style] + (dangerous ? 1 : 0);
  const attrs = `r="${ref}" s="${styleIndex}"`;
  if (cell.formula) {
    const cached = typeof cell.number === 'number' && Number.isFinite(cell.number)
      ? `<v>${cell.number}</v>` : '';
    return `<c ${attrs}><f>${escapeXmlText(cell.formula)}</f>${cached}</c>`;
  }
  if (typeof cell.number === 'number' && Number.isFinite(cell.number)) {
    return `<c ${attrs}><v>${cell.number}</v></c>`;
  }
  if (typeof cell.text === 'string' && cell.text !== '') {
    const preserve = cell.text !== cell.text.trim()
      ? ' xml:space="preserve"' : '';
    return `<c ${attrs} t="inlineStr"><is><t${preserve}>`
      + `${escapeXmlText(cell.text)}</t></is></c>`;
  }
  return `<c ${attrs}/>`;
}

function sheetXml(sheet: XlsxSheet): string {
  const cols = sheet.widths.map((width, i) =>
    `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('');
  const lastRow = Math.max(1, sheet.rows.length);
  const lastCol = columnLetter(Math.max(0, sheet.widths.length - 1));
  const freeze = sheet.freezeRows
    ? `<pane ySplit="${sheet.freezeRows}" topLeftCell="A${sheet.freezeRows + 1}" `
      + 'activePane="bottomLeft" state="frozen"/>'
      + `<selection pane="bottomLeft" activeCell="A${sheet.freezeRows + 1}" `
      + `sqref="A${sheet.freezeRows + 1}"/>`
    : '';
  const rows = sheet.rows.map((row, rowIndex) => {
    const cells = row.cells.map((cell, colIndex) => (cell
      ? cellXml(cell, `${columnLetter(colIndex)}${rowIndex + 1}`) : '')).join('');
    const height = row.height
      ? ` ht="${row.height}" customHeight="1"` : '';
    return `<row r="${rowIndex + 1}"${height}>${cells}</row>`;
  }).join('');
  const autoFilter = sheet.autoFilter
    ? `<autoFilter ref="${escapeXmlAttr(sheet.autoFilter)}"/>` : '';
  const merges = sheet.merges?.length
    ? `<mergeCells count="${sheet.merges.length}">`
      + sheet.merges.map((ref) => `<mergeCell ref="${escapeXmlAttr(ref)}"/>`).join('')
      + '</mergeCells>'
    : '';
  const conditional = (sheet.conditional ?? []).map((block) =>
    `<conditionalFormatting sqref="${escapeXmlAttr(block.sqref)}">`
    + block.rules.map((rule, i) =>
      `<cfRule type="cellIs" dxfId="${rule.fill === 'vermelho' ? 0 : 1}" `
      + `priority="${i + 1}" operator="${rule.operator}">`
      + `<formula>${rule.value}</formula></cfRule>`).join('')
    + '</conditionalFormatting>').join('');
  const validations = sheet.validations?.length
    ? `<dataValidations count="${sheet.validations.length}">`
      + sheet.validations.map((validation) =>
        '<dataValidation type="list" allowBlank="1" showDropDown="0" '
        + `showErrorMessage="1" sqref="${escapeXmlAttr(validation.sqref)}">`
        + `<formula1>"${escapeXmlText(validation.options.join(','))}"</formula1>`
        + '</dataValidation>').join('')
      + '</dataValidations>'
    : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
    + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + `<dimension ref="A1:${lastCol}${lastRow}"/>`
    + `<sheetViews><sheetView workbookViewId="0" showGridLines="${sheet.showGridLines === false ? 0 : 1}">`
    + `${freeze}</sheetView></sheetViews>`
    + '<sheetFormatPr defaultRowHeight="15"/>'
    + (cols ? `<cols>${cols}</cols>` : '')
    + `<sheetData>${rows}</sheetData>`
    + autoFilter + merges + conditional + validations
    + '</worksheet>';
}

// CRC32 do zip (polinômio padrão), tabela gerada uma vez.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry { name: string; data: Uint8Array }

function zipStore(entries: ZipEntry[], modified: Date): Uint8Array {
  const encoder = new TextEncoder();
  const dosTime = ((modified.getHours() & 0x1f) << 11)
    | ((modified.getMinutes() & 0x3f) << 5)
    | (Math.floor(modified.getSeconds() / 2) & 0x1f);
  const dosDate = (((Math.max(1980, modified.getFullYear()) - 1980) & 0x7f) << 9)
    | (((modified.getMonth() + 1) & 0x0f) << 5)
    | (modified.getDate() & 0x1f);
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // versão mínima
    local.setUint16(6, 0x0800, true); // nomes em UTF-8
    local.setUint16(8, 0, true); // método store
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, entry.data.length, true);
    local.setUint32(22, entry.data.length, true);
    local.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(local.buffer), name, entry.data);

    const header = new DataView(new ArrayBuffer(46));
    header.setUint32(0, 0x02014b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(6, 20, true);
    header.setUint16(8, 0x0800, true);
    header.setUint16(10, 0, true);
    header.setUint16(12, dosTime, true);
    header.setUint16(14, dosDate, true);
    header.setUint32(16, crc, true);
    header.setUint32(20, entry.data.length, true);
    header.setUint32(24, entry.data.length, true);
    header.setUint16(28, name.length, true);
    header.setUint32(42, offset, true);
    central.push(new Uint8Array(header.buffer), name);
    offset += 30 + name.length + entry.data.length;
  }
  const centralSize = central.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((sum, chunk) => sum + chunk.length, 0));
  let position = 0;
  for (const chunk of all) {
    out.set(chunk, position);
    position += chunk.length;
  }
  return out;
}

/** Monta o .xlsx completo a partir das abas, na ordem dada. */
export function buildXlsx(
  sheets: XlsxSheet[],
  modified: Date = new Date(),
): Uint8Array {
  const encoder = new TextEncoder();
  const sheetTags = sheets.map((sheet, i) =>
    `<sheet name="${escapeXmlAttr(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
  const workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
    + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + `<sheets>${sheetTags}</sheets>`
    + '<calcPr calcId="124519" fullCalcOnLoad="1"/>'
    + '</workbook>';
  const workbookRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + sheets.map((_, i) =>
      `<Relationship Id="rId${i + 1}" `
      + 'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
      + `Target="worksheets/sheet${i + 1}.xml"/>`).join('')
    + `<Relationship Id="rId${sheets.length + 1}" `
    + 'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
    + 'Target="styles.xml"/>'
    + '</Relationships>';
  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + sheets.map((_, i) =>
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" `
      + 'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + '</Types>';
  const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" '
    + 'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
    + 'Target="xl/workbook.xml"/>'
    + '</Relationships>';
  return zipStore([
    { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
    { name: '_rels/.rels', data: encoder.encode(rootRels) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRels) },
    { name: 'xl/styles.xml', data: encoder.encode(stylesXml()) },
    ...sheets.map((sheet, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: encoder.encode(sheetXml(sheet)),
    })),
  ], modified);
}
