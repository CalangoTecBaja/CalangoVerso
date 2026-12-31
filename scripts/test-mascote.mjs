// Exercita o mascote companheiro (P3, Fase 9): lógica pura das dicas
// contextuais (lib/mascote.ts) e das preferências (lib/mascote-prefs.ts)
// — derivação de registros reais, permissão por módulo, sensível fora,
// coleção preguiçosa não carregada não vira "nada pendente", frequência
// e selo — mais checagens de fonte do painel (posição oposta ao
// CalangoGPT, z-index menor, Esc/foco, movimento reduzido, alvo de
// toque, montagem dinâmica no shell e seção em Configurações).
// Sem navegador e sem Supabase. Uso: npm run test:mascote
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'mascote-test-'));
prepararModulosPuros(root, tmp);

const MODULES = [
  'types', 'preferences', 'schedule', 'ric', 'format', 'permissions',
  'hierarquia', 'nav', 'birthdays', 'seasons', 'lembretes',
  'subsistema-secoes', 'dashboard', 'cad', 'subsystem-pages', 'regulamento', 'mascote-prefs',
  'contexto-tela', 'conta-oculta', 'text',
  'mascote',
];

async function loadTs(name) {
  let source = readFileSync(join(root, 'lib', `${name}.ts`), 'utf8');
  for (const dep of MODULES) {
    source = source.replaceAll(`from './${dep}'`, `from './${dep}.mjs'`);
  }
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, `${name}.mjs`);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

const loadedModules = {};
for (const name of MODULES.slice(0, -3)) {
  loadedModules[name] = await loadTs(name);
}
const preferences = loadedModules.preferences;
const perms = loadedModules.permissions;
const prefsLib = await loadTs('mascote-prefs');
const contexto = await loadTs('contexto-tela');
const mascote = await loadTs('mascote');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const DAY = 86400000;
const now = new Date(2026, 11, 24, 12, 0, 0).getTime();
const iso = (offsetDays) => new Date(now + offsetDays * DAY).toISOString();

const member = (over = {}) => ({
  id: 'u1', full_name: 'Ana Teste', email: 'ana@exemplo', roles: ['membro'],
  subsystem_ids: ['sub-a'], primary_subsystem_id: 'sub-a', status: 'ativo',
  created_at: iso(-90), ...over,
});
const task = (over = {}) => ({
  id: 't', title: 'Tarefa', status: 'a_fazer', priority: 'media',
  assignee_ids: ['u1'], subsystem_id: 'sub-a', is_milestone: false,
  depends_on_ids: [], created_at: iso(-10), ...over,
});
const emptyData = (over = {}) => ({
  seasons: [], members: [], prototypes: [], subsystems: [], projects: [],
  tasks: [], task_comments: [], task_checklist_items: [], task_links: [],
  task_history: [], announcements: [], events: [], inventory_items: [],
  inventory_transactions: [], tools: [], purchase_requests: [],
  financial_transactions: [], sponsors: [], competitions: [],
  driver_records: [], recruitment_processes: [], candidates: [],
  knowledge_articles: [], documents: [], validation_records: [],
  nonconformities: [], notifications: [], ideas: [], idea_votes: [],
  reminders: [], entity_relationships: [], task_dependencies: [],
  graph_views: [], graph_node_positions: [], impact_simulations: [],
  member_personal_data: [], member_health_data: [],
  member_emergency_contacts: [], member_history: [],
  sensitive_access_logs: [], member_data_requests: [],
  member_completeness: [], member_birthdays: [],
  ai_conversations: [], ai_messages: [],
  ai_memories: [], ai_action_runs: [], ai_audit_logs: [],
  ai_usage_records: [], ai_knowledge_chunks: [], ai_drafts: [],
  ai_settings: [], ...over,
});
const hasFor = (user) => {
  const set = perms.memberPermissions(user);
  return (p) => set.has(p);
};
const tipsFor = (data, user, pathname, over = {}) => mascote.mascoteTips({
  data, user, has: hasFor(user), pathname, now, ...over,
});
const ids = (result) => result.tips.map((t) => t.id);

const richData = emptyData({
  subsystems: [{
    id: 'sub-a', name: 'Freios', slug: 'freios', sort_order: 1,
    is_active: true, leader_id: 'u2',
  }],
  tasks: [
    task({ id: 't-atrasada', title: 'Trocar pastilha', due_at: iso(-2) }),
    task({ id: 't-prazo', title: 'Relatório', due_at: iso(3) }),
    task({
      id: 't-marco', title: 'Marco pré-teste', is_milestone: true,
      due_at: iso(5), assignee_ids: ['u2'],
    }),
  ],
  inventory_items: [{
    id: 'inv-1', name: 'Pastilha de freio', category: 'Freios', unit: 'par',
    quantity: 0, min_quantity: 2, location: 'Prateleira C1',
    is_active: true, created_at: iso(-20),
  }],
  reminders: [{
    id: 'r1', title: 'Conferir EPI', due_at: iso(-1), assignee_id: 'u1',
    is_done: false, created_at: iso(-5),
  }],
  notifications: [{
    id: 'n1', title: 'Aviso', user_id: 'u1', is_read: false,
    created_at: iso(-1),
  }],
  financial_transactions: [{
    id: 'f1', description: 'Inscrição secreta', category: 'Competição',
    type: 'despesa', amount: 3200, status: 'previsto', due_at: iso(-3),
    created_at: iso(-9),
  }],
  purchase_requests: [{
    id: 'p1', title: 'Parafusos M8', estimated_value: 90,
    status: 'solicitada', requested_by: 'u2', created_at: iso(-4),
    subsystem_id: 'sub-a',
  }],
});

