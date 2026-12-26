'use client';

// Base das participações (OR7: separado de participacoes.tsx):
// leitura das coleções, rótulos e validação do formulário de
// participação. Sem tela; quem renderiza importa daqui.

import { competitionYear as civilCompetitionYear } from '@/lib/legado';
import { achievementsSummary, formatOverallPosition, formatTotalPoints, sortPrototypes, suggestedPrototypeForCompetition, validateEntryCoherence } from '@/lib/prototypes';
import type { Competition, CompetitionAward, CompetitionEntry, CompetitionResult, HubData, Prototype } from '@/lib/types';

// Tipos e constantes oficiais: lib/types.ts e lib/prototypes.ts
// (frente de banco, migrations 0039/0040). Valores gravados são texto
// PT com inicial maiúscula, exatamente os checks do banco.

export const ENTRIES = 'competition_entries' as const;
export const RESULTS = 'competition_results' as const;
export const AWARDS = 'competition_awards' as const;

export function competitionEntries(data: HubData): CompetitionEntry[] {
  return data.competition_entries ?? [];
}
export function competitionResults(data: HubData): CompetitionResult[] {
  return data.competition_results ?? [];
}
export function competitionAwards(data: HubData): CompetitionAward[] {
  return data.competition_awards ?? [];
}
export function coverPathOf(
  prototype: Prototype,
): string | null {
  return prototype.cover_photo_path?.trim()
    ? prototype.cover_photo_path : null;
}

/** Ordenação declarada: sortPrototypes de lib/prototypes.ts. */
export const sortPrototypesForDisplay = sortPrototypes;

export function entriesForCompetition(
  data: HubData, competitionId: string,
): CompetitionEntry[] {
  return competitionEntries(data)
    .filter((e) => e.competition_id === competitionId)
    .sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
}
export function entriesForPrototype(
  data: HubData, prototypeId: string,
): CompetitionEntry[] {
  const competitionDate = (id: string) => {
    const c = data.competitions.find((x) => x.id === id);
    return c?.starts_at ?? c?.ends_at ?? '';
  };
  return competitionEntries(data)
    .filter((e) => e.prototype_id === prototypeId)
    .sort((a, b) => competitionDate(b.competition_id)
      .localeCompare(competitionDate(a.competition_id)));
}
export function resultsForEntry(
  data: HubData, entryId: string,
): CompetitionResult[] {
  return competitionResults(data).filter((r) => r.entry_id === entryId);
}
export function awardsForEntry(
  data: HubData, entryId: string,
): CompetitionAward[] {
  return competitionAwards(data).filter((a) => a.entry_id === entryId);
}

/** Melhor colocação geral, ou null sem registro (achievementsSummary). */
export function bestOverallPosition(
  entries: CompetitionEntry[],
): number | null {
  return achievementsSummary(entries, []).bestPosition;
}

export function positionLabel(entry: CompetitionEntry): string | null {
  const formatted = formatOverallPosition(entry);
  if (!formatted) return null;
  return entry.teams_count
    ? `${formatted} equipes`
    : `${formatted} lugar`;
}

export function pointsLabel(points?: number | null): string | null {
  const formatted = formatTotalPoints({ total_points: points });
  return formatted ? `${formatted} pontos` : null;
}

/** Carro sugerido: suggestedPrototypeForCompetition (lib/prototypes.ts). */
export function suggestedPrototypeForCompetitionFor(
  data: HubData, competition: Competition,
): Prototype | undefined {
  return suggestedPrototypeForCompetition(
    data.prototypes, data.seasons, competition);
}

/** Ano civil da competição em America/Bahia, mesma implementação
 *  do legado: data pura não desloca e ano do nome é o último recurso
 *  declarado na revisão de temporadas. */
export function competitionYear(competition?: Competition): number | null {
  if (!competition) return null;
  return civilCompetitionYear(competition);
}

export function parseOptionalNumber(raw: string): number | null {
  const text = raw.trim().replace(/\./g, '').replace(',', '.');
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : Number.NaN;
}

export function parseOptionalInt(raw: string): number | null {
  const value = parseOptionalNumber(raw);
  return value === null ? null : Math.trunc(value);
}

export interface EntryInput {
  competition_id: string;
  prototype_id: string;
  car_number: string;
  category: string;
  overall_position: string;
  total_points: string;
  teams_count: string;
  status: string;
  notes: string;
  source_url: string;
  source_label: string;
}

/** Coerência da participação: erro em português ou null. */
export function validateEntryInput(
  data: HubData, input: EntryInput, editingId?: string,
): string | null {
  if (!input.competition_id) return 'Escolha a competição.';
  if (!input.prototype_id) return 'Escolha o protótipo.';
  const duplicate = competitionEntries(data).some((e) =>
    e.id !== editingId
    && e.competition_id === input.competition_id
    && e.prototype_id === input.prototype_id);
  if (duplicate) {
    return 'Este carro já tem participação nesta competição. Edite a participação existente.';
  }
  const position = parseOptionalInt(input.overall_position);
  const teams = parseOptionalInt(input.teams_count);
  const points = parseOptionalNumber(input.total_points);
  if (position !== null && (Number.isNaN(position) || position < 1)) {
    return 'Colocação geral precisa ser um número inteiro a partir de 1.';
  }
  if (teams !== null && (Number.isNaN(teams) || teams < 1)) {
    return 'Total de equipes precisa ser um número inteiro a partir de 1.';
  }
  if (points !== null && (Number.isNaN(points) || points < 0)) {
    return 'Pontuação total não pode ser negativa.';
  }
  if (position !== null && teams !== null && position > teams) {
    return 'Colocação geral maior que o total de equipes. Confira os dois números.';
  }
  const coherence = validateEntryCoherence({
    competition_id: input.competition_id,
    prototype_id: input.prototype_id,
    status: input.status,
    overall_position: position,
    teams_count: teams,
    total_points: points,
  });
  return coherence.errors[0] ?? null;
}

export function entryPayload(input: EntryInput): Record<string, unknown> {
  return {
    competition_id: input.competition_id,
    prototype_id: input.prototype_id,
    car_number: input.car_number.trim() || null,
    category: input.category.trim() || null,
    overall_position: parseOptionalInt(input.overall_position),
    total_points: parseOptionalNumber(input.total_points),
    teams_count: parseOptionalInt(input.teams_count),
    status: input.status,
    notes: input.notes.trim() || null,
    source_url: input.source_url.trim() || null,
    source_label: input.source_label.trim() || null,
  };
}

// ---------------------------------------------------------------------------
// Catálogo fixo das sete provas: formulário guiado e salvamento.
// A colocação geral mora na participação e aparece destacada, fora
// desta lista. Linha vazia não cria resultado; linha existente
// esvaziada por completo é excluída ao salvar, com aviso na tela.
// ---------------------------------------------------------------------------
