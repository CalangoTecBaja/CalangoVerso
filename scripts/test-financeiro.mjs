// Financeiro restrito (0047): acesso completo só Capitania, Vice e
// liderança do núcleo Financeiro; demais só agregados.
// Uso: npm run test:financeiro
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
const read = (rel) => lerFonteExpandida(root, rel);
const tmp = mkdtempSync(join(tmpdir(), 'financeiro-test-'));
prepararModulosPuros(root, tmp);
async function loadTs(rel, out, rewrite = (text) => text
  .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'")) {
  const { outputText } = ts.transpileModule(readFileSync(join(root, rel), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    },
  });
  const file = join(tmp, out);
  writeFileSync(file, rewrite(outputText)
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'"));
  return import(pathToFileURL(file).href);
}
await loadTs('lib/permissions.ts', 'permissions.mjs');
const fin = await loadTs('lib/financeiro.ts', 'financeiro.mjs',
  (text) => text.replace("from './permissions'", "from './permissions.mjs'"));
const perms = await import(pathToFileURL(join(tmp, 'permissions.mjs')).href);
const fmt = await loadTs('lib/format.ts', 'format.mjs');
writeFileSync(join(tmp, 'stub.mjs'), `
export const singleNucleoLink = (links, userId) => [...links]
  .filter((l) => l.user_id === userId)
  .sort((a, b) => Number(b.is_primary) - Number(a.is_primary)
    || Number(b.is_leader) - Number(a.is_leader))[0] ?? null;
export const singleNucleoLinks = (links) => [...new Set(
  links.map((l) => l.user_id))].flatMap((id) => {
  const link = singleNucleoLink(links, id);
  return link ? [{ ...link, is_primary: true }] : [];
});

export const isNucleoLeader = (member, nucleoId, links, subsystems = []) => {
  if (!member?.id || member.status !== 'ativo') return false;
  const role = member.roles?.[0];
  if (!role || role === 'trainee') return false;
  const gestao = subsystems.find((s) => s.slug === 'gestao');
  const primary = member.primary_subsystem_id ?? member.subsystem_ids?.[0];
  if (!gestao || primary !== gestao.id) return false;
  const link = singleNucleoLink(links, member.id);
  return Boolean(link?.nucleo_id === nucleoId
    && (link.is_leader || role === 'lider_subsistema'));
};
export const subsystemLeadersOf = (subsystem, members) => members.filter(
  (m) => m.status === 'ativo' && m.roles?.[0] === 'lider_subsistema'
    && (m.primary_subsystem_id ?? m.subsystem_ids?.[0]) === subsystem.id);
export const fmtDate = (v) => v ?? '';
export const fmtDateTime = (v) => v ?? '';
export const fmtMoney = (v) => 'R$ ' + Number(v).toFixed(2);
export const blockedNodes = () => []; export const bottleneckRadar = () => [];
export const criticalPath = () => []; export const dependencies = () => [];
export const dependents = () => []; export const getGraph = () => ({});
export const impactAnalysis = () => ({}); export const nodeId = () => '';
export const displayName = (m) => m?.full_name ?? '';
export const contributionStatusLabel = (s) => s;
export const sponsorStatus = (s) => s.status ?? 'negociacao';
export const sponsorStatusLabel = (s) => s;
export const sponsorshipKindLabel = (s) => s;
export const sponsorTypeLabel = (s) => s;
export const sponsorTypes = (sponsor) => sponsor.sponsorship_types ?? [];
export const planOfSponsor = () => null;
export const sponsorshipPlanSummaries = () => [];
export const sponsorshipSummary = () => ({
  ativos: 0, negociacao: 0, naoRenovaram: 0, encerrados: 0, recusados: 0,
  contrapartidasPendentes: 0, contrapartidasEntregues: 0,
  verbaRecebida: 0, verbaConfirmada: 0,
});
export const derivedProjectStatus = () => ''; export const projectProgress = () => 0;
export const bestByEvent = () => []; export const bestOverall = () => null;
export const displayEventName = (s) => s; export const groupEntryResults = () => [];
export const dependencyState = () => ''; export const isTaskOverdue = () => false;
export const ROLE_LABELS = {}; export const TASK_STATUS_LABELS = {};
export const CALI_LIMITS = {}; export const CaliActor = null;
export const CaliContextRef = null;
export const authorizedContext = (d, a, refs) => refs;
export const resolveContextRefs = (d, a, refs) => refs;
export const contextCutNote = () => null;
export const contextPrototypeIds = () => null;
export const contextSeasonIds = () => null;
export const classifySpecialty = () => 'geral';
export const contextProjectIds = () => null;
export const contextSubsystemIds = () => null;
export const detectInjection = () => false;
export const directoryEntry = () => ({});
export const normalizeText = (v) => String(v).toLowerCase();
export const redactSensitive = (v) => v;
export const visibleMembers = (members, viewerId) => (members ?? []).filter((m) => !m.is_hidden || m.id === viewerId);
export const specialtyDef = () => ({ label: 'CalangoGPT' });
export const ANNOUNCEMENT_DRAFT_CATEGORY = 'Rascunho CalangoGPT';
export const DOCUMENT_PUBLISHED_STATUS = 'Aprovado';
export const annotateCitations = (md) => md;
export const knowledgeSourceHref = () => '/cali?aba=base-indexada';
export const numberCitations = (c) => c;
export const effectiveRicStatus = (i) => i.status;
export const ricAging = () => 'ok';
export const RIC_CHANGE_TYPE_LABELS = {};
export const RIC_IMPACT_LABELS = {};
export const RIC_BENEFIT_LABELS = {};
export const RIC_STATUS_LABELS = {};
export const macroSummary = () => ({
  fronts: [], milestones: [], nextMilestone: null,
  milestonesOnTime: 0, milestonesTotal: 0, lateFronts: 0,
  openWorkEnd: null, slackDays: null, undatedFronts: 0,
});
export const civilToday = () => '2026-12-27';
export const cadIdentificationSummary = () => ({ total: 0, named: 0, generic: 0, unnamed: 0, withoutName: 0 });
export const formatCadMeasure = (value) => String(value);
export const normalizeCadUnit = () => 'desconhecida';
export const conversationalCaliReply = () => null;
export const isGenericCadPartName = () => false;
export const CAD_UNNAMED_PART_LABEL = 'Peça sem nome no arquivo';
export const ownReminders = (rows, ownerId) => rows.filter((r) => r.owner_id === ownerId);
export const reminderState = () => 'futuro';
export const sortReminders = (rows) => rows;
export const REMINDER_STATE_LABEL = {};
export const regulationSource = () => ({ title: 'Regulamento', version: null, url: '', fromRecord: false, note: '' });
export const currentSeasonResolution = () => ({ season: null, source: 'none', ambiguous: [], pendingPeriod: [], next: null, lastEnded: null, successorMissing: false });
export const seasonLabel = (season) => season.name;
export const seasonPeriod = () => '';
export const seasonStatus = () => 'planejada';
export const SEASON_STATUS_LABELS = {};
export const sortSeasons = (rows) => rows;
export const SUBSYSTEM_PAGE_TEMPLATES = {};
export const subsystemSectionHref = (id, secao) => secao === 'visao-geral' ? '/subsistemas/' + id : '/subsistemas/' + id + '?secao=' + secao;
export const baselineExpected = () => null;
export const baselineStatus = () => ({ status: 'sem-base', slippageDays: null, expected: null, actual: null, detail: '' });
export const BASELINE_READING_LABELS = {};
export const purchaseRisk = () => ({ level: 'sem-risco', detail: '' });
export const scheduleConfig = () => ({ targetDate: null, targetSource: null, wipLimitPerPerson: null });
export const subsystemWipLimit = () => null;
export const ricChecklist = () => ({ items: [], missing: [] });
export const RIC_ROLE_LABELS = {};
export const weekSummary = () => ({
  window: { start: '', end: '' }, committed: [], blocked: [],
  dueThisWeek: [], doneThisWeek: [], unassignedOpen: [],
  wipBySubsystem: [], capacity: [],
});
`);const cali = await loadTs('lib/cali-ferramentas.ts', 'cali.mjs', (text) => text
  .replaceAll("from './financeiro'", "from './financeiro.mjs'")
  .replaceAll("from './permissions'", "from './permissions.mjs'")
  .replace(/from '\.\/[\w-]+'/g, "from './stub.mjs'"));


