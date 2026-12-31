// Prova da 0081 em Postgres descartável (PGlite WASM): liderança
// só no subsistema principal, Gerente na mesma regra, núcleo só com
// Gestão principal, Financeiro e NAAB pela liderança válida, cerca,
// assinaturas, governança e nomeação antiga preservada.
// Requer @electric-sql/pglite fora das dependências do projeto.
// Rode com: node scripts/lideranca-principal-pg.mjs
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
  `${root}/supabase/migrations/0081_lideranca_subsistema_principal.sql`,
  'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('baseline e 0081 aplicada duas vezes');

const sub = {};
for (const row of (await db.query(
  'select id, slug from public.subsystems')).rows) sub[row.slug] = row.id;
const nuc = {};
for (const row of (await db.query(
  'select id, slug from public.gestao_nucleos')).rows) {
  nuc[row.slug] = row.id;
}
const FIN = nuc['financeiro-compras-logistica'];
const RH = nuc['recursos-humanos'];
const MKT = nuc['marketing-comunicacao-eventos'];
assert.ok(sub.freios && sub.estrutura && sub.gestao && FIN && RH && MKT);

const U = {
  cap: '11111111-1111-4111-8111-111111111111',
  gerenteFreios: '22222222-2222-4222-8222-222222222222',
  liderFreios: '33333333-3333-4333-8333-333333333333',
  liderGestaoFin: '44444444-4444-4444-8444-444444444444',
  liderGestaoRh: '55555555-5555-4555-8555-555555555555',
  membroEstrutura: '66666666-6666-4666-8666-666666666666',
  membroFreios: '77777777-7777-4777-8777-777777777777',
  gerenteGestao: '88888888-8888-4888-8888-888888888888',
  gerenteEstrutura: '99999999-9999-4999-8999-999999999999',
  membroGestao: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
};
async function person(id, name, role, primary, subs) {
  await db.query('insert into auth.users(id,email) values($1,$2)',
    [id, `${name}@teste.local`]);
  await db.query(
    `insert into public.profiles(id,full_name,email,status,primary_subsystem_id)
     values($1,$2,$3,'ativo',$4)`,
    [id, name, `${name}@teste.local`, primary]);
  await db.query(
    `insert into public.user_roles(user_id,role_id)
     select $1,id from public.roles where slug=$2`, [id, role]);
  for (const sid of subs) {
    await db.query(
      `insert into public.subsystem_members(user_id,subsystem_id,is_primary)
       values($1,$2,$3)`, [id, sid, sid === primary]);
  }
}
await person(U.cap, 'cap', 'capitania', sub.gestao, [sub.gestao]);
await person(U.gerenteFreios, 'gerente-freios', 'gerente',
  sub.freios, [sub.freios, sub.gestao]);
await person(U.liderFreios, 'lider-freios', 'lider_subsistema',
  sub.freios, [sub.freios, sub.estrutura]);
await person(U.liderGestaoFin, 'lider-gestao-fin', 'lider_subsistema',
  sub.gestao, [sub.gestao, sub.freios]);
await person(U.liderGestaoRh, 'lider-gestao-rh', 'lider_subsistema',
  sub.gestao, [sub.gestao]);
await person(U.membroEstrutura, 'membro-estrutura', 'membro',
  sub.estrutura, [sub.estrutura, sub.freios]);
await person(U.membroFreios, 'membro-freios', 'membro',
  sub.freios, [sub.freios]);
await person(U.gerenteGestao, 'gerente-gestao', 'gerente',
  sub.gestao, [sub.gestao]);
await person(U.gerenteEstrutura, 'gerente-estrutura', 'gerente',
  sub.estrutura, [sub.estrutura, sub.freios]);
await person(U.membroGestao, 'membro-gestao', 'membro',
  sub.gestao, [sub.gestao]);
await db.query(
  `insert into public.nucleo_members(user_id,nucleo_id,is_primary,is_leader)
   values($1,$2,true,true),($3,$2,true,false)`,
  [U.gerenteFreios, FIN, U.liderGestaoFin]);
await db.query(
  `insert into public.nucleo_members(user_id,nucleo_id,is_primary,is_leader)
   values($1,$2,true,true)`, [U.liderGestaoRh, RH]);

const one = async (sql, params = []) =>
  (await db.query(sql, params)).rows[0];
async function asUser(id, sql, params = []) {
  await db.exec(
    `set role authenticated; select set_config('test.uid','${id}',false);`);
  try { return await db.query(sql, params); }
  finally { await db.exec('reset role;'); }
}
async function refuses(id, sql, params, pattern, label) {
  let error = null;
  try { await asUser(id, sql, params); } catch (err) { error = err; }
  assert.ok(error, `${label}: deveria recusar`);
  assert.match(String(error.message), pattern, label);
  console.log(`ok - ${label}`);
}

assert.equal((await one(
  'select public.is_subsystem_command($1,$2) as v',
  [U.liderFreios, sub.freios])).v, true);
