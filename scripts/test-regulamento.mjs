// Regulamento em hub próprio: fonte do documento oficial, download
// pelo host da SAE, bucket privado só por URL assinada, acesso de
// todo cargo ativo e bloco fora da página de subsistema.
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

check('fonte: sem documento, link oficial conhecido declarado', () => {
  const source = reg.regulationSource([]);
  assert.equal(source.fromRecord, false);
  assert.match(source.externalUrl, /arquivos\.saebrasil\.org\.br/);
});

check('fonte: arquivo no bucket privado tem precedência sobre link', () => {
  const source = reg.regulationSource([
    doc({ storage_path: 'regulamento/emenda-07.pdf' }),
  ]);
  assert.equal(source.storagePath, 'regulamento/emenda-07.pdf');
  assert.equal(source.externalUrl, null);
});

check('download: host oficial baixa pela rota própria, outro abre direto', () => {
  assert.match(
    reg.regulationDownloadHref(doc({}).external_url),
    /^\/api\/regulamento\/download\?url=/);
  assert.equal(
    reg.regulationDownloadHref('https://exemplo.com/reg.pdf'),
    'https://exemplo.com/reg.pdf');
  assert.equal(reg.regulationFileName(doc({}).external_url),
    'RATBSB_emenda_06.pdf');
});

check('rota de download só aceita o host oficial', () => {
  const route = read('app/api/regulamento/download/route.ts');
  assert.ok(route.includes('REGULATION_OFFICIAL_HOST'));
  assert.ok(route.includes('attachment'));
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

check('leitura online e download na aba, assinada para bucket privado', () => {
  const ui = read('components/modules/regulamento.tsx');
  assert.ok(ui.includes('<iframe'));
  assert.ok(ui.includes('Baixar PDF'));
  assert.ok(ui.includes('createSignedUrl'));
  assert.ok(ui.includes("from('documentos')"));
  const config = read('next.config.js');
  assert.ok(config.includes('frame-src'));
  assert.ok(config.includes('https://arquivos.saebrasil.org.br'));
  assert.ok(config.includes('https://*.supabase.co'));
});

check('bloco fora da página de subsistema, sem porta duplicada', () => {
  const pagina = read('components/modules/subsistema-pagina.tsx');
  assert.ok(!pagina.includes('title="Regulamento"'));
  assert.ok(!pagina.includes('REGULATION_URL'));
});

console.log(`\n${passed} verificações do regulamento aprovadas.`);