let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const nucleos = [{
  id: 'n-fin', name: 'Financeiro, Compras e Logística',
  slug: 'financeiro-compras-logistica', sort_order: 3, is_active: true,
}];
const gestaoSubs = [{
  id: 'gestao', name: 'Gestão', slug: 'gestao', sort_order: 0,
  is_active: true,
}];
const member = (roles, extra = {}) => ({
  id: 'm-1', roles, status: 'ativo', subsystem_ids: ['gestao'],
  primary_subsystem_id: 'gestao', ...extra,
});
const leaderLink = [{ user_id: 'm-1', nucleo_id: 'n-fin', is_primary: true, is_leader: true }];
const memberLink = [{ user_id: 'm-1', nucleo_id: 'n-fin', is_primary: true, is_leader: false }];

check('acesso completo: Capitania, Vice e liderança do núcleo', () => {
  assert.equal(fin.hasFullFinanceAccess(member(['capitania']), nucleos, []), true);
  assert.equal(fin.hasFullFinanceAccess(member(['vice-capitania']), nucleos, []), true);
  assert.equal(fin.hasFullFinanceAccess(member(['lider_subsistema']), nucleos, leaderLink, gestaoSubs), true);
  assert.equal(fin.hasFullFinanceAccess(member(['membro'], { finance_leader: true })), true);
});