assert.equal((await one(
  'select public.is_subsystem_command($1,$2) as v',
  [U.liderFreios, sub.estrutura])).v, false);
assert.equal((await one(
  'select public.is_subsystem_command($1,$2) as v',
  [U.gerenteFreios, sub.gestao])).v, false);
console.log('ok - comando só no principal, Gerente incluído');

assert.equal((await one(
  'select public.is_nucleo_leader_valid($1,$2) as v',
  [U.gerenteFreios, FIN])).v, false);
assert.equal((await one(
  'select public.is_nucleo_leader_valid($1,$2) as v',
  [U.liderGestaoFin, FIN])).v, true);
assert.equal((await one(
  'select public.finance_full_access($1) as v',
  [U.gerenteFreios])).v, false);
assert.equal((await one(
  'select public.finance_full_access($1) as v',
  [U.liderGestaoFin])).v, true);
assert.equal((await one(
  'select public.naab_is_rh_leader($1) as v', [U.liderFreios])).v, false);
assert.equal((await one(
  'select public.naab_is_rh_leader($1) as v', [U.liderGestaoRh])).v, true);
console.log('ok - núcleo, Financeiro e NAAB só com Gestão principal');

assert.equal((await asUser(U.gerenteFreios,
  'select public.actor_is_gestao_gerente() as v')).rows[0].v, false);
assert.equal((await asUser(U.gerenteFreios,
  'select public.actor_can_manage_nucleos() as v')).rows[0].v, false);
assert.equal((await asUser(U.gerenteGestao,
  'select public.actor_is_gestao_gerente() as v')).rows[0].v, true);
console.log('ok - Gerente de Gestão só com Gestão principal');

assert.equal((await one(
  'select public.signature_shares_scope($1,$2) as v',
  [U.liderFreios, U.membroEstrutura])).v, false);
assert.equal((await one(
  'select public.signature_shares_scope($1,$2) as v',
  [U.liderFreios, U.membroFreios])).v, true);
console.log('ok - assinaturas sem vínculo secundário comum');

const scope = async (action, subsystemId, area = 'projeto') =>
  (await asUser(U.liderFreios,
    `select public.scope_actor_in_scope(
       $1,$2,$3,null,null,null,null,null) as v`,
    [area, action, subsystemId])).rows[0].v;
assert.equal(await scope('editar', sub.estrutura), true);
assert.equal(await scope('aprovar', sub.estrutura), false);
assert.equal(await scope('excluir', sub.estrutura), false);
assert.equal(await scope('aprovar', sub.freios), true);
assert.equal(await scope('editar', sub.estrutura, 'membros'), false);
console.log('ok - cerca: participação no secundário, comando no principal');

await refuses(U.cap,
  'update public.subsystems set leader_id=$1 where id=$2',
  [U.liderFreios, sub.estrutura], /subsistema como principal/,
  'leader_id de secundário recusado');
await asUser(U.cap,
  'update public.subsystems set leader_id=$1 where id=$2',
  [U.liderFreios, sub.freios]);
console.log('ok - leader_id válido do principal aceito');

await refuses(U.gerenteFreios,
  `select public.assign_member_roles_subsystems(
     $1, array['lider_subsistema'], $2::uuid[], $3, null)`,
  [U.membroEstrutura, [sub.estrutura, sub.freios], sub.estrutura],
  /mesmo subsistema principal/,
  'Gerente não concede Líder por vínculo secundário comum');
await asUser(U.gerenteFreios,
  `select public.assign_member_roles_subsystems(
     $1, array['lider_subsistema'], $2::uuid[], $3, null)`,
  [U.membroFreios, [sub.freios], sub.freios]);
await asUser(U.gerenteFreios,
  `select public.assign_member_roles_subsystems(
     $1, array['membro'], $2::uuid[], $3, null)`,
  [U.membroFreios, [sub.freios], sub.freios]);
console.log('ok - Gerente concede e remove Líder no mesmo principal');

await refuses(U.cap,
  `select public.assign_member_roles_subsystems(
     $1, array['membro'], $2::uuid[], $3, null)`,
  [U.gerenteFreios, [sub.freios, sub.gestao], sub.freios],
  /sem gerente/,
  'último gerente do principal protegido, secundário não conta');

await refuses(U.cap, 'select public.set_nucleo_leader($1,$2)',
  [MKT, U.liderFreios], /Gestão como subsistema principal/,
  'nomear liderança de núcleo com principal técnico recusado');
await refuses(U.cap,
  'select public.set_nucleo_member($1,$2,true,true,true)',
  [U.liderFreios, MKT], /Gestão como subsistema principal/,
  'vínculo com liderança e principal técnico recusado');
await asUser(U.cap, 'select public.set_nucleo_leader($1,$2)',
  [MKT, U.membroGestao]);
console.log('ok - liderança de núcleo com Gestão principal aceita');

console.log('0081 provada em Postgres descartável.');
