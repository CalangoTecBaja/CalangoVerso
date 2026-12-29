// Prova da 0070 em Postgres descartável (PGlite WASM): acumulado
// por subsistema com exatamente 12 posições e última igual ao
// total mesmo com lançamento em vários meses, e contas previstas
// sem vencimento separadas no agregado.
// Requer @electric-sql/pglite fora das dependências do projeto.
// Rode com: node scripts/auditoria-0070-pg.mjs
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

const baseline = readFileSync(
  `${root}/supabase/baseline/0000_baseline.sql`, 'utf8')
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
// Idempotência: rodar a 0070 de novo não quebra nem muda o fato.
const migration = readFileSync(
  `${root}/supabase/migrations/0070_financeiro_acumulado_contas_sem_vencimento.sql`,
  'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('baseline com 0070 aplicada duas vezes');

const uid = '11111111-1111-4111-8111-111111111111';
await db.exec(`
insert into auth.users (id, email) values ('${uid}', 'cap@teste.local');
insert into public.profiles (id, full_name, email, status)
  values ('${uid}', 'cap', 'cap@teste.local', 'ativo')
  on conflict (id) do update set status = 'ativo';
insert into public.user_roles (user_id, role_id)
  select '${uid}', id from public.roles where slug = 'capitania';
-- Sem subsistema, três meses: o caso da auditoria (total 343).
insert into public.financial_transactions
  (description, category, type, amount, status, paid_at, subsystem_id)
  values
  ('a', 'Outros', 'despesa', 100, 'realizado',
   date_trunc('year', now()) + interval '2 months 9 days', null),
  ('b', 'Outros', 'despesa', 100, 'realizado',
   date_trunc('year', now()) + interval '6 months 9 days', null),
  ('c', 'Outros', 'despesa', 143, 'realizado',
   date_trunc('year', now()) + interval '10 months 9 days', null),
  ('d', 'Outros', 'arrecadacao', 50, 'realizado',
   date_trunc('year', now()) + interval '1 month 9 days', null),
  ('e', 'Outros', 'arrecadacao', 70, 'realizado',
   date_trunc('year', now()) + interval '8 months 9 days', null);
-- Previstas: duas sem vencimento, uma vencida, uma futura.
insert into public.financial_transactions
  (description, category, type, amount, status, due_at)
  values
  ('sem vencimento 1', 'Outros', 'despesa', 300, 'previsto', null),
  ('sem vencimento 2', 'Outros', 'despesa', 200, 'previsto', null),
  ('vencida', 'Outros', 'despesa', 90, 'previsto', now() - interval '5 days'),
  ('futura', 'Outros', 'despesa', 80, 'previsto', now() + interval '10 days');
select set_config('test.uid', '${uid}', false);
`);

const { rows } = await db.query(
  'select public.finance_dashboard(extract(year from now())::integer) as dash');
const dash = rows[0].dash;
const spending = dash.subsystem_spending.find(
  (row) => row.subsystem_name === 'Sem subsistema');
assert.ok(spending, 'linha Sem subsistema existe');
assert.equal(spending.cumulative_by_month.length, 12,
  'acumulado tem exatamente 12 posições');
assert.equal(Number(spending.total), 343, 'total fecha em 343');
assert.equal(Number(spending.cumulative_by_month[11]), 343,
  'acumulado até dezembro igual ao total');
assert.equal(Number(spending.cumulative_by_month[2]), 100,
  'acumulado de março só com o primeiro lançamento');
const fundraising = dash.subsystem_fundraising.find(
  (row) => row.subsystem_name === 'Sem subsistema');
assert.equal(fundraising.cumulative_by_month.length, 12,
  'arrecadação acumulada tem 12 posições');
assert.equal(Number(fundraising.cumulative_by_month[11]), 120,
  'arrecadação acumulada fecha no total');
assert.equal(Number(dash.payables.no_due_count), 2,
  'duas contas sem vencimento');
assert.equal(Number(dash.payables.no_due_total), 500,
  'total sem vencimento separado');
assert.equal(Number(dash.payables.total), 670,
  'total em aberto inclui sem vencimento');
assert.equal(Number(dash.payables.overdue_count), 1,
  'vencida continua só a vencida');
console.log('auditoria 0070 pg: 10 verificações verdes');
