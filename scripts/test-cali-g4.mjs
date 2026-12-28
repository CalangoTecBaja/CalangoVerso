// G4 do CalangoGPT: provedor pronto sem chave inventada.
// Streaming, fallback, interrupção e teste de conexão com provedor
// simulado (fetch injetado), sem chamada real e sem chave verdadeira.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'cali-g4-test-'));
prepararModulosPuros(ROOT, tmp);
async function loadTs(name) {
  const source = readFileSync(join(ROOT, 'lib', `${name}.ts`), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'")
    .replaceAll("from 'zod'",
      `from '${join(ROOT, 'node_modules/zod/index.js')}'`);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    },
  });
  const out = join(tmp, `${name}.mjs`);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}
for (const name of [
  'types', 'format', 'schedule', 'projects', 'birthdays', 'permissions',
  'hierarquia', 'csv', 'members', 'graph', 'provas-competicao',
  'patrocinios', 'financeiro', 'ric', 'preferences', 'nav', 'seasons',
  'lembretes', 'dashboard', 'mascote-prefs', 'contexto-tela', 'cad',
  'regulamento', 'subsystem-pages', 'cronogramas',
]) await loadTs(name);
const server = await loadTs('cali-server');
const run = await loadTs('cali-provider-run');

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const sse = (lines) => new Response(lines.join('\n'), {
  status: 200,
  headers: { 'content-type': 'text/event-stream' },
});
const openAiSse = (deltas, usage) => sse([
  ...deltas.map((d) => `data: ${JSON.stringify({
    choices: [{ delta: { content: d } }],
  })}`),
  ...(usage ? [`data: ${JSON.stringify({ choices: [], usage })}`] : []),
  'data: [DONE]',
]);

const ENV = {
  CALI_PROVIDER: 'openai',
  CALI_MODEL: 'modelo-simulado',
  CALI_OPENAI_API_KEY: 'chave-simulada-de-teste',
  CALI_INPUT_PRICE_PER_MILLION_USD: '1',
  CALI_OUTPUT_PRICE_PER_MILLION_USD: '2',
  CALI_FALLBACK_PROVIDERS: 'groq,deepseek',
  CALI_FALLBACK_MODEL_GROQ: 'fallback-simulado',
  CALI_GROQ_API_KEY: 'chave-simulada-fallback',
  CALI_FALLBACK_INPUT_PRICE_PER_MILLION_USD_GROQ: '10',
  CALI_FALLBACK_OUTPUT_PRICE_PER_MILLION_USD_GROQ: '20',
  CALI_FALLBACK_MODEL_DEEPSEEK: 'sem-preco-simulado',
  CALI_DEEPSEEK_API_KEY: 'chave-simulada-sem-preco',
};

await check('sem configuração, modo local identificado e custo zero', () => {
  const status = server.caliStatus({});
  assert.equal(status.mode, 'local');
  assert.equal(status.provider, undefined);
  assert.equal(status.externalProcessingNotice, undefined);
  assert.equal(server.externalSearchConfig({}), null);
  assert.equal(server.embeddingsReady(null), false);
  assert.match(read('lib/cali-apresentacao.ts'), /Hoje o modo é local/);
});

await check('status declara preço, fallback elegível e sem preço', () => {
  const status = server.caliStatus(ENV);
  assert.equal(status.mode, 'provedor');
  assert.equal(status.providerPriceConfigured, true);
  assert.equal(status.fallbackConfigured, 1);
  assert.equal(status.fallbackWithoutPrice, 1);
  assert.equal(status.embeddingsConfigured, false);
  assert.equal(status.externalSearchConfigured, false);
  assert.match(
    status.externalProcessingNotice,
    /pergunta digitada e o anexo colado vão/);
});

await check('fallback sem preço próprio nunca é elegível', () => {
  const eligible = server.eligibleFallbackConfigs(ENV);
  assert.deepEqual(eligible.map((c) => c.slug), ['groq']);
  assert.equal(eligible[0].inputPricePerMillion, 10);
  assert.equal(eligible[0].isFallback, true);
});

