// Liderança só no subsistema principal (0081): Líder e Gerente
// comandam só o principal, secundário é participação, liderança de
// núcleo só com Gestão principal. Cobre helpers, apresentação,
// organograma, escopo, governança, assinaturas e a migration.
// Uso: node scripts/test-lideranca-principal.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'lideranca-principal-'));
prepararModulosPuros(root, tmp);
async function loadTs(rel, out) {
  const src = readFileSync(join(root, rel), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    },
  });
  writeFileSync(join(tmp, out), outputText);
  return import(pathToFileURL(join(tmp, out)).href);
}
await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/permissions.ts', 'permissions.mjs');
const hierarquia = await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
const escopo = await loadTs('lib/escopo.ts', 'escopo.mjs');
const governanca = await loadTs(
  'lib/members-governanca.ts', 'members-governanca.mjs');
const assinaturas = await loadTs('lib/assinaturas.ts', 'assinaturas.mjs');
const diretorio = await loadTs(
  'lib/members-diretorio.ts', 'members-diretorio.mjs');

let passed = 0;
const check = (name, fn) => {
  fn(); passed += 1; console.log(`ok - ${name}`);
};

const subsystems = [
  { id: 'freios', name: 'Freios', slug: 'freios', is_active: true, leader_id: 'lider-freios' },
  { id: 'estrutura', name: 'Estrutura', slug: 'estrutura', is_active: true, leader_id: 'lider-freios' },
  { id: 'gestao', name: 'Gestão', slug: 'gestao', is_active: true, leader_id: null },
];
const nucleos = [
  { id: 'n-fin', name: 'Financeiro, Compras e Logística', slug: 'financeiro-compras-logistica', is_active: true },
  { id: 'n-rh', name: 'Recursos Humanos', slug: 'recursos-humanos', is_active: true },
];
const person = (id, roles, primary, subs, over = {}) => ({
  id, status: 'ativo', roles, primary_subsystem_id: primary,
  subsystem_ids: subs, full_name: id, ...over,
});
const liderFreios = person(
  'lider-freios', ['lider_subsistema'], 'freios', ['freios', 'estrutura']);
const gerenteFreios = person(
  'gerente-freios', ['gerente'], 'freios', ['freios', 'gestao']);
const liderGestao = person(
  'lider-gestao', ['lider_subsistema'], 'gestao', ['gestao', 'freios']);
const gerenteGestaoSecundaria = person(
  'gerente-tecnico', ['gerente'], 'freios', ['freios', 'gestao']);
const members = [liderFreios, gerenteFreios, liderGestao];

check('Líder vale só no principal, secundário é participação', () => {
  assert.equal(hierarquia.isSubsystemLeader(liderFreios, 'freios'), true);
  assert.equal(hierarquia.isSubsystemLeader(liderFreios, 'estrutura'), false);
  assert.deepEqual(
    hierarquia.subsystemLeadersOf(subsystems[1], members), []);
  assert.deepEqual(
    hierarquia.subsystemLeadersOf(subsystems[0], members)
      .map((m) => m.id), ['lider-freios']);
});

check('Gerente segue a mesma regra do principal', () => {
  assert.equal(hierarquia.isSubsystemGerente(gerenteFreios, 'freios'), true);
  assert.equal(hierarquia.isSubsystemGerente(gerenteFreios, 'gestao'), false);
  assert.deepEqual(
    hierarquia.subsystemGerentesOf('gestao', members), []);
  assert.equal(
    hierarquia.canManageNucleos(gerenteGestaoSecundaria, subsystems),
    false);
});

check('liderança de núcleo só com Gestão principal', () => {
  const links = [
    { user_id: 'lider-freios', nucleo_id: 'n-fin', is_primary: true, is_leader: true },
    { user_id: 'lider-gestao', nucleo_id: 'n-fin', is_primary: true, is_leader: false },
  ];
  assert.equal(hierarquia.isNucleoLeader(
    liderFreios, 'n-fin', links, subsystems), false);
  assert.equal(hierarquia.isNucleoLeader(
    liderGestao, 'n-fin', links, subsystems), true);
  assert.deepEqual(hierarquia.nucleoLeaderIdsOf(
    liderFreios, nucleos, links, subsystems), []);
  const [vinculo] = hierarquia.nucleosOfMember(
    liderFreios, nucleos, links, subsystems);
  assert.equal(vinculo.isLeader, false);
});

check('organograma coloca uma vez, no principal', () => {
  const subs = subsystems.map((s, i) => ({
    ...s, sort_order: i, color: '#fff', description: '',
  }));
  const chart = diretorio.buildOrgChart(members, subs, nucleos, []);
  const freios = chart.cards.find((c) => c.subsystem.id === 'freios');
  const estrutura = chart.cards.find(
    (c) => c.subsystem.id === 'estrutura');
  assert.deepEqual(
    freios.lideres.map((p) => p.member.id), ['lider-freios']);
  assert.deepEqual(estrutura.lideres, []);
  assert.ok(estrutura.secondary.some(
    (p) => p.member.id === 'lider-freios'));
  assert.equal(chart.activeCount, members.length);
});

