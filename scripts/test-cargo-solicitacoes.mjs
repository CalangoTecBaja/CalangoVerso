// Solicitações de cargo (0037): regra pura de lib/cargo-solicitacoes.ts
// (administrador edita direto, quem não tem autoridade direta solicita,
// concessão H2 continua) e presença das travas no SQL da migration.
// Estático + puro: aplicar em Postgres descartável é a homologação real.
// Uso: node scripts/test-cargo-solicitacoes.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'cargo-solicitacoes-'));
prepararModulosPuros(root, tmp);

async function loadTs(rel, out) {
  const src = readFileSync(join(root, rel), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './permissions'", "from './permissions.mjs'")
    .replaceAll("from './hierarquia'", "from './hierarquia.mjs'")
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
await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
const cargo = await loadTs(
  'lib/cargo-solicitacoes.ts', 'cargo-solicitacoes.mjs');
const {
  ROLE_CHANGE_REQUEST_STATUSES, ROLE_CHANGE_REQUEST_STATUS_LABELS,
  canRequestRoleChange, hasDirectRoleAuthority, isActiveSystemAdmin,
  normalizeRequestedRoleSlugs, roleChangeRequestRefusal,
  roleChangeRequestStatusLabel, roleChangeRequestSummary,
  roleChangeSummary, validateRoleChangeRequestInput,
} = cargo;

let passed = 0;
const check = (name, fn) => {
  fn(); passed += 1; console.log(`ok - ${name}`);
};

const person = (over = {}) => ({
  id: 'u1', status: 'ativo', roles: ['membro'],
  subsystem_ids: ['freios'], primary_subsystem_id: 'freios', ...over,
});
const admin = person({ id: 'adm', roles: ['membro'], isSystemAdmin: true });
const cap = person({ id: 'cap', roles: ['capitania'] });
const vice = person({ id: 'vice', roles: ['vice-capitania'] });
const gerente = person({ id: 'ger', roles: ['gerente'] });
const lider = person({ id: 'lid', roles: ['lider_subsistema'] });
const membro = person({ id: 'mem', roles: ['membro'] });
const trainee = person({ id: 'tra', roles: ['trainee'] });
const orientador = person({ id: 'ori', roles: ['orientador'] });
const alvo = person({ id: 'alvo', roles: ['membro'] });

check('status e rótulos da solicitação', () => {
  assert.deepEqual(ROLE_CHANGE_REQUEST_STATUSES,
    ['pendente', 'aprovada', 'recusada', 'cancelada']);
  assert.equal(ROLE_CHANGE_REQUEST_STATUS_LABELS.pendente, 'Pendente');
  assert.equal(roleChangeRequestStatusLabel('aprovada'), 'Aprovada');
  assert.equal(roleChangeRequestStatusLabel('outro'), 'outro');
});

check('administrador ativo exige selo, perfil ativo e não trainee', () => {
  assert.equal(isActiveSystemAdmin(admin), true);
  assert.equal(isActiveSystemAdmin(
    person({ is_system_admin: true })), true);
  assert.equal(isActiveSystemAdmin(
    person({ isSystemAdmin: true, status: 'arquivado' })), false);
  assert.equal(isActiveSystemAdmin(
    person({ isSystemAdmin: true, roles: ['trainee'] })), false);
  assert.equal(isActiveSystemAdmin(membro), false);
  // Slug legado sozinho não é selo, igual ao banco.
  assert.equal(isActiveSystemAdmin(
    person({ roles: ['administrador'] })), false);
  assert.equal(isActiveSystemAdmin(null), false);
});

check('solicitar para si: qualquer pessoa ativa, menos administrador', () => {
  for (const actor of [cap, vice, gerente, lider, membro, trainee,
    orientador]) {
    assert.equal(canRequestRoleChange(actor, actor), true, actor.id);
  }
  assert.equal(canRequestRoleChange(admin, admin), false);
  assert.match(roleChangeRequestRefusal(admin, alvo),
    /Administrador não solicita.*edite o cargo diretamente/);
});

check('solicitar para outra pessoa: só comando, gerente e líder', () => {
  for (const actor of [cap, vice, gerente, lider]) {
    assert.equal(canRequestRoleChange(actor, alvo), true, actor.id);
  }
  for (const actor of [membro, trainee, orientador, admin]) {
    assert.equal(canRequestRoleChange(actor, alvo), false, actor.id);
  }
  assert.equal(canRequestRoleChange(
    person({ status: 'arquivado' }), alvo), false);
  assert.equal(canRequestRoleChange(membro,
    person({ id: 'x', status: 'arquivado' })), false);
  assert.equal(canRequestRoleChange(null, alvo), false);
});

check('administrador tem autoridade direta sobre qualquer cargo, inclusive o próprio', () => {
  assert.equal(hasDirectRoleAuthority(
    admin, admin, ['membro'], ['capitania']), true);
  assert.equal(hasDirectRoleAuthority(
    admin, alvo, ['membro'], ['orientador']), true);
  assert.equal(hasDirectRoleAuthority(
    admin, alvo, ['capitania'], ['trainee']), true);
  assert.equal(hasDirectRoleAuthority(
    admin, alvo, ['membro'], ['administrador']), false);
  assert.equal(hasDirectRoleAuthority(
    person({ id: 'a2', isSystemAdmin: true, status: 'arquivado' }),
    alvo, ['membro'], ['gerente']), false);
});

check('capitania e vice mantêm a autoridade H2, sem autoelevação', () => {
  assert.equal(hasDirectRoleAuthority(
    cap, alvo, ['membro'], ['capitania']), true);
  assert.equal(hasDirectRoleAuthority(
    cap, alvo, ['membro'], ['orientador']), true);
  assert.equal(hasDirectRoleAuthority(
    vice, alvo, ['membro'], ['gerente']), true);
  assert.equal(hasDirectRoleAuthority(
    vice, alvo, ['membro'], ['capitania']), false);
  assert.equal(hasDirectRoleAuthority(
    vice, alvo, ['capitania'], ['membro']), false);
  assert.equal(hasDirectRoleAuthority(
    vice, alvo, ['membro'], ['orientador']), false);
  // Ninguém se eleva, nem a capitania.
  assert.equal(hasDirectRoleAuthority(
    cap, cap, ['capitania'], ['orientador']), false);
  // Corrigir cargos acumulados legados para o maior continua direto.
  assert.equal(hasDirectRoleAuthority(
    vice, vice, ['vice-capitania', 'gerente'], ['vice-capitania']), true);
  // Destino com mais de um cargo nunca é autoridade direta.
  assert.equal(hasDirectRoleAuthority(
    cap, alvo, ['membro'], ['membro', 'lider_subsistema']), false);
});

check('gerente só líder de outra pessoa do próprio subsistema', () => {
  assert.equal(hasDirectRoleAuthority(
    gerente, alvo, ['membro'], ['lider_subsistema']), true);
  assert.equal(hasDirectRoleAuthority(
    gerente, alvo, ['lider_subsistema'], ['membro']), true);
  assert.equal(hasDirectRoleAuthority(
    gerente, alvo, ['membro'], ['gerente']), false);
  assert.equal(hasDirectRoleAuthority(
    gerente, gerente, ['gerente'], ['lider_subsistema']),
    false);
  const alvoOutro = person({
    id: 'alvo2', roles: ['membro'], subsystem_ids: ['powertrain'],
    primary_subsystem_id: 'powertrain',
  });
  assert.equal(hasDirectRoleAuthority(
    gerente, alvoOutro, ['membro'], ['lider_subsistema'],
    { currentSubsystemIds: ['powertrain'] }), false);
  // Gerente não mexe em subsistema nem principal nesta operação.
  assert.equal(hasDirectRoleAuthority(
    gerente, alvo, ['membro'], ['lider_subsistema'],
    { nextSubsystemIds: ['freios', 'powertrain'] }), false);
  assert.equal(hasDirectRoleAuthority(
    gerente, alvo, ['membro'], ['lider_subsistema'],
    { nextPrimarySubsystemId: null }), false);
});

check('sem autoridade direta: membro, trainee, orientador e líder', () => {
  for (const actor of [membro, trainee, orientador, lider]) {
    assert.equal(hasDirectRoleAuthority(
      actor, alvo, ['membro'], ['gerente']), false, actor.id);
    assert.equal(hasDirectRoleAuthority(
      actor, actor, actor.roles, ['gerente']), false, actor.id);
  }
});

check('validação do pedido espelha as recusas do banco', () => {
  const base = {
    actor: membro, target: membro, currentRoles: ['membro'],
    requestedRoles: ['gerente'], justification: 'Assumiu a área.',
  };
  assert.equal(validateRoleChangeRequestInput(base), null);
  assert.match(validateRoleChangeRequestInput(
    { ...base, justification: '  ' }), /Justificativa obrigatória/);
  assert.match(validateRoleChangeRequestInput(
    { ...base, requestedRoles: [] }), /Selecione o cargo/);
  assert.match(validateRoleChangeRequestInput(
    { ...base, requestedRoles: ['membro', 'gerente'] }),
  /apenas um cargo/);
  assert.match(validateRoleChangeRequestInput(
    { ...base, requestedRoles: ['administrador'] }), /Cargo inválido/);
  assert.match(validateRoleChangeRequestInput(
    { ...base, requestedRoles: ['membro'] }), /não muda nada/);
  assert.match(validateRoleChangeRequestInput({
    ...base, actor: admin, target: alvo,
  }), /Administrador não solicita/);
  assert.match(validateRoleChangeRequestInput({
    ...base, target: alvo,
  }), /outra pessoa só pode ser feita por/);
  assert.match(validateRoleChangeRequestInput({
    ...base, requestedPrimarySubsystemId: 'freios',
  }), /principal só pode ser solicitado junto/);
  assert.match(validateRoleChangeRequestInput({
    ...base, requestedSubsystemIds: ['powertrain'],
    requestedPrimarySubsystemId: 'freios',
  }), /principal precisa estar entre/);
  // Só subsistema mudando também é mudança real.
  assert.equal(validateRoleChangeRequestInput({
    ...base, requestedRoles: ['membro'],
    requestedSubsystemIds: ['freios', 'powertrain'],
    requestedPrimarySubsystemId: 'powertrain',
  }), null);
  // Alias de interface é aceito e canonizado.
  assert.equal(validateRoleChangeRequestInput({
    ...base, requestedRoles: ['lider-subsistema'],
  }), null);
  assert.deepEqual(normalizeRequestedRoleSlugs(
    ['lider-subsistema', 'vice_capitania', 'lider']),
    ['vice-capitania']);
});

check('resumo da troca de cargo único em rótulos', () => {
  const summary = roleChangeSummary(
    ['lider_subsistema', 'membro'], ['gerente']);
  assert.deepEqual(summary.added, ['Gerente']);
  assert.deepEqual(summary.removed, ['Líder']);
  assert.deepEqual(summary.kept, []);
  assert.equal(summary.text, 'De Líder para Gerente.');
  assert.equal(roleChangeSummary(['membro'], ['membro']).text,
    'Sem mudança de cargo.');
  const fromRequest = roleChangeRequestSummary({
    current_role_slugs: ['trainee'],
    requested_role_slugs: ['membro'],
  });
  assert.equal(fromRequest.text, 'De Trainee para Membro.');
});

// --- SQL da migration 0037 ---------------------------------------------------
const m37 = readFileSync(join(root,
  'supabase/migrations/0037_solicitacoes_cargo.sql'), 'utf8');

check('0037: tabela com colunas, checks e uma pendente por alvo', () => {
  assert.match(m37,
    /create table if not exists public\.role_change_requests/);
  for (const column of [
    'id uuid primary key default gen_random_uuid()',
    'member_id uuid not null',
    'requested_by uuid not null',
    'current_role_slugs text[] not null',
    'requested_role_slugs text[] not null',
    'requested_subsystem_ids uuid[]',
    'requested_primary_subsystem_id uuid',
    'justification text not null',
    "status in ('pendente', 'aprovada', 'recusada', 'cancelada')",
    'decided_by uuid references public.profiles',
    'decision_note text',
    'created_at timestamptz not null default now()',
    'decided_at timestamptz',
  ]) assert.ok(m37.includes(column), column);
  assert.match(m37,
    /create unique index if not exists role_change_requests_one_pending_idx\s*\n\s*on public\.role_change_requests \(member_id\)\s*\n\s*where status = 'pendente'/);
  assert.match(m37, /role_change_requests_status_created_idx/);
});

check('0037: RLS de leitura estreita e sem escrita direta', () => {
  assert.match(m37,
    /alter table public\.role_change_requests enable row level security/);
  assert.match(m37, /create policy role_change_requests_select/);
  assert.match(m37, /requested_by = auth\.uid\(\)/);
  assert.match(m37, /member_id = auth\.uid\(\)/);
  assert.match(m37, /public\.is_active_system_admin\(auth\.uid\(\)\)/);
  assert.doesNotMatch(m37,
    /create policy role_change_requests_(insert|update|delete)/);
  assert.match(m37,
    /revoke all on public\.role_change_requests from public, anon, authenticated/);
  assert.match(m37,
    /revoke insert, update, delete on public\.role_change_requests/);
  assert.match(m37,
    /grant select on public\.role_change_requests to authenticated/);
  assert.match(m37,
    /grant all on public\.role_change_requests to service_role/);
});

check('0037: helper do selo ativo sem execute público', () => {
  assert.match(m37,
    /create or replace function public\.is_active_system_admin\(\s*\n\s*p_user uuid default auth\.uid\(\)/);
  assert.match(m37, /select public\.is_system_admin\(p_user\)/);
  assert.match(m37,
    /revoke execute on function public\.is_active_system_admin\(uuid\)\s*\n\s*from public, anon/);
  assert.match(m37,
    /grant execute on function public\.is_active_system_admin\(uuid\)\s*\n\s*to authenticated/);
});

check('0037: aplicação interna única, sem execute para a API', () => {
  assert.match(m37,
    /create or replace function public\.governance_apply_member_roles_subsystems\(/);
  assert.match(m37, /p_bypass_authority boolean/);
  assert.match(m37,
    /revoke execute on function public\.governance_apply_member_roles_subsystems\(\s*\n\s*uuid, uuid, text\[\], uuid\[\], uuid, boolean, text\)\s*\n\s*from public, anon, authenticated/);
  // Últimos protegidos e selo continuam dentro da aplicação interna,
  // valendo nos dois modos.
  for (const guard of [
    'sem capitania ativa', 'sem vice-capitania ativa',
    'sem ninguém com permissão de aprovar cadastros',
    'sem ninguém com permissão de gerenciar membros',
    'sem administrador ativo (selo técnico)',
    'subsistema ativo ficaria sem gerente',
    'Membro ativo precisa de ao menos um cargo',
    'lidera um núcleo de Gestão',
    'delete from public.system_admins where user_id = p_member_id',
    'governance_counts()',
  ]) assert.ok(m37.includes(guard), guard);
  // Bypass pula só autoridade, autoelevação e cerca do gerente.
  assert.match(m37, /if not p_bypass_authority\s*\n\s*and p_member_id = v_actor/);
  assert.match(m37, /if not p_bypass_authority and not v_actor_is_command/);
  assert.match(m37, /if not p_bypass_authority then\s*\n\s*foreach v_slug/);
});

check('0037: administrador edita direto com auditoria explícita', () => {
  assert.match(m37,
    /create or replace function public\.assign_member_roles_subsystems\(\s*\n\s*p_member_id uuid,\s*\n\s*p_role_slugs text\[\],\s*\n\s*p_subsystem_ids uuid\[\],\s*\n\s*p_primary_subsystem_id uuid\s*\n\)/);
  assert.match(m37,
    /v_is_admin := public\.is_active_system_admin\(v_actor\)/);
  assert.match(m37, /'admin_direct_role_edit'/);
  assert.match(m37, /'antes', jsonb_build_object/);
  assert.match(m37, /'depois', jsonb_build_object/);
  assert.match(m37, /'selo_caiu', v_seal_falls/);
  assert.match(m37,
    /grant execute on function public\.assign_member_roles_subsystems\(\s*\n\s*uuid, text\[\], uuid\[\], uuid\) to authenticated/);
});

check('0037: solicitar não aplica, notifica administradores e audita', () => {
  assert.match(m37,
    /create or replace function public\.request_role_change\(\s*\n\s*p_member_id uuid,\s*\n\s*p_role_slugs text\[\],\s*\n\s*p_subsystem_ids uuid\[\],\s*\n\s*p_primary_subsystem_id uuid,\s*\n\s*p_justification text\s*\n\)\s*\nreturns uuid/);
  assert.match(m37, /Administrador não solicita mudança de cargo/);
  assert.match(m37,
    /array\['capitania', 'vice-capitania', 'gerente',\s*\n\s*'lider_subsistema'\]/);
  assert.match(m37, /Justificativa obrigatória/);
  assert.match(m37, /A solicitação não muda nada/);
  assert.match(m37, /Já existe uma solicitação de cargo pendente/);
  assert.match(m37, /insert into public\.role_change_requests/);
  assert.match(m37, /'request_role_change'/);
  assert.match(m37,
    /insert into public\.notifications \(user_id, title, body, href\)/);
  assert.match(m37, /from public\.system_admins sa/);
  assert.match(m37, /public\.is_active_system_admin\(sa\.user_id\)/);
  // Solicitar não escreve cargo: nenhum insert em user_roles fora da
  // aplicação interna.
  const requestFn = m37.slice(m37.indexOf(
    'function public.request_role_change'),
    m37.indexOf('function public.decide_role_change_request'));
  assert.doesNotMatch(requestFn, /insert into public\.user_roles/);
  assert.doesNotMatch(requestFn, /delete from public\.user_roles/);
});

check('0037: decidir exige administrador, nota na recusa e snapshot', () => {
  assert.match(m37,
    /create or replace function public\.decide_role_change_request\(\s*\n\s*p_request_id uuid,\s*\n\s*p_approve boolean,\s*\n\s*p_decision_note text\s*\n\)/);
  assert.match(m37,
    /Solicitação de cargo só é decidida por administrador ativo/);
  assert.match(m37, /Você não decide a própria solicitação/);
  assert.match(m37, /Você não decide solicitação sobre o seu próprio cargo/);
  assert.match(m37, /Recusa exige nota/);
  assert.match(m37, /for update/);
  assert.match(m37,
    /Os cargos atuais desta pessoa mudaram desde a solicitação/);
  assert.match(m37, /v_current_roles <> v_snapshot_roles/);
  assert.match(m37,
    /perform public\.governance_apply_member_roles_subsystems\(\s*\n\s*v_actor, v_request\.member_id, v_request\.requested_role_slugs,/);
  assert.match(m37, /'approve_role_change_request'/);
  assert.match(m37, /'reject_role_change_request'/);
  assert.match(m37, /values \(v_request\.requested_by\), \(v_request\.member_id\)/);
});

check('0037: cancelar só pelo solicitante, auditado', () => {
  assert.match(m37,
    /create or replace function public\.cancel_role_change_request\(\s*\n\s*p_request_id uuid\s*\n\)/);
  assert.match(m37, /Só quem solicitou pode cancelar/);
  assert.match(m37, /status = 'cancelada'/);
  assert.match(m37, /'cancel_role_change_request'/);
});

check('0037: RPCs com grants da API e notificações no schema real', () => {
  for (const rpc of ['request_role_change', 'decide_role_change_request',
    'cancel_role_change_request']) {
    assert.ok(m37.includes(
      `grant execute on function public.${rpc}`), rpc);
    assert.ok(m37.includes(
      `revoke execute on function public.${rpc}`), rpc);
  }
  // Colunas reais de notifications (0001), nenhuma inventada.
  assert.ok(!m37.includes('notifications (user_id, title, body, href, is_read,'));
  assert.match(m37, /'\/administracao'/);
  // Auditoria no schema real de audit_logs (0001).
  assert.match(m37,
    /insert into public\.audit_logs\s*\n\s*\(actor_id, table_name, record_id, action, details\)/);
});

check('0037: sem travessão nos textos novos', () => {
  const lib = readFileSync(join(root, 'lib/cargo-solicitacoes.ts'), 'utf8');
  assert.ok(!lib.includes('—'), 'lib com travessão');
  assert.ok(!m37.includes('—'), 'migration com travessão');
});

console.log(
  `\n${passed} verificações de solicitações de cargo verdes.`);
