// S1 a S3: abas da janela de subsistema. Seções por slug, URL
// ?secao=, selo só na exceção, bloco com uma casa só e atalhos da
// busca e do CalangoGPT apontando para a aba dona.
// Uso: npm run test:abas-subsistema
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'abas-subsistema-test-'));
const source = read('lib/subsistema-secoes.ts');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const out = join(tmp, 'subsistema-secoes.mjs');
writeFileSync(out, outputText);
const secoes = await import(pathToFileURL(out).href);

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('quatro abas comuns, Dimensionamento só em Freios depois da Visão geral', () => {
  for (const slug of ['powertrain', 'gestao', 'eletronica']) {
    assert.deepEqual(
      secoes.subsystemSections(slug).map((s) => s.id),
      ['visao-geral', 'trabalho', 'conhecimento', 'oficina']);
  }
  assert.deepEqual(
    secoes.subsystemSections('freios').map((s) => s.id),
    ['visao-geral', 'dimensionamento', 'trabalho', 'conhecimento', 'oficina']);
  assert.deepEqual(
    secoes.subsystemSections('freios').map((s) => s.label),
    ['Visão geral', 'Dimensionamento', 'Trabalho', 'Conhecimento', 'Oficina']);
});

check('seção inválida ou de outro subsistema cai em Visão geral', () => {
  assert.equal(secoes.resolveSubsystemSection('freios', 'trabalho'), 'trabalho');
  assert.equal(secoes.resolveSubsystemSection('freios', 'dimensionamento'), 'dimensionamento');
  assert.equal(secoes.resolveSubsystemSection('gestao', 'dimensionamento'), 'visao-geral');
  assert.equal(secoes.resolveSubsystemSection('freios', 'inventada'), 'visao-geral');
  assert.equal(secoes.resolveSubsystemSection('freios', null), 'visao-geral');
  assert.equal(secoes.resolveSubsystemSection('freios', undefined), 'visao-geral');
});

check('link da seção dona: Visão geral na base, demais com ?secao=', () => {
  assert.equal(secoes.subsystemSectionHref('abc', 'visao-geral'), '/subsistemas/abc');
  assert.equal(
    secoes.subsystemSectionHref('abc', 'dimensionamento'),
    '/subsistemas/abc?secao=dimensionamento');
  assert.equal(
    secoes.subsystemSectionHref('abc', 'trabalho'),
    '/subsistemas/abc?secao=trabalho');
});

check('página: barra, seções montadas e ocultas, selo só na exceção', () => {
  const ui = read('components/modules/subsistema-pagina.tsx');
  assert.match(ui, /aria-label=\{`Seções de \$\{subsystem\.name\}`\}/);
  assert.match(ui, /searchParams\.get\('secao'\)/);
  assert.match(ui, /resolveSubsystemSection\(subsystem\.slug, rawSection\)/);
  for (const id of ['visao-geral', 'dimensionamento', 'trabalho', 'conhecimento', 'oficina']) {
    assert.ok(ui.includes(`hidden={section !== '${id}'}`), id);
  }
  // Selo só quando existe exceção; zerado não mostra.
  assert.match(ui, /id === 'trabalho' && overdueCount > 0/);
  assert.match(ui, /id === 'oficina' && lowStockCount > 0/);
  assert.match(ui, /i\.is_active && i\.quantity <= i\.min_quantity/);
  // Travando só quando tem item.
  assert.match(ui, /hasWaitingResidual\(waitingSummary\)/);
  // Barra rolável no celular com a ativa trazida para a vista.
  assert.match(ui, /overflow-x-auto/);
  assert.match(ui, /bar\.scrollLeft/);
});

check('cada bloco com uma casa só, sem segunda cópia', () => {
  const ui = read('components/modules/subsistema-pagina.tsx');
  const count = (needle) => ui.split(needle).length - 1;
  for (const title of [
    'title="Apresentação"', 'title="Documentos e manuais"',
    'title="Biblioteca"', 'title="Fornecedores recomendados"',
    'title="Estoque do subsistema"', 'title="Plano de testes e indicadores"',
    '<FreiosDimensionamento', '<GuidedScheduleImport',
    '<TravandoTravadoPor',
  ]) assert.equal(count(title), 1, title);
  // Linha de trabalho na Visão geral, lista na aba Trabalho.
  assert.match(ui, /title="Trabalho"[\s\S]*Abrir Trabalho/);
  assert.equal(count('frente(s) no macro'), 1);
});

check('atalhos apontam para a aba dona: busca, Radar, mascote, CalangoGPT', () => {
  const busca = read('components/global-search.tsx');
  assert.match(busca, /Dimensionamento de freios/);
  assert.match(busca, /subsystemSectionHref\(s\.id, 'dimensionamento'\)/);
  assert.match(read('lib/dashboard.ts'),
    /subsystemSectionHref\(row\.subsystem\.id, 'trabalho'\)/);
  assert.match(read('lib/mascote.ts'),
    /subsystemSectionHref\(first\.subsystem\.id, 'trabalho'\)/);
  const cali = read('lib/cali-ferramentas.ts');
  assert.match(cali, /subsystemSectionHref\(freios\.id, 'dimensionamento'\)/);
  assert.match(cali, /subsystemSectionHref\(sub\.id, 'visao-geral'\)/);
});

console.log(`\n${passed} verificações de abas de subsistema aprovadas.`);
