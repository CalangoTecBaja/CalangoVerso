// Prova a remoção do demo (R2): zera o seed fictício, preserva registro
// real de controle e o que depende dele, sem mutar a entrada.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'remove-demo-'));
prepararModulosPuros(root, tmp);
async function loadTs(rel, out) {
  const src = readFileSync(join(root, rel), 'utf8').replaceAll("from './types'", "from './types.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
  writeFileSync(join(tmp, out), outputText);
  return import(pathToFileURL(join(tmp, out)).href);
}
await loadTs('lib/types.ts', 'types.mjs');
const demo = await loadTs('lib/demo-data.ts', 'demo-data.mjs');
const rd = await loadTs('lib/remove-demo.ts', 'remove-demo.mjs');

const data = demo.buildDemoData();
// Registros reais de controle (sem marca, sem referência a demo)
data.members.push({ id: 'm-real', full_name: 'Pessoa Real', email: 'real@equipe.org', roles: ['membro'], subsystem_ids: [], status: 'ativo' });
data.tasks.push({ id: 't-real', title: 'Tarefa real da equipe', status: 'a_fazer', assignee_ids: ['m-real'] });
const antes = JSON.stringify(data);

const preview = rd.previewDemoRemoval(data);
assert.ok(preview.total > 50, `prévia deveria contar o demo, contou ${preview.total}`);
const { data: limpo, relatorio } = rd.removeDemoData(data);
assert.equal(relatorio.total, preview.total);
assert.equal(JSON.stringify(data), antes, 'entrada não pode ser mutada');
assert.ok(limpo.members.some((m) => m.id === 'm-real'), 'membro real preservado');
assert.ok(limpo.tasks.some((t) => t.id === 't-real'), 'tarefa real preservada');
const restoDemo = JSON.stringify(limpo).includes('[DEMO]') || JSON.stringify(limpo).includes('@demo.');
assert.equal(restoDemo, false, 'não pode restar marca [DEMO] nem e-mail demo');
console.log(`remoção do demo: ${relatorio.total} registros fictícios removidos, controle real preservado, entrada intacta`);
console.log('por coleção:', relatorio.porColecao);
