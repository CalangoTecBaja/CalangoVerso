// Prova da 0054 em Postgres descartável (PGlite WASM): lembrete
// individual imposto no servidor. Dono lê, edita e exclui os
// próprios; Capitania, Vice, Gerente, selo de administrador e outro
// membro não leem, não editam e não excluem lembrete alheio.
// Legado: dono é o responsável, sem responsável é quem criou, sem
// nenhum dos dois fica arquivado e invisível, sem apagar dado.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/lembretes-pg.mjs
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
const marker = '-- 0054_lembretes_individuais.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0053 aplicada');

const U = {
  capitania: ['11111111-1111-4111-8111-111111111111', 'capitania'],
  vice: ['22222222-2222-4222-8222-222222222222', 'vice-capitania'],
  gerente: ['33333333-3333-4333-8333-333333333333', 'gerente'],
  dona: ['44444444-4444-4444-8444-444444444444', 'membro'],
  outro: ['55555555-5555-4555-8555-555555555555', 'membro'],
  selo: ['66666666-6666-4666-8666-666666666666', 'membro'],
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

// Legado antes da 0054, nos três formatos que existiam.
await db.exec(`
insert into public.reminders (title, due_at, assignee_id, created_by)
values ('Legado da dona criado pela capitania', now() + interval '1 day',
        '${U.dona[0]}', '${U.capitania[0]}'),
       ('Legado sem responsavel da dona', now() + interval '2 days',
        null, '${U.dona[0]}'),
       ('Legado orfao de equipe', now() + interval '3 days', null, null),
       ('Legado do outro', now() + interval '1 day',
        '${U.outro[0]}', '${U.outro[0]}');
`);

async function asUser(id, sql) {
  await db.exec(
    `set role authenticated; select set_config('test.uid', '${id}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}
const titlesOf = async (id) => (await asUser(id,
  'select title from public.reminders order by title')).rows
  .map((r) => r.title);

// Antes da 0054 qualquer membro lia todos: é o defeito que fecha.
assert.equal((await titlesOf(U.outro[0])).length, 4,
  'antes da 0054, membro lia lembrete alheio');
console.log('antes da 0054, lembrete era da equipe inteira');

const migration = readFileSync(
  `${root}/supabase/migrations/0054_lembretes_individuais.sql`, 'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0054 aplicada duas vezes');

// Backfill: responsável vira dono, sem responsável é quem criou,
// órfão arquivado e preservado.
const legacy = await db.query(`
  select title, owner_id, assignee_id, archived_at is not null as arquivado
    from public.reminders order by title`);
const byTitle = Object.fromEntries(legacy.rows.map((r) => [r.title, r]));
assert.equal(byTitle['Legado da dona criado pela capitania'].owner_id,
  U.dona[0]);
assert.equal(byTitle['Legado sem responsavel da dona'].owner_id, U.dona[0]);
assert.equal(byTitle['Legado sem responsavel da dona'].assignee_id,
  U.dona[0]);
assert.equal(byTitle['Legado orfao de equipe'].owner_id, null);
assert.equal(byTitle['Legado orfao de equipe'].arquivado, true);
assert.equal(legacy.rows.length, 4, 'nenhum lembrete apagado');
console.log('backfill sem apagar: dono, criador e órfão arquivado');

// Leitura por cargo: só a dona vê os dela. Capitania que criou para
// ela perdeu o acesso, selo e comando não leem nada alheio.
assert.deepEqual(await titlesOf(U.dona[0]), [
  'Legado da dona criado pela capitania',
  'Legado sem responsavel da dona',
]);
for (const key of ['capitania', 'vice', 'gerente', 'selo']) {
  assert.deepEqual(await titlesOf(U[key][0]), [],
    `${key} não lê lembrete alheio`);
}
assert.deepEqual(await titlesOf(U.outro[0]), ['Legado do outro']);
console.log('leitura só do dono em todos os cargos');

// Escrita alheia não alcança a linha: update e delete afetam zero.
for (const key of ['capitania', 'vice', 'gerente', 'selo', 'outro']) {
  const upd = await asUser(U[key][0],
    `update public.reminders set title = 'invadido'
      where title like 'Legado da dona%' returning id`);
  assert.equal(upd.rows.length, 0, `${key} não edita lembrete alheio`);
  const del = await asUser(U[key][0],
    `delete from public.reminders
      where title like 'Legado da dona%' returning id`);
  assert.equal(del.rows.length, 0, `${key} não exclui lembrete alheio`);
}
console.log('edição e exclusão alheias afetam zero linhas');

// Criar para outra pessoa não funciona: o gatilho força o dono para
// quem grava, mesmo com tela antiga mandando responsável alheio.
const created = await asUser(U.capitania[0], `
  insert into public.reminders (title, due_at, assignee_id, created_by)
  values ('Tentativa para a dona', now() + interval '1 day',
          '${U.dona[0]}', '${U.dona[0]}')
  returning owner_id, assignee_id, created_by`);
assert.equal(created.rows[0].owner_id, U.capitania[0]);
assert.equal(created.rows[0].assignee_id, U.capitania[0]);
assert.equal(created.rows[0].created_by, U.capitania[0]);
assert.ok(!(await titlesOf(U.dona[0])).includes('Tentativa para a dona'));
console.log('criar para outra pessoa vira lembrete de quem criou');

// Transferência por edição também não: dono fica, mesmo mandando
// owner_id e assignee_id de outra pessoa.
const moved = await asUser(U.dona[0], `
  update public.reminders
     set owner_id = '${U.outro[0]}', assignee_id = '${U.outro[0]}',
         title = 'Legado da dona editado'
   where title = 'Legado sem responsavel da dona'
  returning owner_id, assignee_id`);
assert.equal(moved.rows[0].owner_id, U.dona[0]);
assert.equal(moved.rows[0].assignee_id, U.dona[0]);
console.log('edição não transfere o dono');

// Dona conclui e exclui o próprio; órfão segue invisível para todos.
await asUser(U.dona[0], `
  update public.reminders set is_done = true, done_at = now()
   where title = 'Legado da dona criado pela capitania'`);
const removed = await asUser(U.dona[0], `
  delete from public.reminders
   where title = 'Legado da dona editado' returning id`);
assert.equal(removed.rows.length, 1);
for (const key of Object.keys(U)) {
  assert.ok(!(await titlesOf(U[key][0]))
    .includes('Legado orfao de equipe'), `órfão invisível para ${key}`);
}
const orphan = await db.query(
  `select count(*)::int as total from public.reminders
    where title = 'Legado orfao de equipe' and archived_at is not null`);
assert.equal(orphan.rows[0].total, 1, 'órfão preservado no banco');
console.log('dona conclui e exclui; órfão preservado e invisível');
console.log('0054 provada em Postgres descartável.');
