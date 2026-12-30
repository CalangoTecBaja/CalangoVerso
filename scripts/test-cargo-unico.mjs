// Cargo único e núcleo principal de Gestão (migration 0038, frente
// interface): rank e maior cargo, permissões sem soma de cargos
// acumulados, isenções de Gerente/Capitania/Vice, pendência declarada
// sem travar acesso, validação da ficha/solicitação/aprovação, CSV com
// recusa por linha, demo com um cargo por pessoa e parâmetros RPC que
// o store envia (p_nucleo_id no fim). Sem banco: o contrato SQL é da
// outra frente e a homologação real é aplicar a 0038.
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
const tmp = mkdtempSync(join(tmpdir(), 'cargo-unico-'));
prepararModulosPuros(root, tmp);
async function loadTs(rel, out) {
  const src = readFileSync(join(root, rel), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './csv'", "from './csv.mjs'")
    .replaceAll("from './birthdays'", "from './birthdays.mjs'")
    .replaceAll("from './hierarquia'", "from './hierarquia.mjs'")
    .replaceAll("from './permissions'", "from './permissions.mjs'")
    .replaceAll("from './preferences'", "from './preferences.mjs'")
    .replaceAll("from './schedule'", "from './schedule.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  writeFileSync(join(tmp, out), outputText);
  return import(pathToFileURL(join(tmp, out)).href);
}
await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/birthdays.ts', 'birthdays.mjs');
const perms = await loadTs('lib/permissions.ts', 'permissions.mjs');
const hier = await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
await loadTs('lib/csv.ts', 'csv.mjs');
const members = await loadTs('lib/members.ts', 'members.mjs');
const cargo = await loadTs('lib/cargo-solicitacoes.ts', 'cargo-solicitacoes.mjs');
const demo = await loadTs('lib/demo-data.ts', 'demo-data.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const subsystems = [
  { id: 'sub-gestao', name: 'Gestão', slug: 'gestao', is_active: true, sort_order: 0 },
  { id: 'sub-freios', name: 'Freios', slug: 'freios', is_active: true, sort_order: 1 },
];
const nucleos = hier.GESTAO_NUCLEO_NAMES.map((name, i) => ({
  id: `nuc-${i + 1}`, name, slug: `nucleo-${i + 1}`, sort_order: i, is_active: true,
}));

check('rank e cargo único: maior cargo vence, selo e piloto fora', () => {
  assert.ok(hier.roleRank('capitania') > hier.roleRank('vice-capitania'));
  assert.ok(hier.roleRank('gerente') > hier.roleRank('lider_subsistema'));
  assert.ok(hier.roleRank('orientador') > hier.roleRank('membro'));
  assert.ok(hier.roleRank('membro') > hier.roleRank('trainee'));
  assert.equal(hier.singleRoleOf(['trainee', 'membro']), 'membro');
  assert.equal(hier.singleRoleOf(['membro', 'orientador']), 'orientador');
  assert.equal(hier.singleRoleOf(['gerente', 'capitania']), 'capitania');
  assert.equal(hier.singleRoleOf('lider'), 'lider_subsistema');
  assert.equal(hier.singleRoleOf([]), null);
  assert.equal(hier.hasAccumulatedRoles(['membro', 'trainee']), true);
  assert.equal(hier.hasAccumulatedRoles(['membro']), false);
  const summary = hier.memberRoleSummary({
    roles: ['membro', 'trainee'], is_pilot: true, is_system_admin: true,
  });
  assert.equal(summary, 'Membro · Piloto · Administrador (selo técnico)');
});

check('permissões efetivas usam só o maior cargo, sem soma', () => {
  // Orientador (maior) + Membro: sem escrita operacional do Membro.
  const orientadorMembro = {
    status: 'ativo', roles: ['orientador', 'membro'],
  };
  const eff = hier.effectivePermissions(orientadorMembro);
  assert.equal(eff.has('tasks.manage'), false);
  assert.equal(eff.has('drivers.view'), true);
  assert.equal(perms.memberPermissions(orientadorMembro).has('tasks.manage'), false);
  // Membro + Trainee: vale Membro, inclusive para sustentar o selo.
  const membroTrainee = {
    status: 'ativo', roles: ['membro', 'trainee'], is_system_admin: true,
  };
  assert.equal(hier.effectivePermissions(membroTrainee).has('admin.access'), true);
  assert.equal(perms.singleRoleSlug(['trainee', 'gerente']), 'gerente');
});

check('needsGestaoNucleo: Gestão não isenta precisa, isentos não', () => {
  for (const role of ['lider_subsistema', 'membro', 'trainee', 'orientador']) {
    assert.equal(
      hier.needsGestaoNucleo(role, ['sub-gestao'], subsystems), true, role);
  }
  for (const role of ['capitania', 'vice-capitania', 'gerente']) {
    assert.equal(
      hier.needsGestaoNucleo(role, ['sub-gestao'], subsystems), false, role);
    assert.equal(hier.isGestaoNucleoExempt(role), true, role);
  }
  assert.equal(hier.needsGestaoNucleo('membro', ['sub-freios'], subsystems), false);
  assert.equal(hier.needsGestaoNucleo(null, ['sub-gestao'], subsystems), false);
  // Cargos acumulados: vale o maior. Gerente+Membro é isento;
  // Membro+Trainee precisa.
  assert.equal(
    hier.needsGestaoNucleo(['gerente', 'membro'], ['sub-gestao'], subsystems),
    false);
  assert.equal(
    hier.needsGestaoNucleo(['membro', 'trainee'], ['sub-gestao'], subsystems),
    true);
});

check('validação da seleção de núcleo', () => {
  const base = {
    role: 'membro', subsystemIds: ['sub-gestao'], subsystems, nucleos,
  };
  assert.match(
    hier.validateGestaoNucleoSelection({ ...base, nucleoId: null }),
    /Selecione o núcleo de Gestão/);
  assert.equal(
    hier.validateGestaoNucleoSelection({ ...base, nucleoId: 'nuc-1' }), null);
  assert.match(
    hier.validateGestaoNucleoSelection({ ...base, nucleoId: 'nuc-x' }),
    /inválido/);
  assert.equal(hier.validateGestaoNucleoSelection({
    ...base, role: 'gerente', nucleoId: null,
  }), null);
  assert.equal(hier.validateGestaoNucleoSelection({
    ...base, subsystemIds: ['sub-freios'], nucleoId: null,
  }), null);
});

check('pendência declarada sem travar acesso', () => {
  const semNucleo = {
    id: 'm1', status: 'ativo', roles: ['membro'],
    subsystem_ids: ['sub-gestao'],
  };
  assert.match(
    hier.gestaoNucleoPendency(semNucleo, subsystems, []),
    /Pendência: núcleo de Gestão não selecionado/);
  assert.match(
    hier.gestaoNucleoPendency(semNucleo, subsystems, []),
    /acesso continua liberado/);
  const comNucleo = { ...semNucleo, primary_nucleo_id: 'nuc-2' };
  assert.equal(hier.gestaoNucleoPendency(comNucleo, subsystems, []), null);
  assert.equal(hier.gestaoNucleoPendency(semNucleo, subsystems, [
    { user_id: 'm1', nucleo_id: 'nuc-3', is_primary: true, is_leader: false },
  ]), null);
  const gerente = { ...semNucleo, roles: ['gerente'] };
  assert.equal(hier.gestaoNucleoPendency(gerente, subsystems, []), null);
  const arquivado = { ...semNucleo, status: 'arquivado' };
  assert.equal(hier.gestaoNucleoPendency(arquivado, subsystems, []), null);
});

check('completude cobra núcleo e cargo único só de quem deve', () => {
  const member = {
    id: 'm1', status: 'ativo', roles: ['membro'],
    subsystem_ids: ['sub-gestao'], entry_year: 2026,
    course: 'Engenharia Mecânica', created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
  };
  const detail = members.computeCompleteness(
    member, undefined, undefined, 0, Date.now(), { subsystems });
  assert.ok(detail.pending_fields.includes('Núcleo de Gestão'));
  const comNucleo = members.computeCompleteness(
    { ...member, primary_nucleo_id: 'nuc-1' },
    undefined, undefined, 0, Date.now(), { subsystems });
  assert.ok(!comNucleo.pending_fields.includes('Núcleo de Gestão'));
  const acumulado = members.computeCompleteness(
    { ...member, roles: ['membro', 'trainee'], primary_nucleo_id: 'nuc-1' },
    undefined, undefined, 0, Date.now(), { subsystems });
  assert.ok(acumulado.pending_fields
    .includes('Cargo único (há cargos acumulados)'));
  const gerente = members.computeCompleteness(
    { ...member, roles: ['gerente'] },
    undefined, undefined, 0, Date.now(), { subsystems });
  assert.ok(!gerente.pending_fields.includes('Núcleo de Gestão'));
});

check('solicitação: um cargo só e núcleo quando exigido', () => {
  const actor = {
    id: 'a1', status: 'ativo', roles: ['membro'], subsystem_ids: ['sub-freios'],
  };
  const base = {
    actor, target: actor, currentRoles: ['membro'],
    requestedRoles: ['lider_subsistema'],
    requestedSubsystemIds: ['sub-gestao'],
    requestedPrimarySubsystemId: 'sub-gestao',
    subsystems, nucleos, justification: 'Assumiu o núcleo.',
  };
  assert.match(cargo.validateRoleChangeRequestInput(base),
    /núcleo de Gestão/);
  assert.equal(cargo.validateRoleChangeRequestInput({
    ...base, requestedNucleoId: 'nuc-4',
  }), null);
  assert.match(cargo.validateRoleChangeRequestInput({
    ...base, requestedRoles: ['membro', 'gerente'], requestedNucleoId: 'nuc-4',
  }), /apenas um cargo/);
  // Gerente em Gestão é isento na solicitação também.
  assert.equal(cargo.validateRoleChangeRequestInput({
    ...base, requestedRoles: ['gerente'],
  }), null);
});

check('CSV: mais de um cargo recusa a linha; Gestão exige núcleo', () => {
  const ctx = {
    existingEmails: new Set(), existingCpfs: new Set(),
    subsystems, seasons: [], canEditCategory: () => true,
  };
  const row = (over) => ({
    nome_completo: 'Pessoa Exemplo',
    email_autenticacao: 'pessoa@exemplo.com',
    cargos: 'membro', subsistema_principal: 'Gestão',
    subsistemas_adicionais: '', nucleo_gestao: '',
    ...over,
  });
  const [multi] = members.validateImportRows(
    [row({ cargos: 'membro|lider_subsistema', nucleo_gestao: nucleos[0].name })],
    ctx);
  assert.ok(multi.errors.some((e) => /apenas um cargo por pessoa/.test(e)));
  const [semNucleo] = members.validateImportRows([row({})], ctx);
  assert.ok(semNucleo.errors.some((e) => /Núcleo de Gestão é obrigatório/.test(e)));
  const [comNucleo] = members.validateImportRows(
    [row({ nucleo_gestao: nucleos[1].name })], ctx);
  assert.deepEqual(comNucleo.errors, []);
  const [gerente] = members.validateImportRows(
    [row({ cargos: 'gerente' })], ctx);
  assert.deepEqual(gerente.errors, []);
  const [nucleoRuim] = members.validateImportRows(
    [row({ nucleo_gestao: 'Núcleo Inventado' })], ctx);
  assert.ok(nucleoRuim.errors.some((e) => /Núcleo desconhecido/.test(e)));
});

check('demo: um cargo por pessoa e Gestão não isenta com núcleo', () => {
  const data = demo.buildDemoData();
  for (const m of data.members) {
    assert.ok(m.roles.length <= 1, `${m.id} com ${m.roles.length} cargos`);
    if (m.status === 'ativo' && m.subsystem_ids.includes('sub-gestao')
      && hier.needsGestaoNucleo(m.roles, m.subsystem_ids, data.subsystems)) {
      assert.ok(m.primary_nucleo_id, `${m.id} sem núcleo demo`);
    }
  }
});

check('rótulo principal saiu do núcleo e ficou no subsistema', () => {
  const ficha = lerFonteExpandida(root, 'components/modules/membros.tsx');
  const perfil = readFileSync(
    join(root, 'components/modules/membro-perfil.tsx'), 'utf8');
  const painel = readFileSync(
    join(root, 'components/modules/hierarquia-panels.tsx'), 'utf8');
  for (const fonte of [ficha, perfil, painel]) {
    assert.doesNotMatch(fonte, /núcleo principal|\(principal\)|· principal|<Pill>Principal<\/Pill>/i);
  }
  assert.match(perfil, /Subsistema principal/);
  // Coluna antiga da planilha continua aceita na leitura.
  const ctx = {
    existingEmails: new Set(), existingCpfs: new Set(),
    subsystems, seasons: [], canEditCategory: () => true,
  };
  const [legado] = members.validateImportRows([{
    nome_completo: 'Pessoa Legada', email_autenticacao: 'legada@exemplo.com',
    cargos: 'membro', subsistema_principal: 'Gestão',
    subsistemas_adicionais: '', nucleo_principal: nucleos[0].name,
  }], ctx);
  assert.deepEqual(legado.errors, []);
  assert.equal(legado.values.nucleo_gestao, nucleos[0].name);
});

check('interface: radio de cargo único e seletor de núcleo na ficha', () => {
  const ficha = lerFonteExpandida(root, 'components/modules/membros.tsx');
  assert.match(ficha, /type="radio" name="cargo"/);
  assert.doesNotMatch(ficha, /Pode ter vários/);
  assert.match(ficha, /Cargo \*/);
  assert.match(ficha, /Núcleo de Gestão \*/);
  assert.match(ficha, /needsGestaoNucleo\(/);
  assert.match(ficha, /gestaoNucleoPendency\(/);
  const sistema = readFileSync(
    join(root, 'components/modules/sistema.tsx'), 'utf8');
  assert.match(sistema, /Núcleo de Gestão \*/);
  assert.match(sistema, /needsGestaoNucleo\(/);
});

check('store envia p_nucleo_id nos três RPCs e degrada sem a 0038', () => {
  const store = lerFonteExpandida(root, 'lib/store.tsx');
  assert.match(store, /'assign_member_roles_subsystems', \{[^}]*p_nucleo_id: effectiveNucleoId/s);
  assert.match(store, /'request_role_change', \{[^}]*p_nucleo_id: nucleoId \?\? null/s);
  assert.match(store, /'approve_registration', \{[^}]*p_nucleo_id: nucleoId \?\? null/s);
  assert.match(store, /MISSING_0038_MESSAGE/);
  assert.match(store, /migration 0038 \(cargo único e núcleo de Gestão\)/);
  assert.match(store, /Nada foi gravado/);
});

console.log(`${passed} verificações de cargo único e núcleo passaram.`);
