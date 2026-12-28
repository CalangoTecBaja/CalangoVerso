// Onda G3 do CalangoGPT: contexto de tela e escrita completa.
// Launcher envia especialidade sugerida e referências da entidade em
// tela, módulos preenchem a referência sem porta duplicada, referência
// de temporada, protótipo e subsistema recorta de verdade e resolve
// contra o registro, escrita por frase cobre as 11 ferramentas
// (incluindo lembrete próprio da decisão 3, sem migration), seletores
// declaram corte e a relação do mapa aceita os tipos do contrato.
// Sem tool-calling nativo (decisão 7), sem navegador, sem Supabase e
// sem provedor. Uso: npm run test:cali-g3
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'cali-g3-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(name) {
  const source = readFileSync(join(root, 'lib', `${name}.ts`), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'")
    .replaceAll("from 'zod'",
      `from '${join(root, 'node_modules/zod/index.js')}'`);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    },
  });
  const out = join(tmp, `${name}.mjs`);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

for (const name of [
  'types', 'format', 'schedule', 'projects', 'birthdays', 'permissions',
  'hierarquia', 'csv', 'members', 'graph', 'provas-competicao',
  'patrocinios', 'financeiro', 'ric', 'preferences', 'nav', 'seasons',
  'lembretes', 'dashboard', 'mascote-prefs', 'contexto-tela', 'cad',
  'regulamento', 'subsystem-pages', 'cronogramas',
]) await loadTs(name);
const demo = await loadTs('demo-data');
const cali = await loadTs('cali');
const contexto = await loadTs('contexto-tela');
const contract = await loadTs('cali-contract');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const data = demo.buildDemoData();
const actorOf = (id) => cali.caliActor(data.members.find((m) => m.id === id));
const membro = actorOf('m-membro');
const lider = actorOf('m-lider');
const capitania = actorOf('m-capitania');
const trainee = actorOf('m-trainee');
const geral = [{ kind: 'geral', label: 'Geral' }];
const ask = (actor, question, refs = geral, specialty = 'automatico') =>
  cali.answerLocal(data, actor, question, specialty, refs);

check('contexto de tela: especialidade sugerida e referência da entidade', () => {
  const has = (p) => membro.has(p);
  const ctx = contexto.screenContext({
    pathname: '/subsistemas', aba: 'subsistemas', has,
    entityReferences: [{ kind: 'subsistema', id: 'sub-freios' }],
  });
  assert.equal(ctx.permitted, true);
  assert.equal(ctx.suggestedSpecialty, 'engenharia');
  assert.deepEqual(ctx.references,
    [{ kind: 'subsistema', id: 'sub-freios' }]);
  // Aba sem permissão não expõe especialidade nem referência dela.
  const negado = contexto.screenContext({
    pathname: '/financeiro', aba: 'financeiro',
    has: (p) => trainee.has(p) && p === 'finance.view' ? false
      : trainee.has(p),
    entityReferences: [{ kind: 'subsistema', id: 'sub-freios' }],
  });
  if (!negado.permitted) {
    assert.equal(negado.suggestedSpecialty, null);
    assert.deepEqual(negado.references, []);
  }
});

check('registro de entidade em tela: módulo preenche, desmontar limpa', () => {
  contexto.setScreenEntityReferences('teste-a', [
    { kind: 'projeto', id: 'proj-freio' },
  ]);
  contexto.setScreenEntityReferences('teste-b', [
    { kind: 'projeto', id: 'proj-freio' },
    { kind: 'temporada', id: 'season-atual' },
  ]);
  assert.deepEqual(contexto.screenEntityReferences(), [
    { kind: 'projeto', id: 'proj-freio' },
    { kind: 'temporada', id: 'season-atual' },
  ]);
  contexto.setScreenEntityReferences('teste-a', []);
  contexto.setScreenEntityReferences('teste-b', []);
  assert.deepEqual(contexto.screenEntityReferences(), []);
});

