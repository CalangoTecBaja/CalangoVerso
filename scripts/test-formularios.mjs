// Formulários e pesquisas (ondas 1 a 3), frente de biblioteca
// pura: validação de pergunta e de resposta de cada tipo, resumo
// por pergunta, progresso e faltantes fechando a conta, mínimo da
// pesquisa anônima, quatro modelos de partida em rascunho, demo
// marcado e normalização tolerante. A biblioteca reaproveita
// resolveAudience e signatureSharesScope de lib/assinaturas.ts
// por import, sem cópia.
// Uso: node scripts/test-formularios.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'formularios-test-'));
prepararModulosPuros(root, tmp);

// lib/formularios.ts ainda não está registrada em
// modulos-puros.mjs: o teste transpila o arquivo direto, como
// outras suítes fazem com o módulo sob teste. Os imports dela
// (assinaturas e hierarquia) já vêm de prepararModulosPuros.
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

const formularios = await loadTs('lib/formularios.ts', 'formularios.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const q = (key, type, extra = {}) => ({
  id: `id-${key}`, key, label: `Pergunta ${key}`, type,
  required: true, ...extra,
});
const questions = [
  q('secao_inicio', 'secao', { required: false }),
  q('apoio', 'texto_apoio', { required: false }),
  q('nome_curto', 'texto_curto'),
  q('relato', 'texto_longo', { required: false }),
  q('turno', 'escolha_unica', { options: ['Manhã', 'Tarde', 'Noite'] }),
  q('tamanho', 'lista_suspensa', { options: ['P', 'M', 'G'] }),
  q('dias', 'caixas_selecao', { options: ['Segunda', 'Quarta', 'Sexta'] }),
  q('fim_de_semana', 'sim_nao'),
  q('satisfacao', 'escala', { scale_min: 1, scale_max: 5 }),
  q('horas', 'numero', { min: 0, max: 80 }),
  q('data_inicio', 'data'),
  q('ciencia', 'aceite'),
];
const goodAnswers = {
  nome_curto: 'Pessoa', turno: 'Tarde', tamanho: 'M',
  dias: ['Segunda', 'Sexta'], fim_de_semana: true, satisfacao: 4,
  horas: 12, data_inicio: '2027-01-15', ciencia: true,
};

check('rótulos e respondível: seção e apoio não coletam', () => {
  assert.equal(formularios.QUESTION_TYPE_LABEL.escala, 'Escala linear');
  assert.equal(formularios.QUESTION_TYPE_LABEL.caixas_selecao,
    'Caixas de seleção');
  assert.equal(formularios.FORM_STATUS_LABEL.aberto, 'Aberto');
  assert.equal(formularios.FORM_TEMPLATE_STATUS_LABEL.ativo, 'Ativo');
  assert.equal(formularios.isAnswerable(questions[0]), false);
  assert.equal(formularios.isAnswerable(questions[1]), false);
  assert.equal(formularios.isAnswerable(questions[2]), true);
  assert.equal(formularios.isAnswerable(
    { ...questions[2], archived: true }), false);
  assert.equal(formularios.activeQuestions(
    [...questions, { ...questions[2], id: 'id-velha', key: 'velha', archived: true }],
  ).length, questions.length);
});

check('validação de perguntas: chave, opções, escala e número', () => {
  assert.equal(formularios.validateQuestions(questions), null);
  assert.match(formularios.validateQuestions(
    [q('Nome!', 'texto_curto')]), /Chave de pergunta inválida/);
  assert.match(formularios.validateQuestions(
    [q('a', 'texto_curto'), q('a', 'texto_curto')]), /repetida/);
  assert.match(formularios.validateQuestions(
    [{ ...q('a', 'texto_curto'), label: ' ' }]), /rótulo/);
  assert.match(formularios.validateQuestions(
    [q('a', 'escolha_unica', { options: ['Só uma'] })]),
    /pelo menos duas opções/);
  assert.match(formularios.validateQuestions(
    [q('a', 'caixas_selecao', { options: ['A', 'A'] })]),
    /opção repetida/);
  assert.match(formularios.validateQuestions(
    [q('a', 'escala', { scale_min: 5, scale_max: 5 })]), /escala/);
  assert.match(formularios.validateQuestions(
    [q('a', 'numero', { min: 10, max: 2 })]), /mínimo/);
  assert.match(formularios.validateQuestions(
    [q('a', 'secao', { required: false })]),
    /pelo menos uma pergunta/);
});

