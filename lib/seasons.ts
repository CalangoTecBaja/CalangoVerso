import { civilDateOf, civilToday } from './format';
import type { Prototype, Season } from './types';

// Temporadas (T1 a T3, 2026-12-26): entidade oficial com período
// civil, status derivado e atual derivada do período em
// America/Bahia. A flag is_current virou legado: ela só segura a
// leitura enquanto a temporada marcada ainda não tem período
// preenchido, declarada como atual legada. Com período preenchido,
// quem manda é o calendário cadastrado, sem troca manual.
//
// Criação e edição passam pela mesma validação aqui e pela RPC
// save_season da 0052 no banco: nome normalizado único entre não
// arquivadas, período sem sobreposição entre não arquivadas, ano
// coerente com o período. Duplicada antiga não é apagada nem movida
// sem prévia humana: entra na fila de fusão da Administração.

export type SeasonStatus =
  | 'planejada' | 'atual' | 'encerrada' | 'arquivada' | 'sem_periodo';

export const SEASON_STATUS_LABELS: Record<SeasonStatus, string> = {
  planejada: 'planejada',
  atual: 'atual',
  encerrada: 'encerrada',
  arquivada: 'arquivada',
  sem_periodo: 'sem período',
};

/** Nome comparável: espaços colapsados e caixa baixa, igual ao banco. */
export function normalizeSeasonName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function seasonPeriod(
  season: Pick<Season, 'starts_at' | 'ends_at'>,
): { startsAt: string; endsAt: string } | null {
  const startsAt = civilDateOf(season.starts_at);
  const endsAt = civilDateOf(season.ends_at);
  if (!startsAt || !endsAt || startsAt > endsAt) return null;
  return { startsAt, endsAt };
}

/** Ponto de partida editável do preenchimento guiado: o ano civil
 *  inteiro. É sugestão para conferir, nunca afirmação do período
 *  real da temporada. */
export function suggestedPeriodForYear(year: number): {
  startsAt: string; endsAt: string;
} {
  return { startsAt: `${year}-01-01`, endsAt: `${year}-12-31` };
}

export function seasonStatus(
  season: Season, today: string = civilToday(),
): SeasonStatus {
  if (season.archived_at) return 'arquivada';
  const period = seasonPeriod(season);
  if (!period) return 'sem_periodo';
  if (today < period.startsAt) return 'planejada';
  if (today > period.endsAt) return 'encerrada';
  return 'atual';
}

export interface CurrentSeasonResolution {
  /** Temporada atual resolvida, ou null declarada. */
  season: Season | null;
  /** periodo: derivada do calendário. legado: flag antiga segurando
   *  temporada ainda sem período. nenhuma: sem atual hoje. */
  source: 'periodo' | 'legado' | 'nenhuma';
  /** Mais de um período cobre hoje (dado antigo sobreposto): a
   *  escolhida é a de início mais recente e a ambiguidade é
   *  declarada para conferência, nunca escondida. */
  ambiguous: Season[];
  /** Próxima temporada planejada depois de hoje, se houver. */
  next: Season | null;
  /** Última temporada encerrada antes de hoje, se houver. */
  lastEnded: Season | null;
  /** Atual existe e nenhuma sucessora começa depois dela. */
  successorMissing: boolean;
  /** Temporadas não arquivadas ainda sem período preenchido. */
  pendingPeriod: Season[];
}

