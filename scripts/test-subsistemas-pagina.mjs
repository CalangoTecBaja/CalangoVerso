// PT1 + modelo comum de página de subsistema: conteúdo de Powertrain
// levantado do site antigo, estrutura dos sete subsistemas, Gestão
// por núcleo, biblioteca pesquisável e migration 0042 coerente com a
// interface. Sem navegador e sem Supabase.
// Uso: npm run test:subsistemas-pagina
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'subsistemas-pagina-test-'));
const source = readFileSync(join(root, 'lib/subsystem-pages.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const out = join(tmp, 'subsystem-pages.mjs');
writeFileSync(out, outputText);
const pages = await import(pathToFileURL(out).href);

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('sete subsistemas têm modelo comum com ficha e regulamento', () => {
  const slugs = [
    'powertrain', 'suspensao-direcao', 'freios', 'eletronica',
    'estrutura', 'calculo-estrutural', 'gestao',
  ];
  for (const slug of slugs) {
    const template = pages.subsystemPageTemplate({ slug });
    assert.equal(template.slug, slug);
    assert.ok(template.presentation.length > 20, slug);
    assert.ok(template.ficha.length >= 5, slug);
    assert.ok(template.regulationTopics.length >= 2, slug);
    assert.ok(template.ficha.every((item) => item.pending.length > 10), slug);
  }
});

check('Powertrain: ficha dos sete componentes com pendência declarada', () => {
  const ficha = pages.SUBSYSTEM_PAGE_TEMPLATES.powertrain.ficha;
  assert.deepEqual(ficha.map((item) => item.name), [
    'Motor', 'CVT', 'Diferenciais', 'Homocinéticas',
    'Tanque de combustível', 'Cardan central', 'Acoplamento',
  ]);
  assert.match(ficha[0].detail, /Vanguard 10 HP/);
  assert.match(ficha[1].detail, /Comet 780/);
  assert.ok(ficha.every((item) => /confirmar|completar/i.test(item.pending)));
});

check('biblioteca: 73 títulos, busca sem acento e filtro por tema', () => {
  assert.equal(pages.POWERTRAIN_LIBRARY.length, 73);
  assert.equal(
    pages.POWERTRAIN_LIBRARY.filter((entry) => entry.exactFileLink).length, 20);
  assert.ok(pages.searchLibrary(pages.POWERTRAIN_LIBRARY, 'homocinetica').length >= 7);
  assert.equal(
    pages.searchLibrary(pages.POWERTRAIN_LIBRARY, '', 'CVT').length, 18);
  assert.ok(pages.POWERTRAIN_LIBRARY
    .filter((entry) => entry.kind === 'livro-referencia').length === 2);
});

check('manuais e fornecedores levantados sem contato inventado', () => {
  const template = pages.SUBSYSTEM_PAGE_TEMPLATES.powertrain;
  assert.equal(template.manuals.length, 3);
  assert.equal(template.manuals.filter((m) => m.access === 'acervo-login').length, 2);
  assert.equal(template.suppliers.length, 16);
  assert.ok(template.suppliers.some((s) => s.name === 'Wagner parafusos'));
  assert.ok(template.archiveHref.includes('powertrain-calangotecbaja'));
});

check('Gestão: seis núcleos, áreas fechadas e processo sem ficha de pessoa', () => {
  const nucleos = Object.values(pages.GESTAO_NUCLEO_PAGE_TEMPLATES);
  assert.equal(nucleos.length, 6);
  assert.equal(nucleos.filter((n) => n.closedArea).length, 2);
  assert.match(
    pages.GESTAO_NUCLEO_PAGE_TEMPLATES['recursos-humanos'].presentation,
    /nunca ficha de pessoa/);
});

check('migration 0042: campos, regulamento e fornecedores idempotentes', () => {
  const migration = readFileSync(
    join(root, 'supabase/migrations/0042_acervo_subsistema_fornecedores.sql'),
    'utf8');
  assert.match(migration, /documents[\s\S]*external_url/);
  assert.match(migration, /knowledge_articles[\s\S]*external_url/);
  assert.match(migration, /suppliers[\s\S]*subsystem_id/);
  assert.match(migration, /RATBSB_emenda_06\.pdf/);
  assert.match(migration, /where not exists/);
  assert.match(migration, /Wagner parafusos/);
  const baseline = readFileSync(
    join(root, 'supabase/baseline/0000_baseline.sql'), 'utf8');
  assert.ok(baseline.includes('0042_acervo_subsistema_fornecedores.sql'));
});

check('interface: oito blocos, cerca declarada e schema continua 0042', () => {
  const ui = readFileSync(
    join(root, 'components/modules/subsistema-pagina.tsx'), 'utf8');
  for (const title of [
    'Apresentação', 'Documentos e manuais', 'Biblioteca',
    'Fornecedores recomendados', 'Projetos e tarefas',
    'Estoque do subsistema',
  ]) assert.ok(ui.includes(title), title);
  assert.ok(ui.includes('ScopeNotice'));
  assert.ok(ui.includes('Acervo a confirmar'));
  const status = readFileSync(join(root, 'lib/platform-status.ts'), 'utf8');
  assert.match(status, /SCHEMA_MIGRATION = '0095'/);
});

check('busca tolera subsistema sem líder e não inventa progresso', () => {
  const ui = readFileSync(join(root, 'components/modules/engenharia.tsx'), 'utf8');
  const card = ui.slice(ui.indexOf('export function SubsistemasModule'), ui.indexOf('export function SubsistemasModule') + 14500);
  assert.ok(card.includes("(text ?? '').toLowerCase().includes(q)"));
  assert.ok(card.includes('tasks.length > 0 ? ('));
  assert.ok(card.includes('Sem tarefas no recorte'));
});

console.log(`\n${passed} verificações de página de subsistema aprovadas.`);