check('validação de respostas de cada tipo', () => {
  assert.equal(formularios.validateAnswers(questions, goodAnswers), null);
  const bad = (patch) => formularios.validateAnswers(
    questions, { ...goodAnswers, ...patch });
  assert.match(bad({ nome_curto: ' ' }), /obrigatória/);
  assert.match(bad({ nome_curto: 42 }), /precisa ser texto/);
  assert.match(bad({ turno: 'Madrugada' }), /opção válida/);
  assert.match(bad({ tamanho: 'XG' }), /opção válida/);
  assert.match(bad({ dias: ['Segunda', 'Domingo'] }),
    /só opções válidas/);
  assert.match(bad({ dias: ['Segunda', 'Segunda'] }), /duas vezes/);
  assert.match(bad({ dias: [] }), /obrigatória/);
  assert.match(bad({ fim_de_semana: 'sim' }), /sim ou não/);
  assert.match(bad({ satisfacao: 0 }), /de 1 a 5/);
  assert.match(bad({ satisfacao: 6 }), /de 1 a 5/);
  assert.match(bad({ satisfacao: 3.5 }), /de 1 a 5/);
  assert.match(bad({ horas: 'muitas' }), /precisa ser um número/);
  assert.match(bad({ horas: -1 }), /no mínimo 0/);
  assert.match(bad({ horas: 81 }), /no máximo 80/);
  assert.match(bad({ data_inicio: '15/01/2027' }), /data válida/);
  assert.match(bad({ data_inicio: '2027-02-30' }), /data válida/);
  assert.match(bad({ ciencia: false }), /Marque o aceite/);
  // Opcional vazio passa e pergunta arquivada sai da validação.
  assert.equal(bad({ relato: null }), null);
  assert.equal(formularios.validateAnswers(
    [{ ...questions[2], archived: true }], {}), null,
  'arquivada não cobra resposta nova');
});

check('texto da resposta exibível por tipo', () => {
  const byKey = Object.fromEntries(questions.map((item) => [item.key, item]));
  assert.equal(formularios.answerText(byKey.dias, ['Segunda', 'Sexta']),
    'Segunda, Sexta');
  assert.equal(formularios.answerText(byKey.fim_de_semana, false), 'Não');
  assert.equal(formularios.answerText(byKey.ciencia, true), 'Aceito');
  assert.equal(formularios.answerText(byKey.data_inicio, '2027-01-15'),
    '15/01/2027');
  assert.equal(formularios.answerText(byKey.relato, null), 'Não preenchido');
  assert.equal(formularios.answerText(byKey.satisfacao, 4), '4');
});

const response = (id, answers) => ({
  id, form_id: 'form1', member_id: id, answers,
  submitted_at: '2027-01-10T12:00:00.000Z',
  updated_at: '2027-01-10T12:00:00.000Z',
});
const responses = [
  response('a', { turno: 'Tarde', dias: ['Segunda', 'Sexta'], satisfacao: 5, horas: 10, relato: 'Bom', fim_de_semana: true, ciencia: true }),
  response('b', { turno: 'Tarde', dias: ['Segunda'], satisfacao: 3, horas: 20, relato: 'Regular', fim_de_semana: false, ciencia: true }),
  response('c', { turno: 'Noite', dias: ['Quarta', 'Sexta'], satisfacao: 4, horas: 30, fim_de_semana: true, ciencia: false }),
  response('d', {}),
];
const byKey = Object.fromEntries(questions.map((item) => [item.key, item]));

check('resumo de escolha, caixas, sim ou não e aceite', () => {
  const escolha = formularios.summarizeQuestion(byKey.turno, responses);
  assert.equal(escolha.total, 3);
  assert.deepEqual(escolha.options, [
    { label: 'Manhã', count: 0, percent: 0 },
    { label: 'Tarde', count: 2, percent: 67 },
    { label: 'Noite', count: 1, percent: 33 },
  ]);
  const caixas = formularios.summarizeQuestion(byKey.dias, responses);
  assert.equal(caixas.total, 3);
  assert.deepEqual(caixas.options.map((o) => [o.label, o.count, o.percent]), [
    ['Segunda', 2, 67], ['Quarta', 1, 33], ['Sexta', 2, 67],
  ]);
  const simNao = formularios.summarizeQuestion(
    byKey.fim_de_semana, responses);
  assert.deepEqual(simNao.options.map((o) => o.count), [2, 1]);
  const aceite = formularios.summarizeQuestion(byKey.ciencia, responses);
  assert.deepEqual(aceite.options, [
    { label: 'Aceito', count: 2, percent: 67 },
    { label: 'Não aceito', count: 1, percent: 33 },
  ]);
});