await check('reserva do chat é pelo pior caso entre elegíveis', () => {
  const principal = server.providerConfig(ENV);
  const configs = [principal, ...server.eligibleFallbackConfigs(ENV)];
  const worst = server.estimateChatReservedCostUsd(configs, 1000);
  const solo = server.estimateProviderReservedCostUsd(principal, 1000);
  assert.ok(worst > solo);
  const semPreco = server.providerConfig({
    ...ENV, CALI_INPUT_PRICE_PER_MILLION_USD: '',
  });
  assert.equal(
    server.estimateChatReservedCostUsd([semPreco], 1000), null);
});

await check('embeddings sem preço ficam desligados declarados', () => {
  const base = server.providerConfig({
    ...ENV, CALI_EMBEDDING_MODEL: 'embeddings-simulados',
  });
  assert.equal(server.embeddingsReady(base), false);
  const priced = server.providerConfig({
    ...ENV, CALI_EMBEDDING_MODEL: 'embeddings-simulados',
    CALI_EMBEDDING_PRICE_PER_MILLION_USD: '0.5',
  });
  assert.equal(server.embeddingsReady(priced), true);
  assert.ok(server.estimateEmbeddingReservedCostUsd(priced, 3000) > 0);
  assert.equal(server.estimateEmbeddingReservedCostUsd(base, 3000), null);
});

await check('pesquisa externa desligada por padrão e sem preço', () => {
  const base = {
    CALI_SEARCH_PROVIDER: 'tavily',
    CALI_SEARCH_API_KEY: 'chave-simulada-busca',
    CALI_SEARCH_PRICE_PER_SEARCH_USD: '0.01',
  };
  assert.equal(server.externalSearchConfig(base), null);
  const semPreco = server.externalSearchConfig({
    ...base, CALI_EXTERNAL_SEARCH_ENABLED: 'true',
    CALI_SEARCH_PRICE_PER_SEARCH_USD: '',
  });
  assert.equal(semPreco.pricePerSearchUsd, null);
  assert.equal(server.caliStatus({
    ...base, CALI_EXTERNAL_SEARCH_ENABLED: 'true',
    CALI_SEARCH_PRICE_PER_SEARCH_USD: '',
  }).externalSearchConfigured, false);
  const on = server.externalSearchConfig({
    ...base, CALI_EXTERNAL_SEARCH_ENABLED: 'true',
  });
  assert.equal(on.pricePerSearchUsd, 0.01);
});

async function drain(config, fetchImpl) {
  let text = '';
  let usage = null;
  for await (const event of server.streamChat(
    config, [{ role: 'user', content: 'oi' }], undefined, fetchImpl)) {
    text += event.delta;
    if (event.usage) usage = event.usage;
  }
  return { text, usage };
}

await check('streaming OpenAI-compatível com usage real', async () => {
  const config = server.providerConfig(ENV);
  const { text, usage } = await drain(config, async () =>
    openAiSse(['Olá', ' equipe'], {
      prompt_tokens: 100, completion_tokens: 10,
    }));
  assert.equal(text, 'Olá equipe');
  assert.deepEqual(usage, { inputTokens: 100, outputTokens: 10 });
});

await check('usage ausente é desconhecido, nunca zero presumido', async () => {
  const config = server.providerConfig(ENV);
  const { usage } = await drain(config, async () => openAiSse(['oi'], null));
  assert.deepEqual(usage, { inputTokens: null, outputTokens: null });
});

await check('streaming Anthropic e Gemini simulados', async () => {
  const anthropic = server.providerConfig({
    CALI_PROVIDER: 'anthropic', CALI_MODEL: 'modelo-simulado',
    CALI_ANTHROPIC_API_KEY: 'chave-simulada',
    CALI_INPUT_PRICE_PER_MILLION_USD: '1',
    CALI_OUTPUT_PRICE_PER_MILLION_USD: '2',
  });
  const a = await drain(anthropic, async () => sse([
    `data: ${JSON.stringify({
      type: 'message_start',
      message: { usage: { input_tokens: 50 } },
    })}`,
    `data: ${JSON.stringify({
      type: 'content_block_delta',
      delta: { type: 'text_delta', text: 'Resposta' },
    })}`,
    `data: ${JSON.stringify({
      type: 'message_delta', usage: { output_tokens: 5 },
    })}`,
  ]));
  assert.equal(a.text, 'Resposta');
  assert.deepEqual(a.usage, { inputTokens: 50, outputTokens: 5 });

  const gemini = server.providerConfig({
    CALI_PROVIDER: 'gemini', CALI_MODEL: 'modelo-simulado',
    CALI_GEMINI_API_KEY: 'chave-simulada',
    CALI_INPUT_PRICE_PER_MILLION_USD: '1',
    CALI_OUTPUT_PRICE_PER_MILLION_USD: '2',
  });
  const g = await drain(gemini, async () => sse([
    `data: ${JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'Resposta' }] } }],
      usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 4 },
    })}`,
  ]));
  assert.equal(g.text, 'Resposta');
  assert.deepEqual(g.usage, { inputTokens: 40, outputTokens: 4 });
});

