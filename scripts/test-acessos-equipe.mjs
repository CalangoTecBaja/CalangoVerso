// Acessos da equipe (0083): classificação de quem já fez login,
// quem falta concluir o primeiro acesso e quem nunca entrou, cerca
// da RPC e bloco na Administração sem e-mail nem dado sensível.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const read = (p) => readFileSync(`${root}/${p}`, 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'cv-acessos-'));
prepararModulosPuros(root, tmp);
const acessos = await import(join(tmp, 'acessos-equipe.mjs'));

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const rows = [
  { member_id: '1', name: 'Zélia Prado', account_state: 'ativo', last_sign_in_at: null, must_change_password: true },
  { member_id: '2', name: 'Ana Beatriz', account_state: 'ativo', last_sign_in_at: '2026-12-31T15:00:00Z', must_change_password: true },
  { member_id: '3', name: 'Carlos Mota', account_state: 'ativo', last_sign_in_at: '2026-12-30T15:00:00Z', must_change_password: false },
  { member_id: '4', name: 'Daniela Reis', account_state: 'aguardando_aprovacao', last_sign_in_at: '2026-12-31T16:00:00Z', must_change_password: false },
  { member_id: '5', name: 'Bruno Alves', account_state: 'ativo', last_sign_in_at: null, must_change_password: false },
];

check('classifica nunca entrou, falta trocar e já entrou', () => {
  assert.equal(acessos.memberLoginGroup(rows[0]), 'nunca_entrou');
  assert.equal(acessos.memberLoginGroup(rows[1]), 'falta_trocar_senha');
  assert.equal(acessos.memberLoginGroup(rows[2]), 'ja_entrou');
  assert.equal(acessos.memberLoginGroup(rows[3]), 'ja_entrou');
});

check('resumo conta grupos e aguardando aprovação sem duplicar', () => {
  assert.deepEqual(acessos.summarizeMemberLogins(rows), {
    total: 5, nuncaEntrou: 2, faltaTrocarSenha: 1, jaEntrou: 2,
    aguardandoAprovacao: 1,
  });
});

check('grupos em ordem de ação, último login desc e nome em quem nunca entrou', () => {
  const groups = acessos.groupMemberLogins(rows);
  assert.deepEqual(groups.map((g) => g.group),
    ['nunca_entrou', 'falta_trocar_senha', 'ja_entrou']);
  assert.deepEqual(groups[0].rows.map((r) => r.name),
    ['Bruno Alves', 'Zélia Prado']);
  assert.deepEqual(groups[2].rows.map((r) => r.name),
    ['Daniela Reis', 'Carlos Mota']);
});

check('busca por nome sem acento nem caixa', () => {
  assert.deepEqual(
    acessos.filterMemberLogins(rows, 'zelia').map((r) => r.member_id),
    ['1']);
  assert.equal(acessos.filterMemberLogins(rows, '  ').length, 5);
  assert.equal(acessos.filterMemberLogins(rows, 'ninguém').length, 0);
});

check('RPC ausente declara migration faltante, erro comum não', () => {
  assert.equal(acessos.isMissingMemberLoginsRpc(
    'Could not find the function public.admin_member_logins in the schema cache'), true);
  assert.equal(acessos.isMissingMemberLoginsRpc(
    'Sem permissao para ver os acessos da equipe.'), false);
  assert.match(acessos.MISSING_MEMBER_LOGINS, /migration 0083/);
});

const mig = read('supabase/migrations/0083_acessos_equipe.sql');
check('migration lê último login do provedor, sem tabela nova', () => {
  assert.match(mig, /auth\.users/);
  assert.match(mig, /last_sign_in_at/);
  assert.doesNotMatch(mig, /create table/i);
  assert.doesNotMatch(mig, /insert into|update public\.|delete from/i);
});

check('migration cerca por comando ou selo e não devolve e-mail', () => {
  assert.match(mig, /has_permission\('members\.approve'\)/);
  assert.match(mig, /has_permission\('admin\.access'\)/);
  assert.match(mig, /security definer/);
  assert.doesNotMatch(mig, /\bemail\b(?! de login)/);
  assert.doesNotMatch(mig, /cpf|rg_|health|emergency/i);
  assert.match(mig, /revoke execute on function public\.admin_member_logins\(\)\s+from public, anon/);
  assert.match(mig, /grant execute on function public\.admin_member_logins\(\)\s+to authenticated/);
});

check('migration inclui ativo e aguardando aprovação, arquivado fora', () => {
  assert.match(mig, /p\.status = 'ativo'/);
  assert.match(mig, /pending_registrations/);
  assert.match(mig, /aguardando_aprovacao/);
  assert.doesNotMatch(mig, /'arquivado'/);
});

check('baseline anexa a 0083 e esquema declarado acompanha', () => {
  const baseline = read('supabase/baseline/0000_baseline.sql');
  assert.ok(baseline.includes(
    '-- 0083_acessos_equipe.sql (anexada a baseline)'));
  assert.match(read('lib/platform-status.ts'),
    /SCHEMA_MIGRATION = '0094'/);
});

const sistema = read('components/modules/sistema.tsx');
check('bloco mora na Administração, depois dos cadastros pendentes', () => {
  const cadastros = sistema.indexOf('id="cadastros-pendentes"');
  const acessosBloco = sistema.indexOf('<AcessosEquipePanel');
  const solicitacoes = sistema.indexOf('<RoleChangeRequestsPanel');
  assert.ok(cadastros > -1 && acessosBloco > cadastros);
  assert.ok(solicitacoes > acessosBloco);
  assert.match(sistema, /title="Acessos da equipe"/);
  assert.match(sistema, /rpc\('admin_member_logins'\)/);
});

check('bloco mostra grupos, último login, busca e atualizar', () => {
  assert.match(sistema, /Nunca entrou \(/);
  assert.match(sistema, /Falta trocar a senha \(/);
  assert.match(sistema, /Já entrou \(/);
  assert.match(sistema, /último login/);
  assert.match(sistema, /aguardando aprovação/);
  assert.match(sistema, /Buscar pelo nome/);
  assert.match(sistema, />\s*\{loading \? 'Atualizando…' : 'Atualizar'\}/);
});

check('demo declara sem login real e erro não vira lista vazia', () => {
  assert.match(sistema, /Demo sem login real/);
  assert.match(sistema, /MISSING_MEMBER_LOGINS/);
  assert.match(sistema, /Não foi possível ler os acessos/);
});

console.log(`\n${passed} verificações de acessos da equipe aprovadas.`);
