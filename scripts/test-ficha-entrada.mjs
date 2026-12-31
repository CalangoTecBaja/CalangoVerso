// F1/F2 da ficha de perfil, frente de entrada: autocadastro honesto
// sem promessa de confirmação de e-mail, erros traduzidos no cadastro
// e no convite, convite num lugar só (Equipe › Membros), notificação
// interna de aprovação e dica de onboarding da própria ficha no
// assistente. Sem navegador e sem Supabase: checagens de fonte mais a
// lógica pura das dicas (lib/mascote.ts) transpilada.
// Uso: node scripts/test-ficha-entrada.mjs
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
const read = (path) => lerFonteExpandida(root, path);

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

// --- Autocadastro -----------------------------------------------------------
const cadastro = read('app/cadastro/page.tsx');

check('cadastro não promete confirmação de e-mail', () => {
  assert.doesNotMatch(cadastro, /[Cc]onfirme o e-mail/);
  assert.doesNotMatch(cadastro, /emailRedirectTo/);
  assert.match(cadastro, /entra em análise/);
  assert.match(cadastro, /perfil só nasce após aprovação/);
  assert.match(cadastro, /complete sua ficha de membro/);
});

check('cadastro traduz erros e nunca mostra inglês cru do Supabase', () => {
  assert.doesNotMatch(cadastro, /\$\{err\.message\}/);
  assert.doesNotMatch(cadastro, /err\.message/);
  for (const trecho of [
    'Muitas tentativas em pouco tempo',
    'já tem cadastro',
    'Senha fraca ou curta demais',
    'Informe um e-mail válido',
    'Sem conexão com o servidor',
    'Não foi possível enviar o cadastro agora',
  ]) {
    assert.ok(cadastro.includes(trecho), trecho);
  }
  for (const code of ['rate_limit', 'user_already_exists', 'weak_password']) {
    assert.ok(cadastro.includes(code), code);
  }
});

check('cadastro mantém confirmar senha e não pede dado sensível', () => {
  assert.match(cadastro, /confirm_password/);
  assert.match(cadastro, /Confirmar senha/);
  assert.match(cadastro, /As senhas não conferem/);
  for (const sensivel of ['cpf', 'rg', 'telefone', 'emergência', 'saúde', 'nascimento']) {
    assert.doesNotMatch(
      cadastro.toLowerCase(), new RegExp(`register\\('${sensivel}`), sensivel);
  }
});

// --- Convite no servidor ----------------------------------------------------
const actions = read('app/actions.ts');
const inviteSection = actions.slice(
  actions.indexOf('function inviteErrorMessage'),
  actions.indexOf('export async function inventoryMoveServer'),
);