await check('fallback antes do primeiro trecho, tarifa dele', async () => {
  const configs = [
    server.providerConfig(ENV),
    ...server.eligibleFallbackConfigs(ENV),
  ];
  const calls = [];
  const started = await run.startProviderChat({
    configs,
    messages: [{ role: 'user', content: 'oi' }],
    fetchImpl: async (url) => {
      calls.push(String(url));
      if (calls.length === 1) return new Response('erro', { status: 503 });
      return openAiSse(['Do fallback'], {
        prompt_tokens: 10, completion_tokens: 2,
      });
    },
  });
  assert.equal(started.config.slug, 'groq');
  assert.equal(started.config.isFallback, true);
  assert.deepEqual(started.attemptedSlugs, ['openai']);
  assert.equal(started.firstDelta, 'Do fallback');
  assert.equal(calls.length, 2);
  for (;;) {
    const next = await started.iterator.next();
    if (next.done) break;
    if (next.value.usage) started.usageRef.current = next.value.usage;
  }
  assert.deepEqual(started.usageRef.current,
    { inputTokens: 10, outputTokens: 2 });
  // Tarifa do fallback: 10 tokens a 10 + 2 a 20, por milhão.
  const cost = (10 * started.config.inputPricePerMillion
    + 2 * started.config.outputPricePerMillion) / 1e6;
  assert.ok(Math.abs(cost - 0.00014) < 1e-12);
});

await check('erro depois do primeiro trecho não mistura provedor', async () => {
  const configs = [
    server.providerConfig(ENV),
    ...server.eligibleFallbackConfigs(ENV),
  ];
  let calls = 0;
  let pulls = 0;
  const body = new ReadableStream({
    pull(controller) {
      pulls += 1;
      if (pulls === 1) {
        controller.enqueue(new TextEncoder().encode(
          `data: ${JSON.stringify({
            choices: [{ delta: { content: 'Começo' } }],
          })}\n`));
      } else {
        controller.error(new Error('conexão caiu'));
      }
    },
  });
  const started = await run.startProviderChat({
    configs,
    messages: [{ role: 'user', content: 'oi' }],
    fetchImpl: async () => {
      calls += 1;
      return new Response(body, { status: 200 });
    },
  });
  assert.equal(started.firstDelta, 'Começo');
  await assert.rejects(async () => {
    for (;;) {
      const next = await started.iterator.next();
      if (next.done) break;
    }
  });
  assert.equal(calls, 1, 'fallback não pode entrar no meio');
});

await check('interrupção de quem pergunta não tenta fallback', async () => {
  const configs = [
    server.providerConfig(ENV),
    ...server.eligibleFallbackConfigs(ENV),
  ];
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  const started = await run.startProviderChat({
    configs,
    messages: [{ role: 'user', content: 'oi' }],
    signal: controller.signal,
    fetchImpl: async () => {
      calls += 1;
      throw new Error('abortado');
    },
  });
  assert.ok(started.error);
  assert.deepEqual(started.attemptedSlugs, ['openai']);
  assert.equal(calls, 1);
});

await check('teste de conexão simulado declara preço e fallback', async () => {
  const result = await server.testProviderConnection(ENV, async () =>
    openAiSse(['ok'], { prompt_tokens: 5, completion_tokens: 1 }));
  assert.equal(result.ok, true);
  assert.equal(result.provider, 'openai');
  assert.equal(result.priceConfigured, true);
  assert.equal(result.fallbackConfigured, 1);
  assert.equal(result.fallbackWithoutPrice, 1);
  const local = await server.testProviderConnection({}, async () => {
    throw new Error('não pode chamar rede em modo local');
  });
  assert.equal(local.ok, false);
  assert.match(local.message, /local/i);
});

