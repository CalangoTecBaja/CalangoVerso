// Ficha alheia parcial por administrador (0075): selo salva como
// estiver, patch só com campo editado, formato errado continua
// erro e completude segue pendente. Só dados fictícios.
// Uso: npm run test:ficha-parcial
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'ficha-parcial-test-'));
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
await loadTs('lib/birthdays.ts', 'birthdays.mjs');
await loadTs('lib/permissions.ts', 'permissions.mjs');
await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
await loadTs('lib/csv.ts', 'csv.mjs');
const members = await loadTs('lib/members.ts', 'members.mjs');
const {
  isAdminPartialRecord, buildAdminPartialPatch,
  validateMemberFormField, computeCompleteness,
} = members;

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const EMPTY = {
  full_name: 'Pessoa Teste', display_name: '', photo_url: '',
  auth_email: '', rg: '', rg_issuer: '', rg_uf: '', cpf: '',
  identity_model: 'antigo', phone: '', contact_email: '',
  birth_date: '', blood_type: '', allergy_status: '',
  allergy_description: '', emergency_name: '', emergency_phone: '',
  emergency_relationship: '', roles: ['trainee'], subsystem_ids: [],
  primary_subsystem_id: '', primary_nucleo_id: '', entry_date: '',
  entry_season_id: '', situation: 'ativo', course: '', skills: '',
};

check('parcial só com selo, ficha alheia e membro existente', () => {
  assert.equal(isAdminPartialRecord(
    { actorIsAdmin: true, isSelf: false, hasMember: true }), true);
  assert.equal(isAdminPartialRecord(
    { actorIsAdmin: true, isSelf: true, hasMember: true }), false);
  assert.equal(isAdminPartialRecord(
    { actorIsAdmin: false, isSelf: false, hasMember: true }), false);
  assert.equal(isAdminPartialRecord(
    { actorIsAdmin: true, isSelf: false, hasMember: false }), false);
});

check('patch só com campo editado, em formato de banco', () => {
  const patch = buildAdminPartialPatch(EMPTY, {
    ...EMPTY, phone: '(71) 99999-0000', emergency_name: 'Mae Teste',
    allergy_status: 'possui',
  });
  assert.deepEqual(patch, {
    phone: '+5571999990000',
    allergy_status: 'possui',
    emergency_name: 'Mae Teste',
  });
});

check('modelo de identidade inferido não viaja sem edição', () => {
  const patch = buildAdminPartialPatch(EMPTY, {
    ...EMPTY, cpf: '529.982.247-25',
  });
  assert.deepEqual(patch, { cpf: '52998224725' });
});

check('vazio não trava no parcial, formato errado trava', () => {
  const opts = { partialAdmin: true };
  assert.equal(validateMemberFormField('cpf', EMPTY, opts), null);
  assert.equal(validateMemberFormField('blood_type', EMPTY, opts), null);
  assert.equal(validateMemberFormField(
    'allergy_description', { ...EMPTY, allergy_status: 'possui' }, opts),
  null);
  assert.match(validateMemberFormField(
    'cpf', { ...EMPTY, cpf: '111.111.111-11' }, opts), /CPF inválido/);
  assert.match(validateMemberFormField(
    'emergency_phone', { ...EMPTY, emergency_phone: '123' }, opts),
  /inválido/);
});

check('completude: emergência parcial segue pendente', () => {
  const member = {
    id: 'm1', full_name: 'Pessoa Teste', email: '', status: 'ativo',
    roles: ['trainee'], subsystem_ids: ['s1'], course: '',
    created_at: new Date().toISOString(),
  };
  const partial = computeCompleteness(
    member, undefined, undefined, 1, Date.now(),
    { emergencyComplete: false });
  assert.ok(partial.pending_fields.includes('Contato de emergência'));
  const complete = computeCompleteness(
    member, undefined, undefined, 1, Date.now(),
    { emergencyComplete: true });
  assert.ok(!complete.pending_fields.includes('Contato de emergência'));
});

check('migration e tela declaram a regra que mudou', () => {
  const migration = readFileSync(join(
    root, 'supabase/migrations/0075_ficha_parcial_administrador.sql'),
  'utf8');
  assert.match(migration, /admin_save_member_record_partial/);
  assert.match(migration, /changed_fields/);
  assert.match(migration, /selo sozinho/);
  const form = readFileSync(join(
    root, 'components/modules/membros-formulario.tsx'), 'utf8');
  assert.match(form, /Ficha parcial de outra pessoa/);
  assert.match(form, /saveMemberRecordPartial/);
});

console.log(`${passed} verificações da ficha parcial verdes.`);