export function currentSeasonResolution(
  seasons: Season[], today: string = civilToday(),
): CurrentSeasonResolution {
  const active = seasons.filter((s) => !s.archived_at);
  const covering = active
    .filter((s) => {
      const period = seasonPeriod(s);
      return period && period.startsAt <= today && today <= period.endsAt;
    })
    .sort((a, b) =>
      String(b.starts_at).localeCompare(String(a.starts_at))
      || a.name.localeCompare(b.name, 'pt-BR'));
  const future = active
    .filter((s) => {
      const period = seasonPeriod(s);
      return period && period.startsAt > today;
    })
    .sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)));
  const ended = active
    .filter((s) => {
      const period = seasonPeriod(s);
      return period && period.endsAt < today;
    })
    .sort((a, b) => String(b.ends_at).localeCompare(String(a.ends_at)));
  const pendingPeriod = active.filter((s) => !seasonPeriod(s));

  if (covering.length) {
    const season = covering[0];
    const period = seasonPeriod(season)!;
    return {
      season,
      source: 'periodo',
      ambiguous: covering.length > 1 ? covering : [],
      next: future[0] ?? null,
      lastEnded: ended[0] ?? null,
      successorMissing: !active.some((s) => {
        const other = seasonPeriod(s);
        return s.id !== season.id && other && other.startsAt > period.endsAt;
      }),
      pendingPeriod,
    };
  }

  // Legado declarado: a flag antiga só segura temporada que ainda
  // não tem período. Temporada marcada com período que não cobre
  // hoje não volta a ser atual pela flag: a virada já aconteceu.
  const legacy = active.find((s) => s.is_current && !seasonPeriod(s)) ?? null;
  return {
    season: legacy,
    source: legacy ? 'legado' : 'nenhuma',
    ambiguous: [],
    next: future[0] ?? null,
    lastEnded: ended[0] ?? null,
    successorMissing: false,
    pendingPeriod,
  };
}

/** Temporada atual derivada (com legado declarado na resolução). */
export function derivedCurrentSeason(
  seasons: Season[], today: string = civilToday(),
): Season | null {
  return currentSeasonResolution(seasons, today).season;
}

export function sortSeasons(seasons: Season[]): Season[] {
  return [...seasons].sort((a, b) =>
    Number(Boolean(a.archived_at)) - Number(Boolean(b.archived_at))
    || String(b.starts_at ?? '').localeCompare(String(a.starts_at ?? ''))
    || b.year - a.year
    || a.name.localeCompare(b.name, 'pt-BR'));
}

/** Rótulo único de temporada: nome sem ano duplicado, com o status
 *  derivado. Atual legada sem período é nomeada como legada, nunca
 *  como atual do calendário. */
export function seasonLabel(
  season: Season, today: string = civilToday(),
): string {
  const base = season.name.includes(String(season.year))
    ? season.name
    : `${season.name} (${season.year})`;
  const status = seasonStatus(season, today);
  if (status === 'sem_periodo') {
    return season.is_current
      ? `${base} · atual legada, período pendente`
      : `${base} · sem período`;
  }
  return `${base} · ${SEASON_STATUS_LABELS[status]}`;
}

/** Rótulo único de protótipo em seletor: nome e ano, para carro
 *  homônimo de outro ano não ser indistinguível. Seletor pede ano,
 *  nunca nome, status nem período da temporada. */
export function prototypeSeasonLabel(
  prototype: Pick<Prototype, 'name' | 'season_id'>,
  seasons: Season[],
): string {
  const season = seasons.find((s) => s.id === prototype.season_id);
  return season
    ? `${prototype.name} · ${season.year}`
    : `${prototype.name} · sem temporada`;
}

// Seletor de ano (2026-12-27, pedido do Marcelo): em campo de
// formulário e filtro, temporada se escolhe pelo ano, um item por
// ano, sem repetir nome, "sem período" nem "atual legada". O banco
// continua guardando temporadas e vínculos como estão: escolher um
// ano resolve para o registro canônico daquele ano, escolhido aqui
// de forma declarada. Duplicata real (ex.: "2024" e "Temporada
// 2024") aparece uma vez só; fundir continua sendo decisão humana
// na Administração, nunca efeito colateral de selecionar.

/** Registro canônico de um ano, nesta ordem: não arquivada antes de
 *  arquivada; a atual derivada antes das outras; com período antes
 *  de sem período; nome padrão "Temporada AAAA" antes de nome
 *  livre; por fim a ordenação estável de sortSeasons. */