check('sem ampliação: Gerente de Gestão, Orientador, núcleo sem liderança e selo fora', () => {
  assert.equal(fin.hasFullFinanceAccess(member(['gerente']), nucleos, memberLink, gestaoSubs), false);
  assert.equal(fin.hasFullFinanceAccess(member(['orientador']), nucleos, []), false);
  assert.equal(fin.hasFullFinanceAccess(member(['membro']), nucleos, memberLink, gestaoSubs), false);
  assert.equal(fin.hasFullFinanceAccess(
    member(['membro'], { is_system_admin: true }), nucleos, []), false);
  assert.equal(fin.hasFullFinanceAccess(member(['trainee']), nucleos, leaderLink, gestaoSubs), false);
  // Gerente que também lidera o núcleo entra pela liderança.
  assert.equal(fin.hasFullFinanceAccess(member(['gerente']), nucleos, leaderLink, gestaoSubs), true);
});

check('matriz: finance.view/manage derivam da liderança, Orientador sem', () => {
  const leader = perms.memberPermissions(
    member(['lider_subsistema'], { finance_leader: true }));
  assert.ok(leader.has('finance.view') && leader.has('finance.manage'));
  const orientador = perms.memberPermissions(member(['orientador']));
  assert.ok(!orientador.has('finance.view'));
  const gerente = perms.memberPermissions(member(['gerente']));
  assert.ok(!gerente.has('finance.view') && !gerente.has('finance.manage'));
  const selo = perms.memberPermissions(
    member(['membro'], { is_system_admin: true }));
  assert.ok(selo.has('admin.access') && !selo.has('finance.view'));
});

