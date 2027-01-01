// Prova da 0052 em Postgres descartável (PGlite WASM): temporadas
// como entidade oficial com período civil, unicidade de nome e
// período sem sobreposição, escrita só por RPC do comando ou do
// selo, fusão guiada de duplicadas com auditoria e nada apagado.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/temporadas-pg.mjs
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');

// Anos do cenário derivados do ano da execução (America/Bahia), nunca
// fixos: a baseline semeia 'Temporada <ano atual>' e, com anos fixos,
// a virada de ano fazia a semeada colidir com a sucessora do cenário.
// TEMPORADAS_PG_ANO simula o ano da execução para provar a suíte dos
// dois lados da virada sem esperar o calendário.
const anoSimulado = process.env.TEMPORADAS_PG_ANO;
const ANO = anoSimulado === undefined
  ? Number(new Intl.DateTimeFormat('en-US',
      { timeZone: 'America/Bahia', year: 'numeric' }).format(new Date()))
  : Number(anoSimulado);
assert.ok(Number.isInteger(ANO) && ANO >= 2000 && ANO <= 2100,
  `TEMPORADAS_PG_ANO inválido: ${anoSimulado}`);
const ANTERIOR = ANO - 1;
const ARQUIVADA = ANO - 4;
const FUTURA = ANO + 3;
console.log(`cenário de temporadas com ano da execução ${ANO}`);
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
const marker = '-- 0052_temporadas_entidade_oficial.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0051 aplicada');

const U = {
  capitania: '11111111-1111-4111-8111-111111111111',
  selo: '22222222-2222-4222-8222-222222222222',
  membro: '55555555-5555-4555-8555-555555555555',
};
const roleOf = { capitania: 'capitania', selo: 'membro', membro: 'membro' };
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
insert into public.system_admins (user_id, granted_by)
  values ('${U.selo}', '${U.capitania}');
`);

// Duplicadas legadas e vínculos antes da 0052: a migration não pode
// quebrar nem apagar nem mover nada sozinha.
const KEEP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const DUP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
await db.exec(`
update public.seasons set is_current = false;
-- Isola a temporada semeada pela baseline ('Temporada <ano atual>')
-- do cenário: nome e ano fora da faixa exercitada, período pendente.
-- Sem o isolamento, ela colidiria com a sucessora na virada de ano.
update public.seasons
   set name = 'Temporada semeada', year = ${ANO - 10};
insert into public.seasons (id, name, year, is_current) values
  ('${KEEP}', 'Temporada ${ANTERIOR}', ${ANTERIOR}, true),
  ('${DUP}', ' temporada  ${ANTERIOR} ', ${ANTERIOR}, false);
insert into public.prototypes (name, season_id, status)
  values ('Carro da duplicada', '${DUP}', 'Em construção');
select set_config('test.uid', '${U.capitania}', false);
update public.profiles set entry_season_id = '${DUP}'
 where id = '${U.membro}';
insert into public.budgets (season_id, category, planned_amount)
  values ('${DUP}', 'Teste', 100);
