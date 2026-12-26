// Segurança de cargos/aprovações/arquivamento/temporada (0029 +
// hierarquia H1+H2): quem concede cada cargo, sem autoelevação,
// últimos protegidos (Capitania, Vice, selo, gerente de subsistema,
// líder de núcleo), membro ativo com cargo, RPC transacional sem
// fallback inseguro, convite/importação honestos.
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
const tmp = mkdtempSync(join(tmpdir(), 'cargos-seguranca-'));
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
const {
  canGrantRole, grantableRoles, isMissingGovernanceRpc,
  MISSING_0029_MESSAGE, validateMemberArchive, validateRoleGovernance,
} = await loadTs('lib/members.ts', 'members.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const ALL = ['capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
  'membro', 'trainee', 'orientador'];
const MANAGERS = ['capitania', 'vice-capitania'];
const member = (id, roles, status = 'ativo', extra = {}) =>
  ({ id, roles, status, ...extra });
const base = [
  member('cap', ['capitania'], 'ativo', { is_system_admin: true }),
  member('vice', ['vice-capitania']),
  member('ger', ['gerente']),
  member('mem', ['membro']),
];
const validate = (over) => validateRoleGovernance({
  actorId: 'vice', actorRoles: ['vice-capitania'], memberId: 'mem',
  currentRoles: ['membro'], nextRoles: ['membro'], nextStatus: 'ativo',
  members: base, managerRoles: MANAGERS, ...over,
});

check('gerente só oferece Líder; vice oferece até Gerente', () => {
  assert.deepEqual(grantableRoles(['gerente'], ALL), ['lider_subsistema']);
  const vice = grantableRoles(['vice-capitania'], ALL);
  assert.ok(vice.includes('gerente'));
  assert.ok(!vice.includes('capitania'));
  assert.ok(!vice.includes('vice-capitania'));
  assert.ok(!vice.includes('orientador'));
});

check('capitania oferece todos os cargos da hierarquia', () => {
  assert.deepEqual(grantableRoles(['capitania'], ALL), ALL);
  assert.equal(canGrantRole(['gerente'], 'membro'), false);
  assert.equal(canGrantRole(['gerente'], 'lider_subsistema'), true);
  assert.equal(canGrantRole(['membro'], 'lider_subsistema'), false);
});

check('vice conceder capitania, vice ou orientador é recusado', () => {
  for (const role of ['capitania', 'vice-capitania', 'orientador']) {
    assert.match(validate({ nextRoles: [role] }),
      /só pode ser concedido ou removido pela Capitania/);
  }
});

check('vice concede gerente, líder, membro e trainee', () => {
  assert.equal(validate({ nextRoles: ['gerente'] }), null);
  assert.equal(validate({ nextRoles: ['lider_subsistema'] }), null);
  assert.equal(validate({ nextRoles: ['trainee'] }), null);
});

check('gerente concede Líder do subsistema comum e não de outro', () => {
  const ger = {
    actorId: 'ger', actorRoles: ['gerente'],
    actorSubsystemIds: ['sub-a'], memberSubsystemIds: ['sub-a'],
  };
  assert.equal(validate({ ...ger, nextRoles: ['lider_subsistema'] }), null);
  assert.match(validate({
    ...ger, memberSubsystemIds: ['sub-b'],
    nextRoles: ['lider_subsistema'],
  }), /dentro do próprio subsistema/);
  assert.match(validate({ ...ger, nextRoles: ['gerente'] }),
    /só pode ser concedido ou removido/);
});

check('ninguém adiciona cargo a si mesmo, nem a capitania', () => {
  assert.match(validate({
    actorId: 'cap', actorRoles: ['capitania'], memberId: 'cap',
    currentRoles: ['capitania'], nextRoles: ['gerente'],
  }), /adicionar cargos a si mesmo/);
});