const tx = (id, type, amount, status, extra = {}) => ({
  id, description: `Segredo ${id}`, category: 'Categoria secreta',
  type, amount, status, created_at: '2026-12-01', ...extra,
});
const transactions = [
  tx('a', 'receita', 5000, 'realizado', { paid_at: '2026-12-10' }),
  tx('b', 'despesa', 640, 'realizado', {
    paid_at: '2026-12-22', subsystem_id: 'sub-freios',
  }),
  tx('c', 'despesa', 360, 'realizado', {
    paid_at: '2026-03-05', subsystem_id: 'sub-freios',
  }),
  tx('d', 'despesa', 1000, 'realizado', {
    paid_at: '2026-12-23', subsystem_id: 'sub-powertrain',
  }),
  tx('e', 'despesa', 3200, 'previsto', { due_at: '2027-01-20' }),
  tx('f', 'despesa', 200, 'previsto', { due_at: '2026-12-01' }),
  tx('g', 'receita', 9000, 'previsto', { due_at: '2026-12-28' }),
  tx('h', 'despesa', 777, 'cancelado', { paid_at: '2026-12-22' }),
];
const subsystems = [
  { id: 'sub-freios', name: 'Freios' },
  { id: 'sub-powertrain', name: 'Powertrain' },
];
const goals = [{
  id: 'goal-1', month: '2026-12-01', amount: 8000,
  created_at: '2026-12-01',
}];
const dashboard = fin.computeFinanceDashboard({
  transactions, subsystems, goals, fullAccess: false,
  year: 2026, now: new Date(2026, 11, 23),
});

check('agregados: saldo, meta, semana e contas a pagar', () => {
  assert.equal(dashboard.balance, 3000);
  // 0053: receita genérica não alimenta a meta de arrecadação.
  assert.equal(dashboard.goal.captured, 0);
  assert.equal(dashboard.goal.progress, 0);
  // 23/12/2026 é quarta; semana de segunda 21 a domingo 27.
  assert.equal(dashboard.week_expenses.starts_at, '2026-12-21');
  assert.equal(dashboard.week_expenses.total, 1640);
  assert.equal(dashboard.payables.total, 3400);
  assert.equal(dashboard.payables.overdue_total, 200);
  assert.equal(dashboard.payables.next_30_total, 3200);
  assert.equal(dashboard.payables.next_due_at, '2027-01-20');
});

check('gastos por subsistema acumulam no ano', () => {
  const freios = dashboard.subsystem_spending
    .find((row) => row.subsystem_id === 'sub-freios');
  assert.equal(freios.total, 1000);
  assert.equal(freios.cumulative_by_month[2], 360);
  assert.equal(freios.cumulative_by_month[11], 1000);
  assert.equal(dashboard.subsystem_spending_total, 2000);
  assert.equal(dashboard.subsystem_spending[0].total, 1000);
});

check('sem subsistema fora do ranking, total do ano intacto', () => {
  const printed = fin.computeFinanceDashboard({
    transactions: [
      tx('s1', 'despesa', 343.03, 'realizado', {
        paid_at: '2026-12-10', subsystem_id: null,
      }),
      tx('s2', 'despesa', 38.40, 'realizado', {
        paid_at: '2026-12-11', subsystem_id: 'sub-estrutura',
      }),
      tx('s3', 'arrecadacao', 500, 'realizado', {
        paid_at: '2026-12-12', subsystem_id: 'sub-estrutura',
      }),
    ],
    subsystems: [{ id: 'sub-estrutura', name: 'Estrutura' }],
    goals: [], fullAccess: false,
    year: 2026, now: new Date(2026, 11, 23),
  });
  assert.deepEqual(
    printed.subsystem_spending.map((row) => row.subsystem_name),
    ['Estrutura']);
  // Percentual sobre o recorte com subsistema, base declarada.
  assert.equal(printed.subsystem_spending[0].share, 1);
  assert.ok(Math.abs(printed.subsystem_spending_total - 381.43) < 0.001);
  assert.equal(
    printed.subsystem_spending_without_subsystem_total, 343.03);
  // Arrecadação é da equipe: nenhum agregado por subsistema.
  assert.ok(!('subsystem_fundraising' in printed));
  assert.ok(!('subsystem_fundraising_total' in printed));
  // RPC atual ainda manda a linha sem subsistema e a arrecadação
  // por subsistema: a leitura separa uma e ignora a outra.
  const fromRpc = fin.normalizeFinanceDashboard({
    year: 2026, balance: 0, goal: {}, week_expenses: {},
    payables: {},
    subsystem_spending: [
      {
        subsystem_id: null, subsystem_name: 'Sem subsistema',
        total: 343.03, share: 0.9,
        cumulative_by_month: Array(12).fill(343.03),
      },
      {
        subsystem_id: 'sub-estrutura', subsystem_name: 'Estrutura',
        total: 38.40, share: 0.1,
        cumulative_by_month: Array(12).fill(38.40),
      },
    ],
    subsystem_spending_total: 381.43,
    subsystem_fundraising: [{
      subsystem_id: 'sub-estrutura', subsystem_name: 'Estrutura',
      total: 500, share: 1, cumulative_by_month: Array(12).fill(500),
    }],
    subsystem_fundraising_total: 500,
  }, 2026);
  assert.deepEqual(
    fromRpc.subsystem_spending.map((row) => row.subsystem_name),
    ['Estrutura']);
  assert.equal(fromRpc.subsystem_spending[0].share, 1);
  assert.equal(fromRpc.subsystem_spending_total, 381.43);
  assert.equal(
    fromRpc.subsystem_spending_without_subsystem_total, 343.03);
  assert.ok(!('subsystem_fundraising' in fromRpc));
});

