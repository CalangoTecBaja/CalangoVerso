// Conta oculta (0084): regra pura de quem some das listas para os
// outros, cerca da migration e bloco Contas ocultas na
// Administração, com as listas gerais filtradas para todos, menos
// a própria pessoa.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const read = (p) => readFileSync(`${root}/${p}`, 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'cv-conta-oculta-'));
prepararModulosPuros(root, tmp);
const oculta = await import(join(tmp, 'conta-oculta.mjs'));

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const member = (id, name, extra = {}) => ({
  id, full_name: name, display_name: name, status: 'ativo',
  roles: ['membro'], subsystem_ids: [], ...extra,
});
const capitania = member('cap', 'Capitania', { roles: ['capitania'] });
const vice = member('vice', 'Vice', { roles: ['vice-capitania'] });
const selo = member('selo', 'Selo', { is_system_admin: true });
const comum = member('comum', 'Membro Comum');
const escondida = member('oculta', 'Conta Oculta', { is_hidden: true });
const arquivada = member('arq', 'Arquivada', { status: 'arquivado' });
const team = [capitania, comum, escondida];

check('conta oculta some das listas para os outros, inclusive comando e selo', () => {
  for (const viewer of [comum.id, capitania.id, vice.id, selo.id, null]) {
    assert.deepEqual(
      oculta.visibleMembers(team, viewer).map((m) => m.id),
      ['cap', 'comum']);
  }
});

check('a própria pessoa continua vendo a si mesma', () => {
  assert.deepEqual(
    oculta.visibleMembers(team, escondida.id).map((m) => m.id),
    ['cap', 'comum', 'oculta']);
});

check('quem gerencia é quem abre a Administração', () => {
  assert.equal(oculta.canManageHiddenAccounts(capitania), true);
  assert.equal(oculta.canManageHiddenAccounts(vice), true);
  assert.equal(oculta.canManageHiddenAccounts(selo), true);
  assert.equal(oculta.canManageHiddenAccounts(comum), false);
  assert.equal(oculta.canManageHiddenAccounts(null), false);
});

check('validação recusa sem poder, arquivada e troca repetida', () => {
  assert.match(oculta.validateHiddenChange(
    { actor: comum, target: comum, hidden: true }), /Administração/);
  assert.match(oculta.validateHiddenChange(
    { actor: capitania, target: arquivada, hidden: true }), /conta ativa/);
  assert.match(oculta.validateHiddenChange(
    { actor: capitania, target: escondida, hidden: true }), /já está oculta/);
  assert.match(oculta.validateHiddenChange(
    { actor: capitania, target: comum, hidden: false }), /já está visível/);
  assert.equal(oculta.validateHiddenChange(
    { actor: selo, target: comum, hidden: true }), null);
  assert.equal(oculta.validateHiddenChange(
    { actor: vice, target: escondida, hidden: false }), null);
});

check('bloco da Administração lista ocultas e busca sem acento', () => {
  assert.deepEqual(oculta.hiddenAccounts(team).map((m) => m.id), ['oculta']);
  assert.deepEqual(
    oculta.filterAccountsByName(team, 'oculta').map((m) => m.id),
    ['oculta']);
  assert.equal(oculta.filterAccountsByName(team, 'ninguém').length, 0);
});

check('RPC ausente declara migration faltante, erro comum não', () => {
  assert.equal(oculta.isMissingHiddenAccountRpc(
    'Could not find the function public.set_member_hidden in the schema cache'), true);
  assert.equal(oculta.isMissingHiddenAccountRpc(
    'Ocultar ou mostrar uma conta e da Capitania.'), false);
  assert.match(oculta.MISSING_HIDDEN_ACCOUNT, /migration 0084/);
});

const mig = read('supabase/migrations/0084_conta_oculta.sql');
check('migration adiciona is_hidden com auditoria, sem apagar dado', () => {
  assert.match(mig, /add column if not exists is_hidden boolean not null default false/);
  assert.match(mig, /hidden_at/);
  assert.match(mig, /hidden_by/);
  assert.doesNotMatch(mig, /delete from|drop table/i);
});