check('manter o próprio cargo ao salvar a ficha passa', () => {
  assert.equal(validate({
    actorId: 'cap', actorRoles: ['capitania'], memberId: 'cap',
    currentRoles: ['capitania'], nextRoles: ['capitania'],
  }), null);
});

check('tirar a última capitania ativa é recusado', () => {
  assert.match(validate({
    actorId: 'cap', actorRoles: ['capitania'], memberId: 'cap',
    currentRoles: ['capitania', 'membro'], nextRoles: ['membro'],
  }), /sem capitania ativa/);
});

check('tirar a última vice depois de ocupada é recusado', () => {
  assert.match(validate({
    actorId: 'cap', actorRoles: ['capitania'], memberId: 'vice',
    currentRoles: ['vice-capitania', 'membro'], nextRoles: ['membro'],
    members: base.map((m) => (m.id === 'vice'
      ? { ...m, roles: ['vice-capitania', 'membro'] } : m)),
  }), /sem vice-capitania ativa/);
});

check('virar trainee derruba o selo; último selo recusa a troca', () => {
  const soMemComSelo = base.map((m) => (m.id === 'mem'
    ? { ...m, is_system_admin: true }
    : { ...m, is_system_admin: false }));
  assert.match(validate({
    nextRoles: ['trainee'], members: soMemComSelo,
  }), /sem administrador ativo/);
  const comOutroSelo = [...soMemComSelo,
    member('adm2', ['membro'], 'ativo', { is_system_admin: true })];
  assert.equal(validate({
    nextRoles: ['trainee'], members: comOutroSelo,
  }), null);
  // Cargo único: mais de um cargo no destino é recusado por inteiro.
  assert.match(validate({ nextRoles: ['membro', 'lider_subsistema'] }),
    /apenas um cargo/);
});

check('membro ativo sem nenhum cargo é recusado; arquivado pode', () => {
  assert.match(validate({ nextRoles: [] }), /precisa de um cargo/);
  assert.equal(validate({
    memberId: 'mem', currentRoles: ['membro'], nextRoles: [],
    nextStatus: 'arquivado',
  }), null);
});

check('arquivar última capitania, última vice e último selo é recusado', () => {
  assert.match(validateMemberArchive({
    memberId: 'cap', members: base, managerRoles: MANAGERS,
  }), /sem capitania ativa/);
  assert.match(validateMemberArchive({
    memberId: 'vice', members: base, managerRoles: MANAGERS,
  }), /sem vice-capitania ativa/);
  const semCapitania = [
    member('adm', ['membro'], 'ativo', { is_system_admin: true }),
    member('mem', ['membro']),
  ];
  assert.match(validateMemberArchive({
    memberId: 'adm', members: semCapitania, managerRoles: MANAGERS,
  }), /sem administrador ativo/);
});

check('arquivar membro comum com governança presente passa', () => {
  assert.equal(validateMemberArchive({
    memberId: 'mem', members: base, managerRoles: MANAGERS,
  }), null);
  assert.equal(validateMemberArchive({
    memberId: 'mem', members: [member('mem', ['membro'], 'arquivado')],
    managerRoles: MANAGERS,
  }), null);
});

check('último gerente de subsistema e último líder de núcleo protegidos', () => {
  const comVinculos = [
    member('cap', ['capitania'], 'ativo', { is_system_admin: true }),
    member('vice', ['vice-capitania']),
    member('ger', ['gerente'], 'ativo', { subsystem_ids: ['sub-a'] }),
    member('lid', ['lider_subsistema'], 'ativo',
      { subsystem_ids: ['sub-a'], nucleo_leader_ids: ['nuc-rh'] }),
  ];
  assert.match(validateMemberArchive({
    memberId: 'ger', members: comVinculos, managerRoles: MANAGERS,
  }), /subsistema ativo ficaria sem gerente/);
  assert.match(validateMemberArchive({
    memberId: 'lid', members: comVinculos, managerRoles: MANAGERS,
  }), /núcleo de Gestão ficaria sem líder/);
});

