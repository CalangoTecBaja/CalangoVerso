// Prova da 0069 em Postgres descartável (PGlite WASM): conta criada
// por administrador nasce aprovada, Trainee, sem selo, com troca de
// senha obrigatória e sem permissão até trocar. Baseline completa
// (já com a 0069) e reaplicação da 0069 duas vezes, stubs de
// auth/storage como nas outras provas.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const db = await PGlite.create({ extensions: { pgcrypto } });
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('test.role', true), ''), 'authenticated') $$;
create table storage.buckets (id text primary key, name text, public boolean not null default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema auth, storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;`);

const baseline = readFileSync(`${root}/supabase/baseline/0000_baseline.sql`, 'utf8')
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
const mig = readFileSync(
  `${root}/supabase/migrations/0069_conta_criada_administrador.sql`, 'utf8');
await db.exec(mig);
await db.exec(mig);
console.log('baseline com 0069 aplicada e 0069 reaplicada duas vezes');

const ADMIN = '11111111-1111-1111-1111-111111111111';
const CAPITANIA = '22222222-2222-2222-2222-222222222222';
const NOVO = '33333333-3333-3333-3333-333333333333';
const OUTRO = '44444444-4444-4444-4444-444444444444';
await db.exec(`
insert into auth.users (id, email) values
  ('${ADMIN}', 'admin@teste.local'),
  ('${CAPITANIA}', 'capitania@teste.local'),
  ('${NOVO}', 'novo@teste.local'),
  ('${OUTRO}', 'outro@teste.local');
insert into public.profiles (id, full_name, email, status) values
  ('${ADMIN}', 'Admin Teste', 'admin@teste.local', 'ativo'),
  ('${CAPITANIA}', 'Capitania Teste', 'capitania@teste.local', 'ativo')
  on conflict (id) do update set status = 'ativo';
insert into public.user_roles (user_id, role_id)
  select '${ADMIN}', id from public.roles where slug = 'membro'
  on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select '${CAPITANIA}', id from public.roles where slug = 'capitania'
  on conflict do nothing;
insert into public.system_admins (user_id) values ('${ADMIN}')
  on conflict do nothing;
insert into public.pending_registrations (id, full_name, email)
  values ('${NOVO}', 'Novo Teste', 'novo@teste.local')
  on conflict (id) do nothing;
`);

let passed = 0;
const check = (name, ok) => {
  if (!ok) throw new Error(`FALHOU: ${name}`);
  passed += 1;
  console.log(`ok - ${name}`);
};
async function query(sql) {
  return (await db.query(sql)).rows;
}
async function asUser(uid, sql) {
  await db.exec(`select set_config('test.uid', '${uid}', false); set role authenticated;`);
  try {
    return { ok: true, rows: (await db.query(sql)).rows };
  } catch (error) {
    return { ok: false, message: error.message };
  } finally {
    await db.exec('reset role;');
  }
}

// Sem selo não cria, mesmo sendo Capitania.
let recusou = false;
try {
  await db.exec(`select public.admin_create_member_profile(
    '${OUTRO}', '${CAPITANIA}', 'Outro Teste', 'outro@teste.local')`);
} catch { recusou = true; }
check('capitania sem selo não cria conta', recusou);

// Com selo cria: aprovado, trainee, parcial, obrigação ligada.
await db.exec(`select public.admin_create_member_profile(
  '${NOVO}', '${ADMIN}', 'Novo Teste', 'novo@teste.local',
  'Novo', 'Engenharia Mecânica', null, null, null)`);
const perfil = (await query(
  `select status, course, must_change_password, account_created_by
   from public.profiles where id = '${NOVO}'`))[0];
check('perfil nasce ativo e aprovado pelo administrador',
  perfil.status === 'ativo' && perfil.account_created_by === ADMIN);
check('dados parciais gravados e obrigação de troca ligada',
  perfil.course === 'Engenharia Mecânica'
  && perfil.must_change_password === true);
const cargos = await query(
  `select r.slug from public.user_roles ur
   join public.roles r on r.id = ur.role_id where ur.user_id = '${NOVO}'`);
check('cargo inicial é só Trainee',
  cargos.length === 1 && cargos[0].slug === 'trainee');
const selo = await query(
  `select 1 from public.system_admins where user_id = '${NOVO}'`);
check('conta criada não nasce com selo', selo.length === 0);
const fila = await query(
  `select 1 from public.pending_registrations where id = '${NOVO}'`);
check('sai da fila de aprovação', fila.length === 0);
const auditoria = await query(
  `select actor_id, details from public.audit_logs
   where record_id = '${NOVO}' and action = 'conta_criada_administrador'`);
check('auditoria de quem criou, sem senha',
  auditoria.length === 1 && auditoria[0].actor_id === ADMIN
  && !JSON.stringify(auditoria[0].details).includes('bajeiro'));

// Com a senha padrão, nenhuma permissão vale.
const permNovo = await asUser(NOVO,
  "select public.has_permission('dashboard.view') as ok, public.own_must_change_password() as troca");
check('antes de trocar: sem permissão e obrigação visível à própria sessão',
  permNovo.ok && permNovo.rows[0].ok === false
  && permNovo.rows[0].troca === true);

// A própria pessoa não desliga a obrigação na mão.
const bypass = await asUser(NOVO,
  `update public.profiles set must_change_password = false where id = '${NOVO}'`);
check('sessão comum não desliga a obrigação', !bypass.ok);

// Duplicado recusa sem criar outro perfil.
let duplicou = false;
try {
  await db.exec(`select public.admin_create_member_profile(
    '${NOVO}', '${ADMIN}', 'Novo Teste', 'novo@teste.local')`);
} catch { duplicou = true; }
check('conta já com perfil é recusada', duplicou);

// Troca feita pelo servidor: obrigação sai e permissão volta.
await db.exec(`select set_config('test.uid', '', false);
  update public.profiles set must_change_password = false where id = '${NOVO}';`);
const permDepois = await asUser(NOVO,
  "select public.has_permission('dashboard.view') as ok, public.own_must_change_password() as troca");
check('depois de trocar: obrigação some e permissão volta',
  permDepois.ok && permDepois.rows[0].troca === false
  && permDepois.rows[0].ok === true);

console.log(`\n${passed} verificações da 0069 aprovadas.`);
