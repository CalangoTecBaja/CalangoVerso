// Segurança de cargos/aprovações/arquivamento/temporada (0029):
// hierarquia de administrador/capitania, sem autoelevação, último
// gestor/administrador/capitania, membro ativo com cargo, RPC
// transacional sem fallback inseguro, convite/importação honestos.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'cargos-seguranca-'));
async function loadTs(rel, out) {
  const src = readFileSync(join(root, rel), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './birthdays'", "from './birthdays.mjs'");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  writeFileSync(join(tmp, out), outputText);
  return import(pathToFileURL(join(tmp, out)).href);
}
await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/birthdays.ts', 'birthdays.mjs');
const {
  canGrantRole, grantableRoles, isMissingGovernanceRpc,
  MISSING_0029_MESSAGE, validateMemberArchive, validateRoleGovernance,
} = await loadTs('lib/members.ts', 'members.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const ALL = ['administrador', 'capitania', 'gerente', 'lider_subsistema',
  'membro', 'piloto', 'orientador', 'conselheiro', 'trainee'];
const MANAGERS = ['administrador', 'capitania', 'gerente'];
const member = (id, roles, status = 'ativo') => ({ id, roles, status });
const base = [
  member('admin', ['administrador']),
  member('cap', ['capitania']),
  member('ger', ['gerente']),
  member('mem', ['membro']),
];
const validate = (over) => validateRoleGovernance({
  actorId: 'ger', actorRoles: ['gerente'], memberId: 'mem',
  currentRoles: ['membro'], nextRoles: ['membro'], nextStatus: 'ativo',
  members: base, managerRoles: MANAGERS, ...over,
});

check('gerente não oferece administrador nem capitania', () => {
  const offered = grantableRoles(['gerente'], ALL);
  assert.ok(!offered.includes('administrador'));
  assert.ok(!offered.includes('capitania'));
  assert.ok(offered.includes('gerente'));
});

check('capitania oferece capitania, não administrador; admin oferece tudo', () => {
  const cap = grantableRoles(['capitania'], ALL);
  assert.ok(cap.includes('capitania'));
  assert.ok(!cap.includes('administrador'));
  assert.deepEqual(grantableRoles(['administrador'], ALL), ALL);
  assert.equal(canGrantRole(['gerente'], 'membro'), true);
});

check('gerente conceder administrador é recusado', () => {
  assert.match(validate({ nextRoles: ['membro', 'administrador'] }),
    /Administrador só pode ser concedido ou removido/);
});

check('gerente remover capitania de terceiro é recusado', () => {
  assert.match(validate({
    memberId: 'cap', currentRoles: ['capitania'], nextRoles: ['gerente'],
  }), /Capitania só pode ser concedido ou removido/);
});

check('capitania conceder administrador é recusado', () => {
  assert.match(validate({
    actorId: 'cap', actorRoles: ['capitania'],
    nextRoles: ['membro', 'administrador'],
  }), /Administrador só pode/);
});

check('administrador concede capitania e administrador', () => {
  assert.equal(validate({
    actorId: 'admin', actorRoles: ['administrador'],
    nextRoles: ['membro', 'capitania', 'administrador'],
  }), null);
});

check('ninguém adiciona cargo a si mesmo, nem administrador', () => {
  assert.match(validate({
    actorId: 'admin', actorRoles: ['administrador'], memberId: 'admin',
    currentRoles: ['administrador'], nextRoles: ['administrador', 'gerente'],
  }), /adicionar cargos a si mesmo/);
});

check('manter os próprios cargos ao salvar a ficha passa', () => {
  assert.equal(validate({
    actorId: 'admin', actorRoles: ['administrador'], memberId: 'admin',
    currentRoles: ['administrador'], nextRoles: ['administrador'],
  }), null);
});

check('remover o próprio cargo de administrador sendo o único é recusado', () => {
  assert.match(validate({
    actorId: 'admin', actorRoles: ['administrador'], memberId: 'admin',
    currentRoles: ['administrador', 'capitania'], nextRoles: ['capitania'],
    members: [member('admin', ['administrador', 'capitania']),
      member('cap', ['capitania']), member('ger', ['gerente'])],
  }), /sem administrador ativo/);
});

check('tirar a última capitania ativa é recusado', () => {
  assert.match(validate({
    actorId: 'admin', actorRoles: ['administrador'], memberId: 'cap',
    currentRoles: ['capitania'], nextRoles: ['gerente'],
  }), /sem capitania ativa/);
});

check('membro ativo sem nenhum cargo é recusado; arquivado pode', () => {
  assert.match(validate({ nextRoles: [] }), /ao menos um cargo/);
  assert.equal(validate({
    memberId: 'mem', currentRoles: ['membro'], nextRoles: [],
    nextStatus: 'arquivado',
  }), null);
});

check('arquivar o último gestor é recusado', () => {
  const err = validateMemberArchive({
    memberId: 'ger', members: [member('ger', ['gerente'])],
    managerRoles: MANAGERS,
  });
  assert.match(err, /gerenciar membros/);
});

check('arquivar última capitania e último administrador é recusado', () => {
  assert.match(validateMemberArchive({
    memberId: 'cap', members: base, managerRoles: MANAGERS,
  }), /sem capitania ativa/);
  assert.match(validateMemberArchive({
    memberId: 'admin', members: base, managerRoles: MANAGERS,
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
const store = readFileSync(join(root, 'lib/store.tsx'), 'utf8');
const membros = readFileSync(
  join(root, 'components/modules/membros.tsx'), 'utf8');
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
  assert.match(status, /export const SCHEMA_MIGRATION = '0028';/);
});

check('cliente: assignRoles e temporada só pela RPC, sem fallback', () => {
  assert.match(store, /rpc\(\s*'assign_member_roles_subsystems'/);
  assert.match(store, /rpc\('set_current_season'/);
  assert.match(store, /MISSING_0029_MESSAGE/);
  assert.doesNotMatch(store, /from\('user_roles'\)\.(insert|delete)/);
  assert.doesNotMatch(store, /from\('subsystem_members'\)\.(insert|delete|update)/);
  assert.match(sistema, /setCurrentSeason\(s\.id\)/);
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