check('preferências unificadas: padrão, parse tolerante e chave por usuário', () => {
  const padrao = {
    visible: true, dicasVisible: true, perguntarVisible: true, ultimoModo: 'dicas', frequency: 'importantes',
    silenced: false, reducedMotion: false,
  };
  assert.deepEqual(prefsLib.parseMascotPrefs(null), padrao);
  assert.deepEqual(prefsLib.parseMascotPrefs('lixo'), padrao);
  assert.deepEqual(
    prefsLib.parseMascotPrefs('{"visible":false,"frequency":"importantes"}'),
    { ...padrao, visible: false, frequency: 'importantes' });
  assert.deepEqual(
    prefsLib.parseMascotPrefs('{"frequency":"toda-hora"}'), padrao);
  // Mesmo padrão das demais preferências P3 (lib/preferences.ts).
  assert.equal(prefsLib.mascotePrefsKey('u1'), 'calangoverso-mascote-v1:u1');
  assert.notEqual(prefsLib.mascotePrefsKey('u1'), prefsLib.mascotePrefsKey('u2'));
});

check('frequência filtra dicas; selo só acionável; desligado esvazia', () => {
  const tips = [
    { id: 'a', importance: 'importante', actionable: true, count: 1 },
    { id: 'b', importance: 'normal', actionable: false, count: 1 },
    { id: 'c', importance: 'normal', actionable: true, count: 1 },
  ];
  assert.equal(mascote.filterTipsByFrequency(tips, 'sempre').length, 3);
  assert.deepEqual(
    mascote.filterTipsByFrequency(tips, 'importantes').map((t) => t.id),
    ['a']);
  assert.equal(mascote.filterTipsByFrequency(tips, 'desligado').length, 0);
  // Informativa nunca acende o selo, mesmo em "todas as dicas".
  assert.equal(mascote.mascotBadgeCount(tips, 'sempre'), 2);
  assert.equal(mascote.mascotBadgeCount(tips, 'importantes'), 1);
  assert.equal(mascote.mascotBadgeCount(tips, 'desligado'), 0);
});

check('dashboard: dicas reais, importantes primeiro, total real', () => {
  const user = member({ roles: ['capitania'] });
  const result = tipsFor(richData, user, '/inicio', {
    aba: 'dashboard', pendingRegistrationsCount: 2,
  });
  assert.equal(result.screenLabel, 'Início › Dashboard');
  // Lista completa com total real; o painel corta em MASCOT_MAX_TIPS.
  assert.equal(result.totalTips, result.tips.length);
  assert.ok(result.totalTips > mascote.MASCOT_MAX_TIPS);
  assert.deepEqual(ids(result).slice(0, mascote.MASCOT_MAX_TIPS),
    ['minhas-atrasadas', 'cadastros-pendentes', 'proximo-marco']);
  assert.match(result.tips[0].title, /1 atividade sua em atraso/);
  assert.match(result.tips[0].detail, /Trocar pastilha/);
  assert.equal(result.tips[0].href, '/inicio?aba=minhas-atividades');
  assert.match(result.tips[1].title, /2 cadastros aguardando/);
  assert.equal(result.tips[2].importance, 'importante'); // marco em 5 dias
});

check('sem registro: lista vazia e fallback honesto, sem número inventado', () => {
  const result = tipsFor(emptyData(), member(), '/projetos');
  assert.deepEqual(result.tips, []);
  assert.match(result.emptyText, /Nada pendente em Projetos para o seu acesso/);
  assert.doesNotMatch(result.emptyText, /\d/);
});

check('permissão manda: trainee não vê estoque/compras nem lançamento financeiro', () => {
  const trainee = member({ roles: ['trainee'] });
  const estoque = tipsFor(richData, trainee, '/oficina-e-estoque',
    { aba: 'estoque' });
  assert.ok(!ids(estoque).includes('estoque-minimo'));
  const financeiro = tipsFor(richData, trainee, '/financeiro',
    { aba: 'financeiro' });
  // Dashboard agregado aberto, dicas de lançamento continuam restritas.
  assert.equal(financeiro.screenLabel, 'Financeiro');
  assert.ok(ids(financeiro).includes('minhas-atrasadas'));
  for (const restricted of [
    'financeiro-previstos-vencidos', 'compras-aprovacao', 'estoque-minimo',
  ]) {
    assert.ok(!ids(financeiro).includes(restricted),
      `trainee não vê ${restricted}`);
  }
  assert.doesNotMatch(JSON.stringify(financeiro.tips),
    /3200|Inscrição secreta|Pastilha/);
  const membro = member();
  const compras = tipsFor(richData, membro, '/financeiro', { aba: 'compras' });
  assert.ok(!ids(compras).includes('compras-aprovacao'),
    'membro sem purchases.approve não vê fila de aprovação');
});

