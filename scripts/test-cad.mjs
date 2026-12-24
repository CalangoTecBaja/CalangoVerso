// Exercita a lógica pura do Modelo CAD (lib/cad.ts) — sem navegador, sem
// Supabase e sem three.js: agrupamento por nome de objeto/grupo (acento,
// caixa, camelCase, termo mais longo), explosão, cotas da caixa envolvente,
// vistas 2D e classificação de formatos (preview × só armazenar/baixar).
// Uso: npm run test:cad
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'cad-test-'));

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

const cad = await loadTs('lib/cad.ts', 'cad.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

// --- 7 subsistemas, cores fixas ---------------------------------------------
check('7 subsistemas com as cores fixas do spec', () => {
  assert.deepEqual(
    cad.CAD_SUBSYSTEMS.map((s) => [s.slug, s.color]),
    [
      ['powertrain', '#F97316'],
      ['suspensao-direcao', '#3B82F6'],
      ['freios', '#EC4899'],
      ['eletronica', '#06B6D4'],
      ['estrutura', '#22C55E'],
      ['ergonomia', '#A855F7'],
      ['gestao', '#FFCC00'],
    ],
  );
});

// --- Normalização ------------------------------------------------------------
check('normalização: acento, caixa, separadores e camelCase', () => {
  assert.equal(cad.normalizeCadName('Suspensão_Dianteira-01'), 'suspensao dianteira 01');
  assert.equal(cad.normalizeCadName('PowertrainMotor'), 'powertrain motor');
  assert.equal(cad.normalizeCadName('  ELETRÔNICA / bateria '), 'eletronica bateria');
  assert.equal(cad.normalizeCadName(''), '');
});

// --- Agrupamento por nome ----------------------------------------------------
check('nomes com o subsistema agrupam (pt/en, acento e caixa livres)', () => {
  assert.equal(cad.matchCadSubsystem('Powertrain - motor'), 'powertrain');
  assert.equal(cad.matchCadSubsystem('SUSPENSÃO bandeja superior'), 'suspensao-direcao');
  assert.equal(cad.matchCadSubsystem('suspensao-direcao_roda_FL'), 'suspensao-direcao');
  assert.equal(cad.matchCadSubsystem('Freios pinça dianteira'), 'freios');
  assert.equal(cad.matchCadSubsystem('EletronicaCaixaBateria'), 'eletronica');
  assert.equal(cad.matchCadSubsystem('Estrutura gaiola principal'), 'estrutura');
  assert.equal(cad.matchCadSubsystem('Ergonomia banco do piloto'), 'ergonomia');
  assert.equal(cad.matchCadSubsystem('Gestão'), 'gestao');
});

check('termo mais longo vence nos casos ambíguos', () => {
  // Volante é Ergonomia, mesmo contendo "steering" (Suspensão e Direção).
  assert.equal(cad.matchCadSubsystem('steering wheel'), 'ergonomia');
  assert.equal(cad.matchCadSubsystem('steering rack'), 'suspensao-direcao');
  // Pedal de freio é Freios; pedal solto é Ergonomia.
  assert.equal(cad.matchCadSubsystem('pedal de freio'), 'freios');
  assert.equal(cad.matchCadSubsystem('pedal do acelerador'), 'ergonomia');
  assert.equal(cad.matchCadSubsystem('disco de freio traseiro'), 'freios');
});

check('sem nome reconhecível não inventa agrupamento', () => {
  assert.equal(cad.matchCadSubsystem('Mesh_0042'), null);
  assert.equal(cad.matchCadSubsystem('peca 12'), null);
  assert.equal(cad.matchCadSubsystem(''), null);
  // Palavra colada em outra não casa (exige palavra inteira).
  assert.equal(cad.matchCadSubsystem('motorista'), null);
});

check('cadeia peça → grupos ancestrais resolve pelo mais específico', () => {
  assert.equal(cad.resolveCadSubsystem(['tubo 12', 'Estrutura', 'Carro']), 'estrutura');
  assert.equal(cad.resolveCadSubsystem(['Freio dianteiro', 'Suspensão']), 'freios');
  assert.equal(cad.resolveCadSubsystem(['Mesh_1', 'Grupo 2']), null);
});

check('groupCadPartNames: contagens, presentes e caso sem reconhecimento', () => {
  const grouped = cad.groupCadPartNames([
    'Estrutura tubo A', 'Estrutura tubo B', 'Powertrain motor', 'Mesh_9',
  ]);
  assert.deepEqual(grouped.assignments, ['estrutura', 'estrutura', 'powertrain', 'completo']);
  assert.equal(grouped.counts.estrutura, 2);
  assert.equal(grouped.grouped, true);
  assert.deepEqual(grouped.presentSlugs, ['powertrain', 'estrutura']);

  const ungrouped = cad.groupCadPartNames(['Mesh_1', 'Mesh_2']);
  assert.equal(ungrouped.grouped, false);
  assert.deepEqual(ungrouped.presentSlugs, []);
  assert.equal(ungrouped.counts.completo, 2);
});

// --- Explosão ----------------------------------------------------------------
check('explosão: fator 0 não move, 100% afasta no eixo, completo parado', () => {
  for (const sub of cad.CAD_SUBSYSTEMS) {
    assert.deepEqual(cad.explodeOffset(sub.slug, 0, 2), { x: 0, y: 0, z: 0 });
    const full = cad.explodeOffset(sub.slug, 1, 2);
    assert.equal(full.x, sub.explodeAxis.x * 2);
    assert.equal(full.y, sub.explodeAxis.y * 2);
    assert.equal(full.z, sub.explodeAxis.z * 2);
  }
  assert.deepEqual(cad.explodeOffset('completo', 1, 2), { x: 0, y: 0, z: 0 });
  // Fator fora de 0–1 é limitado, nunca extrapola.
  assert.deepEqual(cad.explodeOffset('estrutura', 5, 1), cad.explodeOffset('estrutura', 1, 1));
  assert.deepEqual(cad.explodeOffset('estrutura', -1, 1), { x: 0, y: 0, z: 0 });
});

// --- Cotas e vistas 2D --------------------------------------------------------
check('cotas derivadas da caixa envolvente e por vista 2D', () => {
  const dims = cad.cadDimensions({
    min: { x: -0.8, y: 0, z: -1.4 },
    max: { x: 0.8, y: 1.1, z: 1.4 },
  });
  assert.ok(Math.abs(dims.width - 1.6) < 1e-9);
  assert.ok(Math.abs(dims.height - 1.1) < 1e-9);
  assert.ok(Math.abs(dims.length - 2.8) < 1e-9);
  assert.equal(dims.maxDimension, dims.length);

  const frente = cad.cadViewDimensions('frente', dims);
  assert.deepEqual([frente.horizontalLabel, frente.verticalLabel], ['Largura', 'Altura']);
  const topo = cad.cadViewDimensions('topo', dims);
  assert.deepEqual([topo.horizontalLabel, topo.verticalLabel], ['Largura', 'Comprimento']);
  const lateral = cad.cadViewDimensions('lateral', dims);
  assert.deepEqual([lateral.horizontalLabel, lateral.verticalLabel], ['Comprimento', 'Altura']);
  assert.equal(lateral.horizontal, dims.length);
});

// --- Formatos -----------------------------------------------------------------
check('formatos: preview GLB/GLTF/STL/OBJ; STEP e CAD só armazenar/baixar', () => {
  for (const f of ['carro.glb', 'carro.GLTF', 'peca.stl', 'montagem.obj']) {
    assert.equal(cad.cadFormatKind(f), 'preview', f);
  }
  for (const f of ['carro.step', 'carro.STP', 'peca.sldprt', 'montagem.iges', 'x.x_t']) {
    assert.equal(cad.cadFormatKind(f), 'storage-only', f);
  }
  assert.equal(cad.cadFormatKind('foto.png'), 'unsupported');
  assert.equal(cad.cadFormatKind('sem-extensao'), 'unsupported');
  assert.equal(cad.cadFileFormat('Modelo.Final.GLB'), 'glb');
  assert.ok(cad.CAD_MAX_UPLOAD_BYTES > 0);
  assert.match(cad.CAD_DEMO_STL_FILENAME, /DEMO\.stl$/);
});

check('tamanho de arquivo legível', () => {
  assert.equal(cad.formatCadBytes(512), '512 B');
  assert.equal(cad.formatCadBytes(2048), '2 KB');
  assert.equal(cad.formatCadBytes(5 * 1024 * 1024), '5 MB');
});

console.log(`\n${passed} verificações do Modelo CAD passaram.`);
