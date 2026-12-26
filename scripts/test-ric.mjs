// Exercita a lógica pura do RIC (lib/ric.ts) e o seed demo — sem navegador,
// sem Supabase e sem enviar nada aos formulários Google.
// Uso: npm run test:ric
// As 6 URLs são conferidas caractere a caractere contra o inventário
// (~/workspace/calango-hub-brief/REPOSITORIO-IDEIAS-RIC.md) quando ele
// existe; fora deste workspace, confere só formato/unicidade.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'ric-test-'));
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

const ric = await loadTs('lib/ric.ts', 'ric.mjs');
const demo = await loadTs('lib/demo-data.ts', 'demo-data.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

// --- URLs exatas -----------------------------------------------------------
const urls = Object.values(ric.RIC_URLS);
check('6 URLs externas, únicas e https', () => {
  assert.equal(urls.length, 6);
  assert.equal(new Set(urls).size, 6);
  for (const url of urls) assert.match(url, /^https:\/\/(docs|drive)\.google\.com\//);
});
check('botões na ordem e com os rótulos exatos', () => {
  assert.deepEqual(ric.RIC_BUTTONS.map((b) => b.label), [
    'Template de apresentação', 'RIC atual', 'Materiais RIC', 'Agenda e ata',
  ]);
  assert.deepEqual(ric.RIC_FORMS.map((f) => f.title), ['Submeter RIC', 'Adote uma ideia']);
  assert.equal(ric.RIC_SEASON_LABEL, '2026.2');
  assert.equal(ric.RIC_FLOW_STEPS.length, 5);
});
const inventoryPath = join(root, '..', 'calango-hub-brief', 'REPOSITORIO-IDEIAS-RIC.md');
if (existsSync(inventoryPath)) {
  check('URLs idênticas às do inventário, caractere a caractere e na ordem', () => {
    const inventory = readFileSync(inventoryPath, 'utf8');
    const found = [...inventory.matchAll(/https:\/\/(?:docs|drive)\.google\.com\/[^\s)]+/g)]
      .map((m) => m[0]);
    assert.deepEqual(found, urls);
  });
} else {
  console.log('aviso - inventário não encontrado; URLs conferidas só por formato');
}

// --- Velha derivada (30 dias em Em espera) ---------------------------------
const day = 24 * 60 * 60 * 1000;
const now = new Date('2026-12-23T12:00:00Z');
const waiting = (days) => ({
  status: 'em_espera',
  waiting_since: new Date(now.getTime() - days * day).toISOString(),
  created_at: new Date(now.getTime() - days * day).toISOString(),
});
check('29 dias em espera ainda é Em espera; 30 dias vira Velha', () => {
  assert.equal(ric.effectiveRicStatus(waiting(29), now), 'em_espera');
  assert.equal(ric.effectiveRicStatus(waiting(30), now), 'velha');
  assert.equal(ric.effectiveRicStatus(waiting(45), now), 'velha');
  assert.equal(ric.ricWaitingDays(waiting(45), now), 45);
});
check('status gravados não são derivados', () => {
  for (const status of ['desenvolvimento', 'execucao', 'velha', 'implementada']) {
    assert.equal(
      ric.effectiveRicStatus({ ...waiting(90), status }, now), status);
  }
});

// --- Adoção -----------------------------------------------------------------
check('adoção registra adotante e move para Desenvolvimento', () => {
  const patch = ric.adoptRicIdeaPatch('  Maria Silva  ', 'lider', now);
  assert.deepEqual(patch, {
    status: 'desenvolvimento',
    adopter_name: 'Maria Silva',
    adopter_role: 'lider',
    adopted_at: now.toISOString(),
  });
  assert.throws(() => ric.adoptRicIdeaPatch('   ', 'membro', now));
  assert.throws(() => ric.adoptRicIdeaPatch('Maria Silva', 'presidente', now));
});
check('quem pode adotar: espera/velha/desenvolvimento sem adotante', () => {
  assert.equal(ric.canAdoptRicIdea(waiting(3), now), true);
  assert.equal(ric.canAdoptRicIdea(waiting(45), now), true); // Velha derivada
  assert.equal(ric.canAdoptRicIdea({ ...waiting(3), status: 'desenvolvimento' }, now), true);
  assert.equal(ric.canAdoptRicIdea(
    { ...waiting(3), status: 'desenvolvimento', adopter_name: 'Alguém' }, now), false);
  assert.equal(ric.canAdoptRicIdea({ ...waiting(3), status: 'execucao' }, now), false);
  assert.equal(ric.canAdoptRicIdea({ ...waiting(3), status: 'implementada' }, now), false);
});

// --- Implementadas separadas + numeração ------------------------------------
check('Implementadas separadas da lista ativa', () => {
  const ideas = [
    { ...waiting(1) }, { ...waiting(40) },
    { ...waiting(90), status: 'implementada' },
  ];
  const { active, implemented } = ric.splitRicIdeas(ideas, now);
  assert.equal(active.length, 2);
  assert.equal(implemented.length, 1);
});
check('numeração sequencial do Nº do RIC', () => {
  assert.equal(ric.nextRicNumber([]), 1);
  assert.equal(ric.nextRicNumber([{ ric_number: 1 }, { ric_number: 6 }, {}]), 7);
});

// --- Migração de status antigos ---------------------------------------------
check('mapeamento dos status genéricos antigos', () => {
  assert.equal(ric.mapLegacyIdeaStatus('nova'), 'em_espera');
  assert.equal(ric.mapLegacyIdeaStatus('em_analise'), 'desenvolvimento');
  assert.equal(ric.mapLegacyIdeaStatus('aprovada'), 'execucao');
  assert.equal(ric.mapLegacyIdeaStatus('arquivada'), 'velha');
  assert.equal(ric.mapLegacyIdeaStatus('execucao'), 'execucao');
});

// --- Seed demo ---------------------------------------------------------------
check('seed [DEMO]: cada status do RIC, Velha derivada e Nº sequencial', () => {
  const data = demo.buildDemoData();
  const statuses = new Set(data.ideas.map((i) => ric.effectiveRicStatus(i)));
  assert.deepEqual([...statuses].sort(), [
    'desenvolvimento', 'em_espera', 'execucao', 'implementada', 'velha',
  ]);
  const numbers = data.ideas.map((i) => i.ric_number).sort((a, b) => a - b);
  assert.deepEqual(numbers, numbers.map((_, i) => i + 1));
  for (const idea of data.ideas) {
    assert.match(idea.title, /\[DEMO\]/);
    assert.ok(idea.author_name && idea.author_role, `autor nome/cargo: ${idea.title}`);
  }
  const velha = data.ideas.find((i) => ric.effectiveRicStatus(i) === 'velha');
  assert.equal(velha.status, 'em_espera'); // derivada, não gravada
  assert.ok(ric.ricWaitingDays(velha) >= 30);
  const { active, implemented } = ric.splitRicIdeas(data.ideas);
  assert.equal(implemented.length, 1);
  assert.equal(active.length, data.ideas.length - 1);
});

console.log(`\n${passed} verificações do RIC passaram.`);
