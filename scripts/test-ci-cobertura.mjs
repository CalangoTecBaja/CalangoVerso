// Guarda de cobertura da CI: as suítes são descobertas do
// package.json por partição (scripts/suites-ci.mjs) e executadas
// pelo ci.yml sem lista escrita à mão. Suíte nova entra só no
// package.json e já roda na CI, sem passo novo no workflow e sem
// colagem manual a cada onda. Esta guarda prova o contrato:
// partição completa e sem sobreposição, executor sem lista fixa,
// ci.yml chamando cada partição uma vez, em passo nomeado e sem
// máscara de erro, e PGlite pinado só no job de Postgres.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { particaoSuites } from './suites-ci.mjs';

const root = new URL('..', import.meta.url).pathname;
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
const executor = readFileSync(
  join(root, 'scripts/rodar-suites-ci.mjs'), 'utf8');

const todas = Object.keys(pkg.scripts)
  .filter((nome) => nome.startsWith('test:') || nome.startsWith('audit:'));
assert.ok(todas.length > 0, 'nenhum script test:/audit: no package.json');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('partição cobre toda suíte exatamente uma vez', () => {
  const { guarda, principal, postgres } = particaoSuites(pkg);
  assert.deepEqual(guarda, ['test:ci-cobertura']);
  assert.ok(principal.length > 0, 'partição principal vazia');
  assert.ok(postgres.length > 0, 'partição postgres vazia');
  assert.ok(principal.every((nome) => !nome.startsWith('test:pg-')),
    'suíte de Postgres vazou para a partição principal');
  assert.ok(postgres.every((nome) => nome.startsWith('test:pg-')),
    'suíte sem Postgres vazou para a partição postgres');
  const cobertas = [...guarda, ...principal, ...postgres];
  assert.equal(new Set(cobertas).size, cobertas.length,
    'suíte em mais de uma partição');
  assert.deepEqual([...cobertas].sort(), [...todas].sort(),
    'partição não cobre exatamente as suítes do package.json');
});

check('suíte nova no package.json é descoberta sem tocar no ci.yml', () => {
  const simulado = {
    scripts: {
      ...pkg.scripts,
      'test:suíte-nova-simulada': 'node scripts/test-simulada.mjs',
      'test:pg-suíte-nova-simulada': 'node scripts/simulada-pg.mjs',
    },
  };
  const { principal, postgres } = particaoSuites(simulado);
  assert.ok(principal.includes('test:suíte-nova-simulada'),
    'suíte nova principal não foi descoberta');
  assert.ok(postgres.includes('test:pg-suíte-nova-simulada'),
    'suíte nova de Postgres não foi descoberta');
});

check('executor descobre do package.json, sem lista fixa de suítes', () => {
  assert.match(executor, /package\.json/,
    'executor não lê o package.json');
  assert.match(executor, /suitesDaParticao/,
    'executor não usa a partição compartilhada');
  assert.doesNotMatch(executor, /['"]test:[a-z]/,
    'executor traz nome de suíte escrito à mão');
  assert.doesNotMatch(executor, /\|\|\s*true/,
    'executor mascara erro com || true');
});

check('ci.yml chama guarda e partições uma vez, sem lista de suítes', () => {
  const linhas = ci.split('\n')
    .filter((linha) => !linha.trim().startsWith('#'));
  const comandos = linhas.join('\n');
  const contar = (padrao) => [...comandos.matchAll(padrao)].length;
  assert.equal(contar(/npm run test:ci-cobertura/g), 1,
    'guarda deve rodar exatamente uma vez no ci.yml');
  assert.equal(
    contar(/node scripts\/rodar-suites-ci\.mjs principal/g), 1,
    'partição principal deve rodar exatamente uma vez no ci.yml');
  assert.equal(
    contar(/node scripts\/rodar-suites-ci\.mjs postgres/g), 1,
    'partição postgres deve rodar exatamente uma vez no ci.yml');
  const explicitas = [...comandos.matchAll(/npm run ((?:test|audit):[\w-]+)/g)]
    .map((m) => m[1])
    .filter((nome) => nome !== 'test:ci-cobertura');
  assert.deepEqual(explicitas, [],
    `ci.yml voltou a listar suíte à mão: ${explicitas.join(', ')}. ` +
    'Suíte nova entra só no package.json.');
  for (const linha of linhas) {
    if (/rodar-suites-ci|test:ci-cobertura/.test(linha)) {
      assert.doesNotMatch(linha, /\|\|/,
        `ci.yml mascara erro: ${linha.trim()}`);
    }
  }
  const posGuarda = comandos.indexOf('npm run test:ci-cobertura');
  const posPrincipal = comandos.indexOf(
    'node scripts/rodar-suites-ci.mjs principal');
  const posPostgres = comandos.indexOf(
    'node scripts/rodar-suites-ci.mjs postgres');
  const posPglite = comandos.indexOf('@electric-sql/pglite@');
  assert.ok(posGuarda < posPrincipal,
    'guarda deve rodar antes da partição principal');
  assert.ok(posPglite > -1 && posPglite < posPostgres,
    'PGlite deve ser instalado antes da partição postgres');
});

check('passos de suíte nomeados e sem continue-on-error', () => {
  const linhas = ci.split('\n');
  const inicios = [];
  linhas.forEach((linha, i) => {
    if (/^\s*- (name|run|uses):/.test(linha)) inicios.push(i);
  });
  let passos = 0;
  inicios.forEach((inicio, k) => {
    const fim = k + 1 < inicios.length ? inicios[k + 1] : linhas.length;
    const bloco = linhas.slice(inicio, fim).join('\n');
    if (!/rodar-suites-ci|npm run test:ci-cobertura/.test(bloco)) return;
    passos += 1;
    assert.match(linhas[inicio], /^\s*- name:/,
      'passo de suíte sem name: no ci.yml');
    assert.doesNotMatch(bloco, /continue-on-error:\s*true/,
      'passo de suíte com continue-on-error mascara a falha');
  });
  assert.equal(passos, 3, 'esperados guarda, principal e postgres');
});

check('job de Postgres descartável instala PGlite pinado fora das deps', () => {
  assert.match(ci, /npm install --no-save[^\n]*@electric-sql\/pglite@\d+\.\d+\.\d+/,
    'ci.yml sem instalação pinada do PGlite só no job (--no-save)');
  assert.ok(!('@electric-sql/pglite' in (pkg.dependencies ?? {})) &&
            !('@electric-sql/pglite' in (pkg.devDependencies ?? {})),
    'PGlite entrou nas dependências do projeto; ele é só da CI/homologação');
});

const { principal, postgres } = particaoSuites(pkg);
console.log(`\n${passed} verificações de cobertura da CI aprovadas ` +
  `(${todas.length} suítes descobertas: guarda 1, ` +
  `principal ${principal.length}, postgres ${postgres.length}).`);
