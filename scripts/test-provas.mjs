// Catálogo fixo das sete provas (2026-12-25): ordem definida por
// Marcelo, equivalências do cadastro manual, agrupamento sem apagar
// registro fora do catálogo nem duplicado, melhor colocação geral
// separada da melhor por prova, formulário guiado pronto, migration
// 0044 e CalangoGPT citando colocação por prova.
// Uso: npm run test:provas
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import {
  lerFonteExpandida, prepararModulosPuros,
} from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'provas-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relative, dependencies = {}) {
  let source = readFileSync(join(root, relative), 'utf8');
  for (const [from, to] of Object.entries(dependencies)) {
    source = source.replaceAll(from, to);
  }
  source = source.replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    },
  });
  const out = join(tmp, relative.replaceAll('/', '-').replace(/\.ts$/, '.mjs'));
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts');
const provas = await loadTs('lib/provas-competicao.ts');
const legado = await loadTs('lib/legado.ts', {
  "from './provas-competicao'": "from './lib-provas-competicao.mjs'",
});

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const entry = (id, overall, status = 'Competiu') => ({
  id, competition_id: `c-${id}`, prototype_id: 'p1',
  overall_position: overall, teams_count: 30, status,
  created_at: '2024-01-01',
});
const result = (id, entryId, name, position, extra = {}) => ({
  id, entry_id: entryId, event_name: name, event_kind: 'Dinâmica',
  position, points: null, status: 'Pontuou',
  created_at: '2024-01-02', ...extra,
});

check('catálogo fixo: sete provas na ordem definida', () => {
  assert.deepEqual(
    provas.COMPETITION_EVENTS.map((e) => e.name),
    ['Aceleração', 'Velocidade máxima', 'Tração', 'Manobrabilidade',
      'Suspensão', 'Super Prime', 'Enduro']);
  assert.deepEqual(
    provas.COMPETITION_EVENTS.map((e) => e.key),
    ['aceleracao', 'velocidade-maxima', 'tracao', 'manobrabilidade',
      'suspensao', 'super-prime', 'enduro']);
});

check('equivalências do cadastro manual migram sem inventar prova', () => {
  assert.equal(provas.eventKeyForName('aceleracao'), 'aceleracao');
  assert.equal(provas.eventKeyForName('Velocidade'), 'velocidade-maxima');
  assert.equal(provas.eventKeyForName('TRAÇÃO'), 'tracao');
  assert.equal(provas.eventKeyForName('Suspensão e Direção'), 'suspensao');
  assert.equal(provas.eventKeyForName('Superprime'), 'super-prime');
  assert.equal(provas.eventKeyForName('Endurance'), 'enduro');
  // Geral é colocação da participação, nunca prova. Projeto e Custo
  // ficam fora do catálogo e são preservados como outro registro.
  assert.equal(provas.eventKeyForName('Geral'), null);
  assert.equal(provas.eventKeyForName('Projeto'), null);
  assert.equal(provas.eventKeyForName('Custo'), null);
});

check('agrupamento: sete em ordem, extra e duplicado preservados', () => {
  const results = [
    result('r-enduro', 'e1', 'endurance', 5),
    result('r-projeto', 'e1', 'Projeto', 9, { event_kind: 'Estática' }),
    result('r-tracao-fraca', 'e1', 'tracao', null),
    result('r-tracao', 'e1', 'Tração', 3, { points: 90 }),
    result('r-geral', 'e1', 'Geral', 7),
  ];
  const grouped = provas.groupEntryResults(results);
  assert.deepEqual(
    grouped.catalog.map((row) => row.event.name),
    provas.COMPETITION_EVENTS.map((e) => e.name));
  const tracao = grouped.catalog.find((row) => row.event.key === 'tracao');
  assert.equal(tracao.result.id, 'r-tracao');
  assert.deepEqual(tracao.duplicates.map((r) => r.id), ['r-tracao-fraca']);
  assert.equal(
    grouped.catalog.find((row) => row.event.key === 'enduro').result.id,
    'r-enduro');
  assert.deepEqual(
    grouped.extras.map((r) => r.event_name).sort(), ['Geral', 'Projeto']);
  assert.equal(provas.filledCatalogCount(results), 2);
  // Nada some: principal + duplicado + extras = todos os registros.
  const total = grouped.catalog.reduce(
    (sum, row) => sum + (row.result ? 1 : 0) + row.duplicates.length, 0)
    + grouped.extras.length;
  assert.equal(total, results.length);
});

