// Prova da 0047 em Postgres descartável (PGlite WASM): membro comum
// não lê lançamento e lê agregado, liderança do núcleo Financeiro lê
// tudo, Gerente de Gestão e Orientador não leem lançamento, meta só
// muda com acesso completo e grava histórico.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/financeiro-restrito-pg.mjs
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
const marker = '-- 0047_financeiro_restrito_dashboard.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0046 aplicada');

const U = {
  capitania: '11111111-1111-4111-8111-111111111111',
  vice: '22222222-2222-4222-8222-222222222222',
  gerente: '33333333-3333-4333-8333-333333333333',
  lider: '44444444-4444-4444-8444-444444444444',
  membro: '55555555-5555-4555-8555-555555555555',
  orientador: '66666666-6666-4666-8666-666666666666',
  nucleoMembro: '77777777-7777-4777-8777-777777777777',
};
const roleOf = {
  capitania: 'capitania', vice: 'vice-capitania', gerente: 'gerente',
  lider: 'lider_subsistema', membro: 'membro', orientador: 'orientador',
  nucleoMembro: 'membro',
};
for (const [key, id] of Object.entries(U)) {
  await db.exec(`
    insert into auth.users (id, email) values ('${id}', '${key}@teste.local');
    insert into public.profiles (id, full_name, email, status)
      values ('${id}', '${key}', '${key}@teste.local', 'ativo')
      on conflict (id) do update set status = 'ativo';
    insert into public.user_roles (user_id, role_id)
      select '${id}', id from public.roles where slug = '${roleOf[key]}';
  `);
}
// Gerente e membro comum dentro do núcleo Financeiro, liderança só do líder.
await db.exec(`
insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader)
  select '${U.gerente}', id, true, false from public.gestao_nucleos
   where slug = 'financeiro-compras-logistica';
insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader)
  select '${U.nucleoMembro}', id, true, false from public.gestao_nucleos
   where slug = 'financeiro-compras-logistica';
insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader)
  select '${U.lider}', id, true, true from public.gestao_nucleos
   where slug = 'financeiro-compras-logistica';
insert into public.financial_transactions
  (description, category, type, amount, status, paid_at, subsystem_id)
  values ('Receita secreta', 'Patrocínio', 'receita', 5000, 'realizado',
          date_trunc('month', now()) + interval '5 days', null);
insert into public.financial_transactions
  (description, category, type, amount, status, due_at)
  values ('Conta secreta', 'Outros', 'despesa', 900, 'previsto',
          now() + interval '10 days');
`);

const migration = readFileSync(
  `${root}/supabase/migrations/0047_financeiro_restrito_dashboard.sql`, 'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0047 aplicada duas vezes');

async function asUser(id, sql) {
  await db.exec(`set role authenticated; select set_config('test.uid', '${id}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}

for (const key of ['capitania', 'vice', 'lider']) {
  const rows = await asUser(U[key],
    'select count(*)::int as total from public.financial_transactions');
  assert.equal(rows.rows[0].total, 2, `${key} lê lançamentos`);
}
for (const key of ['gerente', 'membro', 'orientador', 'nucleoMembro']) {
  const rows = await asUser(U[key],
    'select count(*)::int as total from public.financial_transactions');
  assert.equal(rows.rows[0].total, 0, `${key} não lê lançamento`);
  const dash = await asUser(U[key],
    'select public.finance_dashboard() as dashboard');
  const dashboard = dash.rows[0].dashboard;
  assert.equal(dashboard.full_access, false);
  assert.equal(Number(dashboard.balance), 5000);
  assert.equal(Number(dashboard.payables.total), 900);
  assert.ok(!JSON.stringify(dashboard).includes('secreta'));
}
console.log('RLS e agregado por cargo conferidos');

await assert.rejects(
  asUser(U.membro,
    "select public.set_finance_goal(date_trunc('month', now())::date, 8000)"),
  /Meta de captação só muda/);
await asUser(U.lider,
  "select public.set_finance_goal(date_trunc('month', now())::date, 8000)");
await asUser(U.capitania,
  "select public.set_finance_goal(date_trunc('month', now())::date, 10000)");
const history = await asUser(U.vice,
  'select count(*)::int as total from public.finance_goal_history');
assert.equal(history.rows[0].total, 2);
const goalHidden = await asUser(U.membro,
  'select count(*)::int as total from public.finance_goals');
assert.equal(goalHidden.rows[0].total, 0);
const dash = await asUser(U.membro,
  'select public.finance_dashboard() as dashboard');
assert.equal(Number(dash.rows[0].dashboard.goal.amount), 10000);
assert.equal(Number(dash.rows[0].dashboard.goal.captured), 5000);
console.log('meta com histórico e leitura agregada conferidas');
console.log('0047 provada em Postgres descartável.');
