// G5 do CalangoGPT: busca semântica persistida, extração conferida,
// preferência por conta, retenção declarada, auditoria e memória com
// motivo. Lógica pura e fonte aqui; RLS e negação no Postgres
// descartável de scripts/calangogpt-g5-pg.mjs.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'cali-g5-test-'));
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
const demo = await loadTs('demo-data');
const cali = await loadTs('cali');
const preferences = await loadTs('preferences');
const contract = await loadTs('cali-contract');

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
};

const data = demo.buildDemoData();
const actorOf = (id) => cali.caliActor(
  data.members.find((m) => m.id === id));
const membro = actorOf('m-membro');
const trainee = actorOf('m-trainee');
const capitania = actorOf('m-capitania');

const extraction = (overrides = {}) => ({
  id: 'ext-1',
  kind: 'pdf',
  is_regulamento: false,
  document_id: null,
  source_title: 'Manual de torque do cubo',
  source_url: null,
  source_version: 'v2',
  section: 'Aperto do cubo',
  page_label: 'página 12',
  extracted_text: 'O torque do cubo dianteiro é conferido com '
    + 'torquímetro calibrado antes de cada prova dinâmica.',
  required_permission: 'engineering.view',
  subsystem_id: null,
  status: 'conferida',
  created_by: 'm-capitania',
  checked_by: 'm-lider',
  checked_at: '2026-12-27T10:00:00Z',
  check_note: null,
  created_at: '2026-12-27T09:00:00Z',
  updated_at: '2026-12-27T10:00:00Z',
  ...overrides,
});

check('extração conferida indexa com permissão e seção da fonte', () => {
  const withExtraction = {
    ...data, ai_knowledge_extractions: [extraction()],
  };
  const chunks = cali.buildKnowledgeIndex(withExtraction, membro)
    .filter((c) => c.source_type === 'extracao');
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].required_permission, 'engineering.view');
  assert.match(chunks[0].section, /Aperto do cubo/);
  assert.match(chunks[0].section, /página 12/);
  assert.equal(chunks[0].version, 'v2');
});

check('pendente, rejeitada e arquivada nunca indexam', () => {
  for (const status of ['pendente', 'rejeitada', 'arquivada']) {
    const withExtraction = {
      ...data, ai_knowledge_extractions: [extraction({ status })],
    };
    assert.equal(
      cali.buildKnowledgeIndex(withExtraction, capitania)
        .filter((c) => c.source_type === 'extracao').length,
      0, status);
  }
});

check('quem não tem a permissão da fonte não recebe o trecho', () => {
  const withExtraction = {
    ...data, ai_knowledge_extractions: [extraction()],
  };
  assert.equal(
    cali.buildKnowledgeIndex(withExtraction, trainee)
      .filter((c) => c.source_type === 'extracao').length, 0);
  const all = cali.buildKnowledgeIndex(withExtraction, membro);
  assert.equal(cali.searchChunks(all, trainee, 'torque cubo')
    .filter((h) => h.chunk.source_type === 'extracao').length, 0);
});

check('Regulamento sem extração conferida declara a falta', () => {
  const answer = cali.answerLocal(
    data, membro, 'o que o regulamento diz sobre torque do cubo?',
    'automatico', [{ kind: 'geral', label: 'Geral' }]);
  assert.match(answer.markdown, /Nenhuma extração conferida/);
  assert.match(answer.markdown, /sem regra inventada/);
});

check('Regulamento cita trecho conferido com seção e versão', () => {
  const withRegulation = {
    ...data,
    ai_knowledge_extractions: [extraction({
      id: 'ext-reg', is_regulamento: true,
      source_title: 'Regulamento Baja SAE',
      source_version: '2027',
      section: 'Artigo de freios',
      required_permission: 'dashboard.view',
      extracted_text: 'O sistema de freios deve travar as quatro '
        + 'rodas no teste estático de frenagem.',
    })],
  };
  const answer = cali.answerLocal(
    withRegulation, trainee,
    'o que o regulamento diz sobre freios e frenagem?',
    'automatico', [{ kind: 'geral', label: 'Geral' }]);
  assert.match(answer.markdown, /extração conferida do Regulamento/);
  assert.match(answer.markdown, /Artigo de freios/);
  assert.match(answer.markdown, /2027/);
  assert.ok(answer.citations.some((c) => c.href === '/regulamento'));
});

check('conhecimento cita extração com link para a base', () => {
  const withExtraction = {
    ...data, ai_knowledge_extractions: [extraction()],
  };
  const answer = cali.answerLocal(
    withExtraction, membro, 'na base de conhecimento, torque do cubo dianteiro torquímetro',
    'automatico', [{ kind: 'geral', label: 'Geral' }]);
  assert.match(answer.markdown, /Manual de torque do cubo/);
  assert.ok(answer.citations.length > 0);
  assert.ok(answer.citations.every((c) => c.href.startsWith('/')));
});

