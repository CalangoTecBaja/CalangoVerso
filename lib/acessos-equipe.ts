// Acessos da equipe (migration 0083): quem já fez login, quem
// entrou mas ainda não trocou a senha inicial e quem nunca entrou.
// A fonte é a RPC admin_member_logins, que lê o último login do
// provedor de autenticação e devolve só nome, situação da conta,
// último login e troca pendente. Sem e-mail nem dado sensível.
// Este módulo é puro: classifica, conta, ordena e busca.

import { foldText } from './text';

export interface MemberLoginRow {
  member_id: string;
  name: string;
  account_state: 'ativo' | 'aguardando_aprovacao';
  last_sign_in_at: string | null;
  must_change_password: boolean;
  /** Conta oculta das listas da equipe (0084). Este bloco é da
   *  Administração, então ela continua aparecendo aqui, marcada. */
  is_hidden?: boolean;
}

export type MemberLoginGroup =
  | 'nunca_entrou' | 'falta_trocar_senha' | 'ja_entrou';

export const MEMBER_LOGIN_GROUP_LABELS: Record<MemberLoginGroup, string> = {
  nunca_entrou: 'Nunca entrou',
  falta_trocar_senha: 'Entrou, falta trocar a senha inicial',
  ja_entrou: 'Já entrou',
};

/**
 * Grupo de cada conta. Quem tem troca de senha pendente e já tem
 * login registrado entrou, mas não concluiu o primeiro acesso:
 * fica separado de quem nunca entrou e de quem já usa o sistema.
 */
export function memberLoginGroup(row: MemberLoginRow): MemberLoginGroup {
  if (!row.last_sign_in_at) return 'nunca_entrou';
  if (row.must_change_password) return 'falta_trocar_senha';
  return 'ja_entrou';
}

export interface MemberLoginSummary {
  total: number;
  nuncaEntrou: number;
  faltaTrocarSenha: number;
  jaEntrou: number;
  aguardandoAprovacao: number;
}

export function summarizeMemberLogins(
  rows: readonly MemberLoginRow[],
): MemberLoginSummary {
  const summary: MemberLoginSummary = {
    total: rows.length,
    nuncaEntrou: 0,
    faltaTrocarSenha: 0,
    jaEntrou: 0,
    aguardandoAprovacao: 0,
  };
  for (const row of rows) {
    const group = memberLoginGroup(row);
    if (group === 'nunca_entrou') summary.nuncaEntrou += 1;
    else if (group === 'falta_trocar_senha') summary.faltaTrocarSenha += 1;
    else summary.jaEntrou += 1;
    if (row.account_state === 'aguardando_aprovacao') {
      summary.aguardandoAprovacao += 1;
    }
  }
  return summary;
}

const byName = (a: MemberLoginRow, b: MemberLoginRow) =>
  a.name.localeCompare(b.name, 'pt-BR');

const byLastLoginDesc = (a: MemberLoginRow, b: MemberLoginRow) =>
  (b.last_sign_in_at ?? '').localeCompare(a.last_sign_in_at ?? '')
  || byName(a, b);

/**
 * Grupos na ordem de ação: quem nunca entrou primeiro, depois quem
 * falta concluir o primeiro acesso e por último quem já entrou.
 * Dentro de quem entrou, último login mais recente primeiro; em
 * quem nunca entrou, nome em ordem alfabética.
 */
export function groupMemberLogins(rows: readonly MemberLoginRow[]): {
  group: MemberLoginGroup;
  label: string;
  rows: MemberLoginRow[];
}[] {
  const order: MemberLoginGroup[] = [
    'nunca_entrou', 'falta_trocar_senha', 'ja_entrou',
  ];
  return order.map((group) => ({
    group,
    label: MEMBER_LOGIN_GROUP_LABELS[group],
    rows: rows
      .filter((row) => memberLoginGroup(row) === group)
      .sort(group === 'nunca_entrou' ? byName : byLastLoginDesc),
  }));
}

/** Busca por nome sem acento nem caixa, sobre todos os grupos. */
export function filterMemberLogins(
  rows: readonly MemberLoginRow[],
  query: string,
): MemberLoginRow[] {
  const needle = foldText(query.trim());
  if (!needle) return [...rows];
  return rows.filter((row) => foldText(row.name).includes(needle));
}

/**
 * Erro de RPC ausente vira declaração de migration faltante, nunca
 * lista vazia fingindo que ninguém entrou.
 */
export function isMissingMemberLoginsRpc(message: string): boolean {
  return /admin_member_logins/.test(message)
    && /(does not exist|schema cache|PGRST202|not find)/i.test(message);
}

export const MISSING_MEMBER_LOGINS =
  'Acessos da equipe indisponível neste ambiente: falta aplicar a '
  + 'migration 0083 (acessos da equipe) no Supabase antes do deploy '
  + 'deste código. Nada foi fingido.';
