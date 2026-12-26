// Prova da 0049 em Postgres descartável (PGlite WASM): agregado com
// anos e totais somados no servidor, membro comum lê só agregado sem
// lançamento individual, saldo do detalhe igual ao saldo do
// dashboard e índices da paginação criados.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/verdade-numeros-pg.mjs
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
const marker = '-- 0049_verdade_dos_numeros.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0048 aplicada');

const U = {
  capitania: '11111111-1111-4111-8111-111111111111',
  membro: '55555555-5555-4555-8555-555555555555',
};
for (const [key, id] of Object.entries(U)) {
  await db.exec(`
    insert into auth.users (id, email) values ('${id}', '${key}@teste.local');
    insert into public.profiles (id, full_name, email, status)
      values ('${id}', '${key}', '${key}@teste.local', 'ativo')
      on conflict (id) do update set status = 'ativo';
    insert into public.user_roles (user_id, role_id)
      select '${id}', id from public.roles
       where slug = '${key === 'capitania' ? 'capitania' : 'membro'}';
  `);
}
await db.exec(`
insert into public.financial_transactions
  (description, category, type, amount, status, paid_at)
  values ('Receita secreta antiga', 'Patrocínio', 'receita', 5000,
          'realizado', '2025-06-10T12:00:00-03:00');
insert into public.financial_transactions
  (description, category, type, amount, status, paid_at)
  values ('Despesa secreta', 'Outros', 'despesa', 640,
          'realizado', '2026-12-22T12:00:00-03:00');
insert into public.financial_transactions
  (description, category, type, amount, status, due_at)
  values ('Receita prevista secreta', 'Patrocínio', 'receita', 900,
          'previsto', '2027-01-05T12:00:00-03:00');
insert into public.financial_transactions
  (description, category, type, amount, status, due_at)
  values ('Conta secreta', 'Outros', 'despesa', 200,
          'previsto', '2027-01-20T12:00:00-03:00');
`);

const migration = readFileSync(
  `${root}/supabase/migrations/0049_verdade_dos_numeros.sql`, 'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0049 aplicada duas vezes');

async function asUser(id, sql) {
  await db.exec(`set role authenticated; select set_config('test.uid', '${id}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}

const dash = await asUser(U.membro,
  'select public.finance_dashboard(2026) as dashboard');
const dashboard = dash.rows[0].dashboard;
assert.equal(dashboard.full_access, false);
assert.equal(Number(dashboard.balance), 4360);
assert.deepEqual(dashboard.years, [2027, 2026, 2025]);
assert.equal(Number(dashboard.totals.receitas_realizadas), 5000);
assert.equal(Number(dashboard.totals.despesas_realizadas), 640);
assert.equal(
  Number(dashboard.totals.receitas_realizadas)
    - Number(dashboard.totals.despesas_realizadas),
  Number(dashboard.balance));
assert.equal(Number(dashboard.totals.previstos_count), 2);
assert.equal(Number(dashboard.totals.previstos_net), 700);
assert.equal(Number(dashboard.totals.lancamentos_count), 4);
assert.ok(!JSON.stringify(dashboard).includes('secreta'));
console.log('agregado com anos e totais conferido para membro comum');

const rows = await asUser(U.membro,
  'select count(*)::int as total from public.financial_transactions');
assert.equal(rows.rows[0].total, 0, 'membro comum não lê lançamento');
const capRows = await asUser(U.capitania,
  'select count(*)::int as total from public.financial_transactions');
assert.equal(capRows.rows[0].total, 4, 'Capitania lê lançamentos');

await assert.rejects(
  asUser('99999999-9999-4999-8999-999999999999',
    'select public.finance_dashboard() as dashboard'),
  /só para pessoa ativa/);
console.log('permissão do agregado intacta');

const indexes = await db.query(`
  select indexname from pg_indexes
   where schemaname = 'public'
     and indexname in (
       'tasks_created_id_idx',
       'financial_transactions_created_id_idx',
       'ai_messages_created_id_idx',
       'competition_participants_created_id_idx')
   order by indexname`);
assert.equal(indexes.rows.length, 4);
console.log('índices da paginação criados');
console.log('0049 provada em Postgres descartável.');
