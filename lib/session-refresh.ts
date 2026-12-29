// Retorno à aba sem refresh (defeito relatado em 27/12/2026).
//
// O Supabase renova o token ao voltar para a aba e emite
// TOKEN_REFRESHED (e, na recuperação da sessão, pode emitir
// SIGNED_IN da mesma conta). Renovar token não muda dado nenhum:
// recarregar a base inteira por isso desmontava a interface na
// tela de carregamento e perdia rolagem, modal e formulário.
//
// Regra: evento de auth só recarrega quando a conta muda ou entra
// de verdade. Dado fresco ao voltar vem de revalidação silenciosa,
// só quando a última carga completa já está velha, sem tela de
// carregamento e sem desmontar nada.

/** Idade a partir da qual voltar à aba revalida em silêncio. */
export const SESSION_STALE_MS = 2 * 60 * 1000;

export type AuthEventAction =
  | 'ignorar'
  | 'silencioso'
  | 'completo'
  | 'limpar';

/**
 * O que um evento de auth deve fazer com os dados em memória.
 * `loadedUserId` é a conta cuja carga completa já foi aplicada,
 * ou null quando nada foi carregado nesta sessão.
 */
export function authEventAction(
  event: string,
  sessionUserId: string | null,
  loadedUserId: string | null,
): AuthEventAction {
  if (event === 'SIGNED_OUT') return 'limpar';
  // A carga inicial explícita da montagem cobre a sessão existente:
  // INITIAL_SESSION é o mesmo fato chegando pela assinatura.
  if (event === 'INITIAL_SESSION') return 'ignorar';
  // Token renovado, inclusive ao voltar para a aba: a conta e os
  // dados são os mesmos. Frescor é papel da revalidação silenciosa.
  if (event === 'TOKEN_REFRESHED') return 'ignorar';
  if (!sessionUserId) return 'completo';
  if (sessionUserId !== loadedUserId) return 'completo';
  // Mesma conta já carregada: SIGNED_IN de recuperação não recarrega;
  // USER_UPDATED pode ter mudado e-mail ou metadado, relê em silêncio.
  return event === 'USER_UPDATED' ? 'silencioso' : 'ignorar';
}

/**
 * Voltar à aba (ou a rede voltar) revalida em silêncio só com
 * sessão carregada e última carga completa velha. Troca rápida de
 * aba não busca nada; ausência longa atualiza sem tela de espera.
 */
export function shouldRevalidateOnReturn(input: {
  now: number;
  lastLoadedAt: number | null;
  hasLoadedSession: boolean;
}): boolean {
  if (!input.hasLoadedSession || input.lastLoadedAt === null) {
    return false;
  }
  return input.now - input.lastLoadedAt >= SESSION_STALE_MS;
}

/** Duas notificações (online/visibilitychange) podem chegar antes de a
 *  primeira recarga concluir. Reutiliza a promessa para a mesma conta.
 *  Limpeza/troca de conta não permite que resposta antiga libere a nova. */
export class ReturnRefreshGate {
  private pending: { owner: string; job: Promise<void> } | null = null;

  run(owner: string, refresh: () => Promise<void>): Promise<void> {
    if (this.pending?.owner === owner) return this.pending.job;
    const job: Promise<void> = Promise.resolve().then(() => {
      if (this.pending?.job === job) return refresh();
    }).finally(() => {
      if (this.pending?.job === job) this.pending = null;
    });
    this.pending = { owner, job };
    return job;
  }

  clear(): void { this.pending = null; }
}
