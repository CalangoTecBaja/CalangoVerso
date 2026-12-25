// Exercita a lógica pura da integração operacional (P2 Fase 6,
// lib/integracao-operacional.ts + migration 0020): saldos físico/
// reservado/disponível derivados, progresso da necessidade (atendido/
// reservado/em compra/falta), recebimento parcial, validação de reserva
// e recebimento, idempotência (chave válida + replay sem reaplicar) e
// revisão de desbloqueio (material + dependências, nunca automática).
// Também confere mecanicamente a migration: RPCs idempotentes, RLS sem
// escrita direta, guards e nenhuma permissão nova. Sem navegador/Supabase.
// Uso: npm run test:integracao
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'integracao-test-'));
const source = readFileSync(join(root, 'lib/integracao-operacional.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
writeFileSync(join(tmp, 'integracao.mjs'), outputText);
const ops = await import(pathToFileURL(join(tmp, 'integracao.mjs')).href);

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const need = (over = {}) => ({
  id: 'need-1', task_id: 'task-1', title: 'Tubo de aço', quantity_needed: 10,
  unit: 'm', status: 'aberta', inventory_item_id: 'item-1',
  created_at: '2026-12-24T12:00:00Z', ...over,
});
const reservation = (over = {}) => ({
  id: 'res-1', material_need_id: 'need-1', item_id: 'item-1', quantity: 4,
  consumed_quantity: 0, status: 'ativa', created_at: '2026-12-24T12:00:00Z',
  ...over,
});
const receipt = (over = {}) => ({
  id: 'rec-1', purchase_request_id: 'buy-1', material_need_id: 'need-1',
  item_id: 'item-1', quantity_received: 3, idempotency_key: 'key-receipt-1',
  created_at: '2026-12-24T12:00:00Z', ...over,
});
const purchase = (over = {}) => ({
  id: 'buy-1', status: 'comprada', material_need_id: 'need-1',
  task_id: 'task-1', inventory_item_id: 'item-1', quantity_requested: 6,
  unit: 'm', estimated_value: 900, ...over,
});

// --- Saldos derivados -----------------------------------------------------
check('disponível = físico − reservado ativo (consumido/liberado fora)', () => {
  const balances = ops.stockBalances(20, [
    reservation({ quantity: 5, consumed_quantity: 2 }), // ativa: 3 presos
    reservation({ id: 'res-2', quantity: 4, consumed_quantity: 4, status: 'consumida' }),
    reservation({ id: 'res-3', quantity: 7, status: 'liberada' }),
    reservation({ id: 'res-4', item_id: 'item-2', quantity: 9 }),
  ], 'item-1');
  assert.deepEqual(balances, { physical: 20, reserved: 3, available: 17 });
});

check('disponível nunca negativo na exibição (dado legado inconsistente)', () => {
  const balances = ops.stockBalances(2, [reservation({ quantity: 5 })], 'item-1');
  assert.equal(balances.available, 0);
  assert.equal(balances.reserved, 5);
});

// --- Progresso da necessidade ---------------------------------------------
check('progresso: atendido + reservado + em compra + falta derivam', () => {
  const progress = ops.needProgress(need(), [
    reservation({ quantity: 4, consumed_quantity: 4, status: 'consumida' }),
    reservation({ id: 'res-2', quantity: 2 }),
  ], [receipt()], [purchase()]);
  assert.equal(progress.fulfilled, 4);
  assert.equal(progress.reservedActive, 2);
  assert.equal(progress.received, 3);
  assert.equal(progress.onOrder, 6); // comprada ainda aberta
  assert.equal(progress.shortage, 4); // 10 − 4 − 2
  assert.equal(progress.toBuy, 0); // falta já coberta pela compra
  assert.equal(progress.isFulfilled, false);
  assert.equal(progress.isCovered, false);
});

check('compra rejeitada/recebida não conta como em compra', () => {
  const progress = ops.needProgress(need(), [], [], [
    purchase({ status: 'rejeitada' }),
    purchase({ id: 'buy-2', status: 'recebida' }),
  ]);
  assert.equal(progress.onOrder, 0);
  assert.equal(progress.toBuy, 10);
});

check('necessidade atendida só pelo consumo, não pela reserva', () => {
  const reservedOnly = ops.needProgress(
    need(), [reservation({ quantity: 10 })], [], []);
  assert.equal(reservedOnly.isCovered, true);
  assert.equal(reservedOnly.isFulfilled, false);
  const consumed = ops.needProgress(need(), [
    reservation({ quantity: 10, consumed_quantity: 10, status: 'consumida' }),
  ], [], []);
  assert.equal(consumed.isFulfilled, true);
  assert.equal(consumed.shortage, 0);
});

// --- Recebimento parcial ----------------------------------------------------
check('recebimento parcial: estado, restante e conclusão derivados', () => {
  assert.equal(ops.purchaseProgress(purchase(), []).state, 'sem_recebimento');
  const partial = ops.purchaseProgress(purchase(), [receipt()]);
  assert.deepEqual(
    { received: partial.received, remaining: partial.remaining, state: partial.state },
    { received: 3, remaining: 3, state: 'parcial' });
  const complete = ops.purchaseProgress(purchase(), [
    receipt(), receipt({ id: 'rec-2', quantity_received: 3, idempotency_key: 'key-2' }),
  ]);
  assert.equal(complete.state, 'completo');
  assert.equal(complete.remaining, 0);
});

check('validar recebimento: excedente, status errado e zero são barrados', () => {
  assert.equal(ops.validateReceipt(purchase(), [receipt()], 3).completes, true);
  assert.equal(ops.validateReceipt(purchase(), [receipt()], 2).completes, false);
  assert.equal(ops.validateReceipt(purchase(), [receipt()], 4).ok, false);
  assert.equal(ops.validateReceipt(purchase({ status: 'aprovada' }), [], 1).ok, false);
  assert.equal(ops.validateReceipt(purchase(), [], 0).ok, false);
});

check('compra legada sem quantidade: exibição parcial, recebimento recusado (0030)', () => {
  const legacy = purchase({ quantity_requested: null });
  const progress = ops.purchaseProgress(legacy, [receipt()]);
  assert.equal(progress.remaining, null);
  assert.equal(progress.state, 'parcial');
  // Sem quantidade pedida não há teto: desde a 0030 o recebimento é
  // recusado até cancelar e solicitar de novo, com quantidade.
  const refused = ops.validateReceipt(legacy, [], 50);
  assert.equal(refused.ok, false);
  assert.ok(refused.message.includes('quantidade pedida'));
});

// --- Validação de reserva ---------------------------------------------------
check('reserva limitada pelo disponível e pela falta da necessidade', () => {
  const balances = { physical: 10, reserved: 8, available: 2 };
  const progress = ops.needProgress(need(), [], [], []);
  assert.equal(ops.validateReservation(balances, progress, 2).ok, true);
  assert.equal(ops.validateReservation(balances, progress, 3).ok, false);
  const almostDone = ops.needProgress(need(), [
    reservation({ quantity: 9, consumed_quantity: 9, status: 'consumida' }),
  ], [], []);
  assert.equal(
    ops.validateReservation({ physical: 50, reserved: 0, available: 50 }, almostDone, 2).ok,
    false);
  assert.equal(ops.validateReservation(balances, progress, 0).ok, false);
});

// --- Idempotência -----------------------------------------------------------
check('chave de idempotência: formato validado e geração única', () => {
  assert.equal(ops.isValidIdempotencyKey('12345678'), true);
  assert.equal(ops.isValidIdempotencyKey('curta'), false);
  assert.equal(ops.isValidIdempotencyKey('x'.repeat(129)), false);
  assert.equal(ops.isValidIdempotencyKey(null), false);
  const a = ops.newIdempotencyKey();
  const b = ops.newIdempotencyKey();
  assert.notEqual(a, b);
  assert.equal(ops.isValidIdempotencyKey(a), true);
});

check('replay idempotente não reaplica o registro', () => {
  const first = ops.applyIdempotent([], receipt());
  assert.equal(first.applied, true);
  const replay = ops.applyIdempotent(first.records, receipt({ id: 'rec-outro' }));
  assert.equal(replay.applied, false);
  assert.equal(replay.records.length, 1);
  assert.equal(replay.existing.id, 'rec-1');
  const other = ops.applyIdempotent(first.records,
    receipt({ id: 'rec-2', idempotency_key: 'key-receipt-2' }));
  assert.equal(other.applied, true);
  assert.equal(other.records.length, 2);
});

// --- Revisão de desbloqueio -------------------------------------------------
const task = (over = {}) => ({
  id: 'task-1', status: 'bloqueado', depends_on_ids: [], ...over,
});

check('desbloqueio pronto: material atendido e dependências concluídas', () => {
  const review = ops.unlockReview(task(), [task()], [need()], [
    reservation({ quantity: 10, consumed_quantity: 10, status: 'consumida' }),
  ], [], []);
  assert.equal(review.readyForReview, true);
  assert.equal(review.needsFulfilled, 1);
});

check('desbloqueio barrado por material pendente ou dependência aberta', () => {
  const materialPending = ops.unlockReview(
    task(), [task()], [need()], [reservation({ quantity: 10 })], [], []);
  assert.equal(materialPending.readyForReview, false);
  assert.equal(materialPending.materialCovered, true); // reservado ≠ atendido
  const depPending = ops.unlockReview(
    task({ depends_on_ids: ['task-0'] }),
    [task(), { id: 'task-0', status: 'em_andamento' }],
    [need({ status: 'atendida' })],
    [reservation({ quantity: 10, consumed_quantity: 10, status: 'consumida' })],
    [], []);
  assert.equal(depPending.readyForReview, false);
  assert.deepEqual(depPending.pendingDependencyIds, ['task-0']);
  const noNeeds = ops.unlockReview(task(), [task()], [], [], [], []);
  assert.equal(noNeeds.readyForReview, false);
});

// --- Etapa do fluxo ---------------------------------------------------------
check('etapa do fluxo deriva da compra/reserva, nunca é digitada', () => {
  const progress = ops.needProgress(need(), [], [], []);
  assert.equal(ops.flowStage(need(), progress, []), 'reserva');
  assert.equal(ops.flowStage(need({ inventory_item_id: null }), progress, []), 'compra');
  assert.equal(
    ops.flowStage(need(), progress, [purchase({ status: 'solicitada' })]), 'aprovacao');
  assert.equal(
    ops.flowStage(need(), progress, [purchase({ status: 'aprovada' })]), 'financeiro');
  assert.equal(ops.flowStage(need(), progress, [purchase()]), 'recebimento');
  const done = ops.needProgress(need(), [
    reservation({ quantity: 10, consumed_quantity: 10, status: 'consumida' }),
  ], [], []);
  assert.equal(ops.flowStage(need({ status: 'atendida' }), done, []), 'concluido');
  assert.equal(ops.flowStage(need({ status: 'cancelada' }), progress, []), 'cancelado');
});

// --- Migration 0020 (conferência mecânica) ----------------------------------
const sql = readFileSync(
  join(root, 'supabase/migrations/0020_integracao_operacional.sql'), 'utf8');
const baseline = readFileSync(
  join(root, 'supabase/baseline/0000_baseline.sql'), 'utf8');

check('0020: tabelas, view de saldos e colunas de ligação aditivas', () => {
  for (const table of [
    'material_needs', 'inventory_reservations', 'purchase_receipts',
    'operational_events', 'operational_idempotency_keys',
  ]) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}`));
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
  }
  assert.match(sql, /create or replace view public\.inventory_stock_balances/);
  assert.match(sql, /security_invoker = true/);
  assert.match(sql, /financial_one_per_purchase_idx/);
  assert.doesNotMatch(sql, /drop table|delete from|truncate/i);
});

check('0020: toda RPC do fluxo é idempotente e confere permissão existente', () => {
  const rpcs = [
    'op_create_material_need', 'op_reserve_material', 'op_release_reservation',
    'op_consume_reservation', 'op_request_purchase_for_need',
    'op_decide_purchase', 'op_mark_purchase_bought', 'op_receive_purchase',
    'op_cancel_material_need',
  ];
  for (const rpc of rpcs) {
    assert.match(sql, new RegExp(`create or replace function public\\.${rpc}\\(`));
    assert.match(sql, new RegExp(`op_claim_idempotency\\(p_idempotency_key, '${rpc}'\\)`));
    assert.match(sql, new RegExp(`grant execute on function public\\.${rpc}\\(`));
  }
  for (const permission of [
    'inventory.move', 'purchases.request', 'purchases.approve', 'tasks.manage',
  ]) {
    assert.ok(sql.includes(`has_permission('${permission}')`), permission);
  }
  // Nenhuma permissão nova é semeada (matriz 62×9 intacta).
  assert.doesNotMatch(sql, /insert into public\.permissions/);
  assert.doesNotMatch(sql, /insert into public\.role_permissions/);
});

check('0020: escrita direta negada e guards do fluxo presentes', () => {
  assert.match(sql, /revoke insert, update, delete on public\.material_needs/);
  assert.match(sql, /revoke all on public\.operational_idempotency_keys/);
  assert.doesNotMatch(sql, /create policy \w+ on public\.(material_needs|inventory_reservations|purchase_receipts|operational_events)\s+for (insert|update|delete)/);
  assert.match(sql, /create trigger guard_linked_purchase/);
  assert.match(sql, /create trigger guard_linked_financial/);
  // inventory_move substituída com a trava do reservado, mesma assinatura.
  assert.match(sql, /Saldo reservado/);
});

check('0020 anexada ao baseline com marcador de seção', () => {
  assert.ok(baseline.includes('-- ===== 0020_integracao_operacional.sql ====='));
  assert.ok(baseline.includes('op_receive_purchase'));
});

check('UI degrada sem a migration e não usa botão decorativo', () => {
  const ui = readFileSync(
    join(root, 'components/modules/integracao-operacional.tsx'), 'utf8');
  assert.match(ui, /missing-migration/);
  assert.match(ui, /Migration 0020 \(integração operacional\) ainda não aplicada/);
  assert.match(ui, /IndicatorStrip/);
  assert.match(ui, /SectionBlock/);
  assert.match(ui, /FilterBar/);
});

console.log(`\n${passed} verificações da integração operacional passaram.`);
