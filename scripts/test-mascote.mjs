// Exercita o mascote companheiro (P3, Fase 9): lógica pura das dicas
// contextuais (lib/mascote.ts) e das preferências (lib/mascote-prefs.ts)
// — derivação de registros reais, permissão por módulo, sensível fora,
// coleção preguiçosa não carregada não vira "nada pendente", frequência
// e selo — mais checagens de fonte do painel (posição oposta ao
// CalangoGPT, z-index menor, Esc/foco, movimento reduzido, alvo de
// toque, montagem dinâmica no shell e seção em Configurações).
// Sem navegador e sem Supabase. Uso: npm run test:mascote
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'mascote-test-'));

const MODULES = [
  'types', 'preferences', 'schedule', 'ric', 'format', 'nav', 'birthdays',
  'dashboard', 'permissions', 'mascote-prefs', 'mascote',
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

for (const name of MODULES.slice(0, -2)) await loadTs(name);
const perms = await loadTs('permissions');
const prefsLib = await loadTs('mascote-prefs');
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
  member_completeness: [], ai_conversations: [], ai_messages: [],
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

check('preferências: padrão, parse tolerante e chave por usuário', () => {
  assert.deepEqual(prefsLib.parseMascotPrefs(null),
    { visible: true, frequency: 'sempre' });
  assert.deepEqual(prefsLib.parseMascotPrefs('lixo'),
    { visible: true, frequency: 'sempre' });
  assert.deepEqual(
    prefsLib.parseMascotPrefs('{"visible":false,"frequency":"importantes"}'),
    { visible: false, frequency: 'importantes' });
  assert.deepEqual(
    prefsLib.parseMascotPrefs('{"frequency":"toda-hora"}'),
    { visible: true, frequency: 'sempre' });
  // Mesmo padrão das demais preferências P3 (lib/preferences.ts).
  assert.equal(prefsLib.mascotePrefsKey('u1'), 'calangoverso-mascote-v1:u1');
  assert.notEqual(prefsLib.mascotePrefsKey('u1'), prefsLib.mascotePrefsKey('u2'));
});

check('frequência filtra dicas e selo; desligado esvazia', () => {
  const tips = [
    { id: 'a', importance: 'importante' },
    { id: 'b', importance: 'normal' },
  ];
  assert.equal(mascote.filterTipsByFrequency(tips, 'sempre').length, 2);
  assert.deepEqual(
    mascote.filterTipsByFrequency(tips, 'importantes').map((t) => t.id),
    ['a']);
  assert.equal(mascote.filterTipsByFrequency(tips, 'desligado').length, 0);
  assert.equal(mascote.mascotBadgeCount(tips, 'sempre'), 2);
  assert.equal(mascote.mascotBadgeCount(tips, 'importantes'), 1);
  assert.equal(mascote.mascotBadgeCount(tips, 'desligado'), 0);
});

check('dashboard: dicas reais, importantes primeiro, teto de 3', () => {
  const user = member({ roles: ['administrador'] });
  const result = tipsFor(richData, user, '/inicio', {
    aba: 'dashboard', pendingRegistrationsCount: 2,
  });
  assert.equal(result.screenLabel, 'Início › Dashboard');
  assert.equal(result.tips.length, 3);
  assert.deepEqual(ids(result),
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

check('permissão manda: trainee não vê estoque/financeiro/compras', () => {
  const trainee = member({ roles: ['trainee'] });
  const estoque = tipsFor(richData, trainee, '/oficina-e-estoque',
    { aba: 'estoque' });
  assert.ok(!ids(estoque).includes('estoque-minimo'));
  const financeiro = tipsFor(richData, trainee, '/financeiro',
    { aba: 'financeiro' });
  // Aba restrita cai nas dicas pessoais, sem dado do módulo restrito.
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
  const result = tipsFor(richData, gerente, '/financeiro',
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

check('cadastros pendentes só para admin.access', () => {
  const capitania = member({ roles: ['capitania'] });
  const result = tipsFor(richData, capitania, '/administracao',
    { aba: 'administracao', pendingRegistrationsCount: 3 });
  assert.ok(!ids(result).includes('cadastros-pendentes'),
    'capitania não tem admin.access: fila não aparece');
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

  const piloto = member({ roles: ['piloto'] });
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

check('todas as telas mapeadas respondem sem erro e com teto de 3', () => {
  const admin = member({ roles: ['administrador', 'capitania'] });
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
    ['/engenharia', 'documentacao'], ['/engenharia', 'mapa-dependencias'],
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
    assert.ok(result.tips.length <= 3, `${pathname}?aba=${aba} teto de 3`);
    assert.ok(result.screenLabel.length > 0);
    for (const tip of result.tips) {
      assert.ok(tip.href.startsWith('/'), `${tip.id} href interno`);
      assert.ok(tip.title && tip.detail && tip.actionLabel);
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

check('painel: posição oposta ao CalangoGPT, z menor, a11y e toque', () => {
  const panel = readFileSync(
    join(root, 'components/mascote-companheiro.tsx'), 'utf8');
  const cali = readFileSync(
    join(root, 'components/cali/cali-widget.tsx'), 'utf8');
  assert.match(cali, /right-3 z-40/, 'CalangoGPT segue à direita, z-40');
  assert.match(panel, /left-3 z-30/, 'companheiro à esquerda, z-30');
  assert.match(panel, /bottom-\[calc\(5rem\+env\(safe-area-inset-bottom\)\)\]/,
    'acima da barra mobile com safe-area');
  assert.match(panel, /lg:left-\[17rem\]/, 'ao lado da sidebar expandida');
  assert.match(panel, /lg:left-20/, 'ao lado da sidebar recolhida');
  assert.match(panel, /\/mascote-calangotec\.png/, 'mascote oficial');
  assert.match(panel, /aria-expanded=\{open\}/);
  assert.match(panel, /aria-controls="mascote-companheiro-painel"/);
  assert.match(panel, /role="dialog"/);
  assert.match(panel, /e\.key !== 'Escape'/, 'Esc fecha');
  assert.match(panel, /aria-modal="true"/,
    'Esc de modal aberto não fecha o companheiro');
  assert.match(panel, /closeRef\.current\?\.focus\(\)/, 'foco entra no painel');
  assert.match(panel, /toggleRef\.current\?\.focus\(\)/, 'foco volta ao botão');
  assert.match(panel, /h-14 w-14/, 'alvo de toque de 56px');
  assert.match(panel, /motion-reduce:transition-none/);
  assert.match(panel, /motion-reduce:hover:scale-100/);
  assert.doesNotMatch(panel, /animate-|cali-bob|cali-pulse/,
    'sem animação própria');
  assert.match(panel, /w-\[min\(92vw,340px\)\]/, 'painel cabe no celular');
  assert.match(panel, /max-h-\[min\(70dvh,560px\)\]/);
  assert.match(panel, /overflow-y-auto/);
});

check('montagem dinâmica no shell e seção em Configurações', () => {
  const shell = readFileSync(join(root, 'components/shell.tsx'), 'utf8');
  assert.match(shell, /dynamic\(\s*\(\) => import\('\.\/mascote-companheiro'\)/);
  assert.match(shell, /<MascoteCompanheiro sidebarCollapsed=\{collapsed\} \/>/);
  assert.match(shell, /<CaliWidget \/>/, 'CalangoGPT continua montado');
  const sistema = readFileSync(
    join(root, 'components/modules/sistema.tsx'), 'utf8');
  assert.match(sistema, /title="Mascote companheiro"/);
  assert.match(sistema, /<MascotePrefsControls userId=\{currentUser\.id\} \/>/);
  const prefsUi = readFileSync(
    join(root, 'components/mascote-prefs.tsx'), 'utf8');
  assert.match(prefsUi, /mascotePrefsKey\(userId\)/);
  assert.match(prefsUi, /MASCOTE_PREFS_EVENT/, 'sincroniza painel × configurações');
  assert.match(prefsUi, /'storage'/, 'sincroniza entre abas');
});

console.log(`test-mascote: ${passed} verificações OK`);
