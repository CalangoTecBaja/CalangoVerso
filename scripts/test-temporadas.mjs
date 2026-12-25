// Seletor de temporadas extenso (2026-12-25): ordenação, rótulo,
// sugestões de anos passados/futuros e validação de criação na hora.
// Uso: npm run test:temporadas
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'temporadas-test-'));
const source = readFileSync(join(root, 'lib/seasons.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
writeFileSync(join(tmp, 'seasons.mjs'), outputText);
const seasons = await import(pathToFileURL(join(tmp, 'seasons.mjs')).href);

const list = [
  { id: 'a', name: 'Temporada 2024', year: 2024, is_current: false },
  { id: 'b', name: 'Temporada 2026', year: 2026, is_current: true },
  { id: 'c', name: 'Temporada 2025', year: 2025, is_current: false },
];

// 1. Lista extensa ordenada: mais recente primeiro.
assert.deepEqual(seasons.sortSeasons(list).map((s) => s.year), [2026, 2025, 2024]);

// 2. Rótulo sinaliza a atual e não duplica o ano.
assert.equal(seasons.seasonLabel(list[1]), 'Temporada 2026 · atual');
assert.equal(seasons.seasonLabel(list[0]), 'Temporada 2024');
assert.equal(
  seasons.seasonLabel({ id: 'x', name: 'Estreia 4x4', year: 2027, is_current: false }),
  'Estreia 4x4 (2027)',
);

// 3. Sugestões cobrem passado e futuro, sem anos já cadastrados.
const suggested = seasons.suggestedSeasonYears(list, 2026);
assert.ok(suggested.includes(2023) && suggested.includes(2029));
assert.ok(!suggested.includes(2026) && !suggested.includes(2025));

// 4. Criação válida de temporada anterior e futura.
assert.deepEqual(
  seasons.validateNewSeason(list, 'Temporada 2023', '2023'),
  { ok: true, value: { name: 'Temporada 2023', year: 2023 } },
);
assert.equal(seasons.validateNewSeason(list, 'Temporada 2027', '2027').ok, true);

// 5. Duplicada por ano ou nome é recusada apontando a existente.
assert.equal(seasons.validateNewSeason(list, 'Outra', '2025').ok, false);
assert.equal(seasons.validateNewSeason(list, 'temporada 2024', '2030').ok, false);

// 6. Nome vazio e ano inválido recusados.
assert.equal(seasons.validateNewSeason(list, '  ', '2023').ok, false);
assert.equal(seasons.validateNewSeason(list, 'X', 'abc').ok, false);

// 7. O formulário de protótipo usa o seletor com criação na hora.
const engenharia = readFileSync(join(root, 'components/modules/engenharia.tsx'), 'utf8');
assert.ok(engenharia.includes("type: 'season'"));
const shared = readFileSync(join(root, 'components/modules/shared.tsx'), 'utf8');
assert.ok(shared.includes('+ Nova temporada…'));
assert.ok(shared.includes("can(currentUser, 'admin.access')"));

console.log('test:temporadas ok (7 verificações)');
