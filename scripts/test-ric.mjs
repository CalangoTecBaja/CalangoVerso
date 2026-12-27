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
  assert.equal(ric.RIC_FORMS, undefined);
  assert.equal(ric.RIC_SEASON_LABEL, undefined);
  assert.equal(ric.RIC_FLOW_STEPS.length, 5);
  assert.deepEqual(ric.RIC_CHANGE_TYPES, [
    'design_projeto', 'processo', 'ferramenta_dispositivo',
    'politica_estatuto',
  ]);
  assert.deepEqual(ric.RIC_IMPACTS, [
    'custo', 'performance', 'marketing', 'qualidade', 'manufatura',
    'organizacional',
  ]);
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
    adopter_id: null,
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
    assert.ok(idea.change_type, `tipo da alteração: ${idea.title}`);
    assert.ok((idea.impact_categories ?? []).length > 0,
      `impacto: ${idea.title}`);
  }
  assert.ok(data.idea_events.length > 0);
  assert.ok(data.idea_attachments.length > 0);
  const velha = data.ideas.find((i) => ric.effectiveRicStatus(i) === 'velha');
  assert.equal(velha.status, 'em_espera'); // derivada, não gravada
  assert.ok(ric.ricWaitingDays(velha) >= 30);
  const { active, implemented } = ric.splitRicIdeas(data.ideas);
  assert.equal(implemented.length, 1);
  assert.equal(active.length, data.ideas.length - 1);
});


// --- R1+R2: aviso, checklist, transições e importação -----------------------
check('aviso de envelhecimento aos 25 dias, velha aos 30', () => {
  assert.equal(ric.ricAging(waiting(24), now), 'ok');
  assert.equal(ric.ricAging(waiting(25), now), 'aviso');
  assert.equal(ric.ricAging(waiting(29), now), 'aviso');
  assert.equal(ric.ricAging(waiting(30), now), 'velha');
  assert.equal(ric.ricAging({ ...waiting(90), status: 'desenvolvimento' }, now), 'ok');
});
check('transições guardadas do fluxo', () => {
  assert.equal(ric.canTransitionRic('em_espera', 'desenvolvimento'), true);
  assert.equal(ric.canTransitionRic('em_espera', 'execucao'), false);
  assert.equal(ric.canTransitionRic('desenvolvimento', 'execucao'), true);
  assert.equal(ric.canTransitionRic('desenvolvimento', 'rejeitada'), true);
  assert.equal(ric.canTransitionRic('implementada', 'em_espera'), false);
  assert.equal(ric.canTransitionRic('rejeitada', 'em_espera'), true);
});
check('checklist dos avaliadores a partir do template', () => {
  const idea = {
    id: 'i1', title: 'Teste', status: 'desenvolvimento',
    change_type: 'processo', impact_categories: ['qualidade'],
    objective: 'Objetivo', action_steps: 'Passo 1', next_steps: 'Seguir',
    assistance_needed: 'Nenhuma', estimated_cost: 0,
    implementation_date: '2027-01-10', presentation_event_id: 'e1',
    created_at: now.toISOString(),
  };
  const items = ric.ricChecklist(idea, [{ idea_id: 'i1', kind: 'apresentacao' }]);
  assert.equal(ric.ricChecklistReady(items), true);
  const missing = ric.ricChecklist({ ...idea, objective: '' }, []);
  assert.equal(missing.find((i) => i.key === 'objetivo').done, false);
  assert.equal(missing.find((i) => i.key === 'material').done, false);
});
check('importação da planilha com prévia e número preservado', () => {
  const rows = ric.parseRicImport([
    ['Nº', 'Título', 'Descrição', 'Data de criação', 'Nome do criador',
      'Cargo', 'Status', 'Desenvolvedor', 'Categoria', 'Impacto', 'Custo'],
    ['42', 'Organizar RIC por categorias', 'Texto', '01/10/2026',
      'Autora Teste', 'Líder', 'Desenvolvimento', 'Dev Teste',
      'Alteração/criação de processo', 'Qualidade, Organizacional',
      'R$ 1.250,50'],
    ['', 'Ideia sem número', '', '26/12/2026', 'Autor Teste', 'Membro',
      'em espera', '', 'Alteração/criação de design/projeto', '', ''],
    ['7', '', '', '', '', '', '', '', '', '', ''],
  ]);
  assert.equal(rows[0].ric_number, 42);
  assert.equal(rows[0].change_type, 'processo');
  assert.deepEqual(rows[0].impact_categories, ['qualidade', 'organizacional']);
  assert.equal(rows[0].estimated_cost, 1250.5);
  assert.equal(rows[0].author_role, 'lider');
  assert.equal(rows[0].status, 'desenvolvimento');
  assert.equal(rows[1].ric_number, null);
  assert.equal(rows[1].change_type, 'design_projeto');
  assert.ok(rows[1].import_key.startsWith('ric-sem-numero:'));
  assert.equal(rows[0].import_key, null);
  assert.ok(rows[2].error);
  assert.equal(ric.ricImportAction(rows[0], new Set([42])), 'atualizar');
  assert.equal(ric.ricImportAction(rows[0], new Set()), 'criar');
  assert.equal(ric.ricImportAction(rows[2], new Set()), 'erro');
  assert.equal(ric.ricImportAction(rows[1], new Set()), 'criar');
  assert.equal(
    ric.ricImportAction(rows[1], new Set(), new Set([rows[1].import_key])),
    'atualizar');
});

console.log(`\n${passed} verificações do RIC passaram.`);