check('melhor geral separada da melhor por prova', () => {
  const entries = [entry('e1', 7), entry('e2', 2), entry('e3', 1, 'Inscrita')];
  const results = [
    result('r1', 'e1', 'Aceleração', 4),
    result('r2', 'e2', 'aceleracao', 3),
    result('r3', 'e2', 'Enduro', 1),
    result('r4', 'e3', 'Enduro', 1),
    result('r5', 'e1', 'Projeto', 1),
  ];
  const overall = provas.bestOverall(entries);
  assert.equal(overall.bestPosition, 2);
  assert.equal(overall.bestEntry.id, 'e2');
  assert.equal(overall.podiums, 1);
  const byEvent = provas.bestByEvent(entries, results);
  const aceleracao = byEvent.find((row) => row.event.key === 'aceleracao');
  assert.equal(aceleracao.bestPosition, 3);
  assert.equal(aceleracao.positionedCount, 2);
  const enduro = byEvent.find((row) => row.event.key === 'enduro');
  // Quem não competiu não conta, mesmo com 1º cadastrado.
  assert.equal(enduro.bestPosition, 1);
  assert.equal(enduro.positionedCount, 1);
  const suspensao = byEvent.find((row) => row.event.key === 'suspensao');
  assert.equal(suspensao.bestPosition, null);
});

check('formulário guiado: sete linhas prontas, existente preenchida', () => {
  const rows = provas.catalogResultInputs([
    result('r1', 'e1', 'Velocidade', 6, { points: 74.5, measure: '42 km/h' }),
  ]);
  assert.equal(rows.length, 7);
  assert.deepEqual(rows.map((r) => r.name),
    provas.COMPETITION_EVENTS.map((e) => e.name));
  const velocidade = rows.find((r) => r.key === 'velocidade-maxima');
  assert.equal(velocidade.resultId, 'r1');
  assert.equal(velocidade.position, '6');
  assert.equal(velocidade.points, '74,5');
  assert.equal(velocidade.measure, '42 km/h');
  assert.ok(rows.filter((r) => r.resultId === null)
    .every((r) => provas.isEmptyCatalogInput(r)));
  assert.deepEqual(
    provas.catalogResultInputs().map((r) => r.position),
    ['', '', '', '', '', '', '']);
});

check('importação de gráfico: só catálogo, geral recusada, duplicado fora', () => {
  const existing = [result('r1', 'e1', 'Tração', 3, { points: 90 })];
  const rows = legado.parseGuidedResults(
    'Tração; Dinâmica; 2; 95; 900; N\n'
    + 'Geral; Dinâmica; 7; 600; ;\n'
    + 'Projeto; Estática; 9; 96; ;\n'
    + 'Superprime; Dinâmica; 4; 80; 2,5; min',
    existing,
  );
  assert.equal(rows[0].duplicate, true);
  assert.equal(rows[0].event_key, 'tracao');
  assert.match(rows[1].error, /colocação geral/);
  assert.match(rows[2].error, /fora do catálogo/);
  assert.equal(rows[3].error, null);
  assert.equal(rows[3].event_name, 'Super Prime');
  assert.equal(rows[3].event_key, 'super-prime');
});

check('migration 0044: aditiva, migra equivalente, baseline anexada', () => {
  const migration = readFileSync(
    join(root, 'supabase/migrations/0044_provas_catalogo.sql'), 'utf8');
  assert.match(migration, /add column if not exists event_key/);
  assert.match(migration, /competition_results_event_key_check/);
  assert.match(migration, /competition_results_entry_event_key_unique/);
  assert.match(migration, /when 'endurance' then 'enduro'/);
  assert.match(migration, /when 'superprime' then 'super-prime'/);
  // Sem apagar registro e sem semear histórico.
  assert.doesNotMatch(migration, /delete from public\.competition_results/i);
  assert.doesNotMatch(migration, /insert into public\.competition_results/i);
  const baseline = readFileSync(
    join(root, 'supabase/baseline/0000_baseline.sql'), 'utf8');
  assert.ok(baseline.includes('0044_provas_catalogo.sql'));
  assert.ok(baseline.includes('competition_results_entry_event_key_unique'));
  const status = readFileSync(join(root, 'lib/platform-status.ts'), 'utf8');
  assert.match(status, /SCHEMA_MIGRATION = '0052'/);
});

check('interface: sete prontas, geral destacada, legado por prova', () => {
  const ui = lerFonteExpandida(root, 'components/modules/participacoes.tsx');
  for (const text of [
    'Colocação geral da competição',
    'Colocação nas sete provas',
    'Preencher as sete provas',
    'Outros registros preservados',
    'Melhor colocação geral',
    'catalogResultInputs',
    'event_key: row.key',
  ]) assert.ok(ui.includes(text), text);
  assert.ok(!ui.includes('Adicionar prova'), 'sem prova solta digitada');
  const legacyUi = readFileSync(
    join(root, 'components/modules/legado.tsx'), 'utf8');
  assert.ok(legacyUi.includes('Conquistas por prova'));
  assert.ok(legacyUi.includes('BestPositionsByGroupTables'));
});

check('CalangoGPT cita geral separada e colocação por prova', () => {
  const cali = lerFonteExpandida(root, 'lib/cali.ts');
  assert.match(cali, /colocação geral/);
  assert.match(cali, /Melhor colocação por prova/);
  assert.match(cali, /groupEntryResults/);
  assert.match(cali, /bestByEvent/);
});

console.log(`\n${passed} verificações das sete provas aprovadas.`);
