// Operação Refinamento OR3, verdade dos números: paginação real com
// estado parcial declarado, fonte financeira única, exportação por
// competição pelos participantes e erro distinto de vazio.
// Sem navegador e sem Supabase. Uso: npm run test:refinamento-numeros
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
const tmp = mkdtempSync(join(tmpdir(), 'refinamento-numeros-test-'));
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
const load = await loadTs('lib/collection-load.ts', 'collection-load.mjs');
await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/birthdays.ts', 'birthdays.mjs');
await loadTs('lib/permissions.ts', 'permissions.mjs');
await loadTs('lib/hierarquia.ts', 'hierarquia.mjs',
  (text) => text
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './permissions'", "from './permissions.mjs'"));
await loadTs('lib/csv.ts', 'csv.mjs');
const members = await loadTs('lib/members.ts', 'members.mjs',
  (text) => text
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './csv'", "from './csv.mjs'")
    .replaceAll("from './birthdays'", "from './birthdays.mjs'")
    .replaceAll("from './hierarquia'", "from './hierarquia.mjs'"));
const fin = await loadTs('lib/financeiro.ts', 'financeiro.mjs',
  (text) => text.replace("from './permissions'", "from './permissions.mjs'"));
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
export const memberPermissions = () => new Set();
export const singleRoleSlug = (roles) => roles?.[0] ?? null;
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
`);
const cali = await loadTs('lib/cali-ferramentas.ts', 'cali.mjs', (text) => text
  .replaceAll("from './financeiro'", "from './financeiro.mjs'")
  .replace(/from '\.\/[\w-]+'/g, "from './stub.mjs'"));

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const checkAsync = async (name, fn) => {
  await fn(); passed += 1; console.log(`ok - ${name}`);
};

// --- Paginação e parcial ---------------------------------------------------

const pageOf = (all) => async (from, to) => ({
  rows: all.slice(from, to + 1), count: all.length, error: null,
});

await checkAsync('paginação busca todas as páginas, sem teto de 500', async () => {
  const all = Array.from({ length: 1234 }, (_, i) => ({ id: i }));
  const result = await load.fetchPagedRows(pageOf(all));
  assert.equal(result.rows.length, 1234);
  assert.equal(result.info.state, 'carregada');
  assert.equal(result.info.total, 1234);
  assert.equal(result.error, null);
});

await checkAsync('página curta com contagem maior continua sem pular registros', async () => {
  const all = Array.from({ length: 7 }, (_, id) => ({ id }));
  const result = await load.fetchPagedRows(async (from, to) => ({
    rows: all.slice(from, Math.min(to + 1, from + 2)), count: all.length, error: null,
  }), { pageSize: 5 });
  assert.deepEqual(result.rows, all);
  assert.equal(result.info.state, 'carregada');
});
await checkAsync('contagem contraditória com página vazia é parcial', async () => {
  const result = await load.fetchPagedRows(async () => ({ rows: [], count: 7, error: null }));
  assert.equal(result.info.state, 'parcial');
  assert.equal(result.info.total, 7);
});
await checkAsync('vazio conferido é carregada com zero, não erro', async () => {
  const result = await load.fetchPagedRows(pageOf([]));
  assert.deepEqual(result.rows, []);
  assert.equal(result.info.state, 'carregada');
  assert.equal(result.info.total, 0);
});

await checkAsync('teto de segurança vira parcial declarado com total', async () => {
  const all = Array.from({ length: 6000 }, (_, i) => ({ id: i }));
  const result = await load.fetchPagedRows(pageOf(all));
  assert.equal(result.rows.length, load.MAX_ROWS_PER_COLLECTION);
  assert.equal(result.info.state, 'parcial');
  assert.equal(result.info.loaded, 5000);
  assert.equal(result.info.total, 6000);
  assert.match(
    load.partialNoticeText('tasks', result.info),
    /atividades: mostrando 5000 de 6000/);
});

await checkAsync('exatamente no teto sem sobra é carregada, não parcial', async () => {
  const all = Array.from({ length: 5000 }, (_, i) => ({ id: i }));
  const result = await load.fetchPagedRows(pageOf(all));
  assert.equal(result.rows.length, 5000);
  assert.equal(result.info.state, 'carregada');
});

await checkAsync('erro em página aborta como erro, sem subconjunto', async () => {
  let calls = 0;
  const result = await load.fetchPagedRows(async (from, to) => {
    calls += 1;
    if (calls === 2) return { rows: null, count: 900, error: { message: 'rede' } };
    return {
      rows: Array.from({ length: to - from + 1 }, (_, i) => ({ id: from + i })),
      count: 900, error: null,
    };
  });
  assert.equal(result.info.state, 'erro');
  assert.deepEqual(result.rows, []);
  assert.equal(result.error.message, 'rede');
});

await checkAsync('rejeição de rede na primeira ou segunda página vira erro declarado', async () => {
  for (const failPage of [1, 2]) {
    let calls = 0;
    const result = await load.fetchPagedRows(async (from, to) => {
      if (++calls === failPage) throw new Error('detalhe interno que não deve ser exposto');
      return { rows: Array.from({ length: to - from + 1 }, (_, i) => ({ id: from + i })), count: 900, error: null };
    });
    assert.equal(calls, failPage);
    assert.deepEqual(result.rows, []);
    assert.deepEqual(result.info, { state: 'erro', loaded: 0, total: failPage === 1 ? null : 900 });
    assert.deepEqual(result.error, { message: 'Não foi possível concluir a leitura da coleção.' });
  }
});

check('resumo separa parcial de erro e ignora carregada', () => {
  const summary = load.summarizeCollectionLoad({
    tasks: { state: 'parcial', loaded: 5000, total: 6000 },
    documents: { state: 'erro', loaded: 0, total: null },
    events: { state: 'carregada', loaded: 0, total: 0 },
  });
  assert.equal(summary.partial.length, 1);
  assert.deepEqual(summary.failed, ['documentos']);
});

check('ordenação estável: created_at e id, views por member_id', () => {
  assert.deepEqual(load.stableOrderColumns('tasks'), ['created_at', 'id']);
  assert.deepEqual(load.stableOrderColumns('member_birthdays'), ['member_id']);
});

// --- Erro contra vazio e porta do perfil -----------------------------------

check('falha de perfil não vira aguardando aprovação', () => {
  const base = { loading: false, authUserId: 'u1', hasProfile: false };
  assert.equal(load.profileGate({ ...base, membersState: 'carregada' }),
    'aguardando-aprovacao');
  assert.equal(load.profileGate({ ...base, membersState: 'erro' }),
    'erro-perfil');
  assert.equal(load.profileGate({ ...base, membersState: 'parcial' }),
    'erro-perfil');
  assert.equal(load.profileGate({ ...base }), 'erro-perfil');
});

check('sem cargo por falha de cargos não vira aguardando aprovação', () => {
  const base = {
    loading: false, authUserId: 'u1', hasProfile: true,
    profileStatus: 'ativo', roleCount: 0,
  };
  assert.equal(load.profileGate({ ...base, membersState: 'carregada' }),
    'aguardando-aprovacao');
  assert.equal(load.profileGate({ ...base, membersState: 'erro' }),
    'erro-perfil');
  assert.equal(load.profileGate({
    ...base, roleCount: 1, membersState: 'erro',
  }), 'ok');
});

// --- Fonte financeira única ------------------------------------------------

const tx = (id, type, amount, status, extra = {}) => ({
  id, description: `Segredo ${id}`, category: 'Categoria secreta',
  type, amount, status, created_at: '2026-12-01', ...extra,
});
const transactions = [
  tx('a', 'receita', 5000, 'realizado', { paid_at: '2025-06-10' }),
  tx('b', 'despesa', 640, 'realizado', { paid_at: '2026-12-22' }),
  tx('c', 'receita', 900, 'previsto', { due_at: '2027-01-05' }),
  tx('d', 'despesa', 200, 'previsto', { due_at: '2027-01-20' }),
];
const dashboard = fin.computeFinanceDashboard({
  transactions, subsystems: [], goals: [], fullAccess: false,
  year: 2026, now: new Date(2026, 11, 23),
});

check('agregado traz anos e totais do detalhe somados na fonte', () => {
  assert.deepEqual(dashboard.years, [2027, 2026, 2025]);
  assert.equal(dashboard.balance, 4360);
  assert.equal(dashboard.totals.receitas_realizadas, 5000);
  assert.equal(dashboard.totals.despesas_realizadas, 640);
  assert.equal(
    dashboard.totals.receitas_realizadas
      - dashboard.totals.despesas_realizadas,
    dashboard.balance);
  assert.equal(dashboard.totals.previstos_count, 2);
  assert.equal(dashboard.totals.previstos_net, 700);
  assert.equal(dashboard.totals.lancamentos_count, 4);
});

check('anos do seletor vêm do agregado, sem lançamento visível', () => {
  assert.deepEqual(fin.financeYears(dashboard, 2026), [2027, 2026, 2025]);
  assert.deepEqual(fin.financeYears(null, 2026, 2024), [2026, 2024]);
});

check('normalização preserva years e totals, ausência fica ausente', () => {
  const normalized = fin.normalizeFinanceDashboard(
    JSON.parse(JSON.stringify(dashboard)), 2026);
  assert.deepEqual(normalized.years, [2027, 2026, 2025]);
  assert.equal(normalized.totals.receitas_realizadas, 5000);
  const old = fin.normalizeFinanceDashboard(
    { balance: 10, year: 2026 }, 2026);
  assert.equal(old.years, undefined);
  assert.equal(old.totals, undefined);
});

check('erro do agregado é indisponível, nunca zero calculado', () => {
  const resolved = fin.resolveFinanceDashboard({
    dashboard: null,
    dashboardError: 'Resumo financeiro indisponível agora.',
    subsystems: [], goals: [], fullAccess: false,
  });
  assert.equal(resolved.dashboard, null);
  assert.match(resolved.unavailable, /indisponível/);
  const noSource = fin.resolveFinanceDashboard({
    subsystems: [], goals: [], fullAccess: false,
  });
  assert.equal(noSource.dashboard, null);
  assert.ok(noSource.unavailable);
});

const caliActor = (full) => ({
  member: { id: 'm-1', roles: ['membro'], status: 'ativo' },
  has: (permission) => permission === 'dashboard.view'
    || permission === 'ai.use_internal_tools'
    || (full && permission === 'finance.view'),
});
const caliData = (extra) => ({
  financial_transactions: [], subsystems: [], finance_goals: [],
  sponsors: [], sponsorship_contributions: [],
  sponsorship_financial_amounts: [], ...extra,
});

check('CalangoGPT de quem só tem agregado lê o agregado real', () => {
  const [result] = cali.runReadTools(
    caliData({ finance_dashboard: dashboard }),
    caliActor(false), ['financeiro'], 'Como está o saldo?', []);
  assert.match(result.markdown, /Saldo atual em caixa/);
  assert.ok(!result.markdown.includes('Segredo'));
  assert.deepEqual(result.citations, []);
});

check('CalangoGPT sem agregado declara indisponível, sem zero falso', () => {
  for (const extra of [
    { finance_dashboard: null, finance_dashboard_error: 'falha da RPC' },
    { finance_dashboard: null },
    {},
  ]) {
    const [result] = cali.runReadTools(
      caliData(extra), caliActor(false),
      ['financeiro'], 'Como está o saldo?', []);
    assert.match(result.markdown, /indisponível/);
    assert.ok(!/R\$ 0/.test(result.markdown), result.markdown);
    assert.deepEqual(result.cards, []);
  }
});

check('CalangoGPT com acesso completo usa totais do agregado', () => {
  const [result] = cali.runReadTools(
    caliData({
      finance_dashboard: dashboard,
      financial_transactions: transactions,
    }),
    caliActor(true), ['financeiro'], 'Como está o saldo?', []);
  const indicators = Object.fromEntries(
    result.cards[0].indicators.map((i) => [i.label, i.value]));
  assert.equal(indicators['Saldo realizado'], 'R$ 4360.00');
  assert.equal(indicators['Receitas realizadas'], 'R$ 5000.00');
});

// --- Exportação por competição ---------------------------------------------

const member = (id, name, status = 'ativo') => ({
  id, full_name: name, status, roles: ['membro'], subsystem_ids: [],
  email: '', created_at: '2026-01-01',
});
const team = [
  member('m1', 'Ana'), member('m2', 'Beto'),
  member('m3', 'Caio'), member('m4', 'Duda', 'arquivado'),
];
const participants = [
  { id: 'p1', competition_id: 'comp-1', member_id: 'm2', role: 'Box' },
  { id: 'p2', competition_id: 'comp-1', member_id: 'm1', role: 'Piloto' },
  { id: 'p3', competition_id: 'comp-2', member_id: 'm3', role: 'Apoio' },
  { id: 'p4', competition_id: 'comp-1', member_id: 'm-sumiu', role: 'Apoio' },
];

check('exportação por competição só leva participantes da etapa', () => {
  const result = members.membersForCompetitionExport({
    members: team, participants, competitionId: 'comp-1',
  });
  assert.deepEqual(result.members.map((m) => m.id), ['m1', 'm2']);
  assert.equal(result.participantCount, 3);
  assert.equal(result.missingProfiles, 1);
});

check('competição sem participante é vazio declarado, nunca a equipe', () => {
  const result = members.membersForCompetitionExport({
    members: team, participants, competitionId: 'comp-vazia',
  });
  assert.deepEqual(result.members, []);
  assert.equal(result.participantCount, 0);
  const semEscolha = members.membersForCompetitionExport({
    members: team, participants, competitionId: '',
  });
  assert.deepEqual(semEscolha.members, []);
});

check('auditoria da exportação leva competição e quantidade', () => {
  const purpose = members.exportAuditPurpose({
    purpose: 'Inscrição na etapa',
    scope: 'competicao',
    count: 2,
    sensitiveKeys: ['cpf'],
    competition: { id: 'comp-1', name: 'Etapa Nacional' },
  });
  assert.match(purpose, /competição Etapa Nacional \(comp-1\)/);
  assert.match(purpose, /2 registros/);
  assert.match(purpose, /com campos sensíveis: cpf/);
});

// --- Fiação no código e migration ------------------------------------------

check('store pagina sem teto silencioso e injeta o agregado', () => {
  const store = read('lib/store.tsx');
  assert.ok(!store.includes('.limit(500)'));
  assert.match(store, /fetchCollectionPaged/);
  assert.match(store, /finance_dashboard_error/);
  assert.match(store, /collectionLoadInfo/);
  const server = read('lib/cali-context-server.ts');
  assert.ok(!server.includes('.limit(501)'));
  assert.match(server, /fetchServerPaged/);
  assert.match(server, /finance_dashboard_error/);
  const ops = read('components/modules/integracao-operacional.tsx');
  assert.ok(!ops.includes('.limit(500)'));
  assert.match(ops, /partialNotices/);
});

check('interface declara parcial, erro e perfil sem falso aguardando', () => {
  const shell = read('components/shell.tsx');
  assert.match(shell, /profileGate/);
  assert.match(shell, /Não foi possível ler seu perfil/);
  assert.match(shell, /Leitura parcial/);
  assert.match(shell, /Não foi possível ler:/);
  const recursos = read('components/modules/recursos.tsx');
  assert.match(recursos, /financeYears/);
  assert.ok(!recursos.includes('data.financial_transactions.map((t) => Number('));
  const membros = read('components/modules/membros.tsx');
  assert.match(membros, /membersForCompetitionExport/);
  assert.ok(!membros.includes('exporta os membros ativos'));
});

check('migration 0049 aditiva, baseline anexada, versão do esquema no código', () => {
  const sql = read('supabase/migrations/0049_verdade_dos_numeros.sql');
  assert.match(sql, /create or replace function public\.finance_dashboard/);
  assert.match(sql, /'years'/);
  assert.match(sql, /'totals'/);
  assert.match(sql, /is_member\(\)/);
  assert.ok(!/drop table|drop policy|delete from/i.test(sql));
  assert.ok(!/description/.test(
    sql.slice(sql.indexOf('finance_dashboard('))));
  const baseline = read('supabase/baseline/0000_baseline.sql');
  assert.ok(baseline.includes('0049_verdade_dos_numeros.sql (anexada a baseline)'));
  assert.match(read('lib/platform-status.ts'),
    /export const SCHEMA_MIGRATION = '0093';/);
  assert.ok(read('docs/migrations.md').includes('0049_verdade_dos_numeros.sql'));
});

console.log(`${passed} verificações de verdade dos números aprovadas.`);
