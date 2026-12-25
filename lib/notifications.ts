// Notificações por destinatário: filtro compartilhado do sino
// (components/shell.tsx) e do mascote companheiro (lib/mascote.ts).
//
// No modo Supabase a RLS já entrega só o que é da pessoa, mas no demo a
// coleção inteira está em memória: sem este filtro, o sino e a dica
// contavam notificação de outra pessoa (achado 12 da revisão
// mascote/CalangoGPT). A regra é a mesma nos dois modos, para o demo
// não ensinar um comportamento que o real não tem.
//
// Regra: notificação com user_id é só do destinatário; sem user_id
// (null ou ausente) é aviso geral, para toda a equipe. Sem usuário
// atual, só aviso geral passa: notificação pessoal nunca aparece para
// quem não é o destinatário.

import type { Notification } from './types';

export function isNotificationForUser(
  notification: Pick<Notification, 'user_id'>,
  userId: string | null | undefined,
): boolean {
  if (!notification.user_id) return true;
  return Boolean(userId) && notification.user_id === userId;
}

/** Só as notificações que a pessoa pode ver, na ordem recebida. */
export function notificationsForUser<T extends Pick<Notification, 'user_id'>>(
  notifications: readonly T[],
  userId: string | null | undefined,
): T[] {
  return notifications.filter((n) => isNotificationForUser(n, userId));
}

/** Não lidas da pessoa (aviso geral conta para todo mundo). */
export function unreadNotificationCount(
  notifications: readonly Pick<Notification, 'user_id' | 'is_read'>[],
  userId: string | null | undefined,
): number {
  return notificationsForUser(notifications, userId)
    .filter((n) => !n.is_read).length;
}
