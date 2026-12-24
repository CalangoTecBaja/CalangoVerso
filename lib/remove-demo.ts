import type { HubData } from './types';

// Remoção segura do demo (R2): apaga só registros fictícios marcados e o que
// depende deles, preservando qualquer registro real de controle.
// Um registro é demo se o conteúdo contém "[DEMO]", e-mail @demo. ou SKU
// DEMO-. Depois, em cascata, sai quem referencia um id removido (comentário
// de tarefa demo, voto em ideia demo etc.), até estabilizar. Registro sem
// marca e sem referência a demo nunca é tocado.

const DEMO_MARK = /\[DEMO\]|@demo\.|DEMO-/;

export interface DemoRemovalPreview {
  total: number;
  porColecao: Record<string, number>;
}

function isDemoRecord(record: unknown): boolean {
  return DEMO_MARK.test(JSON.stringify(record));
}

export function planDemoRemoval(data: HubData): Map<string, Set<string>> {
  const removed = new Map<string, Set<string>>();
  const removedIds = new Set<string>();
  for (const [collection, records] of Object.entries(data)) {
    if (!Array.isArray(records)) continue;
    const set = new Set<string>();
    for (const r of records as { id?: string }[]) {
      if (r && typeof r === 'object' && r.id && isDemoRecord(r)) {
        set.add(r.id); removedIds.add(r.id);
      }
    }
    removed.set(collection, set);
  }
  // Cascata por referência a id removido, até estabilizar.
  let changed = true;
  while (changed) {
    changed = false;
    for (const [collection, records] of Object.entries(data)) {
      if (!Array.isArray(records)) continue;
      const set = removed.get(collection)!;
      for (const r of records as { id?: string }[]) {
        if (!r || typeof r !== 'object' || !r.id || set.has(r.id)) continue;
        const text = JSON.stringify(r);
        for (const id of removedIds) {
          if (text.includes(`"${id}"`)) {
            set.add(r.id); removedIds.add(r.id); changed = true; break;
          }
        }
      }
    }
  }
  return removed;
}

export function previewDemoRemoval(data: HubData): DemoRemovalPreview {
  const plan = planDemoRemoval(data);
  const porColecao: Record<string, number> = {};
  let total = 0;
  for (const [collection, set] of plan) {
    if (set.size) { porColecao[collection] = set.size; total += set.size; }
  }
  return { total, porColecao };
}

/** Aplica a remoção e devolve dados novos + relatório. Não muta a entrada. */
export function removeDemoData(data: HubData): { data: HubData; relatorio: DemoRemovalPreview } {
  const plan = planDemoRemoval(data);
  const relatorio = previewDemoRemoval(data);
  const next = { ...data } as unknown as Record<string, unknown>;
  for (const [collection, records] of Object.entries(data)) {
    if (!Array.isArray(records)) continue;
    const set = plan.get(collection)!;
    next[collection] = (records as { id?: string }[]).filter((r) => !r?.id || !set.has(r.id));
  }
  return { data: next as unknown as HubData, relatorio };
}