export function canonicalSeasonForYear(
  seasons: Season[], year: number, today: string = civilToday(),
): Season | null {
  const candidates = seasons.filter((s) => s.year === year);
  if (!candidates.length) return null;
  const currentId = derivedCurrentSeason(seasons, today)?.id;
  const rank = (s: Season): number[] => [
    s.archived_at ? 1 : 0,
    s.id === currentId ? 0 : 1,
    seasonPeriod(s) ? 0 : 1,
    normalizeSeasonName(s.name) === `temporada ${year}` ? 0 : 1,
  ];
  return sortSeasons(candidates).sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i += 1) {
      if (ra[i] !== rb[i]) return ra[i] - rb[i];
    }
    return 0;
  })[0];
}

export interface SeasonYearOption {
  year: number;
  /** Registro canônico do ano: é ele que a seleção grava ou filtra. */
  season: Season;
  /** Só o ano, com "atual" simples no ano da temporada atual. */
  label: string;
  isCurrent: boolean;
}

/** Anos selecionáveis, mais recente primeiro, um item por ano.
 *  Arquivada só entra com includeArchived (filtros históricos) ou
 *  quando é o ano do valor já gravado, para o campo nunca mostrar
 *  vazio com vínculo existente. */
export function seasonYearOptions(
  seasons: Season[],
  options: {
    includeArchived?: boolean;
    valueSeasonId?: string | null;
    today?: string;
  } = {},
): SeasonYearOption[] {
  const today = options.today ?? civilToday();
  const valueYear = options.valueSeasonId
    ? seasons.find((s) => s.id === options.valueSeasonId)?.year
    : undefined;
  const years = [...new Set(seasons
    .filter((s) => options.includeArchived
      || !s.archived_at || s.year === valueYear)
    .map((s) => s.year))]
    .sort((a, b) => b - a);
  const current = derivedCurrentSeason(seasons, today);
  return years.flatMap((year) => {
    const season = canonicalSeasonForYear(seasons, year, today);
    if (!season) return [];
    const isCurrent = current?.year === year;
    return [{
      year,
      season,
      isCurrent,
      label: isCurrent ? `${year} · atual` : String(year),
    }];
  });
}

/** Ano do vínculo gravado, para o seletor mostrar o ano mesmo
 *  quando o registro gravado não é o canônico do ano. Sem tocar no
 *  valor: o vínculo só muda se a pessoa escolher outro ano. */
export function seasonYearOf(
  seasons: Season[], seasonId: string | null | undefined,
): number | null {
  if (!seasonId) return null;
  return seasons.find((s) => s.id === seasonId)?.year ?? null;
}

/** Anos sugeridos para pré-preencher uma temporada nova: passado e
 *  futuro próximos. Ano repetido não é duplicidade desde T1: o que
 *  não pode repetir é nome normalizado nem período sobreposto. */
export function suggestedSeasonYears(
  seasons: Season[], currentYear = Number(civilToday().slice(0, 4)),
): number[] {
  const existing = new Set(seasons.map((s) => s.year));
  const years: number[] = [];
  for (let year = currentYear + 3; year >= currentYear - 10; year -= 1) {
    if (!existing.has(year)) years.push(year);
  }
  return years;
}

export interface SeasonInput {
  name: string;
  year: number;
  starts_at: string | null;
  ends_at: string | null;
}

export type SeasonValidation =
  | { ok: true; value: SeasonInput }
  | { ok: false; error: string };

/**
 * Validação única de criação e edição, a mesma nos dois caminhos da
 * tela e repetida no banco pela 0052. Período é opcional no ato de
 * criar (preenchimento guiado depois), mas, quando informado, vem
 * completo, válido e sem sobreposição com outra não arquivada.
 */