`);

const migration = readFileSync(
  `${root}/supabase/migrations/0052_temporadas_entidade_oficial.sql`,
  'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0052 aplicada duas vezes sobre duplicadas legadas');

async function asUser(id, sql) {
  await db.exec(
    `set role authenticated; select set_config('test.uid', '${id}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}

// Período nasce pendente, sem data inventada.
const pending = await db.query(
  `select count(*)::int as total from public.seasons
    where starts_at is null and ends_at is null and archived_at is null`);
assert.equal(pending.rows[0].total, 3); // duas de teste e a semeada
console.log('período pendente sem invenção conferido');

// Escrita direta revogada para authenticated.
await assert.rejects(asUser(U.capitania, `
  insert into public.seasons (name, year) values ('Direta', ${FUTURA})`),
/permission denied/);
await assert.rejects(asUser(U.capitania, `
  update public.seasons set name = 'Direta' where id = '${KEEP}'`),
/permission denied/);
await assert.rejects(asUser(U.capitania, `
  delete from public.seasons where id = '${DUP}'`),
/permission denied/);
console.log('escrita direta revogada conferida');

// Membro comum não gerencia; comando e selo gerenciam.
await assert.rejects(asUser(U.membro, `
  select public.save_season(null, 'Temporada ${ANO + 1}', ${ANO + 1},
    date '${ANO + 1}-01-01', date '${ANO + 1}-12-31', false)`),
/Sem permissão para gerenciar temporadas/);
await assert.rejects(asUser(U.membro, `
  select public.merge_seasons('${KEEP}', '${DUP}')`),
/Sem permissão para gerenciar temporadas/);

// Capitania preenche o período da que fica, cruzando o ano.
await asUser(U.capitania, `
  select public.save_season('${KEEP}', 'Temporada ${ANTERIOR}', ${ANTERIOR},
    date '${ANTERIOR}-08-01', date '${ANO}-07-31', false)`);
// Selo cria a sucessora planejada.
const created = await asUser(U.selo, `
  select (public.save_season(null, 'Temporada ${ANO}', ${ANO},
    date '${ANO}-08-01', date '${ANO + 1}-07-31', false)).id as id`);
assert.ok(created.rows[0].id);
console.log('comando e selo criam e editam, período cruzando o ano');

// Nome normalizado duplicado e período sobreposto recusados.
await assert.rejects(asUser(U.capitania, `
  select public.save_season(null, ' temporada   ${ANO} ', ${ANO + 2},
    null, null, false)`),
/Já existe/);
await assert.rejects(asUser(U.capitania, `
  select public.save_season(null, 'Sobreposta', ${ANO},
    date '${ANO}-07-31', date '${ANO}-12-31', false)`),
/sobrepõe/);
// Período incompleto, invertido e ano fora do período recusados.
await assert.rejects(asUser(U.capitania, `
  select public.save_season(null, 'Incompleta', ${FUTURA},
    date '${FUTURA}-01-01', null, false)`),
/início e fim|completo/);
await assert.rejects(asUser(U.capitania, `
  select public.save_season(null, 'Invertida', ${FUTURA},
    date '${FUTURA}-12-31', date '${FUTURA}-01-01', false)`),
/depois do fim|ordem/);
await assert.rejects(asUser(U.capitania, `
  select public.save_season(null, 'Ano fora', ${ANO + 8},
    date '${FUTURA}-01-01', date '${FUTURA}-12-31', false)`),
/ano de referência|dentro do período/);
console.log('unicidade, sobreposição e coerência conferidas');

// Fusão guiada: vínculos movem, duplicada arquiva, nada some.
const merged = await asUser(U.capitania, `
  select public.merge_seasons('${KEEP}', '${DUP}') as result`);
const result = merged.rows[0].result;
assert.equal(result.prototypes_moved, 1);
assert.equal(result.members_moved, 1);
assert.equal(result.budgets_moved, 1);
const after = await db.query(`
  select
    (select count(*)::int from public.seasons) as seasons_total,
    (select archived_at is not null from public.seasons
      where id = '${DUP}') as dup_archived,
    (select is_current from public.seasons where id = '${DUP}')
      as dup_current,
    (select count(*)::int from public.prototypes
      where season_id = '${KEEP}') as prototypes_kept,
    (select entry_season_id = '${KEEP}' from public.profiles
      where id = '${U.membro}') as member_kept,
    (select count(*)::int from public.budgets
      where season_id = '${KEEP}') as budgets_kept,
    (select count(*)::int from public.audit_logs
      where table_name = 'seasons' and action = 'fusao') as merge_audits`);
assert.equal(after.rows[0].seasons_total, 4);
assert.equal(after.rows[0].dup_archived, true);
assert.equal(after.rows[0].dup_current, false);
assert.equal(after.rows[0].prototypes_kept, 1);
assert.equal(after.rows[0].member_kept, true);
assert.equal(after.rows[0].budgets_kept, 1);
assert.equal(after.rows[0].merge_audits, 1);
console.log('fusão move vínculos, arquiva e audita sem apagar');

// Arquivada libera nome e período; desarquivar em conflito recusa.
await asUser(U.capitania, `
  select public.save_season(null, 'Temporada arquivada', ${ARQUIVADA},
    date '${ARQUIVADA}-01-01', date '${ARQUIVADA}-12-31', true)`);
await asUser(U.capitania, `
  select public.save_season(null, 'Temporada arquivada', ${ARQUIVADA},
    date '${ARQUIVADA}-01-01', date '${ARQUIVADA}-12-31', false)`);
const archivedRow = await db.query(`
  select id from public.seasons
   where name = 'Temporada arquivada' and archived_at is not null`);
await assert.rejects(asUser(U.capitania, `
  select public.save_season('${archivedRow.rows[0].id}',
    'Temporada arquivada', ${ARQUIVADA},
    date '${ARQUIVADA}-01-01', date '${ARQUIVADA}-12-31', false)`),
/Já existe|sobrepõe/);
console.log('arquivamento libera e desarquivar em conflito recusa');

// Auditoria de escrita registra criação e alteração.
const audits = await db.query(`
  select count(*)::int as total from public.audit_logs
   where table_name = 'seasons'`);
assert.ok(audits.rows[0].total >= 5);
console.log('auditoria de escrita conferida');
console.log('0052 provada em Postgres descartável.');
