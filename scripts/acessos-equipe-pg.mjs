// Prova da 0083 em Postgres descartável (PGlite WASM): a RPC
// admin_member_logins lê o último login de auth.users só para
// Capitania, Vice-capitania ou selo, inclui ativo e aguardando
// aprovação, exclui arquivado e não devolve e-mail. Baseline
// completa (já com a 0083) e reaplicação da 0083 duas vezes, stubs
// de auth/storage como nas outras provas, com last_sign_in_at no
// stub porque é a coluna real do provedor que a RPC lê.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const db = await PGlite.create({ extensions: { pgcrypto } });
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}', last_sign_in_at timestamptz);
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
  `${root}/supabase/migrations/0083_acessos_equipe.sql`, 'utf8');
// A baseline já traz a 0084, que estende o retorno da RPC com
// is_hidden: reaplicar a 0083 por cima mudaria o tipo de retorno.
// Na ordem real a 0083 roda antes da 0084, então a prova derruba a
// função, reaplica a 0083 duas vezes e reaplica a 0084 no fim.
await db.exec('drop function if exists public.admin_member_logins()');
await db.exec(mig);
await db.exec(mig);
await db.exec(readFileSync(
  `${root}/supabase/migrations/0084_conta_oculta.sql`, 'utf8'));
console.log('baseline com 0083 aplicada e 0083 reaplicada duas vezes');

const CAPITANIA = '11111111-1111-1111-1111-111111111111';
const SELO = '22222222-2222-2222-2222-222222222222';
const MEMBRO = '33333333-3333-3333-3333-333333333333';
const NUNCA = '44444444-4444-4444-4444-444444444444';
const FALTA = '55555555-5555-5555-5555-555555555555';
const PENDENTE = '66666666-6666-6666-6666-666666666666';
const ARQUIVADO = '77777777-7777-7777-7777-777777777777';
await db.exec(`
insert into auth.users (id, email, last_sign_in_at) values
  ('${CAPITANIA}', 'capitania@teste.local', '2026-12-31T15:00:00Z'),
  ('${SELO}', 'selo@teste.local', '2026-12-31T14:00:00Z'),
  ('${MEMBRO}', 'membro@teste.local', '2026-12-30T15:00:00Z'),
  ('${NUNCA}', 'nunca@teste.local', null),
  ('${FALTA}', 'falta@teste.local', '2026-12-31T16:00:00Z'),
  ('${PENDENTE}', 'pendente@teste.local', '2026-12-31T17:00:00Z'),
  ('${ARQUIVADO}', 'arquivado@teste.local', '2026-12-01T15:00:00Z');
insert into public.profiles (id, full_name, email, status, must_change_password) values
  ('${CAPITANIA}', 'Capitania Teste', 'capitania@teste.local', 'ativo', false),
  ('${SELO}', 'Selo Teste', 'selo@teste.local', 'ativo', false),
  ('${MEMBRO}', 'Membro Teste', 'membro@teste.local', 'ativo', false),
  ('${NUNCA}', 'Nunca Entrou', 'nunca@teste.local', 'ativo', true),
  ('${FALTA}', 'Falta Trocar', 'falta@teste.local', 'ativo', true),
  ('${ARQUIVADO}', 'Arquivado Teste', 'arquivado@teste.local', 'arquivado', false)
  on conflict (id) do update
    set status = excluded.status,
        must_change_password = excluded.must_change_password;
insert into public.user_roles (user_id, role_id)
  select '${CAPITANIA}', id from public.roles where slug = 'capitania'
  on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select '${SELO}', id from public.roles where slug = 'membro'
  on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select '${MEMBRO}', id from public.roles where slug = 'membro'
  on conflict do nothing;
insert into public.system_admins (user_id) values ('${SELO}')
  on conflict do nothing;
insert into public.pending_registrations (id, full_name, email)
  values ('${PENDENTE}', 'Pendente Teste', 'pendente@teste.local')
  on conflict (id) do nothing;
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

const capitania = await asUser(CAPITANIA,
  'select * from public.admin_member_logins()');
check('capitania lê os acessos da equipe', capitania.ok);
const byId = new Map(capitania.rows.map((r) => [r.member_id, r]));
check('quem nunca entrou vem sem último login e com troca pendente',
  byId.get(NUNCA)?.last_sign_in_at === null
  && byId.get(NUNCA)?.must_change_password === true);
check('quem entrou e falta trocar vem com login e troca pendente',
  byId.get(FALTA)?.last_sign_in_at !== null
  && byId.get(FALTA)?.must_change_password === true);
check('cadastro aguardando aprovação entra marcado',
  byId.get(PENDENTE)?.account_state === 'aguardando_aprovacao'
  && byId.get(PENDENTE)?.last_sign_in_at !== null);
check('conta arquivada fica fora', !byId.has(ARQUIVADO));
check('resposta sem e-mail nem dado sensível',
  capitania.rows.every((r) => !('email' in r) && !('cpf' in r)));

const selo = await asUser(SELO,
  'select count(*)::int as total from public.admin_member_logins()');
check('selo técnico lê os acessos', selo.ok && selo.rows[0].total === capitania.rows.length);

const membro = await asUser(MEMBRO,
  'select * from public.admin_member_logins()');
check('membro comum não lê os acessos', !membro.ok);

const falta = await asUser(FALTA,
  'select * from public.admin_member_logins()');
check('conta ainda com senha inicial não lê os acessos', !falta.ok);

console.log(`\n${passed} verificações da 0083 aprovadas.`);
