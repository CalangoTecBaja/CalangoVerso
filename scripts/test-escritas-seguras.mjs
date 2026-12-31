// Escritas seguras (frente cliente/CalangoGPT/mapa): falso sucesso sob
// RLS, reindexação sem apagar antes de inserir, mapa sem segunda
// escrita por snapshot, prévia presa em confirmada sem reexecutar,
// exclusões com confirmação nomeada, prévia não gravada não
// confirmável e limpeza de campo com null explícito.
import assert from 'node:assert/strict';
import { lerFonteExpandida } from './modulos-puros.mjs';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'escritas-seguras-'));
const src = readFileSync(join(root, 'lib/escritas-seguras.ts'), 'utf8');
const { outputText } = ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
writeFileSync(join(tmp, 'escritas-seguras.mjs'), outputText);
const {
  exactlyOneAffected, zeroRowsMessage, runKnowledgeReindex, reindexNote,
  confirmadaState, confirmadaIndeterminadaMessage, CONFIRMADA_LEASE_MS,
  recordMatchesExpected, creationCandidates, resultTargetId,
  subsystemEditPatch, toolStatusPatch, reminderDonePatch,
  recordDisplayName,
} = await import(pathToFileURL(join(tmp, 'escritas-seguras.mjs')).href);

const read = (rel) => lerFonteExpandida(root, rel);
let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const checkAsync = async (name, fn) => {
  await fn(); passed += 1; console.log(`ok - ${name}`);
};

// 1. Exatamente uma linha afetada.
check('zero linhas é erro claro, uma linha é sucesso', () => {
  assert.match(exactlyOneAffected([], 'salvar'), /Nada foi gravado/);
  assert.match(exactlyOneAffected([], 'excluir'), /Nada foi excluído/);
  assert.match(exactlyOneAffected(null, 'salvar'), /Nada foi gravado/);
  assert.match(exactlyOneAffected(undefined, 'excluir'), /Nada foi excluído/);
  assert.equal(exactlyOneAffected([{ id: 'a' }], 'salvar'), null);
  assert.match(exactlyOneAffected([{ id: 'a' }, { id: 'b' }], 'salvar'),
    /mais de um registro/);
  assert.ok(!zeroRowsMessage('salvar').includes('—'));
  assert.ok(!zeroRowsMessage('excluir').includes('—'));
});

check('store exige select id em update, perfil e delete', () => {
  const store = read('lib/store.tsx');
  assert.match(store, /\.from\('profiles'\)\.update\(profilePatch\)\.eq\('id', id\)\.select\('id'\)/);
  assert.match(store, /\.from\(table\)\.update\(clean\)\.eq\('id', id\)\.select\('id'\)/);
  assert.match(store, /\.from\(table\)\.delete\(\)\.eq\('id', id\)\.select\('id'\)/);
  assert.equal((store.match(/exactlyOneAffected/g) ?? []).length >= 4, true);
  // Patch vazio e registro ausente no demo são recusas explícitas,
  // não sucesso com zero linhas.
  assert.match(store, /Nada para salvar: nenhum campo informado/);
  assert.match(store, /Nada para salvar no perfil/);
});

