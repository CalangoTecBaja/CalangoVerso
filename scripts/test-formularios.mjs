// Formulários e pesquisas (ondas 1 a 3, M1, M2, M4, M3, M5 e
// P1 a P4 de público com grupos e janelas),
// biblioteca pura: validação de pergunta e de resposta de cada
// tipo, resumo por pergunta, progresso e faltantes fechando a
// conta, mínimo da pesquisa anônima, seis modelos de partida em
// rascunho, conferência com gabarito, ponto, média e mais
// erradas, demo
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

const adaptadores = await loadTs('lib/formularios-adaptadores.ts', 'formularios-adaptadores.mjs');
const campos = await loadTs('lib/documentos-campos.ts', 'documentos-campos.mjs');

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
  assert.deepEqual(progress, {
    audience: 4, total: 4, released: 4, waiting: 0, removed: 0,
    responded: 2, missing: 2, percent: 50, percent_total: 50,
  });
  assert.equal(progress.responded + progress.missing,
    progress.released);
  assert.deepEqual(formularios.missingMembers(form, audience, marks),
    ['c', 'd']);
  assert.deepEqual(formularios.formProgress(form, [], []), {
    audience: 0, total: 0, released: 0, waiting: 0, removed: 0,
    responded: 0, missing: 0, percent: 0, percent_total: 0,
  });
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
    audience, [], 'a', now), 0,
  'janela já encerrada não cobra quem não pode responder');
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

check('imagem em pergunta e bloco de imagem (0092)', () => {
  const dono = '11111111-1111-1111-1111-111111111111';
  const arquivo = '22222222-2222-2222-2222-222222222222';
  const caminho = `${dono}/${arquivo}.webp`;
  const comImagem = [
    { id: 'q1', key: 'q1', label: 'Qual peça é esta?',
      type: 'texto_curto', required: true,
      image_path: caminho, image_alt: 'Pinça de freio dianteira' },
    { id: 'b1', key: 'b1', label: 'Esquema da oficina',
      type: 'imagem', required: true, image_path: caminho },
    { id: 'b2', key: 'b2', label: '', type: 'imagem',
      required: false, image_path: caminho },
  ];
  assert.equal(formularios.validateQuestions(comImagem), null);
  assert.equal(formularios.isAnswerable(comImagem[0]), true);
  assert.equal(formularios.isAnswerable(comImagem[1]), false);
  assert.equal(formularios.isFormBlock(comImagem[1]), true);
  assert.deepEqual(
    formularios.summarizeQuestion(comImagem[1], []), { total: 0 });
  // Bloco sem imagem, caminho inválido e alt longo recusam.
  assert.match(formularios.validateQuestions([
    comImagem[0],
    { id: 'b3', key: 'b3', label: 'Sem imagem', type: 'imagem',
      required: false },
  ]), /bloco de imagem precisa de uma imagem/);
  assert.match(formularios.validateQuestions([
    { ...comImagem[0], image_path: 'https://exemplo.com/x.png' },
  ]), /não é um arquivo válido/);
  assert.match(formularios.validateQuestions([
    { ...comImagem[0], image_alt: 'x'.repeat(301) },
  ]), /texto alternativo/);
  // Data URL só no demo marcado, com teto.
  assert.equal(formularios.isFormImagePath(
    'data:image/webp;base64,AAAA'), true);
  assert.equal(formularios.isFormImagePath(
    `data:image/webp;base64,${'A'.repeat(1_500_000)}`), false);
  assert.equal(formularios.isFormImagePath(caminho), true);
  assert.equal(formularios.FORM_IMAGE_BUCKET, 'formularios');
  // Normalização preserva imagem e descarta caminho estranho.
  const normalizada = formularios.normalizeQuestion(comImagem[0]);
  assert.equal(normalizada.image_path, caminho);
  assert.equal(normalizada.image_alt, 'Pinça de freio dianteira');
  assert.equal(formularios.normalizeQuestion(
    { ...comImagem[0], image_path: 'x' }).image_path, null);
  // Responder não exige nada do bloco e a cópia importada
  // mantém a imagem.
  assert.equal(formularios.validateAnswers(comImagem,
    { q1: 'Pinça' }), null);
  const copia = formularios.copyQuestionForImport(comImagem[0]);
  assert.equal(copia.image_path, caminho);
  assert.notEqual(copia.key, comImagem[0].key);
  const bloco = formularios.newQuestion('imagem');
  assert.equal(bloco.label, '');
  assert.equal(bloco.required, false);
});

check('público com vários recortes reaproveitado (0092)', () => {
  const members = [
    { id: 'a', status: 'ativo', roles: ['lider_subsistema'], subsystem_ids: ['s1'] },
    { id: 'b', status: 'ativo', roles: ['gerente'], subsystem_ids: ['s1'] },
    { id: 'c', status: 'arquivado', roles: ['gerente'], subsystem_ids: ['s1'] },
  ];
  assert.deepEqual(formularios.resolveAudienceRefs(
    'cargo', ['lider_subsistema', 'gerente'], members), ['a', 'b']);
  const tela = readFileSync(
    join(root, 'components/modules/formularios.tsx'), 'utf8');
  // L1 a L3: recortes moram no seletor único compartilhado, com
  // chips de tipo e união declarada em lib/publico.ts.
  const seletor = readFileSync(
    join(root, 'components/publico-seletor.tsx'), 'utf8');
  const publico = readFileSync(
    join(root, 'lib/publico.ts'), 'utf8');
  assert.ok(tela.includes('renderSeletorPublico({'));
  assert.ok(seletor.includes('Tipo de público'));
  assert.ok(publico.includes('quem estiver em qualquer um entra'));
  assert.ok(tela.includes('Adicionar imagem'));
  assert.ok(!tela.includes('—'), 'sem travessão na tela');
  assert.ok(!seletor.includes('—'), 'sem travessão no seletor');
});

check('seis modelos de partida em rascunho e válidos', () => {
  const starters = formularios.starterFormTemplates();
  assert.equal(starters.length, 6);
  assert.deepEqual(starters.map((t) => t.title), [
    'Disponibilidade de horários',
    'Prioridade do semestre',
    'Tamanho de camisa e uniforme',
    'Avaliação de treinamento',
    'Feedback de competição',
    'Conferência de treinamento',
  ]);
  assert.equal(starters[0].questions[0].type, 'grade',
    'disponibilidade em grade de dias e turnos');
  assert.deepEqual(starters[0].questions[0].columns,
    ['Manhã', 'Tarde', 'Noite']);
  assert.equal(starters[1].questions[0].type, 'ordenacao',
    'prioridade do semestre em ordenação');
  for (const starter of starters) {
    assert.equal(starter.status, 'rascunho', starter.title);
    assert.equal(starter.release_summary, false, starter.title);
    assert.equal(formularios.validateQuestions(starter.questions), null,
      starter.title);
    assert.ok(starter.description.includes('revise'), starter.title);
    assert.ok(!starter.description.includes('—'), 'sem travessão');
  }
  assert.equal(starters[0].allow_edit, true, 'disponibilidade muda');
  assert.equal(starters[3].anonymous, true, 'avaliação anônima');
  assert.equal(starters[4].anonymous, true, 'feedback anônimo');
  assert.equal(starters[5].quiz_mode, true, 'conferência ligada');
  assert.equal(starters[5].anonymous, false,
    'conferência identificada');
  assert.equal(starters[5].quiz_release, 'apos_fechamento',
    'padrão depois do fechamento');
  assert.equal(starters[5].quiz_shuffle_options, true);
  assert.equal(formularios.validateQuizKeys(
    starters[5].questions, formularios.starterQuizKeys()), null,
    'gabarito do modelo de partida válido');
});

