// Aba Status revisada contra a realidade (2026-12-25): parcial só o hub
// CalangoGPT, resumo por hub com contagem real, constante de esquema e
// decisões pendentes declaradas. Sem navegador e sem Supabase.
// Uso: npm run test:status
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'status-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName, rewrites = {}) {
  let source = readFileSync(join(root, relPath), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  for (const [from, to] of Object.entries(rewrites)) {
    source = source.replaceAll(from, to);
  }
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

const nav = await loadTs('lib/nav.ts', 'nav.mjs');
const status = await loadTs('lib/platform-status.ts', 'platform-status.mjs', {
  "from './nav'": "from './nav.mjs'",
});
const { HUBS } = nav;
const { SCHEMA_MIGRATION, PENDING_DECISIONS, hubStatusSummary, partialTabs, caliStatusPresentation } = status;

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('parcial só no hub CalangoGPT, 37 completas de 42 (Assinaturas e Formulários entraram completos)', () => {
  const partial = partialTabs();
  assert.equal(partial.length, 5);
  assert.ok(partial.every(({ hub }) => hub.slug === 'cali'));
  const total = HUBS.flatMap((h) => h.tabs).length;
  assert.equal(total, 42);
  assert.equal(total - partial.length, 37);
});

check('descrição de aba parcial declara o limite', () => {
  for (const { tab } of partialTabs()) {
    assert.match(tab.description, /provedor|embeddings/i, tab.slug);
  }
});

check('resumo por hub soma o total real', () => {
  const summaries = hubStatusSummary();
  assert.equal(summaries.length, 17);
  assert.equal(summaries.reduce((s, x) => s + x.total, 0), 42);
  assert.equal(summaries.reduce((s, x) => s + x.completo, 0), 37);
  const cali = summaries.find((s) => s.hub.slug === 'cali');
  assert.deepEqual(
    { total: cali.total, completo: cali.completo, parcial: cali.parcial },
    { total: 5, completo: 0, parcial: 5 },
  );
});

check('esquema declarado é a última migration do repositório', () => {
  const migrations = readdirSync(join(root, 'supabase/migrations'))
    .filter(file => /^\d{4}_.+\.sql$/.test(file)).sort();
  assert.ok(migrations.length > 0);
  assert.equal(SCHEMA_MIGRATION, migrations.at(-1).slice(0, 4));
  const source = readFileSync(join(root, 'components/modules/sistema.tsx'), 'utf8');
  assert.ok(source.includes('Versão do código; banco não verificado'));
  assert.ok(!source.includes('Última migration aplicada'));
});

check('roteiro de instalação não reaplica migrations e diferencia cargo de selo', () => {
  const deploy = readFileSync(join(root, 'docs/deploy.md'), 'utf8');
  const migrations = readFileSync(join(root, 'docs/migrations.md'), 'utf8');
  assert.ok(deploy.includes('Não aplique ambas'));
  assert.ok(deploy.includes('0001–0095'));
  assert.ok(deploy.includes('um único vínculo de cargo'));
  assert.ok(deploy.includes('selo em `system_admins`'));
  assert.ok(!deploy.includes("r.slug in ('administrador', 'capitania')"));
  assert.ok(migrations.includes('não o estado real'));
});
check('decisões pendentes listadas como decisão, não defeito', () => {
  const titles = PENDING_DECISIONS.map((d) => d.title).join(' ');
  for (const expected of ['LGPD', 'Subsistemas', '62 tarefas', 'Permissões', 'Piloto']) {
    assert.ok(titles.includes(expected), expected);
  }
});

check('aba sem ruído antigo: sem histórico manual, versão ou hint falso', () => {
  const source = readFileSync(join(root, 'components/modules/sistema.tsx'), 'utf8');
  assert.ok(!source.includes('PLATFORM_HISTORY'));
  assert.ok(!source.includes('Limite declarado na descrição'));
  assert.ok(!source.includes('Versão da aplicação'));
  assert.ok(!source.includes('Em evolução / experimentais'));
  assert.ok(source.includes('SMTP'));
  assert.ok(source.includes('Backup e monitoramento'));
  assert.ok(source.includes("from('cad_models')"));
});

check('configuração do CalangoGPT distingue consulta, erro, local e provedor', () => {
  const common = { state: 'ok', embeddingsConfigured: false, externalSearchConfigured: false };
  assert.equal(caliStatusPresentation({ state: 'carregando' }).value, 'Verificando');
  assert.equal(caliStatusPresentation({ state: 'erro', message: 'rede' }).value, 'Não verificado');
  assert.match(caliStatusPresentation({ ...common, mode: 'local' }).label, /Modo local/);
  const configured = caliStatusPresentation({ ...common, mode: 'provedor', provider: 'teste', model: 'sintetico' });
  assert.equal(configured.value, 'Configurado');
  assert.match(configured.label, /teste · sintetico/);
  assert.match(configured.detail, /não verificadas/);
  for (const { tab } of partialTabs()) {
    assert.doesNotMatch(tab.description, /provedor pendente|sem provedor da equipe/i);
  }
});

console.log(`\n${passed} verificações de status aprovadas.`);
