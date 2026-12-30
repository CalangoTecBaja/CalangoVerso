// Prova da 0055 em Postgres descartável (PGlite WASM): NAAB
// visível só para quem enviou e para a liderança atual de RH.
// Capitania, Vice, Gerente, selo de administrador e outro membro
// não leem registro nem conversa alheia, não escrevem direto e não
// usam as RPCs da liderança. Horário esconde local e link de quem
// não reservou, reserva é atômica e encaminhamento exige
// consentimento.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/naab-pg.mjs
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
const marker = '-- 0055_naab.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0054 aplicada');

const U = {
  capitania: ['11111111-1111-4111-8111-111111111111', 'capitania'],
  vice: ['22222222-2222-4222-8222-222222222222', 'vice-capitania'],
  gerente: ['33333333-3333-4333-8333-333333333333', 'gerente'],
  autora: ['44444444-4444-4444-8444-444444444444', 'membro'],
  outro: ['55555555-5555-4555-8555-555555555555', 'membro'],
  selo: ['66666666-6666-4666-8666-666666666666', 'membro'],
  liderRh: ['77777777-7777-4777-8777-777777777777', 'lider_subsistema'],
  orientador: ['88888888-8888-4888-8888-888888888888', 'orientador'],
  liderSecundario: ['99999999-9999-4999-8999-999999999999', 'lider_subsistema'],
  membroRh: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'membro'],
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
await db.exec(`
  insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader)
  select '${U.liderRh[0]}', id, true, false
  from public.gestao_nucleos where slug = 'recursos-humanos';
  insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader)
  select '${U.liderSecundario[0]}', id, true, false
  from public.gestao_nucleos
  where slug = 'qualidade-processos-gestao-conhecimento';
  insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader)
  select '${U.liderSecundario[0]}', id, false, false
  from public.gestao_nucleos where slug = 'recursos-humanos';
  insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader)
  select '${U.membroRh[0]}', id, true, false
  from public.gestao_nucleos where slug = 'recursos-humanos';
  insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader)
  select '${U.capitania[0]}', id, true, false
  from public.gestao_nucleos where slug = 'recursos-humanos';
  insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader)
  select '${U.gerente[0]}', id, true, false
  from public.gestao_nucleos where slug = 'recursos-humanos';
`);

const migration = readFileSync(
  `${root}/supabase/migrations/0055_naab.sql`, 'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0055 aplicada duas vezes');
const migration76 = readFileSync(
  `${root}/supabase/migrations/0076_naab_lideranca_rh.sql`, 'utf8');
await db.exec(migration76);
await db.exec(migration76);
console.log('0076 aplicada duas vezes');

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

// Autora registra; autoria é forçada para a sessão.
const created = await asUser(U.autora[0], `
  select public.naab_create_case(
    'ocorrencia_comigo', 'Registro de teste',
    'Texto do registro de teste do NAAB.', 'preciso_resposta', false)
    as id`);
const caseId = created.rows[0].id;
assert.ok(caseId);
console.log('registro criado pela autora');

// Leitura por cargo: só autora e liderança de RH.
const titlesOf = async (id) => (await asUser(id,
  'select title from public.naab_cases order by title')).rows
  .map((r) => r.title);
assert.deepEqual(await titlesOf(U.autora[0]), ['Registro de teste']);
assert.deepEqual(await titlesOf(U.liderRh[0]), ['Registro de teste']);
for (const key of ['capitania', 'vice', 'gerente', 'selo', 'outro',
  'orientador', 'liderSecundario', 'membroRh']) {
  assert.deepEqual(await titlesOf(U[key][0]), [],
    `${key} não lê registro alheio do NAAB`);
}
console.log('leitura só de autoria e liderança de RH em todos os cargos');

// Escrita direta revogada e RPC da liderança recusada para os demais.
for (const key of ['capitania', 'vice', 'gerente', 'selo', 'outro']) {
  await failsAs(U[key][0], `
    insert into public.naab_cases (author_id, category, title, body)
    values ('${U[key][0]}', 'outro', 'Direto', 'Texto direto aqui.')`,
  /permission denied/i);
  await failsAs(U[key][0], `
    select public.naab_set_case_status('${caseId}', 'concluido')`,
  /NAAB/);
  await failsAs(U[key][0], `
    select public.naab_add_message('${caseId}', 'Mensagem alheia')`,
  /NAAB/);
  await failsAs(U[key][0], 'select public.naab_leader_summary()', /NAAB/);
}
console.log('escrita direta e RPC alheia recusadas');

// Liderança responde na conversa; primeira resposta e estado andam.
await asUser(U.liderRh[0], `
  select public.naab_add_message(
    '${caseId}', 'Recebido. Vamos conversar sobre isso.')`);
