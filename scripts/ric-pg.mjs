// Prova da 0058 em Postgres descartável (PGlite WASM): RIC como fonte
// única com autor e adotante vinculados, categorias em dois eixos,
// custo, importação conferida idempotente preservando o número,
// decisão e feedbacks na ideia, pauta no Calendário, materiais no
// bucket privado, transições guardadas e apoio reativando ideia velha.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/ric-pg.mjs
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
const marker = '-- 0058_ric_fonte_unica.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0057 aplicada');

const U = {
  capitania: ['11111111-1111-4111-8111-111111111111', 'capitania'],
  lider: ['22222222-2222-4222-8222-222222222222', 'lider_subsistema'],
  membro: ['55555555-5555-4555-8555-555555555555', 'membro'],
  trainee: ['66666666-6666-4666-8666-666666666666', 'trainee'],
};
for (const [key, [id, role]] of Object.entries(U)) {
  await db.exec(`
    insert into auth.users (id, email) values ('${id}', '${key}@teste.local');
    insert into public.profiles (id, full_name, email, status)
      values ('${id}', '${key} teste', '${key}@teste.local', 'ativo')
      on conflict (id) do update set status = 'ativo';
    insert into public.user_roles (user_id, role_id)
      select '${id}', id from public.roles where slug = '${role}';
  `);
}
// Liderança do núcleo Qualidade: responsável do RIC por função.
await db.exec(`
  insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader)
    select '${U.lider[0]}', id, true, true from public.gestao_nucleos
     where slug = 'qualidade-processos-gestao-conhecimento'
  on conflict (user_id, nucleo_id) do update set is_leader = true;
`);

// Ideia antiga em espera há 40 dias: a 0058 não pode perder nem
// renumerar, e o apoio tem de reativar o relógio.
const oldIdea = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
await db.exec(`
  insert into public.ideas
    (id, title, author_id, author_name, author_role, status,
     waiting_since, created_at)
  values ('${oldIdea}', 'Ideia antiga teste', '${U.membro[0]}',
          'membro teste', 'membro', 'em_espera',
          now() - interval '40 days', now() - interval '40 days');
`);

const migration = readFileSync(
  `${root}/supabase/migrations/0058_ric_fonte_unica.sql`, 'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0058 aplicada duas vezes');