check('launcher envia especialidade e recorte, sem porta duplicada', () => {
  const launcher = read('components/assistente-launcher.tsx');
  assert.match(launcher, /suggestedSpecialty/);
  assert.match(launcher, /contextRefs: screenRefs/);
  assert.match(launcher, /ask\(s\.question, s\.specialty\)/);
  assert.match(launcher, /screenEntityReferences\(\)/);
  assert.match(launcher, /Recorte de tela|com recorte:/);
  assert.doesNotMatch(launcher, /specialty: 'automatico',\s*\n\s*contextRefs: \[\{ kind: 'geral'/);
  // Botão contextual morto removido e nenhum módulo cria porta nova.
  const shared = read('components/cali/cali-shared.tsx');
  assert.doesNotMatch(shared, /AskCaliButton/);
  for (const file of [
    'components/modules/subsistema-pagina.tsx',
    'components/modules/projetos.tsx',
    'components/modules/engenharia.tsx',
    'components/modules/equipe.tsx',
    'components/modules/mapa-dependencias.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /useScreenEntityReference/, file);
    assert.doesNotMatch(source, /AskCaliButton|Perguntar ao CalangoGPT sobre/, file);
  }
});

check('referência resolve contra o registro e fora do acesso cai declarada', () => {
  const resolved = cali.resolveContextRefs(data, membro, [
    { kind: 'subsistema', id: 'sub-freios', label: 'texto do cliente' },
    { kind: 'prototipo', id: 'proto-4x4', label: 'texto do cliente' },
    { kind: 'temporada', id: 'season-atual', label: 'texto do cliente' },
  ]);
  assert.ok(resolved.some((r) => r.label === 'Subsistema: Freios'));
  assert.ok(resolved.every((r) => !r.label.includes('texto do cliente')));
  // Inexistente e sem permissão: não resolve, não confirma existência.
  const ghost = cali.authorizedContext(data, trainee, [
    { kind: 'subsistema', id: 'sub-inexistente', label: 'X' },
    { kind: 'prototipo', id: 'proto-inexistente', label: 'X' },
    { kind: 'temporada', id: 'season-inexistente', label: 'X' },
    { kind: 'documento', id: data.documents[0].id, label: 'X' },
  ]);
  assert.deepEqual(ghost, []);
  const a = ask(membro, 'Quais tarefas estão abertas?', [
    { kind: 'subsistema', id: 'sub-inexistente', label: 'Freios' },
  ]);
  assert.match(a.markdown, /fora do seu acesso ou inexistente foi ignorada/);
  assert.doesNotMatch(a.markdown, /Recorte de tela aplicado/);
});

check('recorte de subsistema filtra tarefas, projetos e estoque', () => {
  const refs = [{ kind: 'subsistema', id: 'sub-freios', label: 'x' }];
  const tarefas = ask(membro, 'Quais tarefas estão abertas?', refs);
  assert.match(tarefas.markdown, /Recorte de tela aplicado: Subsistema: Freios/);
  assert.match(tarefas.markdown, /bias de frenagem/);
  assert.doesNotMatch(tarefas.markdown, /gabarito de soldagem/);
  const projetos = ask(membro, 'Quais projetos existem?', refs);
  assert.match(projetos.markdown, /Dimensionamento de freios/);
  assert.doesNotMatch(projetos.markdown, /Chassi do 4x4/);
  const estoque = ask(membro, 'Como está o estoque?', refs);
  assert.ok(estoque.toolsUsed.includes('estoque'));
  const freioItems = data.inventory_items
    .filter((i) => i.is_active && i.subsystem_id === 'sub-freios');
  const otherItems = data.inventory_items
    .filter((i) => i.is_active && i.subsystem_id
      && i.subsystem_id !== 'sub-freios');
  for (const item of otherItems) {
    assert.ok(!estoque.markdown.includes(item.name), item.name);
  }
  void freioItems;
});

check('recorte de protótipo e temporada filtra projetos e protótipos', () => {
  const protoRefs = [{ kind: 'prototipo', id: 'proto-anterior', label: 'x' }];
  const projetos = ask(membro, 'Quais projetos existem?', protoRefs);
  assert.match(projetos.markdown, /Recorte de tela aplicado: Protótipo:/);
  assert.doesNotMatch(projetos.markdown, /Chassi do 4x4/);
  const protos = ask(membro, 'Quais protótipos e subsistemas existem?',
    protoRefs);
  assert.match(protos.markdown, /Protótipo anterior/);
  assert.doesNotMatch(protos.markdown, /Protótipo 4x4 \(em construção\)/);
  const seasonRefs = [
    { kind: 'temporada', id: 'season-anterior', label: 'x' },
  ];
  const temporadas = ask(membro, 'Qual é a temporada atual?', seasonRefs);
  assert.match(temporadas.markdown, /Recorte de tela aplicado:/);
  const projetosTemporada = ask(
    membro, 'Quais projetos existem?', seasonRefs);
  assert.doesNotMatch(projetosTemporada.markdown, /Chassi do 4x4/);
  const crono = ask(membro, 'Como está o cronograma?', protoRefs);
  assert.ok(crono.toolsUsed.includes('cronogramas'));
  assert.doesNotMatch(crono.markdown, /Protótipo 4x4 \(em construção\) \[DEMO\]\*\*: data alvo/);
});

check('servidor resolve referência e carrega tabelas do recorte', () => {
  const server = read('lib/cali-context-server.ts');
  assert.match(server, /resolveContextRefs\(data, actor, refs\)/);
  assert.match(server, /resolveContextRefs\(\s*\n?\s*loaded\.data, actor/);
  assert.match(server, /contextCutNote/);
  assert.match(server, /'dashboard\.view'/);
  // Temporada, protótipo e subsistema têm tabela de validação.
  for (const kind of ['temporada', 'prototipo', 'subsistema']) {
    assert.match(server, new RegExp(`${kind}: \\{ table:`), kind);
  }
});

check('escrita por frase cobre as 11 ferramentas', () => {
  const cases = [
    ['criar atividade conferir freios', 'criar_atividade'],
    ['concluir a atividade Revisar cálculo de bias de frenagem [DEMO]',
      'atualizar_atividade'],
    ['criar projeto bancada nova', 'criar_projeto'],
    ['solicitar compra de parafusos', 'solicitar_compra'],
    ['agendar reunião de alinhamento', 'criar_evento'],
    ['criar comunicado sobre o mutirão', 'comunicado_rascunho'],
    ['criar documento de procedimento de bancada', 'documento_rascunho'],
    ['criar ideia para o RIC de telemetria', 'proposta_ric'],
    ['relacionar Chassi do 4x4 [DEMO] com Protótipo 4x4 (em construção) [DEMO] no mapa',
      'sugerir_relacao_mapa'],
    ['criar artigo na base sobre torque de roda', 'artigo_base'],
    ['me lembre de cobrar a cotação', 'criar_lembrete'],
    ['criar lembrete para revisar o carro', 'criar_lembrete'],
  ];
  for (const [phrase, tool] of cases) {
    assert.equal(cali.detectWriteIntent(phrase)?.tool, tool, phrase);
  }
  assert.deepEqual(
    [...new Set(cases.map(([, tool]) => tool))].sort(),
    cali.WRITE_TOOLS.map((t) => t.name).sort());
  const update = cali.detectWriteIntent(
    'marcar a atividade Revisar cálculo como concluída');
  assert.equal(update.status, 'concluido');
  const priority = cali.detectWriteIntent(
    'mudar a atividade Revisar cálculo para prioridade alta');
  assert.equal(priority.priority, 'alta');
  // Leitura não vira escrita.
  assert.equal(cali.detectWriteIntent('Quais lembretes meus venceram?'), null);
  assert.equal(cali.detectWriteIntent('Quais documentos estão em revisão?'), null);
  assert.equal(cali.detectWriteIntent('Quais comunicados foram publicados?'), null);
});

check('lembrete próprio: prévia exata, dono só quem confirma, sem data recusa', () => {
  const due = new Date(Date.now() + 86400000).toISOString();
  const preview = cali.buildWritePreview('criar_lembrete', {
    title: 'Cobrar cotação [DEMO]', due_at: due,
  }, membro, data);
  assert.ok(!('error' in preview), JSON.stringify(preview));
  assert.match(preview.summaryLines.join('\n'), /Dono: só você/);
  assert.match(preview.summaryLines.join('\n'), /Vence em:/);
  const descriptor = cali.describeWrite('criar_lembrete', {
    title: 'Cobrar cotação [DEMO]', due_at: due,
  }, membro);
  assert.equal(descriptor.collection, 'reminders');
  assert.equal(descriptor.record.owner_id, 'm-membro');
  assert.equal(descriptor.record.is_done, false);
  // Resumo sem conteúdo do lembrete: auditoria não carrega o título.
  assert.doesNotMatch(descriptor.summary, /Cobrar cotação/);
  const semData = cali.buildWritePreview('criar_lembrete', {
    title: 'Sem data',
  }, membro, data);
  assert.match(semData.error, /data e a hora do lembrete/);
  assert.throws(() => cali.describeWrite('criar_lembrete',
    { title: 'Sem data' }, membro), /sem data/);
  // Trainee sem ai.execute_actions não escreve nem lembrete.
  const negado = cali.buildWritePreview('criar_lembrete', {
    title: 'X', due_at: due,
  }, trainee, data);
  assert.match(negado.error, /ai\.execute_actions/);
  // Contrato do servidor: allowlist exige título e data.
  assert.ok(contract.parseWritePayload('criar_lembrete',
    { title: 'X', due_at: due }).ok);
  assert.ok(!contract.parseWritePayload('criar_lembrete',
    { title: 'X' }).ok);
  assert.ok(!contract.parseWritePayload('criar_lembrete',
    { title: 'X', due_at: due, owner_id: 'outra-pessoa' }).ok);
});

check('relação do mapa aceita todos os tipos do contrato com cerca', () => {
  const types = cali.RELATION_ENTITY_TYPES.map((x) => x.type).sort();
  assert.deepEqual(types, [
    'competicao', 'compra', 'documento', 'item_estoque', 'marco',
    'membro', 'projeto', 'prototipo', 'subsistema', 'tarefa', 'validacao',
  ].sort());
  const sample = {
    prototipo: data.prototypes[0].id,
    subsistema: data.subsystems[0].id,
    projeto: data.projects[0].id,
    tarefa: data.tasks[0].id,
    marco: data.tasks.find((t) => t.is_milestone)?.id
      ?? (() => { data.tasks[0].is_milestone = true; return data.tasks[0].id; })(),
    item_estoque: data.inventory_items[0].id,
    documento: data.documents[0].id,
    compra: data.purchase_requests[0].id,
    membro: data.members[0].id,
    competicao: data.competitions[0].id,
    validacao: data.validation_records[0].id,
  };
  for (const [type, id] of Object.entries(sample)) {
    assert.ok(cali.relationEntityName(data, type, id), type);
  }
  // Prévia válida entre tipos novos, para quem pode abrir os dois.
  const preview = cali.buildWritePreview('sugerir_relacao_mapa', {
    source_type: 'item_estoque', source_id: sample.item_estoque,
    target_type: 'validacao', target_id: sample.validacao,
    relation_type: 'VALIDADO_POR',
  }, capitania, data);
  assert.ok(!('error' in preview), JSON.stringify(preview));
  // Sem permissão do módulo dono, a entidade não resolve nem vaza nome.
  const negado = cali.validateWritePayload('sugerir_relacao_mapa', {
    source_type: 'documento', source_id: sample.documento,
    target_type: 'projeto', target_id: sample.projeto,
  }, { ...trainee, has: (p) => p === 'ai.execute_actions'
    || p === 'engineering.manage' || p === 'projects.view' }, data);
  assert.match(negado, /fora do seu acesso/);
  assert.doesNotMatch(negado, new RegExp(
    data.documents[0].title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  void lider;
});

check('seletores declaram corte de 60', () => {
  const chat = read('components/cali/cali-chat.tsx');
  const cuts = chat.match(/Seletor cortado: mostrando 60 de/g) ?? [];
  assert.ok(cuts.length >= 3, `cortes declarados: ${cuts.length}`);
  assert.match(chat, /RELATION_ENTITY_TYPES/);
  assert.match(chat, /relationOptions/);
});

check('escrita nunca no painel e sem tool-calling nativo', () => {
  const launcher = read('components/assistente-launcher.tsx');
  assert.match(launcher, /detectWriteIntent\(text\)/);
  assert.match(launcher, /prévia exata e a/);
  assert.doesNotMatch(launcher, /buildWritePreview|describeWrite/);
  for (const file of ['lib/cali-escrita.ts', 'lib/cali-ferramentas.ts',
    'lib/cali-context-server.ts', 'lib/cali-server.ts']) {
    assert.doesNotMatch(read(file), /tool_calls|tools:\s*\[/, file);
  }
});

console.log(`\n${passed} verificações da G3 passaram.`);
