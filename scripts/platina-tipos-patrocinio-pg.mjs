// Prova da 0057 em Postgres descartável (PGlite WASM): Platina entre
// Ouro e Diamante, tipos de patrocínio da empresa com seleção
// múltipla migrados das contribuições existentes sem apagar vínculo
// nem lançamento, normalização no banco, tipo inválido recusado e
// contribuição nova somando o tipo correspondente.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/platina-tipos-patrocinio-pg.mjs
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
const marker = '-- 0057_platina_tipos_patrocinio.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0056 aplicada');

const U = {
  capitania: ['11111111-1111-4111-8111-111111111111', 'capitania'],
  membro: ['55555555-5555-4555-8555-555555555555', 'membro'],
};
for (const [key, [id, role]] of Object.entries(U)) {
  await db.exec(`
    insert into auth.users (id, email) values ('${id}', '${key}@teste.local');
    insert into public.profiles (id, full_name, email, status)
      values ('${id}', '${key}', '${key}@teste.local', 'ativo')
      on conflict (id) do update set status = 'ativo';
    insert into public.user_roles (user_id, role_id)
      select '${id}', id from public.roles where slug = '${role}';
  `);
}

// Empresa existente no Ouro, com contribuições de vários tipos e
// verba já projetada: a 0057 não pode apagar nem duplicar nada.
const sponsorId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
await db.exec(`
insert into public.sponsors (id, name, stage, status, plan_id)
  select '${sponsorId}', 'Empresa Teste', 'fechado', 'ativo', id
    from public.sponsorship_plans where slug = 'ouro';
insert into public.sponsorship_contributions
  (id, sponsor_id, kind, description, status)
  values
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '${sponsorId}',
     'financeiro', 'Verba teste', 'entregue'),
    (gen_random_uuid(), '${sponsorId}', 'materiais',
     'Material teste', 'entregue'),
    (gen_random_uuid(), '${sponsorId}', 'licencas',
     'Licença teste', 'confirmado'),
    (gen_random_uuid(), '${sponsorId}', 'mentoria',
     'Mentoria cancelada', 'cancelado'),
    (gen_random_uuid(), '${sponsorId}', 'outro',
     'Apoio outro teste', 'entregue');
insert into public.sponsorship_financial_amounts (contribution_id, amount)
  values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 5000);
insert into public.financial_transactions
  (description, category, type, amount, status, sponsor_id,
   sponsorship_contribution_id)
  values ('Patrocínio de Empresa Teste', 'Patrocínio', 'receita',
          5000, 'realizado', '${sponsorId}',
          'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
`);

const migration = readFileSync(
  `${root}/supabase/migrations/0057_platina_tipos_patrocinio.sql`, 'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0057 aplicada duas vezes');

async function asUser(id, sql) {
  await db.exec(
    `set role authenticated; select set_config('test.uid', '${id}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}

const plans = await asUser(U.membro[0],
  `select slug, sort_order, contribution_description
     from public.sponsorship_plans order by sort_order`);
assert.deepEqual(plans.rows.map((r) => [r.slug, r.sort_order]), [
  ['bronze', 1], ['prata', 2], ['ouro', 3], ['platina', 4],
  ['diamante', 5],
]);
assert.equal(
  plans.rows.find((r) => r.slug === 'platina')
    .contribution_description, null);
console.log('Platina entre Ouro e Diamante, sem nível inventado');

const migrated = await asUser(U.membro[0],
  `select sponsorship_types from public.sponsors
    where id = '${sponsorId}'`);
assert.deepEqual(migrated.rows[0].sponsorship_types,
  ['dinheiro', 'pecas', 'licenca_software']);
const preserved = await db.query(`
  select
    (select count(*)::int from public.sponsorship_contributions
      where sponsor_id = '${sponsorId}') as contributions,
    (select count(*)::int from public.financial_transactions
      where sponsorship_contribution_id is not null) as transactions,
    (select slug from public.sponsorship_plans p
       join public.sponsors s on s.plan_id = p.id
      where s.id = '${sponsorId}') as plan`);
assert.deepEqual(preserved.rows[0],
  { contributions: 5, transactions: 1, plan: 'ouro' });
console.log('tipos migrados sem perder vínculo nem lançamento');

// Seleção múltipla manual normaliza ordem e duplicidade no banco.
await asUser(U.capitania[0], `
  update public.sponsors
     set sponsorship_types = array[
       'treinamentos', 'dinheiro', 'dinheiro', 'desconto_servicos']
   where id = '${sponsorId}'`);
const manual = await asUser(U.membro[0],
  `select sponsorship_types from public.sponsors
    where id = '${sponsorId}'`);
assert.deepEqual(manual.rows[0].sponsorship_types,
  ['dinheiro', 'desconto_servicos', 'treinamentos']);
await assert.rejects(
  asUser(U.capitania[0], `
    update public.sponsors
       set sponsorship_types = array['vale_refeicao']
     where id = '${sponsorId}'`),
  /Tipo de patrocínio inválido/);
console.log('seleção múltipla normalizada e inválido recusado');

// Contribuição nova soma o tipo correspondente, sem remover manual
// e sem criar lançamento para tipo não financeiro.
await asUser(U.capitania[0], `
  select public.save_sponsorship_contribution(
    null, '${sponsorId}', 'equipamentos', 'Ferramenta teste',
    null, null, 'confirmado', null, null, null, null,
    'nao_aplica', null, null)`);
const synced = await asUser(U.membro[0],
  `select sponsorship_types from public.sponsors
    where id = '${sponsorId}'`);
assert.deepEqual(synced.rows[0].sponsorship_types,
  ['dinheiro', 'ferramentas', 'desconto_servicos', 'treinamentos']);
const txCount = await db.query(
  `select count(*)::int as total from public.financial_transactions
    where sponsorship_contribution_id is not null`);
assert.equal(txCount.rows[0].total, 1);

// Vincular à Platina usa o mesmo histórico e checklist dos planos.
const platina = await db.query(
  "select id from public.sponsorship_plans where slug = 'platina'");
await asUser(U.capitania[0], `
  select public.save_sponsorship_plan(
    '${platina.rows[0].id}', 'Platina', '#B8C9D9', 'Nível teste',
    null, array['Logo em destaque'], false)`);
await asUser(U.capitania[0], `
  update public.sponsors set plan_id = '${platina.rows[0].id}'
   where id = '${sponsorId}'`);
const checklist = await asUser(U.membro[0],
  `select title, status from public.sponsor_plan_counterparties
    where sponsor_id = '${sponsorId}'`);
assert.deepEqual(checklist.rows.map((r) => [r.title, r.status]),
  [['Logo em destaque', 'pendente']]);
console.log('contribuição soma tipo e Platina herda checklist');
console.log('0057 provada em Postgres descartável.');