check('agregado não carrega descrição, categoria nem credor', () => {
  const serialized = JSON.stringify(dashboard);
  assert.ok(!serialized.includes('Segredo'));
  assert.ok(!serialized.includes('Categoria secreta'));
});

check('CalangoGPT sem acesso completo só lê agregado', () => {
  const data = {
    financial_transactions: transactions, subsystems,
    finance_goals: goals, finance_dashboard: dashboard,
    sponsors: [], sponsorship_contributions: [],
    sponsorship_financial_amounts: [],
  };
  const actor = {
    member: member(['membro']),
    has: (permission) => ['dashboard.view', 'ai.use_internal_tools']
      .includes(permission),
  };
  const [result] = cali.runReadTools(
    data, actor, ['financeiro'], 'Como está o saldo?', []);
  assert.ok(result.markdown.includes('Saldo atual em caixa'));
  assert.ok(!result.markdown.includes('Segredo'));
  assert.deepEqual(result.citations, []);
  assert.deepEqual(result.cards[0].lines, []);
});

check('arrecadação: saldo, meta e totais, sem recorte por subsistema', () => {
  const withFundraising = fin.computeFinanceDashboard({
    transactions: [
      ...transactions,
      tx('i', 'arrecadacao', 1250, 'realizado', {
        paid_at: '2026-12-18', subsystem_id: 'sub-powertrain',
        category: 'Arrecadação',
      }),
      tx('j', 'arrecadacao', 300, 'realizado', {
        paid_at: '2026-03-10', subsystem_id: 'sub-powertrain',
        category: 'Arrecadação',
      }),
      tx('k', 'arrecadacao', 800, 'previsto', {
        due_at: '2027-01-15', category: 'Arrecadação',
      }),
      tx('l', 'arrecadacao', 999, 'cancelado', {
        paid_at: '2026-12-19', category: 'Arrecadação',
      }),
    ],
    subsystems, goals, fullAccess: true,
    year: 2026, now: new Date(2026, 11, 23),
  });
  // Saldo soma receita e arrecadação realizadas, menos despesa.
  assert.equal(withFundraising.balance, 3000 + 1250 + 300);
  // Meta só com arrecadação realizada do mês: receita de 5000 fora.
  assert.equal(withFundraising.goal.captured, 1250);
  assert.equal(withFundraising.goal.progress, 1250 / 8000);
  // Totais separados por tipo, previstos líquidos com arrecadação.
  assert.equal(withFundraising.totals.receitas_realizadas, 5000);
  assert.equal(withFundraising.totals.arrecadacoes_realizadas, 1550);
  assert.equal(withFundraising.totals.previstos_arrecadacoes, 800);
  assert.equal(withFundraising.totals.previstos_net, 9000 + 800 - 3400);
  assert.equal(
    withFundraising.totals.receitas_realizadas
      + withFundraising.totals.arrecadacoes_realizadas
      - withFundraising.totals.despesas_realizadas,
    withFundraising.balance);
  // Arrecadação não se reparte por subsistema, mesmo com vínculo
  // gravado no lançamento.
  assert.ok(!('subsystem_fundraising' in withFundraising));
  // Outro ano não mistura: 2027 só tem a prevista, realizada zero.
  const otherYear = fin.computeFinanceDashboard({
    transactions: [
      tx('i', 'arrecadacao', 1250, 'realizado', {
        paid_at: '2026-12-18', subsystem_id: 'sub-powertrain',
      }),
    ],
    subsystems, goals: [], fullAccess: false,
    year: 2027, now: new Date(2027, 0, 10),
  });
  assert.ok(!('subsystem_fundraising' in otherYear));
  // Rótulo, entrada e distinção declarada.
  assert.equal(fin.financialTransactionTypeLabel('arrecadacao'),
    'Arrecadação');
  assert.equal(fin.isIncomeTransaction('arrecadacao'), true);
  assert.equal(fin.isIncomeTransaction('despesa'), false);
  assert.match(fin.ARRECADACAO_DISTINCTION, /patrocínio entra pela Gestão/);
  // Normalização da RPC nova e da antiga sem os campos.
  const normalized = fin.normalizeFinanceDashboard(
    JSON.parse(JSON.stringify(withFundraising)), 2026);
  assert.equal(normalized.totals.arrecadacoes_realizadas, 1550);
  assert.ok(!('subsystem_fundraising' in normalized));
  const old = fin.normalizeFinanceDashboard(
    { balance: 10, year: 2026, totals: { receitas_realizadas: 10 } },
    2026);
  assert.equal(old.totals.arrecadacoes_realizadas, 0);
  assert.ok(!('subsystem_fundraising' in old));
  assert.equal(old.subsystem_spending_without_subsystem_total, 0);
});

