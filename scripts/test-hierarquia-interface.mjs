// Interface da hierarquia H1+H2: sete cargos, selo técnico separado,
// função Piloto, núcleos de Gestão, fila só do comando e degradação
// honesta sem as migrations. Lógica pura de lib/hierarquia.ts, lib/nav.ts
// e lib/dashboard.ts, mais checagens de fonte das telas. Sem navegador.
// Uso: node scripts/test-hierarquia-interface.mjs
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
const tmp = mkdtempSync(join(tmpdir(), 'hierarquia-ui-'));
prepararModulosPuros(root, tmp);

async function loadTs(rel, out) {
  const src = readFileSync(join(root, rel), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './permissions'", "from './permissions.mjs'")
    .replaceAll("from './hierarquia'", "from './hierarquia.mjs'")
    .replaceAll("from './schedule'", "from './schedule.mjs'")
    .replaceAll("from './preferences'", "from './preferences.mjs'")
    .replaceAll("from './birthdays'", "from './birthdays.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  writeFileSync(join(tmp, out), outputText);
  return import(pathToFileURL(join(tmp, out)).href);
}

await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/permissions.ts', 'permissions.mjs');
const hier = await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
await loadTs('lib/schedule.ts', 'schedule.mjs');
const nav = await loadTs('lib/nav.ts', 'nav.mjs');
await loadTs('lib/preferences.ts', 'preferences.mjs');
await loadTs('lib/birthdays.ts', 'birthdays.mjs');
const dash = await loadTs('lib/dashboard.ts', 'dashboard.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const person = (over = {}) => ({
  id: 'u1', full_name: 'Pessoa Teste', status: 'ativo', roles: ['membro'],
  subsystem_ids: [], ...over,
});
const has = (member, perm) => hier.effectiveMemberPermissions(member).has(perm);

check('sete cargos, Líder curto e Vice nos seletores', () => {
  assert.deepEqual([...hier.HIERARCHY_ROLES].sort(), [
    'capitania', 'gerente', 'lider_subsistema', 'membro', 'orientador',
    'trainee', 'vice-capitania',
  ]);
  assert.equal(hier.roleLabel('lider_subsistema'), 'Líder');
  assert.equal(hier.roleLabel('vice-capitania'), 'Vice-capitania');
  assert.equal(hier.normalizeRoleSlug('lider-subsistema'), 'lider_subsistema');
  assert.equal(dash.presetForRoles(['vice-capitania']).key, 'vice-capitania');
});

check('selo separado do cargo: sem comando, sem sensível, com status', () => {
  const selo = person({ is_system_admin: true });
  assert.equal(has(selo, 'admin.access'), true);
  assert.equal(has(selo, 'members.approve'), false);
  assert.equal(has(selo, 'members.manage'), false);
  assert.equal(has(selo, 'members.view_health_data'), false);
  assert.equal(has(selo, 'finance.view'), false);
  assert.match(hier.memberRoleSummary(selo), /Membro/);
  assert.match(hier.memberRoleSummary(selo), /Administrador \(selo técnico\)/);
  assert.equal(hier.canOpenAdministracao(selo), true);
  assert.equal(hier.canOpenAdministracao(person()), false);
});

check('concessão de selo: outro administrador, nunca trainee nem o último', () => {
  const admin = person({ id: 'a1', is_system_admin: true });
  const alvo = person({ id: 'a2' });
  assert.equal(hier.validateSystemAdminChange({
    actor: admin, target: alvo, systemAdminIds: ['a1'], grant: true,
  }), null);
  assert.match(hier.validateSystemAdminChange({
    actor: admin, target: person({ id: 'a3', roles: ['trainee'] }),
    systemAdminIds: ['a1'], grant: true,
  }), /trainee/i);
  assert.match(hier.validateSystemAdminChange({
    actor: admin, target: admin, systemAdminIds: ['a1'], grant: false,
  }), /próprio selo|outro administrador/i);
  assert.match(hier.validateSystemAdminChange({
    actor: person({ id: 'a9', roles: ['capitania'] }), target: alvo,
    systemAdminIds: ['a1'], grant: true,
  }), /administrador/i);
});

check('Piloto é função: própria ficha, lista só comando e Orientador', () => {
  const piloto = person({ is_pilot: true });
  assert.equal(has(piloto, 'drivers.own'), true);
  assert.equal(has(piloto, 'drivers.view'), false);
  assert.match(hier.memberRoleSummary(piloto), /Piloto/);
  for (const roles of [['capitania'], ['vice-capitania'], ['orientador']]) {
    assert.equal(has(person({ roles }), 'drivers.view'), true, roles.join(','));
  }
  for (const roles of [['gerente'], ['lider_subsistema'], ['trainee']]) {
    assert.equal(has(person({ roles }), 'drivers.view'), false, roles.join(','));
  }
  assert.match(hier.validatePilotChange({
    actor: person({ id: 'c1', roles: ['capitania'], is_pilot: true }),
    target: person({ id: 'c1', roles: ['capitania'], is_pilot: true }),
    grant: false,
  }), /própria pessoa/);
});

check('fila e cargo são do comando; Gerente sem financeiro global', () => {
  for (const roles of [['capitania'], ['vice-capitania']]) {
    assert.equal(has(person({ roles }), 'members.approve'), true);
  }
  for (const roles of [['gerente'], ['lider_subsistema'], ['orientador'], ['trainee']]) {
    assert.equal(has(person({ roles }), 'members.approve'), false, roles.join(','));
  }
  assert.equal(has(person({ roles: ['gerente'] }), 'finance.view'), false);
  assert.equal(has(person({ roles: ['gerente'] }), 'purchases.approve'), true);
  const vice = person({ roles: ['vice-capitania'] });
  const concediveis = hier.grantableHierarchyRoles(vice, person({ id: 'x' }));
  assert.ok(concediveis.includes('gerente'));
  assert.ok(!concediveis.includes('capitania'));
  assert.ok(!concediveis.includes('vice-capitania'));
  assert.ok(!concediveis.includes('orientador'));
});

check('Trainee sem escrita operacional; Orientador consulta e publica', () => {
  const trainee = person({ roles: ['trainee'] });
  for (const perm of [
    'tasks.create', 'inventory.move', 'purchases.request', 'finance.view',
    'announcements.manage', 'drivers.view',
  ]) assert.equal(has(trainee, perm), false, perm);
  const orientador = person({ roles: ['orientador'] });
  assert.equal(has(orientador, 'announcements.manage'), true);
  assert.equal(has(orientador, 'calendar.manage'), true);
  assert.equal(has(orientador, 'tasks.create'), false);
  assert.equal(has(orientador, 'inventory.move'), false);
});

check('núcleos: seis oficiais, um por pessoa com liderança', () => {
  assert.equal(hier.GESTAO_NUCLEO_NAMES.length, 6);
  assert.ok(hier.GESTAO_NUCLEO_NAMES.includes('Recursos Humanos'));
  const nucleos = hier.GESTAO_NUCLEO_NAMES.map((name, i) => ({
    id: `n${i}`, slug: `n${i}`, name, sort_order: i, is_active: true,
  }));
  const links = [
    { user_id: 'u1', nucleo_id: 'n0', is_primary: true, is_leader: true },
    { user_id: 'u1', nucleo_id: 'n3', is_primary: false, is_leader: false },
    { user_id: 'u2', nucleo_id: 'n0', is_primary: true, is_leader: false },
  ];
  const subsystems = [{
    id: 'gestao', name: 'Gestão', slug: 'gestao', is_active: true,
  }];
  const rows = hier.nucleosOfMember(
    person({
      id: 'u1', roles: ['membro'], subsystem_ids: ['gestao'],
      primary_subsystem_id: 'gestao',
    }), nucleos, links, subsystems);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].isPrimary, true);
  assert.equal(rows[0].isLeader, true);
  // Chamada antiga só com id lê o vínculo, sem afirmar liderança.
  assert.equal(
    hier.nucleosOfMember('u1', nucleos, links)[0].isLeader, false);
  assert.match(hier.NUCLEO_SCOPE_NOTICE, /ainda não|H3|cerca/i);
});

