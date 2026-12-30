// Cronogramas micro e macro C1 a C5: lógica pura de
// lib/cronogramas.ts e travas de fonte das telas e migrations.
// Uso: npm run test:cronogramas
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'cronogramas-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

const cron = await loadTs('lib/cronogramas.ts', 'cronogramas.mjs');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const now = Date.parse('2026-12-27T12:00:00Z');
const task = (over) => ({
  id: 't', title: 'Tarefa', status: 'a_fazer', priority: 'media',
  assignee_ids: [], is_milestone: false, depends_on_ids: [],
  created_at: '2026-12-01T12:00:00Z', ...over,
});
const project = {
  id: 'p1', name: 'Freios 4x4', subsystem_id: 'sub-freios',
  prototype_id: 'proto-1', status: 'Em andamento',
  starts_at: '2026-12-01', ends_at: '2027-02-01',
  created_at: '2026-12-01T12:00:00Z',
};
const prototype = {
  id: 'proto-1', name: 'CL-04', status: 'Em projeto',
  target_date: '2027-03-01', target_source: 'manual',
  created_at: '2026-12-01T12:00:00Z',
};

check('C1: passos do template viram rascunho sem inventar texto', () => {
  assert.deepEqual(
    cron.parseActionSteps('1. Medir\n- Soldar\n\n* Testar\n'),
    ['Medir', 'Soldar', 'Testar']);
  assert.deepEqual(cron.parseActionSteps(null), []);
  assert.equal(
    cron.ricProjectName({ ric_number: 53, title: 'Oficina' }),
    'RIC nº 53: Oficina');
});

check('micro: progresso ponderado não vira 90% com a difícil aberta', () => {
  const tasks = [
    ...Array.from({ length: 9 }, (_, i) => task({
      id: `f${i}`, project_id: 'p1', status: 'concluido',
      starts_at: '2026-12-01', due_at: '2026-12-01',
    })),
    task({
      id: 'dificil', project_id: 'p1', status: 'em_andamento',
      starts_at: '2026-12-01', due_at: '2027-01-30',
    }),
  ];
  const progress = cron.weightedProgress('p1', tasks);
  assert.equal(progress.done, 9);
  assert.ok(progress.ratio < 0.2, `ratio ${progress.ratio}`);
});

check('micro: barra declara a fonte e buraco sem datas', () => {
  const dated = cron.projectBar(project, [
    task({ id: 'a', project_id: 'p1', starts_at: '2026-12-05', due_at: '2026-12-20' }),
  ]);
  assert.equal(dated.source, 'tarefas');
  assert.equal(dated.start, '2026-12-05');
  const fromProject = cron.projectBar(project, []);
  assert.equal(fromProject.source, 'projeto');
  const undated = cron.projectBar(
    { ...project, starts_at: null, ends_at: null }, []);
  assert.equal(undated.source, 'sem_datas');
  assert.equal(undated.start, null);
});

check('C2: macro monta frentes, marco, saúde e folga dos micros', () => {
  const tasks = [
    task({
      id: 'm1', title: 'Carro montado', project_id: 'p1',
      is_milestone: true, integration_key: 'carro_montado',
      due_at: '2027-02-15', status: 'a_fazer',
    }),
    task({
      id: 'a', project_id: 'p1', status: 'em_andamento',
      starts_at: '2026-12-01', due_at: '2026-12-20',
    }),
  ];
  const macro = cron.macroSummary({
    prototype, projects: [project], tasks, now,
  });
  assert.equal(macro.fronts.length, 1);
  assert.equal(macro.lateFronts, 1);
  assert.equal(macro.nextMilestone.id, 'm1');
  assert.equal(macro.openWorkEnd, '2027-02-15');
  assert.equal(macro.slackDays, 14);
  assert.ok(macro.daysToTarget > 0);
});

check('C2: sugestão de data alvo vem da competição ligada futura', () => {
  const suggestion = cron.suggestedTargetCompetition(
    'proto-1',
    [
      { id: 'c1', name: 'Nacional', starts_at: '2027-03-10', status: 'Planejada', created_at: '' },
      { id: 'c2', name: 'Passada', starts_at: '2026-01-10', status: 'Encerrada', created_at: '' },
    ],
    [
      { id: 'e1', competition_id: 'c1', prototype_id: 'proto-1', status: 'Inscrita', created_at: '' },
      { id: 'e2', competition_id: 'c2', prototype_id: 'proto-1', status: 'Competiu', created_at: '' },
    ],
    now,
  );
  assert.equal(suggestion.id, 'c1');
});

check('C3: linha de base só para frente do macro ou projeto do RIC', () => {
  assert.equal(cron.baselineExpected(project, []), true);
  assert.equal(cron.baselineExpected(
    { id: 'p2', prototype_id: null }, [{ project_id: 'p2' }]), true);
  assert.equal(cron.baselineExpected(
    { id: 'p3', prototype_id: null }, []), false);
});

