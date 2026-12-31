// Onda G1 do CalangoGPT: corrigir o que quebra e declarar o que falta.
// Trava de cruzamento: toda ferramenta de leitura está no mapa de
// tabelas do servidor, toda coleção do HubData nasce inicializada,
// toda pergunta de dica e toda sugestão caem em ferramenta ou em
// declaração de falta, e área sem ferramenta nunca responde outra
// área com cara de completa. Mais regressão dos defeitos 1 a 14 que
// cabem sem migration. Sem navegador, sem Supabase e sem provedor.
// Uso: npm run test:cali-g1
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'cali-g1-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(name) {
  const source = readFileSync(join(root, 'lib', `${name}.ts`), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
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
  'lembretes', 'dashboard', 'mascote-prefs', 'contexto-tela',
]) await loadTs(name);
const demo = await loadTs('demo-data');
const mascote = await loadTs('mascote');
const cali = await loadTs('cali');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const data = demo.buildDemoData();
const membro = cali.caliActor(data.members.find((m) => m.id === 'm-membro'));
const geral = [{ kind: 'geral', label: 'Geral' }];

// --- Defeito 1: cronogramas no servidor -----------------------------------

const serverSource = read('lib/cali-context-server.ts');
const toolTablesBlock = serverSource.slice(
  serverSource.indexOf('TOOL_TABLES_BY_TOOL'),
  serverSource.indexOf('TOOLS_NEEDING_MEMBERS'));
const toolTableKeys = [...toolTablesBlock.matchAll(/^  (\w+):/gm)]
  .map((m) => m[1]);

check('toda ferramenta de leitura está no mapa de tabelas do servidor', () => {
  assert.deepEqual(
    [...toolTableKeys].sort(),
    cali.READ_TOOLS.map((t) => t.name).sort());
});

check('cronogramas carrega protótipos, projetos, tarefas, semana e WIP', () => {
  const line = toolTablesBlock.match(/cronogramas: \[([^\]]+)\]/s)?.[1] ?? '';
  for (const table of ['prototypes', 'projects', 'tasks',
    'schedule_settings', 'subsystem_wip_limits']) {
    assert.ok(line.includes(`'${table}'`), table);
  }
});

