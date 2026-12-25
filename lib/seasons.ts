import type { Season } from './types';

// Temporadas: a lista do seletor é extensa e ordenada (mais recente
// primeiro, atual sinalizada). Criar temporada nova é ato de quem tem
// admin.access (RLS de seasons); sugestão de ano só pré-preenche o
// formulário, nada nasce sem a pessoa confirmar.

export function sortSeasons(seasons: Season[]): Season[] {
  return [...seasons].sort((a, b) =>
    b.year - a.year
    || Number(b.is_current) - Number(a.is_current)
    || a.name.localeCompare(b.name, 'pt-BR'));
}

export function seasonLabel(season: Season): string {
  const base = season.name.includes(String(season.year))
    ? season.name
    : `${season.name} (${season.year})`;
  return season.is_current ? `${base} · atual` : base;
}

/** Anos sugeridos para pré-preencher uma temporada nova: passado e
 *  futuro próximos, sem os anos que já têm temporada cadastrada. */
export function suggestedSeasonYears(
  seasons: Season[], currentYear = new Date().getFullYear(),
): number[] {
  const existing = new Set(seasons.map((s) => s.year));
  const years: number[] = [];
  for (let year = currentYear + 3; year >= currentYear - 10; year -= 1) {
    if (!existing.has(year)) years.push(year);
  }
  return years;
}

export interface NewSeasonInput { name: string; year: number }

export function validateNewSeason(
  seasons: Season[], name: string, yearRaw: string,
): { ok: true; value: NewSeasonInput } | { ok: false; error: string } {
  const cleanName = name.trim();
  if (!cleanName) return { ok: false, error: 'Dê um nome à temporada.' };
  const year = Number(yearRaw);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return { ok: false, error: 'Informe um ano válido, por exemplo 2025.' };
  }
  const duplicate = seasons.find((s) =>
    s.year === year
    || s.name.trim().toLowerCase() === cleanName.toLowerCase());
  if (duplicate) {
    return {
      ok: false,
      error: `Já existe a temporada “${duplicate.name}” (${duplicate.year}). Selecione ela na lista.`,
    };
  }
  return { ok: true, value: { name: cleanName, year } };
}
