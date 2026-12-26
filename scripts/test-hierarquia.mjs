// Hierarquia H1+H2 (0033/0034): matriz por cargo, selo técnico como
// única fonte de admin.access/settings.manage, função Piloto, núcleos
// de Gestão, transição sem perda de acesso e governança no SQL.
// Estático + matriz pura: aplicar em Postgres descartável e conferir
// com supabase/baseline/verificacao.sql é a homologação real.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'hierarquia-'));
prepararModulosPuros(root, tmp);
async function loadTs(rel, out) {
  const src = readFileSync(join(root, rel), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  writeFileSync(join(tmp, out), outputText);
  return import(pathToFileURL(join(tmp, out)).href);
}
const types = await loadTs('lib/types.ts', 'types.mjs');
const { ROLE_PERMISSIONS, memberPermissions, can } =
  await loadTs('lib/permissions.ts', 'permissions.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const has = (role, perm) => ROLE_PERMISSIONS[role].includes(perm);

check('sete cargos da hierarquia, sem administrador/piloto/conselheiro', () => {
  assert.deepEqual(Object.keys(ROLE_PERMISSIONS).sort(), [
    'capitania', 'gerente', 'lider_subsistema', 'membro', 'orientador',
    'trainee', 'vice-capitania',
  ]);
  assert.equal(types.ROLE_LABELS.lider_subsistema, 'Líder');
  assert.equal(types.ROLE_LABELS['vice-capitania'], 'Vice-capitania');
});

check('contagens da matriz H1 por cargo', () => {
  assert.equal(ROLE_PERMISSIONS.capitania.length, 61);
  assert.equal(ROLE_PERMISSIONS['vice-capitania'].length, 56);
  assert.equal(ROLE_PERMISSIONS.gerente.length, 47);
  assert.equal(ROLE_PERMISSIONS.lider_subsistema.length, 37);
  assert.equal(ROLE_PERMISSIONS.membro.length, 22);
  assert.equal(ROLE_PERMISSIONS.orientador.length, 26);
  assert.equal(ROLE_PERMISSIONS.trainee.length, 12);
});

check('admin.access e settings.manage em nenhum cargo: só selo', () => {
  for (const role of Object.keys(ROLE_PERMISSIONS)) {
    assert.equal(has(role, 'admin.access'), false, role);
    assert.equal(has(role, 'settings.manage'), false, role);
  }
  const membroComSelo = {
    status: 'ativo', roles: ['membro'], is_system_admin: true,
  };
  assert.equal(can(membroComSelo, 'admin.access'), true);
  assert.equal(can(membroComSelo, 'settings.manage'), true);
  // Selo não dá comando nem dado sensível.
  assert.equal(can(membroComSelo, 'members.approve'), false);
  assert.equal(can(membroComSelo, 'members.view_health_data'), false);
  assert.equal(can(membroComSelo, 'members.export_sensitive_data'), false);
  // Trainee nunca sustenta o selo; arquivado também não.
  assert.equal(can(
    { status: 'ativo', roles: ['trainee'], is_system_admin: true },
    'admin.access'), false);
  assert.equal(can(
    { status: 'arquivado', roles: ['membro'], is_system_admin: true },
    'admin.access'), false);
});

check('members.approve e members.manage só Capitania e Vice', () => {
  for (const perm of ['members.approve', 'members.manage']) {
    const holders = Object.keys(ROLE_PERMISSIONS)
      .filter((role) => has(role, perm)).sort();
    assert.deepEqual(holders, ['capitania', 'vice-capitania'], perm);
  }
});

check('vice é capitania menos as exclusivas da Capitania', () => {
  const cap = new Set(ROLE_PERMISSIONS.capitania);
  const vice = new Set(ROLE_PERMISSIONS['vice-capitania']);
  assert.deepEqual([...cap].filter((p) => !vice.has(p)).sort(), [
    'ai.manage_models', 'ai.manage_settings',
    'members.edit_emergency_contacts', 'members.edit_health_data',
    'members.export_sensitive_data',
  ]);
  assert.deepEqual([...vice].filter((p) => !cap.has(p)), []);
  // Vice consulta sensível para agir em emergência.
  assert.equal(has('vice-capitania', 'members.view_health_data'), true);
  assert.equal(has('vice-capitania', 'members.view_emergency_contacts'), true);
});

check('gerente sem aprovação e sem financeiro global, com compras', () => {
  assert.equal(has('gerente', 'members.approve'), false);
  assert.equal(has('gerente', 'members.manage'), false);
  assert.equal(has('gerente', 'finance.view'), false);
  assert.equal(has('gerente', 'finance.manage'), false);
  assert.equal(has('gerente', 'purchases.approve'), true);
  assert.equal(has('gerente', 'members.view_personal_data'), true);
  assert.equal(has('gerente', 'members.view_health_data'), false);
});

check('líder sem aprovar compra, dinheiro ou cargo', () => {
  for (const perm of ['purchases.approve', 'finance.view', 'finance.manage',
    'members.manage', 'members.approve', 'inventory.adjust']) {
    assert.equal(has('lider_subsistema', perm), false, perm);
  }
  assert.equal(has('lider_subsistema', 'tasks.manage'), true);
  assert.equal(has('lider_subsistema', 'purchases.request'), true);
});

check('trainee sem escrita operacional, financeiro nem sensível', () => {
  for (const perm of ['tasks.manage', 'projects.manage', 'inventory.move',
    'inventory.view', 'purchases.request', 'purchases.view',
    'finance.view', 'knowledge.manage', 'drivers.view',
    'members.view_health_data', 'ai.execute_actions', 'reports.view']) {
    assert.equal(has('trainee', perm), false, perm);
  }
  assert.equal(has('trainee', 'knowledge.view'), true);
  assert.equal(has('trainee', 'projects.view'), true);
});

check('orientador consulta, publica e não opera', () => {
  assert.equal(has('orientador', 'members.view_health_data'), true);
  assert.equal(has('orientador', 'members.view_emergency_contacts'), true);
  assert.equal(has('orientador', 'drivers.view'), true);
  assert.equal(has('orientador', 'drivers.manage'), false);
  assert.equal(has('orientador', 'announcements.manage'), true);
  assert.equal(has('orientador', 'calendar.manage'), true);
  assert.equal(has('orientador', 'finance.view'), false);
  assert.equal(has('orientador', 'reports.view'), true);
  for (const perm of ['tasks.manage', 'inventory.move',
    'purchases.request', 'knowledge.manage', 'ai.execute_actions',
    'members.edit_health_data', 'members.approve']) {
    assert.equal(has('orientador', perm), false, perm);
  }
});

check('membro executa como antes, sem ampliação', () => {
  assert.equal(has('membro', 'tasks.manage'), true);
  assert.equal(has('membro', 'inventory.move'), true);
  assert.equal(has('membro', 'purchases.request'), true);
  for (const perm of ['purchases.approve', 'finance.view', 'reports.view',
    'drivers.view', 'members.manage', 'projects.manage']) {
    assert.equal(has('membro', perm), false, perm);
  }
});

// --- SQL das migrations 0033/0034 -------------------------------------------
const m33 = readFileSync(
  join(root, 'supabase/migrations/0033_hierarquia_matriz_transicao.sql'), 'utf8');
const m34 = readFileSync(
  join(root, 'supabase/migrations/0034_hierarquia_governanca.sql'), 'utf8');
const baseline = readFileSync(
  join(root, 'supabase/baseline/0000_baseline.sql'), 'utf8');
const status = readFileSync(join(root, 'lib/platform-status.ts'), 'utf8');

check('0033: selo, piloto e núcleos com as colunas do contrato', () => {
  assert.match(m33, /create table if not exists public\.system_admins \(\s*user_id uuid primary key references public\.profiles \(id\)/);
  assert.match(m33, /granted_by uuid references public\.profiles/);
  assert.match(m33, /approved_by uuid references public\.profiles/);
  assert.match(m33, /add column if not exists is_pilot boolean not null default false/);
  assert.match(m33, /create table if not exists public\.gestao_nucleos/);
  assert.match(m33, /slug text not null unique/);
  assert.match(m33, /create table if not exists public\.nucleo_members/);
  assert.match(m33, /is_primary boolean not null default false/);
  assert.match(m33, /is_leader boolean not null default false/);
  assert.match(m33, /primary key \(user_id, nucleo_id\)/);
  for (const nome of ['Recursos Humanos', 'Patrocínios e Parcerias',
    'Marketing, Comunicação e Eventos', 'Financeiro, Compras e Logística',
    'Planejamento Estratégico e Gestão de Projetos',
    'Qualidade, Processos e Gestão do Conhecimento']) {
    assert.ok(m33.includes(nome), nome);
  }
});

check('0033: transição concede antes de remover os cargos antigos', () => {
  const selo = m33.indexOf('insert into public.system_admins');
  const piloto = m33.indexOf('set is_pilot = true');
  const membro = m33.indexOf("where r.slug in ('administrador', 'piloto', 'conselheiro')");
  const matriz = m33.indexOf('delete from public.role_permissions');
  const remocao = m33.indexOf('delete from public.roles');
  assert.ok(selo > 0 && selo < matriz && piloto < matriz);
  assert.ok(membro > 0 && membro < remocao && matriz < remocao);
  // Conselheiro vira membro, não orientador, declarado.
  assert.match(m33, /Conselheiro vira membro, NÃO\s*\n--\s*orientador/);
  // Administrador arquivado ou trainee não ganha selo.
  assert.match(m33, /p\.status = 'ativo'/);
});

check('0033: has_permission deriva admin.access do selo, não de cargo', () => {
  assert.match(m33, /when p_permission in \('admin\.access', 'settings\.manage'\)\s*\n\s*then public\.is_system_admin\(p\.id\)/);
  assert.match(m33, /insert into public\.permissions \(slug, label\) values\s*\n\s*\('members\.approve'/);
  assert.match(m33, /using \(id = auth\.uid\(\) or public\.has_permission\('members\.approve'\)\)/);
  // Exportação sensível sem atalho por members.manage.
  const log = m33.slice(m33.indexOf('function public.log_sensitive_access'));
  assert.doesNotMatch(log.slice(0, log.indexOf('modo_emergencia')),
    /members\.manage/);
  // Trainee não move tarefa nem como responsável.
  assert.match(m33, /create policy tasks_update on public\.tasks\s*\n\s*for update to authenticated\s*\n\s*using \(public\.has_permission\('tasks\.manage'\)\)/);
  // Memória institucional só Capitania.
  assert.match(m33, /array\['capitania'\]\) then\s*\n\s*raise exception 'Memória institucional só a Capitania aprova\.'/);
});

check('0034: governança completa e RPCs auditadas', () => {
  for (const rpc of ['grant_system_admin', 'revoke_system_admin',
    'set_member_pilot', 'set_nucleo_member', 'set_nucleo_leader',
    'approve_registration', 'reject_registration',
    'assign_member_roles_subsystems']) {
    assert.ok(m34.includes(`function public.${rpc}`), rpc);
    assert.ok(m34.includes(`grant execute on function public.${rpc}`), rpc);
  }
  assert.match(m34, /has_permission\('members\.approve'\)/);
  assert.match(m34, /Ninguém aprova o próprio cadastro/);
  assert.match(m34, /Gerente só concede ou remove Líder dentro do próprio subsistema/);
  assert.match(m34, /sem vice-capitania ativa/);
  assert.match(m34, /subsistema ativo ficaria sem gerente/);
  assert.match(m34, /núcleo de Gestão ficaria sem líder/);
  assert.match(m34, /delete from public\.system_admins where user_id = p_member_id/);
  assert.match(m34, /governance_normalize_role_slug/);
  assert.match(m34, /when 'lider-subsistema' then 'lider_subsistema'/);
});

check('baseline anexa 0033/0034 e SCHEMA_MIGRATION segue a aplicada (0038)', () => {
  assert.match(baseline, /0033_hierarquia_matriz_transicao\.sql/);
  assert.match(baseline, /0034_hierarquia_governanca\.sql/);
  assert.match(baseline, /create table if not exists public\.system_admins/);
  assert.match(status, /export const SCHEMA_MIGRATION = '0054';/);
});

console.log(`\n${passed} verificações da hierarquia H1+H2 verdes.`);
