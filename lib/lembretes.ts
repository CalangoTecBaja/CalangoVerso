import { civilDateOf, civilToday } from './format';
import type { Reminder } from './types';

// Lembrete é individual (0054): cada pessoa só vê os próprios, nem
// Capitania nem selo de administrador leem lembrete alheio. A RLS
// impõe no servidor; estas funções repetem o recorte na aplicação
// para dashboard, mascote, CalangoGPT e demo nunca mostrarem o que
// o banco não entregaria.
//
// Dono: owner_id quando existe. Registro anterior à 0054, ainda sem
// owner_id na tela, resolve pelo responsável e depois por quem
// criou, que é exatamente o backfill da migration. Sem nenhum dos
// três, o lembrete é órfão arquivado: preservado no banco, visível
// para ninguém.

export function reminderOwnerId(
  reminder: Pick<Reminder, 'owner_id' | 'assignee_id' | 'created_by'>,
): string | null {
  return reminder.owner_id ?? reminder.assignee_id
    ?? reminder.created_by ?? null;
}

export function isOwnReminder(
  reminder: Pick<Reminder, 'owner_id' | 'assignee_id' | 'created_by'>,
  userId?: string | null,
): boolean {
  return Boolean(userId) && reminderOwnerId(reminder) === userId;
}

export function ownReminders<T extends Reminder>(
  reminders: T[], userId?: string | null,
): T[] {
  if (!userId) return [];
  return reminders.filter((r) => isOwnReminder(r, userId));
}

export type ReminderState = 'vencido' | 'hoje' | 'futuro' | 'feito';

/** Estado pelo dia civil da Bahia: vencido é dia já passado, hoje é
 *  o dia corrente mesmo com a hora já passada, futuro é dia seguinte
 *  em diante. Feito vence qualquer data. */
export function reminderState(
  reminder: Pick<Reminder, 'due_at' | 'is_done'>,
  now: Date = new Date(),
): ReminderState {
  if (reminder.is_done) return 'feito';
  const dueDay = civilDateOf(reminder.due_at);
  if (!dueDay) return 'futuro';
  const today = civilToday(now);
  if (dueDay < today) return 'vencido';
  if (dueDay === today) return 'hoje';
  return 'futuro';
}

export const REMINDER_STATE_LABEL: Record<ReminderState, string> = {
  vencido: 'Vencido',
  hoje: 'Hoje',
  futuro: 'Futuro',
  feito: 'Feito',
};

/** Ordenação por vencimento: pendentes do mais antigo para o mais
 *  distante, feitos depois, do vencimento mais recente para o mais
 *  antigo. Título desempata para a ordem não dançar entre cargas. */
export function sortReminders<T extends Reminder>(reminders: T[]): T[] {
  return [...reminders].sort((a, b) => {
    if (a.is_done !== b.is_done) return a.is_done ? 1 : -1;
    const byDue = a.is_done
      ? b.due_at.localeCompare(a.due_at)
      : a.due_at.localeCompare(b.due_at);
    return byDue || a.title.localeCompare(b.title, 'pt-BR');
  });
}
