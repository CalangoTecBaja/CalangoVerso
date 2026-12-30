// Prova numerica do dimensionamento de freios contra os valores
// calculados da planilha Dimensionamento_Freio_Baja.xlsx (abas
// Calculos, Verificacao e Relatorio, com as entradas padrao).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const tmp = mkdtempSync(join(tmpdir(), 'freios-'));
const source = readFileSync(`${root}/lib/freios-dimensionamento.ts`, 'utf8')
  .replace("from './format'", "from './format.mjs'");
const formatSource = readFileSync(`${root}/lib/format.ts`, 'utf8');
writeFileSync(join(tmp, 'format.mjs'), ts.transpileModule(formatSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText);
writeFileSync(join(tmp, 'freios.mjs'), ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText);
const lib = await import(join(tmp, 'freios.mjs'));

const result = lib.computeBrakeSizing(
  lib.BRAKE_DEFAULT_INPUTS, lib.BRAKE_DEFAULT_STATUSES);
assert.deepEqual(result.errors, []);
assert.equal(lib.BRAKE_FIELDS.length, 22, '22 entradas da planilha');
assert.equal(result.uncertainCount, 5, '5 dados a conferir na planilha');

const expected = {
  forcaHaste: 2054.25, areaCilindro: 0.000285022957,
  pressaoGerada: 72.07314182, areaPistaoD: 0.0007068583471,
  apertoD: 5094.550189, torqueD: 275.1057102, fPneuD: 1032.679092,
  fTotal: 4130.71637, ganho: 2.294842428, peso: 3335.4, b: 0.2433,
  cargaFrente: 601.1132, cargaTras: 2734.2868,
  pctFrenteParado: 0.1802222222, ycgSobreL: 0.4296296296,
  transferencia: 1432.986667, cargaFrenteDin: 2034.099867,
  cargaTrasDin: 1301.300133, pctFrenteFreando: 0.6098518519,
  fMaxD: 1017.049933, fMaxT: 650.6500667,
  transferenciaPista: 1003.090667, fMaxDPista: 561.4713533,
  fMaxTPista: 605.9186467, margemD: 1.01536715, margemT: 1.587149753,
  margem: 1.01536715, margemPista: 1.70431971,
  pressaoD: 70.98234545, pressaoT: 45.41042311,
  relacaoPressoes: 1.563128916, pedalD: 443.1894413, pedalT: 283.527121,
  pedal4: 443.1894413, pedalKgf: 45.17731308,
  pressaoDPista: 39.18642759, pressaoTPista: 42.28851041,
  pedal4Pista: 264.0349679, relacaoPedalMinima: 4.495910666,
  diametroMaximo: 19.19581405, velocidade: 14.71388889,
  energia: 36804.74946, energiaDiscoD: 11222.72231,
  distancia: 11.0345834, tempo: 1.499886737,
  distanciaPista: 15.76369057, tempoPista: 2.142695338,
};
for (const [key, value] of Object.entries(expected)) {
  const got = result.values[key];
  assert.ok(Math.abs(got - value) <= Math.max(1e-6, Math.abs(value) * 1e-7),
    `${key}: esperado ${value}, veio ${got}`);
}
const totalSteps = result.steps.reduce((sum, part) => sum + part.steps.length, 0);
assert.equal(totalSteps, 61, 'passos 1.1 a 11.7 da planilha');
assert.equal(result.checks.length, 6, '6 criterios da Verificacao');
assert.deepEqual(result.checks.map((c) => c.status),
  ['OK', 'ATENÇÃO', 'OK', 'OK', 'OK', 'OK']);
assert.equal(result.diagnostics.length, 10, '10 perguntas do Relatorio');
assert.deepEqual(result.diagnostics.map((d) => d.status),
  ['OK', 'OK', 'OK', 'ATENÇÃO', 'PROBLEMA', 'INFO', 'OK', 'OK', 'OK', 'ATENÇÃO']);
assert.equal(result.overallStatus, 'PROBLEMA');
assert.match(result.overall, /Reprovado no pior caso: 1 problema/);
assert.match(result.overall, /264 N/);
assert.equal(result.comparisons.length, 11, '11 indicadores do comparativo');
assert.deepEqual(result.comparisons.map((c) => c.evaluation),
  ['ABAIXO', 'BOM', 'BOM', 'BOM', 'BOM', 'BAIXA', 'ACIMA', 'BOM', 'BOM', 'BOM', 'BOM']);

// Avaliacao de entrada e validacao declarada.
const massa = lib.BRAKE_FIELDS.find((f) => f.key === 'massa');
assert.equal(lib.brakeInputEvaluation(massa, 340), 'BOM');
assert.equal(lib.brakeInputEvaluation(massa, 400), 'ACIMA');
const xcg = lib.BRAKE_FIELDS.find((f) => f.key === 'xcg');
assert.equal(lib.brakeInputEvaluation(xcg, 1.1067), 'sem referência');
const invalid = lib.computeBrakeSizing(
  { ...lib.BRAKE_DEFAULT_INPUTS, xcg: 1.4 }, lib.BRAKE_DEFAULT_STATUSES);
assert.ok(invalid.errors.some((e) => e.includes('CG fica fora')));
const zero = lib.computeBrakeSizing(
  { ...lib.BRAKE_DEFAULT_INPUTS, diametroCilindroMestre: 0 },
  lib.BRAKE_DEFAULT_STATUSES);
assert.ok(zero.errors.length > 0);

// Resumo exportavel completo e sem travessao.
const summary = lib.brakeSummary(
  'Cenário atual da planilha', lib.BRAKE_DEFAULT_INPUTS,
  lib.BRAKE_DEFAULT_STATUSES, result);
assert.ok(!summary.includes('—'), 'resumo sem travessao');
assert.match(summary, /Margem no projeto|margem/i);
assert.match(summary, /Hipóteses da planilha/);

// Ligacao na pagina de Freios e cenario salvo no banco.
const pagina = readFileSync(
  `${root}/components/modules/subsistema-pagina.tsx`, 'utf8');
assert.match(pagina, /subsystem\.slug === 'freios'/);
assert.match(pagina, /FreiosDimensionamento/);
const componente = readFileSync(
  `${root}/components/modules/freios-dimensionamento.tsx`, 'utf8');
assert.match(componente, /brake_sizing_scenarios/);
assert.match(componente, /Exportar resumo/);
assert.match(componente, /Comparar/);
// F1 a F4: tela direta sem tocar em formula. Medicoes visiveis,
// criterios recolhidos, gravidade fora da tela, veredito unico,
// prova recolhida e cenario em barra fina.
assert.match(componente, /MEASUREMENT_KEYS/);
assert.match(componente, /CRITERIA_KEYS/);
assert.ok(!/MEASUREMENT_KEYS[^;]*gravidade/.test(componente),
  'gravidade fora das medicoes');
assert.ok(!/CRITERIA_KEYS[^;]*gravidade/.test(componente),
  'gravidade fora dos criterios');
assert.match(componente, /Critérios e arquitetura/);
assert.match(componente, /Valores finais/);
assert.match(componente, /Vereditos/);
assert.match(componente, /Outras verificações/);
assert.match(componente, /Como calculou/);
assert.ok(!componente.includes('>Diagnóstico<'),
  'diagnostico nao e secao da tela');
assert.ok(!componente.includes('>Verificação<'),
  'verificacao nao e secao da tela');
assert.ok(!componente.includes('Cenários salvos</h3>'),
  'cenario nao e bloco aberto');
assert.ok(!componente.includes('—'), 'componente sem travessao');
assert.ok(!source.includes('—'), 'biblioteca sem travessao');
const migration = readFileSync(
  `${root}/supabase/migrations/0078_dimensionamento_freios.sql`, 'utf8');
assert.match(migration, /engineering\.view/);
assert.match(migration, /engineering\.manage/);
assert.match(migration, /enable row level security/);

console.log('dimensionamento de freios reproduz a planilha: '
  + '61 passos, 6 verificacoes, 10 diagnosticos, 11 comparativos.');
