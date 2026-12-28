// CalangoGPT no cliente: pipeline único de pergunta para a conversa
// completa (/cali) e para o painel Perguntar do launcher (OR4).
// Antes cada frente montava o próprio caminho e divergia em
// validação, fontes, notas e recarga. Aqui o contrato é um só:
// - o cliente envia só pergunta e referências tipadas; system,
//   histórico, memórias e ferramentas são do servidor;
// - provedor em streaming quando o status do servidor declara
//   provedor; modo local no servidor com sessão; demo local no
//   cliente, declarado por quem exibe;
// - limite diário e orçamento são só do servidor (reserva atômica
//   da 0050): o cliente não conta mensagem, não bloqueia por
//   contagem própria e mensagem local não consome cota;
// - fontes do provedor são as do servidor (header), nunca
//   recalculadas no cliente; sem elas, a nota declara o fallback.

import { CALI_LIMITS, type CaliContextRef } from './cali';
import type { AiCard, AiCitation, AiSpecialty } from './types';

export interface CaliLocalFallback {
  markdown: string;
  cards: AiCard[];
  citations: AiCitation[];
  toolsUsed: string[];
  deniedTools?: string[];
}

export interface CaliClientAnswer {
  answerText: string;
  answerMode: 'local' | 'provedor';
  providerName?: string;
  modelName?: string;
  citations: AiCitation[];
  cards: AiCard[];
  toolsUsed: string[];
  deniedTools: string[];
  /** true quando quem respondeu foi o servidor (provedor ou local). */
  serverAnswered: boolean;
}

/** Validação de tamanho compartilhada pelas duas frentes. */
export function caliQuestionError(text: string): string | null {
  return text.length > CALI_LIMITS.maxQuestionChars
    ? `Pergunta acima de ${CALI_LIMITS.maxQuestionChars} caracteres.`
    : null;
}

export async function requestCaliAnswer(input: {
  mode: 'demo' | 'supabase';
  /** Status do servidor declara provedor e a pessoa quer usar. */
  useProvider: boolean;
  question: string;
  specialty: AiSpecialty;
  contextRefs: CaliContextRef[];
  conversationId?: string | null;
  attachmentText?: string;
  /** Pesquisa externa embutida na chamada do provedor. */
  externalSearch?: boolean;
  /** Falso quando a frente trata pesquisa externa fora daqui. */
  allowLocalServer?: boolean;
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
  local: CaliLocalFallback;
}): Promise<CaliClientAnswer> {
  const base: CaliClientAnswer = {
    answerText: input.local.markdown,
    answerMode: 'local',
    citations: [...input.local.citations],
    cards: [...input.local.cards],
    toolsUsed: [...input.local.toolsUsed],
    deniedTools: [...(input.local.deniedTools ?? [])],
    serverAnswered: false,
  };

  if (!input.useProvider) {
    if (input.mode !== 'supabase' || input.allowLocalServer === false) {
      return base;
    }
    // Modo local no servidor: ferramentas com RLS, memórias
    // aprovadas citadas e uso de custo zero gravado pelo servidor.
    // Falha aqui mantém a resposta local do cliente, declarando a
    // falha: sem fingir registro, memória do banco nem resposta do
    // servidor (G1, era a máscara do defeito de cronogramas).
    const serverFailed = (detail: string): CaliClientAnswer => ({
      ...base,
      answerText: `${base.answerText}\n\n> O servidor não respondeu `
        + `(${detail}): esta é a resposta local do navegador, sem `
        + 'memória aprovada do banco e sem registro de uso.',
    });
    try {
      const res = await fetch('/api/cali/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: input.signal,
        body: JSON.stringify({
          mode: 'local',
          ...(input.conversationId
            ? { conversationId: input.conversationId } : {}),
          question: input.question,
          specialty: input.specialty,
          contextRefs: input.contextRefs,
          ...(input.attachmentText
            ? { attachmentText: input.attachmentText } : {}),
        }),
      });
      const json = await res.json().catch(() => ({})) as {
        markdown?: string; citations?: AiCitation[]; cards?: AiCard[];
        toolsUsed?: string[]; deniedTools?: string[];
        usageRecorded?: boolean; error?: string;
      };
      if (res.ok && json.markdown) {
        return {
          answerText: json.markdown + (json.usageRecorded === false
            ? '\n\n> Uso desta consulta não foi gravado: registro no servidor não configurado.'
            : ''),
          answerMode: 'local',
          citations: json.citations ?? [],
          cards: json.cards ?? [],
          toolsUsed: json.toolsUsed ?? base.toolsUsed,
          deniedTools: json.deniedTools ?? base.deniedTools,
          serverAnswered: true,
        };
      }
      return serverFailed(json && typeof json === 'object'
        && 'error' in json && typeof json.error === 'string'
        ? json.error : `HTTP ${res.status}`);
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      return serverFailed(
        err instanceof Error ? err.message : 'erro de rede');
    }
  }

  const res = await fetch('/api/cali/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: input.signal,
    body: JSON.stringify({
      ...(input.mode === 'supabase' && input.conversationId
        ? { conversationId: input.conversationId } : {}),
      question: input.question,
      specialty: input.specialty,
      contextRefs: input.contextRefs,
      ...(input.attachmentText
        ? { attachmentText: input.attachmentText } : {}),
      ...(input.externalSearch ? { externalSearch: true } : {}),
    }),
  });
  if (!res.ok || !res.body) {
    const json = await res.json().catch(() => ({})) as {
      error?: string;
    };
    throw new Error(json.error ?? `HTTP ${res.status}`);
  }
  let citations = base.citations;
  let serverSourcesOk = false;
  const serverCitations = res.headers.get('x-cali-citations');
  if (serverCitations) {
    try {
      const parsed = JSON.parse(
        decodeURIComponent(serverCitations)) as AiCitation[];
      if (Array.isArray(parsed)) {
        citations = parsed;
        serverSourcesOk = true;
      }
    } catch { /* mantém as locais e declara abaixo */ }
  }
  const serverTools = res.headers.get('x-cali-tools');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let streamed = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    streamed += decoder.decode(value, { stream: true });
    input.onDelta?.(streamed);
  }
  if (!streamed.trim()) return base;
  let answerText = streamed;
  if (!serverSourcesOk) {
    answerText += '\n\n> Fontes do servidor não vieram; '
      + 'citações abaixo são das ferramentas locais.';
  }
  if (res.headers.get('x-cali-internal-context') === 'nao-incluido') {
    answerText += '\n\n> Contexto interno não incluído '
      + '(sem ai.use_internal_tools ou demo sem sessão): '
      + 'o provedor não consultou registros internos.';
  }
  return {
    answerText,
    answerMode: 'provedor',
    providerName: res.headers.get('x-cali-provider') ?? undefined,
    modelName: res.headers.get('x-cali-model') ?? undefined,
    citations,
    cards: base.cards,
    toolsUsed: serverTools !== null
      ? (serverTools ? serverTools.split(',') : [])
      : base.toolsUsed,
    deniedTools: (res.headers.get('x-cali-denied-tools') ?? '')
      .split(',').filter(Boolean),
    serverAnswered: true,
  };
}