check('convite traduz erros, declara o limite do mailer e não vaza detalhe', () => {
  assert.ok(inviteSection.length > 0, 'seção do convite encontrada');
  assert.doesNotMatch(inviteSection, /message: error\.message/);
  assert.doesNotMatch(inviteSection, /message: result\.error\.message/);
  assert.match(inviteSection, /2 e-mails por hora/);
  assert.match(inviteSection, /mailer embutido/);
  assert.match(inviteSection, /já tem conta ou convite pendente/);
  assert.match(inviteSection, /Informe um e-mail válido para o convite/);
  assert.match(inviteSection, /Sem conexão com o servidor de autenticação/);
  assert.match(inviteSection, /Não foi possível enviar o convite agora/);
  // Segredo nunca entra em mensagem para a tela.
  assert.doesNotMatch(inviteSection, /message:[^\n]*serviceKey/);
  assert.doesNotMatch(actions, /Erro ao verificar permissão: \$\{/);
});

// --- Administração sem convite duplicado ------------------------------------
const sistema = read('components/modules/sistema.tsx');

check('Administração não tem convite próprio e aponta para Equipe › Membros', () => {
  assert.doesNotMatch(sistema, /inviteMember/);
  assert.doesNotMatch(sistema, /Enviar convite/);
  assert.match(sistema, /Convidar é em/);
  assert.match(sistema, /href="\/equipe\?aba=membros"/);
  assert.doesNotMatch(sistema, /title="Convidar membro"/);
});

check('aprovação mantém cargo/subsistema e notifica sem dado sensível', () => {
  assert.match(sistema, /approveRegistration\(/);
  assert.match(sistema, /choice\.subsystemId \|\| null/);
  assert.match(sistema, /addRecord\('notifications'/);
  assert.match(sistema, /announcements\.manage/);
  assert.match(sistema, /Complete sua ficha de membro/);
  assert.match(sistema, /user_id: m\.id/);
  assert.match(sistema, /notificação interna para completar a ficha/);
});

check('erro de aprovação com fila desatualizada atualiza a fila e registra o código', () => {
  const store = read('lib/store.tsx');
  assert.match(store, /approve_registration: \$\{error\.code/);
  assert.match(store, /reject_registration: \$\{error\.code/);
  assert.match(store, /cadastro pendente não encontrado\|já existe perfil/);
  assert.match(store, /não está mais na fila/);
  assert.match(store, /A fila foi atualizada, confira em Membros/);
});

// --- Dica de onboarding no assistente --------------------------------------
const mascoteSource = read('lib/mascote.ts');
const tipSection = mascoteSource.slice(
  mascoteSource.indexOf('function tipMyProfileIncomplete'),
  mascoteSource.indexOf('function tipUnreadNotifications'),
);

check('dica da ficha não lê coleção sensível nem telefone', () => {
  assert.ok(tipSection.length > 0, 'construtor da dica encontrado');
  for (const proibido of [
    'member_personal_data', 'member_health_data',
    'member_emergency_contacts', 'phone', 'pending_fields',
  ]) {
    assert.ok(!tipSection.includes(proibido), proibido);
  }
  assert.match(tipSection, /ownProfilePending/);
  assert.match(tipSection, /members\.view_directory/);
});

check('textos novos sem travessão', () => {
  for (const [nome, fonte] of [
    ['cadastro', cadastro], ['actions', inviteSection],
    ['sistema', sistema], ['mascote', tipSection],
  ]) {
    for (const linha of fonte.split('\n')) {
      const texto = linha.trim();
      if (texto.startsWith('//') || texto.startsWith('*')) continue;
      assert.ok(!texto.includes('—'), `${nome}: ${texto}`);
    }
  }
});

// Comportamento da dica com a lógica pura transpilada (mesmo padrão
// de scripts/test-mascote.mjs).
const tmp = mkdtempSync(join(tmpdir(), 'ficha-entrada-test-'));
prepararModulosPuros(root, tmp);
const MODULES = [
  'types', 'preferences', 'schedule', 'ric', 'format', 'nav', 'birthdays',
  'permissions', 'hierarquia', 'seasons', 'lembretes', 'subsistema-secoes', 'dashboard', 'cad',
  'subsystem-pages', 'regulamento', 'mascote-prefs', 'contexto-tela', 'mascote', 'conta-oculta', 'text',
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
for (const name of MODULES.slice(0, -3)) await loadTs(name);
const perms = await loadTs('permissions');
await loadTs('mascote-prefs');
await loadTs('contexto-tela');
const mascote = await loadTs('mascote');

const now = new Date(2026, 11, 25, 12, 0, 0).getTime();
const iso = (days) => new Date(now + days * 86400000).toISOString();
const member = (over = {}) => ({
  id: 'u1', full_name: 'Ana Teste', email: 'ana@exemplo', roles: ['trainee'],
  subsystem_ids: [], status: 'ativo', created_at: iso(-1), ...over,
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
  ai_conversations: [], ai_messages: [], ai_memories: [],
  ai_action_runs: [], ai_audit_logs: [], ai_usage_records: [],
  ai_knowledge_chunks: [], ai_drafts: [], ai_settings: [], ...over,
});
const completeness = (percent, over = {}) => ({
  id: 'u1', member_id: 'u1', percent,
  status: percent >= 100 ? 'completo' : 'parcial',
  missing_categories: [], created_at: iso(-1), ...over,
});
const tipsFor = (data, user, pathname = '/inicio', aba = 'dashboard') => (
  mascote.mascoteTips({
    data, user, pathname, aba, now,
    has: (p) => perms.memberPermissions(user).has(p),
  })
);
const fichaTip = (result) => result.tips.find((t) => t.id === 'minha-ficha-incompleta');

check('recém-aprovada sem subsistema/ingresso recebe dica acionável', () => {
  const user = member();
  const data = emptyData({
    members: [user],
    member_completeness: [completeness(20)],
  });
  const tip = fichaTip(tipsFor(data, user));
  assert.ok(tip, 'dica presente no dashboard');
  assert.equal(tip.actionable, true);
  assert.equal(tip.importance, 'importante');
  assert.equal(tip.href, '/equipe/membros/u1');
  assert.equal(tip.actionLabel, 'Abrir meu perfil');
  assert.equal(tip.count, 3);
  assert.match(tip.detail, /Ficha essencial em 20%/);
  assert.match(tip.detail, /Pendente: curso, subsistema, ingresso na equipe/);
  assert.match(tip.detail, /Curso, documentos e saúde são obrigatórios/);
  assert.doesNotMatch(tip.detail, /—/);
  // Também nas dicas pessoais (rota sem mapa) e em Equipe › Membros.
  assert.ok(fichaTip(tipsFor(data, user, '/rota-sem-mapa', null)));
  assert.ok(fichaTip(tipsFor(data, user, '/equipe', 'membros')));
});

check('ficha essencial completa não gera dica', () => {
  const user = member({ subsystem_ids: ['sub-a'], entry_year: 2026, course: 'Engenharia' });
  const data = emptyData({
    members: [user],
    member_completeness: [completeness(100)],
  });
  assert.equal(fichaTip(tipsFor(data, user)), undefined);
});

check('sem linha de completude, só pendência institucional gera dica', () => {
  const completo = member({ subsystem_ids: ['sub-a'], entry_date: '2026-12-01', course: 'Engenharia' });
  assert.equal(
    fichaTip(tipsFor(emptyData({ members: [completo] }), completo)),
    undefined,
  );
  const semIngresso = member({ subsystem_ids: ['sub-a'], course: 'Engenharia' });
  const tip = fichaTip(tipsFor(emptyData({ members: [semIngresso] }), semIngresso));
  assert.ok(tip);
  assert.equal(tip.count, 1);
  assert.match(tip.detail, /Pendente: ingresso na equipe/);
  assert.doesNotMatch(tip.detail, /Ficha essencial em/);
});

check('dica é só da própria pessoa ativa e com permissão de diretório', () => {
  const user = member();
  const data = emptyData({
    members: [user, member({ id: 'u2', subsystem_ids: [], roles: [] })],
    member_completeness: [completeness(100), completeness(0, { id: 'u2', member_id: 'u2' })],
  });
  // A completude de outra pessoa não gera dica para mim se a minha
  // institucional também está completa.
  const euCompleto = member({ subsystem_ids: ['sub-a'], entry_year: 2026, course: 'Engenharia' });
  const dataEu = emptyData({
    members: [euCompleto],
    member_completeness: [completeness(100)],
  });
  assert.equal(fichaTip(tipsFor(dataEu, euCompleto)), undefined);
  assert.ok(data.members.length === 2);
  // Sem members.view_directory, sem dica.
  const semPermissao = mascote.mascoteTips({
    data: emptyData({ members: [user], member_completeness: [completeness(20)] }),
    user, pathname: '/inicio', aba: 'dashboard', now, has: () => false,
  });
  assert.equal(fichaTip(semPermissao), undefined);
  // Arquivada/pendente não recebe onboarding.
  const arquivada = member({ status: 'arquivado' });
  assert.equal(fichaTip(tipsFor(
    emptyData({ members: [arquivada], member_completeness: [completeness(20)] }),
    arquivada,
  )), undefined);
});

check('dica dispensável/adiável como as outras e com pergunta de catálogo', () => {
  const user = member();
  const data = emptyData({
    members: [user],
    member_completeness: [completeness(20)],
  });
  const tip = fichaTip(tipsFor(data, user));
  const silenciada = mascote.applyTipDismissals(
    [tip], [{ id: tip.id, count: tip.count, dismissedAt: now }], now,
  );
  assert.equal(silenciada.length, 0);
  const adiada = mascote.applyTipDismissals(
    [tip], [{ id: tip.id, count: tip.count, dismissedAt: now, snoozeUntil: now + 86400000 }],
    now,
  );
  assert.equal(adiada.length, 0);
  assert.ok(mascote.TIP_QUESTIONS['minha-ficha-incompleta']);
  assert.ok(mascote.mascotBadgeCount([tip], 'importantes') === 1);
});

console.log(`test-ficha-entrada OK (${passed} checagens)`);
