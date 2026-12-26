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
writeFileSync(join(tmp, 'stub.mjs'), `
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
export const classifySpecialty = () => 'geral';
export const contextProjectIds = () => null;
export const contextSubsystemIds = () => null;
export const detectInjection = () => false;
export const directoryEntry = () => ({});
export const normalizeText = (v) => String(v).toLowerCase();
export const redactSensitive = (v) => v;
export const specialtyDef = () => ({ label: 'CalangoGPT' });
export const ANNOUNCEMENT_DRAFT_CATEGORY = 'Rascunho CalangoGPT';
export const DOCUMENT_PUBLISHED_STATUS = 'Aprovado';
export const annotateCitations = (md) => md;
export const numberCitations = (c) => c;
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
const member = (roles, extra = {}) => ({
  id: 'm-1', roles, status: 'ativo', subsystem_ids: [], ...extra,
});
const leaderLink = [{ user_id: 'm-1', nucleo_id: 'n-fin', is_primary: true, is_leader: true }];
const memberLink = [{ user_id: 'm-1', nucleo_id: 'n-fin', is_primary: true, is_leader: false }];

check('acesso completo: Capitania, Vice e liderança do núcleo', () => {
  assert.equal(fin.hasFullFinanceAccess(member(['capitania']), nucleos, []), true);
  assert.equal(fin.hasFullFinanceAccess(member(['vice-capitania']), nucleos, []), true);
  assert.equal(fin.hasFullFinanceAccess(member(['lider_subsistema']), nucleos, leaderLink), true);
  assert.equal(fin.hasFullFinanceAccess(member(['membro'], { finance_leader: true })), true);
});

check('sem ampliação: Gerente de Gestão, Orientador, núcleo sem liderança e selo fora', () => {
  assert.equal(fin.hasFullFinanceAccess(member(['gerente']), nucleos, memberLink), false);
  assert.equal(fin.hasFullFinanceAccess(member(['orientador']), nucleos, []), false);
  assert.equal(fin.hasFullFinanceAccess(member(['membro']), nucleos, memberLink), false);
  assert.equal(fin.hasFullFinanceAccess(
    member(['membro'], { is_system_admin: true }), nucleos, []), false);
  assert.equal(fin.hasFullFinanceAccess(member(['trainee']), nucleos, leaderLink), false);
  // Gerente que também lidera o núcleo entra pela liderança.
  assert.equal(fin.hasFullFinanceAccess(member(['gerente']), nucleos, leaderLink), true);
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
  assert.equal(dashboard.goal.captured, 5000);
  assert.equal(dashboard.goal.progress, 0.625);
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
  assert.match(read('lib/platform-status.ts'), /SCHEMA_MIGRATION = '0052'/);
});

console.log(`${passed} verificações de financeiro aprovadas.`);