export function validateSeasonInput(
  seasons: Season[],
  input: {
    name: string;
    year: string | number;
    startsAt?: string | null;
    endsAt?: string | null;
  },
  excludeId?: string | null,
): SeasonValidation {
  const cleanName = input.name.trim().replace(/\s+/g, ' ');
  if (!cleanName) return { ok: false, error: 'Dê um nome à temporada.' };
  const year = Number(input.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return { ok: false, error: 'Informe um ano válido, por exemplo 2025.' };
  }
  const startsRaw = input.startsAt?.trim() || null;
  const endsRaw = input.endsAt?.trim() || null;
  if (Boolean(startsRaw) !== Boolean(endsRaw)) {
    return {
      ok: false,
      error: 'Informe início e fim do período, ou deixe os dois vazios para preencher depois.',
    };
  }
  const startsAt = startsRaw ? civilDateOf(startsRaw) : null;
  const endsAt = endsRaw ? civilDateOf(endsRaw) : null;
  if (startsRaw && (!startsAt || !endsAt)) {
    return { ok: false, error: 'Período com data inválida. Confira início e fim.' };
  }
  if (startsAt && endsAt && startsAt > endsAt) {
    return { ok: false, error: 'O início do período não pode ser depois do fim.' };
  }
  if (startsAt && endsAt) {
    const startYear = Number(startsAt.slice(0, 4));
    const endYear = Number(endsAt.slice(0, 4));
    if (year < startYear || year > endYear) {
      return {
        ok: false,
        error: `O ano de referência (${year}) precisa estar dentro do período (${startYear} a ${endYear}).`,
      };
    }
  }
  const others = seasons.filter((s) => s.id !== excludeId && !s.archived_at);
  const duplicate = others.find(
    (s) => normalizeSeasonName(s.name) === normalizeSeasonName(cleanName));
  if (duplicate) {
    return {
      ok: false,
      error: `Já existe a temporada “${duplicate.name}” (${duplicate.year}). Selecione ela na lista ou funda as duplicadas na Administração.`,
    };
  }
  if (startsAt && endsAt) {
    const overlap = others.find((s) => {
      const period = seasonPeriod(s);
      return period && period.startsAt <= endsAt && startsAt <= period.endsAt;
    });
    if (overlap) {
      const period = seasonPeriod(overlap)!;
      return {
        ok: false,
        error: `O período sobrepõe a temporada “${overlap.name}” (${period.startsAt} a ${period.endsAt}). Ajuste as datas ou arquive a outra antes.`,
      };
    }
  }
  return {
    ok: true,
    value: { name: cleanName, year, starts_at: startsAt, ends_at: endsAt },
  };
}

export interface NewSeasonInput extends SeasonInput {}

/** Compatibilidade do caminho inline: mesma validação única, com
 *  período opcional. */
export function validateNewSeason(
  seasons: Season[],
  name: string,
  yearRaw: string,
  startsAt?: string | null,
  endsAt?: string | null,
): SeasonValidation {
  return validateSeasonInput(seasons, {
    name, year: yearRaw, startsAt, endsAt,
  });
}

/** Grupos de duplicadas pelo nome normalizado, para a fila de fusão.
 *  Arquivada fora: fusão já resolvida não volta para a fila. */
export function duplicateSeasonGroups(seasons: Season[]): Season[][] {
  const byName = new Map<string, Season[]>();
  for (const season of seasons) {
    if (season.archived_at) continue;
    const key = normalizeSeasonName(season.name);
    byName.set(key, [...(byName.get(key) ?? []), season]);
  }
  return [...byName.values()].filter((group) => group.length > 1);
}

/** Temporada cujo período contém a data civil, se houver. */
export function seasonForCivilDate(
  seasons: Season[], civilDate: string | null,
): Season | null {
  if (!civilDate) return null;
  return seasons.find((s) => {
    if (s.archived_at) return false;
    const period = seasonPeriod(s);
    return period && period.startsAt <= civilDate && civilDate <= period.endsAt;
  }) ?? null;
}
