// Defeitos da auditoria ao vivo de 2026-12-28, um por trava:
// 1. contagem de cadastros pendentes com fonte única;
// 2. acumulado por subsistema sem duplicar e contas sem vencimento;
// 3. linha do tempo declarando participação ligada;
// 4. sem texto interno de indicador e sem nome de arquivo em botão;
// 5. navegação com retorno imediato e drawer que não cancela o clique;
// 6. launcher compacto no móvel;
// 7. documento sem revisão com destaque proporcional.
// Uso: npm run test:auditoria-2026-12-28
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'auditoria-test-'));
prepararModulosPuros(root, tmp);
async function loadTs(rel, out) {
  const source = readFileSync(join(root, rel), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    },
  });
  const file = join(tmp, out);
  writeFileSync(file, outputText);
  return import(pathToFileURL(file).href);
}
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks += 1; };

// 1. Fonte única de cadastros pendentes.
const pend = await loadTs(
  'lib/cadastros-pendentes.ts', 'cadastros-pendentes.mjs');
const capitania = { status: 'ativo', roles: ['capitania'] };
const membro = { status: 'ativo', roles: ['membro'] };
ok(pend.pendingRegistrationsCount({
  mode: 'supabase', currentUser: capitania,
  pendingRegistrations: [{ id: '1' }],
  members: [{ status: 'pendente' }, { status: 'pendente' }],
}) === 1, 'modo real conta a fila sem perfil, não membro pendente');
ok(pend.pendingRegistrationsCount({
  mode: 'supabase', currentUser: membro,
  pendingRegistrations: [{ id: '1' }], members: [],
}) === 0, 'quem não aprova não recebe contagem da fila');
for (const file of [
  'components/modules/inicio-dashboard.tsx',
  'components/modules/membros.tsx',
  'components/assistente-launcher.tsx',
]) {
  ok(read(file).includes('pendingRegistrationsCount({'),
    `${file} usa a fonte única`);
}
ok(read('components/modules/sistema.tsx')
  .includes("refreshCollections(['pending_registrations'])"),
'Administração relê a fila ao abrir');

// 2. Financeiro: acumulado duplicado da RPC antiga é recuperado e
// contas sem vencimento são separadas.
const fin = await loadTs('lib/financeiro.ts', 'financeiro.mjs');
const duplicated = Array.from({ length: 36 }, (_, i) => {
  const month = Math.floor(i / 3);
  return month >= 2 ? 343 : 0;
});
const normalized = fin.normalizeFinanceDashboard({
  full_access: true, year: 2026, balance: 0,
  goal: {}, week_expenses: {},
  payables: {
    total: 500, count: 2, overdue_total: 0, overdue_count: 0,
    next_30_total: 0, next_30_count: 0, next_due_at: null,
    next_due_total: 0, no_due_total: 500, no_due_count: 2,
  },
  subsystem_spending: [{
    subsystem_id: null, subsystem_name: 'Sem subsistema',
    total: 343, share: 1, cumulative_by_month: duplicated,
  }],
  subsystem_spending_total: 343,
}, 2026);
ok(normalized.subsystem_spending[0].cumulative_by_month.length === 12,
  'acumulado volta a ter 12 posições');
ok(normalized.subsystem_spending[0].cumulative_by_month[11] === 343
  && normalized.subsystem_spending[0].total === 343,
'total e acumulado até dezembro são o mesmo número');
ok(normalized.payables.no_due_count === 2
  && normalized.payables.no_due_total === 500,
'contas sem vencimento separadas no agregado');
const computed = fin.computeFinanceDashboard({
  transactions: [
    {
      type: 'despesa', status: 'previsto', amount: 200,
      due_at: null, paid_at: null, created_at: '2026-12-01',
    },
    {
      type: 'despesa', status: 'realizado', amount: 100,
      due_at: null, paid_at: '2026-03-10', created_at: '2026-03-01',
      subsystem_id: null,
    },
    {
      type: 'despesa', status: 'realizado', amount: 243,
      due_at: null, paid_at: '2026-11-10', created_at: '2026-11-01',
      subsystem_id: null,
    },
  ],
  subsystems: [], goals: [], fullAccess: true, year: 2026,
  now: new Date(2026, 11, 28),
});
ok(computed.payables.no_due_count === 1
  && computed.payables.no_due_total === 200,
'cálculo local separa prevista sem vencimento');
ok(computed.subsystem_spending[0].total === 343
  && computed.subsystem_spending[0].cumulative_by_month[11] === 343,
'cálculo local fecha total e acumulado');
const migration = read(
  'supabase/migrations/0070_financeiro_acumulado_contas_sem_vencimento.sql');
