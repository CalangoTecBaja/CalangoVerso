// Exercita a lógica pura da aba Projetos P1+P2 (lib/projects.ts +
// lib/schedule.ts), o seed demo e a migration 0009 — sem navegador e sem
// Supabase. Uso: npm run test:projects
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import {
  lerFonteExpandida, prepararModulosPuros,
} from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'projects-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replaceAll("from './schedule'", "from './schedule.mjs'")
    .replaceAll("from './types'", "from './types.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/schedule.ts', 'schedule.mjs');
const proj = await loadTs('lib/projects.ts', 'projects.mjs');
const demo = await loadTs('lib/demo-data.ts', 'demo-data.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const now = new Date('2026-12-23T12:00:00Z').getTime();
const day = 86400000;
const iso = (offset) => new Date(now + offset * day).toISOString();
const task = (over) => ({
  id: 't', title: 'Tarefa', status: 'a_fazer', priority: 'media',
  assignee_ids: [], is_milestone: false, depends_on_ids: [],
  created_at: iso(-10), ...over,
});
const projects = [
  { id: 'p1', name: 'Chassi', subsystem_id: 'sub-est', prototype_id: 'proto-4x4', status: 'Em andamento', created_at: iso(-30) },
  { id: 'p2', name: 'Gestão', subsystem_id: 'sub-ges', status: 'Em andamento', created_at: iso(-30) },
];
const tasks = [
  task({ id: 'a', title: 'Soldagem do chassi', description: 'Gabarito e esquadro', project_id: 'p1', subsystem_id: 'sub-est', status: 'em_andamento', priority: 'alta', assignee_ids: ['m1'], due_at: iso(2) }),
  task({ id: 'b', title: 'Comprar tubos', project_id: 'p1', subsystem_id: 'sub-est', priority: 'critica', due_at: iso(-1) }),
  task({ id: 'c', title: 'Apresentação patrocinador', project_id: 'p2', subsystem_id: 'sub-ges', priority: 'baixa', assignee_ids: ['m2'], due_at: iso(5) }),
  task({ id: 'd', title: 'Tarefa solta sem projeto', subsystem_id: 'sub-ele', priority: 'media', assignee_ids: ['m1'], due_at: iso(1), depends_on_ids: ['a'] }),
  task({ id: 'e', title: 'Inventário feito', status: 'concluido', priority: 'media', assignee_ids: ['m1'], due_at: iso(-3), completed_at: iso(-3), completed_by: 'm1' }),
];
const F = (over = {}) => ({ ...proj.EMPTY_TASK_FILTERS, ...over });
const ids = (list) => list.map((t) => t.id);

// --- Busca e filtros combináveis -------------------------------------------
check('busca por título e descrição, sem acento', () => {
  assert.deepEqual(ids(proj.filterTasks(tasks, F({ q: 'soldagem' }), { projects, now })), ['a']);
  assert.deepEqual(ids(proj.filterTasks(tasks, F({ q: 'ESQUADRO' }), { projects, now })), ['a']);
  assert.deepEqual(ids(proj.filterTasks(tasks, F({ q: 'apresentacao' }), { projects, now })), ['c']);
});
check('filtros combinam (subsistema+responsável+prioridade+projeto+status)', () => {
  assert.deepEqual(ids(proj.filterTasks(tasks,
    F({ subsystemId: 'sub-est', assigneeId: 'm1' }), { projects, now })), ['a']);
  assert.deepEqual(ids(proj.filterTasks(tasks,
    F({ priority: 'critica', projectId: 'p1', status: 'a_fazer' }), { projects, now })), ['b']);
  assert.deepEqual(ids(proj.filterTasks(tasks,
    F({ status: 'concluido' }), { projects, now })), ['e']);
});
check('só atrasadas / bloqueadas / sem responsável', () => {
  assert.deepEqual(ids(proj.filterTasks(tasks, F({ onlyOverdue: true }), { projects, now })), ['b']);
  assert.deepEqual(ids(proj.filterTasks(tasks, F({ onlyBlocked: true }), { projects, now })), ['d']);
  assert.deepEqual(ids(proj.filterTasks(tasks, F({ onlyUnassigned: true }), { projects, now })), ['b']);
});
check('filtro abertas não inclui concluídas, inclusive pela URL', () => {
  const filters = proj.parseTaskFilters(new URLSearchParams('status=abertas&visao=lista'));
  assert.equal(filters.status, 'abertas');
  assert.equal(proj.serializeTaskFilters(filters), 'status=abertas&visao=lista');
  assert.deepEqual(ids(proj.filterTasks(tasks, filters, { projects, now })), ['a', 'b', 'c', 'd']);
});
check('bloqueio manual e dependências seguem a mesma definição no filtro e progresso', () => {
  const sample = [
    ...tasks,
    task({ id: 'manual', project_id: 'p1', status: 'bloqueado' }),
    task({ id: 'done-dep', project_id: 'p1', status: 'concluido', depends_on_ids: ['a'] }),
  ];
  assert.deepEqual(ids(proj.filterTasks(sample, F({ onlyBlocked: true }), { projects, now })), ['d', 'manual']);
  assert.equal(proj.projectProgress('p1', sample, now).blocked, 1);
});
check('filtro pessoal da URL aceita somente os valores conhecidos', () => {
  for (const value of ['abertas', 'andamento', 'atraso', 'bloqueadas', 'semana', 'concluidas']) {
    assert.equal(proj.parseMyTaskFilter(value), value);
  }
  assert.equal(proj.parseMyTaskFilter('invalido'), 'abertas');
  assert.equal(proj.parseMyTaskFilter(null), 'abertas');
  assert.equal(proj.normalizeText('  Desenho TÉCNICO  '), 'desenho tecnico');
  assert.equal(proj.normalizeText('Regulamento Administrativo e Técnico').includes(proj.normalizeText('tecnico')), true);
});
check('filtro de protótipo é estrito: sem projeto fica fora', () => {
  const filtered = proj.filterTasks(tasks, F(), { projects, selectedPrototypeId: 'proto-4x4', now });
  assert.deepEqual(ids(filtered).sort(), ['a', 'b']);
  const all = proj.filterTasks(tasks, F(), { projects, selectedPrototypeId: null, now });
  assert.equal(all.length, tasks.length);
});
check('ordenação por prazo (sem prazo por último) e por prioridade', () => {
  const sample = [
    task({ id: 'x', priority: 'baixa', due_at: iso(1) }),
    task({ id: 'y', priority: 'critica' }),
    task({ id: 'z', priority: 'alta', due_at: iso(-1) }),
  ];
  assert.deepEqual(ids(proj.sortTasks(sample, 'prazo')), ['z', 'x', 'y']);
  assert.deepEqual(ids(proj.sortTasks(sample, 'prioridade')), ['y', 'z', 'x']);
});
check('filtros na URL: parse/serialize roundtrip e inválido cai no padrão', () => {
  const filters = F({
    q: 'solda', subsystemId: 'sub-est', assigneeId: 'm1', priority: 'alta',
    projectId: 'p1', status: 'em_andamento', onlyOverdue: true,
    onlyBlocked: true, onlyUnassigned: true, sort: 'prioridade',
    view: 'gantt', showArchivedProjects: true,
  });
  const parsed = proj.parseTaskFilters(new URLSearchParams(proj.serializeTaskFilters(filters)));
  assert.deepEqual(parsed, filters);
  assert.equal(proj.serializeTaskFilters(proj.EMPTY_TASK_FILTERS), '');
  const invalid = proj.parseTaskFilters(new URLSearchParams('prioridade=urgente&status=x&visao=y&ordem=z'));
  assert.deepEqual(
    [invalid.priority, invalid.status, invalid.view, invalid.sort],
    ['', '', 'kanban', 'prazo']);
  assert.equal(proj.hasActiveTaskFilters(F()), false);
  assert.equal(proj.hasActiveTaskFilters(F({ onlyBlocked: true })), true);
});

check('query da aba preserva aba e parâmetro alheio, sem laço de navegação', () => {
  // Regressão da rolagem que voltava sozinha: sincronizar só filtros
  // apagava ?aba=projetos, a casca do hub recolocava e os dois efeitos
  // alternavam a URL sem parar. A query completa é ponto fixo.
  const filters = F({ status: 'abertas', view: 'lista' });
  let query = 'aba=projetos';
  let replaces = 0;
  for (let cycle = 0; cycle < 20; cycle += 1) {
    const next = proj.projectTabQuery(new URLSearchParams(query), filters, null);
    if (next !== query) { query = next; replaces += 1; }
    const params = new URLSearchParams(query);
    if (!params.get('aba')) { params.set('aba', 'projetos'); query = params.toString(); replaces += 1; }
  }
  assert.equal(replaces, 1);
  assert.equal(query, 'aba=projetos&status=abertas&visao=lista');
  // Sem filtro, a aba sozinha já é ponto fixo: zero navegação.
  assert.equal(
    proj.projectTabQuery(new URLSearchParams('aba=projetos'), F(), null),
    'aba=projetos');
  // Parâmetro alheio sobrevive e filtro velho sai.
  assert.equal(
    proj.projectTabQuery(
      new URLSearchParams('origem=atalho&aba=projetos&q=velho'), F(), 't1'),
    'origem=atalho&aba=projetos&tarefa=t1');
});

// --- Validação e conclusão auditável ---------------------------------------
check('validação início ≤ prazo e marco exige data', () => {
  assert.equal(proj.validateTaskDates({ startsAt: '2026-12-20', dueAt: '2026-12-23' }), null);
  assert.match(proj.validateTaskDates({ startsAt: '2026-12-24', dueAt: '2026-12-23' }), /início/);
  assert.match(proj.validateTaskDates({ isMilestone: true }), /Marco/);
  assert.equal(proj.validateTaskDates({}), null);
  assert.match(proj.validateProjectDates({ startsAt: '2027-01-02', endsAt: '2027-01-01' }), /início/);
});
check('concluir grava quando/quem; reabrir limpa com null explícito', () => {
  const done = proj.taskStatusPatch('concluido', 'm1', '2026-12-23T12:00:00Z');
  assert.deepEqual(done, {
    status: 'concluido', completed_at: '2026-12-23T12:00:00Z', completed_by: 'm1',
  });
  const reopened = proj.taskStatusPatch('em_andamento', 'm1');
  assert.equal(Object.hasOwn(reopened, 'completed_at'), true);
  assert.equal(reopened.completed_at, null);
  assert.equal(reopened.completed_by, null);
});
check('avançar/voltar status (mobile) respeita as pontas', () => {
  assert.equal(proj.adjacentTaskStatus('a_fazer', 1), 'em_andamento');
  assert.equal(proj.adjacentTaskStatus('a_fazer', -1), 'backlog');
  assert.equal(proj.adjacentTaskStatus('backlog', -1), null);
  assert.equal(proj.adjacentTaskStatus('concluido', 1), null);
});

// --- Seletores com busca ----------------------------------------------------
check('dependências: abertas do mesmo projeto/subsistema primeiro, sem ciclo', () => {
  const pool = [
    task({ id: 'self', project_id: 'p1', subsystem_id: 'sub-est', depends_on_ids: [] }),
    task({ id: 'done-same', project_id: 'p1', status: 'concluido' }),
    task({ id: 'open-other', subsystem_id: 'sub-ele' }),
    task({ id: 'open-sub', title: 'Aberta do subsistema', subsystem_id: 'sub-est' }),
    task({ id: 'open-proj', project_id: 'p1', subsystem_id: 'sub-fre' }),
    task({ id: 'cycle', depends_on_ids: ['self'] }),
  ];
  const candidates = proj.dependencyCandidates(pool, {
    editingTaskId: 'self', projectId: 'p1', subsystemId: 'sub-est',
  });
  assert.deepEqual(ids(candidates), ['open-proj', 'open-sub', 'open-other', 'done-same']);
  assert.deepEqual(ids(proj.dependencyCandidates(pool, {
    editingTaskId: 'self', query: 'subsistema',
  })), ['open-sub']);
});
check('busca de responsáveis só lista ativos', () => {
  const members = [
    { id: 'm1', full_name: 'Ana Soldadora', email: 'ana@x', status: 'ativo', roles: ['membro'], subsystem_ids: [], created_at: iso(-1) },
    { id: 'm2', full_name: 'Ana Arquivada', email: 'ana2@x', status: 'arquivado', roles: [], subsystem_ids: [], created_at: iso(-1) },
  ];
  assert.deepEqual(proj.searchMembers(members, 'ana').map((m) => m.id), ['m1']);
  assert.deepEqual(proj.searchMembers(members, 'soldadora').map((m) => m.id), ['m1']);
});

// --- Permissões (espelho da RLS) -------------------------------------------
check('editar: tasks.manage ou responsável; comentar: membro ativo com cargo', () => {
  const t = task({ assignee_ids: ['m1'] });
  assert.equal(proj.canEditTask(t, 'm1', false), true);
  assert.equal(proj.canEditTask(t, 'm2', false), false);
  assert.equal(proj.canEditTask(t, 'm2', true), true);
  assert.equal(proj.canEditTask(t, null, true), false);
  assert.equal(proj.canCommentOnTask({ status: 'ativo', roles: ['trainee'] }), true);
  assert.equal(proj.canCommentOnTask({ status: 'ativo', roles: [] }), false);
  assert.equal(proj.canCommentOnTask({ status: 'pendente', roles: ['membro'] }), false);
  assert.equal(proj.canCommentOnTask(null), false);
  assert.equal(proj.canDeleteComment({ author_id: 'm1' }, 'm1', false), true);
  assert.equal(proj.canDeleteComment({ author_id: 'm1' }, 'm2', false), false);
  assert.equal(proj.canDeleteComment({ author_id: 'm1' }, 'm2', true), true);
});

// --- Checklist e links ------------------------------------------------------
check('checklist x/y e toggle com null explícito ao desmarcar', () => {
  const items = [
    { id: 'i1', task_id: 'a', title: 'Um', is_done: true, sort_order: 0, created_at: iso(-1) },
    { id: 'i2', task_id: 'a', title: 'Dois', is_done: false, sort_order: 1, created_at: iso(-1) },
  ];
  assert.deepEqual(proj.checklistProgress(items), { done: 1, total: 2, ratio: 0.5 });
  assert.deepEqual(proj.checklistProgress([]), { done: 0, total: 0, ratio: 0 });
  const marked = proj.checklistTogglePatch(items[1], 'm1', '2026-12-23T12:00:00Z');
  assert.deepEqual(marked, { is_done: true, done_at: '2026-12-23T12:00:00Z', done_by: 'm1' });
  const unmarked = proj.checklistTogglePatch(items[0], 'm1');
  assert.equal(unmarked.done_at, null);
  assert.equal(unmarked.done_by, null);
});
check('link de evidência exige rótulo e URL http(s)', () => {
  assert.equal(proj.validateEvidenceLink('Foto', 'https://example.com/foto'), null);
  assert.match(proj.validateEvidenceLink('', 'https://example.com'), /rótulo/);
  assert.match(proj.validateEvidenceLink('Foto', 'example.com'), /URL/);
  assert.match(proj.validateEvidenceLink('Foto', 'javascript:alert(1)'), /http/);
});

// --- Projeto derivado -------------------------------------------------------
check('progresso e status do projeto derivados; pausa/arquivo manuais vencem', () => {
  const progress = proj.projectProgress('p1', tasks, now);
  assert.deepEqual(
    [progress.total, progress.done, progress.open, progress.overdue],
    [2, 0, 2, 1]);
  assert.equal(proj.derivedProjectStatus(projects[0], tasks).status, 'Em andamento');
  assert.deepEqual(
    proj.derivedProjectStatus({ ...projects[0], status: 'Pausado' }, tasks),
    { status: 'Pausado', manual: true });
  assert.deepEqual(
    proj.derivedProjectStatus({ ...projects[0], status: 'Arquivado' }, tasks),
    { status: 'Arquivado', manual: true });
  const doneTasks = [task({ id: 'k', project_id: 'p9', status: 'concluido' })];
  assert.equal(proj.derivedProjectStatus(
    { id: 'p9', status: 'Planejado' }, doneTasks).status, 'Concluído');
  assert.equal(proj.derivedProjectStatus(
    { id: 'p9', status: 'Em andamento' }, []).status, 'Sem tarefas');
  const planned = [task({ id: 'k', project_id: 'p9', status: 'backlog' })];
  assert.equal(proj.derivedProjectStatus(
    { id: 'p9', status: 'Concluído' }, planned).status, 'Planejado');
});
check('próximo marco/prazo e compras ligadas com total sem rejeitadas', () => {
  const withMilestone = [
    ...tasks,
    task({ id: 'marco', title: 'Marco chassi', project_id: 'p1', is_milestone: true, due_at: iso(9) }),
  ];
  const deadline = proj.nextProjectDeadline(
    { ...projects[0], ends_at: iso(30) }, withMilestone, now);
  assert.deepEqual([deadline.kind, deadline.title], ['marco', 'Marco chassi']);
  const purchases = [
    { id: 'c1', title: 'Tubos', project_id: 'p1', estimated_value: 1800, status: 'em_cotacao', created_at: iso(-1) },
    { id: 'c2', title: 'Recusada', project_id: 'p1', estimated_value: 500, status: 'rejeitada', created_at: iso(-1) },
    { id: 'c3', title: 'Outra', project_id: 'p2', estimated_value: 100, status: 'solicitada', created_at: iso(-1) },
  ];
  const linked = proj.projectPurchases('p1', purchases);
  assert.equal(linked.items.length, 2);
  assert.equal(linked.total, 1800);
  const docs = [
    { id: 'd1', title: 'Relatório', doc_type: 'Relatório', project_id: 'p1', version: 'v1', status: 'Aprovado', created_at: iso(-1) },
    { id: 'd2', title: 'Outro', doc_type: 'Ata', version: 'v1', status: 'Rascunho', created_at: iso(-1) },
  ];
  assert.deepEqual(proj.projectDocuments('p1', docs).map((d) => d.id), ['d1']);
});

// --- Seed demo --------------------------------------------------------------
check('seed [DEMO]: comentários/checklist/link/histórico e vínculos de projeto', () => {
  const data = demo.buildDemoData();
  assert.ok(data.task_comments.filter((c) => c.task_id === 't-1').length >= 2);
  const checklist = data.task_checklist_items.filter((i) => i.task_id === 't-1');
  assert.deepEqual(
    [proj.checklistProgress(checklist).done, checklist.length], [2, 4]);
  assert.ok(data.task_links.some((l) => l.task_id === 't-1'));
  assert.ok(data.task_history.some((h) => h.task_id === 't-1'));
  assert.ok(data.tasks.filter((t) => t.status === 'concluido')
    .every((t) => t.completed_at && t.completed_by));
  assert.ok(data.purchase_requests.some((p) => p.project_id === 'proj-chassi'));
  assert.ok(data.documents.some((d) => d.project_id === 'proj-freio'));
  assert.equal(
    proj.derivedProjectStatus(
      data.projects.find((p) => p.id === 'proj-chassi'), data.tasks).status,
    'Em andamento');
});

// --- Migration 0009 e fiação da UI (checagem de fonte) ----------------------
check('migration 0009: tabelas, trigger de conclusão/histórico e RLS', () => {
  const sql = readFileSync(join(root, 'supabase/migrations/0009_projetos_p1_p2.sql'), 'utf8');
  for (const needle of [
    'completed_by', 'guard_task_completion', 'archived_at',
    'purchase_requests', 'project_id', 'task_checklist_items', 'task_links',
    'task_history', 'can_write_task', 'auth.uid() is not null',
    'log_task_history', 'log_task_child_history',
  ]) {
    assert.ok(sql.includes(needle), `0009 sem ${needle}`);
  }
  // Histórico sem insert direto do cliente: só policy de select.
  assert.ok(!/create policy task_history_(insert|update|delete)/.test(sql));
  assert.ok(/create policy task_history_select/.test(sql));
});
check('UI: criar da coluna nasce nela, + Nova no rodapé, detalhe ao clicar', () => {
  const ui = lerFonteExpandida(root, 'components/modules/projetos.tsx');
  assert.ok(ui.includes('actions.openNewTask(status)'));
  assert.ok(ui.includes('initialStatus: status'));
  assert.ok(ui.includes('> Nova'));
  assert.ok(ui.includes('TaskDetailModal'));
  assert.ok(ui.includes('serializeTaskFilters'));
  const store = lerFonteExpandida(root, 'lib/store.tsx');
  assert.ok(store.includes('task_comments'));
  assert.ok(store.includes('demoHistoryEvents'));
});

console.log(`\n${passed} testes de Projetos passaram.`);