check('demo marcado: aberto para responder, meu com respostas, modelo', () => {
  const seed = formularios.formulariosDemoSeed('eu', ['a', 'b', 'c']);
  assert.equal(seed.templates.length, 1);
  assert.equal(seed.forms.length, 5);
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
  const anterior = seed.forms
    .find((f) => f.id === 'demo-formulario-anterior');
  assert.equal(anterior.template_id, meu.template_id,
    'edição anterior do mesmo modelo para comparar');
  assert.equal(anterior.status, 'fechado');
  const presenca = seed.forms
    .find((f) => f.id === 'demo-formulario-presenca');
  assert.ok(seed.slot_claims.some(
    (claim) => claim.form_id === presenca.id
      && claim.status === 'confirmada'));
  assert.deepEqual(seed.action_links, [],
    'demo não nasce com ação gerada');
  for (const item of seed.responses
    .filter((r) => r.form_id === meu.id)) {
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
    templates: [], forms: [], audience: [], audience_groups: [],
    responses: [], marks: [],
    drafts: [], slot_claims: [], progress_events: [], action_links: [],
    quiz_keys: [], collaborators: [], question_bank: [],
    quiz_scores: [],
  });
  const conferencia = seed.forms
    .find((f) => f.id === 'demo-formulario-conferencia');
  assert.equal(conferencia.quiz_mode, true, 'demo com conferência');
  assert.ok(seed.quiz_keys.length >= 3, 'gabarito demo fora da pergunta');
  assert.ok(seed.quiz_scores.length >= 1, 'pontuação demo gravada');
  assert.ok(seed.question_bank.length >= 1, 'banco demo');
  assert.ok(seed.collaborators.length >= 1, 'leitor demo convidado');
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
    answers: {
      a: true, b: ['x', 2], c: { aninhado: true },
      grade: { Segunda: ['Noite', 3] }, matriz: { Item: 4 },
    },
  });
  assert.equal(anonResponse.member_id, null, 'anônima sem vínculo');
  assert.deepEqual(anonResponse.answers, {
    a: true, b: ['x'], grade: { Segunda: ['Noite'] },
    matriz: { Item: 4 },
  });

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

const m1Questions = [
  q('turno_outro', 'escolha_unica', {
    options: ['Manhã', 'Noite'], allow_other: true,
  }),
  q('frentes', 'caixas_selecao', {
    options: ['Oficina', 'Gestão', 'Patrocínio'], allow_other: true,
    min_selections: 1, max_selections: 2,
  }),
  q('resumo_curto', 'texto_curto', { max_chars: 10 }),
  q('pessoas', 'numero', { number_kind: 'inteiro', min: 0 }),
  q('peso', 'numero', { number_kind: 'decimal' }),
  q('horario', 'hora'),
  q('saida', 'data_hora'),
  q('disponibilidade', 'grade', {
    rows: ['Segunda', 'Terça'], columns: ['Manhã', 'Noite'],
    max_selections: 3,
  }),
  q('avaliacao_itens', 'matriz_escala', {
    rows: ['Clareza', 'Ritmo'], scale_min: 1, scale_max: 5,
  }),
  q('prioridades', 'ordenacao', {
    options: ['Oficina', 'Gestão', 'Patrocínio'],
  }),
  q('subsistema_destino', 'escolha_unica', {
    dynamic_source: 'subsistema', options: [],
  }),
  q('responsavel_sugerido', 'lista_suspensa', {
    dynamic_source: 'pessoa', options: [], required: false,
  }),
];
const m1Answers = {
  turno_outro: 'Outro: Madrugada',
  frentes: ['Oficina', 'Outro: Mídias'],
  resumo_curto: 'Curto',
  pessoas: 3,
  peso: 1.5,
  horario: '19:30',
  saida: '2027-01-15T06:00',
  disponibilidade: { Segunda: ['Noite'], Terça: ['Manhã', 'Noite'] },
  avaliacao_itens: { Clareza: 5, Ritmo: 3 },
  prioridades: ['Gestão', 'Oficina', 'Patrocínio'],
  subsistema_destino: 'Freios',
  responsavel_sugerido: 'Pessoa Teste',
};
const m1Dynamic = {
  subsistema: ['Freios', 'Powertrain'],
  pessoa: ['Pessoa Teste'],
};

check('M1: definição válida e inválida de cada recurso novo', () => {
  assert.equal(formularios.validateQuestions(m1Questions), null);
  const badQ = (patch) => formularios.validateQuestions(
    m1Questions.map((item) => (item.key === patch.key
      ? { ...item, ...patch } : item)));
  assert.match(badQ({ key: 'turno_outro',
    options: ['Manhã', 'Outro'] }), /Outro com texto livre/);
  assert.match(badQ({ key: 'frentes', min_selections: 3,
    max_selections: 2 }), /mínimo de seleções/);
  assert.match(badQ({ key: 'frentes', max_selections: 9 }),
    /passa do que dá para marcar/);
  assert.match(badQ({ key: 'resumo_curto', max_chars: 0 }),
    /limite de caracteres/);
  assert.match(badQ({ key: 'disponibilidade',
    rows: ['Segunda', 'Segunda'] }), /repetida/);
  assert.match(badQ({ key: 'disponibilidade', columns: ['Noite'] }),
    /duas colunas/);
  assert.match(badQ({ key: 'avaliacao_itens', rows: ['Só um'] }),
    /dois itens/);
  assert.match(badQ({ key: 'prioridades', options: ['Uma'] }),
    /duas opções/);
  assert.match(badQ({ key: 'subsistema_destino',
    dynamic_source: 'planeta' }), /fonte de opções dinâmica/);
  assert.match(badQ({ key: 'horario', allow_other: true }),
    /Outro com texto livre só/);
});

check('M1: resposta válida e recusas de cada validação', () => {
  assert.equal(formularios.validateAnswers(
    m1Questions, m1Answers, m1Dynamic), null);
  const bad = (patch) => formularios.validateAnswers(
    m1Questions, { ...m1Answers, ...patch }, m1Dynamic);
  assert.match(bad({ turno_outro: 'Outro: ' }), /Escreva o Outro/);
  assert.match(bad({ turno_outro: 'Tarde' }), /opção válida/);
  assert.match(bad({ frentes: [] }), /obrigatória|pelo menos/);
  assert.match(bad({ frentes: ['Oficina', 'Gestão', 'Patrocínio'] }),
    /no máximo 2/);
  assert.match(bad({ frentes: ['Outro: A', 'Outro: B'] }),
    /mais de um Outro/);
  assert.match(bad({ resumo_curto: 'texto bem maior que dez' }),
    /no máximo 10 caracteres/);
  assert.match(bad({ pessoas: 2.5 }), /número inteiro/);
  assert.equal(bad({ peso: 2.5 }), null, 'decimal aceito');
  assert.match(bad({ horario: '25:00' }), /hora válida/);
  assert.match(bad({ horario: '19h30' }), /hora válida/);
  assert.match(bad({ saida: '2027-02-30T06:00' }),
    /data com hora válida/);
  assert.match(bad({ disponibilidade: { Quarta: ['Noite'] } }),
    /linhas e colunas válidas/);
  assert.match(bad({ disponibilidade: { Segunda: ['Tarde'] } }),
    /linhas e colunas válidas/);
  assert.match(bad({
    disponibilidade: { Segunda: ['Manhã', 'Noite'],
      Terça: ['Manhã', 'Noite'] },
  }), /no máximo 3 células/);
  assert.match(bad({ avaliacao_itens: { Clareza: 5 } }),
    /todos os itens/);
  assert.match(bad({ avaliacao_itens: { Clareza: 5, Ritmo: 9 } }),
    /de 1 a 5/);
  assert.match(bad({ prioridades: ['Gestão', 'Oficina'] }),
    /todas as opções/);
  assert.match(bad({
    prioridades: ['Gestão', 'Gestão', 'Oficina'],
  }), /repetida/);
  assert.match(bad({ subsistema_destino: 'Inexistente' }),
    /opção válida/);
  assert.match(bad({ responsavel_sugerido: 'Conta Oculta' }),
    /opção válida/);
});