check('servidor não entrega a conta oculta para os outros', () => {
  assert.match(mig, /create or replace view public\.member_directory/);
  assert.match(mig, /not p\.is_hidden or public\.can_see_hidden_accounts\(\)/);
  assert.match(mig, /create policy profiles_select/);
  for (const policy of [
    'user_roles_select', 'subsystem_members_select',
    'system_admins_select', 'nucleo_members_select',
    'member_history_select',
  ]) {
    assert.match(mig, new RegExp(`create policy ${policy}`), policy);
  }
  assert.match(mig, /create or replace view public\.member_birthdays/);
  assert.match(mig, /create or replace view public\.member_directory_completeness/);
});

check('ocultar só pela RPC cercada, com histórico e update direto recusado', () => {
  assert.match(mig, /create or replace function public\.set_member_hidden/);
  assert.match(mig, /can_see_hidden_accounts\(\)/);
  assert.match(mig, /Conta ocultada das listas da equipe/);
  assert.match(mig, /Conta voltou a aparecer nas listas da equipe/);
  assert.match(mig, /guard_hidden_columns/);
  assert.match(mig, /app\.hidden_rpc/);
  assert.match(mig, /revoke execute on function public\.set_member_hidden\(uuid, boolean\)\s+from public, anon/);
  assert.match(mig, /grant execute on function public\.set_member_hidden\(uuid, boolean\)\s+to authenticated/);
});

check('acessos da equipe marca a conta oculta', () => {
  assert.match(mig, /drop function if exists public\.admin_member_logins\(\)/);
  assert.match(mig, /p\.is_hidden/);
  assert.match(read('lib/acessos-equipe.ts'), /is_hidden\?: boolean/);
});

check('baseline anexa a 0084 e esquema declarado acompanha', () => {
  const baseline = read('supabase/baseline/0000_baseline.sql');
  assert.ok(baseline.includes('-- 0084_conta_oculta.sql (anexada a baseline)'));
  assert.match(read('lib/platform-status.ts'), /SCHEMA_MIGRATION = '0092'/);
  assert.match(read('lib/store-tabelas.ts'), /is_hidden/);
});

const sistema = read('components/modules/sistema.tsx');
check('bloco Contas ocultas mora na Administração, depois de Acessos', () => {
  const acessos = sistema.indexOf('<AcessosEquipePanel');
  const ocultas = sistema.indexOf('<ContasOcultasPanel');
  assert.ok(acessos > -1 && ocultas > acessos);
  assert.match(sistema, /title=\{`Contas ocultas/);
  assert.match(sistema, /continua acessando normalmente/);
  assert.match(sistema, /Mostrar de novo/);
  assert.match(sistema, /setMemberHidden/);
});

check('listas gerais filtram a conta oculta', () => {
  for (const file of [
    'components/modules/membros.tsx',
    'components/global-search.tsx',
    'components/modules/subsistema-pagina.tsx',
    'components/modules/engenharia.tsx',
    'components/modules/equipe.tsx',
    'components/modules/projetos.tsx',
    'components/modules/projetos-formularios.tsx',
    'components/modules/assinaturas.tsx',
    'components/modules/historia.tsx',
    'components/modules/central.tsx',
    'components/modules/naab.tsx',
    'components/modules/membros-exportacao.tsx',
    'components/cali/cali-chat.tsx',
    'lib/dashboard.ts',
    'lib/graph-montagem.ts',
    'lib/mascote.ts',
    'lib/cali-context-server.ts',
  ]) {
    assert.match(read(file), /visibleMembers\(/, file);
  }
});

check('ficha por link direto só para a própria pessoa e Administração', () => {
  const perfil = read('components/modules/membro-perfil.tsx');
  assert.match(perfil, /isHiddenAccount\(member\) && !isSelf/);
  assert.match(perfil, /canManageHiddenAccounts\(currentUser\)/);
});

console.log(`test-conta-oculta: ${passed} verificações verdes`);