check('navegação: Pilotos e Administração seguem a regra nova', () => {
  const equipe = nav.findHub('equipe');
  const adm = nav.findHub('administracao');
  const piloto = (p) => has(person({ is_pilot: true }), p);
  const selo = (p) => has(person({ is_system_admin: true }), p);
  const membro = (p) => has(person(), p);
  assert.ok(nav.permittedTabs(equipe, piloto).some((t) => t.slug === 'pilotos'));
  assert.ok(!nav.permittedTabs(equipe, membro).some((t) => t.slug === 'pilotos'));
  assert.equal(nav.resolveHubTab('administracao', 'administracao', selo).state, 'ok');
  assert.equal(nav.resolveHubTab('administracao', 'status', selo).state, 'ok');
  assert.equal(nav.resolveHubTab('administracao', 'status',
    (p) => has(person({ roles: ['vice-capitania'] }), p)).state, 'restricted');
});

check('degradação honesta e RPCs auditadas no store', () => {
  assert.match(hier.HIERARCHY_MIGRATION_NOTICE, /0033|0034|migration/i);
  const store = lerFonteExpandida(root, 'lib/store.tsx');
  for (const rpc of [
    'grant_system_admin', 'revoke_system_admin', 'set_member_pilot',
    'set_nucleo_member', 'set_nucleo_leader',
  ]) assert.ok(store.includes(rpc), rpc);
  assert.ok(store.includes('hierarchyAvailable'));
  const paineis = readFileSync(
    join(root, 'components/modules/hierarquia-panels.tsx'), 'utf8');
  assert.ok(paineis.includes('selo técnico'));
  assert.ok(!paineis.includes('—'), 'sem travessão nos painéis');
});

check('administração enxuta: sem porta duplicada nem bloco apontador', () => {
  const sistema = readFileSync(
    join(root, 'components/modules/sistema.tsx'), 'utf8');
  const membros = readFileSync(
    join(root, 'components/modules/membros.tsx'), 'utf8');
  assert.ok(!membros.includes('<NucleosGestaoPanel'),
    'núcleos só na Administração');
  assert.ok(sistema.includes('<NucleosGestaoPanel'));
  assert.ok(!sistema.includes('title="Convidar membro"'));
  assert.ok(!sistema.includes('title="Ambiente, status e logs"'));
  assert.ok(!sistema.includes("label: 'Membros ativos'"));
  assert.ok(sistema.includes('Ver a matriz completa'));
  assert.ok(!sistema.includes('—'), 'sem travessão na Administração');
});

console.log(`\n${passed} verificações da interface da hierarquia passaram.`);
