// Prova da 0079 em Postgres descartável (PGlite WASM): um núcleo
// por pessoa, limpeza do resíduo mantendo o principal, índice único
// e troca inteira na ficha, no painel e na liderança, sem mudar
// cargo nem subsistema.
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
  `${root}/supabase/migrations/0079_um_nucleo_por_pessoa.sql`, 'utf8');
console.log('baseline carregada; resíduo semeado sem o índice único');

const CAP = '11111111-1111-4111-8111-111111111111';
const LIDER = '22222222-2222-4222-8222-222222222222';
const OUTRA = '33333333-3333-4333-8333-333333333333';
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
await person(OUTRA, 'Outra', 'membro');
await db.query('insert into public.system_admins(user_id) values($1)', [CAP]);
// Resíduo anterior a 0079: principal Planejamento e Recursos
// Humanos ao lado, igual ao print de Marcelo. A baseline ja traz o
// indice unico, entao ele sai so para semear o estado antigo.
await db.exec('drop index public.nucleo_members_one_per_user');
await db.query(
  `insert into public.nucleo_members(user_id,nucleo_id,is_primary,is_leader)
   values($1,$2,true,false),($1,$3,false,false),($1,$4,false,true)`,
  [LIDER, PLAN, RH, MKT]);
await db.exec(migration);
await db.exec(migration);
console.log('0079 aplicada duas vezes');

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
const linksOf = async (user) => (await db.query(
  `select gn.slug, nm.is_primary, nm.is_leader
   from public.nucleo_members nm
   join public.gestao_nucleos gn on gn.id = nm.nucleo_id
   where nm.user_id = $1 order by gn.slug`, [user])).rows
  .map((r) => [r.slug, r.is_primary, r.is_leader]);
const assign = (nucleo) => asCap(
  `select public.assign_member_roles_subsystems(
     $1, array['lider_subsistema'], array[$2,$3]::uuid[], $2, $4)`,
  [LIDER, ids.gestao, ids.freios, nucleo]);

assert.deepEqual(await links(), [
  ['planejamento-estrategico-gestao-projetos', true, false],
]);
console.log('limpeza manteve o principal e apagou RH e Marketing');

let directSecond = '';
try {
  await db.query(
    `insert into public.nucleo_members(user_id,nucleo_id,is_primary,is_leader)
     values($1,$2,false,false)`, [LIDER, RH]);
} catch (error) { directSecond = String(error.message ?? error); }
assert.match(directSecond, /nucleo_members_one_per_user|duplicate key/);
console.log('indice unico recusou segundo vinculo direto');

await assign(RH);
assert.deepEqual(await links(), [['recursos-humanos', true, false]]);
assert.equal((await db.query(
  'select public.naab_is_rh_leader($1) as ok', [LIDER])).rows[0].ok, true);
console.log('ficha trocou para RH e NAAB reconheceu a lideranca');

await assign(PLAN);
assert.deepEqual(await links(), [
  ['planejamento-estrategico-gestao-projetos', true, false],
]);
assert.equal((await db.query(
  'select public.naab_is_rh_leader($1) as ok', [LIDER])).rows[0].ok, false);
console.log('volta removeu RH, sem residuo, NAAB fechou');

await asCap('select public.set_nucleo_member($1,$2,true,false,false)',
  [LIDER, MKT]);
assert.deepEqual(await links(), [
  ['marketing-comunicacao-eventos', true, false],
]);
console.log('painel vincular a outro nucleo trocou o vinculo inteiro');

await asCap('select public.set_nucleo_leader($1,$2)', [RH, OUTRA]);
assert.deepEqual(await linksOf(OUTRA), [['recursos-humanos', true, true]]);
let soleLeaderNamed = '';
try {
  await asCap('select public.set_nucleo_leader($1,$2)', [PLAN, OUTRA]);
} catch (error) { soleLeaderNamed = String(error.message ?? error); }
assert.match(soleLeaderNamed, /ficaria sem liderança/);
await asCap('select public.set_nucleo_leader($1,$2)', [RH, LIDER]);
assert.deepEqual(await links(), [['recursos-humanos', true, true]]);
await asCap('select public.set_nucleo_leader($1,$2)', [PLAN, OUTRA]);
assert.deepEqual(await linksOf(OUTRA), [
  ['planejamento-estrategico-gestao-projetos', true, true],
]);
console.log('nomear lideranca moveu a pessoa para o nucleo unico');

let soleLeaderMove = '';
try {
  await asCap('select public.set_nucleo_member($1,$2,true,false,false)',
    [OUTRA, RH]);
} catch (error) { soleLeaderMove = String(error.message ?? error); }
assert.match(soleLeaderMove, /ficaria sem liderança/);
assert.deepEqual(await linksOf(OUTRA), [
  ['planejamento-estrategico-gestao-projetos', true, true],
]);
console.log('unica lideranca bloqueou a troca sem nomear a proxima');

const role = (await db.query(
  `select r.slug from public.user_roles ur
   join public.roles r on r.id = ur.role_id where ur.user_id = $1`,
  [LIDER])).rows.map((r) => r.slug);
assert.deepEqual(role, ['lider_subsistema']);
const subs = (await db.query(
  `select s.slug from public.subsystem_members sm
   join public.subsystems s on s.id = sm.subsystem_id
   where sm.user_id = $1 order by s.slug`, [LIDER])).rows
  .map((r) => r.slug);
assert.deepEqual(subs, ['freios', 'gestao']);
console.log('cargo e subsistemas intactos. 0079 provada em Postgres descartável.');