check('financeiro com permissão: só contagem, sem valor nem descrição', () => {
  const gerente = member({ roles: ['gerente'] });
  assert.ok(!ids(tipsFor(richData, gerente, '/financeiro',
    { aba: 'financeiro' })).includes('financeiro-previstos-vencidos'),
    'gerente sem financeiro global não vê a dica');
  const result = tipsFor(richData, member({ roles: ['vice-capitania'] }),
    '/financeiro',
    { aba: 'financeiro' });
  const tip = result.tips.find((t) => t.id === 'financeiro-previstos-vencidos');
  assert.ok(tip);
  assert.match(tip.title, /1 lançamento previsto vencido/);
  assert.doesNotMatch(`${tip.title} ${tip.detail}`, /3200|Inscrição secreta|R\$/);
  const aprovacao = tipsFor(richData, gerente, '/financeiro', { aba: 'compras' });
  assert.ok(ids(aprovacao).includes('compras-aprovacao'));
  assert.doesNotMatch(
    JSON.stringify(aprovacao.tips), /90|estimated/);
});

check('cadastros pendentes só para o comando (members.approve)', () => {
  for (const roles of [['capitania'], ['vice-capitania']]) {
    const result = tipsFor(richData, member({ roles }), '/administracao',
      { aba: 'administracao', pendingRegistrationsCount: 3 });
    assert.ok(ids(result).includes('cadastros-pendentes'), roles.join(','));
  }
  const selo = member({ roles: ['membro'], is_system_admin: true });
  const result = tipsFor(richData, selo, '/administracao',
    { aba: 'administracao', pendingRegistrationsCount: 3 });
  assert.ok(!ids(result).includes('cadastros-pendentes'),
    'selo técnico não vê a fila de aprovação');
});

check('coleção preguiçosa não carregada não gera dica nem vazio falso', () => {
  const data = emptyData({
    tools: [{
      id: 'tool-1', name: 'Paquímetro', category: 'Medição',
      location: 'Armário 1', status: 'manutencao', created_at: iso(-30),
    }],
    driver_records: [{
      id: 'd1', name: 'Piloto X', license_expires_at: iso(-5),
      medical_clearance_at: iso(-30), training_hours: 10,
      created_at: iso(-60),
    }],
  });
  const gerente = member({ roles: ['gerente'] });
  const semCarga = tipsFor(data, gerente, '/oficina-e-estoque',
    { aba: 'ferramentas' });
  assert.ok(!ids(semCarga).includes('ferramentas-manutencao'));
  const comCarga = tipsFor(data, gerente, '/oficina-e-estoque',
    { aba: 'ferramentas', loadedCollections: ['tools'] });
  assert.ok(ids(comCarga).includes('ferramentas-manutencao'));

  const piloto = member({ roles: ['orientador'] });
  const pilotos = tipsFor(data, piloto, '/equipe',
    { aba: 'pilotos', loadedCollections: ['driver_records'] });
  const tip = pilotos.tips.find((t) => t.id === 'pilotos-habilitacao');
  assert.ok(tip);
  assert.equal(tip.importance, 'importante'); // já vencida
  assert.doesNotMatch(`${tip.title} ${tip.detail}`, /Piloto X|médic|aptid/i);
});

check('estoque: zerado é importante e detalhe traz localização real', () => {
  const result = tipsFor(richData, member(), '/oficina-e-estoque',
    { aba: 'estoque' });
  const tip = result.tips.find((t) => t.id === 'estoque-minimo');
  assert.ok(tip);
  assert.equal(tip.importance, 'importante');
  assert.match(tip.detail, /Pastilha de freio: 0\/2 par em Prateleira C1/);
});

check('RIC: espera e velha derivadas da regra dos 30 dias', () => {
  const data = emptyData({
    ideas: [
      {
        id: 'i1', title: 'Nova', status: 'em_espera',
        waiting_since: iso(-2), created_at: iso(-2),
      },
      {
        id: 'i2', title: 'Antiga', status: 'em_espera',
        waiting_since: iso(-40), created_at: iso(-40),
      },
    ],
  });
  const result = tipsFor(data, member(), '/ideias');
  const tip = result.tips.find((t) => t.id === 'ric-espera');
  assert.ok(tip);
  assert.equal(tip.importance, 'importante');
  assert.match(tip.detail, /1 em espera.*1 há 30 dias ou mais/);
});