check('toda coleção do HubData nasce inicializada no servidor', () => {
  const types = read('lib/types.ts');
  const hubBlock = types.slice(
    types.indexOf('export interface HubData'),
    types.indexOf('export type Collection'));
  const hubKeys = [...hubBlock.matchAll(/^  (\w+)[?:]/gm)]
    .map((m) => m[1])
    .filter((k) => k !== 'finance_dashboard'
      && k !== 'finance_dashboard_error');
  const emptyBlock = serverSource.slice(
    serverSource.indexOf('export function emptyHubData'),
    serverSource.indexOf('/** Recorte de HubData'));
  const emptyKeys = [...emptyBlock.matchAll(/'(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(emptyKeys)].sort(), [...hubKeys].sort());
  for (const key of ['schedule_settings', 'subsystem_wip_limits',
    'schedule_milestone_catalog', 'project_baselines', 'suppliers',
    'idea_events', 'idea_attachments', 'member_trajectory']) {
    assert.ok(emptyKeys.includes(key), key);
  }
});

check('tabela sensível e NAAB nunca entram; lembrete só na ferramenta própria', () => {
  for (const table of ['member_personal_data', 'member_health_data',
    'member_emergency_contacts', 'driver_records', 'candidates',
    'sponsor_contacts', 'ai_memories']) {
    assert.ok(!toolTablesBlock.includes(`'${table}'`), table);
  }
  assert.ok(!/naab/i.test(toolTablesBlock));
  // G2: reminders entra uma vez, na ferramenta de lembretes, e a
  // carga recorta pelo dono antes de qualquer leitura.
  assert.equal((toolTablesBlock.match(/'reminders'/g) ?? []).length, 1);
});

check('cronograma responde com coleções de configuração vazias', () => {
  const empty = { ...data, schedule_settings: [], subsystem_wip_limits: [] };
  const a = cali.answerLocal(
    empty, membro, 'Como está o cronograma macro e a semana?',
    'automatico', geral);
  assert.ok(a.toolsUsed.includes('cronogramas'));
  assert.match(a.markdown, /Cronogramas micro e macro/);
  assert.match(a.markdown, /Semana/);
});

// --- Declaração de falta por área ------------------------------------------

const MISSING_QUESTIONS = [
  ['naab', 'O que foi registrado no NAAB?'],
  ['pilotos', 'Qual a habilitação dos pilotos?'],
  ['candidatos', 'Quantos candidatos aguardam triagem?'],
];

check('área excluída declara a falta e não roda outra ferramenta', () => {
  for (const [area, question] of MISSING_QUESTIONS) {
    const missing = cali.detectMissingAreas(question);
    assert.ok(missing.some((a) => a.area === area), `${area}: ${question}`);
    assert.deepEqual(cali.detectReadTools(question, 'geral'), [],
      `${area} não pode cair em outra ferramenta: ${question}`);
    const a = cali.answerLocal(data, membro, question, 'automatico', geral);
    assert.deepEqual(a.toolsUsed, [], question);
    assert.match(a.markdown, /ainda sem leitura|fora do CalangoGPT por desenho/,
      question);
  }
});

check('área coberta na G2 não declara falta', () => {
  for (const question of [
    'O que o regulamento diz sobre o freio?',
    'Quais lembretes meus estão vencidos?',
    'Qual é a trajetória dela na equipe?',
    'Quem faz aniversário hoje?',
    'Qual é a temporada atual e o período dela?',
    'Quais peças sem nome existem no CAD?',
    'Quais ferramentas estão em manutenção?',
    'Quais pendências de testes e validações existem?',
    'Quantos cadastros aguardam aprovação na administração?',
  ]) {
    assert.deepEqual(cali.detectMissingAreas(question), [], question);
    assert.ok(cali.hasReadIntent(question), question);
  }
});

check('NAAB, pilotos e candidatos são excluídos por desenho', () => {
  for (const question of ['O que foi registrado no NAAB?',
    'Qual a habilitação dos pilotos?',
    'Quantos candidatos aguardam triagem?']) {
    const [area] = cali.detectMissingAreas(question);
    assert.equal(area.excluded, true, question);
    assert.match(area.message, /por desenho/, question);
  }
});

check('pergunta mista declara a exclusão e responde a parte com ferramenta', () => {
  const question = 'O que foi registrado no NAAB e quais tarefas estão atrasadas?';
  assert.ok(cali.detectMissingAreas(question)
    .some((a) => a.area === 'naab'));
  assert.ok(cali.detectReadTools(question, 'geral').includes('tarefas'));
  const a = cali.answerLocal(data, membro, question, 'automatico', geral);
  assert.match(a.markdown, /NAAB( \[\d+\])?: fora do CalangoGPT por desenho/);
  assert.ok(a.toolsUsed.includes('tarefas'));
});

check('fontes pendentes atualizadas para o que resta depois da G2', () => {
  const text = cali.PENDING_SOURCES.join('\n');
  for (const term of ['Texto do PDF do Regulamento',
    'Peças do arquivo CAD', 'Requisitos de testes',
    'NAAB', 'Pilotos', 'Candidatos']) {
    assert.ok(text.includes(term), term);
  }
  assert.doesNotMatch(text, /Checklist de competição: sem tela/);
  assert.doesNotMatch(text, /Regulamento: sem ferramenta/);
  assert.doesNotMatch(text, /Lembretes: sem ferramenta/);
});

// --- Cruzamento dica e sugestão contra ferramenta ---------------------------

check('toda pergunta de dica cai em ferramenta ou declaração de falta', () => {
  const entries = Object.entries(mascote.TIP_QUESTIONS);
  assert.ok(entries.length >= 40);
  for (const [id, question] of entries) {
    assert.ok(
      cali.detectMissingAreas(question).length > 0
        || cali.hasReadIntent(question),
      `dica ${id} sem ferramenta nem declaração: ${question}`);
  }
});

check('toda sugestão cai em ferramenta, sem declaração de falta', () => {
  for (const suggestion of cali.SUGGESTION_CATALOG) {
    assert.ok(cali.hasReadIntent(suggestion.question),
      `sugestão sem intenção: ${suggestion.question}`);
    assert.deepEqual(cali.detectMissingAreas(suggestion.question), [],
      `sugestão cai em falta: ${suggestion.question}`);
  }
});

// --- Markdown menor ----------------------------------------------------------

check('markdown preserva comparação matemática e remove tag de verdade', () => {
  assert.equal(
    cali.stripRawHtml('massa < 10 kg e folga > 2 mm'),
    'massa < 10 kg e folga > 2 mm');
  assert.ok(!cali.stripRawHtml('<script>alert(1)</script>texto')
    .includes('<script>'));
  const blocks = cali.parseMarkdownSafe(
    '## Título\n\n- pai\n  - filho\n- outro');
  const list = blocks.find((b) => b.type === 'list');
  assert.deepEqual(list.items.map((i) => i.level), [0, 1, 0]);
  assert.equal(blocks[0].type, 'heading');
});

check('base indexada linka a fonte por tipo', () => {
  assert.equal(cali.knowledgeSourceHref('artigo'),
    '/engenharia?aba=conhecimento');
  assert.equal(cali.knowledgeSourceHref('documento'),
    '/engenharia?aba=documentacao');
  assert.equal(cali.knowledgeSourceHref('comunicado'),
    '/inicio?aba=comunicados');
});

// --- Regressão de fonte dos defeitos de interface ----------------------------

check('Ctrl+K não pergunta invisível em /cali nem com launcher oculto', () => {
  const launcher = read('components/assistente-launcher.tsx');
  assert.match(launcher, /if \(!detail\?\.mode \|\| inCali \|\| !prefs\.visible\) return;/);
  const search = read('components/global-search.tsx');
  assert.match(search, /inCali/);
  assert.match(search, /assistentePrefs\.visible && assistentePrefs\.perguntarVisible\s*\n?\s*&& !inCali/);
  assert.match(search, /calango:abrir-cali/);
  // Launcher oculto continua com caminho pelo Ctrl+K.
  assert.doesNotMatch(search,
    /if \(assistenteLoaded && assistentePrefs\.visible\)/);
});

check('conversa valida especialidade, não autoenvia link e lê movimento', () => {
  const chat = read('components/cali/cali-chat.tsx');
  assert.match(chat, /validSpecialty\(initialSpecialty\)/);
  assert.match(chat, /invalidInitialSpecialty/);
  assert.doesNotMatch(chat, /void ask\(initialQuestion\)/);
  assert.match(chat, /setQuestion\(initialQuestion\)/);
  assert.match(chat, /useMascotePrefs\(currentUser\?\.id\)/);
  assert.match(chat, /updateAssistentePrefs\(\{\s*\n?\s*reducedMotion/);
  assert.doesNotMatch(chat, /aria-live="polite"/);
  // L1 (2026-12-31): histórico mora na coluna lateral, gaveta no
  // celular, sem empurrar a conversa para baixo.
  const sidebar = read('components/cali/cali-sidebar.tsx');
  assert.match(sidebar, /drawerOpen/);
  assert.match(sidebar, /Abrir conversas/);
});

check('status falho é modo não verificado, nunca local presumido', () => {
  const shared = read('components/cali/cali-shared.tsx');
  assert.match(shared, /mode: 'nao-verificado'/);
  assert.match(shared, /Modo não verificado/);
  assert.doesNotMatch(shared, /mode: 'local', externalSearchConfigured/);
  const client = read('lib/cali-client.ts');
  assert.match(client, /O servidor não respondeu/);
  assert.match(client, /memória aprovada do banco e sem registro de uso/);
});

check('rascunho salva uma vez e descartado é status restaurável', () => {
  const drafts = read('components/cali/cali-drafts-panel.tsx');
  assert.match(drafts, /disabled=\{savingPreview\}/);
  assert.match(drafts, /setPreview\(null\)/);
  assert.match(drafts, /status: 'descartado'/);
  assert.match(drafts, /Restaurar/);
  assert.match(drafts, /kindLabel\(d\.kind\)/);
});

check('base não reindexa ao abrir, declara teto e linka resultado', () => {
  const base = read('components/cali/cali-knowledge-panel.tsx');
  assert.doesNotMatch(base, /autoSyncDone|reindex\('automatica'\)/);
  assert.match(base, /40 trechos/);
  assert.match(base, /knowledgeSourceHref\(hit\.chunk\.source_type\)/);
  assert.match(base, /Abrir fonte/);
});

check('memória edita própria, declara validade e reabre com motivo', () => {
  const memory = read('components/cali/cali-memory-panel.tsx');
  assert.match(memory, /mine && memory\.status !== 'aprovada'/);
  assert.match(memory, /Validade no passado/);
  assert.match(memory, /Proposta por/);
  assert.match(memory, /Desarquivar com motivo/);
  assert.match(memory, /Motivo da rejeição/);
});

check('documento do CalangoGPT sem os erros apontados na revisão', () => {
  const doc = read('docs/calangogpt.md');
  assert.match(doc, /0064/);
  assert.match(doc, /selo de administrador não concede/);
  assert.match(doc, /Vice-capitania/);
  assert.match(doc, /incluindo Trainee/);
  assert.match(doc, /NAAB/);
  assert.match(doc, /Regulamento é hub próprio/);
  assert.match(doc, /Mapa de Dependências\s*\nmora em Projetos/);
  assert.doesNotMatch(doc, /Trainee não lê\s*\n?\s*financeiro/);
});

console.log(`\n${passed} verificações da onda G1 do CalangoGPT aprovadas.`);
