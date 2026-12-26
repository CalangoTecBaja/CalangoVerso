// Regressão 2026-12-25: salvar a própria ficha dava erro de RLS em
// user_roles porque assignRoles fazia delete+insert de todos os cargos e
// o delete removia a permissão de quem salvava. Agora é por diferença.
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
const tmp = mkdtempSync(join(tmpdir(), 'ficha-cargos-'));
prepararModulosPuros(root, tmp);
async function loadTs(rel, out) {
  const src = readFileSync(join(root, rel), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './csv'", "from './csv.mjs'")
    .replaceAll("from './birthdays'", "from './birthdays.mjs'")
    .replaceAll("from './hierarquia'", "from './hierarquia.mjs'")
    .replaceAll("from './permissions'", "from './permissions.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  writeFileSync(join(tmp, out), outputText);
  return import(pathToFileURL(join(tmp, out)).href);
}
await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/birthdays.ts', 'birthdays.mjs');
await loadTs('lib/permissions.ts', 'permissions.mjs');
await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
await loadTs('lib/csv.ts', 'csv.mjs');
const { diffAssignment, validateRoleAssignment, friendlyMemberSaveError } =
  await loadTs('lib/members.ts', 'members.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('salvar sem mexer nos cargos não toca user_roles', () => {
  const d = diffAssignment(['administrador', 'capitania'], ['capitania', 'administrador']);
  assert.equal(d.unchanged, true);
  assert.deepEqual(d.added, []);
  assert.deepEqual(d.removed, []);
});

check('trocar cargo gera só o que entrou e o que saiu', () => {
  const d = diffAssignment(['administrador', 'capitania'], ['administrador', 'gerente']);
  assert.deepEqual(d.added, ['gerente']);
  assert.deepEqual(d.removed, ['capitania']);
  assert.deepEqual(d.kept, ['administrador']);
});

check('membro novo entra com todos os cargos como adicionados', () => {
  const d = diffAssignment([], ['trainee']);
  assert.deepEqual(d.added, ['trainee']);
  assert.equal(d.unchanged, false);
});

const managers = ['administrador', 'capitania', 'gerente'];
check('remover o próprio cargo de gestão é recusado em português', () => {
  const err = validateRoleAssignment({
    actorId: 'u1', memberId: 'u1',
    currentRoles: ['administrador', 'capitania'], nextRoles: ['membro'],
    managerRoles: managers,
  });
  assert.match(err, /próprio cargo de gestão/);
});

check('manter um cargo de gestão ao editar a própria ficha passa', () => {
  assert.equal(validateRoleAssignment({
    actorId: 'u1', memberId: 'u1',
    currentRoles: ['administrador', 'capitania'], nextRoles: ['capitania'],
    managerRoles: managers,
  }), null);
});

check('outra pessoa com permissão pode trocar os cargos', () => {
  assert.equal(validateRoleAssignment({
    actorId: 'u2', memberId: 'u1',
    currentRoles: ['administrador'], nextRoles: ['membro'],
    managerRoles: managers,
  }), null);
});

check('erro cru de RLS vira mensagem compreensível, sem nome de tabela', () => {
  const msg = friendlyMemberSaveError(
    'new row violates row-level security policy for table "user_roles"');
  assert.match(msg, /Sem permissão/);
  assert.doesNotMatch(msg, /user_roles|row-level/);
});

check('store não grava cargo direto: RPC transacional da 0029', () => {
  // A diferença saiu do cliente para a RPC assign_member_roles_subsystems
  // (transação + hierarquia + último gestor no servidor). Sem a RPC, o
  // cliente recusa declarando a migration, nunca volta ao delete+insert.
  const store = lerFonteExpandida(root, 'lib/store.tsx');
  assert.doesNotMatch(store, /from\('user_roles'\)\.(insert|delete)/);
  assert.match(store, /rpc\(\s*'assign_member_roles_subsystems'/);
  assert.match(store, /MISSING_0029_MESSAGE/);
  assert.match(store, /diffAssignment\(current\.roles, roles\)\.unchanged/);
});

console.log(`\n${passed} verificações da ficha/cargos verdes.`);
