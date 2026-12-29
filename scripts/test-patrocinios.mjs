// Patrocínios na Gestão: status, fonte única da verba e privacidade.
// Uso: npm run test:patrocinios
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
const tmp = mkdtempSync(join(tmpdir(), 'patrocinios-test-'));
prepararModulosPuros(root, tmp);
async function loadTs(rel, out) {
  const { outputText } = ts.transpileModule(readFileSync(join(root, rel), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const file = join(tmp, out);
  writeFileSync(file, outputText);
  return import(pathToFileURL(file).href);
}
const p = await loadTs('lib/patrocinios.ts', 'patrocinios.mjs');
let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const sponsor = (id, status, stage = 'prospeccao') => ({
  id, name: id, stage, status, contact_name: null, contact_email: null,
  segment: null, estimated_value: null, notes: null, created_at: '2026-01-01',
});
const contribution = (id, sponsorId, kind, status, extra = {}) => ({
  id, sponsor_id: sponsorId, kind, description: id, estimated_value: null,
  status, period_start: null, period_end: null, received_at: null,
  counterparty_promised: null, counterparty_status: 'nao_aplica',
  counterparty_due_at: null, counterparty_delivered_at: null,
  created_at: '2026-01-01', ...extra,
});
const tx = (id, amount, status, extra = {}) => ({
  id, type: 'receita', category: 'Patrocínio', description: id, amount,
  status, due_at: null, paid_at: null, sponsor_id: null,
  sponsorship_contribution_id: null, created_at: '2026-01-01', ...extra,
});

check('status canônico manda e etapa antiga é só fallback', () => {
  assert.equal(p.sponsorStatus(sponsor('a', 'nao_renovou', 'fechado')), 'nao_renovou');
  assert.equal(p.sponsorStatus({ stage: 'fechado' }), 'ativo');
  assert.equal(p.sponsorStatus({ stage: 'proposta' }), 'negociacao');
  assert.equal(p.legacyStageForStatus('recusado'), 'encerrado');
});

check('fonte única: projeção ligada e legado contam uma vez', () => {
  const sponsors = [sponsor('a', 'ativo'), sponsor('b', 'negociacao'),
    sponsor('c', 'nao_renovou')];
  const contributions = [
    contribution('c1', 'a', 'financeiro', 'entregue', {
      counterparty_promised: 'Logo', counterparty_status: 'pendente',
    }),
    contribution('c2', 'b', 'financeiro', 'previsto'),
    contribution('c3', 'b', 'financeiro', 'confirmado'),
    contribution('c4', 'c', 'materiais', 'entregue', {
      counterparty_promised: 'Post', counterparty_status: 'entregue',
    }),
  ];
  const amounts = [
    { id: 'v1', contribution_id: 'c1', amount: 5000, created_at: '' },
    { id: 'v2', contribution_id: 'c2', amount: 8000, created_at: '' },
    { id: 'v3', contribution_id: 'c3', amount: 2000, created_at: '' },
  ];
  const transactions = [
    tx('t1', 5000, 'realizado', { sponsor_id: 'a', sponsorship_contribution_id: 'c1' }),
    tx('t2', 2000, 'previsto', { sponsor_id: 'b', sponsorship_contribution_id: 'c3' }),
    tx('t3', 700, 'realizado'),
    tx('t4', 300, 'previsto'),
  ];
  const s = p.sponsorshipSummary({ sponsors, contributions,
    financialAmounts: amounts, transactions });
  assert.deepEqual([s.ativos, s.negociacao, s.naoRenovaram], [1, 1, 1]);
  assert.equal(s.verbaRecebida, 5700);
  assert.equal(s.verbaConfirmada, 2300);
  assert.equal(s.pipeline, 8000);
  assert.equal(s.contrapartidasPendentes, 1);
  assert.equal(s.contrapartidasEntregues, 1);
});

check('pipeline não projeta e confirmação vira previsto', () => {
  assert.equal(p.projectedTransactionStatus('previsto'), null);
  assert.equal(p.projectedTransactionStatus('confirmado'), 'previsto');
  assert.equal(p.projectedTransactionStatus('entregue'), 'realizado');
  assert.equal(p.projectedTransactionStatus('cancelado'), 'cancelado');
});

check('filtros por status, tipo e busca', () => {
  const sponsors = [sponsor('Alpha', 'ativo'), sponsor('Beta', 'recusado')];
  const contributions = [contribution('c1', 'Alpha', 'mentoria', 'confirmado')];
  assert.deepEqual(p.filterSponsors({ sponsors, contributions, status: 'ativo' })
    .map((s) => s.id), ['Alpha']);
  assert.deepEqual(p.filterSponsors({ sponsors, contributions, kind: 'mentoria' })
    .map((s) => s.id), ['Alpha']);
  assert.deepEqual(p.filterSponsors({ sponsors, contributions, query: 'bet' })
    .map((s) => s.id), ['Beta']);
});

check('verba por período usa recebimento ou vencimento do lançamento', () => {
  const rows = p.sponsorshipVerbaByYear([
    tx('t1', 1000, 'realizado',
      { sponsorship_contribution_id: 'c1', paid_at: '2025-03-01' }),
    tx('t2', 500, 'realizado', { paid_at: '2026-01-10' }),
    tx('t3', 250, 'previsto', { due_at: '2026-02-01' }),
  ]);
  assert.deepEqual(rows, [
    { year: 2026, received: 500, confirmed: 250 },
    { year: 2025, received: 1000, confirmed: 0 },
  ]);
});

check('migration 0046: modelo, migração sem duplicar, RPC e trava', () => {
  const sql = read('supabase/migrations/0046_patrocinios_gestao.sql');
  for (const token of [
    'sponsorship_contributions', 'sponsor_contacts',
    'sponsorship_financial_amounts', 'sponsor_status_history',
    'save_sponsorship_contribution', 'delete_sponsorship_contribution',
    'guard_sponsorship_financial', 'sponsorship_contribution_id',
    "when 'fechado' then 'ativo'", 'v_candidates = 1 and v_sponsors_same_amount = 1',
    'app.sponsorship_sync', 'enable row level security',
  ]) assert.ok(sql.includes(token), token);
  assert.ok(read('supabase/baseline/0000_baseline.sql')
    .includes('0046_patrocinios_gestao.sql'));
  assert.ok(read('lib/platform-status.ts')
    .includes("export const SCHEMA_MIGRATION = '0072'"));
});

check('navegação: Gestão aberta à equipe, verba no Financeiro restrita', () => {
  const nav = read('lib/nav.ts');
  assert.ok(nav.includes("slug: 'patrocinios', label: 'Patrocínios'"));
  assert.ok(nav.includes("group: 'Gestão'"));
  assert.ok(nav.includes("permission: 'finance.view'"));
  assert.ok(read('app/(app)/patrocinios/page.tsx')
    .includes('GestaoPatrociniosModule'));
});

check('CalangoGPT sem contato e valor só com finance.view', () => {
  const cali = read('lib/cali.ts');
  const server = read('lib/cali-context-server.ts');
  assert.ok(cali.includes("actor.has('finance.view')"));
  assert.ok(!cali.includes('sponsor_contacts'));
  assert.ok(server.includes("'sponsor_contacts'"));
  assert.ok(server.includes('patrocinios: ['));
  assert.ok(!server.includes("patrocinios: ['sponsors', 'sponsor_contacts'"));
});

check('planos: catálogo do Diamante ao Bronze, sem valor inventado', () => {
  const plans = p.sponsorshipPlans([]);
  assert.deepEqual(plans.map((x) => x.slug),
    ['diamante', 'platina', 'ouro', 'prata', 'bronze']);
  assert.deepEqual(plans.map((x) => x.sort_order), [5, 4, 3, 2, 1]);
  assert.deepEqual(p.sponsorshipPlanSummaries({
    plans: [], sponsors: [], checklist: [],
  }).map((x) => x.plan.slug),
    ['diamante', 'platina', 'ouro', 'prata', 'bronze']);
  assert.ok(plans.every((x) => x.contribution_description === null));
  assert.ok(plans.every((x) => /^#[0-9A-F]{6}$/i.test(x.color)));
  const custom = p.sponsorshipPlans([
    { id: 'db-ouro', slug: 'ouro', name: 'Ouro', sort_order: 3,
      color: '#FFCC00', contribution_description: 'Nível definido',
      is_active: true, created_at: '' },
  ]);
  assert.equal(custom[2].id, 'db-ouro');
  assert.equal(custom[0].slug, 'diamante');
  assert.equal(custom[4].slug, 'bronze');
});

check('planos: filtro, indicadores e herança sem apagar o próprio', () => {
  const plans = p.sponsorshipPlans([]);
  const sponsors = [
    { ...sponsor('a', 'ativo'), plan_id: 'plan-ouro' },
    { ...sponsor('b', 'negociacao'), plan_id: 'plan-ouro' },
    { ...sponsor('c', 'ativo'), plan_id: null },
  ];
  assert.deepEqual(p.filterSponsors({
    sponsors, contributions: [], planId: 'plan-ouro',
  }).map((x) => x.id), ['a', 'b']);
  assert.deepEqual(p.filterSponsors({
    sponsors, contributions: [], planId: 'sem-plano',
  }).map((x) => x.id), ['c']);
  const checklist = [
    { id: 'i1', sponsor_id: 'a', plan_counterparty_id: 'pc1',
      title: 'Logo', status: 'entregue', created_at: '' },
    { id: 'i2', sponsor_id: 'a', plan_counterparty_id: 'pc2',
      title: 'Post', status: 'pendente', created_at: '' },
  ];
  const rows = p.sponsorshipPlanSummaries({ plans, sponsors, checklist });
  const ouro = rows.find((r) => r.plan.slug === 'ouro');
  assert.deepEqual(
    [ouro.empresas, ouro.ativas, ouro.negociacao,
      ouro.contrapartidasPendentes, ouro.contrapartidasEntregues],
    [2, 1, 1, 1, 1]);
  const planCounterparties = [
    { id: 'pc1', plan_id: 'plan-ouro', title: 'Logo', sort_order: 1,
      is_active: true, created_at: '' },
    { id: 'pc2', plan_id: 'plan-ouro', title: 'Post', sort_order: 2,
      is_active: true, created_at: '' },
    { id: 'pc3', plan_id: 'plan-ouro', title: 'Visita', sort_order: 3,
      is_active: true, created_at: '' },
    { id: 'pc4', plan_id: 'plan-ouro', title: 'Antiga', sort_order: 4,
      is_active: false, created_at: '' },
  ];
  assert.deepEqual(p.missingPlanChecklist({
    sponsorId: 'a', planId: 'plan-ouro',
    planCounterparties, checklist,
  }).map((x) => x.id), ['pc3']);
  assert.deepEqual(p.missingPlanChecklist({
    sponsorId: 'a', planId: null, planCounterparties, checklist,
  }), []);
});

check('migration 0051: planos, vínculo, histórico, checklist e valor restrito', () => {
  const sql = read('supabase/migrations/0051_planos_patrocinio.sql');
  for (const token of [
    'sponsorship_plans', 'sponsorship_plan_amounts',
    'sponsorship_plan_counterparties', 'sponsor_plan_history',
    'sponsor_plan_counterparties', 'plan_id uuid',
    "'bronze', 'Bronze'", "'diamante', 'Diamante'",
    'save_sponsorship_plan', 'p_clear_expected',
    'inherit_sponsor_plan_counterparties',
    'record_sponsor_plan_change',
    'sync_plan_counterparty_checklist',
    "scope_fence_trigger('patrocinio')",
    'enable row level security',
  ]) assert.ok(sql.includes(token), token);
  assert.ok(!sql.includes('expected_amount numeric not null check')
    || sql.includes('sponsorship_plan_amounts'));
  assert.ok(read('supabase/baseline/0000_baseline.sql')
    .includes('0051_planos_patrocinio.sql'));
  assert.ok(read('lib/platform-status.ts')
    .includes("export const SCHEMA_MIGRATION = '0072'"));
  const ui = read('components/modules/patrocinios.tsx');
  assert.ok(ui.includes('return planOrder(b) - planOrder(a)'));
  for (const token of [
    'Planos de patrocínio', 'Plano aderido', 'Agrupar por plano',
    'Contrapartidas do plano', 'Editar plano',
    'Valor esperado restrito ao Financeiro',
  ]) assert.ok(ui.includes(token), token);
});

check('tipos da empresa: seleção múltipla, migração e filtro', () => {
  assert.deepEqual(p.SPONSOR_TYPES.map((t) => t.label), [
    'Dinheiro', 'Peças', 'Ferramentas', 'Licença de software',
    'Serviços', 'Descontos em produtos', 'Descontos em serviços',
    'Treinamentos',
  ]);
  assert.deepEqual(p.normalizeSponsorTypes(
    ['treinamentos', 'dinheiro', 'dinheiro', 'invalido', null]),
    ['dinheiro', 'treinamentos']);
  const legacy = sponsor('legada', 'ativo');
  const contributions = [
    contribution('c1', 'legada', 'financeiro', 'entregue'),
    contribution('c2', 'legada', 'equipamentos', 'confirmado'),
    contribution('c3', 'legada', 'mentoria', 'cancelado'),
    contribution('c4', 'legada', 'outro', 'entregue'),
  ];
  assert.deepEqual(p.sponsorTypes(legacy, contributions),
    ['dinheiro', 'ferramentas']);
  const cleared = { ...legacy, sponsorship_types: [] };
  assert.deepEqual(p.sponsorTypes(cleared, contributions), []);
  const multi = {
    ...sponsor('multi', 'ativo'),
    sponsorship_types: ['pecas', 'desconto_servicos', 'dinheiro'],
  };
  assert.deepEqual(p.sponsorTypes(multi, []),
    ['dinheiro', 'pecas', 'desconto_servicos']);
  assert.deepEqual(p.filterSponsors({
    sponsors: [legacy, multi], contributions, type: 'ferramentas',
  }).map((x) => x.id), ['legada']);
  assert.deepEqual(p.filterSponsors({
    sponsors: [legacy, multi], contributions, type: 'dinheiro',
  }).map((x) => x.id), ['legada', 'multi']);
  assert.deepEqual(p.filterSponsors({
    sponsors: [legacy, multi], contributions, query: 'descontos em serviços',
  }).map((x) => x.id), ['multi']);
});

check('identidade visual própria de cada plano, Platina incluída', () => {
  const plans = p.sponsorshipPlans([]);
  const gradients = plans.map(
    (plan) => p.sponsorshipPlanVisual(plan).gradient);
  assert.equal(new Set(gradients).size, 5);
  assert.ok(p.sponsorshipPlanVisual(
    plans.find((x) => x.slug === 'platina')).gradient.includes('#B8C9D9'));
  assert.equal(p.sponsorshipPlanVisual(null), null);
});

check('migration 0057: Platina, tipos migrados e fonte única intacta', () => {
  const sql = read('supabase/migrations/0057_platina_tipos_patrocinio.sql');
  for (const token of [
    "'platina', 'Platina', 4", "when 'diamante' then 5",
    'sponsorship_types text[]', 'sponsors_sponsorship_types_check',
    "'desconto_produtos'", "'desconto_servicos'", "'treinamentos'",
    "when 'financeiro' then 'dinheiro'",
    "when 'materiais' then 'pecas'",
    "when 'licencas' then 'licenca_software'",
    "when 'mentoria' then 'treinamentos'",
    "when 'equipamentos' then 'ferramentas'",
    'normalize_sponsor_sponsorship_types',
    'sync_sponsor_type_from_contribution',
    'SCHEMA_MIGRATION continua 0056',
  ]) assert.ok(sql.includes(token), token);
  assert.ok(!sql.includes('insert into public.financial_transactions'));
  assert.ok(read('supabase/baseline/0000_baseline.sql')
    .includes('0057_platina_tipos_patrocinio.sql'));
  assert.ok(read('lib/platform-status.ts')
    .includes("export const SCHEMA_MIGRATION = '0072'"));
  const ui = read('components/modules/patrocinios.tsx');
  for (const token of [
    'Tipos de patrocínio fornecidos', 'aria-pressed={active}',
    'Filtrar por tipo de patrocínio', 'Tipos de patrocínio',
    'sponsorshipPlanVisual', 'SPONSOR_TYPE_ICONS',
    'não cria lançamento',
  ]) assert.ok(ui.includes(token), token);
});

console.log(`test-patrocinios: ${passed} verificações OK`);