check('escopo: secundário participa, não aprova nem exclui', () => {
  const ctx = { subsystems, nucleos, nucleoMembers: [] };
  const editar = escopo.evaluateScope(liderFreios, {
    area: 'projeto', action: 'editar', subsystemId: 'estrutura',
  }, ctx);
  assert.equal(editar.inScope, true);
  assert.equal(editar.reason, 'participacao_subsistema');
  for (const action of ['aprovar', 'excluir']) {
    assert.equal(escopo.evaluateScope(liderFreios, {
      area: 'projeto', action, subsystemId: 'estrutura',
    }, ctx).inScope, false, action);
  }
  assert.equal(escopo.evaluateScope(liderFreios, {
    area: 'projeto', action: 'aprovar', subsystemId: 'freios',
  }, ctx).inScope, true);
  assert.equal(escopo.evaluateScope(gerenteFreios, {
    area: 'membros', action: 'editar', subsystemId: 'estrutura',
    targetSubsystemIds: ['freios', 'estrutura'],
    targetPrimarySubsystemId: 'estrutura',
  }, ctx).inScope, false);
  assert.match(
    escopo.actorScopeLabel(liderFreios, ctx), /Estrutura \(participação\)/);
});

check('Gerente concede Líder só no mesmo principal', () => {
  const base = {
    actorId: 'gerente-freios', actorRoles: ['gerente'],
    memberId: 'alvo', currentRoles: ['membro'],
    nextRoles: ['lider_subsistema'], nextStatus: 'ativo',
    members: [
      { id: 'gerente-freios', roles: ['gerente'], status: 'ativo', subsystem_ids: ['freios', 'estrutura'], primary_subsystem_id: 'freios' },
      { id: 'alvo', roles: ['membro'], status: 'ativo', subsystem_ids: ['estrutura', 'freios'], primary_subsystem_id: 'estrutura' },
    ],
    managerRoles: ['capitania', 'vice-capitania'],
    actorPrimarySubsystemId: 'freios',
    memberPrimarySubsystemId: 'estrutura',
    nextPrimarySubsystemId: 'estrutura',
  };
  assert.match(
    governanca.validateRoleGovernance(base), /mesmo subsistema principal/);
  assert.equal(governanca.validateRoleGovernance({
    ...base, memberPrimarySubsystemId: 'freios',
    nextPrimarySubsystemId: 'freios',
  }), null);
});

check('último gerente conta só pelo principal', () => {
  const erro = governanca.validateRoleGovernance({
    actorId: 'cap', actorRoles: ['capitania'], memberId: 'gerente-freios',
    currentRoles: ['gerente'], nextRoles: ['membro'],
    nextStatus: 'ativo',
    members: [
      { id: 'cap', roles: ['capitania'], status: 'ativo' },
      { id: 'gerente-freios', roles: ['gerente'], status: 'ativo', subsystem_ids: ['freios'], primary_subsystem_id: 'freios' },
      { id: 'gerente-secundario', roles: ['gerente'], status: 'ativo', subsystem_ids: ['estrutura', 'freios'], primary_subsystem_id: 'estrutura' },
    ],
    managerRoles: ['capitania', 'vice-capitania'],
  });
  assert.match(erro, /sem gerente/);
});

check('assinaturas: secundário comum não amplia coleta', () => {
  const alvoEstrutura = {
    id: 'alvo', status: 'ativo', roles: ['membro'],
    subsystem_ids: ['estrutura', 'freios'],
    primary_subsystem_id: 'estrutura', nucleo_ids: [],
  };
  const alvoFreios = {
    ...alvoEstrutura, primary_subsystem_id: 'freios',
  };
  assert.equal(
    assinaturas.signatureSharesScope(liderFreios, alvoEstrutura), false);
  assert.equal(
    assinaturas.signatureSharesScope(liderFreios, alvoFreios), true);
  const links = [
    { user_id: 'lider-gestao', nucleo_id: 'n-fin', is_primary: true, is_leader: true },
  ];
  assert.equal(assinaturas.signatureSharesScope(
    liderGestao, { ...alvoEstrutura, nucleo_ids: ['n-fin'] },
    { nucleos, nucleoMembers: links, subsystems }), true);
  assert.equal(assinaturas.signatureSharesScope(
    liderFreios, { ...alvoEstrutura, nucleo_ids: ['n-fin'] },
    {
      nucleos, subsystems,
      nucleoMembers: [
        { user_id: 'lider-freios', nucleo_id: 'n-fin', is_primary: true, is_leader: true },
      ],
    }), false);
});

check('apresentação e card derivam dos helpers', () => {
  const pagina = readFileSync(
    join(root, 'components/modules/subsistema-pagina.tsx'), 'utf8');
  assert.match(pagina, /subsystemLeadersOf/);
  assert.match(pagina, /subsystemGerentesOf/);
  assert.match(pagina, /secundário é participação/);
  const engenharia = readFileSync(
    join(root, 'components/modules/engenharia.tsx'), 'utf8');
  assert.match(engenharia, /subsystemLeadersOf/);
  assert.match(engenharia, /isSubsystemLeader/);
});

check('migration 0081 na baseline, sem apagar nomeação antiga', () => {
  const migration = readFileSync(join(
    root, 'supabase/migrations/0081_lideranca_subsistema_principal.sql'),
  'utf8');
  const baseline = readFileSync(
    join(root, 'supabase/baseline/0000_baseline.sql'), 'utf8');
  assert.ok(baseline.includes(
    '-- 0081_lideranca_subsistema_principal.sql (anexada a baseline)'));
  for (const fn of [
    'primary_subsystem_id_of', 'is_subsystem_command',
    'is_nucleo_leader_valid', 'guard_subsystem_leader',
    'signature_shares_scope', 'scope_actor_in_scope',
    'finance_full_access', 'naab_is_rh_leader',
  ]) {
    assert.ok(migration.includes(`function public.${fn}`), fn);
  }
  assert.doesNotMatch(migration, /update public\.subsystems\s+set leader_id = null/);
  assert.doesNotMatch(migration, /—/);
});

console.log(`test:lideranca-principal OK (${passed} verificações)`);
