// Prova da 0041 em Postgres descartável (PGlite WASM): a policy de
// escrita dos buckets prototipos e competicoes recusava até
// Capitania por ambiguidade de coluna dentro do EXISTS da 0039
// (name solto resolvia para prototypes.name/competitions.name).
// Requer @electric-sql/pglite instalado fora das dependências do
// projeto (ex.: npm install --no-save @electric-sql/pglite) e roda
// com: node scripts/fotos-policies-pg.mjs
// Baseline completa (já com a 0041) + reaplicação da 0039 para
// reproduzir o defeito e da 0041 para provar a correção, com stubs
// mínimos de auth/storage do Supabase. Só a extensão vector é
// substituída porque o PGlite não a traz.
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
console.log('baseline com 0041 aplicada');

const CAP = '11111111-1111-1111-1111-111111111111';
const MEMBRO = '33333333-3333-3333-3333-333333333333';
const PROTO = '22222222-2222-2222-2222-222222222222';
const COMP = '44444444-4444-4444-4444-444444444444';
await db.exec(`
insert into auth.users (id, email) values
  ('${CAP}', 'cap@teste.local'), ('${MEMBRO}', 'membro@teste.local');
insert into public.profiles (id, full_name, email, status) values
  ('${CAP}', 'Cap Teste', 'cap@teste.local', 'ativo'),
  ('${MEMBRO}', 'Membro Teste', 'membro@teste.local', 'ativo')
  on conflict (id) do update set status = 'ativo';
insert into public.user_roles (user_id, role_id)
  select '${CAP}', id from public.roles where slug = 'capitania'
  on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select '${MEMBRO}', id from public.roles where slug = 'membro'
  on conflict do nothing;
insert into public.prototypes (id, name, status)
  values ('${PROTO}', 'Carro Teste', 'Em uso') on conflict (id) do nothing;
insert into public.competitions (id, name, status)
  values ('${COMP}', 'Etapa Teste', 'Planejada') on conflict (id) do nothing;
`);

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

// Reproduz o defeito: reaplica só as policies da 0039.
const mig39 = readFileSync(
  `${root}/supabase/migrations/0039_participacao_competicao_prototipo.sql`, 'utf8');
await db.exec(mig39);
const perm = await db.query(
  `select set_config('test.uid', '${CAP}', false),
          public.has_permission('prototypes.manage') as manage`);
check('Capitania tem prototypes.manage na matriz',
  perm.rows[0].manage === true);
const buggy = await asUser(CAP,
  `insert into storage.objects (bucket_id, name)
   values ('prototipos', '${PROTO}/capa.webp') returning name`);
check('defeito 0039 reproduzido: Capitania recusada na capa',
  !buggy.ok && /row-level security/.test(buggy.message));

// Correção 0041, reaplicada duas vezes (idempotente).
const mig41 = readFileSync(
  `${root}/supabase/migrations/0041_corrige_policies_fotos.sql`, 'utf8');
await db.exec(mig41);
await db.exec(mig41);
console.log('0041 reaplicada sem erro (idempotente)');

const cover = await asUser(CAP,
  `insert into storage.objects (bucket_id, name)
   values ('prototipos', '${PROTO}/capa.webp') returning name`);
check('Capitania grava a capa depois da 0041', cover.ok);
const coverUpdate = await asUser(CAP,
  `update storage.objects set metadata = '{}'
   where bucket_id = 'prototipos' and name = '${PROTO}/capa.webp'
   returning name`);
check('Capitania sobrescreve a capa (upsert)', coverUpdate.ok
  && coverUpdate.rows.length === 1);
const award = await asUser(CAP,
  `insert into storage.objects (bucket_id, name)
   values ('competicoes', 'premiacoes/${COMP}/trofeu.webp') returning name`);
check('Capitania grava foto de premiação depois da 0041', award.ok);
const wrongPrefix = await asUser(CAP,
  `insert into storage.objects (bucket_id, name)
   values ('prototipos', '99999999-9999-9999-9999-999999999999/capa.webp')
   returning name`);
check('prefixo de protótipo inexistente continua recusado', !wrongPrefix.ok);
const member = await asUser(MEMBRO,
  `insert into storage.objects (bucket_id, name)
   values ('prototipos', '${PROTO}/outra.webp') returning name`);
check('Membro sem prototypes.manage continua recusado', !member.ok);
const coverDelete = await asUser(CAP,
  `delete from storage.objects
   where bucket_id = 'prototipos' and name = '${PROTO}/capa.webp'
   returning name`);
check('Capitania apaga a capa', coverDelete.ok
  && coverDelete.rows.length === 1);

console.log(`\n${passed} verificações de policies de foto aprovadas.`);
