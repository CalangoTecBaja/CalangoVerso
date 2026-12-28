// CalangoGPT: execução do provedor com fallback honesto (G4).
// Servidor somente. A rota de chat usa esta orquestração e a suíte
// test:cali-g4 a prova com provedor simulado, sem chamada real e sem
// chave de verdade: streaming normalizado, fallback só antes do
// primeiro trecho, interrupção depois do primeiro trecho sem
// misturar provedores e cancelamento de quem perguntou.
//
// Regra central: fallback só entre provedores autorizados e com
// preço próprio, já filtrados por eligibleFallbackConfigs. Quem
// responde é declarado nos headers da rota; custo usa a tarifa de
// quem respondeu e a reserva foi pelo pior caso.

import {
  streamChat, type CaliFetch, type ChatMessage, type ProviderConfig,
  type ProviderUsage, type StreamEvent,
} from './cali-server';

export interface StartedProviderChat {
  config: ProviderConfig;
  firstDelta: string;
  iterator: AsyncIterator<StreamEvent>;
  /** Tokens reais acumulados; a rota lê depois de drenar o stream. */
  usageRef: { current: ProviderUsage };
  /** Provedores tentados antes de quem respondeu, para auditoria. */
  attemptedSlugs: string[];
}

/** Tenta cada provedor autorizado até o primeiro trecho de texto.
 *  Falha antes do primeiro trecho passa ao próximo; depois dele,
 *  quem começou termina ou interrompe declarado, sem fallback. */
export async function startProviderChat(input: {
  configs: ProviderConfig[];
  messages: ChatMessage[];
  signal?: AbortSignal;
  fetchImpl?: CaliFetch;
}): Promise<StartedProviderChat | { error: Error; attemptedSlugs: string[] }> {
  const attemptedSlugs: string[] = [];
  let lastError: Error | null = null;
  for (const config of input.configs) {
    attemptedSlugs.push(config.slug);
    const usageRef: { current: ProviderUsage } = {
      current: { inputTokens: null, outputTokens: null },
    };
    try {
      const iterator = streamChat(
        config, input.messages, input.signal, input.fetchImpl,
      )[Symbol.asyncIterator]();
      for (;;) {
        const next = await iterator.next();
        if (next.done) break;
        if (next.value.usage) usageRef.current = next.value.usage;
        if (next.value.delta) {
          return {
            config,
            firstDelta: next.value.delta,
            iterator,
            usageRef,
            attemptedSlugs: attemptedSlugs.slice(0, -1),
          };
        }
      }
      lastError = new Error(
        `Provedor ${config.slug} não retornou texto.`);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      console.error(
        `[cali] provedor ${config.slug} falhou antes do 1º trecho:`,
        lastError.message);
      // Cancelamento de quem perguntou não é falha do provedor:
      // não tenta fallback gastando cota de uma pergunta abandonada.
      if (input.signal?.aborted) break;
    }
  }
  return {
    error: lastError ?? new Error('Nenhum provedor autorizado respondeu.'),
    attemptedSlugs,
  };
}
