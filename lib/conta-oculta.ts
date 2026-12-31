// Conta oculta (migration 0084, pedido de Marcelo em 2026-12-31):
// a Administração pode ocultar uma conta das listas da equipe. A
// pessoa continua acessando normalmente, com o mesmo cargo e os
// mesmos dados; ela só some de Equipe, cards, tabela, organograma,
// busca e demais listas para os outros. Quem continua vendo é a
// própria pessoa e, na Administração, Capitania, Vice-capitania e
// selo técnico, no bloco Contas ocultas, para poder mostrar de novo.
// O servidor repete a cerca: o diretório nem entrega a conta oculta
// para quem não é a própria pessoa nem abre a Administração. Este
// módulo é puro: classifica, filtra e valida a troca.

import { canHierarquia, type MemberLike } from './hierarquia';
import { foldText } from './text';
import type { Member } from './types';

export function isHiddenAccount(
  member: Pick<Member, 'is_hidden'> | null | undefined,
): boolean {
  return member?.is_hidden === true;
}

/** Quem gerencia conta oculta: quem abre a Administração, comando
 *  (members.approve) ou selo técnico (admin.access). Mesma cerca da
 *  RPC set_member_hidden e da leitura do diretório no servidor. */
export function canManageHiddenAccounts(
  actor: MemberLike | null | undefined,
): boolean {
  return canHierarquia(actor, 'members.approve')
    || canHierarquia(actor, 'admin.access');
}

/**
 * Pessoas que aparecem nas listas gerais para quem está olhando:
 * conta oculta sai para todos, menos para a própria pessoa. Nem
 * Capitania, Vice ou selo veem a conta oculta no hall da equipe;
 * eles a veem só no bloco Contas ocultas da Administração.
 */
export function visibleMembers<T extends Pick<Member, 'id' | 'is_hidden'>>(
  members: readonly T[] | null | undefined,
  viewerId: string | null | undefined,
): T[] {
  return (members ?? []).filter(
    (member) => !isHiddenAccount(member) || member.id === viewerId);
}

/** Contas ocultas, para o bloco da Administração. */
export function hiddenAccounts<T extends Pick<Member, 'id' | 'is_hidden' | 'full_name' | 'display_name'>>(
  members: readonly T[],
): T[] {
  return members
    .filter((member) => isHiddenAccount(member))
    .sort((a, b) => (a.display_name?.trim() || a.full_name)
      .localeCompare(b.display_name?.trim() || b.full_name, 'pt-BR'));
}

/** Busca do bloco da Administração, sem acento nem caixa. */
export function filterAccountsByName<
  T extends Pick<Member, 'full_name' | 'display_name'>,
>(members: readonly T[], query: string): T[] {
  const q = foldText(query.trim());
  if (!q) return [...members];
  return members.filter((member) => foldText(
    `${member.display_name ?? ''} ${member.full_name}`).includes(q));
}

/** Recusa da troca, ou null quando pode. O banco repete a cerca. */
export function validateHiddenChange(input: {
  actor: MemberLike | null | undefined;
  target: Pick<Member, 'id' | 'status' | 'is_hidden'> | null | undefined;
  hidden: boolean;
}): string | null {
  if (!canManageHiddenAccounts(input.actor)) {
    return 'Ocultar ou mostrar uma conta é da Capitania, da Vice-capitania ou do selo técnico, na Administração.';
  }
  if (!input.target) return 'Pessoa não encontrada. Recarregue a página.';
  if (input.hidden && input.target.status !== 'ativo') {
    return 'Só conta ativa pode ficar oculta. Conta arquivada já está fora das listas e cadastro pendente ainda não tem perfil.';
  }
  if (isHiddenAccount(input.target) === input.hidden) {
    return input.hidden
      ? 'Esta conta já está oculta.'
      : 'Esta conta já está visível nas listas da equipe.';
  }
  return null;
}

export const MISSING_HIDDEN_ACCOUNT =
  'Conta oculta indisponível neste ambiente: falta aplicar a '
  + 'migration 0084 (conta oculta) no Supabase, antes do deploy '
  + 'deste código. Nada foi gravado nem fingido.';

export function isMissingHiddenAccountRpc(message: string): boolean {
  return /set_member_hidden|is_hidden/i.test(message)
    && /could not find|does not exist|schema cache|column/i.test(message);
}