check('preferência ida e volta entre objeto e linha da conta', () => {
  const prefs = {
    mascoteVisivel: false,
    calangoGptVisivel: true,
    ultimoModo: 'perguntar',
    dicasMapaVisiveis: true,
    quaisDicas: 'importantes',
    silencio: true,
    movimentoReduzido: true,
  };
  const row = preferences.assistentePrefsToRow('user-1', prefs);
  assert.equal(row.user_id, 'user-1');
  assert.deepEqual(preferences.assistentePrefsFromRow(row), prefs);
  assert.equal(preferences.assistentePrefsFromRow(null), null);
});

check('memória reabre só pelo dono, de arquivada ou rejeitada', () => {
  const own = { owner_id: 'm-membro', status: 'arquivada' };
  assert.equal(cali.canReopenMemory(membro, own), true);
  assert.equal(cali.canReopenMemory(membro,
    { owner_id: 'm-membro', status: 'rejeitada' }), true);
  assert.equal(cali.canReopenMemory(membro,
    { owner_id: 'm-membro', status: 'aprovada' }), false);
  assert.equal(cali.canReopenMemory(membro,
    { owner_id: 'm-membro', status: 'pendente' }), false);
  assert.equal(cali.canReopenMemory(capitania, own), false);
});

check('contrato de embeddings recusa texto e vetor do cliente', () => {
  assert.ok(contract.parseCaliEmbeddingsRequest(
    { action: 'buscar', query: 'torque' }).ok);
  assert.ok(contract.parseCaliEmbeddingsRequest(
    { action: 'indexar' }).ok);
  assert.ok(!contract.parseCaliEmbeddingsRequest(
    { action: 'buscar', query: 'x', texts: ['trecho'] }).ok);
  assert.ok(!contract.parseCaliEmbeddingsRequest(
    { action: 'indexar', embedding: [0.1, 0.2] }).ok);
  assert.ok(!contract.parseCaliEmbeddingsRequest(
    { query: 'torque', chunkIds: [] }).ok);
});

check('migrations G5 em ordem, aditivas e com cercas', () => {
  const m65 = read('supabase/migrations/0065_calangogpt_vetores_extracoes.sql');
  const m66 = read('supabase/migrations/0066_calangogpt_preferencias_retencao.sql');
  const m67 = read('supabase/migrations/0067_calangogpt_auditoria_memoria.sql');
  for (const needle of [
    'embedding_values', 'ai_knowledge_extractions',
    'cali_search_knowledge_semantic', 'counts_daily',
    'Quem cadastrou a extração não confere a própria', 'dashboard.view',
  ]) assert.ok(m65.includes(needle), needle);
  for (const needle of [
    'ai_assistant_preferences', 'cali_apply_retention',
    'cali_retention_status', 'pg_cron', 'cali-retencao',
  ]) assert.ok(m66.includes(needle), needle);
  for (const needle of [
    'decision_reason', 'reopen_reason', 'memoria_reaberta',
    'extracao_conferida', 'retencao_executada',
  ]) assert.ok(m67.includes(needle), needle);
  for (const migration of [m65, m66, m67]) {
    assert.doesNotMatch(migration, /drop table/i);
  }
});

check('ranking no servidor e vetor fora do navegador', () => {
  const route = read('app/api/cali/embeddings/route.ts');
  const semantica = read('lib/cali-semantica-server.ts');
  const panel = read('components/cali/cali-knowledge-panel.tsx');
  assert.match(semantica, /cali_search_knowledge_semantic/);
  assert.doesNotMatch(route, /embedding_values/);
  assert.doesNotMatch(panel, /embedding_values|cosineSimilarity/);
  assert.match(panel, /Indexar vetores/);
  assert.match(panel, /Extrações de PDF e planilha/);
});

check('auditoria de exportação é evento fechado', () => {
  const route = read('app/api/cali/audit/route.ts');
  assert.match(route, /exportacao_conversa/);
  assert.doesNotMatch(route, /content|markdown|question/);
});

check('cercas de coleção sensível continuam fora', () => {
  const ferramentas = read('lib/cali-ferramentas.ts');
  const semantica = read('lib/cali-semantica-server.ts');
  for (const forbidden of [
    'member_health', 'member_emergency', 'naab_records',
    'recruitment_candidates',
  ]) {
    assert.ok(!semantica.includes(forbidden), forbidden);
  }
  assert.match(ferramentas, /extração conferida/);
});

check('textos novos da G5 sem travessão', () => {
  for (const path of [
    'lib/cali-semantica-server.ts',
    'supabase/migrations/0065_calangogpt_vetores_extracoes.sql',
    'supabase/migrations/0066_calangogpt_preferencias_retencao.sql',
    'supabase/migrations/0067_calangogpt_auditoria_memoria.sql',
  ]) assert.ok(!read(path).includes('—'), path);
});

console.log(`\n${passed} verificações da onda G5 do CalangoGPT aprovadas.`);
