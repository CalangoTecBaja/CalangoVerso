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

import {
  redactSensitive, sanitizeExternalQuery,
  type CaliProviderSlug, type CaliProviderStatus,
} from './cali';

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
  };
}

/** Fallback só entre provedores autorizados explicitamente
 *  (CALI_FALLBACK_PROVIDERS=openai,groq com as respectivas chaves/modelos
 *  CALI_FALLBACK_MODEL_<SLUG>). Sem lista, sem fallback silencioso. */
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
    const baseUrl = DEFAULT_BASE[slug];
    if (!apiKey || !model || !baseUrl) continue;
    out.push({
      slug, apiKey, model, baseUrl,
      temperature: num(env.CALI_TEMPERATURE, 0.3),
      timeoutMs: num(env.CALI_TIMEOUT_MS, 60000),
      maxOutputTokens: num(env.CALI_MAX_OUTPUT_TOKENS, 2048),
      // Sem preço próprio configurado p/ o fallback: custo desconhecido
      // (null), nunca estimado com a tarifa do provedor principal.
      inputPricePerMillion: null, outputPricePerMillion: null,
      embeddingModel: null,
    });
  }
  return out;
}

export function externalSearchConfig(
  env: NodeJS.ProcessEnv = process.env,
): { provider: 'tavily' | 'brave'; apiKey: string } | null {
  if (env.CALI_EXTERNAL_SEARCH_ENABLED !== 'true') return null;
  const provider = (env.CALI_SEARCH_PROVIDER ?? '').trim().toLowerCase();
  const apiKey = env.CALI_SEARCH_API_KEY?.trim();
  if ((provider !== 'tavily' && provider !== 'brave') || !apiKey) return null;
  return { provider, apiKey };
}

export function caliStatus(
  env: NodeJS.ProcessEnv = process.env,
): CaliProviderStatus {
  const cfg = providerConfig(env);
  return {
    mode: cfg ? 'provedor' : 'local',
    provider: cfg?.slug,
    model: cfg?.model,
    externalSearchConfigured: Boolean(externalSearchConfig(env)),
    embeddingsConfigured: Boolean(cfg?.embeddingModel),
    externalProcessingNotice: cfg
      ? 'Provedor externo configurado: pergunta e registros necessários são processados fora do Calangoverso.'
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
export async function* streamChat(
  cfg: ProviderConfig, messages: ChatMessage[],
  signal?: AbortSignal,
): AsyncGenerator<StreamEvent> {
  const safe = messages.map((m) => ({ ...m, content: redactSensitive(m.content) }));
  const { url, body } = chatRequest(cfg, safe);
  const timeout = AbortSignal.timeout(cfg.timeoutMs);
  const combined = signal
    ? AbortSignal.any([signal, timeout]) : timeout;
  const res = await fetch(url, {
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
): Promise<{
  ok: boolean; mode: 'local' | 'provedor'; message: string;
  provider?: CaliProviderSlug; model?: string; usage?: ProviderUsage;
}> {
  const cfg = providerConfig(env);
  if (!cfg) {
    return {
      ok: false, mode: 'local',
      message: 'Nenhum provedor configurado no servidor (CALI_PROVIDER/CALI_MODEL/chave): CalangoGPT em modo local.',
    };
  }
  try {
    let text = '';
    let usage: ProviderUsage = { inputTokens: null, outputTokens: null };
    for await (const event of streamChat(cfg, [
      { role: 'user', content: 'Responda apenas: ok' },
    ])) {
      text += event.delta;
      if (event.usage) usage = event.usage;
      if (text.length > 20 && event.usage) break;
    }
    return {
      ok: true, mode: 'provedor', provider: cfg.slug, model: cfg.model,
      usage,
      message: `Conexão real com ${cfg.slug} (${cfg.model}) respondeu.`,
    };
  } catch (err) {
    console.error('[cali] teste de conexão falhou:', err);
    return {
      ok: false, mode: 'provedor', provider: cfg.slug, model: cfg.model,
      message: 'O provedor configurado não respondeu ao teste. '
        + 'Detalhe registrado no log do servidor.',
    };
  }
}

/** Embeddings do provedor (OpenAI-compatível e Gemini). Sem modelo de
 *  embedding configurado, lança — a busca textual local continua valendo.
 *  Devolve também os tokens reais de entrada quando o provedor informa. */
export async function embedTexts(
  cfg: ProviderConfig, texts: string[],
): Promise<{ embeddings: number[][]; usage: ProviderUsage }> {
  if (!cfg.embeddingModel) {
    throw new Error('CALI_EMBEDDING_MODEL não configurado: busca semântica indisponível.');
  }
  const safe = texts.map((t) => redactSensitive(t).slice(0, 4000));
  if (cfg.slug === 'gemini') {
    const res = await fetch(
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
      // batchEmbedContents não informa tokens: desconhecido, nunca 0.
      usage: { inputTokens: null, outputTokens: null },
    };
  }
  if (cfg.slug === 'anthropic') {
    throw new Error('Provedor anthropic não oferece embeddings nesta integração; use busca textual ou outro provedor para embeddings.');
  }
  const res = await fetch(`${cfg.baseUrl}/embeddings`, {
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
      outputTokens: null,
    },
  };
}

export interface ExternalResult { title: string; url: string; snippet: string }

/** Pesquisa externa real (Tavily ou Brave) — só com configuração do
 *  servidor; o termo já chega sanitizado e é sanitizado de novo aqui. */
export async function externalSearch(
  query: string, env: NodeJS.ProcessEnv = process.env,
): Promise<ExternalResult[]> {
  const cfg = externalSearchConfig(env);
  if (!cfg) {
    throw new Error('Pesquisa externa indisponível: sem configuração no servidor.');
  }
  const q = sanitizeExternalQuery(query);
  if (cfg.provider === 'tavily') {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ api_key: cfg.apiKey, query: q, max_results: 5 }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) { console.error(`[cali] busca externa HTTP ${res.status}`); throw new Error(`Busca externa HTTP ${res.status}`); }
    const json = await res.json() as {
      results?: { title: string; url: string; content: string }[];
    };
    return (json.results ?? []).map((r) => ({
      title: r.title, url: r.url, snippet: r.content?.slice(0, 300) ?? '',
    }));
  }
  const res = await fetch(
    `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=5`,
    {
      headers: { 'x-subscription-token': cfg.apiKey, accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    });
  if (!res.ok) { console.error(`[cali] busca externa HTTP ${res.status}`); throw new Error(`Busca externa HTTP ${res.status}`); }
  const json = await res.json() as {
    web?: { results?: { title: string; url: string; description: string }[] };
  };
  return (json.web?.results ?? []).map((r) => ({
    title: r.title, url: r.url, snippet: r.description?.slice(0, 300) ?? '',
  }));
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
