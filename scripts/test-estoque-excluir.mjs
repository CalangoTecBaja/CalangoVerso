// Exclusão de item do estoque (0025): lógica pura do resumo de
// confirmação + conferência mecânica da migration (permissão, ordem das
// dependências restritivas, auditoria, sem permissão nova) e da tela
// (botão só com inventory.manage, modal nomeando item/saldo).
// Sem navegador/Supabase. Uso: npm run test:estoque-excluir
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'estoque-excluir-test-'));
const source = readFileSync(join(root, 'lib/inventory-delete.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
writeFileSync(join(tmp, 'inventory-delete.mjs'), outputText);
const del = await import(pathToFileURL(join(tmp, 'inventory-delete.mjs')).href);

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('resumo pluraliza contagens reais', () => {
  assert.deepEqual(
    del.inventoryDeleteSummary({ transactions: 3, reservations: 1, receipts: 0 }),
    [
      '3 movimentações do histórico',
      '1 reserva ligada',
      '0 recebimentos de compra ligados',
    ],
  );
});

check('contagem indisponível é declarada, nunca zero inventado', () => {
  const lines = del.inventoryDeleteSummary({ transactions: 0, reservations: null, receipts: null });
  assert.ok(lines[1].includes('indisponível'));
  assert.ok(lines[2].includes('indisponível'));
  assert.ok(!lines.join(' ').includes('0 reservas'));
});

check('migration ausente reconhecida (PGRST202/schema cache)', () => {
  assert.equal(del.isMissingDeleteRpc({ code: 'PGRST202' }), true);
  assert.equal(del.isMissingDeleteRpc({ message: 'function delete_inventory_item not found' }), true);
  assert.equal(del.isMissingDeleteRpc({ message: 'Sem permissão' }), false);
  assert.ok(del.MISSING_0025_MESSAGE.includes('0025'));
});

const sql = readFileSync(
  join(root, 'supabase/migrations/0025_excluir_item_estoque.sql'), 'utf8');

check('RPC exige inventory.manage e trava a linha', () => {
  assert.ok(sql.includes("has_permission('inventory.manage')"));
  assert.ok(sql.includes('for update'));
  assert.ok(sql.includes('security definer'));
});

check('dependências restritivas apagadas antes do item, na ordem', () => {
  const reservations = sql.indexOf('delete from public.inventory_reservations');
  const receipts = sql.indexOf('delete from public.purchase_receipts');
  const transactions = sql.indexOf('delete from public.inventory_transactions');
  const item = sql.indexOf('delete from public.inventory_items');
  assert.ok(reservations > -1 && receipts > reservations);
  assert.ok(transactions > receipts && item > transactions);
});

check('auditoria gravada e nenhuma permissão nova', () => {
  assert.ok(sql.includes('insert into public.audit_logs'));
  assert.ok(!/insert into public\.permissions/i.test(sql));
  assert.ok(sql.includes('grant execute on function public.delete_inventory_item(uuid) to authenticated'));
  assert.ok(sql.includes('revoke all on function public.delete_inventory_item(uuid) from public, anon'));
});

const ui = readFileSync(join(root, 'components/modules/recursos.tsx'), 'utf8');
check('botão Excluir só com inventory.manage (mobile e desktop)', () => {
  const buttons = ui.match(/aria-label=\{`Excluir \$\{item\.name\}`\}/g) ?? [];
  assert.equal(buttons.length, 2);
  assert.ok(ui.includes('const canManage = can(currentUser, \'inventory.manage\')'));
});

check('modal nomeia item, saldo e o que apaga junto', () => {
  assert.ok(ui.includes('Excluir item do estoque?'));
  assert.ok(ui.includes('saldo atual'));
  assert.ok(ui.includes('inventoryDeleteSummary(deleteCounts)'));
  assert.ok(ui.includes('Cancelar'));
});

console.log(`\n${passed} verificações passaram.`);