async function asUser(id, sql) {
  await db.exec(
    `set role authenticated; select set_config('test.uid', '${id}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}

const responsible = await db.query(
  'select public.ric_responsible_ids() as id');
assert.deepEqual(responsible.rows.map((r) => r.id), [U.lider[0]]);
console.log('responsável do RIC é a liderança de Qualidade');

// Submissão interna com categorias e custo; responsável é avisado.
const submitted = await asUser(U.membro[0], `
  insert into public.ideas
    (title, description, author_id, author_name, author_role,
     change_type, impact_categories, estimated_cost, status)
  values ('Documento de capacitação padronizado', 'Descrição teste',
          '${U.membro[0]}', 'membro teste', 'membro', 'processo',
          array['qualidade', 'qualidade', 'organizacional'], 250,
          'em_espera')
  returning id, ric_number, impact_categories`);
const ideaId = submitted.rows[0].id;
assert.deepEqual(submitted.rows[0].impact_categories,
  ['organizacional', 'qualidade']);
const notices = await db.query(
  `select count(*)::int as total from public.notifications
    where user_id = '${U.lider[0]}' and title = 'Nova ideia no RIC'`);
assert.equal(notices.rows[0].total, 1);
await assert.rejects(
  asUser(U.membro[0], `
    insert into public.ideas (title, author_id, change_type)
    values ('Tipo inválido', '${U.membro[0]}', 'outro')`),
  /ideas_change_type_check/);
console.log('submissão com categorias, custo e aviso ao responsável');

// Adoção vinculada ao membro, sem digitar nome e cargo.
const adopted = await asUser(U.trainee[0],
  `select adopter_id, adopter_name, adopter_role, status
     from public.adopt_idea('${ideaId}')`);
assert.equal(adopted.rows[0].adopter_id, U.trainee[0]);
assert.equal(adopted.rows[0].adopter_role, 'trainee');
assert.equal(adopted.rows[0].status, 'desenvolvimento');
console.log('adoção vinculada ao perfil de quem adota');

// Adotante sem knowledge.manage edita os campos do template (RLS).
const templated = await asUser(U.trainee[0], `
  update public.ideas
     set objective = 'Objetivo do adotante', next_steps = 'Apresentar'
   where id = '${ideaId}'
  returning objective`);
assert.equal(templated.rows[0].objective, 'Objetivo do adotante');
console.log('adotante edita o template pela RLS');

// Pauta no Calendário e decisão registrada na ideia.
const scheduled = await asUser(U.trainee[0], `
  select presentation_event_id from public.schedule_ric_presentation(
    '${ideaId}', now() + interval '3 days', null, 'Sala teste')`);
assert.ok(scheduled.rows[0].presentation_event_id);
const decided = await asUser(U.lider[0], `
  select status from public.record_ric_decision(
    '${ideaId}', 'aprovada', 'Aprovada com prazo de teste.')`);
assert.equal(decided.rows[0].status, 'execucao');
await asUser(U.membro[0],
  `select public.add_ric_feedback('${ideaId}', 'Feedback da reunião.')`);
const events = await asUser(U.membro[0],
  `select event_type from public.idea_events
    where idea_id = '${ideaId}' order by created_at`);
assert.deepEqual(events.rows.map((r) => r.event_type),
  ['submetida', 'adotada', 'apresentacao', 'decisao', 'feedback']);
console.log('pauta, decisão e feedback registrados na ideia');

// Material no bucket privado: dono anexa, terceiro não apaga.
const bucket = await db.query(
  "select public from storage.buckets where id = 'ric-materiais'");
assert.equal(bucket.rows[0].public, false);
const attachment = await asUser(U.membro[0], `
  insert into public.idea_attachments
    (idea_id, kind, file_name, storage_path, uploaded_by)
  values ('${ideaId}', 'apresentacao', 'slides.pdf',
          'ideias/${ideaId}/slides.pdf', '${U.membro[0]}')
  returning id`);
await asUser(U.trainee[0],
  `delete from public.idea_attachments where id = '${attachment.rows[0].id}'`);
const stillThere = await db.query(
  `select count(*)::int as total from public.idea_attachments
    where id = '${attachment.rows[0].id}'`);
assert.equal(stillThere.rows[0].total, 1);
console.log('material ligado à ideia e protegido de exclusão alheia');

// Transição fora do fluxo é recusada para quem não modera.
const traineeIdea = await asUser(U.trainee[0], `
  insert into public.ideas (title, author_id, status)
  values ('Ideia do trainee', '${U.trainee[0]}', 'em_espera')
  returning id`);
await assert.rejects(
  asUser(U.trainee[0], `
    update public.ideas set status = 'execucao'
     where id = '${traineeIdea.rows[0].id}'`),
  /Transição de status fora do fluxo/);
console.log('transição guardada no banco');

// Apoio reativa a ideia velha.
await asUser(U.capitania[0], `
  insert into public.idea_votes (idea_id, user_id)
  values ('${oldIdea}', '${U.capitania[0]}')`);
const reactivated = await db.query(
  `select waiting_since > now() - interval '1 day' as fresh
     from public.ideas where id = '${oldIdea}'`);
assert.equal(reactivated.rows[0].fresh, true);
console.log('apoio reativou a ideia velha');

// Importação conferida: só quem modera, número preservado,
// categoria recuperada e idempotente ao rodar de novo.
const rows = JSON.stringify([{
  ric_number: 42, title: 'Ideia importada teste',
  description: 'Da planilha', created_at: '2026-10-01T12:00:00.000Z',
  author_name: 'Autora Histórica', author_role: 'lider',
  status: 'desenvolvimento', adopter_name: 'Desenvolvedor Histórico',
  change_type: 'processo', impact_categories: ['qualidade'],
  estimated_cost: 100,
}, {
  ric_number: null, title: 'Ideia sem número teste',
  import_key: 'ric-sem-numero:ideia sem numero teste|||',
  status: 'em_espera', impact_categories: [],
}]);
await assert.rejects(
  asUser(U.trainee[0],
    `select public.import_ric_ideas('${rows}'::jsonb)`),
  /Importação do RIC/);
const first = await asUser(U.capitania[0],
  `select public.import_ric_ideas('${rows}'::jsonb) as result`);
assert.deepEqual(first.rows[0].result,
  { created: 2, updated: 0, skipped: 0 });
const second = await asUser(U.capitania[0],
  `select public.import_ric_ideas('${rows}'::jsonb) as result`);
assert.deepEqual(second.rows[0].result,
  { created: 0, updated: 2, skipped: 0 });
const unnumbered = await db.query(
  `select count(*)::int as total from public.ideas
    where import_key = 'ric-sem-numero:ideia sem numero teste|||'`);
assert.equal(unnumbered.rows[0].total, 1);
const imported = await db.query(
  `select count(*)::int as total, max(ric_number) as max_number
     from public.ideas where ric_number = 42`);
assert.equal(imported.rows[0].total, 1);
const nextNumber = await asUser(U.membro[0], `
  insert into public.ideas (title, author_id, status)
  values ('Depois da importação', '${U.membro[0]}', 'em_espera')
  returning ric_number`);
assert.ok(nextNumber.rows[0].ric_number > 42);
console.log('importação idempotente pelo número e pela chave sem número');
console.log('0058 provada em Postgres descartável.');
