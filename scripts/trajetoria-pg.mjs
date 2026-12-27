// Prova da 0056 e da 0059 em Postgres descartável (PGlite WASM):
// trajetória na equipe cadastrada pela própria pessoa, com
// Capitania e Vice corrigindo com auditoria. Gerente, selo de
// administrador e outro membro não editam trajetória alheia,
// escrita direta é revogada, marco atual é único, futuro e
// contexto duplo são recusados e o histórico do site em
// member_history continua intacto. Na 0059, Piloto é função
// combinável ao cargo e marco antigo só de Piloto é marcado sem
// inventar cargo.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/trajetoria-pg.mjs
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
const marker = '-- 0056_trajetoria_equipe.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0055 aplicada');

const U = {
  capitania: ['11111111-1111-4111-8111-111111111111', 'capitania'],
  vice: ['22222222-2222-4222-8222-222222222222', 'vice-capitania'],
  gerente: ['33333333-3333-4333-8333-333333333333', 'gerente'],
  pessoa: ['44444444-4444-4444-8444-444444444444', 'membro'],
  outro: ['55555555-5555-4555-8555-555555555555', 'membro'],
  selo: ['66666666-6666-4666-8666-666666666666', 'membro'],
  orientador: ['88888888-8888-4888-8888-888888888888', 'orientador'],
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

// Histórico do site preexistente: a 0056 não apaga nem move.
await db.exec(`
  insert into public.member_history (member_id, event_type, detail, actor_id)
  values ('${U.pessoa[0]}', 'cargo', 'Cargo atribuído: Membro.',
    '${U.capitania[0]}')`);

const freios = (await db.query(
  "select id from public.subsystems where slug = 'freios'")).rows[0]?.id;
const nucleo = (await db.query(`
  select id from public.gestao_nucleos
  where slug = 'planejamento-estrategico-gestao-projetos'`))
  .rows[0]?.id;
assert.ok(freios, 'subsistema Freios semeado');
assert.ok(nucleo, 'núcleo de Planejamento semeado');

const migration = readFileSync(
  `${root}/supabase/migrations/0056_trajetoria_equipe.sql`, 'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0056 aplicada duas vezes');

// Marco antigo só de Piloto, como o do print de Marcelo, gravado
// antes da 0059 separar cargo e função.
const legacy = (await db.query(`
  insert into public.member_trajectory_entries
    (member_id, month, year, role_label)
  values ('${U.pessoa[0]}', 9, 2026, 'Piloto')
  returning id`)).rows[0];

const migration59 = readFileSync(
  `${root}/supabase/migrations/0059_trajetoria_piloto_funcao.sql`,
  'utf8');
await db.exec(migration59);
await db.exec(migration59);
console.log('0059 aplicada duas vezes');
const legacyRow = (await db.query(`
  select role_label, is_pilot from public.member_trajectory_entries
  where id = '${legacy.id}'`)).rows[0];
assert.deepEqual(legacyRow, { role_label: 'Piloto', is_pilot: true },
  'legado marcado como Piloto sem inventar cargo');

async function asUser(id, sql) {
  await db.exec(
    `set role authenticated; select set_config('test.uid', '${id}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}
async function failsAs(id, sql, pattern) {
  await assert.rejects(() => asUser(id, sql), pattern);
}
const save = (actor, member, month, year, role, sub, nuc, current,
  id = null, description = null, pilot = false) => asUser(actor, `
  select id, role_label, is_current, is_pilot
  from public.save_member_trajectory_entry(
    ${id ? `'${id}'` : 'null'}, '${member}', ${month}, ${year},
    '${role}', ${sub ? `'${sub}'` : 'null'},
    ${nuc ? `'${nuc}'` : 'null'},
    ${description ? `'${description}'` : 'null'}, ${current},
    ${pilot})`);

// A própria pessoa cadastra o exemplo: trainee, membro e líder de
// núcleo como marco atual.
const first = await save(U.pessoa[0], U.pessoa[0], 4, 2025,
  'Trainee', freios, null, false);
const second = await save(U.pessoa[0], U.pessoa[0], 1, 2026,
  'Membro', freios, null, true);
const third = await save(U.pessoa[0], U.pessoa[0], 11, 2026,
  'Líder do núcleo de Gestão', null, nucleo, true,
  null, 'Planejamento da temporada.');
assert.ok(first.rows[0].id && second.rows[0].id && third.rows[0].id);
const rows = (await asUser(U.pessoa[0], `
  select role_label, is_current from public.member_trajectory_entries
  order by year, month`)).rows;
assert.deepEqual(rows.map((r) => r.role_label),
  ['Trainee', 'Membro', 'Piloto', 'Líder do núcleo de Gestão']);
assert.deepEqual(rows.map((r) => r.is_current),
  [false, false, false, true],
  'marco atual único: o anterior foi desmarcado na mesma transação');
console.log('trajetória cadastrada pela pessoa, atual único');

// Leitura de quem vê o diretório, como o perfil institucional.
for (const key of ['capitania', 'vice', 'gerente', 'outro', 'selo',
  'orientador']) {
  const seen = await asUser(U[key][0],
    'select count(*)::int as total from public.member_trajectory_entries');
  assert.equal(seen.rows[0].total, 4, `${key} lê a trajetória no perfil`);
}
console.log('leitura pelo diretório conferida');

// Escrita alheia recusada: gerente, selo, outro membro e
// orientador não cadastram, editam nem excluem marco de terceiro.
for (const key of ['gerente', 'selo', 'outro', 'orientador']) {
  await failsAs(U[key][0], `
    select public.save_member_trajectory_entry(
      null, '${U.pessoa[0]}', 5, 2026, 'Marco alheio',
      null, null, null, false)`, /Trajetoria/);
  await failsAs(U[key][0], `
    select public.save_member_trajectory_entry(
      '${first.rows[0].id}', '${U.pessoa[0]}', 4, 2025,
      'Editado por terceiro', '${freios}', null, null, false)`,
  /Trajetoria/);
  await failsAs(U[key][0], `
    select public.delete_member_trajectory_entry(
      '${first.rows[0].id}')`, /Trajetoria/);
  await failsAs(U[key][0], `
    insert into public.member_trajectory_entries
      (member_id, month, year, role_label)
    values ('${U.pessoa[0]}', 5, 2026, 'Direto')`,
  /permission denied/i);
}
console.log('escrita alheia e direta recusadas em todos os cargos');

// Capitania e Vice corrigem, com auditoria de correção de terceiro.
await save(U.capitania[0], U.pessoa[0], 4, 2025, 'Trainee',
  freios, null, false, first.rows[0].id, 'Ingresso pela oficina.');
await save(U.vice[0], U.pessoa[0], 1, 2026, 'Membro',
  freios, null, false, second.rows[0].id);
const audit = (await db.query(`
  select actor_id, action, details
  from public.audit_logs
  where table_name = 'member_trajectory_entries'
  order by created_at`)).rows;
assert.ok(audit.length >= 5, 'cadastro e correções auditados');
assert.ok(audit.some((row) => row.actor_id === U.capitania[0]
  && row.details.correcao_de_terceiro === true),
'correção da Capitania marcada como de terceiro');
assert.ok(!JSON.stringify(audit).includes('Ingresso pela oficina'),
  'descrição fora do log');
console.log('correção do comando com auditoria sem conteúdo');

// Gerente e Piloto no mesmo marco, sem marco separado; legado
// regravado sem a marca continua Piloto; chamada antiga de nove
// argumentos continua resolvendo na função nova.
const powertrain = (await db.query(
  "select id from public.subsystems where slug = 'powertrain'"))
  .rows[0]?.id;
const gerentePiloto = await save(U.pessoa[0], U.pessoa[0], 10, 2024,
  'Gerente', powertrain, null, false, null, null, true);
assert.deepEqual(
  [gerentePiloto.rows[0].role_label, gerentePiloto.rows[0].is_pilot],
  ['Gerente', true], 'cargo e função combinados no mesmo marco');
const legacyRegravado = await save(U.pessoa[0], U.pessoa[0], 9, 2026,
  'Piloto', null, null, false, legacy.id, null, false);
assert.equal(legacyRegravado.rows[0].is_pilot, true,
  'legado não perde a função ao regravar sem a marca');
const noveArgs = await asUser(U.pessoa[0], `
  select id from public.save_member_trajectory_entry(
    null, '${U.pessoa[0]}', 6, 2026, 'Membro', null, null, null,
    false)`);
await asUser(U.pessoa[0], `
  select public.delete_member_trajectory_entry(
    '${noveArgs.rows[0].id}')`);
console.log('Gerente com Piloto, legado preservado, chamada antiga ok');

// Validações do banco: futuro, contexto duplo, ano antigo e
// descrição longa recusados mesmo chamando a RPC direto.
await failsAs(U.pessoa[0], `
  select public.save_member_trajectory_entry(
    null, '${U.pessoa[0]}', 1, 2099, 'Futuro', null, null, null, false)`,
/futuro/);
await failsAs(U.pessoa[0], `
  select public.save_member_trajectory_entry(
    null, '${U.pessoa[0]}', 5, 2026, 'Duplo',
    '${freios}', '${nucleo}', null, false)`, /um dos dois/);
await failsAs(U.pessoa[0], `
  select public.save_member_trajectory_entry(
    null, '${U.pessoa[0]}', 5, 2016, 'Antigo', null, null, null, false)`,
/2017/);
await failsAs(U.pessoa[0], `
  select public.save_member_trajectory_entry(
    null, '${U.pessoa[0]}', 5, 2026, 'Longo', null, null,
    '${'a'.repeat(281)}', false)`, /280/);
console.log('validações da RPC conferidas');

// Exclusão pela própria pessoa, auditada; histórico do site intacto.
await asUser(U.pessoa[0], `
  select public.delete_member_trajectory_entry('${second.rows[0].id}')`);
const left = (await asUser(U.pessoa[0],
  'select count(*)::int as total from public.member_trajectory_entries'))
  .rows[0].total;
assert.equal(left, 4);
const siteHistory = (await db.query(`
  select count(*)::int as total from public.member_history
  where member_id = '${U.pessoa[0]}'`)).rows[0].total;
assert.ok(siteHistory >= 1, 'histórico do site preservado para auditoria');
console.log('exclusão auditada e histórico do site preservado');
console.log('0056 e 0059 provadas em Postgres descartável.');
