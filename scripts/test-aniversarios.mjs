// Exercita aniversários (lib/birthdays.ts, migration 0026): idade,
// validação, regra do 29/02 (comemora 28/02 em ano não bissexto),
// ordenação do mês, só ativos, e a fronteira de privacidade (view só
// dia/mês, widget exige diretório, idade só nos dados pessoais).
// Sem navegador e sem Supabase.
// Uso: npm run test:aniversarios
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
const tmp = mkdtempSync(join(tmpdir(), 'aniversarios-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './birthdays'", "from './birthdays.mjs'")
    .replaceAll("from './preferences'", "from './preferences.mjs'")
    .replaceAll("from './schedule'", "from './schedule.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
const b = await loadTs('lib/birthdays.ts', 'birthdays.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const natal = new Date(2026, 11, 24, 12, 0, 0); // 24/12/2026 local

check('idade em anos completos, antes e depois do aniversário', () => {
  assert.equal(b.ageOn(b.parseBirthDate('2002-12-24'), natal), 24);
  assert.equal(b.ageOn(b.parseBirthDate('2002-12-25'), natal), 23);
  assert.equal(b.ageOn(b.parseBirthDate('2002-12-23'), natal), 24);
  assert.equal(b.ageOn(b.parseBirthDate('2002-01-10'), natal), 24);
  assert.equal(b.ageLabel('2025-12-24', natal), '1 ano');
  assert.equal(b.ageLabel('2002-12-24', natal), '24 anos');
  assert.equal(b.ageLabel(undefined, natal), null);
});

check('29/02 comemora 28/02 em ano não bissexto e a idade vira nesse dia', () => {
  assert.deepEqual(b.observedBirthday(29, 2, 2027), { day: 28, month: 2 });
  assert.deepEqual(b.observedBirthday(29, 2, 2028), { day: 29, month: 2 });
  const parts = b.parseBirthDate('2004-02-29');
  assert.equal(b.ageOn(parts, new Date(2027, 1, 27)), 22);
  assert.equal(b.ageOn(parts, new Date(2027, 1, 28)), 23);
  assert.equal(b.ageOn(parts, new Date(2028, 1, 28)), 23);
  assert.equal(b.ageOn(parts, new Date(2028, 1, 29)), 24);
});

check('validação: opcional, data real, não futura, idade plausível', () => {
  assert.equal(b.validateBirthDate('', natal), null);
  assert.equal(b.validateBirthDate('2002-12-24', natal), null);
  assert.match(b.validateBirthDate('2023-02-29', natal), /inválida/);
  assert.match(b.validateBirthDate('24/12/2002', natal), /inválida/);
  assert.match(b.validateBirthDate('2026-12-25', natal), /futura/);
  assert.match(b.validateBirthDate('1900-01-01', natal), /implausível/);
  assert.equal(b.parseBirthDate('2023-02-29'), null);
});

const member = (id, name, status = 'ativo') => ({
  id, full_name: name, email: `${id}@demo`, roles: ['membro'],
  subsystem_ids: [], status, created_at: '2026-01-01T00:00:00Z',
});
const members = [
  member('a', 'Ana'), member('b', 'Bruno'), member('c', 'Carla'),
  member('d', 'Diego', 'arquivado'), member('e', 'Elisa', 'pendente'),
  member('f', 'Fabio'),
];
const birthdays = [
  { member_id: 'b', birth_day: 30, birth_month: 12 },
  { member_id: 'a', birth_day: 24, birth_month: 12 },
  { member_id: 'c', birth_day: 24, birth_month: 12 },
  { member_id: 'd', birth_day: 24, birth_month: 12 },
  { member_id: 'e', birth_day: 25, birth_month: 12 },
  { member_id: 'f', birth_day: 10, birth_month: 1 },
];

check('aniversariantes do mês ordenados pelo dia, só ativos', () => {
  const items = b.birthdaysOfMonth(birthdays, members, 2026, 12, natal);
  assert.deepEqual(items.map((i) => i.member_id), ['a', 'c', 'b']);
  assert.equal(items[0].isToday, true);
  assert.equal(items[2].daysUntil, 6);
  const jan = b.birthdaysOfMonth(birthdays, members, 2027, 1, natal);
  assert.deepEqual(jan.map((i) => i.member_id), ['f']);
});

check('ocorrência anual recorrente com 29/02 observado', () => {
  const leap = [{ member_id: 'a', birth_day: 29, birth_month: 2 }];
  const in2027 = b.birthdayOccurrencesInYear(leap, members, 2027, natal);
  assert.equal(in2027[0].day, 28);
  assert.equal(in2027[0].month, 2);
  const in2028 = b.birthdayOccurrencesInYear(leap, members, 2028, natal);
  assert.equal(in2028[0].day, 29);
});

check('derivação dia/mês nunca carrega o ano', () => {
  assert.deepEqual(
    b.birthdayFromBirthDate('a', '2002-12-24'),
    { member_id: 'a', birth_day: 24, birth_month: 12 });
  assert.equal(b.birthdayFromBirthDate('a', undefined), null);
});

check('migration 0026: coluna restrita e view só dia/mês com diretório', () => {
  const sql = readFileSync(join(root, 'supabase/migrations/0026_aniversarios.sql'), 'utf8');
  assert.match(sql, /add column if not exists birth_date date/);
  assert.match(sql, /create or replace view public\.member_birthdays/);
  assert.match(sql, /extract\(day from pd\.birth_date\)/);
  assert.match(sql, /extract\(month from pd\.birth_date\)/);
  assert.doesNotMatch(sql, /extract\(year from pd\.birth_date\)/);
  assert.match(sql, /has_permission\('members\.view_directory'\)/);
  assert.match(sql, /revoke all on public\.member_birthdays from anon/);
  const baseline = readFileSync(join(root, 'supabase/baseline/0000_baseline.sql'), 'utf8');
  assert.match(baseline, /member_birthdays/);
});

check('telas: ficha com idade, calendário e widget com permissão', () => {
  const perfil = readFileSync(join(root, 'components/modules/membro-perfil.tsx'), 'utf8');
  assert.match(perfil, /Data de nascimento/);
  assert.match(perfil, /ageLabel\(personal\.birth_date\)/);
  const form = lerFonteExpandida(root, 'components/modules/membros.tsx');
  assert.match(form, /Data de nascimento/);
  assert.match(form, /validateMemberFormField/);
  const central = readFileSync(join(root, 'components/modules/central.tsx'), 'utf8');
  assert.match(central, /aniversario/);
  assert.match(central, /members\.view_directory/);
  assert.match(central, /Aniversário de/);
  const dash = readFileSync(join(root, 'lib/dashboard.ts'), 'utf8');
  assert.match(dash, /case 'aniversarios': return has\('members\.view_directory'\)/);
  // Faixa fina da I4: hoje e sete dias nomeados, resto do mês como
  // contagem para o Calendário filtrado por tipo.
  assert.match(dash, /birthdayStrip/);
  assert.match(dash, /tipo=aniversario/);
  assert.match(central, /searchParams\.get\('tipo'\)/);
  const widget = readFileSync(join(root, 'components/modules/inicio-dashboard.tsx'), 'utf8');
  assert.match(widget, /case 'aniversarios'/);
  assert.match(widget, /Nenhum aniversário neste mês/);
  assert.match(widget, /neste mês/);
});

console.log(`\n${passed} verificações de aniversários passaram.`);
