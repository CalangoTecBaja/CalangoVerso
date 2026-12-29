// Datas civis da equipe (OR1): o dia que vale é o dia de calendário em
// America/Bahia, não o dia UTC nem o dia do fuso do aparelho. Sem isto,
// uma data "AAAA-MM-DD" era lida como meia-noite UTC e aparecia um dia
// antes na Bahia, e editar uma tarefa com vencimento às 23h59 empurrava
// o prazo um dia a cada salvamento (23h59 na Bahia já é o dia seguinte
// em UTC, e o formulário lia o prefixo UTC da string).
//
// Regras do utilitário único:
// - "AAAA-MM-DD" puro é data civil literal, nunca desloca.
// - Timestamp com fuso é convertido para o dia/hora civis da Bahia.
// - Data e hora de formulário são hora de parede da Bahia e viram o
//   instante ISO correspondente, independente do fuso do aparelho.

export const CIVIL_TIME_ZONE = 'America/Bahia';

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

const pad = (n: number) => String(n).padStart(2, '0');

function isRealCivilDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year
    && probe.getUTCMonth() === month - 1
    && probe.getUTCDate() === day;
}

/** Datas/timestamps no formato civil conhecido não podem normalizar
 *  silenciosamente horas ou dias impossíveis. */
function isValidCivilMatch(match: RegExpExecArray): boolean {
  const [, y, m, d, hh, mm, ss] = match;
  return isRealCivilDate(Number(y), Number(m), Number(d))
    && (hh === undefined || (Number(hh) < 24 && Number(mm) < 60 && Number(ss ?? 0) < 60));
}

