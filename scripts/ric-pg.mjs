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

// ---------------------------------------------------------------------------
// 0071: taxonomia nova do RIC (T1). Segunda base descartável, com a
// baseline inteira até a 0070, as 53 ideias no estado da planilha
// importada (35 sem tipo, 18 com o tipo antigo, impacto vazio) e
// ideias extras no vocabulário antigo. A 0071 roda duas vezes: a
// segunda não pode duplicar evento nem mudar classificação.
// ---------------------------------------------------------------------------
const db2 = await PGlite.create({ extensions: { pgcrypto } });
await db2.exec(`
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
const marker0071 = '-- 0071_ric_taxonomia_tipos_beneficio.sql (anexada a baseline)';
const baseline0070 = baselineFull.slice(0, baselineFull.indexOf(marker0071))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db2.exec(baseline0070);
console.log('baseline até 0070 aplicada (prova da 0071)');

for (const [key, [id, role]] of Object.entries(U)) {
  await db2.exec(`
    insert into auth.users (id, email) values ('${id}', '${key}@teste.local');
    insert into public.profiles (id, full_name, email, status)
      values ('${id}', '${key} teste', '${key}@teste.local', 'ativo')
      on conflict (id) do update set status = 'ativo';
    insert into public.user_roles (user_id, role_id)
      select '${id}', id from public.roles where slug = '${role}';
  `);
}

// As 53 no estado importado: tipo antigo declarado ou sem tipo,
// benefício vazio, todas em espera. Impacto antigo só em três ideias
// de teste e nas extras, para provar a conversão declarada.
await db2.exec(`
  insert into public.ideas (ric_number, title, author_id, change_type, status)
  select n, 'Ideia ' || n || ' teste', '${U.membro[0]}', old_type, 'em_espera'
  from (values
    (1, null),
    (2, null),
    (3, null),
    (4, null),
    (5, null),
    (6, null),
    (7, null),
    (8, null),
    (9, null),
    (10, null),
    (11, null),
    (12, null),
    (13, null),
    (14, null),
    (15, null),
    (16, null),
    (17, null),
    (18, null),
    (19, null),
    (20, null),
    (21, null),
    (22, null),
    (23, null),
    (24, null),
    (25, null),
    (26, null),
    (27, null),
    (28, null),
    (29, null),
    (30, null),
    (31, null),
    (32, null),
    (33, null),
    (34, null),
    (35, null),
    (36, 'ferramenta_dispositivo'),
    (37, 'processo'),
    (38, 'politica_estatuto'),
    (39, 'ferramenta_dispositivo'),
    (40, 'design_projeto'),
    (41, 'ferramenta_dispositivo'),
    (42, 'ferramenta_dispositivo'),
    (43, 'ferramenta_dispositivo'),
    (44, 'ferramenta_dispositivo'),
    (45, 'processo'),
    (46, 'processo'),
    (47, 'ferramenta_dispositivo'),
    (48, 'design_projeto'),
    (49, 'design_projeto'),
    (50, 'politica_estatuto'),
    (51, 'design_projeto'),
    (52, 'ferramenta_dispositivo'),
    (53, 'processo')
  ) as seed (n, old_type);
  update public.ideas set impact_categories = array['marketing', 'manufatura']
   where ric_number = 3;
  update public.ideas
     set impact_categories = array['organizacional', 'manufatura', 'custo', 'performance']
   where ric_number = 4;
  update public.ideas set impact_categories = array['qualidade']
   where ric_number = 5;
  insert into public.ideas
    (ric_number, title, author_id, change_type, impact_categories, status)
  values
    (54, 'Extra ferramenta teste', '${U.membro[0]}',
     'ferramenta_dispositivo', array['marketing'], 'em_espera'),
    (55, 'Extra processo teste', '${U.membro[0]}',
     'processo', '{}', 'em_espera');
`);
await db2.exec(
  "select setval('public.ideas_ric_number_seq', 100, false)");

const migration0071 = readFileSync(
  `${root}/supabase/migrations/0071_ric_taxonomia_tipos_beneficio.sql`, 'utf8');
await db2.exec(migration0071);
const eventsAfterFirst = await db2.query(
  `select count(*)::int as total from public.idea_events
    where event_type = 'classificacao'`);
await db2.exec(migration0071);
const eventsAfterSecond = await db2.query(
  `select count(*)::int as total from public.idea_events
    where event_type = 'classificacao'`);
assert.equal(eventsAfterSecond.rows[0].total, eventsAfterFirst.rows[0].total);
// 53 reclassificadas + 2 extras genéricas + 3 conversões de benefício
// (nº 3, nº 4 e a extra 54). Nº 5 já estava em qualidade: sem evento.
assert.equal(eventsAfterFirst.rows[0].total, 58);
console.log('0071 aplicada duas vezes sem duplicar evento de classificação');

const distribution = await db2.query(
  `select change_type, count(*)::int as total from public.ideas
    where ric_number between 1 and 53
    group by change_type order by change_type`);
assert.deepEqual(
  Object.fromEntries(distribution.rows.map((r) => [r.change_type, r.total])),
  {
    carro: 11, comunidade: 2, conhecimento: 7, oficina: 15,
    pessoas_regras: 6, processo_gestao: 12,
  });
const spot = await db2.query(
  `select ric_number, change_type, status, impact_categories
     from public.ideas where ric_number in (1, 16, 29, 36, 42, 43, 46, 53)
     order by ric_number`);
assert.deepEqual(spot.rows.map((r) => [r.ric_number, r.change_type]), [
  [1, 'processo_gestao'], [16, 'processo_gestao'], [29, 'processo_gestao'],
  [36, 'oficina'], [42, 'processo_gestao'], [43, 'conhecimento'],
  [46, 'oficina'], [53, 'comunidade'],
]);
// Ideias sobre o próprio RIC não viram implementadas pela migration.
assert.ok(spot.rows.every((r) => r.status === 'em_espera'));
// Benefício nasce vazio nas 53, salvo o impacto antigo convertido.
assert.ok(spot.rows.every((r) => r.impact_categories.length === 0));
console.log('53 reclassificadas pelo apêndice, status intacto, benefício vazio');

const benefits = await db2.query(
  `select ric_number, change_type, impact_categories from public.ideas
    where ric_number in (3, 4, 5, 54, 55) order by ric_number`);
assert.deepEqual(benefits.rows.map((r) => r.impact_categories), [
  ['visibilidade'], ['custo', 'performance'], ['qualidade'],
  ['visibilidade'], [],
]);
assert.deepEqual(benefits.rows.map((r) => r.change_type), [
  'oficina', 'carro', 'processo_gestao', 'oficina', 'processo_gestao',
]);
const benefitEvent = await db2.query(
  `select e.detail from public.idea_events e
     join public.ideas i on i.id = e.idea_id
    where i.ric_number = 4 and e.event_type = 'classificacao'
      and e.detail like 'Benefício%'`);
assert.match(benefitEvent.rows[0].detail, /impacto antigo \[.*organizacional.*\] virou \[performance, custo\]/);
assert.match(benefitEvent.rows[0].detail, /teto é de 2/);
const typeEvent = await db2.query(
  `select e.detail from public.idea_events e
     join public.ideas i on i.id = e.idea_id
    where i.ric_number = 42 and e.event_type = 'classificacao'`);
assert.match(typeEvent.rows[0].detail,
  /de Ferramenta\/dispositivo \(ferramenta_dispositivo\) para Processo e gestão \(processo_gestao\)/);
console.log('benefício convertido com declaração e teto de 2 aplicado');

async function asUser2(id, sql) {
  await db2.exec(
    `set role authenticated; select set_config('test.uid', '${id}', false);`);
  try {
    return await db2.query(sql);
  } finally {
    await db2.exec('reset role;');
  }
}

// Constraint nova: tipo fora dos seis e benefício acima do teto ou
// fora dos seis não gravam. Vocabulário antigo é traduzido pelo
// gatilho, para tela antiga não quebrar entre o SQL e o deploy.
await assert.rejects(
  asUser2(U.membro[0], `
    insert into public.ideas (title, author_id, change_type)
    values ('Tipo inválido', '${U.membro[0]}', 'outro')`),
  /ideas_change_type_check/);
await assert.rejects(
  asUser2(U.membro[0], `
    insert into public.ideas (title, author_id, impact_categories)
    values ('Benefício demais', '${U.membro[0]}',
            array['custo', 'tempo', 'qualidade'])`),
  /no máximo 2/);
await assert.rejects(
  asUser2(U.membro[0], `
    insert into public.ideas (title, author_id, impact_categories)
    values ('Benefício inválido', '${U.membro[0]}', array['outro'])`),
  /ideas_impact_check/);
const legacy = await asUser2(U.membro[0], `
  insert into public.ideas
    (title, author_id, change_type, impact_categories, status)
  values ('Tela antiga teste', '${U.membro[0]}',
          'ferramenta_dispositivo', array['marketing', 'manufatura'],
          'em_espera')
  returning change_type, impact_categories`);
assert.equal(legacy.rows[0].change_type, 'oficina');
assert.deepEqual(legacy.rows[0].impact_categories, ['visibilidade']);
console.log('constraints novas e tradução do vocabulário antigo no gatilho');

// Relacionadas: vínculo válido, autor edita, terceiro não, própria
// ideia e id inexistente recusados, exclusão limpa o vínculo.
const pair = await db2.query(
  `select id, ric_number from public.ideas
    where ric_number in (36, 46) order by ric_number`);
const [idea36, idea46] = pair.rows.map((r) => r.id);
const linked = await asUser2(U.membro[0], `
  update public.ideas set related_idea_ids = array['${idea46}']::uuid[]
   where id = '${idea36}' returning related_idea_ids`);
assert.deepEqual(linked.rows[0].related_idea_ids, [idea46]);
const foreign = await asUser2(U.trainee[0], `
  update public.ideas set related_idea_ids = '{}'
   where id = '${idea36}' returning id`);
assert.equal(foreign.rows.length, 0);
await assert.rejects(
  asUser2(U.membro[0], `
    update public.ideas set related_idea_ids = array['${idea36}']::uuid[]
     where id = '${idea36}'`),
  /relacionada a ela mesma/);
await assert.rejects(
  asUser2(U.membro[0], `
    update public.ideas
       set related_idea_ids = array['99999999-9999-4999-8999-999999999999']::uuid[]
     where id = '${idea36}'`),
  /relacionada não encontrada/);
await db2.exec(`delete from public.ideas where id = '${idea46}'`);
const cleaned = await db2.query(
  `select related_idea_ids from public.ideas where id = '${idea36}'`);
assert.deepEqual(cleaned.rows[0].related_idea_ids, []);
console.log('relacionadas com RLS de ideas, validação e limpeza na exclusão');

// Importação pelo RPC aceita vocabulário antigo e novo, com teto.
const importRows = JSON.stringify([{
  ric_number: 60, title: 'Importada antiga teste', status: 'em_espera',
  change_type: 'ferramenta_dispositivo',
  impact_categories: ['marketing', 'manufatura', 'custo'],
}, {
  ric_number: 61, title: 'Importada nova teste', status: 'em_espera',
  change_type: 'comunidade', impact_categories: ['visibilidade'],
}]);
await asUser2(U.capitania[0],
  `select public.import_ric_ideas('${importRows}'::jsonb)`);
const imported0071 = await db2.query(
  `select ric_number, change_type, impact_categories from public.ideas
    where ric_number in (60, 61) order by ric_number`);
assert.deepEqual(imported0071.rows.map(
  (r) => [r.change_type, r.impact_categories]), [
  ['oficina', ['custo', 'visibilidade']],
  ['comunidade', ['visibilidade']],
]);
console.log('importação aceita vocabulário antigo e novo no banco');
console.log('0071 provada em Postgres descartável.');
// 0072: classificação completa. Preenchimento humano simulado antes:
// benefício manual na nº 6 e subsistema manual na nº 3, que na tabela
// é Geral. As nº 3, 4 e 5 já têm benefício da conversão da 0071.
await db2.exec(`
  update public.ideas set impact_categories = array['visibilidade']
   where ric_number = 6;
  update public.ideas
     set subsystem_id = (select id from public.subsystems where slug = 'freios')
   where ric_number = 3;`);
const migration0072 = readFileSync(
  `${root}/supabase/migrations/0072_ric_classificacao_completa.sql`, 'utf8');
await db2.exec(migration0072);
const events0072First = await db2.query(
  `select count(*)::int as total from public.idea_events
    where event_type = 'classificacao'
      and detail like 'Classificação completa do RIC (0072)%'`);
await db2.exec(migration0072);
const events0072Second = await db2.query(
  `select count(*)::int as total from public.idea_events
    where event_type = 'classificacao'
      and detail like 'Classificação completa do RIC (0072)%'`);
// 51 eventos: a nº 3 já tinha benefício e subsistema, nada a
// preencher, e a nº 46 foi excluída acima na prova de relacionadas.
assert.equal(events0072First.rows[0].total, 51);
assert.equal(events0072Second.rows[0].total, 51);
const filled = await db2.query(
  `select count(*)::int as total from public.ideas
    where ric_number between 1 and 53
      and cardinality(impact_categories) > 0`);
assert.equal(filled.rows[0].total, 52);
const preserved = await db2.query(
  `select i.ric_number, i.impact_categories, s.slug
     from public.ideas i
     left join public.subsystems s on s.id = i.subsystem_id
    where i.ric_number in (3, 6) order by i.ric_number`);
assert.deepEqual(preserved.rows.map(
  (r) => [r.ric_number, r.impact_categories, r.slug]), [
  [3, ['visibilidade'], 'freios'],
  [6, ['visibilidade'], 'gestao'],
]);
const subsystemDistribution = await db2.query(
  `select coalesce(s.slug, 'geral') as slug, count(*)::int as total
     from public.ideas i
     left join public.subsystems s on s.id = i.subsystem_id
    where i.ric_number between 1 and 53
    group by coalesce(s.slug, 'geral')`);
assert.deepEqual(
  Object.fromEntries(subsystemDistribution.rows.map((r) => [r.slug, r.total])),
  {
    gestao: 20, geral: 13, 'suspensao-direcao': 8, powertrain: 4,
    freios: 4, estrutura: 2, eletronica: 1,
  });
console.log('0072 aplicada duas vezes, benefício e subsistema preenchidos sem sobrescrever o manual');
console.log('0072 provada em Postgres descartável.');
