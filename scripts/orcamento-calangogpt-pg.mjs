// Prova da 0050 em Postgres descartável (PGlite WASM): orçamento
// mensal global soma o uso de outra pessoa sem expor o registro
// dela, reserva atômica conta antes do gasto e a segunda reserva
// que estouraria é recusada, limite diário também, custo
// desconhecido bloqueia com orçamento, liberar devolve cota,
// expirada não conta e papel da API não lê reserva nem reserva uso.
// Concorrência real de duas conexões não é provada aqui: o PGlite
// deste harness é uma conexão só. O que se prova é a serialização
// lógica: reserva ativa já conta para a próxima, que é recusada.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/orcamento-calangogpt-pg.mjs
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
const marker = '-- 0050_orcamento_calangogpt_reserva_atomica.sql (anexada a baseline)';
assert.ok(baselineFull.includes(marker), 'baseline sem o anexo da 0050');
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0049 aplicada');

const migration = readFileSync(
  `${root}/supabase/migrations/0050_orcamento_calangogpt_reserva_atomica.sql`,
  'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0050 aplicada duas vezes (idempotente)');

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
for (const [id, name] of [[A, 'ana'], [B, 'bia']]) {
  await db.exec(`
    insert into auth.users (id, email) values ('${id}', '${name}@teste.local');
    insert into public.profiles (id, full_name, email, status)
      values ('${id}', '${name}', '${name}@teste.local', 'ativo')
      on conflict (id) do update set status = 'ativo';
    insert into public.user_roles (user_id, role_id)
      select '${id}', id from public.roles where slug = 'membro';
  `);
}

async function reserve(actor, cost, countDaily = true, route = 'chat') {
  const { rows } = await db.query(
    `select public.reserve_ai_provider_usage_server($1, $2, $3, $4) as r`,
    [actor, route, cost, countDaily]);
  return rows[0].r;
}
async function resolve(id, actor, outcome) {
  const { rows } = await db.query(
    `select public.resolve_ai_provider_reservation_server($1, $2, $3) as r`,
    [id, actor, outcome]);
  return rows[0].r;
}
async function statusAs(actor) {
  await db.exec(`set role authenticated;
    select set_config('test.uid', '${actor}', false);`);
  try {
    const { rows } = await db.query(
      'select public.cali_limits_status() as r');
    return rows[0].r;
  } finally {
    await db.exec('reset role;');
  }
}

// Orçamento global: uso gravado de B entra na soma de A.
await db.exec(`
  update public.ai_settings
    set daily_message_limit = 2, monthly_budget_usd = 10;
  insert into public.ai_usage_records (actor_id, mode, estimated_cost_usd)
    values ('${B}', 'provedor', 6);
  insert into public.ai_usage_records (actor_id, mode, estimated_cost_usd)
    values ('${A}', 'local', 0);
`);
let status = await statusAs(A);
assert.equal(Number(status.budget_spent_known_usd), 6,
  'orçamento global soma uso de outra pessoa');
assert.equal(Number(status.provider_used_today), 0,
  'uso local não conta no limite diário do provedor');
assert.ok(!JSON.stringify(status).includes(B),
  'status não expõe identidade de outra pessoa');
console.log('ok orçamento global em agregado, local sem cota');

// Reserva ativa conta: 6 gravados + 3 reservados; outra de 2 estoura.
const first = await reserve(A, 3);
assert.equal(first.ok, true);
const second = await reserve(B, 2);
assert.equal(second.ok, false);
assert.equal(second.reason, 'orcamento_mensal');
console.log('ok segunda reserva que estouraria é recusada');

// Limite diário atômico: A já tem 1 reserva ativa; teto 2.
const third = await reserve(A, 0.5);
assert.equal(third.ok, true);
const fourth = await reserve(A, 0.1);
assert.equal(fourth.ok, false);
assert.equal(fourth.reason, 'limite_diario');
console.log('ok limite diário conta reserva ativa');

// Liberar devolve cota diária e de orçamento.
assert.equal(await resolve(third.reservation_id, A, 'liberada'), true);
const fifth = await reserve(A, 0.5);
assert.equal(fifth.ok, true);
console.log('ok liberar reserva devolve cota');

// Concluir depois de gravar uso não duplica a contagem.
await db.exec(`insert into public.ai_usage_records
  (actor_id, mode, estimated_cost_usd) values ('${A}', 'provedor', 3);`);
await resolve(first.reservation_id, A, 'concluida');
status = await statusAs(A);
assert.equal(Number(status.budget_spent_known_usd), 9.5,
  '6 de B + 3 gravados de A + 0,5 reservado, sem duplicar');
console.log('ok concluir não duplica');

// Reserva sem custo estimável bloqueia com orçamento configurado.
const unknown = await reserve(B, null, true, 'embeddings');
assert.equal(unknown.ok, false);
assert.equal(unknown.reason, 'custo_desconhecido');
console.log('ok reserva sem custo bloqueia com orçamento');

// Uso gravado sem custo também bloqueia, mesmo cabendo no teto.
await resolve(fifth.reservation_id, A, 'liberada');
await db.exec(`insert into public.ai_usage_records
  (actor_id, mode, estimated_cost_usd) values ('${B}', 'provedor', null);`);
const blocked = await reserve(A, 0.1);
assert.equal(blocked.ok, false);
assert.equal(blocked.reason, 'custo_desconhecido');
status = await statusAs(A);
assert.equal(Number(status.budget_unknown_count), 1);
console.log('ok custo desconhecido gravado bloqueia e é declarado');

// Expirada não conta: remove o desconhecido, expira reserva velha.
await db.exec(`
  delete from public.ai_usage_records where estimated_cost_usd is null;
  insert into public.ai_provider_reservations
    (actor_id, route, reserved_cost_usd, count_daily, status, expires_at)
    values ('${A}', 'chat', 9, true, 'reservada', now() - interval '1 minute');
`);
const afterExpiry = await reserve(A, 0.5);
assert.equal(afterExpiry.ok, true, 'reserva expirada não conta');
await resolve(afterExpiry.reservation_id, A, 'liberada');
console.log('ok expirada não conta');

// Sem orçamento, reserva sem custo passa e status não expõe soma.
await db.exec('update public.ai_settings set monthly_budget_usd = null;');
const noBudget = await reserve(B, null, true, 'embeddings');
assert.equal(noBudget.ok, true);
await resolve(noBudget.reservation_id, B, 'concluida');
status = await statusAs(A);
assert.equal(status.budget_spent_known_usd, null,
  'sem teto mensal, soma global não é exposta');
console.log('ok sem orçamento, sem exposição desnecessária');

// Papel da API não lê reservas nem executa reserva/resolução.
await db.exec(`set role authenticated;
  select set_config('test.uid', '${A}', false);`);
await assert.rejects(
  db.query('select * from public.ai_provider_reservations'),
  /permission denied/);
await assert.rejects(
  db.query(`select public.reserve_ai_provider_usage_server(
    '${A}', 'chat', 1, true)`),
  /permission denied/);
await db.exec('reset role;');
console.log('ok authenticated sem acesso à reserva');

console.log('ORCAMENTO CALANGOGPT PG: tudo certo');