interface CivilParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const bahiaParts = new Intl.DateTimeFormat('en-US', {
  timeZone: CIVIL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function partsInBahia(instant: Date): CivilParts {
  const found: Record<string, number> = {};
  for (const part of bahiaParts.formatToParts(instant)) {
    if (part.type !== 'literal') found[part.type] = Number(part.value);
  }
  return {
    year: found.year,
    month: found.month,
    day: found.day,
    hour: found.hour % 24,
    minute: found.minute,
    second: found.second,
  };
}

/** Deslocamento da Bahia em relação ao UTC, em ms, no instante dado. */
function bahiaOffsetMs(instant: Date): number {
  const p = partsInBahia(instant);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  // formatToParts não traz milissegundos: compara no segundo cheio.
  const wholeSecond = Math.floor(instant.getTime() / 1000) * 1000;
  return asUtc - wholeSecond;
}

/**
 * Dia civil (AAAA-MM-DD) de um valor gravado: data pura é literal,
 * timestamp com fuso vira o dia na Bahia, timestamp sem fuso mantém o
 * dia escrito. Inválido ou vazio devolve null.
 */
export function civilDateOf(value?: string | null): string | null {
  if (!value) return null;
  const match = DATE_PREFIX.exec(value.trim());
  if (!match) {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return null;
    const p = partsInBahia(parsed);
    return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  }
  const [, y, m, d, hh, , , zone] = match;
  if (!isValidCivilMatch(match)) return null;
  if (hh === undefined || zone === undefined) return `${y}-${m}-${d}`;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const p = partsInBahia(parsed);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Hora civil (HH:MM) na Bahia de um timestamp; data pura vira 00:00. */
export function civilTimeOf(value?: string | null): string | null {
  if (!value) return null;
  const match = DATE_PREFIX.exec(value.trim());
  if (match && !isValidCivilMatch(match)) return null;
  if (match && match[4] !== undefined && match[7] === undefined) {
    return `${match[4]}:${match[5]}`;
  }
  if (match && match[4] === undefined) {
    return civilDateOf(value) ? '00:00' : null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const p = partsInBahia(parsed);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * Instante ISO de uma data e hora de formulário lidas como hora de
 * parede da Bahia. Editar e salvar sem mexer devolve o mesmo dia,
 * qualquer que seja o fuso do aparelho.
 */
export function civilDateTimeToIso(date: string, time = '12:00'): string | null {
  const dateMatch = DATE_ONLY.exec(date.trim());
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(time.trim());
  if (!dateMatch || !timeMatch) return null;
  const [year, month, day] = [Number(dateMatch[1]), Number(dateMatch[2]), Number(dateMatch[3])];
  const [hour, minute, second] = [Number(timeMatch[1]), Number(timeMatch[2]), Number(timeMatch[3] ?? 0)];
  if (!isRealCivilDate(year, month, day)
    || hour > 23 || minute > 59 || second > 59) return null;
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  // Duas passadas: a primeira estima o deslocamento, a segunda confirma
  // no instante resultante (cobre virada de horário de verão histórica).
  let instant = wallAsUtc - bahiaOffsetMs(new Date(wallAsUtc));
  instant = wallAsUtc - bahiaOffsetMs(new Date(instant));
  return new Date(instant).toISOString();
}

/** Hoje civil na Bahia (AAAA-MM-DD). */
export function civilToday(now: Date = new Date()): string {
  const p = partsInBahia(now);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Primeiro dia do mês civil corrente na Bahia (AAAA-MM-01). */
export function civilMonthStart(now: Date = new Date()): string {
  return `${civilToday(now).slice(0, 7)}-01`;
}

export function fmtDate(iso?: string | null): string {
  const civil = civilDateOf(iso);
  if (!civil) return 'não informada';
  const [year, month, day] = civil.split('-');
  return `${day}/${month}/${year}`;
}

export function fmtDateTime(iso?: string | null): string {
  if (!iso) return 'não informada';
  const civil = civilDateOf(iso);
  const time = civilTimeOf(iso);
  if (!civil || !time) return 'não informada';
  // Data pura não tem hora: mostrar 00:00 inventaria um horário.
  if (DATE_ONLY.test(iso.trim())) return fmtDate(iso);
  const [year, month, day] = civil.split('-');
  return `${day}/${month}/${year.slice(2)}, ${time}`;
}

export function fmtMoney(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Valor para preencher campo de moeda: "1.234,56", sem o prefixo. */
export function fmtMoneyInput(value: number): string {
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
}

/**
 * Lê valor digitado em campo de moeda (L3): aceita vírgula decimal
 * ("1234,56"), milhar com ponto ("1.234,56" ou "1.234") e ponto
 * decimal ("1234.56"). Prefixo R$ e espaços são ignorados. Texto
 * que não é valor devolve null, nunca zero inventado.
 */
export function parseMoneyInput(raw: string): number | null {
  const text = raw.trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  if (!text) return null;
  let normalized: string;
  if (text.includes(',')) {
    // Vírgula manda no decimal; ponto só pode ser milhar.
    if (!/^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+(,\d+)?$/.test(text)) {
      return null;
    }
    normalized = text.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(text)) {
    normalized = text.replace(/\./g, '');
  } else if (/^-?\d+(\.\d+)?$/.test(text)) {
    normalized = text;
  } else {
    return null;
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/** Dias civis até uma data (negativo = passou), contados na Bahia. */
export function daysUntil(iso?: string | null, now: Date = new Date()): number | null {
  const civil = civilDateOf(iso);
  if (!civil) return null;
  const [y, m, d] = civil.split('-').map(Number);
  const today = civilToday(now).split('-').map(Number);
  const diff = Date.UTC(y, m - 1, d) - Date.UTC(today[0], today[1] - 1, today[2]);
  return Math.round(diff / (24 * 60 * 60 * 1000));
}

/** Pluralização real: fmtPlural(1, 'tarefa', 'tarefas') = '1 tarefa';
 *  fmtPlural(3, 'tarefa', 'tarefas') = '3 tarefas'. Sem '(s)' na tela. */
export function fmtPlural(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Número pt-BR (OR7): separador de milhar e casas declaradas por quem
 *  chama; substitui os toLocaleString('pt-BR') espalhados pelas telas. */
export function fmtNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  return value.toLocaleString('pt-BR', options);
}

/** "janeiro de 2026" a partir de um Date (rótulo de mês do calendário). */
export function fmtMonthYear(date: Date): string {
  return date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}

/** "jan. de 2026" a partir de um Date (ingresso, resumo curto). */
export function fmtMonthYearShort(date: Date): string {
  return date.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' });
}

/** "05/01" a partir de um Date ou timestamp (eixo de gráfico). */
export function fmtDayMonth(value: Date | string | number): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return 'não informada';
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

/** Data e hora completas pt-BR de um instante (carimbo de exportação). */
export function fmtDateTimeFull(value: Date | string = new Date()): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return 'não informada';
  return date.toLocaleString('pt-BR');
}