check('todas as telas mapeadas respondem sem erro e com total real', () => {
  const admin = member({ roles: ['capitania'], is_system_admin: true });
  const loaded = [
    'tools', 'sponsors', 'driver_records', 'recruitment_processes',
    'ai_memories', 'ai_drafts',
  ];
  const screens = [
    ['/inicio', 'dashboard'], ['/inicio', 'minhas-atividades'],
    ['/inicio', 'calendario'], ['/inicio', 'comunicados'],
    ['/inicio', 'lembretes'], ['/projetos', null], ['/cali', 'conversa'],
    ['/cali', 'memoria'], ['/cali', 'rascunhos'], ['/cali', 'base-indexada'],
    ['/cali', 'controle'], ['/ideias', null], ['/prototipos', null],
    ['/subsistemas', null], ['/engenharia', 'modelo-cad'],
    ['/projetos', 'mapa-dependencias'], ['/engenharia', 'documentacao'],
    ['/engenharia', 'testes'], ['/engenharia', 'conhecimento'],
    ['/oficina-e-estoque', 'oficina'], ['/oficina-e-estoque', 'ferramentas'],
    ['/oficina-e-estoque', 'estoque'], ['/financeiro', 'financeiro'],
    ['/financeiro', 'compras'], ['/financeiro', 'patrocinios'],
    ['/equipe', 'membros'], ['/equipe', 'pilotos'],
    ['/equipe', 'processos-seletivos'], ['/competicoes', null],
    ['/administracao', 'relatorios'], ['/administracao', 'configuracoes'],
    ['/administracao', 'administracao'], ['/administracao', 'status'],
  ];
  for (const [pathname, aba] of screens) {
    const result = tipsFor(richData, admin, pathname, {
      aba, loadedCollections: loaded, pendingRegistrationsCount: 1,
    });
    assert.equal(result.totalTips, result.tips.length);
    assert.equal(new Set(ids(result)).size, result.tips.length,
      `${pathname}?aba=${aba} sem dica duplicada`);
    assert.ok(result.screenLabel.length > 0);
    for (const tip of result.tips) {
      assert.ok(tip.href.startsWith('/'), `${tip.id} href interno`);
      assert.ok(tip.title && tip.detail && tip.actionLabel);
      assert.equal(typeof tip.actionable, 'boolean', `${tip.id} acionável`);
      assert.equal(typeof tip.count, 'number', `${tip.id} contagem`);
      assert.ok(mascote.TIP_QUESTIONS[tip.id],
        `${tip.id} tem pergunta de catálogo`);
    }
  }
  // Rota desconhecida: dicas pessoais, sem quebrar.
  const unknown = tipsFor(richData, admin, '/rota-que-nao-existe');
  assert.ok(ids(unknown).includes('minhas-atrasadas'));
});

check('sensível nunca é lido pela lógica de dicas', () => {
  const source = readFileSync(join(root, 'lib/mascote.ts'), 'utf8');
  for (const forbidden of [
    'member_personal_data', 'member_health_data',
    'member_emergency_contacts', 'medical_clearance_at',
    'sensitive_access_logs', 'estimated_value', '.amount', 'blood_type',
    'allergy',
  ]) {
    assert.ok(!source.includes(forbidden),
      `lib/mascote.ts não referencia ${forbidden}`);
  }
});

