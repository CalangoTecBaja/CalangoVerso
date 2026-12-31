// Prova da 0084 em Postgres descartável (PGlite WASM): conta oculta
// some do diretório, dos vínculos, do histórico, dos aniversários e
// da completude para os outros, continua acessando normalmente e só
// a própria pessoa e quem abre a Administração (Capitania, Vice ou
// selo) continuam vendo. Ocultar e mostrar só pela RPC auditada,
// com histórico; update direto recusado. Baseline completa (já com
// a 0084) e reaplicação da 0084 duas vezes.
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
  `${root}/supabase/migrations/0084_conta_oculta.sql`, 'utf8');
await db.exec(mig);
await db.exec(mig);
console.log('baseline com 0084 aplicada e 0084 reaplicada duas vezes');

const CAPITANIA = '11111111-1111-1111-1111-111111111111';
const SELO = '22222222-2222-2222-2222-222222222222';
const MEMBRO = '33333333-3333-3333-3333-333333333333';
const OCULTA = '44444444-4444-4444-4444-444444444444';
const ARQUIVADO = '55555555-5555-5555-5555-555555555555';
await db.exec(`
insert into auth.users (id, email, last_sign_in_at) values
  ('${CAPITANIA}', 'capitania@teste.local', now()),
  ('${SELO}', 'selo@teste.local', now()),
  ('${MEMBRO}', 'membro@teste.local', now()),
  ('${OCULTA}', 'oculta@teste.local', now()),
  ('${ARQUIVADO}', 'arquivado@teste.local', now());
insert into public.profiles (id, full_name, email, status) values
  ('${CAPITANIA}', 'Capitania Teste', 'capitania@teste.local', 'ativo'),
  ('${SELO}', 'Selo Teste', 'selo@teste.local', 'ativo'),
  ('${MEMBRO}', 'Membro Teste', 'membro@teste.local', 'ativo'),
  ('${OCULTA}', 'Conta Oculta', 'oculta@teste.local', 'ativo'),
  ('${ARQUIVADO}', 'Arquivado Teste', 'arquivado@teste.local', 'arquivado')
  on conflict (id) do update set status = excluded.status;
insert into public.user_roles (user_id, role_id)
  select '${CAPITANIA}', id from public.roles where slug = 'capitania'
  on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select u, id from public.roles,
    unnest(array['${SELO}', '${MEMBRO}', '${OCULTA}']::uuid[]) as u
   where slug = 'membro'
  on conflict do nothing;
insert into public.system_admins (user_id) values ('${SELO}')
  on conflict do nothing;
insert into public.subsystem_members (user_id, subsystem_id, is_primary)
  select '${OCULTA}', id, true from public.subsystems
   order by sort_order limit 1
  on conflict do nothing;
insert into public.nucleo_members (user_id, nucleo_id, is_primary)
  select '${OCULTA}', id, true from public.gestao_nucleos
   order by sort_order limit 1
  on conflict do nothing;
insert into public.member_personal_data (member_id, birth_date)
  values ('${OCULTA}', '2000-05-10')
  on conflict (member_id) do update set birth_date = excluded.birth_date;
insert into public.member_history (member_id, event_type, detail)
  values ('${OCULTA}', 'contribuicao', 'Marco de teste da conta oculta.');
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
const ids = (rows) => new Set(rows.map((r) => r.id ?? r.member_id ?? r.user_id));

// Antes de ocultar, o membro comum vê a conta no diretório.
const antes = await asUser(MEMBRO, 'select id from public.member_directory');
check('antes de ocultar, membro vê a conta no diretório',
  antes.ok && ids(antes.rows).has(OCULTA));

// Membro comum não oculta ninguém.
const recusa = await asUser(MEMBRO,
  `select public.set_member_hidden('${OCULTA}', true) as ok`);
check('membro comum não oculta conta', !recusa.ok);

// Capitania oculta, com auditoria.
const ocultou = await asUser(CAPITANIA,
  `select public.set_member_hidden('${OCULTA}', true) as ok`);
check('capitania oculta a conta pela RPC',
  ocultou.ok && ocultou.rows[0].ok === true);
const gravado = (await db.query(
  `select is_hidden, hidden_at, hidden_by from public.profiles
    where id = '${OCULTA}'`)).rows[0];
check('hidden_at e hidden_by gravados',
  gravado.is_hidden === true && gravado.hidden_at !== null
  && gravado.hidden_by === CAPITANIA);

// Para o membro comum, some de tudo que lista pessoa.
const diretorio = await asUser(MEMBRO, 'select id from public.member_directory');
check('diretório não entrega a conta oculta para o membro',
  diretorio.ok && !ids(diretorio.rows).has(OCULTA)
  && ids(diretorio.rows).has(MEMBRO));
const perfis = await asUser(MEMBRO,
  'select id, is_hidden from public.profiles');
check('select direto em profiles também não entrega',
  perfis.ok && !ids(perfis.rows).has(OCULTA));
for (const [nome, sql] of [
  ['cargo', `select user_id from public.user_roles where user_id = '${OCULTA}'`],
  ['subsistema', `select user_id from public.subsystem_members where user_id = '${OCULTA}'`],
  ['núcleo', `select user_id from public.nucleo_members where user_id = '${OCULTA}'`],
  ['histórico', `select member_id from public.member_history where member_id = '${OCULTA}'`],
  ['aniversário', `select member_id from public.member_birthdays where member_id = '${OCULTA}'`],
  ['completude', `select member_id from public.member_directory_completeness where member_id = '${OCULTA}'`],
]) {
  const r = await asUser(MEMBRO, sql);
  check(`vínculo de ${nome} da conta oculta não vaza para o membro`,
    r.ok && r.rows.length === 0);
}

// A própria pessoa continua acessando normalmente.
const propria = await asUser(OCULTA,
  `select id, is_hidden from public.member_directory where id = '${OCULTA}'`);
check('a própria pessoa continua no diretório dela',
  propria.ok && propria.rows.length === 1
  && propria.rows[0].is_hidden === true);
const acesso = await asUser(OCULTA,
  `select public.is_member() as membro,
          public.has_permission('members.view_directory') as diretorio`);
check('acesso e cargo da conta oculta intactos',
  acesso.ok && acesso.rows[0].membro === true
  && acesso.rows[0].diretorio === true);

// Administração continua vendo, marcada.
for (const [nome, uid] of [['capitania', CAPITANIA], ['selo', SELO]]) {
  const dir = await asUser(uid,
    `select id, is_hidden from public.member_directory where id = '${OCULTA}'`);
  check(`${nome} vê a conta oculta no diretório, marcada`,
    dir.ok && dir.rows.length === 1 && dir.rows[0].is_hidden === true);
}
const acessos = await asUser(CAPITANIA,
  'select * from public.admin_member_logins()');
check('acessos da equipe marca a conta oculta',
  acessos.ok
  && acessos.rows.find((r) => r.member_id === OCULTA)?.is_hidden === true
  && acessos.rows.find((r) => r.member_id === MEMBRO)?.is_hidden === false);

// Update direto recusado, inclusive para a Capitania e para a dona.
const direto = await asUser(CAPITANIA,
  `update public.profiles set is_hidden = false where id = '${OCULTA}'`);
check('update direto de is_hidden recusado', !direto.ok);
const diretoDona = await asUser(OCULTA,
  `update public.profiles set is_hidden = false where id = '${OCULTA}'`);
check('a dona não se mostra por update direto', !diretoDona.ok);

// Conta arquivada não fica oculta.
const arquivado = await asUser(CAPITANIA,
  `select public.set_member_hidden('${ARQUIVADO}', true) as ok`);
check('conta arquivada não pode ficar oculta', !arquivado.ok);

// Selo mostra de novo e o hall volta a ver, com histórico dos dois lados.
const mostrou = await asUser(SELO,
  `select public.set_member_hidden('${OCULTA}', false) as ok`);
check('selo mostra a conta de novo pela RPC',
  mostrou.ok && mostrou.rows[0].ok === false);
const depois = await asUser(MEMBRO, 'select id from public.member_directory');
check('depois de mostrar, o membro volta a ver no diretório',
  depois.ok && ids(depois.rows).has(OCULTA));
const historico = (await db.query(
  `select detail from public.member_history
    where member_id = '${OCULTA}'
      and detail like 'Conta %listas da equipe.'
    order by created_at`)).rows.map((r) => r.detail);
check('histórico registra ocultar e mostrar',
  historico.length === 2
  && historico[0].includes('ocultada')
  && historico[1].includes('voltou a aparecer'));

console.log(`conta-oculta-pg: ${passed} verificações verdes`);
