import { fmtPlural } from './format';
import type { Member, MemberBirthday } from './types';

// Aniversários da equipe (migration 0026): lógica pura, sem React.
//
// PRIVACIDADE: a data de nascimento completa vive em member_personal_data
// (dados pessoais: própria pessoa, Capitania e Gerente). Calendário e
// dashboard consomem só a view member_birthdays, que expõe dia e mês,
// nunca o ano. Idade calculada só aparece na ficha de quem já pode ver
// dados pessoais (ou da própria pessoa).
//
// Regra do 29/02: em ano não bissexto o aniversário é comemorado em
// 28/02, e a idade vira nesse dia. A regra vale igual no calendário,
// no dashboard e no cálculo de idade.

export interface BirthDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

/** Aceita só AAAA-MM-DD de data real (2023-02-29 não existe e retorna null). */
export function parseBirthDate(value?: string | null): BirthDateParts | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(year, month - 1, day);
  if (probe.getFullYear() !== year || probe.getMonth() !== month - 1
    || probe.getDate() !== day) {
    return null;
  }
  return { year, month, day };
}

export const MAX_PLAUSIBLE_AGE = 120;

/** Erro de validação da data de nascimento, ou null se está plausível. */
export function validateBirthDate(
  value: string, today: Date = new Date(),
): string | null {
  if (!value.trim()) return null; // campo opcional
  const parts = parseBirthDate(value);
  if (!parts) return 'Data de nascimento inválida.';
  const birth = new Date(parts.year, parts.month - 1, parts.day);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (birth > startOfToday) return 'Data de nascimento não pode ser futura.';
  if (ageOn(parts, today) > MAX_PLAUSIBLE_AGE) {
    return `Data de nascimento implausível (idade acima de ${MAX_PLAUSIBLE_AGE} anos).`;
  }
  return null;
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/** Dia comemorado num ano: 29/02 vira 28/02 em ano não bissexto. */
export function observedBirthday(
  day: number, month: number, year: number,
): { day: number; month: number } {
  if (month === 2 && day === 29 && !isLeapYear(year)) return { day: 28, month: 2 };
  return { day, month };
}

/** Idade em anos completos na data de referência (hoje por padrão). */
export function ageOn(parts: BirthDateParts, today: Date = new Date()): number {
  const observed = observedBirthday(parts.day, parts.month, today.getFullYear());
  let age = today.getFullYear() - parts.year;
  const monthNow = today.getMonth() + 1;
  if (monthNow < observed.month
    || (monthNow === observed.month && today.getDate() < observed.day)) {
    age -= 1;
  }
  return age;
}

export function ageLabel(birthDate?: string | null, today: Date = new Date()): string | null {
  const parts = parseBirthDate(birthDate);
  if (!parts) return null;
  const age = ageOn(parts, today);
  return `${age} ${age === 1 ? 'ano' : 'anos'}`;
}

export interface BirthdayOccurrence {
  member_id: string;
  name: string;
  /** Dia comemorado no ano da ocorrência (29/02 pode virar 28). */
  day: number;
  month: number; // 1-12
  year: number;
  /** Data local da ocorrência (meio-dia, para não escorregar de fuso). */
  at: Date;
  isToday: boolean;
  /** Dias até a ocorrência a partir de hoje (negativo se já passou no ano). */
  daysUntil: number;
}

function displayNameOf(member: Member): string {
  return member.display_name?.trim() || member.full_name;
}

function occurrence(
  birthday: MemberBirthday, member: Member, year: number, today: Date,
): BirthdayOccurrence {
  const observed = observedBirthday(birthday.birth_day, birthday.birth_month, year);
  const at = new Date(year, observed.month - 1, observed.day, 12, 0, 0);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const startOfAt = new Date(year, observed.month - 1, observed.day);
  const daysUntil = Math.round((startOfAt.getTime() - startOfToday.getTime()) / 86400000);
  return {
    member_id: member.id,
    name: displayNameOf(member),
    day: observed.day,
    month: observed.month,
    year,
    at,
    isToday: daysUntil === 0,
    daysUntil,
  };
}

/**
 * Ocorrências de aniversário num ano, só de membros ativos com data
 * cadastrada. Quem está arquivado ou pendente não entra no calendário
 * nem no dashboard.
 */
export function birthdayOccurrencesInYear(
  birthdays: MemberBirthday[],
  members: Member[],
  year: number,
  today: Date = new Date(),
): BirthdayOccurrence[] {
  const byId = new Map(members.map((m) => [m.id, m]));
  const out: BirthdayOccurrence[] = [];
  for (const birthday of birthdays) {
    const member = byId.get(birthday.member_id);
    if (!member || member.status !== 'ativo') continue;
    if (birthday.birth_month < 1 || birthday.birth_month > 12
      || birthday.birth_day < 1 || birthday.birth_day > 31) continue;
    out.push(occurrence(birthday, member, year, today));
  }
  return out.sort((a, b) => a.month - b.month || a.day - b.day
    || a.name.localeCompare(b.name, 'pt-BR'));
}

/**
 * Aniversariantes de um mês (1-12), ordenados pelo dia e depois pelo
 * nome. É a lista do widget do dashboard (mês atual) e serve para
 * qualquer mês exibido no calendário.
 */
export function birthdaysOfMonth(
  birthdays: MemberBirthday[],
  members: Member[],
  year: number,
  month: number,
  today: Date = new Date(),
): BirthdayOccurrence[] {
  return birthdayOccurrencesInYear(birthdays, members, year, today)
    .filter((o) => o.month === month);
}

/** Deriva dia/mês de uma data completa, para espelhos locais (demo/store). */
export function birthdayFromBirthDate(
  memberId: string, birthDate?: string | null,
): MemberBirthday | null {
  const parts = parseBirthDate(birthDate);
  if (!parts) return null;
  return { member_id: memberId, birth_day: parts.day, birth_month: parts.month };
}