check('launcher único: um botão, dois modos, a11y e toque', () => {
  const panel = readFileSync(
    join(root, 'components/assistente-launcher.tsx'), 'utf8');
  assert.ok(!existsSync(join(root, 'components/mascote-companheiro.tsx')),
    'companheiro antigo removido');
  assert.ok(!existsSync(join(root, 'components/cali/cali-widget.tsx')),
    'widget antigo removido');
  assert.match(panel, /relative z-40 shrink-0 print:hidden/, 'launcher integrado ao cabeçalho');
  assert.match(panel, /absolute right-0 top-full mt-2/, 'painel abre sob o botão');
  assert.doesNotMatch(panel, /fixed bottom-/,
    'botão fechado não cobre o conteúdo');
  assert.match(panel, /\/mascote-calangotec\.png/, 'mascote oficial');
  assert.match(panel, /aria-expanded=\{open\}/);
  assert.match(panel, /aria-controls="assistente-painel"/);
  assert.match(panel, /role="dialog"/);
  assert.match(panel, /role="group"/, 'modos Dicas e Perguntar sem tablist falso');
  assert.match(panel, /aria-pressed=\{effectiveMode === 'dicas'\}/);
  assert.match(panel, /aria-pressed=\{effectiveMode === 'perguntar'\}/);
  assert.match(panel, /e\.key !== 'Escape'/, 'Esc fecha');
  assert.match(panel, /aria-modal="true"/,
    'Esc de modal aberto não fecha o assistente');
  assert.match(panel, /closeRef\.current\?\.focus\(\)/, 'foco entra no painel');
  assert.match(panel, /toggleRef\.current\?\.focus\(\)/, 'foco volta ao botão');
  assert.match(panel, /h-11 w-11/, 'alvo de toque de 44px no móvel');
  assert.doesNotMatch(panel, /lg:h-14 lg:w-14/, 'mesmo alvo de 44px no desktop');
  assert.match(panel, /motion-reduce:transition-none/);
  assert.match(panel, /motion-reduce:hover:scale-100/);
  assert.match(panel, /w-\[min\(calc\(100vw-1\.5rem\),380px\)\]/,
    'painel cabe no celular');
  assert.match(panel, /max-h-\[min\(600px,calc\(100dvh-14rem/,
    'altura limitada pela área segura');
  assert.match(panel, /overflow-y-auto/);
  assert.match(panel, /print:hidden/, 'fora da impressão');
  assert.match(panel, /inCali/, 'launcher some em /cali');
  assert.match(panel, /ultimoModo/, 'abre lembrando o último modo');
  assert.match(panel, /briefingFromTips/, 'briefing nasce das dicas');
  assert.match(panel, /Resumo do dia/);
  assert.match(panel, /Perguntar sobre esta dica/);
  assert.match(panel, /questionForTip\(tip\.id\)/,
    'pergunta só do catálogo');
  assert.doesNotMatch(panel, /question: tip\.(title|detail)/,
    'título/detalhe nunca viram pergunta');
  assert.match(panel, /detectWriteIntent/,
    'escrita não executa no painel');
  assert.match(panel, /prévia exata/,
    'escrita leva para a conversa completa declarando');
  assert.doesNotMatch(panel, /system:/, 'cliente nunca fornece system');
});

check('montagem dinâmica no shell e seção em Configurações', () => {
  const shell = readFileSync(join(root, 'components/shell.tsx'), 'utf8');
  assert.match(shell, /dynamic\(\s*\(\) => import\('\.\/assistente-launcher'\)/);
  assert.equal(shell.split('<AssistenteLauncher />').length - 1, 1, 'um launcher só montado');
  assert.ok(shell.indexOf('<AssistenteLauncher />') < shell.indexOf('</header>'), 'launcher no cabeçalho');
  assert.doesNotMatch(shell, /CaliWidget|MascoteCompanheiro/,
    'launchers antigos fora do shell');
  const sistema = readFileSync(
    join(root, 'components/modules/sistema.tsx'), 'utf8');
  assert.match(sistema, /title="Assistente: Dicas e CalangoGPT"/);
  assert.match(sistema, /<AssistentePrefsControls userId=\{currentUser\.id\} \/>/);
  const prefsUi = readFileSync(
    join(root, 'components/mascote-prefs.tsx'), 'utf8');
  assert.match(prefsUi, /assistenteStorageKey\(userId\)/);
  assert.match(prefsUi, /ASSISTENTE_PREFS_EVENT/,
    'sincroniza painel × configurações');
  assert.match(prefsUi, /'storage'/, 'sincroniza entre abas');
});

check('migração unificada sem ressuscitar ocultada (AssistentePrefs)', () => {
  // Fonte única em lib/preferences.ts: as três chaves antigas migram
  // sem ressuscitar presença ocultada, incluindo as dicas do mapa.
  const migrado = preferences.resolveAssistentePrefs({
    mascote: '{"visible":false,"frequency":"importantes"}',
    widget: '{"hidden":true,"reducedMotion":true}',
    mapaOff: '1',
  });
  assert.equal(migrado.mascoteVisivel, false);
  assert.equal(migrado.calangoGptVisivel, false);
  assert.equal(migrado.dicasMapaVisiveis, true);
  assert.equal(migrado.quaisDicas, 'desligado');
  assert.equal(migrado.movimentoReduzido, true);
  // Unificada válida vence: antiga não ressuscita nem oculta.
  const unificado = preferences.resolveAssistentePrefs({
    unificado: '{"mascoteVisivel":true,"calangoGptVisivel":true}',
    widget: '{"hidden":true}',
  });
  assert.equal(unificado.calangoGptVisivel, true);
  // Silêncio desliga a frequência efetiva sem apagar a escolha.
  assert.equal(preferences.frequenciaEfetiva(
    { ...migrado, silencio: true }), 'desligado');
  assert.equal(preferences.frequenciaEfetiva(migrado), 'desligado');
  // O hook dos painéis lê e escreve nessa fonte, não numa paralela.
  const prefsUi = readFileSync(
    join(root, 'components/mascote-prefs.tsx'), 'utf8');
  assert.match(prefsUi, /readAssistentePrefs\(userId\)/);
  assert.match(prefsUi, /writeAssistentePrefs\(userId, next\)/);
  assert.match(prefsUi, /ASSISTENTE_PREFS_EVENT/);
});

check('vazio honesto: carregando, erro e coleção não carregada', () => {
  const carregando = tipsFor(emptyData(), member(), '/projetos',
    { loading: true });
  assert.equal(carregando.dataState, 'carregando');
  assert.doesNotMatch(carregando.emptyText, /Nada pendente/);
  const erro = tipsFor(emptyData(), member(), '/projetos',
    { loadError: true });
  assert.equal(erro.dataState, 'erro');
  assert.doesNotMatch(erro.emptyText, /Nada pendente/);
  const parcial = tipsFor(emptyData(), member({ roles: ['gerente'] }),
    '/oficina-e-estoque', { aba: 'ferramentas' });
  assert.equal(parcial.dataState, 'parcial');
  assert.doesNotMatch(parcial.emptyText, /Nada pendente/);
  const pronto = tipsFor(emptyData(), member(), '/projetos');
  assert.equal(pronto.dataState, 'pronto');
  assert.match(pronto.emptyText, /Nada pendente/);
});

check('notificações contam só as do destinatário ou gerais', () => {
  const data = emptyData({
    notifications: [
      { id: 'n1', title: 'Minha', user_id: 'u1', is_read: false, created_at: iso(-1) },
      { id: 'n2', title: 'De outra pessoa', user_id: 'u2', is_read: false, created_at: iso(-1) },
      { id: 'n3', title: 'Geral', is_read: false, created_at: iso(-1) },
      { id: 'n4', title: 'Lida', user_id: 'u1', is_read: true, created_at: iso(-1) },
    ],
  });
  const result = tipsFor(data, member(), '/inicio', { aba: 'comunicados' });
  const tip = result.tips.find((t) => t.id === 'notificacoes-nao-lidas');
  assert.ok(tip);
  assert.match(tip.title, /2 notificações não lidas/);
});

check('retiradas descontam devolução da própria pessoa', () => {
  const item = {
    id: 'inv-1', name: 'Chave de boca', category: 'Ferramentas',
    unit: 'un', quantity: 3, min_quantity: 1, location: 'Gaveta 2',
    is_active: true, created_at: iso(-30),
  };
  const move = (over) => ({
    id: 'm', item_id: 'inv-1', quantity: 1, balance_after: 0,
    performed_by: 'u1', created_at: iso(-1), ...over,
  });
  const devolvido = emptyData({
    inventory_items: [item],
    inventory_transactions: [
      move({ id: 'm1', type: 'retirada', quantity: 5 }),
      move({ id: 'm2', type: 'devolucao', quantity: 5 }),
    ],
  });
  const semDica = tipsFor(devolvido, member(), '/oficina-e-estoque',
    { aba: 'estoque' });
  assert.ok(!ids(semDica).includes('minhas-retiradas'),
    'devolveu tudo: sem dica');
  const parcial = emptyData({
    inventory_items: [item],
    inventory_transactions: [
      move({ id: 'm1', type: 'retirada', quantity: 5 }),
      move({ id: 'm2', type: 'devolucao', quantity: 2 }),
      move({ id: 'm3', type: 'retirada', quantity: 4, performed_by: 'u2' }),
    ],
  });
  const result = tipsFor(parcial, member(), '/oficina-e-estoque',
    { aba: 'estoque' });
  const tip = result.tips.find((t) => t.id === 'minhas-retiradas');
  assert.ok(tip);
  assert.equal(tip.count, 3);
  assert.match(tip.title, /3 unidades/);
  assert.match(tip.detail, /descontadas as devoluções/);
});

check('evento de ontem não aparece como próximo; o de hoje aparece', () => {
  const ontem = emptyData({
    events: [{
      id: 'e1', title: 'Reunião de ontem', starts_at: iso(-1),
      created_at: iso(-5),
    }],
  });
  const sem = tipsFor(ontem, member(), '/inicio', { aba: 'calendario' });
  assert.ok(!ids(sem).includes('proximo-evento'));
  const hoje = emptyData({
    events: [{
      id: 'e2', title: 'Reunião de hoje', starts_at: iso(0),
      created_at: iso(-5),
    }],
  });
  const com = tipsFor(hoje, member(), '/inicio', { aba: 'calendario' });
  const tip = com.tips.find((t) => t.id === 'proximo-evento');
  assert.ok(tip);
  assert.match(tip.detail, /Hoje/);
});

check('habilitação vencida fora do título de vencendo', () => {
  const data = emptyData({
    driver_records: [
      { id: 'd1', name: 'Piloto A', license_expires_at: iso(-10), created_at: iso(-60) },
      { id: 'd2', name: 'Piloto B', license_expires_at: iso(30), created_at: iso(-60) },
    ],
  });
  const result = tipsFor(data, member({ roles: ['capitania'] }), '/equipe',
    { aba: 'pilotos', loadedCollections: ['driver_records'] });
  const tip = result.tips.find((t) => t.id === 'pilotos-habilitacao');
  assert.ok(tip);
  assert.match(tip.title, /1 habilitação de piloto já vencida/);
  assert.doesNotMatch(tip.title, /vencendo/);
  assert.match(tip.detail, /Outras 1 vencendo/);
  assert.doesNotMatch(`${tip.title} ${tip.detail}`, /Piloto [AB]/);
});

check('aniversário hoje e semana: nome e dia/mês, nunca ano', () => {
  const data = emptyData({
    members: [
      member({ id: 'u1' }),
      member({ id: 'u2', full_name: 'Bia Aniversariante' }),
      member({ id: 'u3', full_name: 'Caio Semana' }),
      member({ id: 'u4', full_name: 'Duda Arquivada', status: 'arquivado' }),
    ],
    member_birthdays: [
      { member_id: 'u2', birth_day: 24, birth_month: 12 },
      { member_id: 'u3', birth_day: 27, birth_month: 12 },
      { member_id: 'u4', birth_day: 24, birth_month: 12 },
    ],
  });
  const result = tipsFor(data, member(), '/inicio', { aba: 'dashboard' });
  const hoje = result.tips.find((t) => t.id === 'aniversario-hoje');
  assert.ok(hoje);
  assert.match(hoje.title, /Bia Aniversariante/);
  assert.match(hoje.detail, /24\/12/);
  assert.doesNotMatch(`${hoje.title} ${hoje.detail}`, /2026|Duda/);
  const semana = result.tips.find((t) => t.id === 'aniversario-semana');
  assert.ok(semana);
  assert.match(semana.detail, /Caio Semana/);
  assert.equal(semana.actionable, false);
  // Sem permissão de diretório, nenhum aniversário.
  const semPermissao = mascote.mascoteTips({
    data, user: member(), pathname: '/inicio', aba: 'dashboard', now,
    has: (p) => p !== 'members.view_directory',
  });
  assert.ok(!ids(semPermissao).includes('aniversario-hoje'));
  assert.ok(!ids(semPermissao).includes('aniversario-semana'));
});

check('competição próxima, em andamento e encerrada; sem duplicar marco', () => {
  const comp = (over) => ({
    id: 'c1', name: 'Baja SAE Brasil', location: 'Piracicaba',
    status: 'confirmada', created_at: iso(-90), ...over,
  });
  const proxima = tipsFor(
    emptyData({ competitions: [comp({ starts_at: iso(10) })] }),
    member(), '/competicoes');
  const tip = proxima.tips.find((t) => t.id === 'proxima-competicao');
  assert.ok(tip);
  assert.equal(tip.importance, 'importante');
  assert.match(tip.detail, /Em 10 dias/);
  // Mesmo fato não entra duas vezes (marco de competição + competição).
  assert.equal(
    proxima.tips.filter((t) => /competição/i.test(t.title)).length, 1);
  const andamento = tipsFor(
    emptyData({
      competitions: [comp({ starts_at: iso(-2), ends_at: iso(1) })],
    }),
    member(), '/competicoes');
  assert.match(
    andamento.tips.find((t) => t.id === 'proxima-competicao').title,
    /em andamento/);
  const encerrada = tipsFor(
    emptyData({
      competitions: [comp({ starts_at: iso(-5), ends_at: iso(-3) })],
    }),
    member(), '/competicoes');
  assert.ok(!ids(encerrada).includes('proxima-competicao'));
  // Sem competitions.view, nada.
  const semPermissao = mascote.mascoteTips({
    data: emptyData({ competitions: [comp({ starts_at: iso(3) })] }),
    user: member(), pathname: '/competicoes', now,
    has: (p) => p !== 'competitions.view',
  });
  assert.ok(!ids(semPermissao).includes('proxima-competicao'));
});

check('dispensar e adiar: prazo, piora e parse tolerante', () => {
  const tip = { id: 'estoque-minimo', count: 2 };
  const adiada = [{ id: tip.id, dismissedAt: now, count: 2, snoozeUntil: now + 3 * DAY }];
  assert.equal(prefsLib.isTipSilenced(tip, adiada, now + DAY), true);
  assert.equal(prefsLib.isTipSilenced(tip, adiada, now + 4 * DAY), false);
  const dispensada = [{ id: tip.id, dismissedAt: now, count: 2 }];
  assert.equal(prefsLib.isTipSilenced(tip, dispensada, now + DAY), true);
  // Piorou: volta antes do prazo.
  assert.equal(
    prefsLib.isTipSilenced({ ...tip, count: 5 }, dispensada, now + DAY),
    false);
  // Prazo de volta vencido: reaparece mesmo sem piorar.
  assert.equal(
    prefsLib.isTipSilenced(tip, dispensada, now + 31 * DAY), false);
  assert.deepEqual(prefsLib.parseTipDismissals('lixo'), []);
  assert.deepEqual(
    prefsLib.parseTipDismissals('[{"id":"x","dismissedAt":1,"count":2,"titulo":"segredo"}]'),
    [{ id: 'x', dismissedAt: 1, count: 2 }]);
  assert.equal(
    prefsLib.tipDismissalsKey('u1'), 'calangoverso-dicas-dispensadas-v1:u1');
  // applyTipDismissals remove só a calada.
  const tips = [
    { id: 'estoque-minimo', count: 2 }, { id: 'outra', count: 1 },
  ];
  assert.deepEqual(
    mascote.applyTipDismissals(tips, dispensada, now).map((t) => t.id),
    ['outra']);
});

check('pergunta sobre a dica é de catálogo, nunca do título', () => {
  for (const [id, question] of Object.entries(mascote.TIP_QUESTIONS)) {
    assert.ok(question.length > 10, id);
    assert.doesNotMatch(question, /—/, `${id} sem travessão`);
  }
  assert.equal(mascote.questionForTip('estoque-minimo'),
    mascote.TIP_QUESTIONS['estoque-minimo']);
  assert.match(mascote.questionForTip('id-desconhecido'), /pendências/);
  // Contrato de integração documentado nas constantes.
  assert.equal(prefsLib.PERGUNTA_DICA_STORAGE_KEY,
    'calango:pergunta-pronta');
  assert.deepEqual(
    prefsLib.parsePerguntaDica('{"question":"Oi?","tipId":"x","createdAt":1}'),
    { question: 'Oi?', tipId: 'x', createdAt: 1 });
  assert.equal(prefsLib.parsePerguntaDica('lixo'), null);
});

check('contexto de tela: permissão manda e especialidade é sugestão', () => {
  const membro = member();
  const has = hasFor(membro);
  const estoque = contexto.screenContext({
    pathname: '/oficina-e-estoque', aba: 'estoque', has,
  });
  assert.equal(estoque.screenLabel, 'Oficina e estoque › Estoque');
  assert.equal(estoque.suggestedSpecialty, 'engenharia');
  assert.deepEqual(estoque.references, []);
  const trainee = member({ roles: ['trainee'] });
  const dashboard = contexto.screenContext({
    pathname: '/financeiro', aba: 'financeiro', has: hasFor(trainee),
  });
  assert.equal(dashboard.permitted, true);
  assert.equal(dashboard.tabSlug, 'financeiro');
  assert.equal(dashboard.suggestedSpecialty, 'financeiro');
  const restrita = contexto.screenContext({
    pathname: '/financeiro', aba: 'patrocinios', has: hasFor(trainee),
  });
  assert.equal(restrita.permitted, false);
  assert.equal(restrita.tabSlug, null);
  assert.equal(restrita.suggestedSpecialty, null);
  assert.equal(restrita.screenLabel, 'Financeiro');
  const fora = contexto.screenContext({
    pathname: '/rota-que-nao-existe', has,
  });
  assert.equal(fora.hubSlug, null);
  assert.equal(fora.screenLabel, 'Calangoverso');
});

check('convivência: painel único, Ctrl+K e briefing das dicas', () => {
  const panel = readFileSync(
    join(root, 'components/assistente-launcher.tsx'), 'utf8');
  assert.match(panel, /ABRIR_ASSISTENTE_EVENT/, 'Ctrl+K abre o painel');
  assert.match(panel, /focusInside/, 'clique fora preserva foco');
  assert.match(panel, /focusMain/, 'ocultar preserva foco');
  assert.match(panel, /density-card/, 'densidade confortável');
  assert.match(panel, /safe-area-inset-bottom/, 'área segura');
  assert.match(panel, />\s*Assistente\s*</, 'rótulo único do launcher');
  assert.match(panel, /frequency !== 'desligado'/,
    'sem cálculo desligado');
  assert.match(panel, /setAnswer\(null\)/, 'limpa ao trocar de tela');
  assert.match(panel, /perguntarVisible/, 'modo oculto não ressuscita');
  assert.match(panel, /silenced/, 'silêncio vale para sugestões');
  const search = readFileSync(
    join(root, 'components/global-search.tsx'), 'utf8');
  assert.match(search, /Perguntar ao CalangoGPT/,
    'ação explícita no Ctrl+K');
  assert.match(search, /ABRIR_ASSISTENTE_EVENT/);
  assert.match(search, /Ver dicas desta tela/);
});

check('briefing: só acionáveis, sem inventar, parcial declarado', () => {
  const briefing = mascote.briefingFromTips([
    {
      id: 'a', importance: 'importante', actionable: true, count: 2,
      title: 'Tarefa atrasada', detail: 'Venceu ontem.',
      href: '/projetos', actionLabel: 'Abrir projetos',
    },
    {
      id: 'b', importance: 'normal', actionable: false, count: 1,
      title: 'Informativa', detail: 'Só existência.',
      href: '/', actionLabel: 'Abrir início',
    },
  ], { screenLabel: 'Projetos', dataState: 'pronto' });
  assert.equal(briefing.actionableCount, 1);
  assert.equal(briefing.importantCount, 1);
  assert.match(briefing.markdown, /Tarefa atrasada/);
  assert.doesNotMatch(briefing.markdown, /Informativa/,
    'informativa fora do briefing');
  const vazio = mascote.briefingFromTips([], {
    screenLabel: 'Projetos', dataState: 'parcial',
  });
  assert.match(vazio.headline, /incompleto/,
    'parcial nunca vira nada pendente');
});


console.log(`test-mascote: ${passed} verificações OK`);