ok((migration.match(/select distinct subsystem_id/g) ?? []).length === 2,
  'migration distingue subsistema antes do cross join, gastos e arrecadação');
ok(migration.includes("'no_due_total'") && migration.includes("'no_due_count'"),
  'migration separa contas sem vencimento');
ok(read('components/modules/recursos.tsx')
  .includes('contas previstas sem vencimento cadastrado'),
'tela declara as contas sem vencimento');

// 3. Competições: vínculo declarado, provas declaradas.
const legado = read('components/modules/legado.tsx');
ok(legado.includes('Carro do ano') && legado.includes('sem participação ligada')
  && legado.includes('participação de ${entryPrototype.name}'),
'linha do tempo separa carro do ano de participação ligada');
ok(read('components/modules/participacoes.tsx')
  .includes('colocações por prova não cadastradas (0 de 7)'),
'provas 0 de 7 declarado como não cadastrado');

// 4. Sem vazamento interno.
const shared = read('components/modules/shared.tsx');
ok(!shared.includes('indicador\' : \'indicadores\'} nesta aba')
  && shared.includes('Ver mais ${overflow}'),
'overflow de indicadores vira botão nomeado, sem texto interno');
const escritas = await loadTs(
  'lib/escritas-seguras.ts', 'escritas-seguras.mjs');
ok(escritas.recordDisplayName({
  name: 'CL-04', cover_photo_path: 'abc/capa.webp',
}, 'cover_photo_path') === 'CL-04',
'nome do protótipo vence caminho da capa');
ok(escritas.recordDisplayName({
  cover_photo_path: 'abc/capa.webp',
}, 'cover_photo_path') === null,
'caminho de arquivo sozinho não vira nome');
ok(shared.includes('recordDisplayName(row, columns[0]?.key)'),
  'botões da linha usam nome humano');

// 5. Navegação com retorno imediato.
ok(read('app/(app)/loading.tsx').includes('ModuleLoading'),
  'troca de hub anuncia carregamento');
const shell = read('components/shell.tsx');
ok(shell.includes('useLinkStatus') && shell.includes('NavPending'),
  'item de navegação mostra giro no clique');
ok(shell.includes('if (active) setMobileOpen(false)'),
  'drawer só fecha na mudança de rota ou no mesmo hub');
ok(read('components/hub-view.tsx').includes('TabPending'),
  'aba do hub mostra giro no clique');

// 6. Launcher compacto no móvel.
const launcher = read('components/assistente-launcher.tsx');
ok(launcher.includes('h-11 w-11')
  && launcher.includes('relative z-40 shrink-0 print:hidden')
  && launcher.includes('absolute right-0 top-full mt-2')
  && !launcher.includes('fixed bottom-'),
'launcher compacto no cabeçalho, sem sobrepor ações quando fechado');
ok(shell.split('<AssistenteLauncher />').length === 2
  && shell.indexOf('<AssistenteLauncher />') < shell.indexOf('</header>'),
'launcher único dentro do cabeçalho');
ok(shell.includes('pb-[calc(6rem+env(safe-area-inset-bottom))]'), 'conteúdo tem respiro para barra móvel');

// 7. Documentos sem revisão.
const docs = await loadTs('lib/documentos.ts', 'documentos.mjs');
const now = new Date(2026, 11, 28);
ok(docs.documentAge({
  status: 'Aprovado', created_at: '2025-09-01', updated_at: '2025-09-01',
}, now)?.level === 'vencida', 'mais de um ano sem revisão é vencida');
ok(docs.documentAge({
  status: 'Obsoleto', created_at: '2020-01-01', updated_at: '2020-01-01',
}, now) === null, 'obsoleto não cobra revisão');
ok(docs.documentsNeedingReview([
  { status: 'Aprovado', created_at: '2025-01-01' },
  { status: 'Aprovado', created_at: '2026-12-01' },
], now).length === 1, 'fila de revisão vencida conta só quem passou de um ano');
ok(read('components/modules/engenharia.tsx')
  .includes('Sem revisão há mais de 1 ano'),
'Engenharia destaca e filtra revisão vencida');

// Vazios com próximo passo.
ok(read('components/modules/recursos.tsx')
  .includes('Cadastre a primeira em Nova ferramenta'),
'Oficina vazia declara o próximo passo');
ok(read('components/modules/projetos.tsx')
  .includes('Crie a primeira tarefa desta coluna'),
'coluna vazia do Kanban declara o próximo passo');

console.log(`auditoria 2026-12-28: ${checks} verificações verdes`);
