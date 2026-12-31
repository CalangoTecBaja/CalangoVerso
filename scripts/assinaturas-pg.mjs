// Prova das 0073, 0074, 0080 e 0082 em Postgres descartavel (PGlite
// WASM): documentos e assinaturas. Modelo versionado, coleta
// individual e coletiva, assinatura interna antiga desenhada e
// digitada como historico, fluxo novo baixar copia, assinar no
// Gov e subir o assinado, recusa, dispensa, anulacao,
// lembrete com trava de um por dia, encerramento manual e
// automatico, cancelamento, documento externo, verificacao por
// codigo, exportacao auditada e retencao sem apagar prova.
// Leitura cruzada entre signatarios e negada, selo tecnico sem
// cargo de comando nao le nada, gerente fora do subsistema nao
// cria coleta e o bucket assinaturas nasce privado.
// Requer @electric-sql/pglite fora das dependencias do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/assinaturas-pg.mjs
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
const marker = '-- 0073_documentos_assinaturas.sql (anexada a baseline)';
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline ate 0072 aplicada');

const U = {
  capitania: ['11111111-1111-4111-8111-111111111111', 'capitania'],
  gerente: ['22222222-2222-4222-8222-222222222222', 'gerente'],
  lider: ['33333333-3333-4333-8333-333333333333', 'lider_subsistema'],
  membro: ['44444444-4444-4444-8444-444444444444', 'membro'],
  outro: ['55555555-5555-4555-8555-555555555555', 'membro'],
  trainee: ['66666666-4666-4666-8666-666666666666', 'trainee'],
  selo: ['77777777-7777-4777-8777-777777777777', 'membro'],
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
// Gerente, lider, membro e trainee em Freios; outro e selo em
// Powertrain, para a cerca de escopo ter um fora de verdade.
for (const key of ['gerente', 'lider', 'membro', 'trainee']) {
  await db.exec(`
    insert into public.subsystem_members (user_id, subsystem_id)
    select '${U[key][0]}', id from public.subsystems
    where slug = 'freios';`);
}
for (const key of ['outro', 'selo']) {
  await db.exec(`
    insert into public.subsystem_members (user_id, subsystem_id)
    select '${U[key][0]}', id from public.subsystems
    where slug = 'powertrain';`);
}

const migration = readFileSync(
  `${root}/supabase/migrations/0073_documentos_assinaturas.sql`,
  'utf8');
await db.exec(migration);
await db.exec(migration);
console.log('0073 aplicada duas vezes');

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
const one = async (id, sql) => (await asUser(id, sql)).rows[0];
const scalar = async (sql) => (await db.query(sql)).rows[0];

// Matriz de permissoes: comando com as tres, gerente e lider so
// criar, membro, trainee e selo com nenhuma.
const matrix = (await db.query(`
  select r.slug as role, p.slug as permission
  from public.role_permissions rp
  join public.roles r on r.id = rp.role_id
  join public.permissions p on p.id = rp.permission_id
  where p.slug like 'signatures.%'
  order by r.slug, p.slug`)).rows;
assert.deepEqual(matrix, [
  { role: 'capitania', permission: 'signatures.create' },
  { role: 'capitania', permission: 'signatures.export' },
  { role: 'capitania', permission: 'signatures.manage_all' },
  { role: 'gerente', permission: 'signatures.create' },
  { role: 'lider_subsistema', permission: 'signatures.create' },
  { role: 'vice-capitania', permission: 'signatures.create' },
  { role: 'vice-capitania', permission: 'signatures.export' },
  { role: 'vice-capitania', permission: 'signatures.manage_all' },
]);
const bucket = await scalar(
  `select public from storage.buckets where id = 'assinaturas'`);
assert.equal(bucket.public, false, 'bucket assinaturas privado');
console.log('permissoes por cargo e bucket privado conferidos');

const FIELDS = `'[{"id":"nome","label":"Nome completo",`
  + `"required":true,"visible_to_responsible":true},`
  + `{"id":"segredo","label":"Observacao privada",`
  + `"required":false,"visible_to_responsible":false}]'::jsonb`;
const ACCEPT = `'Li o documento e concordo em assinar `
  + `eletronicamente nesta plataforma.'`;

// Modelo nasce rascunho, coleta de rascunho e recusada, versao
// nova congela hash proprio e ativacao libera a coleta.
const templateId = (await one(U.gerente[0], `
  select public.signature_create_template(
    'Termo de responsabilidade', 'termo', 'ambos', 'pessoal',
    'Eu, {{nome}}, assumo o compromisso.', ${FIELDS},
    'Leia com calma.', 7, 365) as id`)).id;
assert.ok(templateId);
await failsAs(U.gerente[0], `
  select public.signature_create_campaign(
    '${templateId}', null, 'individual',
    array['${U.membro[0]}']::uuid[], now() + interval '7 days',
    'todos', null, false, null, null, null, null)`,
/modelo ativo/);
const version2 = (await one(U.gerente[0], `
  select public.signature_new_template_version(
    '${templateId}', 'Eu, {{nome}}, assumo o compromisso v2.',
    ${FIELDS}) as id`)).id;
assert.ok(version2);
await asUser(U.gerente[0], `
  select public.signature_set_template_status(
    '${templateId}', 'ativo')`);
const hashes = (await db.query(`
  select version, content_hash from public.signature_template_versions
  where template_id = '${templateId}' order by version`)).rows;
assert.equal(hashes.length, 2);
assert.match(hashes[0].content_hash, /^[0-9a-f]{64}$/);
assert.notEqual(hashes[0].content_hash, hashes[1].content_hash);
console.log('modelo rascunho, versao nova com hash e ativacao');

// Cerca de escopo: gerente e lider nao coletam fora de Freios;
// membro e selo nao criam modelo nem coleta.
for (const key of ['gerente', 'lider']) {
  await failsAs(U[key][0], `
    select public.signature_create_campaign(
      '${templateId}', null, 'individual',
      array['${U.outro[0]}']::uuid[], now() + interval '7 days',
      'manual', null, false, null, null, null, null)`,
  /fora do seu subsistema/);
}
for (const key of ['membro', 'trainee', 'selo']) {
  await failsAs(U[key][0], `
    select public.signature_create_template(
      'X', 'termo', 'ambos', 'interno', 'texto', '[]'::jsonb,
      null, null, null)`, /sem permissao/);
}
console.log('cerca de escopo e criacao negada sem permissao');

// Coleta individual do gerente para membro e trainee, regra
// todos, com notificacao para os dois.
const campaignId = (await one(U.gerente[0], `
  select public.signature_create_campaign(
    '${templateId}', null, 'individual',
    array['${U.membro[0]}', '${U.trainee[0]}']::uuid[],
    now() + interval '7 days', 'todos', null, false, null, null,
    null, null) as id`)).id;
const parts = (await db.query(`
  select id, member_id from public.signature_participants
  where campaign_id = '${campaignId}'`)).rows;
const partOf = (key) => parts.find(
  (p) => p.member_id === U[key][0]).id;
const notices = await scalar(`
  select count(*)::int as total from public.notifications
  where title = 'Documento para assinar'`);
assert.equal(notices.total, 2);
const frozen = await scalar(`
  select body_text, verification_code from public.signature_campaigns
  where id = '${campaignId}'`);
assert.match(frozen.body_text, /compromisso v2/);
assert.match(frozen.verification_code, /^CAL-[0-9A-F]{8}$/);
console.log('coleta individual aberta com versao congelada e avisos');

// Leitura cruzada negada: signatario ve so a propria linha,
// outro membro e selo nao veem coleta nem participacao, lider
// ve modelo mas nao a coleta alheia.
const visibleParts = async (key) => (await asUser(U[key][0],
  `select member_id from public.signature_participants
   where campaign_id = '${campaignId}'`)).rows
  .map((r) => r.member_id);
assert.deepEqual(await visibleParts('membro'), [U.membro[0]]);
assert.deepEqual(await visibleParts('trainee'), [U.trainee[0]]);
assert.deepEqual(await visibleParts('outro'), []);
assert.deepEqual(await visibleParts('selo'), []);
assert.deepEqual(await visibleParts('lider'), []);
assert.equal((await visibleParts('gerente')).length, 2);
assert.equal((await visibleParts('capitania')).length, 2);
for (const key of ['outro', 'selo', 'lider']) {
  const rows = (await asUser(U[key][0],
    `select id from public.signature_campaigns
     where id = '${campaignId}'`)).rows;
  assert.deepEqual(rows, [], `${key} nao le a coleta`);
}
const seloTemplates = (await asUser(U.selo[0],
  'select id from public.signature_templates')).rows;
assert.deepEqual(seloTemplates, [], 'selo nao le modelos');
await failsAs(U.capitania[0], `
  insert into public.signature_campaigns
    (title, mode, verification_code)
  values ('Direto', 'individual', 'CAL-DIRETO01')`,
/permission denied/i);
await failsAs(U.gerente[0], `
  update public.signature_participants set status = 'assinado'
  where id = '${partOf('membro')}'`, /permission denied/i);
console.log('leitura cruzada, selo sem leitura e escrita direta negada');

// Abrir, rascunho privado, campo obrigatorio e assinatura
// desenhada idempotente.
await asUser(U.membro[0],
  `select public.signature_participant_open('${partOf('membro')}')`);
await asUser(U.membro[0], `
  select public.signature_participant_draft(
    '${partOf('membro')}', '{"nome":"Membro Teste"}'::jsonb)`);
let status = await scalar(`
  select status from public.signature_participants
  where id = '${partOf('membro')}'`);
assert.equal(status.status, 'preenchendo');
await failsAs(U.trainee[0], `
  select public.signature_participant_draft(
    '${partOf('membro')}', '{"nome":"Invasor"}'::jsonb)`,
/nao encontrada/);
await failsAs(U.membro[0], `
  select public.signature_participant_sign(
    '${partOf('membro')}', '{"segredo":"x"}'::jsonb, 'desenhada',
    '[[1,2],[3,4]]'::jsonb, null, ${ACCEPT})`,
/campo obrigatorio/);
const signSql = `
  select public.signature_participant_sign(
    '${partOf('membro')}',
    '{"nome":"Membro Teste","segredo":"so meu"}'::jsonb,
    'desenhada', '[[1,2],[3,4]]'::jsonb, null, ${ACCEPT}) as id`;
const signatureId = (await one(U.membro[0], signSql)).id;
const againId = (await one(U.membro[0], signSql)).id;
assert.equal(againId, signatureId, 'assinar de novo e idempotente');
const sigCount = await scalar(`
  select count(*)::int as total from public.signature_signatures
  where participant_id = '${partOf('membro')}'`);
assert.equal(sigCount.total, 1);
console.log('abertura, rascunho, obrigatorio e assinatura idempotente');

// Respostas: dono ve tudo, responsavel ve sem campo privado e
// com log de leitura, co-signatario, outro e selo nao leem.
const own = (await one(U.membro[0], `
  select public.signature_get_responses('${partOf('membro')}')
    as r`)).r;
assert.equal(own.segredo, 'so meu');
const seen = (await one(U.gerente[0], `
  select public.signature_get_responses('${partOf('membro')}')
    as r`)).r;
assert.equal(seen.nome, 'Membro Teste');
assert.equal(seen.segredo, undefined,
  'campo visible_to_responsible=false nao vai ao responsavel');
const readLog = await scalar(`
  select count(*)::int as total from public.signature_events
  where campaign_id = '${campaignId}'
    and event_type = 'leitura_respostas'`);
assert.equal(readLog.total, 1, 'leitura de terceiro registrada');
for (const key of ['trainee', 'outro', 'selo', 'lider']) {
  await failsAs(U[key][0], `
    select public.signature_get_responses('${partOf('membro')}')`,
  /sem permissao/);
  const direct = (await asUser(U[key][0],
    'select responses from public.signature_participant_responses'))
    .rows;
  assert.deepEqual(direct, [], `${key} nao le respostas direto`);
}
console.log('respostas so do dono e do responsavel auditado');

// Trainee recusa e a regra todos fecha a coleta sozinha.
await asUser(U.trainee[0], `
  select public.signature_participant_refuse(
    '${partOf('trainee')}', 'Nao concordo com o termo.')`);
status = await scalar(`
  select status from public.signature_campaigns
  where id = '${campaignId}'`);
assert.equal(status.status, 'encerrada',
  'todos resolvidos encerra a coleta');
console.log('recusa registrada e encerramento automatico por todos');

// Coleta coletiva do comando para a equipe toda, minimo 1:
// lembrete com trava, assinatura digitada fecha e expira o resto.
const collectiveId = (await one(U.capitania[0], `
  select public.signature_create_campaign(
    '${templateId}', 'Ciencia coletiva', 'coletivo',
    array['${U.membro[0]}', '${U.outro[0]}']::uuid[],
    now() + interval '3 days', 'minimo', 1, false, null, null,
    null, null) as id`)).id;
const reminded = (await one(U.capitania[0],
  `select public.signature_campaign_remind('${collectiveId}')
     as total`)).total;
assert.equal(reminded, 2);
await failsAs(U.capitania[0],
  `select public.signature_campaign_remind('${collectiveId}')`,
  /um por dia/);
const collectiveParts = (await db.query(`
  select id, member_id from public.signature_participants
  where campaign_id = '${collectiveId}'`)).rows;
const collectiveMembro = collectiveParts.find(
  (p) => p.member_id === U.membro[0]).id;
await asUser(U.membro[0], `
  select public.signature_participant_sign(
    '${collectiveMembro}', '{"nome":"Membro Teste"}'::jsonb,
    'digitada', null, 'Membro Teste', ${ACCEPT})`);
const collectiveState = (await db.query(`
  select c.status as campaign_status, sp.status, sp.member_id
  from public.signature_campaigns c
  join public.signature_participants sp
    on sp.campaign_id = c.id
  where c.id = '${collectiveId}'`)).rows;
assert.equal(collectiveState[0].campaign_status, 'encerrada',
  'minimo atingido encerra a coleta');
assert.equal(collectiveState.find(
  (r) => r.member_id === U.outro[0]).status, 'expirado');
console.log('coletiva com lembrete travado e minimo encerrando');

// Verificacao por codigo: resumo sem conteudo para membro ativo,
// codigo errado nao devolve nada.
const code = (await scalar(`
  select verification_code from public.signature_campaigns
  where id = '${collectiveId}'`)).verification_code;
const verified = (await asUser(U.outro[0],
  `select * from public.signature_verify('${code.toLowerCase()}')`))
  .rows;
assert.equal(verified.length, 1);
assert.equal(verified[0].title, 'Ciencia coletiva');
assert.equal(verified[0].body_text, undefined,
  'verificacao nao mostra conteudo');
assert.deepEqual((await asUser(U.outro[0],
  `select * from public.signature_verify('CAL-00000000')`)).rows,
[]);
console.log('verificacao por codigo sem conteudo');

// Gestao da coleta: dispensar, anular e reassinar, prorrogar,
// adicionar pessoa e encerrar manual.
const managedId = (await one(U.gerente[0], `
  select public.signature_create_campaign(
    '${templateId}', null, 'individual',
    array['${U.membro[0]}', '${U.trainee[0]}']::uuid[],
    now() + interval '7 days', 'manual', null, false, null, null,
    null, null) as id`)).id;
const managedParts = (await db.query(`
  select id, member_id from public.signature_participants
  where campaign_id = '${managedId}'`)).rows;
const managedOf = (key) => managedParts.find(
  (p) => p.member_id === U[key][0]).id;
await failsAs(U.lider[0], `
  select public.signature_campaign_dispense(
    '${managedOf('trainee')}', 'motivo')`, /sem permissao/);
await asUser(U.gerente[0], `
  select public.signature_campaign_dispense(
    '${managedOf('trainee')}', 'Trainee em ferias no periodo.')`);
await asUser(U.membro[0], `
  select public.signature_participant_sign(
    '${managedOf('membro')}', '{"nome":"Errado"}'::jsonb,
    'digitada', null, 'Errado', ${ACCEPT})`);
const newPartId = (await one(U.gerente[0], `
  select public.signature_campaign_annul(
    '${managedOf('membro')}', 'Nome preenchido errado.') as id`)).id;
assert.ok(newPartId && newPartId !== managedOf('membro'));
const annulled = await scalar(`
  select status from public.signature_participants
  where id = '${managedOf('membro')}'`);
assert.equal(annulled.status, 'anulado');
const keptSignature = await scalar(`
  select count(*)::int as total from public.signature_signatures
  where participant_id = '${managedOf('membro')}'`);
assert.equal(keptSignature.total, 1,
  'assinatura anulada continua no historico');
await asUser(U.membro[0], `
  select public.signature_participant_sign(
    '${newPartId}', '{"nome":"Membro Teste"}'::jsonb,
    'digitada', null, 'Membro Teste', ${ACCEPT})`);
await asUser(U.gerente[0], `
  select public.signature_campaign_extend(
    '${managedId}', now() + interval '14 days')`);
const addedId = (await one(U.gerente[0], `
  select public.signature_campaign_add_participant(
    '${managedId}', '${U.lider[0]}',
    'Entrou no subsistema depois da abertura.') as id`)).id;
await asUser(U.gerente[0],
  `select public.signature_campaign_close('${managedId}')`);
await failsAs(U.lider[0], `
  select public.signature_participant_sign(
    '${addedId}', '{"nome":"Lider"}'::jsonb, 'digitada', null,
    'Lider', ${ACCEPT})`, /nao esta aberta/);
console.log('dispensa, anulacao com reassinar, prorrogar e fechar');

// Cancelamento com motivo preserva quem ja assinou.
const cancelId = (await one(U.gerente[0], `
  select public.signature_create_campaign(
    '${templateId}', null, 'coletivo',
    array['${U.membro[0]}']::uuid[], now() + interval '7 days',
    'manual', null, false, null, null, null, null) as id`)).id;
await failsAs(U.gerente[0],
  `select public.signature_campaign_cancel('${cancelId}', '')`,
  /motivo/);
await asUser(U.gerente[0], `
  select public.signature_campaign_cancel(
    '${cancelId}', 'Texto com erro grave, coleta nova a caminho.')`);
const cancelled = await scalar(`
  select c.status as campaign_status, sp.status
  from public.signature_campaigns c
  join public.signature_participants sp on sp.campaign_id = c.id
  where c.id = '${cancelId}'`);
assert.equal(cancelled.campaign_status, 'cancelada');
assert.equal(cancelled.status, 'cancelado');
console.log('cancelamento com motivo registrado');

// Documento externo: coleta sem modelo para leitura e assinatura
// interna, e registro de assinado fora com a mesma cerca.
const externalId = (await one(U.capitania[0], `
  select public.signature_create_campaign(
    null, 'Autorizacao externa', 'individual',
    array['${U.outro[0]}']::uuid[], now() + interval '5 days',
    'manual', null, true, null, null,
    '${U.capitania[0]}/autorizacao.pdf', 'abc123') as id`)).id;
const externalPart = (await scalar(`
  select id from public.signature_participants
  where campaign_id = '${externalId}'`)).id;
await asUser(U.outro[0], `
  select public.signature_participant_sign(
    '${externalPart}', '{}'::jsonb, 'digitada', null, 'Outro',
    ${ACCEPT})`);
await failsAs(U.gerente[0], `
  select public.signature_register_external_signed(
    'Contrato externo', 'contrato',
    array['${U.outro[0]}']::uuid[],
    '${U.gerente[0]}/contrato.pdf', 'def456', null)`,
/fora do seu subsistema/);
const registeredId = (await one(U.gerente[0], `
  select public.signature_register_external_signed(
    'Contrato externo', 'contrato',
    array['${U.membro[0]}']::uuid[],
    '${U.gerente[0]}/contrato.pdf', 'def456',
    'Assinado no servico indicado pela instituicao.') as id`)).id;
const registered = await scalar(`
  select c.status, c.mode, sp.status as participant_status,
         f.kind
  from public.signature_campaigns c
  join public.signature_participants sp on sp.campaign_id = c.id
  join public.signature_files f on f.campaign_id = c.id
  where c.id = '${registeredId}'`);
assert.deepEqual(registered, {
  status: 'encerrada', mode: 'coletivo',
  participant_status: 'assinado', kind: 'externo_assinado',
});
console.log('externo para assinar e assinado fora registrados');

// Arquivos, exportacao e retencao: export so com permissao e
// registrado, arquivo comum legivel pelo participante, selo
// fora, tratativa de retencao sem apagar prova.
await failsAs(U.gerente[0], `
  select public.signature_log_export('${collectiveId}', 'pacote')`,
/sem permissao/);
await asUser(U.capitania[0], `
  select public.signature_log_export(
    '${collectiveId}', 'Pacote com PDF coletivo e planilha.')`);
const exportLog = await scalar(`
  select count(*)::int as total from public.signature_events
  where campaign_id = '${collectiveId}'
    and event_type = 'exportacao'`);
assert.equal(exportLog.total, 1);
const pdfPath = `${U.capitania[0]}/coletivo-${collectiveId}.pdf`;
await asUser(U.capitania[0], `
  select public.signature_register_file(
    '${collectiveId}', null, 'pdf_coletivo', '${pdfPath}',
    'feed42')`);
await db.exec(`
  insert into storage.objects (bucket_id, name)
  values ('assinaturas', '${pdfPath}')`);
for (const key of ['membro', 'outro', 'capitania']) {
  const files = (await asUser(U[key][0],
    `select storage_path from public.signature_files
     where campaign_id = '${collectiveId}'`)).rows;
  assert.equal(files.length, 1, `${key} le o PDF coletivo`);
  const objects = (await asUser(U[key][0],
    `select name from storage.objects
     where bucket_id = 'assinaturas' and name = '${pdfPath}'`)).rows;
  assert.equal(objects.length, 1, `${key} le o objeto do PDF`);
}
for (const key of ['selo', 'lider']) {
  const files = (await asUser(U[key][0],
    `select storage_path from public.signature_files
     where campaign_id = '${collectiveId}'`)).rows;
  assert.deepEqual(files, [], `${key} nao le arquivo da coleta`);
  const objects = (await asUser(U[key][0],
    `select name from storage.objects
     where bucket_id = 'assinaturas' and name = '${pdfPath}'`)).rows;
  assert.deepEqual(objects, [], `${key} nao le o objeto`);
}
// Upload externo so no prefixo da propria conta, delete nenhum.
await asUser(U.gerente[0], `
  insert into storage.objects (bucket_id, name)
  values ('assinaturas', '${U.gerente[0]}/upload.pdf')`);
await failsAs(U.gerente[0], `
  insert into storage.objects (bucket_id, name)
  values ('assinaturas', '${U.membro[0]}/invasao.pdf')`,
/row-level security/i);
const deleted = (await asUser(U.gerente[0], `
  delete from storage.objects
  where bucket_id = 'assinaturas'
    and name = '${U.gerente[0]}/upload.pdf'
  returning name`)).rows;
assert.deepEqual(deleted, [], 'delete de prova nao existe');
await failsAs(U.outro[0], `
  select public.signature_retention_review(
    '${collectiveId}', 'nota')`, /sem permissao/);
await asUser(U.capitania[0], `
  select public.signature_retention_review(
    '${collectiveId}',
    'Revisao anual feita, guarda mantida pela temporada.')`);
const retentionLog = await scalar(`
  select count(*)::int as total from public.signature_events
  where campaign_id = '${collectiveId}'
    and event_type = 'retencao_revisada'`);
assert.equal(retentionLog.total, 1);
console.log('arquivos, exportacao auditada e retencao conferidos');

// Modelo arquivado nao abre coleta nova.
await asUser(U.gerente[0], `
  select public.signature_set_template_status(
    '${templateId}', 'arquivado')`);
await failsAs(U.gerente[0], `
  select public.signature_create_campaign(
    '${templateId}', null, 'individual',
    array['${U.membro[0]}']::uuid[], now() + interval '7 days',
    'manual', null, false, null, null, null, null)`,
/modelo ativo/);
console.log('modelo arquivado fora de coleta nova');

// 0074 (A1 a A4): interruptores, retencao padrao, seis modelos de
// partida em rascunho, fechamento por prazo com trilha, lista de
// signatarios so com interruptor e verificacao ampliada. Aplicada
// duas vezes: idempotente, sem duplicar partida.
const migration0074 = readFileSync(
  `${root}/supabase/migrations/0074_assinaturas_melhorias.sql`,
  'utf8');
await db.exec(migration0074);
await db.exec(migration0074);
console.log('0074 aplicada duas vezes');

const starters = (await db.query(`
  select title, category, allowed_mode, privacy_class, status,
         show_signers, refuse_reason_required, retention_days
  from public.signature_templates
  where is_starter order by title`)).rows;
assert.equal(starters.length, 6, 'seis modelos de partida');
assert.ok(starters.every((s) => s.status === 'rascunho'),
  'partida nasce rascunho, nenhum ativo');
assert.ok(starters.every((s) => s.show_signers === false),
  'mostrar signatarios desligado por padrao nos seis');
assert.ok(starters.every((s) => s.retention_days > 0),
  'retencao padrao gravada nos seis');
const starterVersions = await scalar(`
  select count(*)::int as total
  from public.signature_template_versions v
  join public.signature_templates t on t.id = v.template_id
  where t.is_starter`);
assert.equal(starterVersions.total, 6, 'uma versao por partida');
const presenca = starters.find((s) => s.category === 'Presença');
assert.equal(presenca.retention_days, 730, 'presenca guarda 2 anos');
const ciencia = starters.find((s) => s.category === 'Ciência');
assert.equal(ciencia.retention_days, 1825, 'ciencia guarda 5 anos');
// Modelo antigo sem retencao ganhou o padrao da categoria e a
// coleta antiga ganhou data de guarda.
const oldTemplate = await scalar(`
  select retention_days from public.signature_templates
  where id = '${templateId}'`);
assert.equal(oldTemplate.retention_days, 365,
  'retencao declarada antes nao e sobrescrita');
const oldCampaign = await scalar(`
  select retention_until is not null as tem_guarda
  from public.signature_campaigns where id = '${campaignId}'`);
assert.equal(oldCampaign.tem_guarda, true,
  'coleta antiga ganhou retention_until');
console.log('partida em rascunho e retencao padrao gravada');

// Interruptores: modelo novo, opcoes gravadas, coleta congela
// show_signers, motivo de recusa e instrucao.
const optTemplateId = (await one(U.capitania[0], `
  select public.signature_create_template(
    'Presenca com lista aberta', 'Presença', 'coletivo', 'interno',
    'Registro presenca.', ${FIELDS}, null, 3, null) as id`)).id;
const optRetention = await scalar(`
  select retention_days from public.signature_templates
  where id = '${optTemplateId}'`);
assert.equal(optRetention.retention_days, 730,
  'modelo novo sem retencao ganha padrao da categoria');
await asUser(U.capitania[0], `
  select public.signature_set_template_options(
    '${optTemplateId}', true, true,
    'Assine ao chegar.', 2, null)`);
await asUser(U.capitania[0], `
  select public.signature_set_template_status(
    '${optTemplateId}', 'ativo')`);
const optCampaignId = (await one(U.capitania[0], `
  select public.signature_create_campaign(
    '${optTemplateId}', null, 'coletivo',
    array['${U.membro[0]}', '${U.trainee[0]}']::uuid[],
    now() + interval '2 days', 'manual', null, false, null, null,
    null, null) as id`)).id;
const optCampaign = await scalar(`
  select show_signers, refuse_reason_required, instruction,
         retention_until > now() + interval '700 days' as guarda
  from public.signature_campaigns where id = '${optCampaignId}'`);
assert.deepEqual(optCampaign, {
  show_signers: true, refuse_reason_required: true,
  instruction: 'Assine ao chegar.', guarda: true,
});
const optParts = (await db.query(`
  select id, member_id from public.signature_participants
  where campaign_id = '${optCampaignId}'`)).rows;
const optOf = (key) => optParts.find(
  (p) => p.member_id === U[key][0]).id;
// Lista de signatarios aberta para participante, fechada para
// quem esta fora e para o selo, sem motivo nem resposta.
const signersSeen = (await asUser(U.membro[0], `
  select member_id, status, signed_at
  from public.signature_list_signers('${optCampaignId}')`)).rows;
assert.equal(signersSeen.length, 2);
assert.equal(signersSeen[0].refusal_reason, undefined);
for (const key of ['outro', 'selo']) {
  await failsAs(U[key][0], `
    select * from public.signature_list_signers(
      '${optCampaignId}')`, /nao esta aberta/);
}
// Recusa sem motivo e recusada quando o modelo exige.
await failsAs(U.trainee[0], `
  select public.signature_participant_refuse(
    '${optOf('trainee')}', null)`, /exige o motivo/);
await asUser(U.trainee[0], `
  select public.signature_participant_refuse(
    '${optOf('trainee')}', 'Nao pude comparecer.')`);
console.log('interruptores congelados, lista aberta e motivo exigido');

// Coleta coletiva sem interruptor: lista fechada para signatario.
const closedListId = (await one(U.capitania[0], `
  select public.signature_create_campaign(
    '${optTemplateId}', 'Lista fechada', 'coletivo',
    array['${U.membro[0]}']::uuid[],
    now() + interval '2 days', 'manual', null, false, null, null,
    null, null) as id`)).id;
await db.exec(`
  update public.signature_campaigns set show_signers = false
  where id = '${closedListId}'`);
await failsAs(U.membro[0], `
  select * from public.signature_list_signers('${closedListId}')`,
/nao esta aberta/);
console.log('lista de signatarios fechada sem interruptor');

// Regra por prazo: prazo passado nao abre, assinatura depois do
// prazo e recusada e a varredura fecha com trilha sem ator.
await failsAs(U.capitania[0], `
  select public.signature_create_campaign(
    '${optTemplateId}', 'Prazo passado', 'coletivo',
    array['${U.membro[0]}']::uuid[],
    now() - interval '1 hour', 'prazo', null, false, null, null,
    null, null)`, /prazo futuro/);
const prazoId = (await one(U.capitania[0], `
  select public.signature_create_campaign(
    '${optTemplateId}', 'Ciencia com prazo', 'coletivo',
    array['${U.membro[0]}', '${U.trainee[0]}']::uuid[],
    now() + interval '1 day', 'prazo', null, false, null, null,
    null, null) as id`)).id;
const prazoParts = (await db.query(`
  select id, member_id from public.signature_participants
  where campaign_id = '${prazoId}'`)).rows;
const prazoOf = (key) => prazoParts.find(
  (p) => p.member_id === U[key][0]).id;
await asUser(U.membro[0], `
  select public.signature_participant_sign(
    '${prazoOf('membro')}', '{"nome":"Membro Teste"}'::jsonb,
    'digitada', null, 'Membro Teste', ${ACCEPT})`);
await db.exec(`
  update public.signature_campaigns
     set deadline_at = now() - interval '1 minute'
   where id = '${prazoId}'`);
await failsAs(U.trainee[0], `
  select public.signature_participant_sign(
    '${prazoOf('trainee')}', '{"nome":"Trainee"}'::jsonb,
    'digitada', null, 'Trainee', ${ACCEPT})`, /prazo .* venceu/);
await failsAs(U.trainee[0], `
  select public.signature_participant_draft(
    '${prazoOf('trainee')}', '{"nome":"Trainee"}'::jsonb)`,
/prazo .* venceu/);
const closedCount = (await one(U.membro[0], `
  select public.signature_close_expired_campaigns() as total`))
  .total;
assert.equal(closedCount, 1, 'varredura fecha a coleta vencida');
const prazoState = (await db.query(`
  select c.status as campaign_status, c.closed_at is not null
           as fechada, sp.status, sp.member_id
  from public.signature_campaigns c
  join public.signature_participants sp on sp.campaign_id = c.id
  where c.id = '${prazoId}'`)).rows;
assert.equal(prazoState[0].campaign_status, 'encerrada');
assert.equal(prazoState[0].fechada, true);
assert.equal(prazoState.find(
  (r) => r.member_id === U.trainee[0]).status, 'expirado');
assert.equal(prazoState.find(
  (r) => r.member_id === U.membro[0]).status, 'assinado');
const prazoEvent = await scalar(`
  select actor_id, detail from public.signature_events
  where campaign_id = '${prazoId}'
    and event_type = 'encerrada_prazo'`);
assert.equal(prazoEvent.actor_id, null,
  'trilha do fechamento automatico sem ator humano');
assert.match(prazoEvent.detail, /1 assinatura/);
const secondSweep = (await one(U.membro[0], `
  select public.signature_close_expired_campaigns() as total`))
  .total;
assert.equal(secondSweep, 0, 'varredura repetida nao fecha de novo');
console.log('fechamento por prazo com trilha e tardio recusado');

// Verificacao ampliada: versao, prazo e contagem, sem conteudo.
const prazoCode = (await scalar(`
  select verification_code from public.signature_campaigns
  where id = '${prazoId}'`)).verification_code;
const verifiedPrazo = (await asUser(U.outro[0],
  `select * from public.signature_verify('${prazoCode}')`)).rows;
assert.equal(verifiedPrazo.length, 1);
assert.equal(verifiedPrazo[0].signed_count, 1);
assert.equal(verifiedPrazo[0].total_count, 2);
assert.equal(verifiedPrazo[0].version_number, 1);
assert.ok(verifiedPrazo[0].deadline_at);
assert.equal(verifiedPrazo[0].body_text, undefined);
console.log('verificacao com versao, prazo e contagem sem conteudo');

// 0080: assinatura so pelo Gov. Historico interno preservado,
// baixar copia, subir assinado, recusas e invalidacao ao editar.
const historyBefore = await scalar(`
  select count(*)::int as total,
         count(*) filter (where method in ('desenhada','digitada'))
           ::int as internas
  from public.signature_signatures`);
assert.ok(historyBefore.internas >= 3, 'historico interno existe');
const migration0080 = readFileSync(
  `${root}/supabase/migrations/0080_assinatura_gov_br.sql`, 'utf8');
await db.exec(migration0080);
await db.exec(migration0080);
console.log('0080 aplicada duas vezes');
const historyAfter = await scalar(`
  select count(*)::int as total,
         count(*) filter (where method in ('desenhada','digitada'))
           ::int as internas
  from public.signature_signatures`);
assert.deepEqual(historyAfter, historyBefore,
  '0080 nao apaga nem converte assinatura interna antiga');

const govId = (await one(U.capitania[0], `
  select public.signature_create_campaign(
    '${optTemplateId}', 'Fluxo Gov', 'coletivo',
    array['${U.membro[0]}', '${U.trainee[0]}']::uuid[],
    now() + interval '3 days', 'manual', null, true, null, null,
    null, null) as id`)).id;
const govCampaign = await scalar(`
  select require_password from public.signature_campaigns
  where id = '${govId}'`);
assert.equal(govCampaign.require_password, false,
  'senha ao assinar nao entra mais');
const govParts = (await db.query(`
  select id, member_id from public.signature_participants
  where campaign_id = '${govId}'`)).rows;
const govOf = (key) => govParts.find(
  (p) => p.member_id === U[key][0]).id;
const govHash = 'b'.repeat(64);
const govAccept = `'Confirmo que o arquivo enviado e a versao `
  + `assinada por mim na Assinatura Eletronica gov.br.'`;
// Subir sem baixar e recusado; assinar no site e recusado.
await failsAs(U.membro[0], `
  select public.signature_participant_upload_signed(
    '${govOf('membro')}', '${U.membro[0]}/assinado.pdf',
    '${govHash}', ${govAccept})`, /baixe a copia/i);
await failsAs(U.membro[0], `
  select public.signature_participant_sign(
    '${govOf('membro')}', '{"nome":"Membro Teste"}'::jsonb,
    'digitada', null, 'Membro Teste', ${ACCEPT})`,
/nao ha mais assinatura direto no site/i);
// Baixar exige campo obrigatorio e e so da propria pessoa.
await failsAs(U.membro[0], `
  select public.signature_participant_download(
    '${govOf('membro')}', '{}'::jsonb)`, /campo obrigatorio/);
await failsAs(U.trainee[0], `
  select public.signature_participant_download(
    '${govOf('membro')}', '{"nome":"Invasor"}'::jsonb)`,
/nao encontrada/);
await asUser(U.membro[0], `
  select public.signature_participant_download(
    '${govOf('membro')}', '{"nome":"Membro Teste"}'::jsonb)`);
let govRow = await scalar(`
  select status, downloaded_at is not null as baixou,
         download_hash is not null as resumo
  from public.signature_participants where id = '${govOf('membro')}'`);
assert.deepEqual(govRow,
  { status: 'preenchendo', baixou: true, resumo: true });
// Editar campo depois de baixar invalida a copia.
await asUser(U.membro[0], `
  select public.signature_participant_draft(
    '${govOf('membro')}', '{"nome":"Nome Corrigido"}'::jsonb)`);
govRow = await scalar(`
  select downloaded_at is null as invalidou
  from public.signature_participants where id = '${govOf('membro')}'`);
assert.equal(govRow.invalidou, true, 'editar invalida a copia baixada');
const invalidEvent = await scalar(`
  select count(*)::int as total from public.signature_events
  where campaign_id = '${govId}'
    and event_type = 'copia_invalidada'`);
assert.equal(invalidEvent.total, 1);
await asUser(U.membro[0], `
  select public.signature_participant_download(
    '${govOf('membro')}', '{"nome":"Nome Corrigido"}'::jsonb)`);
// Caminho fora do prefixo, nao PDF e resumo invalido recusados.
await failsAs(U.membro[0], `
  select public.signature_participant_upload_signed(
    '${govOf('membro')}', '${U.trainee[0]}/assinado.pdf',
    '${govHash}', ${govAccept})`, /prefixo da sua conta/);
await failsAs(U.membro[0], `
  select public.signature_participant_upload_signed(
    '${govOf('membro')}', '${U.membro[0]}/assinado.png',
    '${govHash}', ${govAccept})`, /precisa ser o PDF/);
await failsAs(U.membro[0], `
  select public.signature_participant_upload_signed(
    '${govOf('membro')}', '${U.membro[0]}/assinado.pdf',
    'xyz', ${govAccept})`, /SHA-256/);
await failsAs(U.trainee[0], `
  select public.signature_participant_upload_signed(
    '${govOf('membro')}', '${U.trainee[0]}/assinado.pdf',
    '${govHash}', ${govAccept})`, /nao encontrada/);
const govSignatureId = (await one(U.membro[0], `
  select public.signature_participant_upload_signed(
    '${govOf('membro')}', '${U.membro[0]}/assinado-gov.pdf',
    '${govHash}', ${govAccept}) as id`)).id;
const govAgainId = (await one(U.membro[0], `
  select public.signature_participant_upload_signed(
    '${govOf('membro')}', '${U.membro[0]}/assinado-gov.pdf',
    '${govHash}', ${govAccept}) as id`)).id;
assert.equal(govAgainId, govSignatureId, 'subir de novo e idempotente');
const govProof = await scalar(`
  select s.method, s.file_id is not null as arquivo,
         f.kind, f.sha256, sp.status,
         sp.uploaded_at is not null as subiu
  from public.signature_signatures s
  join public.signature_files f on f.id = s.file_id
  join public.signature_participants sp on sp.id = s.participant_id
  where s.id = '${govSignatureId}'`);
assert.deepEqual(govProof, {
  method: 'gov_br', arquivo: true, kind: 'assinado_gov',
  sha256: govHash, status: 'assinado', subiu: true,
});
// Responsavel acompanha estado e arquivo; selo nao le a coleta.
const govSeen = (await asUser(U.capitania[0], `
  select sp.status, sp.downloaded_at, sp.uploaded_at
  from public.signature_participants sp
  where sp.campaign_id = '${govId}'`)).rows;
assert.equal(govSeen.length, 2);
assert.ok(govSeen.some((r) => r.uploaded_at),
  'responsavel ve quem subiu');
assert.ok(govSeen.some((r) => !r.downloaded_at),
  'responsavel ve quem falta baixar');
const seloGov = (await asUser(U.selo[0],
  `select id from public.signature_campaigns where id = '${govId}'`))
  .rows;
assert.deepEqual(seloGov, [], 'selo sem leitura no fluxo Gov');
console.log('baixar, Gov, subir, recusas e historico provados');

// 0082: quem criou a coleta e indicou outro responsavel ve e
// baixa o assinado de todos, com trilha, sem comandar a coleta.
const migration0082 = readFileSync(
  `${root}/supabase/migrations/0082_assinaturas_criador_le_assinados.sql`,
  'utf8');
await db.exec(migration0082);
await db.exec(migration0082);
console.log('0082 aplicada duas vezes');
const creatorId = (await one(U.gerente[0], `
  select public.signature_create_campaign(
    '${optTemplateId}', 'Criador acompanha', 'coletivo',
    array['${U.membro[0]}', '${U.trainee[0]}']::uuid[],
    now() + interval '3 days', 'manual', null, false,
    '${U.capitania[0]}', null, null, null) as id`)).id;
const creatorParts = (await db.query(`
  select id, member_id from public.signature_participants
  where campaign_id = '${creatorId}'`)).rows;
const creatorOf = (key) => creatorParts.find(
  (row) => row.member_id === U[key][0]).id;
for (const key of ['membro', 'trainee']) {
  await asUser(U[key][0], `
    select public.signature_participant_download(
      '${creatorOf(key)}', '{"nome":"Pessoa Teste"}'::jsonb)`);
  await asUser(U[key][0], `
    select public.signature_participant_upload_signed(
      '${creatorOf(key)}', '${U[key][0]}/assinado-criador.pdf',
      '${'c'.repeat(64)}', ${govAccept})`);
  await db.exec(`
    insert into storage.objects (bucket_id, name)
    values ('assinaturas', '${U[key][0]}/assinado-criador.pdf')
    on conflict do nothing`);
}
// Criador le coleta, participantes, arquivos e objetos.
const creatorSeen = (await asUser(U.gerente[0], `
  select c.id, count(distinct sp.id)::int as pessoas,
         count(distinct f.id)::int as arquivos
  from public.signature_campaigns c
  join public.signature_participants sp on sp.campaign_id = c.id
  join public.signature_files f
    on f.campaign_id = c.id and f.kind = 'assinado_gov'
  where c.id = '${creatorId}' group by c.id`)).rows;
assert.deepEqual(creatorSeen,
  [{ id: creatorId, pessoas: 2, arquivos: 2 }],
  'criador ve a coleta e os dois assinados');
const creatorObjects = (await asUser(U.gerente[0], `
  select name from storage.objects
  where bucket_id = 'assinaturas'
    and name like '%assinado-criador.pdf' order by name`)).rows;
assert.equal(creatorObjects.length, 2,
  'criador baixa o objeto assinado de cada pessoa');
// Trilha do download, sem conteudo.
const creatorFiles = (await asUser(U.gerente[0], `
  select id from public.signature_files
  where campaign_id = '${creatorId}' and kind = 'assinado_gov'
  order by created_at`)).rows;
for (const file of creatorFiles) {
  await asUser(U.gerente[0], `
    select public.signature_log_signed_download('${file.id}')`);
}
const downloadTrail = await scalar(`
  select count(*)::int as total from public.signature_events
  where campaign_id = '${creatorId}'
    and event_type = 'assinado_baixado'
    and actor_id = '${U.gerente[0]}'`);
assert.equal(downloadTrail.total, 2, 'download do assinado com trilha');
// Responsavel continua vendo e baixando; fora da coleta, nao.
const responsibleFiles = (await asUser(U.capitania[0], `
  select id from public.signature_files
  where campaign_id = '${creatorId}' and kind = 'assinado_gov'`)).rows;
assert.equal(responsibleFiles.length, 2,
  'responsavel ve os assinados de todos');
for (const key of ['outro', 'selo']) {
  const hidden = (await asUser(U[key][0], `
    select id from public.signature_files
    where campaign_id = '${creatorId}'`)).rows;
  assert.deepEqual(hidden, [], `${key} nao le arquivo da coleta`);
  await failsAs(U[key][0], `
    select public.signature_log_signed_download(
      '${creatorFiles[0].id}')`, /sem permissao/);
}
// Criador nao comanda: lembrar e encerrar seguem do responsavel.
await failsAs(U.gerente[0], `
  select public.signature_campaign_remind('${creatorId}')`,
  /sem permissao|responsavel/i);
console.log('criador ve e baixa assinados com trilha, sem comandar');
console.log('0073, 0074, 0080 e 0082 provadas em Postgres descartavel.');