check('arrecadação na tela, filtro, exportação e CalangoGPT', () => {
  const recursos = read('components/modules/recursos.tsx');
  assert.match(recursos, /FINANCIAL_TRANSACTION_TYPES/);
  assert.match(recursos, /Filtrar lançamentos por tipo/);
  assert.match(recursos, /Meta de arrecadação do mês/);
  assert.doesNotMatch(recursos, /Arrecadação por subsistema em/);
  assert.match(recursos, /sem subsistema, fora do/);
  assert.match(recursos, /% com subsistema/);
  assert.doesNotMatch(read('lib/cali-ferramentas.ts'),
    /Arrecadação por subsistema/);
  assert.doesNotMatch(read('lib/cali-escrita.ts'),
    /Arrecadação por subsistema/);
  // L3: a distinção vive nos chips e na meta; o subtítulo da lista
  // declara a ordem, sem repetir a frase nem o aviso de escopo.
  assert.doesNotMatch(recursos, /ARRECADACAO_DISTINCTION/);
  assert.match(recursos,
    /Previstos por vencimento, depois realizados recentes e cancelados por último/);
  const sistema = read('components/modules/sistema.tsx');
  assert.match(sistema, /tipo_rotulo/);
  assert.match(sistema, /financialTransactionTypeLabel\(t\.type\)/);
  assert.match(read('lib/cali-ferramentas.ts'),
    /Arrecadações realizadas/);
  assert.match(read('lib/cali-base.ts'), /arrecadac/);
});

