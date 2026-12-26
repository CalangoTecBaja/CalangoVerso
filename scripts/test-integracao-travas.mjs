// Travas da integração operacional, estoque e tarefas (migration
// 0030): máquina de estados da compra, item e unidade da necessidade,
// recebimento sem quantidade recusado, contagens de exclusão de
// tarefa, presença das travas na migration e na baseline, cliente sem
// fallback inseguro (delete_task, op_cancel_purchase, chave de
// idempotência na movimentação, botão desabilitado no envio, compra e
// financeiro ligados sem CRUD genérico). Sem navegador/Supabase.
// Uso: npm run test:integracao-travas
import assert from 'node:assert/strict';
import { lerFonteExpandida } from './modulos-puros.mjs';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'integracao-travas-'));
const source = readFileSync(join(root, 'lib/integracao-operacional.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
writeFileSync(join(tmp, 'integracao.mjs'), outputText);
const ops = await import(pathToFileURL(join(tmp, 'integracao.mjs')).href);

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

// ---------------------------------------------------------------------------
// Máquina de estados pura
// ---------------------------------------------------------------------------
check('transições válidas da compra', () => {
  assert.deepEqual(ops.nextPurchaseStatuses('solicitada'),
    ['em_cotacao', 'aprovada', 'rejeitada', 'cancelada']);
  assert.deepEqual(ops.nextPurchaseStatuses('em_cotacao'),
    ['aprovada', 'rejeitada', 'cancelada']);
  assert.deepEqual(ops.nextPurchaseStatuses('aprovada'),
    ['comprada', 'cancelada']);
  assert.deepEqual(ops.nextPurchaseStatuses('comprada'), ['recebida']);
});

check('sem saltos nem reabertura livre', () => {
  assert.equal(ops.canTransitionPurchase('solicitada', 'comprada'), false);
  assert.equal(ops.canTransitionPurchase('solicitada', 'recebida'), false);
  assert.equal(ops.canTransitionPurchase('aprovada', 'solicitada'), false);
  assert.equal(ops.canTransitionPurchase('comprada', 'aprovada'), false);
  assert.equal(ops.canTransitionPurchase('recebida', 'comprada'), false);
  assert.equal(ops.canTransitionPurchase('rejeitada', 'solicitada'), false);
  assert.equal(ops.canTransitionPurchase('cancelada', 'solicitada'), false);
  assert.equal(ops.canTransitionPurchase('aprovada', 'aprovada'), true);
});

check('recebimento sem quantidade pedida é recusado', () => {
  const result = ops.validateReceipt(
    { id: 'p1', status: 'comprada', quantity_requested: null }, [], 1);
  assert.equal(result.ok, false);
  assert.ok(result.message.includes('quantidade pedida'));
});

check('recebimento respeita o teto da quantidade pedida', () => {
  const purchase = { id: 'p1', status: 'comprada', quantity_requested: 10 };
  const receipts = [{ purchase_request_id: 'p1', quantity_received: 8 }];
  assert.equal(ops.validateReceipt(purchase, receipts, 3).ok, false);
  const ok = ops.validateReceipt(purchase, receipts, 2);
  assert.equal(ok.ok, true);
  assert.equal(ok.completes, true);
});

check('item e unidade da necessidade são exigidos', () => {
  const need = { inventory_item_id: 'item-1', unit: 'un' };
  assert.equal(ops.validateNeedItem(need, { id: 'item-1', unit: 'un' }), null);
  assert.ok(ops.validateNeedItem(need, { id: 'item-2', unit: 'un' })
    .includes('define o item'));
  assert.ok(ops.validateNeedItem(need, { id: 'item-1', unit: 'kg' })
    .includes('Unidade diferente'));
  assert.equal(
    ops.validateNeedItem({ inventory_item_id: null, unit: 'm' },
      { id: 'item-9', unit: 'M' }),
    null);
});

check('contagens de exclusão de tarefa nomeiam o impedimento', () => {
  assert.deepEqual(
    ops.taskDeleteSummary(
      { activeNeeds: 1, activeReservations: 2, openPurchases: 0 }),
    [
      '1 necessidade de material ativa',
      '2 reservas de estoque ativas',
      '0 compras abertas ligadas',
    ]);
  assert.equal(ops.taskDeleteBlocker(
    { activeNeeds: 0, activeReservations: 0, openPurchases: 0 }), null);
  const blocker = ops.taskDeleteBlocker(
    { activeNeeds: 0, activeReservations: 1, openPurchases: 1 });
  assert.ok(blocker.includes('1 reserva de estoque ativa'));
  assert.ok(blocker.includes('1 compra aberta ligada'));
  assert.ok(!blocker.includes('necessidade de material ativa,'));
});

check('migration 0030 ausente é reconhecida e declarada', () => {
  assert.equal(ops.isMissing0030Rpc({ code: 'PGRST202' }), true);
  assert.equal(ops.isMissing0030Rpc(
    { message: 'function public.delete_task(uuid) does not exist' }), true);
  assert.equal(ops.isMissing0030Rpc(
    { message: 'Sem permissão para excluir tarefa' }), false);
  assert.ok(ops.MISSING_0030_MESSAGE.includes('0030'));
  assert.ok(ops.MISSING_0030_MESSAGE.includes('Nada foi gravado'));
});

// ---------------------------------------------------------------------------
// Migration 0030: presença das travas
// ---------------------------------------------------------------------------
const sql = readFileSync(
  join(root, 'supabase/migrations/0030_integracao_travas.sql'), 'utf8');
const baseline = readFileSync(
  join(root, 'supabase/baseline/0000_baseline.sql'), 'utf8');

check('baseline contém a 0030 anexada', () => {
  assert.ok(baseline.includes('0030_integracao_travas.sql'));
  assert.ok(baseline.includes('create or replace function public.delete_task'));
  assert.ok(baseline.includes('create or replace function public.op_cancel_purchase'));
});

check('status cancelada entra no check da compra', () => {
  assert.ok(sql.includes('purchase_requests_status_check'));
  assert.ok(sql.includes("'cancelada'"));
});

check('delete de compra e financeiro ligados recusado fora da RPC', () => {
  assert.ok(sql.includes("current_setting('app.op_rpc', true)"));
  assert.ok(sql.includes('before insert or update or delete on public.purchase_requests'));
  assert.ok(sql.includes('before insert or update or delete on public.financial_transactions'));
  assert.ok(sql.includes('Compra ligada a necessidade não pode ser excluída'));
  assert.ok(sql.includes('Lançamento ligado a compra não pode ser excluído'));
  assert.ok(sql.includes('Cancelar compra'));
});

check('campos estruturais congelam após aprovação e financeiro ligado trava', () => {
  for (const field of ['estimated_value', 'quantity_requested', 'task_id',
    'inventory_item_id', 'material_need_id']) {
    assert.ok(sql.includes(field), field);
  }
  assert.ok(sql.includes("old.status in ('aprovada', 'comprada', 'recebida', 'cancelada')"));
  assert.ok(sql.includes('new.amount is distinct from old.amount'));
  assert.ok(sql.includes('new.status is distinct from old.status'));
  assert.ok(sql.includes('new.type is distinct from old.type'));
});

check('compra avulsa nasce solicitada e segue a máquina de estados', () => {
  assert.ok(sql.includes("new.status := 'solicitada'"));
  assert.ok(sql.includes("when old.status = 'solicitada'"));
  assert.ok(sql.includes("then new.status in ('em_cotacao', 'aprovada', 'rejeitada', 'cancelada')"));
  assert.ok(sql.includes("then new.status in ('comprada', 'cancelada')"));
  assert.ok(sql.includes("then new.status in ('recebida')"));
  assert.ok(sql.includes('Transição de compra inválida'));
});

check('recebimento exige quantidade, teto, item e unidade', () => {
  assert.ok(sql.includes('Compra sem quantidade pedida registrada não aceita recebimento'));
  assert.ok(sql.includes('v_remaining := v_purchase.quantity_requested - v_received_before'));
  assert.ok(sql.includes('O recebimento tem de entrar no item definido'));
  assert.ok(sql.includes('lower(trim(v_item.unit)) <> lower(trim(v_need.unit))'));
});

check('reserva exige mesmo item e mesma unidade da necessidade', () => {
  assert.ok(sql.includes('p_item_id <> v_need.inventory_item_id'));
  assert.ok(sql.includes('A necessidade define o item de estoque dela'));
});

check('delete_task exige tasks.manage e nomeia o impedimento', () => {
  assert.ok(sql.includes('create or replace function public.delete_task(p_task_id uuid)'));
  assert.ok(sql.includes("has_permission('tasks.manage')"));
  assert.ok(sql.includes('necessidade(s) de material ativa(s)'));
  assert.ok(sql.includes('reserva(s) de estoque ativa(s)'));
  assert.ok(sql.includes('compra(s) aberta(s) ligada(s)'));
  assert.ok(sql.includes('grant execute on function public.delete_task(uuid) to authenticated'));
  assert.ok(sql.includes('revoke all on function public.delete_task(uuid) from public, anon'));
});

check('delete_inventory_item recusa vínculo vivo e saldo', () => {
  assert.ok(sql.includes('saldo de %s %s em estoque'));
  assert.ok(sql.includes('reserva(s) ativa(s)'));
  assert.ok(sql.includes('recebimento(s) de compra'));
  assert.ok(sql.includes('Item de teste limpo'));
});

check('inventory_move sem reserva, com chave opcional e assinatura única', () => {
  assert.ok(sql.includes(
    'drop function if exists public.inventory_move(uuid, text, numeric, text)'));
  assert.ok(sql.includes('p_idempotency_key text default null'));
  assert.ok(sql.includes("if p_type = 'reserva' then"));
  assert.ok(sql.includes("op_claim_idempotency(p_idempotency_key, 'inventory_move')"));
  assert.ok(sql.includes(
    'grant execute on function public.inventory_move(uuid, text, numeric, text, text)'));
});

check('op_cancel_purchase estorna, recalcula e grava histórico', () => {
  assert.ok(sql.includes('create or replace function public.op_cancel_purchase('));
  assert.ok(sql.includes("has_permission('purchases.approve')"));
  assert.ok(sql.includes("set status = 'cancelada'"));
  assert.ok(sql.includes("set status = 'cancelado'"));
  assert.ok(sql.includes('op_refresh_need_status(v_purchase.material_need_id)'));
  assert.ok(sql.includes("'compra_cancelada'"));
  assert.ok(sql.includes('Compra com recebimento registrado não pode ser cancelada'));
});

check('conclusão de tarefa trava necessidade, dependência antiga e carimbo', () => {
  assert.ok(sql.includes('status not in (\'atendida\', \'cancelada\')'));
  assert.ok(sql.includes('old.depends_on_ids'));
  assert.ok(sql.includes('new.completed_at := now()'));
  assert.ok(sql.includes('new.completed_by := auth.uid()'));
  assert.ok(sql.includes('before insert or update of status, completed_at, completed_by, depends_on_ids'));
});

check('item nasce zero e ferramenta fora de uso limpa responsável', () => {
  assert.ok(sql.includes('new.quantity := 0'));
  assert.ok(sql.includes('before insert or update on public.inventory_items'));
  assert.ok(sql.includes("if new.status <> 'em_uso' then"));
  assert.ok(sql.includes('new.responsible_id := null'));
  assert.ok(sql.includes('create trigger guard_tool_responsible'));
});

check('nenhuma permissão nova na 0030', () => {
  assert.ok(!/insert into public\.permissions/i.test(sql));
  assert.ok(!/insert into public\.role_permissions/i.test(sql));
});

// ---------------------------------------------------------------------------
// Cliente sem fallback inseguro
// ---------------------------------------------------------------------------
const store = lerFonteExpandida(root, 'lib/store.tsx');
const recursos = readFileSync(
  join(root, 'components/modules/recursos.tsx'), 'utf8');
const painel = readFileSync(
  join(root, 'components/modules/integracao-operacional.tsx'), 'utf8');
const projetos = lerFonteExpandida(root, 'components/modules/projetos.tsx');
const shared = readFileSync(
  join(root, 'components/modules/shared.tsx'), 'utf8');

check('store: excluir tarefa no Supabase só pela RPC delete_task', () => {
  assert.ok(store.includes("supabase.rpc('delete_task'"));
  assert.ok(store.includes('MISSING_0030_MESSAGE'));
  assert.ok(store.includes('nunca delete genérico'));
});

check('store: movimentação com chave por envio e reserva recusada', () => {
  assert.ok(store.includes('p_idempotency_key: newIdempotencyKey()'));
  assert.ok(store.includes("if (type === 'reserva')"));
  assert.ok(store.includes('Reserva de estoque é pelo fluxo operacional'));
});

check('estoque: botão de movimentar desabilitado durante o envio', () => {
  assert.ok(recursos.includes('const [moving, setMoving] = useState(false)'));
  assert.ok(recursos.includes('disabled={moving}'));
  assert.ok(recursos.includes("moving ? 'Registrando…' : 'Registrar'"));
  assert.ok(recursos.includes("t !== 'reserva'"));
});

check('compras: ligada sem editar nem excluir genérico, status só válido', () => {
  assert.ok(recursos.includes('{!row.material_need_id && ('));
  assert.ok(recursos.includes('nextPurchaseStatuses(row.status)'));
  assert.ok(recursos.includes('!hasLiveFinancial(row)'));
  assert.ok(!recursos.includes('Object.entries(PURCHASE_STATUS_LABELS)'));
});

check('compras e painel: cancelar compra com confirmação pela RPC', () => {
  assert.ok(recursos.includes("supabase.rpc('op_cancel_purchase'"));
  assert.ok(recursos.includes('Cancelar compra?'));
  assert.ok(painel.includes("'op_cancel_purchase'"));
  assert.ok(painel.includes('cancel-purchase'));
  assert.ok(painel.includes('MISSING_0030_MESSAGE'));
});

check('financeiro ligado sem editar nem excluir genérico, com caminho', () => {
  assert.ok(recursos.includes('rowLocked={(row) => (row.purchase_request_id'));
  assert.ok(recursos.includes('Ligado a compra: ajuste pelo fluxo operacional;'));
  assert.ok(recursos.includes('estorno entra ao cancelar a compra'));
  assert.ok(shared.includes('rowLocked'));
});

check('ferramenta fora de uso manda responsible_id null explícito', () => {
  assert.ok(recursos.includes('responsible_id: null'));
  assert.ok(shared.includes('transformPayload'));
});

check('projetos: modal de excluir tarefa mostra as contagens', () => {
  assert.ok(projetos.includes('taskDeleteSummary(actions.deleteCounts)'));
  assert.ok(projetos.includes('fetchTaskDeleteCounts'));
  assert.ok(projetos.includes('taskDeleteBlocker(actions.deleteCounts)'));
});

check('projetos: concluir confere necessidade pendente e dependência antiga', () => {
  assert.ok(projetos.includes('pendingMaterialNeeds(mode, task.id)'));
  assert.ok(projetos.includes('editing?.depends_on_ids ?? []'));
  assert.ok(projetos.includes('Remover a dependência no mesmo salvamento não libera'));
});

console.log(`\n${passed} verificações passaram.`);
