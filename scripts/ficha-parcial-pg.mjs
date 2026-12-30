// Prova da 0075 em Postgres descartavel (PGlite WASM): ficha
// alheia parcial por administrador. Selo sem cargo de comando
// grava campo a campo sem ler sensivel, campo nao enviado nao e
// tocado, formato errado e recusado, emergencia e alergia
// parciais salvam, auditoria guarda autor e nomes dos campos sem
// valor, e a completude continua pendente ate a pessoa completar.
// Requer @electric-sql/pglite fora das dependencias do projeto.
// Rode com: node scripts/ficha-parcial-pg.mjs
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
const marker = '-- 0075_ficha_parcial_administrador.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline ate 0074 aplicada');

const U = {
  selo: ['77777777-7777-4777-8777-777777777777', 'membro'],
  membro: ['44444444-4444-4444-8444-444444444444', 'membro'],
  comum: ['55555555-5555-4555-8555-555555555555', 'membro'],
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
await db.exec(
  `insert into public.system_admins (user_id) values ('${U.selo[0]}')`);
// Ficha da pessoa ja tem CPF gravado: parcial nao pode apaga-lo.
await db.exec(`
  insert into public.member_personal_data (member_id, cpf)
  values ('${U.membro[0]}', '52998224725');`);

const migration = readFileSync(
  `${root}/supabase/migrations/0075_ficha_parcial_administrador.sql`,
  'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0075 aplicada duas vezes');

async function asUser(id, sql) {
  await db.exec(
    `set role authenticated; select set_config('test.uid', '${id}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}
async function fails(id, sql, pattern) {
  await assert.rejects(() => asUser(id, sql), pattern);
}

// Selo grava parcial: curso, telefone, sangue, alergia sem
// descricao e emergencia so com nome. CPF gravado fica intacto.
const saved = await asUser(U.selo[0], `
  select public.admin_save_member_record_partial(
    '${U.membro[0]}',
    '{"course":"Engenharia Mecânica","phone":"+5571999990000",
      "blood_type":"O+","allergy_status":"possui",
      "emergency_name":"Mae Teste"}'::jsonb) as r`);
assert.ok(!JSON.stringify(saved.rows).includes('52998224725'),
  'RPC nao devolve valor sensivel');
let rows = (await db.query(`
  select pd.cpf, pd.phone, hd.blood_type, hd.allergy_status,
         hd.allergy_description, ec.name, ec.phone as ec_phone,
         ec.relationship, p.course
    from public.profiles p
    left join public.member_personal_data pd on pd.member_id = p.id
    left join public.member_health_data hd on hd.member_id = p.id
    left join public.member_emergency_contacts ec
      on ec.member_id = p.id and ec.is_primary
   where p.id = '${U.membro[0]}'`)).rows;
assert.equal(rows[0].cpf, '52998224725', 'campo nao enviado intacto');
assert.equal(rows[0].phone, '+5571999990000');
assert.equal(rows[0].allergy_status, 'possui');
assert.equal(rows[0].allergy_description, null);
assert.equal(rows[0].name, 'Mae Teste');
assert.equal(rows[0].ec_phone, null, 'emergencia parcial salva');
assert.equal(rows[0].course, 'Engenharia Mecânica');
console.log('parcial gravado sem tocar no que nao foi enviado');

// Auditoria: autor e nomes dos campos, sem valor.
rows = (await db.query(`
  select category, changed_fields
    from public.sensitive_data_access_logs
   where actor_id = '${U.selo[0]}'
     and target_member_id = '${U.membro[0]}'
   order by category`)).rows;
assert.ok(rows.length >= 3, 'log por categoria');
assert.ok(rows.every((r) => Array.isArray(r.changed_fields)
  && r.changed_fields.length > 0), 'campos nomeados no log');
assert.ok(!JSON.stringify(rows).includes('Mae Teste'),
  'valor sensivel fora do log');
console.log('auditoria com autor e campos, sem valor');

// Selo sozinho continua sem leitura sensivel.
await fails(U.selo[0], `
  select public.get_member_sensitive(
    '${U.membro[0]}', 'saude', 'teste')`, /Sem permissão/);
console.log('selo sem leitura sensivel nova');

// Quem nao e administrador nao grava; nem o selo na propria ficha.
await fails(U.comum[0], `
  select public.admin_save_member_record_partial(
    '${U.membro[0]}', '{"phone":"+5571888880000"}'::jsonb)`,
  /Só administrador/);
await fails(U.selo[0], `
  select public.admin_save_member_record_partial(
    '${U.selo[0]}', '{"phone":"+5571888880000"}'::jsonb)`,
  /outra pessoa/);
// Formato errado continua recusado, mesmo parcial.
await fails(U.selo[0], `
  select public.admin_save_member_record_partial(
    '${U.membro[0]}', '{"cpf":"11111111111"}'::jsonb)`,
  /CPF inválido/);
await fails(U.selo[0], `
  select public.admin_save_member_record_partial(
    '${U.membro[0]}', '{"emergency_phone":"123"}'::jsonb)`,
  /Telefone de emergência inválido/);
console.log('recusas: sem selo, propria ficha e formato');

// Completude: emergencia parcial e alergia sem descricao seguem
// pendentes para a pessoa completar.
rows = (await asUser(U.membro[0], `
  select missing_categories from public.member_directory_completeness
   where member_id = '${U.membro[0]}'`)).rows;
assert.ok(rows[0].missing_categories.includes('contato de emergência'));
assert.ok(rows[0].missing_categories.includes('saúde'));
console.log('pendencia continua visivel para a pessoa');

console.log('0075 provada em Postgres descartavel.');