check('L2: ordem declarada, previstos, realizados recentes, cancelados', () => {
  const row = (id, status, extra = {}) => ({
    id, status, description: id, created_at: '2026-12-01T12:00:00Z',
    ...extra,
  });
  const input = [
    row('cancelado-recente', 'cancelado', { due_at: '2026-12-28' }),
    row('realizado-antigo', 'realizado', { paid_at: '2026-12-10' }),
    row('previsto-sem-data', 'previsto'),
    row('previsto-depois', 'previsto', { due_at: '2027-01-05' }),
    row('realizado-recente', 'realizado', { paid_at: '2026-12-27' }),
    row('previsto-antes', 'previsto', { due_at: '2026-12-29' }),
    row('cancelado-antigo', 'cancelado', { due_at: '2026-12-01' }),
  ];
  const sorted = fin.sortFinancialTransactions(input);
  assert.deepEqual(sorted.map((r) => r.id), [
    'previsto-antes', 'previsto-depois', 'previsto-sem-data',
    'realizado-recente', 'realizado-antigo',
    'cancelado-recente', 'cancelado-antigo',
  ]);
  assert.equal(input[0].id, 'cancelado-recente',
    'ordenar não altera a lista recebida');
});

check('L1/L3: situação legível e categoria manual sem eixo cruzado', () => {
  assert.equal(fin.financialTransactionStatusLabel('previsto'), 'Previsto');
  assert.equal(fin.financialTransactionStatusLabel('realizado'), 'Realizado');
  assert.equal(fin.financialTransactionStatusLabel('cancelado'), 'Cancelado');
  assert.ok(!fin.FINANCIAL_MANUAL_CATEGORIES.includes('Patrocínio'));
  assert.ok(!fin.FINANCIAL_MANUAL_CATEGORIES.includes('Arrecadação'));
  assert.deepEqual([...fin.FINANCIAL_LEGACY_CATEGORIES],
    ['Patrocínio', 'Arrecadação']);
});

check('L3: valor com vírgula, milhar e prefixo, sem zero inventado', () => {
  assert.equal(fmt.parseMoneyInput('1234,56'), 1234.56);
  assert.equal(fmt.parseMoneyInput('1.234,56'), 1234.56);
  assert.equal(fmt.parseMoneyInput('1.234'), 1234);
  assert.equal(fmt.parseMoneyInput('1234.56'), 1234.56);
  assert.equal(fmt.parseMoneyInput('R$ 50,00'), 50);
  assert.equal(fmt.parseMoneyInput('abc'), null);
  assert.equal(fmt.parseMoneyInput('1,2,3'), null);
  assert.equal(fmt.parseMoneyInput(''), null);
  assert.equal(fmt.fmtMoneyInput(1234.5), '1.234,50');
});

