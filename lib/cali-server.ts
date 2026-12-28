// CalangoGPT — servidor SOMENTE. Nunca importar de componente cliente:
// chaves de provedor vivem em variáveis de ambiente do servidor e jamais
// chegam ao navegador, ao localStorage ou ao banco.
//
// DECISÃO SDK × fetch direto (documentada no README): fetch direto atrás de
// uma interface única. Motivos: 6 provedores com formatos parecidos
// (OpenAI/Groq/DeepSeek/compatível compartilham chat/completions),
// streaming SSE simples de normalizar, zero dependência nova e controle
// total de timeout/fallback/orçamento. Vercel AI SDK traria abstração
// maior que o necessário nesta fase; se um dia houver tool-calling nativo
// do modelo ou múltiplos provedores simultâneos, reavaliar.
//
// Sem provedor configurado: mode 'local' — a UI responde com as
// ferramentas internas determinísticas e declara o modo. Nenhuma chave é
// inventada, reutilizada de outro serviço ou pedida ao usuário final.

import { redactSensitive } from './cali-base';
import { sanitizeExternalQuery } from './cali-escrita';
import type {
  CaliProviderSlug, CaliProviderStatus,
} from './cali-apresentacao';

export interface ProviderConfig {
  slug: CaliProviderSlug;
  apiKey: string;
  model: string;
  baseUrl: string;
  temperature: number;
  timeoutMs: number;
  maxOutputTokens: number;
  inputPricePerMillion: number | null;
  outputPricePerMillion: number | null;
  embeddingModel: string | null;
  /** Preço próprio dos embeddings, por milhão de tokens de entrada.
   *  Sem ele, embeddings ficam desligados de forma declarada (G4):
   *  nunca se estima com a tarifa do modelo de chat. */
  embeddingPricePerMillion: number | null;
  /** true quando é provedor de reserva autorizado (fallback). */
  isFallback: boolean;
}

const DEFAULT_BASE: Record<CaliProviderSlug, string> = {
  openai: 'https://api.openai.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  deepseek: 'https://api.deepseek.com/v1',
  compativel: '',
  anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
};

const KEY_ENV: Record<CaliProviderSlug, string> = {
  openai: 'CALI_OPENAI_API_KEY',
  gemini: 'CALI_GEMINI_API_KEY',
  anthropic: 'CALI_ANTHROPIC_API_KEY',
  deepseek: 'CALI_DEEPSEEK_API_KEY',
  groq: 'CALI_GROQ_API_KEY',
  compativel: 'CALI_COMPAT_API_KEY',
};

function num(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && value ? n : fallback;
}

