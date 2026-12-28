// Exercita a lógica pura da árvore de montagem e associações do Modelo
// CAD (lib/cad-tree.ts) — sem navegador, sem Supabase e sem three.js:
// montagem subsistema › conjunto › peça (hierarquia do arquivo, conjunto
// derivado do nome, conjunto não nomeado declarado), busca de componente,
// chave estável de associação, modos visuais e leitura de linha da 0021.
// Uso: npm run test:cad-tree
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'cad-tree-test-'));
prepararModulosPuros(root, tmp);

function transpile(relPath, outName, rewrites = {}) {
  let source = readFileSync(join(root, relPath), 'utf8');
  for (const [from, to] of Object.entries(rewrites)) {
    source = source.replaceAll(from, to);
  }
  source = source.replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  writeFileSync(join(tmp, outName), outputText);
}

transpile('lib/cad.ts', 'cad.mjs');
transpile('lib/cad-tree.ts', 'cad-tree.mjs', { "from './cad'": "from './cad.mjs'" });
const tree = await import(pathToFileURL(join(tmp, 'cad-tree.mjs')).href);

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const comp = (name, groupKey, assemblyPath = [], extra = {}) => ({
  name, groupKey, assemblyPath,
  dimensions: { width: 1, height: 2, length: 3 },
  nameStatus: 'nomeada', genericName: null, materialHint: null,
  primitiveCount: 1,
  ...extra,
});

// Inventário sintético: hierarquia real, nome com conjunto, nome solto,
// duplicado idêntico e peça sem subsistema.
const inventory = tree.assignCadComponentIds([
  comp('Pinça dianteira esquerda', 'freios', ['Freios', 'Conjunto dianteiro']),
  comp('Disco dianteiro esquerdo', 'freios', ['Freios', 'Conjunto dianteiro']),
  comp('Motor — Bloco — tampa de válvulas', 'powertrain'),
  comp('Caixa de redução - carcaça', 'powertrain'),
  comp('Estrutura — tubo lateral esquerdo [DEMO]', 'estrutura'),
  comp('Cinto de segurança', 'calculo-estrutural'),
  comp('Cinto de segurança', 'calculo-estrutural'),
  comp('Peça sem nome no arquivo', 'completo', ['Freios'], {
    nameStatus: 'generica', genericName: 'Mesh_0042',
    materialHint: 'Alumínio fundido', primitiveCount: 2,
  }),
]);

check('chave estável: caminho+nome normalizados, duplicado ganha ocorrência', () => {
  assert.equal(
    inventory[0].id,
    'freios:conjunto dianteiro:pinca dianteira esquerda',
  );
  assert.equal(inventory[5].id, 'calculo-estrutural:conjunto sem nome:cinto de seguranca');
  assert.equal(inventory[6].id, `${inventory[5].id}#2`);
  assert.equal(new Set(inventory.map((c) => c.id)).size, inventory.length);
});

check('conjunto: hierarquia do arquivo vence; genérico/subsistema saem', () => {
  assert.deepEqual(
    tree.componentAssemblyPath(comp('Pinça', 'freios', ['Scene', 'Freios', 'Conjunto dianteiro'])),
    ['Conjunto dianteiro'],
  );
  assert.deepEqual(
    tree.componentAssemblyPath(comp('Bandeja', 'suspensao-direcao', ['suspensao-direcao', 'Dianteira'])),
    ['Dianteira'],
  );
  // Nome/caminho muito longo: chave cabe no teto da coluna (500) e segue única.
  const longA = tree.cadComponentKey(comp('x'.repeat(600), 'freios'));
  const longB = tree.cadComponentKey(comp(`${'x'.repeat(599)}y`, 'freios'));
  assert.ok(longA.length <= 500 && longA !== longB);
  assert.deepEqual(
    tree.componentAssemblyPath(comp('Tubo 12', 'estrutura', ['Estrutura dianteira', 'Arco principal'])),
    ['Estrutura dianteira', 'Arco principal'],
  );
});