check('C3: escorregamento contra a foto lê atrasado com dias', () => {
  const tasks = [task({
    id: 'a', project_id: 'p1', due_at: '2027-01-24',
    starts_at: '2026-12-01', status: 'em_andamento',
  })];
  const baseline = {
    id: 'b1', project_id: 'p1', label: 'Plano aprovado',
    approved_at: '2026-12-01T12:00:00Z', created_at: '',
    snapshot: {
      project: { starts_at: '2026-12-01', ends_at: '2027-02-01' },
      tasks: [{
        id: 'a', title: 'Tarefa', starts_at: '2026-12-01',
        due_at: '2027-01-10', is_milestone: false,
      }],
    },
  };
  const status = cron.baselineStatus({
    baseline, project, tasks, now,
  });
  assert.equal(status.reading, 'atrasado');
  assert.equal(status.slipDays, 14);
  assert.equal(status.slippedTasks.length, 1);
  const snapshot = cron.baselineSnapshot(project, tasks);
  assert.equal(snapshot.tasks[0].due_at, '2027-01-24');
});

check('C4: semana do ciclo, compromisso, WIP e capacidade', () => {
  const window = cron.weekWindow(now, 1);
  assert.equal(window.start, '2026-12-21');
  const tasks = [
    task({
      id: 'a', subsystem_id: 'sub-freios', status: 'em_andamento',
      assignee_ids: ['m1'], due_at: '2026-12-28',
      committed_week_start: window.start,
    }),
    task({
      id: 'b', subsystem_id: 'sub-freios', status: 'em_andamento',
      assignee_ids: ['m1'], due_at: '2026-12-29',
      depends_on_ids: ['a'],
    }),
    task({
      id: 'c', subsystem_id: 'sub-freios', status: 'concluido',
      completed_at: '2026-12-26T12:00:00Z',
    }),
  ];
  const week = cron.weekSummary({
    tasks,
    settings: [{ id: 's1', week_start_day: 1, person_wip_limit: 1 }],
    wipLimits: [{ id: 'w1', subsystem_id: 'sub-freios', wip_limit: 1 }],
    now,
  });
  assert.equal(week.committed.length, 1);
  assert.equal(week.blocked.length, 1);
  assert.equal(week.doneThisWeek.length, 1);
  assert.equal(week.wip[0].over, true);
  assert.equal(week.capacity[0].overPersonLimit, true);
});

check('C5: compra atrasada contra necessidade e buraco declarado', () => {
  const late = cron.purchaseRisk({
    id: 'buy1', title: 'Pastilha', estimated_value: 100,
    status: 'aprovada', created_at: '',
    needed_by: '2027-01-10', expected_delivery_at: '2027-01-20',
    project_id: 'p1',
  }, [], [project]);
  assert.equal(late.late, true);
  assert.equal(late.daysLate, 10);
  const undated = cron.purchaseRisk({
    id: 'buy2', title: 'Tubo', estimated_value: 50,
    status: 'solicitada', created_at: '',
  }, [], []);
  assert.equal(undated.late, false);
  assert.equal(undated.undated, true);
  const received = cron.purchaseRisk({
    id: 'buy3', title: 'Feita', estimated_value: 1,
    status: 'recebida', created_at: '',
    needed_by: '2027-01-01', expected_delivery_at: '2027-02-01',
  }, [], []);
  assert.equal(received.late, false);
});

check('telas: macro e semana dentro de Projetos, sem aba nova', () => {
  const projetos = read('components/modules/projetos.tsx');
  assert.match(projetos, /Macro do carro/);
  assert.match(projetos, /SemanaCronograma/);
  assert.match(projetos, /BaselineProjeto/);
  const cronograma = read('components/modules/projetos-cronograma.tsx');
  assert.match(cronograma, /Confirmar data da competição/);
  assert.match(cronograma, /aviso sem trava/);
  // I3: bloco fixo do carro aposentado; folga e frentes moram no
  // cartão do carro do Início, lendo o macro daqui.
  assert.ok(!cronograma.includes('BlocoCarro'));
  const ric = read('components/modules/ric-paineis.tsx');
  assert.match(ric, /Criar projeto da ideia/);
  assert.match(ric, /Sugerir compra do custo estimado/);
  assert.match(ric, /marcar Implementada/);
  const inicio = read('components/modules/inicio-dashboard.tsx');
  assert.ok(!inicio.includes('BlocoCarro'));
  assert.match(inicio, /macroSummary/);
  assert.match(inicio, /Frentes atrasadas/);
  assert.match(inicio, /Folga de/);
});

check('migrations 0060 a 0064 aditivas, na ordem e na baseline', () => {
  const names = [
    '0060_ric_projeto_execucao.sql',
    '0061_macro_prototipo.sql',
    '0062_linha_de_base.sql',
    '0063_cadencia_semanal_wip.sql',
    '0064_compras_datas_automacoes.sql',
  ];
  const baseline = read('supabase/baseline/0000_baseline.sql');
  for (const name of names) {
    const sql = read(`supabase/migrations/${name}`);
    assert.match(sql, /Aditiva e idempotente/);
    assert.ok(baseline.includes(`-- ${name} (anexada a baseline)`), name);
    assert.ok(!/\bdrop table\b/i.test(sql), name);
  }
  assert.match(read('supabase/migrations/0060_ric_projeto_execucao.sql'),
    /create_project_from_idea/);
  assert.match(read('supabase/migrations/0062_linha_de_base.sql'),
    /grant select, insert on public\.project_baselines/);
});

console.log(`\n${passed} verificações de cronogramas verdes.`);