check('M1: resumo de Outro, grade, matriz, ordenação e dinâmico', () => {
  const byM1 = Object.fromEntries(
    m1Questions.map((item) => [item.key, item]));
  const respostas = [
    { ...m1Answers },
    {
      ...m1Answers,
      turno_outro: 'Noite',
      frentes: ['Gestão', 'Outro: Mídias'],
      disponibilidade: { Segunda: ['Noite'] },
      avaliacao_itens: { Clareza: 3, Ritmo: 3 },
      prioridades: ['Oficina', 'Gestão', 'Patrocínio'],
      subsistema_destino: 'Nome Antigo do Subsistema',
    },
    {
      ...m1Answers,
      turno_outro: 'Outro: Madrugada',
      disponibilidade: { Terça: ['Noite'] },
      avaliacao_itens: { Clareza: 4, Ritmo: 5 },
      prioridades: ['Gestão', 'Patrocínio', 'Oficina'],
    },
  ];
  const outro = formularios.summarizeQuestion(
    byM1.turno_outro, respostas);
  assert.deepEqual(outro.options.map((o) => [o.label, o.count]), [
    ['Manhã', 0], ['Noite', 1], ['Outro', 2],
  ]);
  assert.deepEqual(outro.other_texts, ['Madrugada', 'Madrugada']);
  const grade = formularios.summarizeQuestion(
    byM1.disponibilidade, respostas);
  assert.equal(grade.total, 3);
  const celula = (row, column) => grade.grid.cells.find(
    (c) => c.row === row && c.column === column);
  assert.deepEqual(
    [celula('Segunda', 'Noite').count,
      celula('Segunda', 'Noite').percent], [2, 67]);
  assert.equal(celula('Terça', 'Noite').count, 2);
  assert.equal(celula('Segunda', 'Manhã').count, 0);
  const matriz = formularios.summarizeQuestion(
    byM1.avaliacao_itens, respostas);
  assert.deepEqual(matriz.matrix_rows, [
    { label: 'Clareza', total: 3, average: 4 },
    { label: 'Ritmo', total: 3, average: 3.67 },
  ]);
  const ordem = formularios.summarizeQuestion(
    byM1.prioridades, respostas);
  assert.deepEqual(ordem.ranking.map(
    (r) => [r.label, r.average_position, r.first_count]), [
    ['Gestão', 1.33, 2],
    ['Oficina', 2, 1],
    ['Patrocínio', 2.67, 0],
  ]);
  const dinamico = formularios.summarizeQuestion(
    byM1.subsistema_destino, respostas);
  assert.ok(dinamico.options.some(
    (o) => o.label === 'Nome Antigo do Subsistema' && o.count === 1),
  'rótulo dinâmico congelado continua no resumo');
  assert.equal(formularios.answerText(byM1.disponibilidade,
    m1Answers.disponibilidade),
  'Segunda: Noite; Terça: Manhã, Noite');
  assert.equal(formularios.answerText(byM1.prioridades,
    m1Answers.prioridades), '1. Gestão; 2. Oficina; 3. Patrocínio');
  assert.equal(formularios.answerText(byM1.saida, m1Answers.saida),
    '15/01/2027 às 06:00');
});

check('M1: colar opções e importar pergunta como cópia', () => {
  assert.deepEqual(formularios.parsePastedOptions(
    'Segunda\n- Terça\n\nSegunda\n  Quarta  \n'),
  ['Segunda', 'Terça', 'Quarta']);
  const original = m1Questions[7];
  const copia = formularios.copyQuestionForImport(
    { ...original, archived: true, added_after_open: true });
  assert.notEqual(copia.id, original.id);
  assert.notEqual(copia.key, original.key);
  assert.equal(copia.archived, false);
  assert.equal(copia.added_after_open, false);
  assert.deepEqual(copia.rows, original.rows);
  copia.rows.push('Quarta');
  assert.equal(original.rows.length, 2, 'cópia não mexe na origem');
  const gradeNova = formularios.newQuestion('grade');
  assert.equal(gradeNova.rows.length, 7);
  assert.deepEqual(gradeNova.columns, ['Manhã', 'Tarde', 'Noite']);
  assert.equal(formularios.validateQuestions([gradeNova]), null);
});


check('M2: caminho ir para seção, pular e encerrar', () => {
  const caminho = [
    q('funcao', 'escolha_unica', {
      options: ['Piloto', 'Box', 'Não fui'],
      branch_rules: [
        { option: 'Piloto', action: 'secao', target: 'secao_piloto' },
        { option: 'Box', action: 'pular' },
        { option: 'Não fui', action: 'encerrar' },
      ],
    }),
    q('secao_piloto', 'secao', { required: false }),
    q('pilotagem', 'escala', { scale_min: 1, scale_max: 5 }),
    q('secao_box', 'secao', { required: false }),
    q('box', 'escala', { scale_min: 1, scale_max: 5 }),
    q('secao_geral', 'secao', { required: false }),
    q('geral', 'texto_curto', { required: false }),
  ];
  assert.equal(formularios.validateQuestions(caminho), null);
  assert.deepEqual(
    [...formularios.visitedQuestionKeys(
      caminho, { funcao: 'Não fui' })],
    ['funcao']);
  assert.ok(!formularios.visitedQuestionKeys(
    caminho, { funcao: 'Box' }).has('pilotagem'));
  assert.ok(formularios.visitedQuestionKeys(
    caminho, { funcao: 'Box' }).has('box'));
  assert.equal(formularios.validateAnswers(
    caminho, { funcao: 'Não fui' }), null);
  assert.match(formularios.validateAnswers(
    caminho, { funcao: 'Não fui', geral: 'fui' }),
  /fora do caminho/);
  assert.match(formularios.validateAnswers(
    caminho, { funcao: 'Box', pilotagem: 5, box: 4 }),
  /fora do caminho/);
  assert.equal(formularios.validateAnswers(
    caminho, { funcao: 'Box', box: 4, geral: 'ok' }), null);
  assert.match(formularios.validateAnswers(
    caminho, { funcao: 'Piloto', box: 4 }),
  /obrigatória/);
  assert.deepEqual(formularios.pruneAnswersToPath(
    caminho, { funcao: 'Box', pilotagem: 5, box: 4 }),
  { funcao: 'Box', box: 4 });
  assert.match(formularios.validateQuestions([
    q('funcao', 'escolha_unica', {
      options: ['A', 'B'],
      branch_rules: [{ option: 'A', action: 'secao', target: 'x' }],
    }),
  ]), /seção depois/);
  assert.match(formularios.validateQuestions([
    q('texto', 'texto_curto', {
      branch_rules: [{ option: 'A', action: 'encerrar' }],
    }),
  ]), /Caminho condicional só/);
});

check('M2: vaga por opção, espera, promoção e anônima recusada', () => {
  const vaga = [
    q('turno', 'escolha_unica', {
      options: ['Manhã', 'Tarde'],
      slot_limits: { 'Manhã': 1, 'Tarde': 1 },
    }),
    q('frentes', 'caixas_selecao', {
      required: false, options: ['Freios', 'Gestão'],
      slot_limits: { Freios: 1 },
    }),
  ];
  assert.equal(formularios.validateQuestions(vaga), null);
  assert.match(formularios.formComboError(true, vaga), /anônima/);
  assert.equal(formularios.formComboError(false, vaga), null);
  assert.match(formularios.validateQuestions([
    q('turno', 'escolha_unica', {
      options: ['Manhã', 'Tarde'], slot_limits: { Noite: 1 },
    }),
  ]), /não existe/);
  const t = (n) => `2027-01-01T10:0${n}:00.000Z`;
  let claims = [];
  let promoted;
  ({ claims, promoted } = formularios.reconcileSlotClaims(
    'f1', vaga, claims, 'ana',
    { turno: 'Manhã', frentes: ['Freios'] }, t(0)));
  assert.equal(promoted.length, 0);
  ({ claims } = formularios.reconcileSlotClaims(
    'f1', vaga, claims, 'bia',
    { turno: 'Manhã', frentes: ['Freios'] }, t(1)));
  ({ claims } = formularios.reconcileSlotClaims(
    'f1', vaga, claims, 'caio', { turno: 'Tarde' }, t(2)));
  const contagem = formularios.slotCounts(vaga, claims, 'bia');
  const manha = contagem.find((c) => c.option_value === 'Manhã');
  assert.deepEqual(
    [manha.limit, manha.confirmed, manha.waiting,
      manha.own_status, manha.own_position],
    [1, 1, 1, 'espera', 1]);
  // Ana edita para fora: Bia sobe nas duas vagas.
  ({ claims, promoted } = formularios.reconcileSlotClaims(
    'f1', vaga, claims, 'ana', { turno: 'Tarde', frentes: [] },
    t(3)));
  assert.deepEqual(promoted.map((c) => c.member_id),
    ['bia', 'bia']);
  // Caio desiste: Ana, que esperava Tarde, sobe.
  ({ claims, promoted } = formularios.reconcileSlotClaims(
    'f1', vaga, claims, 'caio', null, t(4)));
  assert.deepEqual(promoted.map((c) => c.member_id), ['ana']);
  assert.ok(!claims.some((c) => c.member_id === 'caio'));
  // Manter a opção mantém o lugar na fila.
  const antes = claims.find((c) => c.member_id === 'bia'
    && c.question_key === 'turno').created_at;
  ({ claims } = formularios.reconcileSlotClaims(
    'f1', vaga, claims, 'bia',
    { turno: 'Manhã', frentes: ['Freios'] }, t(5)));
  assert.equal(claims.find((c) => c.member_id === 'bia'
    && c.question_key === 'turno').created_at, antes);
});