function price(value: string | undefined): number | null {
  if (!value) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Configuração por ambiente. Provedor E modelo são definidos pela
 *  administração: sem CALI_PROVIDER + CALI_MODEL + chave, é modo local.
 *  Nenhum modelo é padrão garantido — exemplos no .env.example são
 *  rotulados "a conferir" na documentação do provedor. */
export function providerConfig(
  env: NodeJS.ProcessEnv = process.env,
): ProviderConfig | null {
  const slug = (env.CALI_PROVIDER ?? '').trim().toLowerCase() as CaliProviderSlug;
  if (!(slug in DEFAULT_BASE)) return null;
  const apiKey = env[KEY_ENV[slug]]?.trim();
  const model = env.CALI_MODEL?.trim();
  if (!apiKey || !model) return null;
  const baseUrl = (env.CALI_BASE_URL?.trim() || DEFAULT_BASE[slug])
    .replace(/\/$/, '');
  if (!baseUrl) return null;
  return {
    slug, apiKey, model, baseUrl,
    temperature: num(env.CALI_TEMPERATURE, 0.3),
    timeoutMs: num(env.CALI_TIMEOUT_MS, 60000),
    maxOutputTokens: num(env.CALI_MAX_OUTPUT_TOKENS, 2048),
    inputPricePerMillion: price(env.CALI_INPUT_PRICE_PER_MILLION_USD),
    outputPricePerMillion: price(env.CALI_OUTPUT_PRICE_PER_MILLION_USD),
    embeddingModel: env.CALI_EMBEDDING_MODEL?.trim() || null,
    embeddingPricePerMillion:
      price(env.CALI_EMBEDDING_PRICE_PER_MILLION_USD),
    isFallback: false,
  };
}

/** Fallback só entre provedores autorizados explicitamente
 *  (CALI_FALLBACK_PROVIDERS=openai,groq com as respectivas chaves e
 *  modelos CALI_FALLBACK_MODEL_<SLUG>). Sem lista, sem fallback
 *  silencioso. Cada fallback tem preço próprio (G4):
 *  CALI_FALLBACK_INPUT_PRICE_PER_MILLION_USD_<SLUG> e
 *  CALI_FALLBACK_OUTPUT_PRICE_PER_MILLION_USD_<SLUG>, conferidos na
 *  página do provedor pela equipe. Fallback sem preço próprio é
 *  declarado no status e nunca entra na tentativa: a reserva é pelo
 *  pior caso entre principal e fallbacks elegíveis, nunca pela
 *  tarifa errada. Base própria opcional em
 *  CALI_FALLBACK_BASE_URL_<SLUG>, obrigatória para compativel. */
export function fallbackConfigs(
  env: NodeJS.ProcessEnv = process.env,
): ProviderConfig[] {
  const list = (env.CALI_FALLBACK_PROVIDERS ?? '')
    .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const out: ProviderConfig[] = [];
  for (const slug of list as CaliProviderSlug[]) {
    if (!(slug in DEFAULT_BASE)) continue;
    const apiKey = env[KEY_ENV[slug]]?.trim();
    const model = env[`CALI_FALLBACK_MODEL_${slug.toUpperCase()}`]?.trim();
    const baseUrl = (env[`CALI_FALLBACK_BASE_URL_${slug.toUpperCase()}`]
      ?.trim() || DEFAULT_BASE[slug]).replace(/\/$/, '');
    if (!apiKey || !model || !baseUrl) continue;
    const tag = slug.toUpperCase();
    out.push({
      slug, apiKey, model, baseUrl,
      temperature: num(env.CALI_TEMPERATURE, 0.3),
      timeoutMs: num(env.CALI_TIMEOUT_MS, 60000),
      maxOutputTokens: num(env.CALI_MAX_OUTPUT_TOKENS, 2048),
      inputPricePerMillion:
        price(env[`CALI_FALLBACK_INPUT_PRICE_PER_MILLION_USD_${tag}`]),
      outputPricePerMillion:
        price(env[`CALI_FALLBACK_OUTPUT_PRICE_PER_MILLION_USD_${tag}`]),
      embeddingModel: null,
      embeddingPricePerMillion: null,
      isFallback: true,
    });
  }
  return out;
}

/** Fallback elegível é o que tem preço próprio completo. Sem preço,
 *  fora da tentativa e declarado: fail-closed, nunca tarifa do
 *  principal emprestada. */
export function eligibleFallbackConfigs(
  env: NodeJS.ProcessEnv = process.env,
): ProviderConfig[] {
  return fallbackConfigs(env).filter((cfg) =>
    cfg.inputPricePerMillion != null
    && cfg.outputPricePerMillion != null);
}

/** Embeddings prontos: modelo e preço próprio. Sem um dos dois,
 *  desligados de forma declarada e a busca textual segue. */
export function embeddingsReady(
  cfg: ProviderConfig | null,
): cfg is ProviderConfig {
  return Boolean(cfg?.embeddingModel)
    && cfg?.embeddingPricePerMillion != null;
}

/** Teto reservável de uma chamada, aos preços de um provedor:
 *  entrada conservadora de 1 token a cada 3 caracteres mais o teto
 *  de saída. Sem preço, null: com orçamento a reserva bloqueia. */
export function estimateProviderReservedCostUsd(
  cfg: ProviderConfig, inputChars: number,
): number | null {
  if (cfg.inputPricePerMillion == null
    || cfg.outputPricePerMillion == null) return null;
  const inputTokens = Math.ceil(Math.max(0, inputChars) / 3);
  return (inputTokens * cfg.inputPricePerMillion
    + Math.max(0, cfg.maxOutputTokens)
      * cfg.outputPricePerMillion) / 1_000_000;
}

/** Reserva do chat é o pior caso entre principal e fallbacks
 *  elegíveis (G4): quem responder, o teto já estava reservado com a
 *  tarifa dele. Principal sem preço devolve null e bloqueia. */
export function estimateChatReservedCostUsd(
  configs: ProviderConfig[], inputChars: number,
): number | null {
  if (!configs.length) return null;
  const estimates = configs.map((cfg) =>
    estimateProviderReservedCostUsd(cfg, inputChars));
  if (estimates.some((value) => value == null)) return null;
  return Math.max(...(estimates as number[]));
}

/** Teto reservável dos embeddings: caracteres a 1 token por 3, ao
 *  preço próprio. Sem preço, null e a rota recusa declarando. */
export function estimateEmbeddingReservedCostUsd(
  cfg: ProviderConfig, inputChars: number,
): number | null {
  if (cfg.embeddingPricePerMillion == null) return null;
  const inputTokens = Math.ceil(Math.max(0, inputChars) / 3);
  return (inputTokens * cfg.embeddingPricePerMillion) / 1_000_000;
}

export interface ExternalSearchConfig {
  provider: 'tavily' | 'brave';
  apiKey: string;
  /** Preço próprio por busca, em dólar. Sem ele, pesquisa externa
   *  fica desligada de forma declarada (G4, decisão 8). */
  pricePerSearchUsd: number | null;
}

/** Pesquisa externa desligada por padrão (decisão 8): só liga com
 *  CALI_EXTERNAL_SEARCH_ENABLED=true, provedor e chave da equipe, e
 *  ainda pede Control Center e permissão na rota. Preço próprio em
 *  CALI_SEARCH_PRICE_PER_SEARCH_USD entra na reserva; sem preço, a
 *  rota recusa declarando a falta. */
export function externalSearchConfig(
  env: NodeJS.ProcessEnv = process.env,
): ExternalSearchConfig | null {
  if (env.CALI_EXTERNAL_SEARCH_ENABLED !== 'true') return null;
  const provider = (env.CALI_SEARCH_PROVIDER ?? '').trim().toLowerCase();
  const apiKey = env.CALI_SEARCH_API_KEY?.trim();
  if ((provider !== 'tavily' && provider !== 'brave') || !apiKey) return null;
  return {
    provider, apiKey,
    pricePerSearchUsd: price(env.CALI_SEARCH_PRICE_PER_SEARCH_USD),
  };
}

export function caliStatus(
  env: NodeJS.ProcessEnv = process.env,
): CaliProviderStatus {
  const cfg = providerConfig(env);
  const search = externalSearchConfig(env);
  const fallbacks = fallbackConfigs(env);
  const eligible = fallbacks.filter((f) =>
    f.inputPricePerMillion != null && f.outputPricePerMillion != null);
  return {
    mode: cfg ? 'provedor' : 'local',
    provider: cfg?.slug,
    model: cfg?.model,
    // Pronto para uso é com preço: sem preço, desligado declarado.
    externalSearchConfigured: Boolean(search)
      && search?.pricePerSearchUsd != null,
    embeddingsConfigured: embeddingsReady(cfg),
    providerPriceConfigured: Boolean(cfg)
      && cfg?.inputPricePerMillion != null
      && cfg?.outputPricePerMillion != null,
    fallbackConfigured: eligible.length,
    fallbackWithoutPrice: fallbacks.length - eligible.length,
    externalProcessingNotice: cfg
      ? 'Provedor ligado: a pergunta digitada e o anexo colado vão '
        + 'para o provedor configurado pela equipe, junto dos '
        + 'registros necessários filtrados pela sua permissão.'
      : undefined,
  };
}

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

function headers(cfg: ProviderConfig): Record<string, string> {
  if (cfg.slug === 'anthropic') {
    return {
      'content-type': 'application/json',
      'x-api-key': cfg.apiKey,
      'anthropic-version': '2023-06-01',
    };
  }
  if (cfg.slug === 'gemini') {
    return { 'content-type': 'application/json', 'x-goog-api-key': cfg.apiKey };
  }
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${cfg.apiKey}`,
  };
}

function chatRequest(
  cfg: ProviderConfig, messages: ChatMessage[],
): { url: string; body: unknown } {
  const system = messages.filter((m) => m.role === 'system')
    .map((m) => m.content).join('\n\n');
  const rest = messages.filter((m) => m.role !== 'system');
  switch (cfg.slug) {
    case 'anthropic':
      return {
        url: `${cfg.baseUrl}/messages`,
        body: {
          model: cfg.model, system, stream: true,
          max_tokens: cfg.maxOutputTokens, temperature: cfg.temperature,
          messages: rest.map((m) => ({ role: m.role, content: m.content })),
        },
      };
    case 'gemini':
      return {
        url: `${cfg.baseUrl}/models/${encodeURIComponent(cfg.model)}:streamGenerateContent?alt=sse`,
        body: {
          systemInstruction: system ? { parts: [{ text: system }] } : undefined,
          contents: rest.map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
          })),
          generationConfig: {
            temperature: cfg.temperature,
            maxOutputTokens: cfg.maxOutputTokens,
          },
        },
      };
    default: // openai, groq, deepseek, compativel
      return {
        url: `${cfg.baseUrl}/chat/completions`,
        body: {
          model: cfg.model, stream: true,
          temperature: cfg.temperature, max_tokens: cfg.maxOutputTokens,
          messages,
          // Tokens reais no evento final (quando o provedor suporta);
          // compatível genérico pode rejeitar campo desconhecido.
          ...(cfg.slug === 'compativel'
            ? {} : { stream_options: { include_usage: true } }),
        },
      };
  }
}

/** Extrai o delta de texto de um evento SSE já parseado, por provedor. */
export function extractDelta(slug: CaliProviderSlug, event: unknown): string {
  const e = event as Record<string, any>;
  if (!e || typeof e !== 'object') return '';
  if (slug === 'anthropic') {
    return e.type === 'content_block_delta' ? String(e.delta?.text ?? '') : '';
  }
  if (slug === 'gemini') {
    const parts = e.candidates?.[0]?.content?.parts ?? [];
    return parts.map((p: any) => String(p?.text ?? '')).join('');
  }
  return String(e.choices?.[0]?.delta?.content ?? '');
}

export interface ProviderUsage {
  inputTokens: number | null;
  outputTokens: number | null;
}

/** Tokens REAIS de um evento SSE, quando o provedor informa. Sem usage no
 *  evento: null/null (desconhecido) — nunca 0 silencioso. */
export function extractUsage(
  slug: CaliProviderSlug, event: unknown,
): Partial<ProviderUsage> {
  const e = event as Record<string, any>;
  if (!e || typeof e !== 'object') return {};
  const num = (v: unknown) =>
    (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
  if (slug === 'anthropic') {
    if (e.type === 'message_start') {
      return { inputTokens: num(e.message?.usage?.input_tokens) };
    }
    if (e.type === 'message_delta') {
      return { outputTokens: num(e.usage?.output_tokens) };
    }
    return {};
  }
  if (slug === 'gemini') {
    return {
      inputTokens: num(e.usageMetadata?.promptTokenCount),
      outputTokens: num(e.usageMetadata?.candidatesTokenCount),
    };
  }
  // OpenAI/Groq/DeepSeek/compatível: usage no evento final do stream.
  return {
    inputTokens: num(e.usage?.prompt_tokens),
    outputTokens: num(e.usage?.completion_tokens),
  };
}

export interface StreamEvent {
  delta: string;
  /** Preenchido no fim do stream com os tokens reais (ou null/null). */
  usage?: ProviderUsage;
}

/** Streaming real do provedor, normalizado para texto puro + usage final.
 *  Defesa em profundidade: redação sensível na entrada (a garantia
 *  estrutural é a ferramenta nunca ler coleção sensível).
 *  Erro do provedor: detalhe vai para o log do servidor, nunca ao cliente. */
export type CaliFetch = typeof fetch;

export async function* streamChat(
  cfg: ProviderConfig, messages: ChatMessage[],
  signal?: AbortSignal,
  fetchImpl: CaliFetch = fetch,
): AsyncGenerator<StreamEvent> {
  const safe = messages.map((m) => ({ ...m, content: redactSensitive(m.content) }));
  const { url, body } = chatRequest(cfg, safe);
  const timeout = AbortSignal.timeout(cfg.timeoutMs);
  const combined = signal
    ? AbortSignal.any([signal, timeout]) : timeout;
  const res = await fetchImpl(url, {
    method: 'POST', headers: headers(cfg),
    body: JSON.stringify(body), signal: combined,
  });
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    console.error(
      `[cali] provedor ${cfg.slug} HTTP ${res.status}: ${detail.slice(0, 500)}`);
    throw new Error(`Provedor ${cfg.slug} respondeu HTTP ${res.status}.`);
  }
  const usage: ProviderUsage = { inputTokens: null, outputTokens: null };
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const handleLine = (line: string): string => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return '';
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') return '';
    try {
      const event: unknown = JSON.parse(data);
      const partial = extractUsage(cfg.slug, event);
      if (partial.inputTokens != null) usage.inputTokens = partial.inputTokens;
      if (partial.outputTokens != null) usage.outputTokens = partial.outputTokens;
      return extractDelta(cfg.slug, event);
    } catch { return ''; /* evento parcial: ignora */ }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const delta = handleLine(line);
      if (delta) yield { delta };
    }
  }
  const tail = handleLine(buffer);
  if (tail) yield { delta: tail };
  yield { delta: '', usage };
}

/** Teste de conexão: chamada mínima real ao provedor (nunca simulada).
 *  Sem provedor configurado, devolve o modo local declarado. Detalhe de
 *  erro do provedor fica no log do servidor. */
export async function testProviderConnection(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: CaliFetch = fetch,
): Promise<{
  ok: boolean; mode: 'local' | 'provedor'; message: string;
  provider?: CaliProviderSlug; model?: string; usage?: ProviderUsage;
  priceConfigured?: boolean; embeddingsConfigured?: boolean;
  fallbackConfigured?: number; fallbackWithoutPrice?: number;
}> {
  const cfg = providerConfig(env);
  if (!cfg) {
    return {
      ok: false, mode: 'local',
      message: 'Sem provedor no servidor: modo local.',
    };
  }
  try {
    let text = '';
    let usage: ProviderUsage = { inputTokens: null, outputTokens: null };
    for await (const event of streamChat(cfg, [
      { role: 'user', content: 'Responda apenas: ok' },
    ], undefined, fetchImpl)) {
      text += event.delta;
      if (event.usage) usage = event.usage;
      if (text.length > 20 && event.usage) break;
    }
    const status = caliStatus(env);
    return {
      ok: true, mode: 'provedor', provider: cfg.slug, model: cfg.model,
      usage,
      priceConfigured: status.providerPriceConfigured,
      embeddingsConfigured: status.embeddingsConfigured,
      fallbackConfigured: status.fallbackConfigured,
      fallbackWithoutPrice: status.fallbackWithoutPrice,
      message: `Conexão com ${cfg.slug} (${cfg.model}) respondeu.`
        + (status.providerPriceConfigured
          ? ' Preço configurado.'
          : ' Sem preço configurado: o provedor bloqueia na reserva '
            + 'até a equipe configurar a tarifa.'),
    };
  } catch (err) {
    console.error('[cali] teste de conexão falhou:', err);
    return {
      ok: false, mode: 'provedor', provider: cfg.slug, model: cfg.model,
      message: 'Provedor não respondeu ao teste. Detalhe no log.',
    };
  }
}

/** Embeddings do provedor (OpenAI-compatível e Gemini). Sem modelo de
 *  embedding configurado, lança — a busca textual local continua valendo.
 *  Devolve também os tokens reais de entrada quando o provedor informa. */
export async function embedTexts(
  cfg: ProviderConfig, texts: string[],
  fetchImpl: CaliFetch = fetch,
): Promise<{ embeddings: number[][]; usage: ProviderUsage }> {
  if (!cfg.embeddingModel) {
    throw new Error('Busca semântica indisponível: sem embeddings no servidor.');
  }
  const safe = texts.map((t) => redactSensitive(t).slice(0, 4000));
  if (cfg.slug === 'gemini') {
    const res = await fetchImpl(
      `${cfg.baseUrl}/models/${encodeURIComponent(cfg.embeddingModel)}:batchEmbedContents`,
      {
        method: 'POST', headers: headers(cfg),
        body: JSON.stringify({
          requests: safe.map((text) => ({
            model: `models/${cfg.embeddingModel}`,
            content: { parts: [{ text }] },
          })),
        }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
    if (!res.ok) {
      console.error(`[cali] embeddings gemini HTTP ${res.status}`);
      throw new Error(`Embeddings HTTP ${res.status}`);
    }
    const json = await res.json() as { embeddings?: { values: number[] }[] };
    return {
      embeddings: (json.embeddings ?? []).map((e) => e.values),
      // batchEmbedContents não informa tokens de entrada:
      // desconhecido, nunca 0. Saída de embedding é zero por
      // desenho, não é token gerado.
      usage: { inputTokens: null, outputTokens: 0 },
    };
  }
  if (cfg.slug === 'anthropic') {
    throw new Error('Este provedor não oferece embeddings: use a busca textual.');
  }
  const res = await fetchImpl(`${cfg.baseUrl}/embeddings`, {
    method: 'POST', headers: headers(cfg),
    body: JSON.stringify({ model: cfg.embeddingModel, input: safe }),
    signal: AbortSignal.timeout(cfg.timeoutMs),
  });
  if (!res.ok) {
    console.error(`[cali] embeddings ${cfg.slug} HTTP ${res.status}`);
    throw new Error(`Embeddings HTTP ${res.status}`);
  }
  const json = await res.json() as {
    data?: { embedding: number[] }[];
    usage?: { prompt_tokens?: number; total_tokens?: number };
  };
  return {
    embeddings: (json.data ?? []).map((d) => d.embedding),
    usage: {
      inputTokens: typeof json.usage?.prompt_tokens === 'number'
        ? json.usage.prompt_tokens : null,
      outputTokens: 0,
    },
  };
}

export interface ExternalResult { title: string; url: string; snippet: string }

/** Resultado externo é dado não confiável: só link http(s), sem tag. */
function cleanExternalResults(rows: ExternalResult[]): ExternalResult[] {
  const strip = (value: string) => value.replace(/<[^>]*>/g, '').trim();
  return rows.flatMap((row) => {
    try {
      const url = new URL(row.url);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return [];
      return [{
        title: strip(row.title).slice(0, 200),
        url: url.href,
        snippet: strip(row.snippet).slice(0, 300),
      }];
    } catch { return []; }
  });
}

/** Pesquisa externa real (Tavily ou Brave) — só com configuração do
 *  servidor; o termo já chega sanitizado e é sanitizado de novo aqui. */
export async function externalSearch(
  query: string, env: NodeJS.ProcessEnv = process.env,
  fetchImpl: CaliFetch = fetch,
): Promise<ExternalResult[]> {
  const cfg = externalSearchConfig(env);
  if (!cfg) {
    throw new Error('Pesquisa externa indisponível: sem configuração no servidor.');
  }
  const q = sanitizeExternalQuery(query);
  if (cfg.provider === 'tavily') {
    const res = await fetchImpl('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ api_key: cfg.apiKey, query: q, max_results: 5 }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) { console.error(`[cali] busca externa HTTP ${res.status}`); throw new Error(`Busca externa HTTP ${res.status}`); }
    const json = await res.json() as {
      results?: { title: string; url: string; content: string }[];
    };
    return cleanExternalResults((json.results ?? []).map((r) => ({
      title: r.title, url: r.url, snippet: r.content ?? '',
    })));
  }
  const res = await fetchImpl(
    `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=5`,
    {
      headers: { 'x-subscription-token': cfg.apiKey, accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    });
  if (!res.ok) { console.error(`[cali] busca externa HTTP ${res.status}`); throw new Error(`Busca externa HTTP ${res.status}`); }
  const json = await res.json() as {
    web?: { results?: { title: string; url: string; description: string }[] };
  };
  return cleanExternalResults((json.web?.results ?? []).map((r) => ({
    title: r.title, url: r.url, snippet: r.description ?? '',
  })));
}

// Rate limit em memória: FALLBACK quando a RPC persistente
// cali_consume_rate_limit (migration 0018) não existe/falha. A chave é
// rota+usuário (nunca bucket compartilhado entre rotas/usuários).
const rateBuckets = new Map<string, number[]>();
export function serverRateLimit(
  key: string, perMinute: number, now = Date.now(),
): boolean {
  const recent = (rateBuckets.get(key) ?? []).filter((t) => now - t < 60000);
  if (recent.length >= perMinute) {
    rateBuckets.set(key, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(key, recent);
  return true;
}
