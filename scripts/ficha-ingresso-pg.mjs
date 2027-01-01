// Prova da 0086 em Postgres descartável (PGlite WASM): a própria
// pessoa ajusta data e ano de ingresso na própria ficha; ingresso
// de terceiro, situação alheia e subsistema principal próprio
// continuam recusados sem members.manage; Capitania segue podendo.
// Baseline completa (já com a 0086) e reaplicação da 0086 duas vezes.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const db = await PGlite.create({ extensions: { pgcrypto } });
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}', last_sign_in_at timestamptz);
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
  `${root}/supabase/migrations/0086_ingresso_propria_ficha.sql`, 'utf8');
await db.exec(mig);
await db.exec(mig);
console.log('baseline com 0086 aplicada e 0086 reaplicada duas vezes');

const CAP = '11111111-1111-1111-1111-111111111111';
const DONO = '22222222-2222-2222-2222-222222222222';
const OUTRO = '33333333-3333-3333-3333-333333333333';
await db.exec(`
insert into auth.users (id, email, last_sign_in_at) values
  ('${CAP}', 'cap@teste.local', now()),
  ('${DONO}', 'dono@teste.local', now()),
  ('${OUTRO}', 'outro@teste.local', now());
insert into public.profiles (id, full_name, email, status) values
  ('${CAP}', 'Capitania Teste', 'cap@teste.local', 'ativo'),
  ('${DONO}', 'Dono Teste', 'dono@teste.local', 'ativo'),
  ('${OUTRO}', 'Outro Teste', 'outro@teste.local', 'ativo')
  on conflict (id) do update set status = 'ativo';
insert into public.user_roles (user_id, role_id)
  select '${CAP}', id from public.roles where slug = 'capitania'
  on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select u, id from public.roles,
    unnest(array['${DONO}', '${OUTRO}']::uuid[]) as u
   where slug = 'membro'
  on conflict do nothing;`);
const season = (await db.query(
  'select id from public.seasons order by year desc limit 1')).rows[0]?.id;

let passed = 0;
const check = (name, ok) => {
  if (!ok) throw new Error(`FALHOU: ${name}`);
  passed += 1;
  console.log(`ok - ${name}`);
};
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

const proprio = await asUser(DONO,
  `update public.profiles set entry_date = '2025-03-10'`
  + (season ? `, entry_season_id = '${season}'` : '')
  + ` where id = '${DONO}' returning entry_date`);
check('dono ajusta o próprio ingresso', proprio.ok
  && new Date(proprio.rows[0].entry_date).toISOString().startsWith('2025-03-10'));

const alheio = await asUser(DONO,
  `update public.profiles set entry_date = '2024-01-01' where id = '${OUTRO}' returning id`);
check('dono não ajusta ingresso de terceiro',
  !alheio.ok || alheio.rows.length === 0);

const situacao = await asUser(DONO,
  `update public.profiles set status = 'pendente' where id = '${DONO}'`);
check('dono não muda a própria situação para pendente', !situacao.ok);

const sub = (await db.query(
  'select id from public.subsystems order by sort_order limit 1')).rows[0]?.id;
if (sub) {
  const principal = await asUser(DONO,
    `update public.profiles set primary_subsystem_id = '${sub}' where id = '${DONO}' returning id`);
  check('dono não troca o próprio subsistema principal direto',
    !principal.ok || principal.rows.length === 0);
}

const cap = await asUser(CAP,
  `update public.profiles set entry_date = '2026-02-01' where id = '${OUTRO}' returning entry_date`);
check('capitania continua ajustando ingresso de terceiro', cap.ok);

console.log(`ficha-ingresso-pg: ${passed} verificações verdes`);
