// Exercita a separação/ordenação das competições (lib/competitions.ts):
// futuras em destaque da mais próxima para a mais distante, em andamento
// primeiro, passadas da mais recente para a mais antiga, sem data em
// seção própria. Sem navegador e sem Supabase.
// Uso: npm run test:competicoes
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'competicoes-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
const comp = await loadTs('lib/competitions.ts', 'competitions.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const now = new Date(2026, 11, 24, 12, 0, 0);
const day = (offset) => {
  const d = new Date(2026, 11, 24 + offset, 12, 0, 0);
  return d.toISOString();
};
const mk = (id, name, starts, ends) => ({
  id, name, starts_at: starts, ends_at: ends, status: 'Planejada', created_at: day(-100),
});

const list = [
  mk('distante', 'Futura distante', day(90), day(92)),
  mk('antiga', 'Passada antiga', day(-300), day(-298)),
  mk('proxima', 'Futura próxima', day(10), day(12)),
  mk('recente', 'Passada recente', day(-20), day(-18)),
  mk('andamento', 'Em andamento', day(-1), day(1)),
  mk('semdata', 'Sem data', undefined, undefined),
  mk('hoje', 'Começa hoje', day(0), day(0)),
  mk('ontem', 'Terminou ontem', day(-3), day(-1)),
];

check('classificação por dia local', () => {
  assert.equal(comp.competitionTiming(list[4], now), 'andamento');
  assert.equal(comp.competitionTiming(list[6], now), 'andamento');
  assert.equal(comp.competitionTiming(list[2], now), 'futura');
  assert.equal(comp.competitionTiming(list[7], now), 'passada');
  assert.equal(comp.competitionTiming(list[5], now), 'sem-data');
  assert.equal(comp.competitionTiming(mk('x', 'Só fim futuro', undefined, day(5)), now), 'futura');
  assert.equal(comp.competitionTiming(mk('y', 'Data inválida', 'não é data', undefined), now), 'sem-data');
});

check('futuras em destaque: andamento primeiro, depois mais próxima primeiro', () => {
  const g = comp.groupCompetitions(list, now);
  assert.deepEqual(g.upcoming.map((c) => c.id), ['andamento', 'hoje', 'proxima', 'distante']);
});

check('passadas da mais recente para a mais antiga', () => {
  const g = comp.groupCompetitions(list, now);
  assert.deepEqual(g.past.map((c) => c.id), ['ontem', 'recente', 'antiga']);
});

check('sem data em seção própria, sem inventar data', () => {
  const g = comp.groupCompetitions(list, now);
  assert.deepEqual(g.undated.map((c) => c.id), ['semdata']);
});

check('próxima competição ignora em andamento e sem data', () => {
  assert.equal(comp.nextCompetition(list, now)?.id, 'proxima');
  assert.equal(comp.nextCompetition([list[4], list[5]], now), undefined);
});

check('tela usa o bloco único Histórico da equipe', () => {
  const equipe = readFileSync(join(root, 'components/modules/equipe.tsx'), 'utf8');
  assert.match(equipe, /HistoricoEquipe/);
  const historico = readFileSync(
    join(root, 'components/modules/historico-equipe.tsx'), 'utf8');
  assert.match(historico, /Histórico da equipe/);
  assert.match(historico, /Próximas competições/);
  assert.match(historico, /Sem ano definido/);
  assert.match(historico, /em andamento/);
  assert.match(historico, /Com pendência/);
  assert.doesNotMatch(historico, /Competições passadas/);
});

check('histórico enxuto sem parede de ações amarelas', () => {
  const historico = readFileSync(
    join(root, 'components/modules/historico-equipe.tsx'), 'utf8');
  assert.doesNotMatch(historico, /chipBtnCls/);
  assert.doesNotMatch(historico, /border-yellow|text-yellow|dark:text-calango/);
  assert.match(historico, /items\[0\] && queueButton\(items\[0\], 'primary'\)/);
  assert.match(historico, /items\.slice\(1\)\.map\(\(item\) => queueButton\(item, 'menu'\)\)/);
  assert.match(historico, /Outras pendências/);
  assert.match(historico, /Pendências do carro/);
  assert.match(historico, /carRail\(competition\)/);
  assert.match(historico, /firstCarStage/);
  assert.match(historico, /orphanCars/);
  assert.doesNotMatch(historico, /carHeader|md:grid-cols-2 2xl:grid-cols-3/);
  assert.equal((historico.match(/\{sourceLink\(competition\)\}/g) ?? []).length, 1);
  assert.match(historico, />\s*Fonte oficial\s*</);
});

console.log(`\n${passed} verificações de competições passaram.`);
