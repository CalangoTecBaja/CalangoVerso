// Prova da 0048 em Postgres descartável (PGlite WASM): select direto
// sensível negado para todos os cargos, leitura só pela RPC auditada
// respeitando a matriz, exportação institucional da Vice liberada e
// sensível negada, diretório sem e-mail de login, legado de sponsors
// anulado e duplicidade de importação sem vazar cadastro.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/leitura-sensivel-pg.mjs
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
const marker = '-- 0048_leitura_sensivel_auditada.sql (anexada a baseline)';
assert.ok(baselineFull.includes(marker), 'baseline sem o anexo da 0048');
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0047 aplicada');

const U = {
  capitania: '11111111-1111-4111-8111-111111111111',
  vice: '22222222-2222-4222-8222-222222222222',
  gerente: '33333333-3333-4333-8333-333333333333',
  lider: '44444444-4444-4444-8444-444444444444',
  membro: '55555555-5555-4555-8555-555555555555',
  trainee: '66666666-6666-4666-8666-666666666666',
  orientador: '77777777-7777-4777-8777-777777777777',
  alvo: '88888888-8888-4888-8888-888888888888',
};
const roleOf = {
  capitania: 'capitania', vice: 'vice-capitania', gerente: 'gerente',
  lider: 'lider_subsistema', membro: 'membro', trainee: 'trainee',
  orientador: 'orientador', alvo: 'membro',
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
insert into public.member_personal_data (member_id, cpf, phone)
  values ('${U.alvo}', '52998224725', '+5571999990000');
insert into public.member_health_data
  (member_id, blood_type, allergy_status, allergy_description)
  values ('${U.alvo}', 'O+', 'possui', 'Amendoim');
insert into public.member_emergency_contacts
  (member_id, name, phone, relationship, is_primary)
  values ('${U.alvo}', 'Mae do Alvo', '+5571988880000', 'mae', true);
insert into public.sponsors (name, contact_name, contact_email, estimated_value)
  values ('Empresa Legada', 'Contato Antigo', 'contato@empresa.local', 10000);
`);

const migration = readFileSync(
  `${root}/supabase/migrations/0048_leitura_sensivel_auditada.sql`, 'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0048 aplicada duas vezes (idempotente)');

async function asUser(id, sql) {
  await db.exec(
    `set role authenticated; select set_config('test.uid', '${id}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}
const logCount = async (where) => {
  const rows = await db.query(
    `select count(*)::int as total from public.sensitive_data_access_logs ${where}`);
  return rows.rows[0].total;
};

// 1. Select direto de conteúdo sensível negado para todos, inclusive
// Capitania e a própria pessoa. Resta id/member_id sob RLS.
for (const [key, id] of Object.entries(U)) {
  await assert.rejects(
    asUser(id, 'select cpf from public.member_personal_data'),
    /permission denied/i, `${key} leu CPF direto`);
  await assert.rejects(
    asUser(id, 'select blood_type from public.member_health_data'),
    /permission denied/i, `${key} leu saúde direto`);
  await assert.rejects(
    asUser(id, 'select name from public.member_emergency_contacts'),
    /permission denied/i, `${key} leu emergência direto`);
}
const ownIds = await asUser(U.alvo,
  'select id, member_id from public.member_personal_data');
assert.equal(ownIds.rows.length, 1, 'própria pessoa confirma a linha por id');
console.log('select direto sensível negado para os 7 cargos e o alvo');

// 2. RPC auditada respeita a matriz e grava log só para terceiro.
const before = await logCount('');
const capHealth = await asUser(U.capitania,
  `select public.get_member_sensitive('${U.alvo}', 'saude', 'prova 0048') as data`);
assert.equal(capHealth.rows[0].data.blood_type, 'O+');
assert.equal(await logCount(''), before + 1, 'consulta a terceiro sem log');
const gerDocs = await asUser(U.gerente,
  `select public.get_member_sensitive('${U.alvo}', 'dados_pessoais', 'prova 0048') as data`);
assert.equal(gerDocs.rows[0].data.cpf, '52998224725');
assert.equal(gerDocs.rows[0].data.login_email, 'alvo@teste.local');
await assert.rejects(
  asUser(U.gerente,
    `select public.get_member_sensitive('${U.alvo}', 'saude', 'prova 0048')`),
  /Sem permiss/i, 'Gerente leu saúde de terceiro');
for (const key of ['lider', 'membro', 'trainee']) {
  await assert.rejects(
    asUser(U[key],
      `select public.get_member_sensitive('${U.alvo}', 'dados_pessoais', 'prova 0048')`),
    /Sem permiss/i, `${key} leu documentos de terceiro`);
}
const oriHealth = await asUser(U.orientador,
  `select public.get_member_sensitive('${U.alvo}', 'saude', 'prova 0048') as data`);
assert.equal(oriHealth.rows[0].data.blood_type, 'O+');
const logsBeforeSelf = await logCount('');
const self = await asUser(U.alvo,
  `select public.get_member_sensitive('${U.alvo}', 'saude') as data`);
assert.equal(self.rows[0].data.blood_type, 'O+');
assert.equal(await logCount(''), logsBeforeSelf, 'consulta a si gerou log');
await assert.rejects(
  asUser(U.capitania,
    `select public.get_member_sensitive('${U.alvo}', 'saude')`),
  /finalidade/i, 'terceiro sem finalidade passou');
console.log('RPC auditada: matriz por cargo, log de terceiro, si sem log');

// 3. Exportação: Vice institucional sim, sensível não; Capitania sim.
await asUser(U.vice,
  `select public.log_sensitive_access(null, 'exportacao', 'exportacao', 'prova institucional', false)`);
assert.equal(await logCount(
  `where actor_id = '${U.vice}' and purpose like '%[exportacao_institucional]%'`), 1);
await assert.rejects(
  asUser(U.vice,
    `select public.log_sensitive_access(null, 'exportacao', 'exportacao', 'prova sensivel', true)`),
  /Sem permiss|exporta/i, 'Vice registrou exportação sensível');
await assert.rejects(
  asUser(U.vice,
    `select public.get_members_sensitive_for_export(array['${U.alvo}']::uuid[], array['saude'], 'prova')`),
  /Sem permiss|exporta/i, 'Vice leu lote sensível');
const batch = await asUser(U.capitania,
  `select public.get_members_sensitive_for_export(array['${U.alvo}']::uuid[], array['dados_pessoais', 'saude'], 'prova lote') as data`);
const batchText = JSON.stringify(batch.rows[0].data);
assert.ok(batchText.includes('52998224725'), 'lote da Capitania sem CPF');
assert.ok(batchText.includes('alvo@teste.local'), 'lote sem e-mail de login');
assert.equal(await logCount(
  `where actor_id = '${U.capitania}' and purpose like '%[exportacao_sensivel]%'`), 1);
console.log('exportação: Vice institucional ok, sensível negada; Capitania ok');

// 4. Diretório sem e-mail de login nem telefone legado.
const dir = await asUser(U.trainee,
  'select * from public.member_directory');
assert.ok(dir.rows.length >= 8, 'diretório vazio para Trainee');
assert.ok(!('email' in dir.rows[0]), 'diretório expõe email');
assert.ok(!('phone' in dir.rows[0]), 'diretório expõe phone');
await assert.rejects(
  asUser(U.trainee, 'select email from public.profiles'),
  /permission denied/i, 'Trainee leu e-mail em profiles');
const names = await asUser(U.trainee,
  'select id, full_name from public.profiles');
assert.ok(names.rows.length >= 8, 'colunas institucionais de profiles fecharam');
console.log('diretório sem e-mail de login; profiles só institucional');

// 5. Legado de sponsors migrado, anulado e travado por trigger.
const sponsor = await db.query(
  `select contact_name, contact_email, estimated_value
     from public.sponsors where name = 'Empresa Legada'`);
assert.deepEqual(
  [sponsor.rows[0].contact_name, sponsor.rows[0].contact_email,
    sponsor.rows[0].estimated_value],
  [null, null, null], 'legado de sponsors não foi anulado');
const migrated = await db.query(
  `select count(*)::int as total from public.sponsor_contacts
    where contact_email = 'contato@empresa.local'`);
assert.equal(migrated.rows[0].total, 1, 'contato legado não migrou');
await db.exec(`
  update public.sponsors set contact_name = 'Tentativa', estimated_value = 5
   where name = 'Empresa Legada';`);
const after = await db.query(
  `select contact_name, estimated_value from public.sponsors
    where name = 'Empresa Legada'`);
assert.deepEqual([after.rows[0].contact_name, after.rows[0].estimated_value],
  [null, null], 'trigger não anulou escrita nova no legado');
console.log('sponsors: legado migrado, anulado e travado');

// 6. Duplicidade de importação devolve só o que foi enviado.
const dup = await asUser(U.vice,
  `select public.check_member_import_duplicates(
     array['alvo@teste.local', 'ninguem@teste.local'],
     array['529.982.247-25', '11144477735']) as data`);
const dupText = JSON.stringify(dup.rows[0].data);
assert.ok(dupText.includes('alvo@teste.local'), 'duplicidade não achou e-mail');
assert.ok(!dupText.includes('ninguem@teste.local'), 'devolveu e-mail novo');
assert.ok(!dupText.includes('capitania@teste.local'), 'vazou cadastro alheio');
await assert.rejects(
  asUser(U.membro,
    `select public.check_member_import_duplicates(array[]::text[], array[]::text[])`),
  /Sem permiss|importa/i, 'Membro conferiu duplicidade');
console.log('duplicidade: só confirma o enviado, com members.manage');

// 7. Escrita sensível continua, com returning id e log de escrita.
const writeLogsBefore = await logCount(`where action <> 'consulta'`);
const inserted = await asUser(U.alvo, `
  insert into public.member_emergency_contacts
    (member_id, name, phone, relationship, is_primary, sort_order)
  values ('${U.alvo}', 'Pai do Alvo', '+5571977770000', 'pai', false, 1)
  returning id, member_id`);
assert.equal(inserted.rows.length, 1, 'escrita sensível com returning falhou');
assert.ok(await logCount(`where action <> 'consulta'`) > writeLogsBefore,
  'escrita sensível sem log de auditoria');
console.log('escrita sensível mantida, com auditoria');

console.log('\nProva da 0048 em Postgres descartável passou.');
