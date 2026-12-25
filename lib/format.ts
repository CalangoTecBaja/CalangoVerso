export function fmtDate(iso?: string | null): string {
  if (!iso) return 'não informada';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'não informada' : d.toLocaleDateString('pt-BR');
}

export function fmtDateTime(iso?: string | null): string {
  if (!iso) return 'não informada';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? 'não informada'
    : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function fmtMoney(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Dias até uma data (negativo = passou). Derivado da data cadastrada. */
export function daysUntil(iso?: string | null): number | null {
  if (!iso) return null;
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - Date.now()) / (24 * 60 * 60 * 1000));
}

export function isOverdue(iso?: string | null): boolean {
  if (!iso) return false;
  return new Date(iso).getTime() < Date.now();
}
