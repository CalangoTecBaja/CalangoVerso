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
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'cad-test-'));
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
      ['calculo-estrutural', '#A855F7'],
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
  assert.equal(cad.matchCadSubsystem('Cálculo Estrutural gaiola'), 'calculo-estrutural');
  // Alias antigo: peça nomeada Ergonomia em arquivo anterior continua agrupando.
  assert.equal(cad.matchCadSubsystem('Ergonomia banco do piloto'), 'calculo-estrutural');
  assert.equal(cad.matchCadSubsystem('Gestão'), 'gestao');
});

check('termo mais longo vence nos casos ambíguos', () => {
  // Volante cai no alias antigo de Cálculo Estrutural, mesmo contendo "steering" (Suspensão e Direção).
  assert.equal(cad.matchCadSubsystem('steering wheel'), 'calculo-estrutural');
  assert.equal(cad.matchCadSubsystem('steering rack'), 'suspensao-direcao');
  // Pedal de freio é Freios; pedal solto é alias antigo.
  assert.equal(cad.matchCadSubsystem('pedal de freio'), 'freios');
  assert.equal(cad.matchCadSubsystem('pedal do acelerador'), 'calculo-estrutural');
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

// --- Identificação da peça (N1 e N2) -----------------------------------------
check('nome sintético e genérico não é identificação', () => {
  for (const name of [
    'mesh_37', 'Mesh', 'Object_12', 'Body1', 'Solid1', 'Part1',
    'Component1', 'Body1_2', 'Peça 12', 'Corpo 3', 'malha_0042', 'unnamed',
  ]) {
    assert.equal(cad.isGenericCadPartName(name), true, name);
  }
  for (const name of [
    'Pinça dianteira', 'Corpo da borboleta', 'Part number 123',
    'Grupo dianteiro', 'Tubo 12', 'Motor', '',
  ]) {
    assert.equal(cad.isGenericCadPartName(name), false, name);
  }
});

check('identidade: nó, malha e extras na ordem, genérico só detalhe', () => {
  const byNode = cad.resolveCadPartIdentity([
    { name: 'Pinça dianteira', source: 'no' },
    { name: 'mesh_4', source: 'malha' },
  ], ['Aço']);
  assert.equal(byNode.name, 'Pinça dianteira');
  assert.equal(byNode.nameSource, 'no');
  assert.equal(byNode.materialHint, 'Aço');

  // Nó genérico não esconde nome bom da malha.
  const byMesh = cad.resolveCadPartIdentity([
    { name: 'Body1', source: 'no' },
    { name: 'Disco de freio', source: 'malha' },
  ]);
  assert.equal(byMesh.name, 'Disco de freio');
  assert.equal(byMesh.nameSource, 'malha');
  assert.equal(byMesh.genericName, 'Body1');

  const byExtras = cad.resolveCadPartIdentity([
    { name: '', source: 'no' },
    { name: 'mesh_9', source: 'malha' },
    { name: cad.cadExtrasName({ codigo: 'FR-01', descricao: 'Pinça' }), source: 'extras' },
  ]);
  assert.equal(byExtras.name, 'FR-01 · Pinça');
  assert.equal(byExtras.nameSource, 'extras');

  // Sem nome útil: declarado sem nome, genérico em detalhe, material pista.
  const unnamed = cad.resolveCadPartIdentity([
    { name: 'Solid1', source: 'no' },
    { name: 'mesh_2', source: 'malha' },
  ], ['Material', 'Alumínio fundido']);
  assert.equal(unnamed.name, cad.CAD_UNNAMED_PART_LABEL);
  assert.equal(unnamed.status, 'generica');
  assert.equal(unnamed.unnamed, true);
  assert.equal(unnamed.genericName, 'Solid1');
  assert.equal(unnamed.materialHint, 'Alumínio fundido');

  const absent = cad.resolveCadPartIdentity([
    { name: null, source: 'no' }, { name: '', source: 'malha' },
  ]);
  assert.equal(absent.status, 'sem-nome');
  assert.equal(absent.genericName, null);
});

check('contagem de identificação e redução na otimização', () => {
  const summary = cad.cadIdentificationSummary(
    ['nomeada', 'nomeada', 'generica', 'sem-nome'],
  );
  assert.deepEqual(summary, {
    total: 4, named: 2, generic: 1, unnamed: 1, withoutName: 2,
  });
  assert.equal(cad.cadIdentificationReduced(summary, summary), false);
  assert.equal(cad.cadIdentificationReduced(summary, {
    total: 4, named: 1, generic: 2, unnamed: 1, withoutName: 3,
  }), true);
  assert.equal(cad.cadIdentificationReduced(summary, {
    total: 3, named: 2, generic: 1, unnamed: 0, withoutName: 1,
  }), true);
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

check('cota formatada sem numero cru de quinze casas', () => {
  assert.equal(cad.formatCadDimension(2.238772109610394), '2,239');
  assert.equal(
    cad.formatCadMeasure(2.238772109610394, 'desconhecida'),
    '2,239 (unidade desconhecida)');
  const tela = readFileSync(
    new URL('../components/modules/modelo-cad.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(tela, /String\(readings\.original\.length\)/);
  assert.match(tela, /formatCadDimension\(readings\.original\.length\)/);
  // Contagem da cena grava ao abrir a previa e no envio otimizado.
  assert.match(tela, /part_count: info\.partCount/);
  assert.match(tela, /part_count: sceneCounts\.total/);
  assert.match(tela, /0093_cad_contagem_cena\.sql/);
});

console.log(`\n${passed} verificações do Modelo CAD passaram.`);

// --- link do Drive + otimização automática de GLB ---------------------------
check('link do arquivo completo só aceita https do Drive/Docs', () => {
  assert.equal(cad.isValidCadExternalUrl('https://drive.google.com/file/d/abc/view'), true);
  assert.equal(cad.isValidCadExternalUrl('https://docs.google.com/spreadsheets/d/abc'), true);
  assert.equal(cad.isValidCadExternalUrl('http://drive.google.com/file/d/abc'), false);
  assert.equal(cad.isValidCadExternalUrl('https://drive.google.com.evil.com/x'), false);
  assert.equal(cad.isValidCadExternalUrl('https://example.com/modelo.glb'), false);
  assert.equal(cad.isValidCadExternalUrl(''), false);
  assert.ok(cad.CAD_OPTIMIZE_TARGET_BYTES < cad.CAD_STORAGE_MAX_BYTES);
});

// GLB sintético denso (>45 MB, malha não-indexada) exercita o pipeline real
// de lib/cad-optimize.ts: simplifica, fica abaixo da meta e o resultado
// abre de volta (parse) com as peças nomeadas preservadas.
{
  const { Document, NodeIO } = await import('@gltf-transform/core');
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('carro-sintetico');
  const N = 220; // grade 220x220 por peça, 8 peças
  for (let part = 0; part < 8; part += 1) {
    const positions = [];
    const normals = [];
    for (let i = 0; i < N; i += 1) {
      for (let j = 0; j < N; j += 1) {
        const quad = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
        for (const [x, y] of quad) {
          positions.push((x / N) * (1 + part * 0.01), Math.sin(x / 9) * Math.cos(y / 9) * 0.1, y / N);
          normals.push(0, 1, 0);
        }
      }
    }
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3')
        .setArray(new Float32Array(positions)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3')
        .setArray(new Float32Array(normals)).setBuffer(buffer));
    const mesh = doc.createMesh(`Estrutura - peca sintetica ${part}`).addPrimitive(prim);
    scene.addChild(doc.createNode(`Estrutura - peca sintetica ${part}`)
      .setMesh(mesh).setTranslation([part * 1.2, 0, 0]));
  }
  const { EXTMeshoptCompression, KHRMeshQuantization } =
    await import('@gltf-transform/extensions');
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]);
  const original = await io.writeBinary(doc);
  assert.ok(original.byteLength > cad.CAD_OPTIMIZE_TARGET_BYTES,
    `sintético deveria passar da meta: ${original.byteLength}`);

  // Transpila o otimizador dentro da raiz para resolver os pacotes.
  const { mkdtempSync: mkdtemp2, rmSync } = await import('node:fs');
  const localTmp = mkdtemp2(join(root, '.cad-optimize-test-'));
  prepararModulosPuros(root, localTmp);
  try {
    writeFileSync(join(localTmp, 'cad.mjs'),
      readFileSync(join(tmp, 'cad.mjs'), 'utf8'));
    const source = readFileSync(join(root, 'lib/cad-optimize.ts'), 'utf8')
      .replace("from './cad'", "from './cad.mjs'");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    writeFileSync(join(localTmp, 'cad-optimize.mjs'), outputText);
    const { optimizeCadGlb } = await import(
      pathToFileURL(join(localTmp, 'cad-optimize.mjs')).href);
    const file = new File([original], 'carro-sintetico.glb', { type: 'model/gltf-binary' });
    const stages = [];
    const result = await optimizeCadGlb(file, (stage) => stages.push(stage));
    console.log(`otimização sintética: ${(original.byteLength / 1048576).toFixed(1)} MB`
      + ` -> ${(result.optimizedBytes / 1048576).toFixed(1)} MB`
      + ` (passadas=${result.passes}, ratio=${result.simplifyRatio.toFixed(2)})`);
    assert.ok(result.optimizedBytes < original.byteLength, 'reduziu');
    assert.ok(result.optimizedBytes <= cad.CAD_STORAGE_MAX_BYTES, 'cabe no Storage');
    assert.ok(stages.some((s) => s.includes('Otimizando')), 'progresso reportado');

    const reopened = await io.readBinary(new Uint8Array(await result.blob.arrayBuffer()));
    const names = reopened.getRoot().listMeshes().map((m) => m.getName());
    assert.equal(names.length, 8, 'peças preservadas');
    assert.ok(names.every((n) => n.includes('Estrutura')), 'nomes por subsistema preservados');
    passed += 1;
    console.log('ok - GLB sintético grande otimiza, cabe no teto e reabre com peças nomeadas');
  } finally {
    rmSync(localTmp, { recursive: true, force: true });
  }
}

// GLB hierárquico pequeno (N3): nome só no nó, nome só na malha, sem nome,
// genérico, extras, malha duplicada com nomes diferentes, primitiva
// múltipla e conjunto folha vazio nomeado. Otimiza, relê com
// gltf-transform e com o GLTFLoader do viewer, e confere nome e caminho.
{
  const { Document, NodeIO } = await import('@gltf-transform/core');
  const { EXTMeshoptCompression, KHRMeshQuantization } =
    await import('@gltf-transform/extensions');
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('carro');
  const positions = doc.createAccessor().setType('VEC3')
    .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])).setBuffer(buffer);
  const primitive = (materialName) => {
    const prim = doc.createPrimitive().setAttribute('POSITION', positions);
    if (materialName) prim.setMaterial(doc.createMaterial(materialName));
    return prim;
  };
  const part = (nodeName, meshName, prims, extras) => {
    const mesh = doc.createMesh(meshName);
    prims.forEach((prim) => mesh.addPrimitive(prim));
    if (extras) mesh.setExtras(extras);
    return doc.createNode(nodeName).setMesh(mesh);
  };
  const freios = doc.createNode('Freios');
  freios.addChild(part('Body1', 'Pinça dianteira',
    [primitive('Aço'), primitive('Borracha')]));
  freios.addChild(part('Disco de freio', '', [primitive('Aço')]));
  freios.addChild(part('', '', [primitive('Alumínio fundido')]));
  freios.addChild(part('Solid1', 'Solid1', [primitive(null)]));
  freios.addChild(part('', '', [primitive(null)],
    { codigo: 'EL-01', descricao: 'Sensor de velocidade' }));
  scene.addChild(freios);
  const estrutura = doc.createNode('Estrutura');
  estrutura.addChild(part('', 'Tubo lateral', [primitive(null)]));
  estrutura.addChild(part('', 'Suporte esquerdo', [primitive(null)]));
  estrutura.addChild(part('', 'Suporte direito', [primitive(null)]));
  scene.addChild(estrutura);
  scene.addChild(doc.createNode('Caixa de ferramentas'));

  const io = new NodeIO()
    .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]);
  const original = await io.writeBinary(doc);

  const { mkdtempSync: mkdtemp3, rmSync: rmSync3 } = await import('node:fs');
  const localTmp = mkdtemp3(join(root, '.cad-hierarquia-test-'));
  prepararModulosPuros(root, localTmp);
  try {
    writeFileSync(join(localTmp, 'cad.mjs'),
      readFileSync(join(tmp, 'cad.mjs'), 'utf8'));
    const source = readFileSync(join(root, 'lib/cad-optimize.ts'), 'utf8')
      .replace("from './cad'", "from './cad.mjs'");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    writeFileSync(join(localTmp, 'cad-optimize.mjs'), outputText);
    const { optimizeCadGlb } = await import(
      pathToFileURL(join(localTmp, 'cad-optimize.mjs')).href);
    const file = new File([original], 'hierarquia.glb',
      { type: 'model/gltf-binary' });
    const result = await optimizeCadGlb(file);
    assert.deepEqual(result.identification.original, {
      total: 8, named: 6, generic: 1, unnamed: 1, withoutName: 2,
    });
    assert.deepEqual(result.identification.optimized,
      result.identification.original);
    assert.equal(result.identification.reduced, false);

    const optimizedBytes = new Uint8Array(await result.blob.arrayBuffer());
    const reopened = await io.readBinary(optimizedBytes);
    const nodeNames = reopened.getRoot().listNodes().map((n) => n.getName());
    const meshNames = reopened.getRoot().listMeshes().map((m) => m.getName());
    assert.ok(nodeNames.includes('Freios'), 'conjunto preservado');
    assert.ok(nodeNames.includes('Caixa de ferramentas'),
      'folha vazia nomeada preservada pelo prune');
    assert.ok(meshNames.includes('Suporte esquerdo')
      && meshNames.includes('Suporte direito'),
    'dedup não funde malhas de nomes diferentes');
    assert.ok(meshNames.includes('Pinça dianteira'), 'nome da malha preservado');

    // Releitura pelo loader do viewer: peça é o nó, primitivas juntas,
    // nome original sem sufixo e sem nome sintético como identificação.
    const { GLTFLoader } = await import(
      'three/examples/jsm/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().parseAsync(
      optimizedBytes.buffer.slice(
        optimizedBytes.byteOffset,
        optimizedBytes.byteOffset + optimizedBytes.byteLength,
      ), '',
    );
    const parts = new Map();
    gltf.scene.traverse((object) => {
      if (!object.isMesh) return;
      let node = object;
      let nodeIndex = null;
      while (node) {
        const association = gltf.parser.associations.get(node);
        if (association?.nodes != null
          && gltf.parser.json.nodes[association.nodes]?.mesh != null) {
          nodeIndex = association.nodes;
          break;
        }
        node = node.parent;
      }
      assert.notEqual(nodeIndex, null, 'toda malha tem nó de peça');
      const entry = parts.get(nodeIndex) ?? { meshes: [], node: null };
      entry.meshes.push(object);
      entry.node = node;
      parts.set(nodeIndex, entry);
    });
    assert.equal(parts.size, 8, 'primitivas não multiplicam peças');
    const identities = [...parts.entries()].map(([nodeIndex, entry]) => {
      const nodeDef = gltf.parser.json.nodes[nodeIndex];
      const meshDef = gltf.parser.json.meshes[nodeDef.mesh];
      const path = [];
      let ancestor = entry.node.parent;
      while (ancestor) {
        const association = gltf.parser.associations.get(ancestor);
        const name = association?.nodes != null
          ? gltf.parser.json.nodes[association.nodes]?.name
          : ancestor.name;
        if (name) path.unshift(name);
        ancestor = ancestor.parent;
      }
      return {
        identity: cad.resolveCadPartIdentity([
          { name: nodeDef.name, source: 'no' },
          { name: meshDef.name, source: 'malha' },
          { name: cad.cadExtrasName(nodeDef.extras), source: 'extras' },
          { name: cad.cadExtrasName(meshDef.extras), source: 'extras' },
        ], meshDef.primitives.map(
          (prim) => gltf.parser.json.materials?.[prim.material]?.name,
        )),
        primitiveCount: entry.meshes.length,
        path,
      };
    });
    const byName = new Map(identities.map((entry) => [entry.identity.name, entry]));
    assert.equal(byName.get('Pinça dianteira').primitiveCount, 2);
    assert.deepEqual(byName.get('Pinça dianteira').path, ['carro', 'Freios']);
    assert.equal(byName.get('Disco de freio').identity.nameSource, 'no');
    assert.equal(byName.get('EL-01 · Sensor de velocidade').identity.nameSource,
      'extras');
    assert.ok(byName.has('Suporte esquerdo') && byName.has('Suporte direito'));
    const unnamedParts = identities.filter((entry) => entry.identity.unnamed);
    assert.equal(unnamedParts.length, 2);
    assert.ok(unnamedParts.every(
      (entry) => entry.identity.name === cad.CAD_UNNAMED_PART_LABEL,
    ));
    assert.ok(unnamedParts.some(
      (entry) => entry.identity.genericName === 'Solid1',
    ));
    assert.ok(unnamedParts.some(
      (entry) => entry.identity.materialHint === 'Alumínio fundido'
        && entry.path.includes('Freios'),
    ));
    passed += 1;
    console.log('ok - GLB hierárquico otimiza e relê com nome, caminho e sem nome declarados');
  } finally {
    rmSync3(localTmp, { recursive: true, force: true });
  }
}
