// Prova da 0078 em Postgres descartavel (PGlite WASM): cenario do
// dimensionamento de freios le com engineering.view, grava com
// engineering.manage, trainee fora e membro sem escrita.
// Requer @electric-sql/pglite fora das dependencias do projeto.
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
  `${root}/supabase/migrations/0078_dimensionamento_freios.sql`, 'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('baseline e 0078 aplicada duas vezes');

const freios = (await db.query(
  "select id from public.subsystems where slug = 'freios'")).rows[0].id;
const people = {
  lider: ['11111111-1111-4111-8111-111111111111', 'lider_subsistema'],
  membro: ['22222222-2222-4222-8222-222222222222', 'membro'],
  trainee: ['33333333-3333-4333-8333-333333333333', 'trainee'],
};
for (const [name, [id, role]] of Object.entries(people)) {
  await db.query('insert into auth.users(id,email) values($1,$2)',
    [id, `${name}@teste.local`]);
  await db.query(
    `insert into public.profiles(id,full_name,email,status,primary_subsystem_id)
     values($1,$2,$3,'ativo',$4)`,
    [id, name, `${name}@teste.local`, freios]);
  await db.query(
    `insert into public.user_roles(user_id,role_id)
     select $1,id from public.roles where slug=$2`, [id, role]);
  await db.query(
    `insert into public.subsystem_members(user_id,subsystem_id,is_primary)
     values($1,$2,true)`, [id, freios]);
}

async function as(name, sql, params = []) {
  await db.exec(
    `set role authenticated; select set_config('test.uid','${people[name][0]}',false);`);
  try { return await db.query(sql, params); }
  finally { await db.exec('reset role;'); }
}

const inserted = await as('lider',
  `insert into public.brake_sizing_scenarios
     (subsystem_id, name, inputs, input_status, created_by)
   values ($1, 'Cenario teste', '{"massa":340}'::jsonb,
     '{"massa":"OK"}'::jsonb, $2) returning id`,
  [freios, people.lider[0]]);
const scenarioId = inserted.rows[0].id;
assert.ok(scenarioId, 'lider grava cenario');
assert.equal((await as('membro',
  'select id from public.brake_sizing_scenarios')).rows.length, 1,
  'membro le com engineering.view');
assert.equal((await as('trainee',
  'select id from public.brake_sizing_scenarios')).rows.length, 0,
  'trainee sem engineering.view nao le');
await assert.rejects(as('membro',
  `insert into public.brake_sizing_scenarios
     (subsystem_id, name, created_by) values ($1, 'Sem permissao', $2)`,
  [freios, people.membro[0]]), /row-level security/i,
  'membro sem engineering.manage nao grava');
await as('lider',
  "update public.brake_sizing_scenarios set name = 'Cenario editado' where id = $1",
  [scenarioId]);
assert.equal((await db.query(
  'select name from public.brake_sizing_scenarios where id = $1',
  [scenarioId])).rows[0].name, 'Cenario editado');
await as('lider',
  'delete from public.brake_sizing_scenarios where id = $1', [scenarioId]);
assert.equal((await db.query(
  'select count(*)::int as total from public.brake_sizing_scenarios',
)).rows[0].total, 0);
console.log('0078 provada: leitura, escrita, recusa e exclusao por permissao.');
