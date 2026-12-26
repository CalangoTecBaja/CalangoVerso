// OR4: CalangoGPT e desempenho. Contagem oficial só do servidor
// (reserva atômica 0050), cliente sem contagem própria, modo local
// sem cota, pipeline único chat/launcher, status sob demanda,
// recarga escopada após escrita, carga inicial em paralelo com
// geração/dono, servidor lendo só tabelas das ferramentas pedidas,
// colunas nomeadas e mascote com sizes.
import assert from 'node:assert/strict';
import { lerFonteExpandida } from './modulos-puros.mjs';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const read = (path) => lerFonteExpandida(root, path);
let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok ${name}`);
}

const migration = read(
  'supabase/migrations/0050_orcamento_calangogpt_reserva_atomica.sql');
const baseline = read('supabase/baseline/0000_baseline.sql');
const server = read('lib/cali-context-server.ts');
const client = read('lib/cali-client.ts');
const chat = read('components/cali/cali-chat.tsx');
const launcher = read('components/assistente-launcher.tsx');
const shared = read('components/cali/cali-shared.tsx');
const store = read('lib/store.tsx');

check('migration 0050 na baseline e esquema declarado segue 0048', () => {
  assert.ok(baseline.includes(
    '-- 0050_orcamento_calangogpt_reserva_atomica.sql (anexada a baseline)'));
  assert.ok(baseline.includes(migration.trim().slice(0, 200)));
  assert.match(read('lib/platform-status.ts'),
    /SCHEMA_MIGRATION = '0050'/);
});

check('reserva atômica com trava e sem leitura para papéis da API', () => {
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /reserve_ai_provider_usage_server/);
  assert.match(migration,
    /revoke all on public\.ai_provider_reservations/);
  assert.match(migration, /cali_limits_status/);
  assert.ok(!migration.includes('create policy'),
    'reserva sem policy de leitura');
});

check('rotas de provedor reservam antes do gasto e resolvem', () => {
  for (const route of ['chat', 'embeddings', 'external-search', 'test']) {
    const code = read(`app/api/cali/${route}/route.ts`);
    assert.match(code, /reserveCaliProviderUsage/, route);
    assert.match(code, /resolveCaliProviderReservation/, route);
    assert.ok(!code.includes('checkCaliLimits'), route);
  }
  assert.ok(!server.includes('checkCaliLimits'));
  assert.match(server, /reserve_ai_provider_usage_server/);
  assert.match(server, /cali_limits_status/);
});

check('modo local sem reserva e sem consumir cota', () => {
  const chatRoute = read('app/api/cali/chat/route.ts');
  const localBranch = chatRoute.indexOf("mode === 'local'");
  const reserve = chatRoute.indexOf('await reserveCaliProviderUsage');
  assert.ok(localBranch >= 0 && reserve > localBranch,
    'ramo local responde antes de qualquer reserva');
  assert.ok(!chat.includes('checkDailyLimit'));
  assert.ok(!chat.includes('messagesToday'));
  assert.ok(!shared.includes('messagesToday'));
  assert.ok(!read('lib/cali.ts').includes('export function checkDailyLimit'));
});

check('pipeline único entre conversa e painel Perguntar', () => {
  assert.match(client, /export async function requestCaliAnswer/);
  assert.match(chat, /requestCaliAnswer/);
  assert.match(launcher, /requestCaliAnswer/);
  assert.match(launcher, /caliQuestionError/);
  assert.match(launcher, /checkRateLimit/);
  assert.match(chat, /caliQuestionError/);
});

check('status sob demanda no launcher', () => {
  assert.match(shared, /useCaliStatus\(enabled = true\)/);
  assert.match(launcher,
    /useCaliStatus\(\s*open && panelMode === 'perguntar'\)/);
});

check('servidor lê só tabelas das ferramentas pedidas', () => {
  assert.match(server, /TOOL_TABLES_BY_TOOL/);
  assert.match(server, /loadCaliToolDataWithMeta\(supabase, scope\)/);
  assert.ok(!server.includes('const TOOL_TABLES = ['),
    'lista fixa de todas as tabelas removida');
});

check('recarga escopada após escrita, sem carga completa', () => {
  for (const path of [
    'components/modules/recursos.tsx',
    'components/modules/patrocinios.tsx',
    'components/modules/integracao-operacional.tsx',
    'components/cali/cali-chat.tsx',
    'components/cali/cali-panels.tsx',
  ]) {
    const code = read(path);
    assert.match(code, /refreshCollections\(/, path);
    assert.ok(!/await refresh\(\)|void refresh\(\)/.test(code), path);
  }
  assert.match(store, /const refreshCollections = useCallback/);
  assert.match(store, /Recarga escopada após escrita pontual/);
});

check('carga inicial em paralelo com geração e dono', () => {
  assert.match(store, /Promise\.all\(/);
  assert.match(store, /stale\(\)/);
  assert.match(store, /useMemo<HubContextValue>/);
});

check('colunas nomeadas onde importa', () => {
  assert.match(store, /COLUMNS_BY_TABLE/);
  assert.ok(!store.includes(".select('*')"),
    'store sem select estrela');
  assert.match(read('components/cad/cad-tree-panel.tsx'),
    /cad_component_links'\)\s*\.select\('id, cad_model_id/);
  assert.match(server, /ai_memories'\)\s*\.select\('id, scope/);
});

check('mascote com sizes em todos os usos', () => {
  for (const path of [
    'components/cali/cali-shared.tsx',
    'components/assistente-launcher.tsx',
    'components/auth-frame.tsx',
    'components/ui.tsx',
    'components/modules/inicio-dashboard.tsx',
    'components/modules/membros.tsx',
    'components/modules/mapa-dependencias.tsx',
  ]) {
    assert.match(read(path), /sizes=/, path);
  }
});

check('textos novos de interface sem travessão', () => {
  for (const code of [client, chat, launcher, shared]) {
    const uiStrings = code.match(/'[^'\n]*—[^'\n]*'/g) ?? [];
    assert.deepEqual(uiStrings, []);
  }
});

console.log(`REFINAMENTO CALANGOGPT: ${passed} verificações certas`);
