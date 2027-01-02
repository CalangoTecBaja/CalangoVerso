// Conversões de campos comuns a Formulários e Assinaturas.
// Sem mudança de contrato: hora civil da Bahia, nome exibido e fallback.
import type { Member } from './types';

export function memberDisplay(member?: Member | null): string {
  return member?.display_name || member?.full_name || 'Pessoa da equipe';
}

export function deadlineInputValue(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bahia', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

export function deadlineFromInput(value: string): string {
  // Hora de parede da Bahia (UTC-3, sem horário de verão desde 2019).
  return new Date(`${value}:00-03:00`).toISOString();
}