check('conjunto derivado do nome só com segmento próprio', () => {
  assert.deepEqual(tree.assemblyPathFromName('Motor — Bloco — tampa'), ['Motor', 'Bloco']);
  assert.deepEqual(tree.assemblyPathFromName('Powertrain — Motor — bloco'), ['Motor']);
  assert.deepEqual(tree.assemblyPathFromName('Caixa de redução - carcaça'), ['Caixa de redução']);
  // Dois segmentos com o subsistema na frente NÃO inventam conjunto.
  assert.deepEqual(tree.assemblyPathFromName('Estrutura — tubo lateral'), []);
  assert.deepEqual(tree.assemblyPathFromName('Mesh_0042'), []);
  assert.deepEqual(
    tree.componentAssemblyPath(comp('Estrutura — tubo lateral [DEMO]', 'estrutura')),
    [tree.CAD_UNNAMED_ASSEMBLY],
  );
});

check('árvore subsistema › conjunto › peça, ordem fixa e contagens', () => {
  const roots = tree.buildCadTree(inventory);
  assert.deepEqual(
    roots.map((node) => node.groupKey),
    ['powertrain', 'freios', 'estrutura', 'calculo-estrutural', 'completo'],
  );
  const freios = roots.find((node) => node.groupKey === 'freios');
  assert.equal(freios.partCount, 2);
  assert.equal(freios.children.length, 1);
  assert.equal(freios.children[0].kind, 'conjunto');
  assert.equal(freios.children[0].label, 'Conjunto dianteiro');
  assert.deepEqual(
    freios.children[0].children.map((node) => node.label),
    ['Disco dianteiro esquerdo', 'Pinça dianteira esquerda'],
  );
  const powertrain = roots.find((node) => node.groupKey === 'powertrain');
  assert.deepEqual(
    powertrain.children.map((node) => node.label).sort(),
    ['Caixa de redução', 'Motor'],
  );
  const motor = powertrain.children.find((node) => node.label === 'Motor');
  assert.equal(motor.children[0].label, 'Bloco');
  assert.equal(motor.children[0].children[0].kind, 'peca');
  // Subsistema sem peça não entra na árvore.
  assert.equal(roots.some((node) => node.groupKey === 'gestao'), false);
  assert.deepEqual(tree.buildCadTree([]), []);
});

check('ancestrais e expansíveis para sincronizar seleção do 3D', () => {
  const roots = tree.buildCadTree(inventory);
  assert.deepEqual(
    tree.cadTreeAncestorIds(roots, inventory[0].id),
    ['sub:freios', 'conj:freios:conjunto dianteiro'],
  );
  assert.deepEqual(tree.cadTreeAncestorIds(roots, 'nao-existe'), []);
  const expandable = tree.cadTreeExpandableIds(roots);
  assert.ok(expandable.includes('sub:freios'));
  assert.ok(!expandable.includes(inventory[0].id));
});

check('busca: acento/caixa livres, todos os termos, poda e expansão', () => {
  const roots = tree.buildCadTree(inventory);
  const byPiece = tree.searchCadTree(roots, 'PINCA dianteira');
  assert.deepEqual(byPiece.matchIds, [inventory[0].id]);
  assert.ok(byPiece.expandIds.includes('sub:freios'));
  assert.equal(byPiece.tree.length, 1);
  assert.equal(byPiece.tree[0].partCount, 1);

  const byAssembly = tree.searchCadTree(roots, 'conjunto dianteiro');
  assert.equal(byAssembly.matchIds.length, 2);

  const bySubsystem = tree.searchCadTree(roots, 'calculo estrutural cinto');
  assert.equal(bySubsystem.matchIds.length, 2);

  assert.equal(tree.searchCadTree(roots, 'inexistente').tree.length, 0);
  const empty = tree.searchCadTree(roots, '   ');
  assert.equal(empty.tree, roots);
  assert.deepEqual(empty.matchIds, []);
});

