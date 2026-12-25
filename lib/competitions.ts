import type { Competition } from './types';

/**
 * Separação e ordenação das competições (aba Competições, 2026-12-24):
 * futuras em destaque no topo (mais próxima primeiro), passadas abaixo
 * (mais recente primeiro) e sem data em seção própria, sem inventar data.
 * A classificação é por dia local: competição que começa hoje, ou cujo
 * período inclui hoje, está em andamento e fica no destaque.
 */
export type CompetitionTiming = 'andamento' | 'futura' | 'passada' | 'sem-data';

export interface GroupedCompetitions {
  /** Em andamento primeiro, depois futuras da mais próxima para a mais distante. */
  upcoming: Competition[];
  /** Passadas da mais recente para a mais antiga. */
  past: Competition[];
  /** Sem data de início nem de fim cadastrada, por nome. */
  undated: Competition[];
}

function dayKey(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function competitionTiming(
  competition: Pick<Competition, 'starts_at' | 'ends_at'>,
  now: Date = new Date(),
): CompetitionTiming {
  const start = dayKey(competition.starts_at);
  const end = dayKey(competition.ends_at) ?? start;
  if (!start && !end) return 'sem-data';
  const today = dayKey(now.toISOString()) as string;
  // Só fim cadastrado: vale como o dia da competição.
  const first = start ?? (end as string);
  const last = end as string;
  if (last < today) return 'passada';
  if (first > today) return 'futura';
  return 'andamento';
}

function byStartAsc(a: Competition, b: Competition): number {
  const ka = dayKey(a.starts_at) ?? dayKey(a.ends_at) ?? '';
  const kb = dayKey(b.starts_at) ?? dayKey(b.ends_at) ?? '';
  return ka.localeCompare(kb) || a.name.localeCompare(b.name, 'pt-BR');
}

function byEndDesc(a: Competition, b: Competition): number {
  const ka = dayKey(a.ends_at) ?? dayKey(a.starts_at) ?? '';
  const kb = dayKey(b.ends_at) ?? dayKey(b.starts_at) ?? '';
  return kb.localeCompare(ka) || a.name.localeCompare(b.name, 'pt-BR');
}

export function groupCompetitions(
  competitions: Competition[],
  now: Date = new Date(),
): GroupedCompetitions {
  const ongoing: Competition[] = [];
  const future: Competition[] = [];
  const past: Competition[] = [];
  const undated: Competition[] = [];
  for (const competition of competitions) {
    const timing = competitionTiming(competition, now);
    if (timing === 'andamento') ongoing.push(competition);
    else if (timing === 'futura') future.push(competition);
    else if (timing === 'passada') past.push(competition);
    else undated.push(competition);
  }
  ongoing.sort(byStartAsc);
  future.sort(byStartAsc);
  past.sort(byEndDesc);
  undated.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return { upcoming: [...ongoing, ...future], past, undated };
}

/** Próxima competição com data futura (em andamento não conta como próxima). */
export function nextCompetition(
  competitions: Competition[],
  now: Date = new Date(),
): Competition | undefined {
  return groupCompetitions(competitions, now).upcoming
    .find((c) => competitionTiming(c, now) === 'futura');
}