check('M2: normalização de caminho, vaga e campos de ritmo', () => {
  const form = formularios.normalizeForm({
    id: 'f', title: 'T', status: 'rascunho',
    opens_at: '2027-01-10T12:00:00.000Z',
    confirmation_message: 'Obrigado.',
    remind_3d: true, remind_1d: false,
    questions: [{
      id: 'q1', key: 'turno', label: 'Turno',
      type: 'escolha_unica', required: true,
      options: ['Manhã', 'Tarde'],
      slot_limits: { 'Manhã': 2, 'Tarde': 'x' },
      branch_rules: [
        { option: 'Manhã', action: 'encerrar' },
        { option: 'Tarde', action: 'voar' },
      ],
    }],
  });
  assert.equal(form.opens_at, '2027-01-10T12:00:00.000Z');
  assert.equal(form.confirmation_message, 'Obrigado.');
  assert.equal(form.remind_3d, true);
  assert.deepEqual(form.questions[0].slot_limits, { 'Manhã': 2 });
  assert.deepEqual(form.questions[0].branch_rules,
    [{ option: 'Manhã', action: 'encerrar', target: null }]);
  const claim = formularios.normalizeSlotClaim({
    form_id: 'f', question_key: 'turno', option_value: 'Manhã',
    member_id: 'ana', status: 'confirmada',
    created_at: '2027-01-01T00:00:00.000Z',
  });
  assert.equal(claim.status, 'confirmada');
  const copia = formularios.copyQuestionForImport({
    ...form.questions[0],
    branch_rules: [{ option: 'Manhã', action: 'encerrar' }],
  });
  assert.deepEqual(copia.branch_rules, [],
    'importar não traz caminho da origem');
  assert.deepEqual(copia.slot_limits, { 'Manhã': 2 });
});