check('modos visuais: sólido/transparente/raio-x/arame distintos e sãos', () => {
  assert.deepEqual(tree.CAD_VISUAL_MODES.map((entry) => entry.mode),
    ['solido', 'transparente', 'raio-x', 'arame']);
  const solido = tree.cadVisualModeSettings('solido');
  assert.deepEqual(solido, {
    opacity: 1, transparent: false, depthWrite: true,
    wireframe: false, emissiveBoost: 0,
  });
  const transparente = tree.cadVisualModeSettings('transparente');
  assert.ok(transparente.transparent && transparente.opacity < 1
    && !transparente.depthWrite && !transparente.wireframe);
  const raioX = tree.cadVisualModeSettings('raio-x');
  assert.ok(raioX.transparent && raioX.opacity < transparente.opacity
    && raioX.emissiveBoost > 0);
  const arame = tree.cadVisualModeSettings('arame');
  assert.ok(arame.wireframe && !arame.transparent && arame.opacity === 1);
});

check('associação: linha da 0021 vira vínculo tipado por tipo de alvo', () => {
  const base = {
    id: 'link-1', cad_model_id: 'modelo-1',
    component_key: inventory[0].id, component_name: inventory[0].name,
    subsystem_slug: 'freios', created_at: '2026-12-24T00:00:00Z',
    task_id: null, purchase_request_id: null, document_id: null,
    inventory_item_id: null, subsystem_id: null,
  };
  for (const { type } of tree.CAD_LINK_TYPES) {
    const row = { ...base, link_type: type, [tree.CAD_LINK_FK[type]]: 'alvo-1' };
    const link = tree.cadLinkFromRow(row);
    assert.equal(link.linkType, type);
    assert.equal(link.targetId, 'alvo-1');
    assert.equal(link.componentKey, inventory[0].id);
  }
  assert.equal(tree.cadLinkFromRow({ ...base, link_type: 'tarefa' }), null);
  assert.equal(
    tree.cadLinkFromRow({ ...base, link_type: 'outro', task_id: 'x' }), null,
  );
});

check('degradação sem a 0021 é detectada pela mensagem do banco', () => {
  assert.equal(tree.isMissingCadLinksTable(
    "Could not find the table 'public.cad_component_links' in the schema cache",
  ), true);
  assert.equal(tree.isMissingCadLinksTable(
    'relation "public.cad_component_links" does not exist',
  ), true);
  assert.equal(tree.isMissingCadLinksTable('permission denied'), false);
});



check('peça sem nome: rótulo declarado, chave pelo genérico e busca pelo detalhe', () => {
  const unnamed = inventory[inventory.length - 1];
  assert.equal(unnamed.name, 'Peça sem nome no arquivo');
  assert.equal(unnamed.id, 'completo:freios:mesh 0042');
  const roots = tree.buildCadTree(inventory);
  const completo = roots.find((node) => node.groupKey === 'completo');
  assert.equal(completo.children[0].children[0].label,
    'Peça sem nome no arquivo');
  assert.deepEqual(tree.searchCadTree(roots, 'mesh 0042').matchIds,
    [unnamed.id]);
  assert.deepEqual(tree.searchCadTree(roots, 'aluminio').matchIds,
    [unnamed.id]);
  assert.ok(tree.searchCadTree(roots, 'sem nome').matchIds
    .includes(unnamed.id));
  // Conjunto genérico não vira caminho: cai no declarado sem nome.
  assert.deepEqual(
    tree.componentAssemblyPath(comp('Tubo', 'estrutura', ['Body1'])),
    [tree.CAD_UNNAMED_ASSEMBLY],
  );
});

console.log(`\n${passed} verificações da árvore/associações CAD passaram.`);