check('escritas diretas conferem linha afetada', () => {
  const actions = read('app/actions.ts');
  assert.match(actions, /exactlyOneAffected\(rows, 'salvar'\)/);
  assert.match(actions, /exactlyOneAffected\(rows, 'excluir'\)/);
  const cad = read('components/modules/modelo-cad.tsx');
  assert.match(cad, /\.update\(\{ unit \}\)[\s\S]{0,80}\.select\('id'\)/);
  assert.match(cad, /exactlyOneAffected\(rows, 'salvar'\)/);
  const tree = read('components/cad/cad-tree-panel.tsx');
  assert.match(tree, /cad_component_links'\)[\s\S]{0,120}\.select\('id'\)/);
  assert.match(tree, /exactlyOneAffected\(rows, 'excluir'\)/);
  const membros = read('components/modules/membros.tsx');
  assert.match(membros, /member_privacy_policy[\s\S]{0,400}\.select\('id'\)/);
});

// 2. Reindexação: inserir antes de apagar.
await checkAsync('reindexação insere todos antes de apagar qualquer um', async () => {
  const order = [];
  const outcome = await runKnowledgeReindex({
    toCreate: ['n1', 'n2'],
    toDeleteIds: ['o1', 'o2'],
    insert: async (c) => { order.push(`insere ${c}`); return true; },
    remove: async (id) => { order.push(`apaga ${id}`); return true; },
  });
  assert.deepEqual(order, ['insere n1', 'insere n2', 'apaga o1', 'apaga o2']);
  assert.deepEqual(outcome, {
    saved: 2, removed: 2, failedCreates: 0, failedDeletes: 0,
    partial: false, deletesSkipped: false,
  });
});

await checkAsync('falha na inserção não apaga nada e declara parcial', async () => {
  const removed = [];
  const outcome = await runKnowledgeReindex({
    toCreate: ['n1', 'n2', 'n3'],
    toDeleteIds: ['o1'],
    insert: async (c) => c !== 'n2',
    remove: async (id) => { removed.push(id); return true; },
  });
  assert.deepEqual(removed, []);
  assert.equal(outcome.saved, 2);
  assert.equal(outcome.failedCreates, 1);
  assert.equal(outcome.partial, true);
  assert.equal(outcome.deletesSkipped, true);
  const note = reindexNote('automatica', outcome, 5, 0);
  assert.match(note, /Parcial/);
  assert.match(note, /nenhum trecho antigo foi removido/);
  assert.ok(!note.includes('—'));
});

await checkAsync('falha na remoção declara duplicado temporário', async () => {
  const outcome = await runKnowledgeReindex({
    toCreate: ['n1'],
    toDeleteIds: ['o1', 'o2'],
    insert: async () => true,
    remove: async (id) => id === 'o1',
  });
  assert.equal(outcome.removed, 1);
  assert.equal(outcome.failedDeletes, 1);
  assert.equal(outcome.partial, true);
  assert.match(reindexNote('manual', outcome, 0, 0), /coexistem com os novos/);
});

check('painel usa o executor seguro, inclusive na automática', () => {
  const panels = read('components/cali/cali-panels.tsx');
  assert.match(panels, /runKnowledgeReindex\(/);
  assert.match(panels, /reindexNote\(origin, outcome/);
  assert.ok(!/for \(const id of plan\.toDeleteIds\)/.test(panels),
    'remoção antes da inserção não pode voltar');
});

// 3. Mapa sem segunda escrita por snapshot.
check('mapa não escreve depends_on_ids e exclusão confere a primeira escrita', () => {
  const mapa = read('components/modules/mapa-dependencias.tsx');
  assert.ok(!/updateRecord\('tasks', successor\.id/.test(mapa));
  assert.match(mapa, /sync_task_dependency_membership/);
  assert.match(mapa, /const ok = await removeRecord\('task_dependencies', edge\.taskDependencyId\);\s*\n\s*if \(!ok\) return;/);
  const store = read('lib/store.tsx');
  assert.match(store, /mirrorDependencyMembership/);
  assert.match(store, /nunca faz a segunda escrita por snapshot/);
});

// 4. Prévia presa em confirmada.
check('confirmada recente aguarda, antiga reconcilia', () => {
  const now = Date.parse('2026-12-25T12:00:00Z');
  assert.equal(confirmadaState(
    new Date(now - 1000).toISOString(), now), 'recente');
  assert.equal(confirmadaState(
    new Date(now - CONFIRMADA_LEASE_MS).toISOString(), now), 'antiga');
  assert.equal(confirmadaState(null, now), 'antiga');
  assert.equal(confirmadaState('data invalida', now), 'antiga');
});

check('evidência de atualização exige todos os campos da prévia', () => {
  assert.equal(recordMatchesExpected(
    { status: 'concluido', priority: 'alta' },
    { status: 'concluido', priority: 'alta', completed_at: 'x' }), true);
  assert.equal(recordMatchesExpected(
    { status: 'concluido' }, { status: 'a_fazer' }), false);
  assert.equal(recordMatchesExpected(
    { completed_by: null }, { completed_by: null }), true);
  assert.equal(recordMatchesExpected(
    { completed_by: null }, { completed_by: 'alguem' }), false);
  assert.equal(recordMatchesExpected(
    { due_at: '2026-12-26T15:00:00.000Z' },
    { due_at: '2026-12-26T15:00:00+00:00' }), true);
  assert.equal(recordMatchesExpected({ title: 'A' }, null), false);
});

check('candidato de criação só depois do claim e com campos exatos', () => {
  const claim = '2026-12-25T12:00:00.000Z';
  const rows = [
    { id: 'antes', title: 'Evento', created_at: '2026-12-25T11:00:00.000Z' },
    { id: 'depois', title: 'Evento', created_at: '2026-12-25T12:00:03.000Z' },
    { id: 'outro', title: 'Outro', created_at: '2026-12-25T12:00:04.000Z' },
  ];
  assert.deepEqual(
    creationCandidates({ title: 'Evento' }, rows, claim).map((r) => r.id),
    ['depois']);
  assert.equal(resultTargetId('{"targetId":"abc"}'), 'abc');
  assert.equal(resultTargetId('{"summary":"x"}'), null);
  assert.equal(resultTargetId('nao json'), null);
  const msg = confirmadaIndeterminadaMessage('/projetos');
  assert.match(msg, /Estado indeterminado/);
  assert.match(msg, /Nada foi reexecutado/);
  assert.match(msg, /manualmente pelo módulo/);
  assert.ok(!msg.includes('—'));
});

check('rota reconcilia sem reexecutar e grava targetId intermediário', () => {
  const route = read('app/api/cali/actions/confirm/route.ts');
  assert.match(route, /stuckConfirmada/);
  assert.match(route, /creationCandidates\(/);
  assert.match(route, /recordMatchesExpected\(/);
  assert.match(route, /resultTargetId\(run\.result\)/);
  assert.match(route, /pendingClose: true/);
  assert.match(route, /indeterminate: true/);
  // Claim, allowlist, hash e permissão continuam no caminho.
  assert.match(route, /parseWritePayload\(run\.tool, rawPayload\)/);
  assert.match(route, /validateConfirmation\(/);
  assert.match(route, /guard\.hasPermission\(def\.permission\)/);
  assert.match(route, /\.eq\('status', 'previa'\)/);
  // L1 (2026-12-31): confirmações aguardando fechamento moram na
  // coluna lateral, aviso curto acima do rodapé com o mesmo detalhe.
  const sidebar = read('components/cali/cali-sidebar.tsx');
  assert.match(sidebar, /Confirmações aguardando fechamento/);
  assert.match(sidebar, /Conferir estado sem reexecutar/);
  assert.match(sidebar, /reconcileStuckRun/);
});

// 5. Exclusões com confirmação nomeada.
check('exclusões imediatas ganharam confirmação nomeando o registro', () => {
  const central = read('components/modules/central.tsx');
  assert.match(central, /Excluir comunicado\?/);
  assert.match(central, /confirmDeleteAnnouncement\.title/);
  assert.match(central, /Excluir evento\?/);
  assert.match(central, /confirmDeleteEvent\.title/);
  assert.ok(!/removeRecord\('announcements', a\.id\)/.test(central));
  assert.ok(!/removeRecord\('events', item\.id\)/.test(central));
  // L1 (2026-12-31): excluir conversa mora no menu da coluna lateral.
  const sidebar = read('components/cali/cali-sidebar.tsx');
  assert.match(sidebar, /Excluir conversa\?/);
  assert.match(sidebar, /confirmDeleteConversation\.title/);
  assert.match(sidebar, /todas\s*\n?\s*as mensagens dela/);
  const panels = read('components/cali/cali-panels.tsx');
  assert.match(panels, /Excluir memória\?/);
  assert.match(panels, /confirmDeleteMemory\.content/);
  // G1: descartar é status restaurável; exclusão definitiva confirma.
  assert.match(panels, /Excluir rascunho definitivo\?/);
  assert.match(panels, /status: 'descartado'/);
  assert.match(panels, /confirmDiscardDraft\.title/);
  const mapa = read('components/modules/mapa-dependencias.tsx');
  assert.match(mapa, /Excluir visualização salva\?/);
  assert.match(mapa, /confirmDeleteView\.name/);
  assert.match(mapa, /que é da equipe: todo mundo perde o acesso/);
  const tree = read('components/cad/cad-tree-panel.tsx');
  assert.match(tree, /Remover associação\?/);
  assert.match(tree, /confirmRemoveLink\.componentName/);
  assert.match(tree, /Só o\s*\n?\s*vínculo apaga/);
  const shared = read('components/modules/shared.tsx');
  assert.match(shared, /recordDisplayName\(/);
  assert.match(shared, /ConfirmDeleteModal/);
});

check('nome do registro para o modal genérico', () => {
  assert.equal(recordDisplayName({ name: 'Chassi' }, 'name'), 'Chassi');
  assert.equal(recordDisplayName({ title: 'Reunião' }), 'Reunião');
  assert.equal(recordDisplayName({ id: 'x' }), null);
  assert.equal(recordDisplayName(null), null);
  assert.equal(recordDisplayName({ name: '   ' }), null);
});

// 6. Prévia não gravada não é confirmável.
check('prévia sem runId não abre confirmação', () => {
  const chat = read('components/cali/cali-chat.tsx');
  const openPreview = chat.slice(chat.indexOf('async function openPreview'));
  const guard = openPreview.indexOf('if (!runId)');
  const setPreview = openPreview.indexOf('setPreview(built)');
  assert.ok(guard >= 0 && setPreview > guard,
    'guarda de runId precisa vir antes de abrir a prévia');
  assert.match(chat, /A prévia não foi gravada, então não pode ser confirmada/);
});

// 7. Limpeza com null explícito.
check('limpar campo manda null explícito', () => {
  assert.deepEqual(subsystemEditPatch({
    name: 'Chassi', description: '', leader_id: '', color: '#FFCC00',
  }), {
    name: 'Chassi', description: null, leader_id: null, color: '#FFCC00',
  });
  assert.deepEqual(subsystemEditPatch({
    name: 'Chassi', description: 'Estrutura', leader_id: 'm1', color: 'x',
  }), {
    name: 'Chassi', description: 'Estrutura', leader_id: 'm1',
    color: undefined,
  });
  assert.deepEqual(toolStatusPatch('disponivel', 'm1'),
    { status: 'disponivel', responsible_id: null });
  assert.deepEqual(toolStatusPatch('em_uso', 'm1'),
    { status: 'em_uso', responsible_id: 'm1' });
  assert.deepEqual(toolStatusPatch('em_uso', undefined),
    { status: 'em_uso', responsible_id: null });
  assert.deepEqual(reminderDonePatch(false, '2026-12-25T12:00:00Z'),
    { is_done: false, done_at: null });
  assert.deepEqual(reminderDonePatch(true, '2026-12-25T12:00:00Z'),
    { is_done: true, done_at: '2026-12-25T12:00:00Z' });
  const engenharia = read('components/modules/engenharia.tsx');
  assert.match(engenharia, /subsystemEditPatch\(form\)/);
  // OR6: troca de situação vive na aba fundida Oficina e ferramentas.
  assert.match(read('components/modules/recursos.tsx'),
    /toolStatusPatch\(status, currentUser\?\.id\)/);
  const colaboracao = read('components/modules/colaboracao.tsx');
  assert.match(colaboracao, /reminderDonePatch\(/);
});

console.log(`\n${passed} verificações de escritas seguras passaram.`);
