// Prova da 0093 em Postgres descartável (PGlite WASM): a contagem
// da cena do modelo CAD grava no registro por quem tem
// engineering.manage, membro comum lê sem gravar, contagem negativa
// é recusada no banco e modelo ainda não contado segue null, nunca
// zero. Baseline completa (já com a 0093) e reaplicação duas vezes.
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
  `${root}/supabase/migrations/0093_cad_contagem_cena.sql`, 'utf8');
await db.exec(mig);
await db.exec(mig);
console.log('baseline com 0093 aplicada e 0093 reaplicada duas vezes');

const CAP = '11111111-1111-1111-1111-111111111111';
const MEMBRO = '22222222-2222-2222-2222-222222222222';
await db.exec(`
insert into auth.users (id, email, last_sign_in_at) values
  ('${CAP}', 'cap@teste.local', now()),
  ('${MEMBRO}', 'membro@teste.local', now());
insert into public.profiles (id, full_name, email, status) values
  ('${CAP}', 'Capitania Teste', 'cap@teste.local', 'ativo'),
  ('${MEMBRO}', 'Membro Teste', 'membro@teste.local', 'ativo')
  on conflict (id) do update set status = 'ativo';
insert into public.user_roles (user_id, role_id)
  select '${CAP}', id from public.roles where slug = 'capitania'
  on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select '${MEMBRO}', id from public.roles where slug = 'membro'
  on conflict do nothing;`);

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

const inserted = await asUser(CAP, `
  insert into public.cad_models
    (name, original_filename, format, size_bytes, storage_path, uploaded_by)
  values ('Montagem teste', 'montagem.glb', 'glb', 1024,
    'modelo-cad/teste.glb', '${CAP}')
  returning id, part_count`);
check('modelo nasce sem contagem, null e nunca zero',
  inserted.ok && inserted.rows[0].part_count === null);
const modelId = inserted.rows[0].id;

const counted = await asUser(CAP, `
  update public.cad_models set
    part_count = 291, parts_named = 200, parts_generic = 50,
    parts_unnamed = 41, bbox_width = 1.4, bbox_height = 1.1,
    bbox_length = 2.238772109610394, scene_counted_at = now()
  where id = '${modelId}'
  returning part_count, parts_named, bbox_length`);
check('quem gerencia grava a contagem da cena',
  counted.ok && counted.rows[0].part_count === 291
  && counted.rows[0].parts_named === 200);

const read = await asUser(MEMBRO, `
  select part_count from public.cad_models where id = '${modelId}'`);
check('membro comum lê a contagem gravada',
  read.ok && read.rows[0].part_count === 291);

const denied = await asUser(MEMBRO, `
  update public.cad_models set part_count = 1
  where id = '${modelId}' returning id`);
check('membro comum não grava contagem',
  !denied.ok || denied.rows.length === 0);

const negative = await asUser(CAP, `
  update public.cad_models set part_count = -1
  where id = '${modelId}' returning id`);
check('contagem negativa recusada no banco', !negative.ok);

const after = await asUser(CAP, `
  select part_count from public.cad_models where id = '${modelId}'`);
check('recusas não alteraram a contagem',
  after.ok && after.rows[0].part_count === 291);

console.log(`\n${passed} verificações da contagem da cena do CAD passaram.`);
