// Fonte única da contagem de cadastros pendentes (auditoria ao vivo
// de 2026-12-28: Início dizia 1 e Administração dizia 0).
//
// O que conta: cadastro sem perfil aguardando aprovação da
// Capitania ou da Vice-capitania. No modo real é a fila
// pending_registrations carregada na sessão; no demo são os membros
// do seed com status pendente. Ficha incompleta de quem já tem
// perfil NÃO conta aqui: é pendência da própria pessoa, declarada
// no perfil e no chip "item pendente na sua ficha" do Início.
//
// Quem não aprova (sem members.approve) recebe zero: a fila nem
// fica em memória para o selo sozinho, e nenhuma tela inventa
// contagem para quem não pode abrir a fila.

import { canHierarquia as can } from './hierarquia';
import type { Member } from './types';

export const PENDING_REGISTRATIONS_LABEL =
  'cadastros sem perfil aguardando aprovação';

export function pendingRegistrationsCount(input: {
  mode: string;
  currentUser: Member | null;
  pendingRegistrations: readonly unknown[];
  members: readonly Member[];
}): number {
  if (!can(input.currentUser, 'members.approve')) return 0;
  return input.mode === 'supabase'
    ? input.pendingRegistrations.length
    : input.members.filter((m) => m.status === 'pendente').length;
}
