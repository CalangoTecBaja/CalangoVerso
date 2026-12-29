// Regulamento em hub próprio e hospedado no site: PDF no bucket
// privado só por URL assinada, link do Google nunca incorporado,
// falta declarada com upload, emenda conhecida pela rota do site,
// acesso de todo cargo ativo e bloco fora da página de subsistema.
// Uso: npm run test:regulamento
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'regulamento-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/subsystem-pages.ts', 'subsystem-pages.mjs');
const reg = await loadTs('lib/regulamento.ts', 'regulamento.mjs');
const nav = await loadTs('lib/nav.ts', 'nav.mjs');
const perms = await loadTs('lib/permissions.ts', 'permissions.mjs');
const hier = await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const doc = (over) => ({
  id: 'd1', title: 'Regulamento Administrativo e Técnico Baja SAE Brasil',
  doc_type: 'Regulamento', version: 'emenda 06/2025', status: 'Aprovado',
  external_url: 'https://arquivos.saebrasil.org.br/2025/Baja%20Nacional/RATBSB_emenda_06.pdf',
  storage_path: null, created_at: '2026-01-01', ...over,
});

check('fonte: documento oficial cadastrado manda, aprovado mais novo', () => {
  const source = reg.regulationSource([
    doc({ id: 'velho', version: 'emenda 05', created_at: '2025-01-01' }),
    doc({ id: 'novo', version: 'emenda 07/2026', created_at: '2026-06-01' }),
    doc({ id: 'rascunho', version: 'emenda 08', status: 'Em revisão', created_at: '2026-07-01' }),
  ]);
  assert.equal(source.version, 'emenda 07/2026');
  assert.equal(source.fromRecord, true);
});

check('fonte: só rascunhos não os apresenta como oficiais', () => {
  const source = reg.regulationSource([doc({ status: 'Em revisão', storage_path: 'regulamento/rascunho.pdf' })]);
  assert.equal(source.fromRecord, false);
  assert.equal(source.hosted, false);
});
check('fonte: sem documento, falta hospedar declarada', () => {
  const source = reg.regulationSource([]);
  assert.equal(source.fromRecord, false);
  assert.equal(source.hosted, false);
  assert.equal(source.storagePath, null);
});

check('fonte: link do Google cadastrado nunca vira incorporação', () => {
  const source = reg.regulationSource([
    doc({
      version: 'Emenda 07',
      external_url: 'https://drive.google.com/file/d/abc/view?usp=sharing',
    }),
  ]);
  assert.equal(source.hosted, false);
  assert.equal(source.registeredExternal, 'google');
  assert.equal(source.version, 'Emenda 07');
  assert.equal(source.documentId, 'd1');
});

check('fonte: arquivo no bucket privado tem precedência sobre link', () => {
  const source = reg.regulationSource([
    doc({ storage_path: 'regulamento/emenda-07.pdf' }),
  ]);
  assert.equal(source.storagePath, 'regulamento/emenda-07.pdf');
  assert.equal(source.hosted, true);
  assert.equal(source.registeredExternal, null);
});

check('emenda conhecida só pela rota do site, leitura e download', () => {
  assert.equal(reg.regulationKnownReadHref(),
    '/api/regulamento/download?modo=leitura');
  assert.equal(reg.regulationKnownDownloadHref(),
    '/api/regulamento/download');
  assert.equal(reg.REGULATION_KNOWN.version, 'emenda 06/2025');
  assert.equal(reg.regulationFileName('Emenda 07'),
    'regulamento-baja-sae-brasil-emenda-07.pdf');
  assert.match(
    reg.regulationStoragePath('RATBSB emenda 07.pdf', 'abc'),
    /^regulamento\/abc-RATBSB-emenda-07\.pdf$/);
});

check('rota serve só a emenda conhecida, sem URL arbitrária', () => {
  const route = read('app/api/regulamento/download/route.ts');
  assert.ok(route.includes('REGULATION_KNOWN.url'));
  assert.ok(!route.includes('searchParams.get(\'url\')'));
  assert.ok(route.includes('attachment'));
  assert.ok(route.includes('inline'));
});

check('hub próprio na barra principal, acesso de todo cargo ativo', () => {
  const hub = nav.findHub('regulamento');
  assert.equal(hub.href, '/regulamento');
  assert.equal(hub.group, 'Dia a dia');
  for (const role of ['capitania', 'vice-capitania', 'gerente',
    'lider_subsistema', 'membro', 'trainee', 'orientador']) {
    const set = hier.effectiveMemberPermissions({ status: 'ativo', roles: [role] });
    assert.equal(
      nav.resolveHubTab('regulamento', null, (p) => set.has(p)).state, 'ok', role);
  }
  assert.ok(perms.ROLE_PERMISSIONS.trainee.includes('dashboard.view'));
});

check('leitura e download hospedados, upload e falta declarada', () => {
  const ui = read('components/modules/regulamento.tsx');
  assert.ok(ui.includes('<iframe'));
  assert.ok(ui.includes('Baixar PDF'));
  assert.ok(ui.includes('createSignedUrl'));
  assert.ok(ui.includes("from('documentos')"));
  assert.ok(ui.includes('Falta hospedar o PDF no site'));
  assert.ok(ui.includes('Hospedar PDF'));
  assert.ok(ui.includes("can(currentUser, 'engineering.manage')"));
  assert.ok(ui.includes('regulationStoragePath'));
  assert.ok(!ui.includes('drive.google.com'));
  assert.ok(!ui.includes('externalUrl'));
  const config = read('next.config.js');
  assert.ok(config.includes("frame-src 'self' https://*.supabase.co"));
  assert.ok(!config.includes('drive.google.com'));
  assert.ok(!config.includes('arquivos.saebrasil.org.br'));
});

check('migration 0068: prefixo regulamento e leitura para todos', () => {
  const mig = read('supabase/migrations/0068_regulamento_hospedado.sql');
  assert.ok(mig.includes('documents_regulamento_select'));
  assert.ok(mig.includes("name like 'regulamento/%'"));
  assert.ok(mig.includes("has_permission('dashboard.view')"));
  assert.ok(mig.includes("has_permission('engineering.manage')"));
  const baseline = read('supabase/baseline/0000_baseline.sql');
  assert.ok(baseline.includes('0068_regulamento_hospedado.sql'));
});

check('bloco fora da página de subsistema, sem porta duplicada', () => {
  const pagina = read('components/modules/subsistema-pagina.tsx');
  assert.ok(!pagina.includes('title="Regulamento"'));
  assert.ok(!pagina.includes('REGULATION_URL'));
});

console.log(`\n${passed} verificações do regulamento aprovadas.`);
