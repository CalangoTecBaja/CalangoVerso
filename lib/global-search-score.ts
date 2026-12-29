// Pontuação da busca global: mantém a ordem anterior, sem recalcular a
// normalização e os tokens da consulta para cada registro.
import { foldText } from './text';

export function prepareSearchQuery(query: string) {
  const q = foldText(query.trim());
  return { q, tokens: q ? q.split(/\s+/) : [] };
}

/** 0 = começa com, 1 = palavra começa com, 2 = contém, 3 = só no subtítulo. */
export function scoreSearchHit(
  prepared: ReturnType<typeof prepareSearchQuery>, label: string, extra = '',
): number | null {
  const { q, tokens } = prepared;
  if (!q) return null;
  const hayLabel = foldText(label);
  const hayAll = `${hayLabel} ${foldText(extra)}`;
  if (!tokens.every((t) => hayAll.includes(t))) return null;
  if (hayLabel.startsWith(q)) return 0;
  if (hayLabel.split(/[\s›·\u2014-]+/).some((word) => word.startsWith(tokens[0]))) return 1;
  if (hayLabel.includes(q)) return 2;
  return 3;
}