check('resumo de escala, número e texto', () => {
  const escala = formularios.summarizeQuestion(byKey.satisfacao, responses);
  assert.equal(escala.total, 3);
  assert.equal(escala.average, 4);
  assert.deepEqual(escala.options.map((o) => [o.label, o.count]), [
    ['1', 0], ['2', 0], ['3', 1], ['4', 1], ['5', 1],
  ]);
  const numero = formularios.summarizeQuestion(byKey.horas, responses);
  assert.deepEqual(
    [numero.total, numero.average, numero.min, numero.max],
    [3, 20, 10, 30]);
  const texto = formularios.summarizeQuestion(byKey.relato, responses);
  assert.deepEqual(texto, { total: 2, texts: ['Bom', 'Regular'] });
  assert.deepEqual(
    formularios.summarizeQuestion(byKey.secao_inicio, responses),
    { total: 0 });
  const vazio = formularios.summarizeQuestion(byKey.horas, []);
  assert.deepEqual([vazio.total, vazio.average, vazio.min, vazio.max],
    [0, null, null, null]);
});

const form = {
  id: 'form1', title: 'Pesquisa', description: '', status: 'aberto',
  questions, anonymous: false, allow_edit: false,
  release_summary: false, retention_days: 365,
  responsible_id: 'resp', created_by: 'resp', template_id: null,
  deadline_at: '2027-01-12T23:59:00.000Z', closed_at: null,
  created_at: '2027-01-10T12:00:00.000Z',
  updated_at: '2027-01-10T12:00:00.000Z',
};
const audienceRow = (memberId) => ({
  form_id: 'form1', member_id: memberId, added_reason: null,
  last_reminded_on: null, created_at: '2027-01-10T12:00:00.000Z',
});
const mark = (memberId) => ({
  form_id: 'form1', member_id: memberId,
  responded_at: '2027-01-10T13:00:00.000Z',
});

check('progresso e faltantes fechando a conta, pessoa uma vez', () => {
  const audience = ['a', 'b', 'c', 'd', 'a'].map(audienceRow);
  const marks = [mark('a'), mark('b'), mark('fora-do-publico')];
  const progress = formularios.formProgress(form, audience, marks);
  assert.deepEqual(progress,
    { audience: 4, responded: 2, missing: 2, percent: 50 });
  assert.equal(progress.responded + progress.missing, progress.audience);
  assert.deepEqual(formularios.missingMembers(form, audience, marks),
    ['c', 'd']);
  assert.deepEqual(formularios.formProgress(form, [], []),
    { audience: 0, responded: 0, missing: 0, percent: 0 });
});

check('anônima: mínimo de respostas para abrir o resumo', () => {
  assert.equal(formularios.ANON_MIN_RESPONSES, 5);
  const anonima = { ...form, anonymous: true };
  assert.equal(formularios.anonSummaryAvailable(anonima, 4), false);
  assert.equal(formularios.anonSummaryAvailable(anonima, 5), true);
  assert.equal(formularios.anonSummaryAvailable(
    anonima, responses), false);
  assert.equal(formularios.anonSummaryAvailable(form, 1), true);
});

check('prazo e vencendo para a faixa Precisa de você', () => {
  const now = new Date('2027-01-10T12:00:00.000Z');
  assert.equal(formularios.deadlineStateForm(form, now), 'no_prazo');
  assert.equal(formularios.deadlineStateForm(
    { ...form, deadline_at: '2027-01-10T23:59:00-03:00' }, now),
    'vence_hoje');
  assert.equal(formularios.deadlineStateForm(
    { ...form, deadline_at: '2027-01-09T12:00:00.000Z' }, now),
    'atrasado');
  assert.equal(formularios.deadlineStateForm(
    { ...form, deadline_at: null }, now), 'sem_prazo');
  assert.equal(formularios.deadlineStateForm(
    { ...form, status: 'fechado' }, now), 'encerrado');
  const audience = [audienceRow('a'), audienceRow('b')];
  assert.equal(formularios.dueSoonForms(
    [form], audience, [], 'a', now), 1);
  assert.equal(formularios.dueSoonForms(
    [form], audience, [mark('a')], 'a', now), 0, 'já respondeu');
  assert.equal(formularios.dueSoonForms(
    [{ ...form, deadline_at: '2027-01-20T12:00:00.000Z' }],
    audience, [], 'a', now), 0, 'longe do prazo');
  assert.equal(formularios.dueSoonForms(
    [{ ...form, deadline_at: '2027-01-08T12:00:00.000Z' }],
    audience, [], 'a', now), 1, 'atrasado conta');
  assert.equal(formularios.dueSoonForms(
    [form], audience, [], 'fora', now), 0, 'fora do público');
  assert.equal(formularios.retentionLabelForm(365), 'guarda de 1 ano');
  assert.equal(formularios.retentionLabelForm(null),
    'sem retenção declarada');
});

