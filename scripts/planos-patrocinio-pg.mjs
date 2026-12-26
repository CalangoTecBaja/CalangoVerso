// Prova da 0051 em Postgres descartável (PGlite WASM): quatro planos
// semeados sem valor inventado, vínculo com histórico, checklist
// herdado sem apagar contrapartida própria, valor esperado restrito
// e edição do plano só por quem gerencia patrocínios.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/planos-patrocinio-pg.mjs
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
const marker = '-- 0051_planos_patrocinio.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0050 aplicada');

const U = {
  capitania: '11111111-1111-4111-8111-111111111111',
  membro: '55555555-5555-4555-8555-555555555555',
  nucleo: '77777777-7777-4777-8777-777777777777',
};
const roleOf = {
  capitania: 'capitania', membro: 'membro', nucleo: 'membro',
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
await db.exec(`
insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader)
  select '${U.nucleo}', id, true, false from public.gestao_nucleos
   where slug = 'patrocinios-parcerias';
insert into public.sponsors (id, name, stage, status)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Empresa Teste',
          'fechado', 'ativo');
insert into public.sponsorship_contributions
  (sponsor_id, kind, description, status, counterparty_promised,
   counterparty_status)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'materiais',
          'Material teste', 'entregue', 'Contrapartida própria teste',
          'pendente');
`);

const migration = readFileSync(
  `${root}/supabase/migrations/0051_planos_patrocinio.sql`, 'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0051 aplicada duas vezes');

async function asUser(id, sql) {
  await db.exec(`set role authenticated; select set_config('test.uid', '${id}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}

const plans = await asUser(U.membro,
  `select slug, contribution_description from public.sponsorship_plans
    order by sort_order`);
assert.deepEqual(plans.rows.map((r) => r.slug),
  ['bronze', 'prata', 'ouro', 'diamante']);
assert.ok(plans.rows.every((r) => r.contribution_description === null));
console.log('quatro planos semeados sem valor inventado');

// Núcleo edita o plano Ouro com nível, valor esperado e contrapartidas.
const ouro = await db.query(
  "select id from public.sponsorship_plans where slug = 'ouro'");
const ouroId = ouro.rows[0].id;
await asUser(U.nucleo, `
  select public.save_sponsorship_plan(
    '${ouroId}', 'Ouro', '#D4AF37', 'Nível alto de teste', 9000,
    array['Logo em destaque', 'Post de agradecimento'], false)`);
const prata = await db.query(
  "select id from public.sponsorship_plans where slug = 'prata'");
await asUser(U.capitania, `
  select public.save_sponsorship_plan(
    '${prata.rows[0].id}', 'Prata', '#9CA3AF', 'Nível médio de teste',
    null, array['Logo no carro'], false)`);

// Valor esperado: membro comum não lê, Capitania lê.
const hidden = await asUser(U.membro,
  'select count(*)::int as total from public.sponsorship_plan_amounts');
assert.equal(hidden.rows[0].total, 0);
const visible = await asUser(U.capitania,
  'select expected_amount from public.sponsorship_plan_amounts');
assert.equal(Number(visible.rows[0].expected_amount), 9000);
await assert.rejects(
  asUser(U.membro, `
    select public.save_sponsorship_plan(
      '${ouroId}', 'Ouro', '#000000', 'Tentativa', 1, array[]::text[],
      false)`),
  /Sem permissão para gerenciar planos/);
console.log('valor esperado restrito e edição cercada conferidos');

// Vínculo ao Ouro herda checklist e grava histórico; contrapartida
// própria da contribuição fica intacta.
await asUser(U.capitania, `
  update public.sponsors set plan_id = '${ouroId}'
   where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'`);
let checklist = await asUser(U.membro, `
  select title, status from public.sponsor_plan_counterparties
   order by title`);
assert.deepEqual(checklist.rows.map((r) => [r.title, r.status]), [
  ['Logo em destaque', 'pendente'],
  ['Post de agradecimento', 'pendente'],
]);
const own = await db.query(`
  select counterparty_promised, counterparty_status
    from public.sponsorship_contributions`);
assert.equal(own.rows[0].counterparty_promised,
  'Contrapartida própria teste');
assert.equal(own.rows[0].counterparty_status, 'pendente');

// Marca uma entregue, troca para Prata: soma a nova, preserva estado.
await asUser(U.nucleo, `
  update public.sponsor_plan_counterparties
     set status = 'entregue', delivered_at = current_date
   where title = 'Logo em destaque'`);
await asUser(U.capitania, `
  update public.sponsors set plan_id = '${prata.rows[0].id}'
   where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'`);
checklist = await asUser(U.membro, `
  select title, status from public.sponsor_plan_counterparties
   order by title`);
assert.deepEqual(checklist.rows.map((r) => [r.title, r.status]), [
  ['Logo em destaque', 'entregue'],
  ['Logo no carro', 'pendente'],
  ['Post de agradecimento', 'pendente'],
]);
const history = await asUser(U.membro, `
  select count(*)::int as total from public.sponsor_plan_history`);
assert.equal(history.rows[0].total, 2);

// Contrapartida nova no plano vigente entra no checklist de quem aderiu.
await asUser(U.capitania, `
  select public.save_sponsorship_plan(
    '${prata.rows[0].id}', 'Prata', '#9CA3AF', 'Nível médio de teste',
    null, array['Logo no carro', 'Visita técnica'], false)`);
checklist = await asUser(U.membro, `
  select count(*)::int as total from public.sponsor_plan_counterparties`);
assert.equal(checklist.rows[0].total, 4);
console.log('vínculo, histórico e checklist herdado conferidos');
console.log('0051 provada em Postgres descartável.');
