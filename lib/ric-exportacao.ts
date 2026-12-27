// Exportação da planilha do RIC gerada pelo sistema, no mesmo molde
// da planilha antiga (RIC 2026.2): cinco abas, mesmos cabeçalhos,
// mesmas larguras e mesmo vocabulário de status e cargo.
//
// Desde a 0058 o Calangoverso é a fonte única do RIC. A planilha
// exportada é retrato atualizado dos dados vivos carregados na aba,
// para quem ainda trabalha com o arquivo. Nada aqui grava no banco
// nem chama rede: monta os bytes do .xlsx no cliente (lib/xlsx.ts).
//
// Mapeamento, aba a aba:
// - RIC: ideias que não foram implementadas nem rejeitadas, com o
//   status efetivo no vocabulário da planilha (em espera, Velhas,
//   Desenvolvimento, Execução). Velha derivada dos 30 dias entra
//   como Velhas, igual à tela.
// - Implementadas e Rejeitadas: as ideias nesses status. Nome do
//   desenvolvedor é o adotante; sem adotante registrado (ideia
//   importada já concluída), cai para o autor, que é quem a planilha
//   antiga guardava nessa coluna. Data de implementação vem do
//   evento de mudança de status ou da decisão registrada; sem
//   evento, Implementadas usa a data de implementação declarada na
//   ideia e Rejeitadas fica em branco. Nenhuma data é inventada.
// - Ideias submetidas: uma linha por ideia, no molde das respostas
//   do formulário antigo, com carimbo da criação, autor, cargo e
//   tipo da alteração nas opções originais do formulário.
// - Requisição de Desenvolvimento: uma linha por adoção registrada,
//   com carimbo da adoção, adotante, cargo e Nº do RIC, no molde do
//   formulário antigo de adoção.
// Envelhecimento é a fórmula do molde, TODAY() menos a data de
// criação, com o valor calculado na exportação como cache. Datas
// saem no dia e na hora civis da Bahia (America/Bahia), como o resto
// da plataforma. Texto com cara de fórmula sai como texto marcado
// (antifórmula em lib/xlsx.ts), nunca executável.

import { CIVIL_TIME_ZONE, civilDateOf, civilToday } from './format';
import { effectiveRicStatus } from './ric';
import type { Idea, IdeaEvent, RicChangeType, RicRole } from './types';
import { buildXlsx, type XlsxCell, type XlsxRow, type XlsxSheet } from './xlsx';

/** Cabeçalhos exatos do molde, inclusive os espaços do arquivo. */
export const RIC_EXPORT_HEADERS = {
  ric: [
    'Nº', 'Título', 'Descrição',
    'Data de criação                          xx/xx/xxx',
    'Nome do criador', 'Cargo', 'Envelhecimento (dias)', 'Status ',
    'Desenvolvedor',
  ],
  concluidas: [
    'Nº', 'Título', 'Descrição',
    'Data de criação                          xx/xx/xxx',
    'Nome do desenvolvedor', 'Cargo', 'Envelhecimento (dias)',
    'Data de implementação',
  ],
  submetidas: [
    'Carimbo de data/hora', 'Nome da ideia:', 'Descrição breve da ideia',
    'Seu nome e sobrenome ', 'Seu cargo',
    'sua ideia se encaixa em qual alternativa?',
  ],
  requisicao: [
    'Carimbo de data/hora', 'Nome e Sobrenome', 'Cargo', 'N° do RIC',
  ],
} as const;

/** Status no vocabulário da planilha antiga (lista de validação dela). */
export const RIC_SHEET_STATUS: Record<string, string> = {
  em_espera: 'em espera',
  velha: 'Velhas',
  desenvolvimento: 'Desenvolvimento',
  execucao: 'Execução',
};

/** Cargo no vocabulário da planilha e dos formulários antigos. */
export const RIC_SHEET_ROLE: Record<RicRole, string> = {
  trainee: 'Trainee',
  membro: 'Membro',
  lider: 'Lider',
  gerente: 'Gerente',
  capitao: 'Capitão/Vice Capitão',
};