check('público e cerca reaproveitados das assinaturas por import', () => {
  const members = [
    { id: 'a', status: 'ativo', roles: ['membro'], subsystem_ids: ['s1'] },
    { id: 'b', status: 'arquivado', roles: ['membro'], subsystem_ids: ['s1'] },
  ];
  assert.deepEqual(
    formularios.resolveAudience('subsistema', 's1', members), ['a']);
  assert.equal(typeof formularios.signatureSharesScope, 'function');
  const fonte = readFileSync(join(root, 'lib/formularios.ts'), 'utf8');
  assert.ok(fonte.includes("from './assinaturas'"));
  assert.ok(!fonte.includes('—'), 'sem travessão na biblioteca');
});

check('quatro modelos de partida em rascunho e válidos', () => {
  const starters = formularios.starterFormTemplates();
  assert.equal(starters.length, 4);
  assert.deepEqual(starters.map((t) => t.title), [
    'Disponibilidade de horários',
    'Tamanho de camisa e uniforme',
    'Avaliação de treinamento',
    'Feedback de competição',
  ]);
  for (const starter of starters) {
    assert.equal(starter.status, 'rascunho', starter.title);
    assert.equal(starter.release_summary, false, starter.title);
    assert.equal(formularios.validateQuestions(starter.questions), null,
      starter.title);
    assert.ok(starter.description.includes('revise'), starter.title);
    assert.ok(!starter.description.includes('—'), 'sem travessão');
  }
  assert.equal(starters[0].allow_edit, true, 'disponibilidade muda');
  assert.equal(starters[2].anonymous, true, 'avaliação anônima');
  assert.equal(starters[3].anonymous, true, 'feedback anônimo');
});

check('demo marcado: aberto para responder, meu com respostas, modelo', () => {
  const seed = formularios.formulariosDemoSeed('eu', ['a', 'b', 'c']);
  assert.equal(seed.templates.length, 1);
  assert.equal(seed.forms.length, 2);
  for (const item of [...seed.templates, ...seed.forms]) {
    assert.ok(item.title.startsWith('[DEMO]'), item.title);
    assert.equal(formularios.validateQuestions(item.questions), null,
      item.title);
  }
  const aberto = seed.forms.find((f) => f.id === 'demo-formulario-aberto');
  const meu = seed.forms.find((f) => f.id === 'demo-formulario-meu');
  assert.equal(aberto.status, 'aberto');
  assert.ok(seed.audience.some(
    (row) => row.form_id === aberto.id && row.member_id === 'eu'));
  assert.ok(!seed.marks.some(
    (row) => row.form_id === aberto.id && row.member_id === 'eu'),
    'aberto ainda sem a minha resposta');
  assert.equal(meu.created_by, 'eu');
  assert.ok(seed.responses.length >= 2);
  assert.ok(seed.responses.every((r) => r.form_id === meu.id));
  for (const item of seed.responses) {
    assert.equal(formularios.validateAnswers(meu.questions, item.answers),
      null);
  }
  const progress = formularios.formProgress(
    meu, seed.audience, seed.marks);
  assert.equal(progress.responded + progress.missing, progress.audience);
  assert.ok(progress.missing >= 1, 'demo mostra faltante');
  assert.equal(formularios.FORMULARIOS_DEMO_KEY,
    'calangoverso-formularios-demo-v1');
  assert.deepEqual(formularios.emptyFormulariosState(), {
    templates: [], forms: [], audience: [], responses: [], marks: [],
    drafts: [],
  });
});

