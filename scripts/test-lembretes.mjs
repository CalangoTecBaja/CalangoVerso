// Lembretes individuais (0054) e cards: dono resolvido igual ao
// backfill da migration, recorte só do próprio usuário, estado pelo
// dia civil da Bahia, ordenação por vencimento e conferência de que
// aba, dashboard, mascote e CalangoGPT usam o mesmo recorte.
// Uso: npm run test:lembretes
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'lembretes-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
const lembretes = await loadTs('lib/lembretes.ts', 'lembretes.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const texto = (rel) => readFileSync(join(root, rel), 'utf8');

const base = {
  id: 'r1', title: 'Meu', due_at: '2026-12-27T21:00:00.000Z',
  is_done: false, created_at: '2026-12-20T12:00:00.000Z',
};

check('dono: owner_id manda, legado cai para responsável e criador', () => {
  assert.equal(lembretes.reminderOwnerId(
    { owner_id: 'dona', assignee_id: 'outro', created_by: 'cap' }), 'dona');
  assert.equal(lembretes.reminderOwnerId(
    { assignee_id: 'dona', created_by: 'cap' }), 'dona');
  assert.equal(lembretes.reminderOwnerId({ created_by: 'dona' }), 'dona');
  assert.equal(lembretes.reminderOwnerId({}), null);
});

check('recorte: só os próprios, órfão e alheio fora, sem usuário nada', () => {
  const rows = [
    { ...base, id: 'a', owner_id: 'dona' },
    { ...base, id: 'b', assignee_id: 'dona', created_by: 'cap' },
    { ...base, id: 'c', owner_id: 'outro', created_by: 'dona' },
    { ...base, id: 'd' },
  ];
  assert.deepEqual(
    lembretes.ownReminders(rows, 'dona').map((r) => r.id), ['a', 'b']);
  assert.deepEqual(lembretes.ownReminders(rows, null), []);
  assert.equal(lembretes.isOwnReminder(rows[2], 'dona'), false,
    'quem criou para outra pessoa não lê');
});

check('estado pelo dia civil da Bahia: vencido, hoje, futuro, feito', () => {
  // 2026-12-26 16:30 na Bahia.
  const now = new Date('2026-12-26T19:30:00.000Z');
  const at = (due_at, is_done = false) => lembretes.reminderState(
    { due_at, is_done }, now);
  assert.equal(at('2026-12-25T21:00:00.000Z'), 'vencido');
  // Hoje às 09:00 da Bahia, hora já passada: continua hoje, não vencido.
  assert.equal(at('2026-12-26T12:00:00.000Z'), 'hoje');
  // Hoje às 23:30 da Bahia ainda é hoje, mesmo virando o dia em UTC.
  assert.equal(at('2026-12-27T02:30:00.000Z'), 'hoje');
  assert.equal(at('2026-12-27T12:00:00.000Z'), 'futuro');
  assert.equal(at('2026-12-20T12:00:00.000Z', true), 'feito');
});

check('ordenação por vencimento, feitos por último', () => {
  const rows = [
    { ...base, id: 'feito-velho', due_at: '2026-12-20T12:00:00.000Z', is_done: true },
    { ...base, id: 'futuro', due_at: '2027-01-05T12:00:00.000Z' },
    { ...base, id: 'vencido', due_at: '2026-12-24T12:00:00.000Z' },
    { ...base, id: 'feito-novo', due_at: '2026-12-25T12:00:00.000Z', is_done: true },
    { ...base, id: 'hoje', due_at: '2026-12-26T21:00:00.000Z' },
  ];
  assert.deepEqual(lembretes.sortReminders(rows).map((r) => r.id),
    ['vencido', 'hoje', 'futuro', 'feito-novo', 'feito-velho']);
});

check('aba: cards primeiro, lista alternativa, sem responsável', () => {
  const ui = texto('components/modules/colaboracao.tsx');
  assert.match(ui, /useState<'cards' \| 'lista'>\('cards'\)/);
  assert.match(ui, /ownReminders\(data\.reminders, currentUser\?\.id\)/);
  assert.match(ui, /sortReminders\(mine/);
  assert.match(ui, /REMINDER_STATE_LABEL\[state\]/);
  assert.ok(!ui.includes("label=\"Responsável\""),
    'formulário sem escolher responsável');
  assert.ok(!ui.includes('canModerate || r.created_by'),
    'calendar.manage não modera lembrete');
  assert.match(ui, /Lembrete é individual: só você vê/);
});

check('dashboard, mascote e CalangoGPT só com lembretes próprios', () => {
  const dash = texto('lib/dashboard.ts');
  assert.match(dash, /ownReminders\(data\.reminders, user\.id\)/);
  assert.match(dash, /ownReminders\(data\.reminders, input\.user\.id\)/);
  assert.match(dash, /isOwnReminder\(reminder, user\.id\)/);
  assert.ok(!dash.includes('responsável: ${data.members.find'),
    'agenda não mostra responsável de lembrete alheio');
  assert.match(texto('lib/mascote.ts'),
    /ownReminders\(ctx\.data\.reminders, ctx\.user\.id\)/);
  assert.match(texto('lib/cali-context-server.ts'),
    /data\.reminders = ownReminders\(/);
});

check('migration 0054 aditiva, baseline anexada, schema declarado 0054', () => {
  const mig = texto('supabase/migrations/0054_lembretes_individuais.sql');
  assert.match(mig, /add column if not exists owner_id/);
  assert.match(mig, /using \(owner_id = auth\.uid\(\)\)/);
  assert.ok(!/has_permission\('calendar\.manage'\)/.test(mig),
    'sem moderação por calendar.manage');
  assert.ok(!/delete from public\.reminders/i.test(mig),
    'backfill não apaga lembrete');
  assert.ok(texto('supabase/baseline/0000_baseline.sql')
    .includes('-- 0054_lembretes_individuais.sql (anexada a baseline)'));
  assert.match(texto('lib/platform-status.ts'),
    /export const SCHEMA_MIGRATION = '0054';/);
});

check('demo com dono e regra declarada no nav', () => {
  const demo = texto('lib/demo-data.ts');
  assert.match(demo, /owner_id: 'm-lider', assignee_id: 'm-lider', created_by: 'm-gerente'/);
  assert.match(texto('lib/nav.ts'), /Nem Capitania nem administrador leem lembrete alheio/);
});

console.log(`${passed} verificações de lembretes aprovadas.`);