check('RPC ausente é reconhecida e a recusa declara a 0029', () => {
  assert.equal(isMissingGovernanceRpc({ code: 'PGRST202' }), true);
  assert.equal(isMissingGovernanceRpc({
    message: 'Could not find the function assign_member_roles_subsystems',
  }), true);
  assert.equal(isMissingGovernanceRpc({ message: 'Sem permissão.' }), false);
  assert.match(MISSING_0029_MESSAGE, /0029_cargos_ultimo_gestor/);
  assert.match(MISSING_0029_MESSAGE, /Nada foi gravado/);
});

// --- Migration 0029: travas presentes no SQL -------------------------------
const mig = readFileSync(
  join(root, 'supabase/migrations/0029_cargos_ultimo_gestor.sql'), 'utf8');
const baseline = readFileSync(
  join(root, 'supabase/baseline/0000_baseline.sql'), 'utf8');
const store = lerFonteExpandida(root, 'lib/store.tsx');
const membros = lerFonteExpandida(root, 'components/modules/membros.tsx');
const sistema = readFileSync(
  join(root, 'components/modules/sistema.tsx'), 'utf8');
const status = readFileSync(join(root, 'lib/platform-status.ts'), 'utf8');

check('migration: RPC transacional com trava, hierarquia e último gestor', () => {
  assert.match(mig, /create or replace function public\.assign_member_roles_subsystems\(\s*p_member_id uuid,\s*p_role_slugs text\[\],\s*p_subsystem_ids uuid\[\],\s*p_primary_subsystem_id uuid\s*\)/);
  assert.match(mig, /security definer/);
  assert.match(mig, /has_permission\('members\.manage'\)/);
  assert.match(mig, /from public\.profiles\s+where id = p_member_id\s+for update/);
  assert.match(mig, /pg_advisory_xact_lock\(hashtext\('calangoverso:governanca-cargos'\)\)/);
  assert.match(mig, /Você não pode adicionar cargos a si mesmo/);
  assert.match(mig, /Cargo Administrador só pode ser concedido ou removido/);
  assert.match(mig, /Cargo Capitania só pode ser concedido ou removido/);
  assert.match(mig, /Membro ativo precisa de ao menos um cargo/);
  assert.match(mig, /sem ninguém com permissão de gerenciar membros/);
  assert.match(mig, /sem administrador ativo/);
  assert.match(mig, /sem capitania ativa/);
  // Por diferença: insere antes de remover; principal desmarca antes.
  assert.ok(mig.indexOf('insert into public.user_roles')
    < mig.indexOf('delete from public.user_roles'));
  assert.ok(mig.indexOf('set is_primary = false')
    < mig.indexOf('set is_primary = true'));
  assert.match(mig, /set primary_subsystem_id = p_primary_subsystem_id/);
  assert.match(mig, /revoke execute on function public\.assign_member_roles_subsystems\(\s*uuid, text\[\], uuid\[\], uuid\) from public, anon/);
  assert.match(mig, /grant execute on function public\.assign_member_roles_subsystems\(\s*uuid, text\[\], uuid\[\], uuid\) to authenticated/);
});

check('migration: trigger de arquivamento protege a governança', () => {
  assert.match(mig, /create trigger profiles_last_governance_guard\s+before update of status on public\.profiles/);
  assert.match(mig, /guard_last_governance_on_archive/);
});

check('migration: aprovação trava a fila, recusa perfil existente e hierarquia', () => {
  const approve = mig.slice(mig.indexOf(
    'create or replace function public.approve_registration'));
  assert.match(approve, /from public\.pending_registrations\s+where id = p_user_id\s+for update/);
  assert.match(approve, /Já existe perfil para este cadastro/);
  assert.match(approve, /Cargo Administrador só pode ser concedido por quem já é administrador/);
  assert.match(approve, /Cargo Capitania só pode ser concedido por quem já é capitania/);
  assert.doesNotMatch(approve.slice(0, approve.indexOf('set_current_season')),
    /on conflict/);
});

