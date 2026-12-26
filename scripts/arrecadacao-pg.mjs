// Prova da 0053 em Postgres descartável (PGlite WASM): arrecadação
// como tipo próprio, meta mensal só com arrecadação realizada,
// saldo e totais separados por tipo, agregado por subsistema e ano,
// distinção de patrocínio imposta no banco e membro comum só com
// agregado, sem lançamento individual.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/arrecadacao-pg.mjs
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
const marker = '-- 0053_arrecadacao_financeiro.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0052 aplicada');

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

// Antes da 0053 o tipo novo é recusado pela constraint antiga.
await assert.rejects(
  db.exec(`insert into public.financial_transactions
    (description, category, type, amount, status)
    values ('Ação secreta', 'Arrecadação', 'arrecadacao', 100,
            'realizado')`),
  /financial_transactions_type_check/);
console.log('antes da 0053, arrecadação é recusada');

const migration = readFileSync(
  `${root}/supabase/migrations/0053_arrecadacao_financeiro.sql`, 'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0053 aplicada duas vezes');

await db.exec(`
insert into public.finance_goals (month, amount)
values (date_trunc('month',
  (now() at time zone 'America/Bahia')::date)::date, 2000);
insert into public.financial_transactions
  (description, category, type, amount, status, paid_at)
  values ('Patrocínio secreto do mês', 'Patrocínio', 'receita', 5000,
          'realizado', now());
insert into public.financial_transactions
  (description, category, type, amount, status, paid_at, subsystem_id)
  select 'Ação secreta do mês', 'Arrecadação', 'arrecadacao', 1250,
         'realizado', now(), id
    from public.subsystems where slug = 'gestao';
insert into public.financial_transactions
  (description, category, type, amount, status, paid_at, subsystem_id)
  select 'Ação secreta antiga', 'Arrecadação', 'arrecadacao', 300,
         'realizado',
         ((now() at time zone 'America/Bahia')::date
           - interval '1 year')::timestamptz, id
    from public.subsystems where slug = 'gestao';
insert into public.financial_transactions
  (description, category, type, amount, status, due_at)
  values ('Ação secreta prevista', 'Arrecadação', 'arrecadacao', 800,
          'previsto', now() + interval '10 days');
insert into public.financial_transactions
  (description, category, type, amount, status, paid_at)
  values ('Despesa secreta', 'Outros', 'despesa', 640,
          'realizado', now());
`);

// Distinção imposta: arrecadação não usa categoria de patrocínio
// nem vínculo de patrocinador.
await assert.rejects(
  db.exec(`insert into public.financial_transactions
    (description, category, type, amount, status)
    values ('Confusão', 'Patrocínio', 'arrecadacao', 100, 'realizado')`),
  /arrecadacao_sem_vinculo/);
await assert.rejects(
  db.exec(`insert into public.financial_transactions
    (description, category, type, amount, status, sponsor_id)
    select 'Confusão', 'Arrecadação', 'arrecadacao', 100, 'realizado',
           gen_random_uuid()`),
  /arrecadacao_sem_vinculo|foreign key/i);
console.log('arrecadação separada de patrocínio no banco');

async function asUser(id, sql) {
  await db.exec(`set role authenticated; select set_config('test.uid', '${id}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}

const year = new Date().getFullYear();
const dash = await asUser(U.membro,
  `select public.finance_dashboard(${year}) as dashboard`);
const dashboard = dash.rows[0].dashboard;
assert.equal(dashboard.full_access, false);
// Saldo: receita 5000 + arrecadação 1250 + 300 - despesa 640.
assert.equal(Number(dashboard.balance), 5910);
// Meta só com arrecadação realizada do mês: patrocínio fora.
assert.equal(Number(dashboard.goal.captured), 1250);
assert.equal(Number(dashboard.goal.progress), 0.625);
assert.equal(Number(dashboard.totals.receitas_realizadas), 5000);
assert.equal(Number(dashboard.totals.arrecadacoes_realizadas), 1550);
assert.equal(Number(dashboard.totals.despesas_realizadas), 640);
assert.equal(
  Number(dashboard.totals.receitas_realizadas)
    + Number(dashboard.totals.arrecadacoes_realizadas)
    - Number(dashboard.totals.despesas_realizadas),
  Number(dashboard.balance));
assert.equal(Number(dashboard.totals.previstos_arrecadacoes), 800);
assert.equal(Number(dashboard.totals.previstos_net), 800);
// Agregado por subsistema no ano corrente, sem o ano anterior.
assert.equal(Number(dashboard.subsystem_fundraising_total), 1250);
assert.equal(dashboard.subsystem_fundraising.length, 1);
assert.equal(dashboard.subsystem_fundraising[0].subsystem_name, 'Gestão');
assert.equal(Number(dashboard.subsystem_fundraising[0].total), 1250);
// Total de gastos por subsistema soma os meses uma vez só.
assert.equal(Number(dashboard.subsystem_spending_total), 640);
assert.ok(!JSON.stringify(dashboard).includes('secreta'));
console.log('agregado com arrecadação conferido para membro comum');

const rows = await asUser(U.membro,
  'select count(*)::int as total from public.financial_transactions');
assert.equal(rows.rows[0].total, 0, 'membro comum não lê lançamento');
const capRows = await asUser(U.capitania,
  'select count(*)::int as total from public.financial_transactions');
assert.equal(capRows.rows[0].total, 5, 'Capitania lê lançamentos');
console.log('permissão do Financeiro intacta');
console.log('0053 provada em Postgres descartável.');
