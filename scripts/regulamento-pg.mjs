// Prova da 0068 em Postgres descartável (PGlite WASM): regulamento
// hospedado no bucket privado, prefixo regulamento/, leitura para
// todo membro aprovado com trainee incluído e escrita só de quem
// gerencia a documentação. Baseline completa (já com a 0068) e
// reaplicação da 0068 duas vezes, com stubs mínimos de auth/storage.
// Só a extensão vector é substituída porque o PGlite não a traz.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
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

const baseline = readFileSync(`${root}/supabase/baseline/0000_baseline.sql`, 'utf8')
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
const mig = readFileSync(
  `${root}/supabase/migrations/0068_regulamento_hospedado.sql`, 'utf8');
await db.exec(mig);
await db.exec(mig);
console.log('baseline com 0068 aplicada e 0068 reaplicada duas vezes');

const TRAINEE = '11111111-1111-1111-1111-111111111111';
const MEMBRO = '22222222-2222-2222-2222-222222222222';
const LIDER = '33333333-3333-3333-3333-333333333333';
await db.exec(`
insert into auth.users (id, email) values
  ('${TRAINEE}', 'trainee@teste.local'),
  ('${MEMBRO}', 'membro@teste.local'),
  ('${LIDER}', 'lider@teste.local');
insert into public.profiles (id, full_name, email, status) values
  ('${TRAINEE}', 'Trainee Teste', 'trainee@teste.local', 'ativo'),
  ('${MEMBRO}', 'Membro Teste', 'membro@teste.local', 'ativo'),
  ('${LIDER}', 'Lider Teste', 'lider@teste.local', 'ativo')
  on conflict (id) do update set status = 'ativo';
insert into public.user_roles (user_id, role_id)
  select '${TRAINEE}', id from public.roles where slug = 'trainee'
  on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select '${MEMBRO}', id from public.roles where slug = 'membro'
  on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select '${LIDER}', id from public.roles where slug = 'lider_subsistema'
  on conflict do nothing;
insert into storage.buckets (id, name, public)
  values ('documentos', 'documentos', false)
  on conflict (id) do nothing;
insert into storage.objects (bucket_id, name) values
  ('documentos', 'regulamento/emenda-07.pdf'),
  ('documentos', 'manuais/freios/manual.pdf');
insert into public.documents (title, doc_type, version, status, storage_path)
  values ('Regulamento Administrativo e Técnico Baja SAE Brasil',
          'Regulamento', 'Emenda 07', 'Aprovado',
          'regulamento/emenda-07.pdf');
insert into public.documents (title, doc_type, version, status)
  values ('Memorial interno', 'Memorial de cálculo', 'v1', 'Aprovado');
`);

let passed = 0;
const check = (name, ok) => {
  if (!ok) throw new Error(`FALHOU: ${name}`);
  passed += 1;
  console.log(`ok - ${name}`);
};
async function asUser(uid, sql) {
  await db.exec(`select set_config('test.uid', '${uid}', false); set role authenticated;`);
  try {
    return { ok: true, rows: (await db.query(sql)).rows };
  } catch (error) {
    return { ok: false, message: error.message };
  } finally {
    await db.exec('reset role;');
  }
}

const docTrainee = await asUser(TRAINEE,
  "select title from public.documents where doc_type = 'Regulamento'");
check('trainee lê o documento do regulamento',
  docTrainee.ok && docTrainee.rows.length >= 1);
const outroTrainee = await asUser(TRAINEE,
  "select title from public.documents where doc_type <> 'Regulamento'");
check('trainee não lê o resto da documentação',
  outroTrainee.ok && outroTrainee.rows.length === 0);
const objTrainee = await asUser(TRAINEE,
  "select name from storage.objects where name like 'regulamento/%'");
check('trainee lê o PDF hospedado para URL assinada',
  objTrainee.ok && objTrainee.rows.length === 1);
const manualTrainee = await asUser(TRAINEE,
  "select name from storage.objects where name like 'manuais/%'");
check('trainee não lê manual do bucket',
  manualTrainee.ok && manualTrainee.rows.length === 0);
const uploadLider = await asUser(LIDER,
  "insert into storage.objects (bucket_id, name) values ('documentos', 'regulamento/emenda-08.pdf') returning name");
check('quem gerencia a documentação sobe no prefixo regulamento',
  uploadLider.ok && uploadLider.rows.length === 1);
const uploadMembro = await asUser(MEMBRO,
  "insert into storage.objects (bucket_id, name) values ('documentos', 'regulamento/invasao.pdf') returning name");
check('membro sem engineering.manage não sobe regulamento',
  !uploadMembro.ok);
const foraPrefixo = await asUser(LIDER,
  "insert into storage.objects (bucket_id, name) values ('documentos', 'outro/arquivo.pdf') returning name");
check('prefixo fora dos conhecidos continua recusado', !foraPrefixo.ok);

console.log(`\n${passed} verificações da 0068 aprovadas.`);