check('L1 a L3: tabela fundida, busca, formulário e base genérica', () => {
  const recursos = read('components/modules/recursos.tsx');
  const shared = read('components/modules/shared.tsx');
  const globals = read('app/globals.css');
  // Quatro colunas mais ações, apoio fundido, vazios contextuais.
  for (const label of ['Lançamento', 'Valor', 'Vencimento', 'Situação']) {
    assert.match(recursos, new RegExp(`label: '${label}'`));
  }
  const inicioSecao = recursos.indexOf('<SectionBlock title="Lançamentos"');
  const colunas = recursos.slice(recursos.indexOf('columns={[', inicioSecao),
    recursos.indexOf('rowLocked={(row)', inicioSecao));
  assert.doesNotMatch(colunas,
    /key: '(category|type|subsystem_id|purchase_request_id)'/);
  assert.equal((colunas.match(/mobileArea:/g) ?? []).length, 4);
  assert.match(recursos, /fin-apoio/);
  assert.match(recursos, /compra ligada/);
  assert.match(recursos, /patrocínio da Gestão/);
  assert.doesNotMatch(recursos, /'avulso'/);
  assert.match(recursos, /sem data/);
  assert.match(recursos, /tabular-nums/);
  assert.match(recursos, /income \? '\+ ' : '− '/);
  assert.match(recursos, /Vencido: /);
  // Chips e busca na mesma linha, busca por subsistema e situação.
  assert.match(recursos, /toolbar=\{\(/);
  assert.match(recursos, /searchKeys=\{\['description', 'category', 'type', 'status'\]\}/);
  assert.match(recursos, /equipe toda sem subsistema/);
  assert.match(recursos, /financialTransactionStatusLabel\(String\(r\.status/);
  assert.doesNotMatch(recursos, /Filtrar lançamentos por situação/);
  // Formulário largo em duas colunas, botões, moeda, equipe toda.
  assert.match(recursos, /modalWide scopeNoticeCompact/);
  assert.match(recursos, /type: 'botoes'/);
  assert.match(recursos, /type: 'moeda'/);
  assert.match(recursos, /emptyLabel: 'Equipe toda, sem subsistema'/);
  assert.match(recursos, /keepCurrentOption: true/);
  assert.match(recursos, /FINANCIAL_MANUAL_CATEGORIES/);
  // Escopo fora da lista: nenhum ScopeNotice entre o alerta de
  // leitura e a seção de lançamentos.
  const trecho = recursos.slice(recursos.indexOf('Não foi possível ler os lançamentos'),
    recursos.indexOf('<SectionBlock title="Lançamentos"'));
  assert.doesNotMatch(trecho, /ScopeNotice/);
  // Base genérica declarada, sem redesenhar os outros CRUDs.
  for (const trechoBase of [
    /width\?: string/, /align\?: 'left' \| 'right' \| 'center'/,
    /nowrap\?: boolean/, /span\?: 'metade' \| 'inteira'/,
    /'botoes' \| 'moeda'/, /toolbar\?: ReactNode/,
    /searchText\?: \(row: Rec\) => string/, /modalWide\?: boolean/,
    /inputMode="decimal"/, /Registro travado\./, /<Lock size=\{15\}/,
  ]) assert.match(shared, trechoBase);
  assert.match(globals, /\.financeiro-lancamentos tbody tr/);
  assert.match(globals, /"nome valor"/);
  assert.match(globals, /"situacao vencimento"/);
  assert.match(globals, /\.crud-col-nowrap/);
  // Cerca intacta: lista só com acesso completo, gerenciar à parte.
  assert.match(recursos, /\{fullAccess && \(/);
  assert.match(recursos, /canManage=\{canManage\}/);
});

check('migration 0053 aditiva, baseline anexada, versão do esquema no código', () => {
  const sql = read(
    'supabase/migrations/0053_arrecadacao_financeiro.sql');
  assert.match(sql, /type in \('receita', 'arrecadacao', 'despesa'\)/);
  assert.match(sql, /arrecadacao_sem_vinculo/);
  assert.match(sql, /where type = 'arrecadacao' and status = 'realizado'/);
  assert.match(sql, /subsystem_fundraising/);
  assert.match(sql, /arrecadacoes_realizadas/);
  assert.ok(!/drop table|delete from/i.test(sql));
  const baseline = read('supabase/baseline/0000_baseline.sql');
  assert.ok(baseline.includes(
    '-- 0053_arrecadacao_financeiro.sql (anexada a baseline)'));
  assert.ok(baseline.includes(sql.trim()));
  assert.match(read('lib/platform-status.ts'),
    /SCHEMA_MIGRATION = '0093'/);
});

check('migration 0047 fecha RLS e expõe só agregado e meta com histórico', () => {
  const sql = read('supabase/migrations/0047_financeiro_restrito_dashboard.sql');
  assert.match(sql, /finance_full_access/);
  assert.match(sql, /drop policy if exists financial_transactions_nucleo_select/);
  assert.match(sql, /drop policy if exists budgets_nucleo_select/);
  assert.match(sql, /create or replace function public\.finance_dashboard/);
  assert.match(sql, /create or replace function public\.set_finance_goal/);
  assert.match(sql, /finance_goal_history/);
  assert.ok(!/description/.test(
    sql.slice(sql.indexOf('finance_dashboard('))));
  const baseline = read('supabase/baseline/0000_baseline.sql');
  assert.ok(baseline.includes('0047_financeiro_restrito_dashboard.sql'));
  assert.match(read('lib/platform-status.ts'), /SCHEMA_MIGRATION = '0093'/);
});

console.log(`${passed} verificações de financeiro aprovadas.`);
