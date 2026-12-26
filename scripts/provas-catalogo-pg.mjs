// Prova da 0044 em Postgres descartável (PGlite WASM): catálogo
// fixo das sete provas migra nome equivalente já cadastrado sem
// duplicar, preserva duplicado e registro fora do catálogo, e o
// índice único impede segunda linha da mesma prova na participação.
// Requer @electric-sql/pglite instalado fora das dependências do
// projeto (ex.: npm install --no-save @electric-sql/pglite) e roda
// com: node scripts/provas-catalogo-pg.mjs
// Baseline até antes da 0044, dado manual equivalente, 0044 aplicada
// duas vezes (idempotência), com stubs mínimos de auth/storage.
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
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema auth, storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;`);

const baselineFull = readFileSync(
  `${root}/supabase/baseline/0000_baseline.sql`, 'utf8');
const marker = '-- 0044_provas_catalogo.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0043 aplicada');

const COMP = '44444444-4444-4444-4444-444444444444';
const PROTO = '22222222-2222-2222-2222-222222222222';
const ENTRY = '55555555-5555-5555-5555-555555555555';
await db.exec(`
insert into public.competitions (id, name, status)
  values ('${COMP}', 'Etapa teste', 'Encerrada');
insert into public.prototypes (id, name, status)
  values ('${PROTO}', 'Carro teste', 'Aposentado');
insert into public.competition_entries
  (id, competition_id, prototype_id, overall_position, teams_count, status)
  values ('${ENTRY}', '${COMP}', '${PROTO}', 7, 30, 'Competiu');
insert into public.competition_results
  (entry_id, event_name, event_kind, position, points, status, created_at)
  values
  ('${ENTRY}', 'aceleracao', 'Dinâmica', 4, 88, 'Pontuou', '2024-01-01'),
  ('${ENTRY}', 'Velocidade', 'Dinâmica', 6, 74, 'Pontuou', '2024-01-01'),
  ('${ENTRY}', 'tracao', 'Dinâmica', null, null, 'Não pontuou', '2024-01-01'),
  ('${ENTRY}', 'Tração', 'Dinâmica', 3, 90, 'Pontuou', '2024-01-02'),
  ('${ENTRY}', 'Superprime', 'Dinâmica', 5, 80, 'Pontuou', '2024-01-01'),
  ('${ENTRY}', 'Endurance', 'Dinâmica', 2, 210, 'Pontuou', '2024-01-01'),
  ('${ENTRY}', 'Projeto', 'Estática', 9, 96, 'Pontuou', '2024-01-01'),
  ('${ENTRY}', 'Geral', 'Geral', 7, 600, 'Pontuou', '2024-01-01');`);
console.log('cadastro manual equivalente inserido');

const migration = readFileSync(
  `${root}/supabase/migrations/0044_provas_catalogo.sql`, 'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0044 aplicada duas vezes');

const { rows } = await db.query(
  `select event_name, event_key, position
     from public.competition_results
    where entry_id = '${ENTRY}'
    order by created_at, event_name`);
const byKey = new Map(rows.filter((r) => r.event_key)
  .map((r) => [r.event_key, r]));
assert.equal(rows.length, 8, 'nenhum registro apagado');
assert.equal(byKey.get('aceleracao').event_name, 'Aceleração');
assert.equal(byKey.get('velocidade-maxima').event_name, 'Velocidade máxima');
assert.equal(byKey.get('tracao').position, 3,
  'duplicado: o mais completo recebe a chave');
assert.equal(byKey.get('super-prime').event_name, 'Super Prime');
assert.equal(byKey.get('enduro').event_name, 'Enduro');
const semChave = rows.filter((r) => !r.event_key)
  .map((r) => r.event_name).sort();
assert.deepEqual(semChave, ['Geral', 'Projeto', 'tracao'],
  'extra e duplicado preservados sem chave');
console.log('ok - equivalentes migrados, extras e duplicado preservados');

let uniqueFailed = false;
try {
  await db.exec(`
    insert into public.competition_results
      (entry_id, event_name, event_key, event_kind, position, status)
      values ('${ENTRY}', 'Enduro', 'enduro', 'Dinâmica', 1, 'Pontuou');`);
} catch {
  uniqueFailed = true;
}
assert.ok(uniqueFailed, 'segunda linha da mesma prova é recusada');
console.log('ok - índice único por participação e prova');

let checkFailed = false;
try {
  await db.exec(`
    insert into public.competition_results
      (entry_id, event_name, event_key, event_kind, position, status)
      values ('${ENTRY}', 'Projeto', 'projeto', 'Estática', 1, 'Pontuou');`);
} catch {
  checkFailed = true;
}
assert.ok(checkFailed, 'chave fora do catálogo é recusada');
console.log('ok - check das sete chaves');

console.log('\nProva da 0044 em Postgres descartável aprovada.');
