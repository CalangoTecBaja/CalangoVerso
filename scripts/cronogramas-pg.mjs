// Prova das 0060 a 0064 em Postgres descartável (PGlite WASM):
// RIC vira projeto com tarefas rascunho, macro com data alvo e
// catálogo, linha de base imutável, cadência e WIP, compra com data
// e automações de dependência, marco e compra.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/cronogramas-pg.mjs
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
const marker = '-- 0060_ric_projeto_execucao.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0059 aplicada');

const U = {
  capitania: ['11111111-1111-4111-8111-111111111111', 'capitania'],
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

const subsystem = (await db.query(
  `select id from public.subsystems where slug = 'freios' limit 1`)).rows[0]
  ?? (await db.query('select id from public.subsystems limit 1')).rows[0];
assert.ok(subsystem, 'subsistema semeado existe');
const prototypeId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ideaId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
await db.exec(`
  insert into public.prototypes (id, name, status)
  values ('${prototypeId}', 'CL-04 teste', 'Em projeto');
  insert into public.ideas
    (id, title, description, subsystem_id, author_id, author_name,
     author_role, adopter_id, adopter_name, adopter_role, adopted_at,
     status, objective, action_steps, implementation_date,
     estimated_cost)
  values ('${ideaId}', 'Oficina itinerante teste', 'Descrição',
          '${subsystem.id}', '${U.membro[0]}', 'membro teste', 'membro',
          '${U.membro[0]}', 'membro teste', 'membro', now(),
          'execucao', 'Levar a oficina', E'1. Medir\n- Soldar\nTestar',
          '2027-02-01', 150);
`);

const names = [
  '0060_ric_projeto_execucao.sql',
  '0061_macro_prototipo.sql',
  '0062_linha_de_base.sql',
  '0063_cadencia_semanal_wip.sql',
  '0064_compras_datas_automacoes.sql',
];
for (const name of names) {
  const sql = readFileSync(`${root}/supabase/migrations/${name}`, 'utf8');
  await db.exec(sql);
  await db.exec(sql);
}
console.log('0060 a 0064 aplicadas duas vezes, idempotentes');

async function asUser(id, sql) {
  await db.exec(
    `select set_config('test.uid', '${id}', false); set role authenticated;`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}

// C1: adotante cria o projeto; passos viram rascunho em cadeia, sem
// prazo nem responsável inventados.
const created = await asUser(U.membro[0],
  `select public.create_project_from_idea(
     '${ideaId}', '${prototypeId}', true) as id`);
const projectId = created.rows[0].id;
assert.ok(projectId);
const drafts = await db.query(
  `select title, status, due_at, assignee_ids, depends_on_ids
     from public.tasks where project_id = '${projectId}'
     order by created_at, title`);
assert.equal(drafts.rows.length, 3);
assert.ok(drafts.rows.every((t) => t.status === 'backlog'
  && t.due_at === null && t.assignee_ids.length === 0));
assert.equal(drafts.rows.filter(
  (t) => t.depends_on_ids.length === 1).length, 2);
const linked = await db.query(
  `select project_id from public.ideas where id = '${ideaId}'`);
assert.equal(linked.rows[0].project_id, projectId);
await assert.rejects(
  asUser(U.membro[0],
    `select public.create_project_from_idea('${ideaId}', null, true)`),
  /ja tem projeto/);
console.log('C1: projeto do RIC com rascunhos em cadeia e vínculo único');

// C1: trainee sem vínculo com a ideia não cria projeto de outra ideia.
const otherIdea = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
await db.exec(`
  insert into public.ideas (id, title, author_id, status)
  values ('${otherIdea}', 'Outra ideia', '${U.membro[0]}', 'execucao');`);
await assert.rejects(
  asUser(U.trainee[0],
    `select public.create_project_from_idea('${otherIdea}', null, true)`),
  /gerencia projetos/);
console.log('C1: quem não tem relação nem permissão não cria');

// C2: catálogo semeado, escrita só da Capitania, data alvo coerente.
const catalog = await db.query(
  'select key from public.schedule_milestone_catalog order by sort_order');
assert.deepEqual(catalog.rows.map((r) => r.key), [
  'projeto_congelado', 'estrutura_pronta', 'carro_montado',
  'carro_andando', 'testes', 'caixa_fechada',
]);
await assert.rejects(
  asUser(U.membro[0], `
    insert into public.schedule_milestone_catalog (key, label)
    values ('freios_sangrados', 'Freios sangrados')`),
  /row-level security/);
await asUser(U.capitania[0], `
  insert into public.schedule_milestone_catalog (key, label, sort_order)
  values ('freios_sangrados', 'Freios sangrados', 6)`);
await assert.rejects(
  db.query(`update public.prototypes
     set target_date = '2027-03-01', target_source = 'competicao'
     where id = '${prototypeId}'`),
  /prototypes_target_consistency_check/);
await db.query(`update public.prototypes
  set target_date = '2027-03-01', target_source = 'manual'
  where id = '${prototypeId}'`);
console.log('C2: catálogo da Capitania e data alvo com origem coerente');

// C3: linha de base nasce de quem gerencia e não aceita edição.
const baselineRow = await asUser(U.capitania[0], `
  insert into public.project_baselines
    (project_id, label, approved_by, snapshot)
  values ('${projectId}', 'Plano aprovado teste', '${U.capitania[0]}',
          '{"project":{"ends_at":"2027-02-01"},"tasks":[]}'::jsonb)
  returning id`);
assert.ok(baselineRow.rows[0].id);
await assert.rejects(
  asUser(U.capitania[0], `
    update public.project_baselines set label = 'Editada'
     where id = '${baselineRow.rows[0].id}'`),
  /permission denied/);
await assert.rejects(
  asUser(U.trainee[0], `
    insert into public.project_baselines
      (project_id, label, approved_by, snapshot)
    values ('${projectId}', 'Foto do trainee', '${U.trainee[0]}',
            '{"project":{},"tasks":[]}'::jsonb)`),
  /row-level security/);
console.log('C3: linha de base imutável e só de quem gerencia projetos');

// C4: WIP e cadência configuráveis pela liderança, leitura da equipe.
await asUser(U.capitania[0], `
  insert into public.subsystem_wip_limits
    (subsystem_id, wip_limit, updated_by)
  values ('${subsystem.id}', 4, '${U.capitania[0]}')`);
await asUser(U.capitania[0], `
  insert into public.schedule_settings
    (week_start_day, person_wip_limit, updated_by)
  values (1, 3, '${U.capitania[0]}')`);
const wipRead = await asUser(U.trainee[0],
  'select wip_limit from public.subsystem_wip_limits');
assert.equal(wipRead.rows[0].wip_limit, 4);
const traineeUpdate = await asUser(U.trainee[0], `
  update public.schedule_settings set person_wip_limit = 9
  returning person_wip_limit`);
assert.equal(traineeUpdate.rows.length, 0);
const settingsAfter = await db.query(
  'select person_wip_limit from public.schedule_settings');
assert.equal(settingsAfter.rows[0].person_wip_limit, 3);
console.log('C4: WIP e cadência com escrita da liderança');

// C5: compra atrasada avisa, dependência liberada avisa, marco em
// risco avisa o dono do projeto.
await db.exec(`
  update public.projects set owner_id = '${U.capitania[0]}'
   where id = '${projectId}';
  insert into public.purchase_requests
    (title, subsystem_id, project_id, estimated_value, status,
     requested_by, needed_by, expected_delivery_at)
  values ('Pastilha teste', '${subsystem.id}', '${projectId}', 100,
          'aprovada', '${U.membro[0]}', '2027-01-10', '2027-01-20');`);
const purchaseNotices = await db.query(
  `select count(*)::int as total from public.notifications
    where title = 'Compra chega depois do necessário'`);
assert.ok(purchaseNotices.rows[0].total >= 1);

const depA = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const depB = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
await db.exec(`
  insert into public.tasks
    (id, title, project_id, subsystem_id, status, assignee_ids)
  values ('${depA}', 'Base teste', '${projectId}', '${subsystem.id}',
          'em_andamento', array['${U.capitania[0]}']::uuid[]),
         ('${depB}', 'Dependente teste', '${projectId}',
          '${subsystem.id}', 'a_fazer',
          array['${U.membro[0]}']::uuid[]);
  update public.tasks set depends_on_ids = array['${depA}']::uuid[]
   where id = '${depB}';
  update public.tasks set status = 'concluido' where id = '${depA}';
  insert into public.tasks
    (title, project_id, subsystem_id, status, is_milestone,
     integration_key, due_at)
  values ('Carro montado', '${projectId}', '${subsystem.id}',
          'a_fazer', true, 'carro_montado',
          (now() at time zone 'America/Bahia') + interval '3 days');`);
const released = await db.query(
  `select count(*)::int as total from public.notifications
    where user_id = '${U.membro[0]}'
      and title = 'Dependência liberada'`);
assert.equal(released.rows[0].total, 1);
const milestoneRisk = await db.query(
  `select count(*)::int as total from public.notifications
    where user_id = '${U.capitania[0]}' and title = 'Marco em risco'`);
assert.ok(milestoneRisk.rows[0].total >= 1);
console.log('C5: avisos de compra, dependência liberada e marco em risco');

console.log('\nProva Postgres dos cronogramas C1 a C5 verde.');