const afterReply = await asUser(U.autora[0], `
  select status, first_response_at is not null as respondeu
  from public.naab_cases where id = '${caseId}'`);
assert.equal(afterReply.rows[0].status, 'em_acolhimento');
assert.equal(afterReply.rows[0].respondeu, true);
for (const key of ['capitania', 'vice', 'gerente', 'selo', 'outro']) {
  const msgs = await asUser(U[key][0],
    'select body from public.naab_messages');
  assert.deepEqual(msgs.rows, [], `${key} não lê a conversa`);
}
console.log('conversa só entre autoria e liderança de RH');

// Encaminhamento sem consentimento é recusado; com consentimento,
// registra destino sem liberar leitura para Capitania.
await failsAs(U.liderRh[0], `
  select public.naab_mark_forwarded('${caseId}', 'Capitania')`,
/consentimento/);
await asUser(U.autora[0],
  `select public.naab_set_consent('${caseId}', true)`);
await asUser(U.liderRh[0], `
  select public.naab_mark_forwarded('${caseId}', 'Capitania')`);
assert.deepEqual(await titlesOf(U.capitania[0]), [],
  'encaminhar não libera leitura da Capitania');
console.log('encaminhamento só com consentimento, sem liberar leitura');

// Horário: só liderança publica; local e link escondidos de quem
// não reservou; reserva atômica; segunda reserva recusada.
for (const key of ['gerente', 'capitania', 'selo', 'liderSecundario',
  'membroRh']) {
  await failsAs(U[key][0], `
    select public.naab_publish_slot(
      now() + interval '2 days', now() + interval '2 days 1 hour',
      'ambos', 'Sala')`, /NAAB/);
}
const slot = await asUser(U.liderRh[0], `
  select public.naab_publish_slot(
    now() + interval '2 days', now() + interval '2 days 1 hour',
    'ambos', 'Sala da equipe ou link combinado') as id`);
const slotId = slot.rows[0].id;
const listAs = async (id) => (await asUser(id,
  'select public.naab_list_slots() as slots')).rows[0].slots;
const outroList = await listAs(U.outro[0]);
assert.equal(outroList.length, 1);
assert.equal(outroList[0].meeting_detail, null,
  'quem não reservou não vê local nem link');
assert.equal(outroList[0].booked_by, null);
await asUser(U.autora[0], `
  select public.naab_book_slot('${slotId}', 'virtual', '${caseId}')`);
await failsAs(U.outro[0], `
  select public.naab_book_slot('${slotId}', 'presencial', null)`,
/indisponivel|indisponível/);
const autoraList = await listAs(U.autora[0]);
assert.equal(autoraList[0].booked_by_me, true);
assert.match(autoraList[0].meeting_detail, /Sala da equipe/);
const capitaniaList = await listAs(U.capitania[0]);
assert.equal(capitaniaList[0].meeting_detail, null,
  'Capitania não vê local nem link de conversa alheia');
assert.equal(capitaniaList[0].booked_by, null,
  'Capitania não vê quem reservou');
await failsAs(U.outro[0],
  'select * from public.naab_slots', /permission denied/i);
console.log('horário com local escondido e reserva atômica');

// Indicador agregado só da liderança, sem conteúdo.
const summary = (await asUser(U.liderRh[0],
  'select public.naab_leader_summary() as s')).rows[0].s;
assert.equal(summary.by_status.em_acolhimento, 1);
assert.equal(summary.slots_booked_upcoming, 1);
assert.ok(!JSON.stringify(summary).includes('Registro de teste'));
assert.ok(!JSON.stringify(summary).includes(U.autora[0]));

// Autora encerra e reabre; liderança conclui; encerrado não recebe
// mensagem. Nenhum log genérico com o registro foi gravado.
await asUser(U.autora[0], `
  select public.naab_set_case_status(
    '${caseId}', 'encerrado_pela_pessoa')`);
await failsAs(U.liderRh[0], `
  select public.naab_add_message('${caseId}', 'Ainda aqui?')`, /NAAB/);
await asUser(U.autora[0],
  `select public.naab_set_case_status('${caseId}', 'recebido')`);
await asUser(U.liderRh[0],
  `select public.naab_set_case_status('${caseId}', 'concluido')`);
const audit = await db.query(`
  select count(*)::int as total from public.audit_logs
  where table_name like 'naab%'`);
assert.equal(audit.rows[0].total, 0,
  'sem log genérico do NAAB legível por selo');
console.log('estados, indicador agregado e ausência de log conferidos');
console.log('0055 e 0076 provadas em Postgres descartável.');