/** Tipo da alteração nas opções originais do formulário antigo. */
export const RIC_SHEET_CHANGE_TYPE: Record<RicChangeType, string> = {
  design_projeto: 'Alteração/criação de design/projeto',
  processo: 'Alteração/criação de processo',
  ferramenta_dispositivo: 'Alteração/criação de ferramenta/dispositivo',
  politica_estatuto: 'Alteração/criação de politica/estatuto',
};

export interface RicExportOptions {
  now?: Date;
  /** Nome da temporada atual (ex.: 2026.2), para título e arquivo. */
  seasonName?: string | null;
  /** Nome atual por id de membro, para ideia sem retrato de autor. */
  memberNames?: Record<string, string>;
  /** Histórico das ideias, para a data de implementação ou rejeição. */
  events?: IdeaEvent[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
// Serial do Excel: dias desde 1899-12-30 (com o bug do ano bissexto
// de 1900 já embutido nessa base para datas modernas).
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

const bahiaDateTime = new Intl.DateTimeFormat('en-US', {
  timeZone: CIVIL_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23',
});

function civilSerialOfDate(civilDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(civilDate);
  if (!match) return null;
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Math.round((utc - EXCEL_EPOCH) / DAY_MS);
}

/** Serial de data (dia civil da Bahia) de um valor gravado. */
export function excelDateSerial(value?: string | null): number | null {
  const civil = civilDateOf(value);
  return civil ? civilSerialOfDate(civil) : null;
}

/** Serial de data e hora (hora de parede da Bahia) de um instante. */
export function excelDateTimeSerial(value?: string | null): number | null {
  if (!value) return null;
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return null;
  const parts: Record<string, number> = {};
  for (const part of bahiaDateTime.formatToParts(instant)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  const dateSerial = civilSerialOfDate(
    `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`);
  if (dateSerial === null) return null;
  const seconds = (parts.hour % 24) * 3600 + parts.minute * 60 + parts.second;
  return dateSerial + seconds / 86400;
}

/** Dias entre a criação e hoje, no calendário da Bahia. */
export function ricSheetAgingDays(
  createdAt: string,
  now: Date = new Date(),
): number | null {
  const created = excelDateSerial(createdAt);
  const today = civilSerialOfDate(civilToday(now));
  if (created === null || today === null) return null;
  return Math.max(0, today - created);
}

const text = (value?: string | null, style: XlsxCell['style'] = 'textoCentro'): XlsxCell => ({
  text: value ?? '', style,
});
const left = (value?: string | null): XlsxCell => text(value, 'textoEsquerda');
const numberCell = (value?: number | null): XlsxCell => ({
  number: value ?? null, style: 'numeroCentro',
});
const dateCell = (value?: string | null): XlsxCell => ({
  number: excelDateSerial(value), style: 'data',
});

function agingCell(idea: Idea, rowNumber: number, now: Date): XlsxCell {
  const days = ricSheetAgingDays(idea.created_at, now);
  if (days === null) return { text: '', style: 'numeroCentro' };
  // A fórmula é a do molde: o arquivo continua envelhecendo sozinho
  // ao abrir, e o valor em cache é o de hoje na exportação.
  return {
    formula: `IF(D${rowNumber}="","",TODAY()-D${rowNumber})`,
    number: days,
    style: 'numeroCentro',
  };
}

function authorName(idea: Idea, options: RicExportOptions): string {
  return idea.author_name
    ?? (idea.author_id ? options.memberNames?.[idea.author_id] : undefined)
    ?? '';
}

function developerName(idea: Idea, options: RicExportOptions): string {
  return idea.adopter_name
    ?? (idea.adopter_id ? options.memberNames?.[idea.adopter_id] : undefined)
    ?? authorName(idea, options);
}

function roleLabel(role?: RicRole | null): string {
  return role ? RIC_SHEET_ROLE[role] : '';
}

/** Data em que a ideia chegou ao status final, pelo histórico. */
function finalStatusDate(
  idea: Idea,
  options: RicExportOptions,
): string | null {
  const events = (options.events ?? [])
    .filter((event) => event.idea_id === idea.id)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const wanted = idea.status === 'implementada' ? 'implementada' : 'rejeitada';
  const fromEvent = [...events].reverse().find((event) =>
    event.decision === wanted
    || (event.event_type === 'status'
      && event.detail.includes(`para ${wanted}`)));
  if (fromEvent) return fromEvent.created_at;
  if (idea.status === 'implementada') return idea.implementation_date ?? null;
  return null;
}

const byNumber = (a: Idea, b: Idea) =>
  (a.ric_number ?? Number.MAX_SAFE_INTEGER)
  - (b.ric_number ?? Number.MAX_SAFE_INTEGER)
  || a.created_at.localeCompare(b.created_at);

function titleRow(title: string, columns: number, seasonName?: string | null): XlsxRow {
  const label = seasonName
    ? `${title}${' '.repeat(80)}${seasonName}` : title;
  return {
    height: 98.25,
    cells: [
      { text: label, style: 'titulo' },
      ...Array.from({ length: columns - 1 }, () => ({ text: '', style: 'titulo' as const })),
    ],
  };
}

function headerRow(headers: readonly string[]): XlsxRow {
  return {
    height: 32.25,
    cells: headers.map((header) => ({
      text: header,
      style: header.length > 24 ? 'cabecalhoQuebra' as const : 'cabecalho' as const,
    })),
  };
}

function agingConditional(rows: number) {
  if (rows < 1) return undefined;
  return [{
    sqref: `G3:G${rows + 2}`,
    rules: [
      { operator: 'greaterThanOrEqual' as const, value: 61, fill: 'vermelho' },
      { operator: 'lessThan' as const, value: 61, fill: 'verde' },
    ],
  }];
}

/** As cinco abas do molde, montadas dos dados vivos. */
export function ricExportSheets(
  ideas: Idea[],
  options: RicExportOptions = {},
): XlsxSheet[] {
  const now = options.now ?? new Date();
  const sorted = [...ideas].sort(byNumber);
  const active = sorted.filter((idea) =>
    idea.status !== 'implementada' && idea.status !== 'rejeitada');
  const implemented = sorted.filter((idea) => idea.status === 'implementada');
  const rejected = sorted.filter((idea) => idea.status === 'rejeitada');

  const ricRows: XlsxRow[] = active.map((idea, index) => ({
    height: 15.75,
    cells: [
      numberCell(idea.ric_number),
      left(idea.title),
      left(idea.description),
      dateCell(idea.created_at),
      text(authorName(idea, options)),
      text(roleLabel(idea.author_role)),
      agingCell(idea, index + 3, now),
      text(RIC_SHEET_STATUS[effectiveRicStatus(idea, now)] ?? ''),
      text(idea.adopter_name
        ?? (idea.adopter_id ? options.memberNames?.[idea.adopter_id] : undefined)
        ?? ''),
    ],
  }));

  const concludedRows = (list: Idea[]): XlsxRow[] => list.map((idea, index) => ({
    height: 15.75,
    cells: [
      numberCell(idea.ric_number),
      left(idea.title),
      left(idea.description),
      dateCell(idea.created_at),
      text(developerName(idea, options)),
      text(roleLabel(idea.adopter_role ?? idea.author_role)),
      agingCell(idea, index + 3, now),
      dateCell(finalStatusDate(idea, options)),
    ],
  }));

  const submitted = [...ideas].sort((a, b) =>
    a.created_at.localeCompare(b.created_at) || byNumber(a, b));
  const adopted = sorted
    .filter((idea) => idea.adopter_name || idea.adopter_id)
    .sort((a, b) => (a.adopted_at ?? '').localeCompare(b.adopted_at ?? '')
      || byNumber(a, b));

  const validationEnd = Math.max(ricRows.length + 2, 102);
  return [
    {
      name: 'RIC',
      widths: [5.5, 34, 50.88, 16.88, 17.25, 21.5, 17.5, 18.63, 18.63],
      showGridLines: false,
      freezeRows: 2,
      merges: ['A1:I1'],
      autoFilter: `A2:I${Math.max(2, ricRows.length + 2)}`,
      validations: [
        {
          sqref: `F3:F${validationEnd}`,
          options: ['Capitão/Vice Capitão', 'Gerente', 'Lider', 'Membro', 'Trainee', 'outro'],
        },
        {
          sqref: `H3:H${validationEnd}`,
          options: ['Desenvolvimento', 'Velhas', 'Execução', 'em espera'],
        },
      ],
      conditional: agingConditional(ricRows.length),
      rows: [
        titleRow('RIC Repositório de ideias Calangotec', 9, options.seasonName),
        headerRow(RIC_EXPORT_HEADERS.ric),
        ...ricRows,
      ],
    },
    {
      name: 'Implementadas',
      widths: [5.75, 34, 37.88, 18.38, 17.25, 14.63, 17.5, 19.25],
      showGridLines: false,
      merges: ['A1:H1'],
      autoFilter: `A2:H${Math.max(2, implemented.length + 2)}`,
      conditional: agingConditional(implemented.length),
      rows: [
        titleRow('Implementadas', 8, options.seasonName),
        headerRow(RIC_EXPORT_HEADERS.concluidas),
        ...concludedRows(implemented),
      ],
    },
    {
      name: 'Rejeitadas',
      widths: [5.25, 34, 37.88, 18.38, 17.25, 14.63, 17.5, 19.25],
      showGridLines: false,
      merges: ['A1:H1'],
      autoFilter: `A2:H${Math.max(2, rejected.length + 2)}`,
      conditional: agingConditional(rejected.length),
      rows: [
        titleRow('Rejeitadas', 8, options.seasonName),
        headerRow(RIC_EXPORT_HEADERS.concluidas),
        ...concludedRows(rejected),
      ],
    },
    {
      name: 'Ideias submetidas',
      widths: [21.25, 34.38, 23, 18.88, 18.88, 35.5],
      freezeRows: 1,
      rows: [
        {
          height: 22.5,
          cells: RIC_EXPORT_HEADERS.submetidas.map((header) => ({
            text: header, style: 'formCabecalho' as const,
          })),
        },
        ...submitted.map((idea) => ({
          height: 22.5,
          cells: [
            { number: excelDateTimeSerial(idea.created_at), style: 'formDataHora' as const },
            { text: idea.title, style: 'formTexto' as const },
            { text: idea.description ?? '', style: 'formTexto' as const },
            { text: authorName(idea, options), style: 'formTexto' as const },
            { text: roleLabel(idea.author_role), style: 'formTexto' as const },
            {
              text: idea.change_type
                ? RIC_SHEET_CHANGE_TYPE[idea.change_type] : '',
              style: 'formTexto' as const,
            },
          ],
        })),
      ],
    },
    {
      name: 'Requisição de Desenvolvimento',
      widths: [21.25, 19.75, 18.88, 10.38],
      freezeRows: 1,
      rows: [
        {
          height: 22.5,
          cells: RIC_EXPORT_HEADERS.requisicao.map((header) => ({
            text: header, style: 'formCabecalho' as const,
          })),
        },
        ...adopted.map((idea) => ({
          height: 22.5,
          cells: [
            { number: excelDateTimeSerial(idea.adopted_at), style: 'formDataHora' as const },
            { text: developerName(idea, options), style: 'formTexto' as const },
            { text: roleLabel(idea.adopter_role), style: 'formTexto' as const },
            { number: idea.ric_number ?? null, style: 'formNumero' as const },
          ],
        })),
      ],
    },
  ];
}

/** Nome do arquivo no padrão do molde: RIC_2026.2.xlsx. */
export function ricExportFilename(options: RicExportOptions = {}): string {
  const season = options.seasonName?.trim()
    .replace(/[^\p{L}\p{N}._-]+/gu, '-');
  if (season) return `RIC_${season}.xlsx`;
  return `RIC_${civilToday(options.now ?? new Date())}.xlsx`;
}

/** Bytes do .xlsx atualizado, prontos para baixar no navegador. */
export function buildRicExportXlsx(
  ideas: Idea[],
  options: RicExportOptions = {},
): Uint8Array {
  return buildXlsx(ricExportSheets(ideas, options), options.now ?? new Date());
}