check('normalize tolerante a linha estranha ou incompleta', () => {
  const question = formularios.normalizeQuestion({
    key: 'turno', label: 'Turno', type: 'escolha_unica',
    required: true, options: ['Manhã', 7, ''],
  });
  assert.equal(question.id, 'turno');
  assert.deepEqual(question.options, ['Manhã', '7']);
  assert.equal(formularios.normalizeQuestion(null).type, 'texto_curto');
  assert.deepEqual(formularios.normalizeQuestions('nada'), []);
  assert.equal(formularios.normalizeQuestions(
    [{ key: 'a' }, { label: 'sem chave' }, null]).length, 1);

  const template = formularios.normalizeTemplate({ id: 't1' });
  assert.equal(template.status, 'rascunho');
  assert.deepEqual(template.questions, []);
  assert.equal(template.retention_days, null);

  const normalizedForm = formularios.normalizeForm({
    id: 'f1', title: 'Pesquisa', status: 'aberto', anonymous: true,
    questions: [{ key: 'a', label: 'A', type: 'sim_nao' }],
    created_by: 'resp',
  });
  assert.equal(normalizedForm.status, 'aberto');
  assert.equal(normalizedForm.responsible_id, 'resp');
  assert.equal(normalizedForm.deadline_at, null);
  assert.equal(normalizedForm.questions.length, 1);
  assert.equal(formularios.normalizeForm({ status: 'estranho' }).status,
    'rascunho');

  const anonResponse = formularios.normalizeResponse({
    id: 'r1', form_id: 'f1',
    answers: { a: true, b: ['x', 2], c: { aninhado: true } },
  });
  assert.equal(anonResponse.member_id, null, 'anônima sem vínculo');
  assert.deepEqual(anonResponse.answers, { a: true, b: ['x'] });

  const audience = formularios.normalizeAudience(
    { form_id: 'f1', member_id: 'a' });
  assert.equal(audience.last_reminded_on, null);
  const normalizedMark = formularios.normalizeMark(
    { form_id: 'f1', member_id: 'a', created_at: '2027-01-10T12:00:00Z' });
  assert.equal(normalizedMark.responded_at, '2027-01-10T12:00:00Z');
  const draft = formularios.normalizeDraft(
    { form_id: 'f1', member_id: 'a', answers: { turno: 'Tarde' } });
  assert.deepEqual(draft.answers, { turno: 'Tarde' });
});

check('pergunta nova com id e chave únicos por tipo', () => {
  const a = formularios.newQuestion('escolha_unica');
  const b = formularios.newQuestion('escolha_unica');
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.key, b.key);
  assert.deepEqual(a.options, ['Opção 1', 'Opção 2']);
  const escala = formularios.newQuestion('escala');
  assert.deepEqual([escala.scale_min, escala.scale_max], [1, 5]);
  assert.equal(formularios.validateQuestions([a, b, escala]), null);
});

check('consulta do cliente só usa coluna que a migration criou', () => {
  const migration = readFileSync(
    join(root, 'supabase/migrations/0085_formularios_pesquisas.sql'),
    'utf8');
  const columns = {};
  for (const match of migration.matchAll(
    /create table if not exists public\.(form_\w+) \(([\s\S]*?)\n\);/g)) {
    columns[match[1]] = new Set(
      [...match[2].matchAll(/^ {2}(\w+) /gm)].map((m) => m[1]));
  }
  assert.ok(Object.keys(columns).length >= 7, 'tabelas da 0085 lidas');
  const sources = [
    'components/modules/formularios.tsx',
    'components/modules/inicio-dashboard.tsx',
    'components/global-search.tsx',
  ];
  for (const rel of sources) {
    const source = readFileSync(join(root, rel), 'utf8');
    for (const chain of source.matchAll(
      /\.from\('(form_\w+)'\)((?:(?!\.from\(|;)[\s\S])*)/g)) {
      const table = chain[1];
      assert.ok(columns[table], `${rel}: tabela ${table} existe`);
      const used = [];
      for (const call of chain[2].matchAll(
        /\.(?:order|eq|in)\('(\w+)'/g)) used.push(call[1]);
      for (const call of chain[2].matchAll(/\.select\('([^']+)'\)/g)) {
        if (call[1] !== '*') {
          used.push(...call[1].split(',').map((c) => c.trim()));
        }
      }
      for (const column of used) {
        assert.ok(columns[table].has(column),
          `${rel}: ${table}.${column} existe na migration`);
      }
    }
  }
});

console.log(`test-formularios: ${passed} verificações ok`);