check('consulta do cliente só usa coluna que a migration criou', () => {
  const migration = [
    '0085_formularios_pesquisas.sql',
    '0088_formularios_caminho_vaga_ritmo.sql',
    '0089_formularios_ler_profundidade.sql',
    '0090_formularios_resposta_acao.sql',
    '0091_formularios_conferencia_duas_maos.sql',
    '0092_formularios_imagem_publico_recortes.sql',
    '0094_formularios_publico_janelas.sql',
  ].map((file) => readFileSync(
    join(root, 'supabase/migrations', file), 'utf8')).join('\n');
  const columns = {};
  for (const match of migration.matchAll(
    /create table if not exists public\.(form_\w+) \(([\s\S]*?)\n\);/g)) {
    columns[match[1]] = new Set(
      [...match[2].matchAll(/^ {2}(\w+) /gm)].map((m) => m[1]));
  }
  for (const match of migration.matchAll(
    /alter table public\.(form_\w+)\s+add column if not exists (\w+)/g)) {
    columns[match[1]]?.add(match[2]);
  }
  assert.ok(Object.keys(columns).length >= 8, 'tabelas form_* lidas');
  assert.ok(columns.form_slot_claims.has('status'),
    'vaga da 0088 lida');
  assert.ok(columns.form_progress_events.has('section_key'),
    'funil da 0089 lido');
  assert.ok(columns.form_responses.has('cross_subsystem'),
    'carimbo de recorte da 0089 lido');
  assert.ok(columns.form_action_links.has('kind'),
    'vínculo de ação da 0090 lido');
  assert.ok(columns.form_quiz_keys.has('answer'),
    'gabarito da 0091 lido');
  assert.ok(columns.form_collaborators.has('role'),
    'colaborador da 0091 lido');
  assert.ok(columns.form_question_bank.has('question'),
    'banco da 0091 lido');
  assert.ok(columns.form_quiz_scores.has('score'),
    'pontuação da 0091 lida');
  assert.ok(columns.form_surveys.has('quiz_mode'),
    'conferência da 0091 lida');
  assert.ok(columns.form_audience_groups.has('opens_at'),
    'janela do grupo da 0094 lida');
  assert.ok(columns.form_audience_groups.has('announce_before'),
    'anúncio antes da 0094 lido');
  assert.ok(columns.form_audience.has('group_id'),
    'grupo da pessoa da 0094 lido');
  assert.ok(columns.form_audience.has('extension_closes_at'),
    'prorrogação de faltante da 0094 lida');
  assert.ok(columns.form_responses.has('cross_group'),
    'cruzamento por grupo da 0094 lido');
  assert.ok(columns.form_templates.has('audience_groups'),
    'divisão do modelo da 0094 lida');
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

check('M4: cruzamento identificado mostra todo recorte', () => {
  const pergunta = q('turno', 'escolha_unica',
    { options: ['Manhã', 'Noite'] });
  const entries = [
    { group: 'Freios', answers: { turno: 'Noite' } },
    { group: 'Freios', answers: { turno: 'Manhã' } },
    { group: 'Gestão', answers: { turno: 'Noite' } },
    { group: 'Gestão', answers: {} },
  ];
  const result = formularios.crossTabQuestion(
    pergunta, entries, false);
  assert.equal(result.total, 3);
  assert.equal(result.groups.length, 2);
  const freios = result.groups.find((g) => g.label === 'Freios');
  assert.equal(freios.total, 2);
  assert.equal(freios.options
    .find((o) => o.label === 'Noite').percent, 50);
  assert.equal(result.suppressed_groups, 0);
});

check('M4: cruzamento anônimo só célula mínima de 5', () => {
  const pergunta = q('nota', 'escala', { scale_min: 1, scale_max: 5 });
  const entries = [
    ...Array.from({ length: 5 }, () => ({
      group: 'Freios', answers: { nota: 4 },
    })),
    ...Array.from({ length: 4 }, () => ({
      group: 'Powertrain', answers: { nota: 2 },
    })),
  ];
  const result = formularios.crossTabQuestion(
    pergunta, entries, true);
  assert.equal(result.groups.length, 1, 'recorte de 4 omitido');
  assert.equal(result.groups[0].label, 'Freios');
  assert.equal(result.groups[0].average, 4);
  assert.equal(result.suppressed_groups, 1);
  assert.equal(result.suppressed_responses, 4);
  assert.equal(result.min_cell, 5);
  assert.equal(formularios.ANON_MIN_CELL,
    formularios.ANON_MIN_RESPONSES);
});

check('M4: rótulo do recorte usa carimbo, cadastro e sem registro', () => {
  const stamped = { cross_subsystem: 'Freios' };
  assert.equal(formularios.crossLabelOf(stamped, 'subsistema',
    'Gestão'), 'Freios', 'carimbo do envio manda');
  assert.equal(formularios.crossLabelOf({}, 'cargo', 'Membro'),
    'Membro', 'identificada antiga usa o cadastro');
  assert.equal(formularios.crossLabelOf({}, 'nucleo', null),
    'Sem núcleo de Gestão registrado');
  assert.equal(formularios.isCrossable(
    q('grade', 'grade', { rows: ['Segunda'], columns: ['Noite'] })),
  false, 'grade fica no mapa de calor');
  assert.equal(formularios.isCrossable(
    q('texto', 'texto_longo', { required: false })), false);
});

check('M4: evolução por dia com acumulado', () => {
  const days = formularios.responseEvolution([
    '2027-01-02T15:00:00.000Z',
    '2027-01-01T15:00:00.000Z',
    '2027-01-02T18:00:00.000Z',
    'data-invalida',
  ]);
  assert.deepEqual(days, [
    { day: '2027-01-01', count: 1, cumulative: 1 },
    { day: '2027-01-02', count: 2, cumulative: 3 },
  ]);
});

check('M4: funil por seção sem expor quem não enviou', () => {
  const perguntas = [
    q('inicio', 'escolha_unica', { options: ['Sim', 'Não'] }),
    q('secao_oficina', 'secao', { required: false }),
    q('turno', 'escolha_unica', { options: ['Manhã', 'Noite'] }),
    q('secao_fim', 'secao', { required: false }),
    q('obs', 'texto_longo', { required: false }),
  ];
  perguntas[1].label = 'Oficina';
  perguntas[3].label = 'Fechamento';
  assert.deepEqual(
    formularios.sectionsReached(perguntas, { turno: 'Noite' }),
    ['secao_oficina']);
  const events = [
    { form_id: 'f', member_id: 'ana', section_key: '',
      created_at: '' },
    { form_id: 'f', member_id: 'ana',
      section_key: 'secao_oficina', created_at: '' },
    { form_id: 'f', member_id: 'bia', section_key: '',
      created_at: '' },
    { form_id: 'f', member_id: 'caio', section_key: '',
      created_at: '' },
    { form_id: 'f', member_id: 'caio',
      section_key: 'secao_oficina', created_at: '' },
    { form_id: 'f', member_id: 'caio',
      section_key: 'secao_fim', created_at: '' },
  ];
  const funnel = formularios.formFunnel(
    perguntas, ['ana', 'bia', 'caio', 'duda'], events, ['caio']);
  assert.equal(funnel.audience, 4);
  assert.equal(funnel.opened, 3);
  assert.equal(funnel.submitted, 1);
  const oficina = funnel.sections
    .find((item) => item.key === 'secao_oficina');
  assert.equal(oficina.label, 'Oficina');
  assert.equal(oficina.reached, 2);
  assert.equal(oficina.stopped, 1, 'ana parou na oficina');
  const inicio = funnel.sections.find((item) => item.key === '');
  assert.equal(inicio.stopped, 1, 'bia só abriu');
});

check('M4: palavra frequente é contagem declarada', () => {
  const words = formularios.frequentWords([
    'A oficina precisa de mais bancada e a bancada está cheia',
    'Bancada nova para a oficina, por favor',
    'Obrigado pela organização da oficina',
  ]);
  assert.equal(words.find((w) => w.word === 'oficina').count, 3);
  assert.equal(words.find((w) => w.word === 'bancada').count, 3);
  assert.ok(!words.some((w) => w.word === 'para'),
    'palavra de ligação fora');
  assert.ok(!words.some((w) => w.count < 2));
});

check('M4: tabela busca, filtra e ordena o recorte', () => {
  const rows = [
    { id: '1', name: 'Ana', submittedAt: '2027-01-02',
      cells: { tamanho: 'M', nota: '10' } },
    { id: '2', name: 'Bia', submittedAt: '2027-01-01',
      cells: { tamanho: 'G', nota: '2' } },
    { id: '3', name: 'Caio', submittedAt: '2027-01-03',
      cells: { tamanho: 'M', nota: '7' } },
  ];
  assert.deepEqual(formularios.filterTableRows(
    rows, 'ana', '', '').map((r) => r.id), ['1']);
  assert.deepEqual(formularios.filterTableRows(
    rows, '', 'tamanho', 'M').map((r) => r.id), ['1', '3']);
  assert.deepEqual(formularios.sortTableRows(
    rows, 'nota', 'asc').map((r) => r.id), ['2', '3', '1'],
  'número ordena como número');
  assert.deepEqual(formularios.sortTableRows(
    rows, 'enviado', 'desc').map((r) => r.id), ['3', '1', '2']);
});


check('M3: mapa de calor com recorte por subsistema', () => {
  const grade = q('disp', 'grade', {
    rows: ['Terça', 'Quarta'], columns: ['Tarde', 'Noite'],
  });
  const entries = [
    { subsystem: 'Freios',
      answers: { disp: { Terça: ['Noite'] } } },
    { subsystem: 'Freios',
      answers: { disp: { Terça: ['Noite', 'Tarde'] } } },
    { subsystem: 'Gestão',
      answers: { disp: { Quarta: ['Tarde'] } } },
  ];
  const todos = formularios.availabilityHeatmap(grade, entries);
  assert.equal(todos.total, 3);
  assert.deepEqual(
    { row: todos.best.row, column: todos.best.column,
      count: todos.best.count },
    { row: 'Terça', column: 'Noite', count: 2 });
  const freios = formularios.availabilityHeatmap(grade, entries,
    { subsystem: 'Freios' });
  assert.equal(freios.total, 2);
  assert.equal(freios.best.percent, 100);
  const anonimo = formularios.availabilityHeatmap(grade, entries,
    { subsystem: 'Freios', anonymous: true });
  assert.equal(anonimo.suppressed, true,
    'recorte anônimo abaixo de 5 não detalha célula');
  assert.ok(anonimo.cells.every((cell) => cell.count === 0));
  assert.equal(anonimo.best, null);
});

check('M3: convite nominal só de resposta identificada', () => {
  const grade = q('disp', 'grade', {
    rows: ['Terça'], columns: ['Noite'],
  });
  const responses = [
    { id: '1', form_id: 'f', member_id: 'ana',
      answers: { disp: { Terça: ['Noite'] } } },
    { id: '2', form_id: 'f', member_id: null,
      answers: { disp: { Terça: ['Noite'] } } },
    { id: '3', form_id: 'f', member_id: 'bia',
      answers: { disp: { Terça: [] } } },
  ];
  assert.deepEqual(formularios.gridCellRespondents(
    grade, responses, 'Terça', 'Noite'), ['ana'],
  'anônima sem vínculo nunca entra no convite');
});

check('M3: contagem de tamanhos para a lista em rascunho', () => {
  const tamanho = q('tamanho', 'escolha_unica', {
    options: ['P', 'M', 'G'], allow_other: true,
  });
  const counts = formularios.choiceCounts(tamanho, [
    { tamanho: 'M' }, { tamanho: 'M' }, { tamanho: 'G' },
    { tamanho: 'Outro: XG' },
  ]);
  assert.equal(counts.find((item) => item.label === 'M').count, 2);
  assert.equal(counts.find((item) => item.label === 'P').count, 0);
  assert.equal(
    counts.find((item) => item.label === 'Outro').count, 1);
});

check('M3: ponto mais fraco entre escala e matriz', () => {
  const perguntas = [
    q('organizacao', 'escala', { scale_min: 1, scale_max: 5 }),
    q('itens', 'matriz_escala', {
      rows: ['Box', 'Transporte'], scale_min: 1, scale_max: 5,
    }),
    q('relato', 'texto_longo', { required: false }),
  ];
  const point = formularios.weakestPoint(perguntas, [
    { organizacao: 4, itens: { Box: 2, Transporte: 5 } },
    { organizacao: 4, itens: { Box: 3, Transporte: 4 } },
  ]);
  assert.equal(point.question_key, 'itens');
  assert.equal(point.item_label, 'Box');
  assert.equal(point.average, 2.5);
  assert.equal(point.total, 2);
  assert.equal(formularios.weakestPoint(perguntas, []), null,
    'sem resposta não há proposta');
});

check('M3: presença da vaga em ordem de chegada', () => {
  const claims = [
    { form_id: 'f', question_key: 'turno',
      option_value: 'Noite', member_id: 'caio',
      status: 'espera', created_at: '2027-01-03', promoted_at: null },
    { form_id: 'f', question_key: 'turno',
      option_value: 'Noite', member_id: 'ana',
      status: 'confirmada', created_at: '2027-01-01',
      promoted_at: null },
    { form_id: 'f', question_key: 'turno',
      option_value: 'Noite', member_id: 'bia',
      status: 'confirmada', created_at: '2027-01-02',
      promoted_at: null },
    { form_id: 'f', question_key: 'turno',
      option_value: 'Manhã', member_id: 'duda',
      status: 'confirmada', created_at: '2027-01-01',
      promoted_at: null },
  ];
  assert.deepEqual(formularios.presenceList(
    claims, 'f', 'turno', 'Noite'),
  { confirmed: ['ana', 'bia'], waiting: ['caio'] });
});

check('M3: comparar edições com média, distribuição e amostra', () => {
  const perguntas = [
    q('nota', 'escala', { scale_min: 1, scale_max: 5 }),
    q('tamanho', 'escolha_unica', { options: ['P', 'M', 'G'] }),
  ];
  const rows = formularios.compareEditions(perguntas, [
    { nota: 5, tamanho: 'M' }, { nota: 4, tamanho: 'M' },
    { nota: 4, tamanho: 'G' },
  ], perguntas, [
    { nota: 3, tamanho: 'P' }, { nota: 3, tamanho: 'M' },
  ]);
  const nota = rows.find((row) => row.key === 'nota');
  assert.equal(nota.current_total, 3);
  assert.equal(nota.previous_total, 2);
  assert.equal(nota.current_average, 4.33);
  assert.equal(nota.previous_average, 3);
  assert.equal(nota.average_delta, 1.33);
  const tamanho = rows.find((row) => row.key === 'tamanho');
  const m = tamanho.options.find((option) => option.label === 'M');
  assert.equal(m.current_count, 2);
  assert.equal(m.previous_count, 1);
  assert.equal(m.delta_pp, 17, '67% menos 50% em pontos percentuais');
  const g = tamanho.options.find((option) => option.label === 'G');
  assert.equal(g.previous_count, 0, 'opção sem resposta anterior');
});

check('M3: vínculo de ação normalizado sem inventar destino', () => {
  const link = formularios.normalizeActionLink({
    id: 'a1', form_id: 'f', kind: 'evento_presenca',
    question_key: 'turno', option_value: 'Noite',
    event_id: 'e1', created_at: '2027-01-01',
  });
  assert.equal(link.kind, 'evento_presenca');
  assert.equal(link.event_id, 'e1');
  assert.equal(link.purchase_request_id, null);
  assert.equal(link.task_id, null);
});


check('M5: gabarito válido só em escolha, caixas, lista e texto curto', () => {
  const perguntas = [
    q('seguranca', 'escolha_unica', { options: ['EPI', 'Ligar'] }),
    q('epi', 'caixas_selecao', { options: ['Óculos', 'Calçado', 'Chinelo'] }),
    q('registro', 'lista_suspensa', { options: ['Registro', 'Memória'] }),
    q('duvida', 'texto_curto'),
    q('nota', 'escala', { scale_min: 1, scale_max: 5 }),
  ];
  const chave = (question_key, answer, extra = {}) => ({
    form_id: 'f', template_id: null, question_key, answer,
    points: 1, explanation: 'Porque sim.', ...extra,
  });
  assert.equal(formularios.validateQuizKeys(perguntas, [
    chave('seguranca', 'EPI'),
    chave('epi', ['Óculos', 'Calçado'], { points: 2 }),
    chave('registro', 'Registro'),
    chave('duvida', ['pedir ajuda']),
  ]), null);
  assert.ok(formularios.validateQuizKeys(perguntas,
    [chave('nota', '5')]).includes('não aceita gabarito'));
  assert.ok(formularios.validateQuizKeys(perguntas,
    [chave('seguranca', 'Tanto faz')]).includes('uma das opções'));
  assert.ok(formularios.validateQuizKeys(perguntas,
    [chave('epi', [])]).includes('pelo menos uma'));
  assert.ok(formularios.validateQuizKeys(
    [q('dinamica', 'escolha_unica',
      { options: ['A', 'B'], dynamic_source: 'subsistema' })],
    [chave('dinamica', 'A')]).includes('cadastro vivo'));
  assert.ok(formularios.validateQuizKeys(
    [q('outro', 'escolha_unica',
      { options: ['A', 'B'], allow_other: true })],
    [chave('outro', 'A')]).includes('Outro'));
});

check('M5: pontuação por conjunto exato e texto sem acento', () => {
  const perguntas = [
    q('seguranca', 'escolha_unica', { options: ['EPI', 'Ligar'] }),
    q('epi', 'caixas_selecao', { options: ['Óculos', 'Calçado', 'Chinelo'] }),
    q('duvida', 'texto_curto'),
  ];
  const chaves = [
    { form_id: 'f', template_id: null, question_key: 'seguranca', answer: 'EPI', points: 1, explanation: 'EPI primeiro.' },
    { form_id: 'f', template_id: null, question_key: 'epi', answer: ['Óculos', 'Calçado'], points: 2, explanation: '' },
    { form_id: 'f', template_id: null, question_key: 'duvida', answer: ['parar e pedir ajuda'], points: 1, explanation: '' },
  ];
  const tudo = formularios.scoreQuizResponse(perguntas, chaves, {
    seguranca: 'EPI', epi: ['Calçado', 'Óculos'],
    duvida: '  PARAR E PEDIR AJUDA ',
  });
  assert.equal(tudo.score, 4);
  assert.equal(tudo.max_score, 4);
  assert.equal(tudo.percent, 100);
  const parcial = formularios.scoreQuizResponse(perguntas, chaves, {
    seguranca: 'Ligar', epi: ['Óculos', 'Calçado', 'Chinelo'],
    duvida: 'continuar',
  });
  assert.equal(parcial.score, 0, 'conjunto maior não pontua');
  assert.equal(formularios.normalizeQuizText('  Óculos  de Proteção '),
    'oculos de protecao');
});

check('M5: média e mais erradas sem ranking', () => {
  const perguntas = [
    q('a', 'escolha_unica', { options: ['Sim', 'Não'] }),
    q('b', 'escolha_unica', { options: ['Sim', 'Não'] }),
  ];
  const chaves = ['a', 'b'].map((question_key) => ({
    form_id: 'f', template_id: null, question_key,
    answer: 'Sim', points: 1, explanation: '',
  }));
  const resumo = formularios.quizSummary(perguntas, chaves, [
    { answers: { a: 'Sim', b: 'Não' } },
    { answers: { a: 'Sim', b: 'Não' } },
    { answers: { a: 'Não', b: 'Sim' } },
  ]);
  assert.equal(resumo.respondents, 3);
  assert.equal(resumo.average_score, 1);
  assert.equal(resumo.most_missed[0].question_key, 'b');
  assert.equal(resumo.most_missed[0].wrong, 2);
  assert.ok(!JSON.stringify(resumo).includes('Sim'),
    'resumo não carrega gabarito');
});

check('M5: combinação recusada e liberação do resultado', () => {
  const perguntas = [
    q('turno', 'escolha_unica',
      { options: ['Manhã', 'Noite'], slot_limits: { 'Manhã': 2 } }),
  ];
  assert.ok(formularios.formComboError(true, perguntas,
    { quizMode: true, shuffleOptions: true })
    .includes('não combina com resposta anônima'));
  assert.ok(formularios.formComboError(false, perguntas,
    { quizMode: true, shuffleOptions: false })
    .includes('vaga por opção'));
  assert.ok(formularios.formComboError(false, [],
    { quizMode: false, shuffleOptions: true })
    .includes('só existe no modo conferência'));
  const base = {
    quiz_mode: true, quiz_released_at: null, status: 'aberto',
  };
  assert.equal(formularios.quizResultReleased(
    { ...base, quiz_release: 'imediato' }), true);
  assert.equal(formularios.quizResultReleased(
    { ...base, quiz_release: 'apos_fechamento' }), false);
  assert.equal(formularios.quizResultReleased(
    { ...base, quiz_release: 'apos_fechamento', status: 'fechado' }),
    true);
  assert.equal(formularios.quizResultReleased(
    { ...base, quiz_release: 'manual' }), false);
  assert.equal(formularios.quizResultReleased({
    ...base, quiz_release: 'manual',
    quiz_released_at: '2027-01-01T00:00:00.000Z',
  }), true);
});

check('M5: embaralhar estável por pessoa e só muda a ordem', () => {
  const opcoes = ['A', 'B', 'C', 'D', 'E'];
  const um = formularios.shuffledQuizOptions(opcoes, 'eu:form:q');
  const dois = formularios.shuffledQuizOptions(opcoes, 'eu:form:q');
  const outra = formularios.shuffledQuizOptions(opcoes, 'outra:form:q');
  assert.deepEqual(um, dois, 'mesma pessoa, mesma ordem');
  assert.deepEqual([...um].sort(), opcoes, 'mesmas opções');
  assert.notDeepEqual(um, outra, 'pessoa diferente, ordem diferente');
});

check('M5: normalize de gabarito, colaborador, banco e pontuação', () => {
  const chave = formularios.normalizeQuizKey({
    form_id: 'f', question_key: 'a', answer: 'Sim', points: 2,
  });
  assert.equal(chave.answer, 'Sim');
  assert.equal(chave.explanation, '');
  const colaborador = formularios.normalizeCollaborator({
    form_id: 'f', member_id: 'm', role: 'coeditor',
  });
  assert.equal(colaborador.role, 'coeditor');
  assert.equal(formularios.normalizeCollaborator(
    { role: 'dono' }).role, 'leitor', 'papel estranho vira leitor');
  const banco = formularios.normalizeQuestionBankItem({
    id: 'b', question: { key: 'a', label: 'A?', type: 'texto_curto' },
    answer: ['sim'],
  });
  assert.equal(banco.question.key, 'a');
  assert.deepEqual(banco.answer, ['sim']);
  const ponto = formularios.normalizeQuizScore({
    form_id: 'f', response_id: 'r', member_id: 'm', score: 3,
    max_score: 4, detail: { a: { correct: true, points: 1 } },
  });
  assert.equal(ponto.detail.a.correct, true);
  const form = formularios.normalizeForm({ id: 'f' });
  assert.equal(form.quiz_mode, false);
  assert.equal(form.quiz_release, 'apos_fechamento',
    'padrão depois do fechamento');
});


check('P1 a P4: janela por grupo, teto geral e estado da pessoa', () => {
  const now = new Date('2027-01-03T12:00:00.000Z');
  const janelaForm = {
    ...form, deadline_at: '2027-01-09T23:59:00.000Z',
    opens_at: null, opened_at: '2027-01-02T08:00:00.000Z',
  };
  const lideranca = formularios.normalizeAudienceGroup({
    id: 'g-lideranca', form_id: 'form1', name: 'Liderança',
    origin_label: 'Gerente e Líder',
    origin: { kind: 'cargo', refs: ['gerente', 'lider_subsistema'] },
    opens_at: '2027-01-02T08:00:00.000Z',
    closes_at: '2027-01-04T23:59:00.000Z',
  });
  const restante = formularios.normalizeAudienceGroup({
    id: 'g-restante', form_id: 'form1', name: 'Restante da equipe',
    origin_label: 'Equipe toda',
    origin: { kind: 'equipe_toda', refs: [] },
    opens_at: '2027-01-05T08:00:00.000Z',
    closes_at: '2027-01-20T23:59:00.000Z',
    announce_before: true,
  });
  const groups = [lideranca, restante];
  assert.equal(
    formularios.groupWindow(janelaForm, lideranca, now).state,
    'aberto');
  const janelaRestante = formularios.groupWindow(
    janelaForm, restante, now);
  assert.equal(janelaRestante.state, 'aguardando');
  assert.equal(janelaRestante.announce_before, true);
  assert.equal(janelaRestante.closes_at, janelaForm.deadline_at,
    'prazo geral é o teto do grupo');
  const rows = [
    { ...audienceRow('lider'), group_id: 'g-lideranca',
      origin_label: 'Gerente e Líder' },
    { ...audienceRow('lider2'), group_id: 'g-lideranca' },
    { ...audienceRow('restante1'), group_id: 'g-restante' },
    { ...audienceRow('retirado'), group_id: 'g-lideranca',
      removed_at: '2027-01-03T10:00:00.000Z',
      removed_by: 'resp', removed_reason: 'recorte corrigido' },
    { ...audienceRow('retirado-respondeu'),
      group_id: 'g-lideranca',
      removed_at: '2027-01-03T10:00:00.000Z' },
  ];
  const marksJanela = [mark('lider'), mark('retirado-respondeu')];
  assert.equal(formularios.windowForMember(
    janelaForm, rows, groups, 'restante1', now).state,
  'aguardando');
  assert.equal(formularios.windowForMember(
    janelaForm, rows, groups, 'retirado', now).state, 'retirado');
  assert.equal(formularios.audiencePersonState(
    janelaForm, rows[3], lideranca, false, now), 'retirado');
  assert.equal(formularios.audiencePersonState(
    janelaForm, rows[1], lideranca, false, now), 'falta');
  const progress = formularios.formProgress(
    janelaForm, rows, marksJanela, groups, now);
  assert.deepEqual(progress, {
    audience: 3, total: 3, released: 2, waiting: 1, removed: 2,
    responded: 2, missing: 1, percent: 100, percent_total: 67,
  }, 'aguardando não é faltante, retirado fora do denominador '
    + 'e marca de retirado que respondeu continua contada');
  assert.deepEqual(formularios.missingMembers(
    janelaForm, rows, marksJanela, groups, now), ['lider2'],
  'faltante só com janela aberta');
  assert.deepEqual(formularios.missingByGroup(
    janelaForm, rows, marksJanela, groups, now)
    .map((item) => [item.group.name, item.member_ids]),
  [['Liderança', ['lider2']]]);
  assert.equal(formularios.groupProgress(
    janelaForm, restante, rows, marksJanela, groups, now).waiting,
  1);
  const marco = formularios.nextFormMilestone(
    janelaForm, groups, now);
  assert.deepEqual(
    [marco.kind, marco.group_name, marco.at],
    ['fecha', 'Liderança', '2027-01-04T23:59:00.000Z']);
  // Prorrogação só de faltante estende até o teto.
  const prorrogado = {
    ...rows[1], extension_closes_at: '2027-01-30T00:00:00.000Z',
  };
  const janelaProrrogada = formularios.personWindow(
    janelaForm, prorrogado, lideranca,
    new Date('2027-01-06T12:00:00.000Z'));
  assert.equal(janelaProrrogada.state, 'aberto');
  assert.equal(janelaProrrogada.closes_at, janelaForm.deadline_at);
  // Vencendo pela janela da pessoa, não pelo prazo geral.
  assert.deepEqual(formularios.dueSoonFormIds(
    [janelaForm], rows, marksJanela, 'lider2', now, groups),
  ['form1']);
  assert.deepEqual(formularios.dueSoonFormIds(
    [janelaForm], rows, marksJanela, 'restante1', now, groups),
  [], 'aguardando não entra no Precisa de você');
  assert.deepEqual(formularios.dueSoonFormIds(
    [janelaForm], rows, marksJanela, 'retirado', now, groups),
  [], 'retirado não entra');
});

check('P3: conferência de adicionar e mover antes de gravar', () => {
  const rows = [
    { ...audienceRow('a'), group_id: 'g1' },
    { ...audienceRow('b'), group_id: 'g2' },
    { ...audienceRow('c'), group_id: 'g1',
      removed_at: '2027-01-03T10:00:00.000Z' },
  ];
  const conferencia = formularios.audienceConference(
    form, ['a', 'b', 'c', 'd', 'e', 'd'], rows, 'g1', ['e']);
  assert.deepEqual(conferencia, {
    new_ids: ['d'],
    already_elsewhere_ids: ['b'],
    already_target_ids: ['a'],
    removed_ids: ['c'],
    outside_ids: ['e'],
  });
});

check('P4: modelo guarda divisão relativa e repetir usa o início', () => {
  const template = formularios.normalizeTemplate({
    id: 't-divisao',
    audience_groups: [
      { name: 'Liderança', origin_label: 'Gerente e Líder',
        origin: { kind: 'cargo', refs: ['gerente', 'lider_subsistema'] },
        open_offset_days: 0, close_offset_days: 2,
        announce_before: false },
      { name: 'Restante', origin_label: 'Equipe toda',
        origin: { kind: 'equipe_toda' },
        open_offset_days: 3, close_offset_days: 7,
        announce_before: true },
      { name: 'Estranho', open_offset_days: 'cedo',
        close_offset_days: -4 },
    ],
  });
  assert.equal(template.audience_groups.length, 3);
  assert.equal(template.audience_groups[2].open_offset_days, null);
  assert.equal(template.audience_groups[2].close_offset_days, 0);
  const planned = formularios.planTemplateAudienceGroups(
    template.audience_groups.slice(0, 2),
    '2027-02-02T08:00:00.000Z');
  assert.equal(planned[0].opens_at, '2027-02-02T08:00:00.000Z');
  assert.equal(planned[0].closes_at, '2027-02-04T08:00:00.000Z');
  assert.equal(planned[1].opens_at, '2027-02-05T08:00:00.000Z');
  assert.equal(planned[1].announce_before, true);
  const fromForm = formularios.templateGroupsFromForm(
    { ...form, opened_at: '2027-01-02T08:00:00.000Z',
      deadline_at: '2027-01-09T23:59:00.000Z' },
    [formularios.normalizeAudienceGroup({
      id: 'g1', form_id: 'form1', name: 'Liderança',
      origin_label: 'Gerente e Líder',
      origin: { kind: 'cargo', refs: ['gerente'] },
      opens_at: '2027-01-02T08:00:00.000Z',
      closes_at: '2027-01-04T08:00:00.000Z',
    }), formularios.normalizeAudienceGroup({
      id: 'g2', form_id: 'form1', name: 'Restante',
      opens_at: '2027-01-05T08:00:00.000Z', closes_at: null,
      announce_before: true,
    })]);
  const comPublico = formularios.templateGroupsFromForm(
    { ...form, opened_at: '2027-01-02T08:00:00.000Z' },
    [formularios.normalizeAudienceGroup({
      id: 'g1', form_id: 'form1', name: 'Liderança',
    })], null, [{ ...audienceRow('a'), group_id: 'g1' },
      { ...audienceRow('b'), group_id: 'g1',
        removed_at: '2027-01-03T00:00:00.000Z' }]);
  assert.deepEqual(comPublico[0].origin.member_ids, ['a'],
    'divisão guarda lista nominal ativa para repetir');
  const padraoVazio = formularios.audienceGroupsOf(form, [
    formularios.normalizeAudienceGroup({
      id: 'gp', form_id: 'form1', name: 'Público geral',
      is_default: true,
    }),
    formularios.normalizeAudienceGroup({
      id: 'g1', form_id: 'form1', name: 'Liderança',
    }),
  ], [{ ...audienceRow('a'), group_id: 'g1' }]);
  assert.deepEqual(padraoVazio.map((group) => group.id), ['g1'],
    'padrão vazio some quando há grupo nomeado');
  assert.deepEqual(fromForm.map((group) => [
    group.name, group.open_offset_days, group.close_offset_days,
    group.announce_before,
  ]), [
    ['Liderança', 0, 2, false],
    ['Restante', 3, null, true],
  ]);
});

check('P4: cruzamento por grupo com célula mínima na anônima', () => {
  assert.ok(formularios.FORM_CROSS_DIMENSIONS.includes('grupo'));
  assert.equal(
    formularios.FORM_CROSS_DIMENSION_LABEL.grupo, 'Grupo de acesso');
  const pergunta = q('turno', 'escolha_unica',
    { options: ['Manhã', 'Tarde'] });
  const entries = [
    ...Array.from({ length: 5 }, () => ({
      group: 'Liderança', answers: { turno: 'Manhã' },
    })),
    ...Array.from({ length: 3 }, () => ({
      group: 'Restante', answers: { turno: 'Tarde' },
    })),
  ];
  const anonimo = formularios.crossTabQuestion(
    pergunta, entries, true);
  assert.deepEqual(anonimo.groups.map((group) => group.label),
    ['Liderança']);
  assert.equal(anonimo.suppressed_groups, 1);
  assert.equal(anonimo.suppressed_responses, 3);
  const identificado = formularios.crossTabQuestion(
    pergunta, entries, false);
  assert.equal(identificado.groups.length, 2);
  const resposta = formularios.normalizeResponse({
    id: 'r1', form_id: 'form1', answers: {},
    cross_group: 'Liderança',
  });
  assert.equal(resposta.cross_group, 'Liderança');
  assert.equal(formularios.crossLabelOf(
    resposta, 'grupo'), 'Liderança');
  assert.equal(formularios.crossLabelOf(
    { ...resposta, cross_group: null }, 'grupo'),
  'Sem grupo de acesso registrado');
});

check('P1 a P4: normalize de grupo, linha e demo com janela futura', () => {
  const grupo = formularios.normalizeAudienceGroup({
    id: 'g1', form_id: 'form1', name: 'Liderança',
    origin: { kind: 'cargo', refs: ['gerente', 'gerente', 42],
      member_ids: ['a'], segredo: 'fora' },
    announce_before: 'sim', is_default: true,
  });
  assert.deepEqual(grupo.origin,
    { kind: 'cargo', refs: ['gerente'], member_ids: ['a'] });
  assert.equal(grupo.announce_before, false);
  const linha = formularios.normalizeAudience({
    form_id: 'form1', member_id: 'a', group_id: 'g1',
    removed_at: '2027-01-03T10:00:00.000Z', removed_by: 'resp',
    extension_closes_at: '2027-01-08T00:00:00.000Z',
    origin_label: 'Gerente e Líder',
  });
  assert.equal(linha.group_id, 'g1');
  assert.equal(linha.removed_by, 'resp');
  const seed = formularios.formulariosDemoSeed(
    'eu', ['b', 'c', 'd', 'e', 'f'],
    new Date('2027-01-03T12:00:00.000Z'));
  assert.ok(seed.audience_groups.length >= 5);
  const meu = seed.forms.find((item) => item.id === 'demo-formulario-meu');
  const gruposMeu = seed.audience_groups
    .filter((item) => item.form_id === meu.id);
  assert.deepEqual(gruposMeu.map((item) => item.name),
    ['[DEMO] Liderança', '[DEMO] Restante da equipe']);
  const restante = gruposMeu[1];
  assert.equal(formularios.groupWindow(
    meu, restante, new Date('2027-01-03T12:00:00.000Z')).state,
  'aguardando');
  assert.equal(restante.announce_before, true);
  const progress = formularios.formProgress(
    meu, seed.audience, seed.marks, seed.audience_groups,
    new Date('2027-01-03T12:00:00.000Z'));
  assert.ok(progress.waiting > 0, 'demo tem aguardando');
  assert.ok(progress.missing > 0, 'demo tem faltante liberado');
  assert.ok(progress.removed > 0, 'demo tem retirado declarado');
  assert.ok(seed.templates[0].audience_groups.length === 2);
  const presenca = seed.forms.find(
    (item) => item.id === 'demo-formulario-presenca');
  assert.equal(formularios.windowForMember(
    presenca, seed.audience, seed.audience_groups, 'eu',
    new Date('2027-01-03T12:00:00.000Z')).state,
  'aguardando', 'própria pessoa vê só o anúncio no demo');
  const fonte = readFileSync(join(root, 'lib/formularios.ts'), 'utf8');
  assert.ok(!fonte.includes('—'), 'sem travessão na biblioteca');
});

check('Conversões compartilhadas mantêm o contrato de hora e nome', () => {
  assert.equal(campos.deadlineInputValue(null), '');
  assert.equal(campos.deadlineInputValue('inválido'), '');
  assert.equal(campos.deadlineInputValue('2027-01-02T02:59:00Z'), '2027-01-01T23:59');
  assert.equal(campos.deadlineFromInput('2027-01-01T23:59'), '2027-01-02T02:59:00.000Z');
  assert.equal(campos.memberDisplay({ display_name: 'Teste', full_name: 'Nome sintético' }), 'Teste');
  assert.equal(campos.memberDisplay({ full_name: 'Nome sintético' }), 'Nome sintético');
  assert.equal(campos.memberDisplay(null), 'Pessoa da equipe');
});

check('Adaptadores preservam a pergunta, anonimato e recortes da seed sintética', () => {
  const question = q('opcoes', 'escolha_unica', { options: ['A', 'B'], allow_other: true });
  const actual = adaptadores.qRaw(adaptadores.qView(question, 0));
  assert.equal(actual.key, question.key);
  assert.equal(actual.required, true);
  assert.deepEqual(actual.options, ['A', 'B']);
  assert.equal(actual.allow_other, true);
  const seed = formularios.formulariosDemoSeed('eu', ['outra'], new Date('2027-01-01T12:00:00Z'));
  const view = adaptadores.stateView(seed);
  const serialized = adaptadores.serializeState(view);
  const back = adaptadores.stateView(serialized);
  assert.deepEqual(back.forms.map(f => [f.id, f.anonymous, f.status]),
    view.forms.map(f => [f.id, f.anonymous, f.status]));
  assert.deepEqual(back.responses.map(r => [r.id, r.memberId, r.answers]),
    view.responses.map(r => [r.id, r.memberId, r.answers]));
  assert.deepEqual(back.groups, view.groups);
  assert.deepEqual(back.marks, view.marks);
});

console.log(`test-formularios: ${passed} verificações ok`);