check('migration: temporada atual transacional com admin.access', () => {
  const season = mig.slice(mig.indexOf(
    'create or replace function public.set_current_season'));
  assert.match(season, /has_permission\('admin\.access'\)/);
  assert.ok(season.indexOf('set is_current = false')
    < season.indexOf('set is_current = true'));
  assert.match(season, /grant execute on function public\.set_current_season\(uuid\) to authenticated/);
});

check('migration: estrutura sem delete pela API', () => {
  assert.match(mig, /revoke insert, update, delete on public\.roles\s+from authenticated, anon/);
  assert.match(mig, /revoke insert, update, delete on public\.permissions\s+from authenticated, anon/);
  assert.match(mig, /revoke insert, update, delete on public\.role_permissions\s+from authenticated, anon/);
  assert.match(mig, /revoke delete on public\.profiles from authenticated, anon/);
  // Escrita direta furaria a hierarquia: só RPC escreve cargo/subsistema.
  assert.match(mig, /revoke insert, update, delete on public\.user_roles\s+from authenticated, anon/);
  assert.match(mig, /revoke insert, update, delete on public\.subsystem_members\s+from authenticated, anon/);
  assert.match(mig, /revoke update, delete on public\.seasons from authenticated, anon/);
});

check('baseline anexa a 0029 e SCHEMA_MIGRATION segue a aplicada', () => {
  assert.match(baseline, /0029_cargos_ultimo_gestor\.sql/);
  assert.match(baseline, /assign_member_roles_subsystems/);
  assert.match(baseline, /profiles_last_governance_guard/);
  // A constante declara a última migration APLICADA em produção:
  // só muda depois de rodar o SQL, nunca junto do código.
  assert.match(status, /a cada migration aplicada em produção/);
  assert.match(status, /export const SCHEMA_MIGRATION = '0053';/);
});

check('cliente: assignRoles e temporada só pela RPC, sem fallback', () => {
  assert.match(store, /rpc\(\s*'assign_member_roles_subsystems'/);
  assert.match(store, /rpc\('save_season'/);
  assert.match(store, /rpc\('merge_seasons'/);
  assert.doesNotMatch(store, /set_current_season/);
  assert.match(store, /MISSING_0029_MESSAGE/);
  assert.doesNotMatch(store, /from\('user_roles'\)\.(insert|delete)/);
  assert.doesNotMatch(store, /from\('subsystem_members'\)\.(insert|delete|update)/);
  assert.match(sistema, /TemporadasAdminPanel/);
  assert.doesNotMatch(sistema, /setCurrentSeason/);
  assert.doesNotMatch(sistema, /updateRecord\('seasons'/);
});

check('cliente: convite e importação não gravam contra perfil inexistente', () => {
  // F2: convite virou modal de 2 campos, sem etapas nem perfil.
  assert.match(membros, /InviteMemberModal/);
  assert.match(membros, /Cargo e subsistema são definidos na aprovação/);
  assert.doesNotMatch(membros, /assignRoles\(invited\.userId/);
  assert.doesNotMatch(membros, /updateRecord\('members', memberId, \{[^}]*status/);
  // Importação: arquivo só limpa sem falha; relatório por linha.
  assert.match(membros, /if \(!failures\.length\) \{\s+setHeaders\(\[\]\)/);
  assert.match(membros, /não conta como importação completa/);
  assert.match(membros, /convite enviado para/);
});

check('cliente: aprovação só oferece cargo concedível e desativar tem trava', () => {
  assert.match(sistema, /approvalRoles\.map/);
  assert.match(sistema, /validateMemberArchive/);
  assert.match(membros, /grantable\.includes\(role\)/);
  assert.match(membros, /Situação Pendente é só para cadastro aguardando aprovação/);
});

console.log(`\n${passed} verificações de cargos/segurança verdes.`);