await check('embeddings simulados com usage de entrada', async () => {
  const config = server.providerConfig({
    ...ENV, CALI_EMBEDDING_MODEL: 'embeddings-simulados',
    CALI_EMBEDDING_PRICE_PER_MILLION_USD: '0.5',
  });
  const result = await server.embedTexts(config, ['trecho'], async () =>
    new Response(JSON.stringify({
      data: [{ embedding: [0.1, 0.2, 0.3] }],
      usage: { prompt_tokens: 7 },
    }), { status: 200 }));
  assert.deepEqual(result.embeddings, [[0.1, 0.2, 0.3]]);
  assert.equal(result.usage.inputTokens, 7);
  assert.equal(result.usage.outputTokens, 0);
});

await check('busca externa simulada sanitiza resultado', async () => {
  const env = {
    CALI_EXTERNAL_SEARCH_ENABLED: 'true',
    CALI_SEARCH_PROVIDER: 'tavily',
    CALI_SEARCH_API_KEY: 'chave-simulada-busca',
    CALI_SEARCH_PRICE_PER_SEARCH_USD: '0.01',
  };
  const results = await server.externalSearch('baja', env, async () =>
    new Response(JSON.stringify({
      results: [{
        title: '<b>Baja</b>', url: 'https://exemplo.test/baja',
        content: 'texto',
      }, {
        title: 'inseguro', url: 'javascript:alert(1)', content: 'x',
      }],
    }), { status: 200 }));
  assert.equal(results.length, 1);
  assert.equal(results[0].title, 'Baja');
  assert.equal(results[0].url, 'https://exemplo.test/baja');
});

await check('interface declara local hoje e envio ao provedor', () => {
  const chat = read('components/cali/cali-chat.tsx');
  const launcher = read('components/assistente-launcher.tsx');
  const apresentacao = read('lib/cali-apresentacao.ts');
  assert.match(apresentacao, /Hoje o modo é local/);
  assert.match(apresentacao, /nada sai/);
  assert.match(chat, /LOCAL_PROCESSING_NOTICE/);
  assert.match(launcher, /LOCAL_PROCESSING_NOTICE/);
  assert.match(chat, /EXTERNAL_PROCESSING_NOTICE/);
  assert.match(apresentacao, /pergunta que você digita e o anexo/);
});

await check('rotas cobram preço próprio ou desligam declarado', () => {
  const chat = read('app/api/cali/chat/route.ts');
  const embeddings = read('app/api/cali/embeddings/route.ts');
  const search = read('app/api/cali/external-search/route.ts');
  assert.match(chat, /estimateChatReservedCostUsd/);
  assert.match(chat, /pricePerSearchUsd/);
  assert.match(chat, /startProviderChat/);
  assert.match(embeddings, /embeddingsReady/);
  assert.match(embeddings, /estimateEmbeddingReservedCostUsd/);
  assert.match(search, /externalSearchConfig/);
  assert.match(search, /estimatedCostUsdOverride/);
});

await check('documento de configuração sem modelo fechado', () => {
  const doc = read('docs/calangogpt-configuracao-provedor.md');
  for (const needle of [
    'Dono da conta', 'Orçamento mensal', 'Limite diário',
    'pergunta digitada', 'anexo colado', 'Testar conexão real',
    'pg_cron', 'nenhuma chave', 'modo local',
  ]) assert.ok(doc.includes(needle), needle);
  assert.doesNotMatch(doc, /recomendamos o modelo|use o modelo/i);
  const envExample = read('.env.example');
  for (const name of [
    'CALI_EMBEDDING_PRICE_PER_MILLION_USD',
    'CALI_FALLBACK_INPUT_PRICE_PER_MILLION_USD_',
    'CALI_SEARCH_PRICE_PER_SEARCH_USD',
  ]) assert.ok(envExample.includes(name), name);
});

await check('textos novos da G4 sem travessão', () => {
  for (const path of [
    'docs/calangogpt-configuracao-provedor.md',
    'lib/cali-provider-run.ts',
  ]) assert.ok(!read(path).includes('—'), path);
});

console.log(`\n${passed} verificações da onda G4 do CalangoGPT aprovadas.`);
