// Retorno à aba sem refresh: renovação de token e SIGNED_IN da
// mesma conta não recarregam; entrada, troca de conta e saída
// mexem nos dados; dado velho revalida em silêncio, sem tela de
// carregamento desmontando a interface.
// Uso: npm run test:retorno-aba
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'retorno-aba-test-'));
const source = readFileSync(join(root, 'lib/session-refresh.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
  },
});
const out = join(tmp, 'session-refresh.mjs');
writeFileSync(out, outputText);
const sr = await import(pathToFileURL(out).href);

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const texto = (rel) => readFileSync(join(root, rel), 'utf8');

check('token renovado ao voltar à aba não recarrega nada', () => {
  assert.equal(sr.authEventAction('TOKEN_REFRESHED', 'eu', 'eu'), 'ignorar');
  assert.equal(sr.authEventAction('TOKEN_REFRESHED', 'eu', null), 'ignorar');
});

check('sessão inicial e SIGNED_IN da mesma conta não duplicam a carga', () => {
  assert.equal(sr.authEventAction('INITIAL_SESSION', 'eu', null), 'ignorar');
  assert.equal(sr.authEventAction('SIGNED_IN', 'eu', 'eu'), 'ignorar');
});

check('entrada de verdade e troca de conta carregam completo', () => {
  assert.equal(sr.authEventAction('SIGNED_IN', 'eu', null), 'completo');
  assert.equal(sr.authEventAction('SIGNED_IN', 'outra', 'eu'), 'completo');
  assert.equal(sr.authEventAction('USER_UPDATED', 'outra', 'eu'), 'completo');
});

check('saída limpa e atualização da própria conta relê em silêncio', () => {
  assert.equal(sr.authEventAction('SIGNED_OUT', null, 'eu'), 'limpar');
  assert.equal(sr.authEventAction('USER_UPDATED', 'eu', 'eu'), 'silencioso');
});

check('retorno rápido não busca; dado velho revalida em silêncio', () => {
  const t0 = 1_000_000;
  const base = { lastLoadedAt: t0, hasLoadedSession: true };
  assert.equal(sr.shouldRevalidateOnReturn(
    { ...base, now: t0 + 30_000 }), false);
  assert.equal(sr.shouldRevalidateOnReturn(
    { ...base, now: t0 + sr.SESSION_STALE_MS - 1 }), false);
  assert.equal(sr.shouldRevalidateOnReturn(
    { ...base, now: t0 + sr.SESSION_STALE_MS }), true);
  assert.equal(sr.shouldRevalidateOnReturn(
    { now: t0 + 10 * sr.SESSION_STALE_MS, lastLoadedAt: null,
      hasLoadedSession: true }), false);
  assert.equal(sr.shouldRevalidateOnReturn(
    { ...base, now: t0 + 10 * sr.SESSION_STALE_MS,
      hasLoadedSession: false }), false);
});

check('store: handler decide pelo evento, sem recarga cega', () => {
  const store = texto('lib/store.tsx');
  assert.match(store, /authEventAction\(/);
  assert.doesNotMatch(store,
    /onAuthStateChange\(\(\) => \{ void loadSupabase\(\); \}\)/);
  assert.match(store, /loadSupabase\(\{ silent: true \}\)/);
  assert.match(store, /visibilitychange/);
  assert.match(store, /addEventListener\('online'/);
});

check('tela de carregamento só sem sessão carregada ou troca de conta', () => {
  const store = texto('lib/store.tsx');
  assert.match(store,
    /if \(!options\?\.silent && loadedOwnerRef\.current === null\)/);
  // Nenhum reload de página no retorno: só o aviso de versão nova,
  // por clique explícito, pode recarregar.
  const pwa = texto('components/pwa-update.tsx');
  assert.match(pwa, /reloadArmedRef\.current\) window\.location\.reload\(\)/);
  assert.doesNotMatch(store, /location\.reload/);
});

// Dois eventos quase simultâneos da mesma conta compartilham uma carga.
const gate = new sr.ReturnRefreshGate();
let calls = 0;
let finishOld;
const first = gate.run('eu', () => { calls++; return new Promise((resolve) => { finishOld = resolve; }); });
const duplicate = gate.run('eu', async () => { calls++; });
assert.equal(first, duplicate);
await Promise.resolve();
assert.equal(calls, 1);
gate.clear();
let finishNew;
const next = gate.run('outra', () => { calls++; return new Promise((resolve) => { finishNew = resolve; }); });
await Promise.resolve();
assert.equal(calls, 2);
finishOld();
await first;
assert.equal(gate.run('outra', async () => { calls++; }), next);
finishNew();
await next;
await gate.run('outra', async () => { calls++; });
assert.equal(calls, 3);
gate.clear();
const canceled = gate.run('outra', async () => { calls++; });
gate.clear();
await canceled;
assert.equal(calls, 3);
passed++;
console.log('ok - retorno deduplicado, troca de conta não herda promessa e permite tentar de novo');

check('store usa gate só na revalidação de retorno e libera registro preguiçoso pela identidade', () => {
  const store = texto('lib/store.tsx');
  assert.match(store, /returnRefreshGateRef\.current\.run\(owner, \(\) => loadSupabase\(\{ silent: true \}\)\)/);
  assert.match(store, /returnRefreshGateRef\.current\.clear\(\)/);
  assert.match(store, /lazyInFlightRef\.current\.get\(collection\) === job/);
});

console.log(`\n${passed} verificações de retorno à aba aprovadas.`);
