// Prova da 0077 em Postgres descartável (PGlite WASM): trocar o
// núcleo principal substitui o anterior, preserva secundário e
// liderança nomeada do anterior, sem mudar cargo.
// Requer @electric-sql/pglite fora das dependências do projeto.
// Rode com: node scripts/nucleo-troca-pg.mjs
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import assert from 'node:assert/strict';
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
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
grant usage on schema auth, storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;`);
const baseline = readFileSync(
  `${root}/supabase/baseline/0000_baseline.sql`, 'utf8')
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
const migration = readFileSync(
  `${root}/supabase/migrations/0077_troca_nucleo_principal.sql`, 'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('baseline e 0077 aplicada duas vezes');

const CAP = '11111111-1111-4111-8111-111111111111';
const LIDER = '22222222-2222-4222-8222-222222222222';
const ids = {};
for (const row of (await db.query(
  'select id, slug from public.subsystems')).rows) ids[row.slug] = row.id;
const nucleos = {};
for (const row of (await db.query(
  'select id, slug from public.gestao_nucleos')).rows) {
  nucleos[row.slug] = row.id;
}
const PLAN = nucleos['planejamento-estrategico-gestao-projetos'];
const RH = nucleos['recursos-humanos'];
const MKT = nucleos['marketing-comunicacao-eventos'];
assert.ok(PLAN && RH && MKT, 'núcleos semeados');

async function person(id, name, role) {
  await db.query('insert into auth.users(id,email) values($1,$2)',
    [id, `${name}@teste.local`]);
  await db.query(
    `insert into public.profiles(id,full_name,email,status,primary_subsystem_id)
     values($1,$2,$3,'ativo',$4)`,
    [id, name, `${name}@teste.local`, ids.gestao]);
  await db.query(
    `insert into public.user_roles(user_id,role_id)
     select $1,id from public.roles where slug=$2`, [id, role]);
  await db.query(
    `insert into public.subsystem_members(user_id,subsystem_id,is_primary)
     values($1,$2,true),($1,$3,false)`,
    [id, ids.gestao, ids.freios]);
}
await person(CAP, 'Capitania', 'capitania');
await person(LIDER, 'Lider', 'lider_subsistema');
await db.query('insert into public.system_admins(user_id) values($1)', [CAP]);
await db.query(
  `insert into public.nucleo_members(user_id,nucleo_id,is_primary,is_leader)
   values($1,$2,true,false),($1,$3,false,false)`, [LIDER, PLAN, MKT]);

async function asCap(sql, params = []) {
  await db.exec(
    `set role authenticated; select set_config('test.uid','${CAP}',false);`);
  try { return await db.query(sql, params); }
  finally { await db.exec('reset role;'); }
}
const links = async () => (await db.query(
  `select gn.slug, nm.is_primary, nm.is_leader
   from public.nucleo_members nm
   join public.gestao_nucleos gn on gn.id = nm.nucleo_id
   where nm.user_id = $1 order by gn.slug`, [LIDER])).rows
  .map((r) => [r.slug, r.is_primary, r.is_leader]);
const assign = (nucleo) => asCap(
  `select public.assign_member_roles_subsystems(
     $1, array['lider_subsistema'], array[$2,$3]::uuid[], $2, $4)`,
  [LIDER, ids.gestao, ids.freios, nucleo]);

await assign(RH);
assert.deepEqual(await links(), [
  ['marketing-comunicacao-eventos', false, false],
  ['recursos-humanos', true, false],
]);
console.log('troca para RH removeu Planejamento e preservou secundário');

await assign(PLAN);
assert.deepEqual(await links(), [
  ['marketing-comunicacao-eventos', false, false],
  ['planejamento-estrategico-gestao-projetos', true, false],
]);
console.log('volta removeu RH, sem resíduo');

await db.query(
  `update public.nucleo_members set is_leader = true
   where user_id = $1 and nucleo_id = $2`, [LIDER, PLAN]);
await assign(RH);
assert.deepEqual(await links(), [
  ['marketing-comunicacao-eventos', false, false],
  ['planejamento-estrategico-gestao-projetos', false, true],
  ['recursos-humanos', true, false],
]);
console.log('liderança nomeada do anterior ficou secundária');

await asCap('select public.set_nucleo_member($1,$2,true,true,false)',
  [LIDER, MKT]);
assert.deepEqual(await links(), [
  ['marketing-comunicacao-eventos', true, false],
  ['planejamento-estrategico-gestao-projetos', false, true],
]);
console.log('set_nucleo_member também substitui o principal');

const role = (await db.query(
  `select r.slug from public.user_roles ur
   join public.roles r on r.id = ur.role_id where ur.user_id = $1`,
  [LIDER])).rows.map((r) => r.slug);
assert.deepEqual(role, ['lider_subsistema']);
console.log('cargo intacto. 0077 provada em Postgres descartável.');
