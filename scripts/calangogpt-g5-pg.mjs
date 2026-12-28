// Prova G5 em Postgres descartável (PGlite WASM): migrations 0065,
// 0066 e 0067 aplicadas duas vezes sobre a baseline até a 0064,
// extração conferida com RLS e negação, vetor persistido com
// permissão da fonte, ranking no servidor só de fonte visível,
// invalidação ao editar ou despublicar, preferência só do dono,
// retenção sem apagar memória ou extração, auditoria dos eventos
// novos, memória com motivo e uso companheiro fora do limite diário.
// Sem pg_cron no PGlite: a migration não quebra e o estado declara o
// passo manual, que é o comportamento esperado sem a extensão.
// Requer @electric-sql/pglite fora das dependências do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/calangogpt-g5-pg.mjs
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
const marker = '-- 0065_calangogpt_vetores_extracoes.sql (anexada a baseline)';
assert.ok(baselineFull.includes(marker), 'baseline sem o anexo da 0065');
const baseline = baselineFull.slice(0, baselineFull.indexOf(marker))
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline até 0064 aplicada');

for (const name of [
  '0065_calangogpt_vetores_extracoes',
  '0066_calangogpt_preferencias_retencao',
  '0067_calangogpt_auditoria_memoria',
]) {
  const migration = readFileSync(
    `${root}/supabase/migrations/${name}.sql`, 'utf8');
  await db.exec(migration);
  await db.exec(migration);
  console.log(`${name.slice(0, 4)} aplicada duas vezes (idempotente)`);
}

const CAP = '11111111-1111-4111-8111-111111111111';
const GER = '22222222-2222-4222-8222-222222222222';
const MEM = '33333333-3333-4333-8333-333333333333';
const TRA = '44444444-4444-4444-8444-444444444444';
for (const [id, name, role] of [
  [CAP, 'capitania', 'capitania'],
  [GER, 'gerente', 'gerente'],
  [MEM, 'membro', 'membro'],
  [TRA, 'trainee', 'trainee'],
]) {
  await db.exec(`
    insert into auth.users (id, email) values ('${id}', '${name}@teste.local');
    insert into public.profiles (id, full_name, email, status)
      values ('${id}', '${name}', '${name}@teste.local', 'ativo')
      on conflict (id) do update set status = 'ativo';
    insert into public.user_roles (user_id, role_id)
      select '${id}', id from public.roles where slug = '${role}';
  `);
}

async function asUser(id, fn) {
  await db.exec(`set role authenticated;
    select set_config('test.uid', '${id}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec('reset role;');
  }
}
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];

// Extração nasce pendente; terceiro sem gerenciar não vê; quem
// cadastrou não confere a própria; outra pessoa confere.
const extraction = await asUser(CAP, () => one(`
  insert into public.ai_knowledge_extractions
    (kind, source_title, source_version, section, page_label,
     extracted_text, required_permission, created_by)
  values ('pdf', 'Manual de torque', 'v2', 'Aperto do cubo',
    'página 12', 'Torque do cubo conferido com torquímetro.',
    'engineering.view', '${CAP}')
  returning id, status`));
assert.equal(extraction.status, 'pendente');
const extId = extraction.id;
assert.equal(await asUser(MEM, async () => (await q(
  'select id from public.ai_knowledge_extractions where id = $1',
  [extId])).length), 0, 'pendente não vaza para terceiro');
await asUser(CAP, async () => {
  await assert.rejects(db.query(`
    update public.ai_knowledge_extractions
      set status = 'conferida', checked_by = '${CAP}',
        checked_at = now()
      where id = '${extId}'`), /não confere a própria/);
});
await asUser(GER, () => db.exec(`
  update public.ai_knowledge_extractions
    set status = 'conferida', checked_by = '${GER}', checked_at = now()
    where id = '${extId}'`));
assert.equal(await asUser(MEM, async () => (await q(
  'select id from public.ai_knowledge_extractions where id = $1',
  [extId])).length), 1, 'conferida visível com a permissão');
assert.equal(await asUser(TRA, async () => (await q(
  'select id from public.ai_knowledge_extractions where id = $1',
  [extId])).length), 0, 'sem engineering.view não vê');
console.log('ok extração conferida com RLS e negação');

// Trecho com vetor da extração e de artigo publicado.
const article = await one(`
  insert into public.knowledge_articles (title, body, is_published)
  values ('Procedimento de bancada', 'Bancada de torque do cubo.', true)
  returning id`);
const extChunk = await asUser(GER, () => one(`
  insert into public.ai_knowledge_chunks
    (source_type, source_id, title, section, version, content,
     required_permission, embedding_values, embedding_model,
     embedding_dimensions, embedding_content_hash, embedded_at)
  values ('extracao', '${extId}', 'Manual de torque',
    'Aperto do cubo · página 12', 'v2',
    'Torque do cubo conferido com torquímetro.',
    'engineering.view', array[1.0, 0.0], 'modelo-teste', 2,
    'hash-1', now())
  returning id`));
const artChunk = await asUser(GER, () => one(`
  insert into public.ai_knowledge_chunks
    (source_type, source_id, title, section, content,
     required_permission, embedding_values, embedding_model,
     embedding_dimensions, embedding_content_hash, embedded_at)
  values ('artigo', '${article.id}', 'Procedimento de bancada',
    'Procedimentos', 'Bancada de torque do cubo.',
    'knowledge.view', array[0.9, 0.1], 'modelo-teste', 2,
    'hash-2', now())
  returning id`));

// Ranking no servidor: membro recebe os dois, trainee só o artigo.
const rankMem = await asUser(MEM, () => q(`
  select * from public.cali_search_knowledge_semantic(
    array[1.0, 0.0], 'modelo-teste', 5)`));
assert.equal(rankMem.length, 2);
assert.equal(rankMem[0].source_type, 'extracao');
assert.match(rankMem[0].section, /página 12/);
const rankTra = await asUser(TRA, () => q(`
  select * from public.cali_search_knowledge_semantic(
    array[1.0, 0.0], 'modelo-teste', 5)`));
assert.deepEqual(rankTra.map((r) => r.source_type), ['artigo'],
  'trainee não recebe trecho de engineering.view');
const rankOtherModel = await asUser(MEM, () => q(`
  select * from public.cali_search_knowledge_semantic(
    array[1.0, 0.0], 'outro-modelo', 5)`));
assert.equal(rankOtherModel.length, 0, 'vetor de outro modelo fora');
console.log('ok ranking só de fonte visível, com seção');

// Editar conteúdo do trecho sem vetor novo limpa o vetor antigo.
await asUser(GER, () => db.exec(`
  update public.ai_knowledge_chunks
    set content = 'Torque do cubo revisado.'
    where id = '${extChunk.id}'`));
assert.equal((await one(`
  select embedding_values from public.ai_knowledge_chunks
  where id = '${extChunk.id}'`)).embedding_values, null);
await asUser(GER, () => db.exec(`
  update public.ai_knowledge_chunks
    set embedding_values = array[1.0, 0.0],
      embedding_model = 'modelo-teste', embedding_dimensions = 2,
      embedding_content_hash = 'hash-3', embedded_at = now()
    where id = '${extChunk.id}'`));
console.log('ok editar trecho invalida vetor antigo');

// Despublicar artigo apaga trecho e vetor no mesmo ato.
await asUser(GER, () => db.exec(`
  update public.knowledge_articles set is_published = false
  where id = '${article.id}'`));
assert.equal((await q(`
  select id from public.ai_knowledge_chunks
  where id = '${artChunk.id}'`)).length, 0);
console.log('ok despublicar apaga trecho e vetor');

// Editar extração conferida devolve para pendente e apaga trecho.
await asUser(CAP, () => db.exec(`
  update public.ai_knowledge_extractions
    set extracted_text = 'Torque do cubo corrigido.'
    where id = '${extId}'`));
assert.equal((await one(`
  select status from public.ai_knowledge_extractions
  where id = '${extId}'`)).status, 'pendente');
assert.equal((await q(`
  select id from public.ai_knowledge_chunks
  where id = '${extChunk.id}'`)).length, 0);
console.log('ok editar extração conferida invalida trecho');

// Preferência só do dono.
await asUser(MEM, () => db.exec(`
  insert into public.ai_assistant_preferences
    (user_id, mascote_visivel, silencio)
  values ('${MEM}', false, true)`));
assert.equal(await asUser(TRA, async () => (await q(
  'select user_id from public.ai_assistant_preferences')).length), 0);
await asUser(MEM, async () => {
  await assert.rejects(db.exec(`
    insert into public.ai_assistant_preferences (user_id)
    values ('${TRA}')`));
});
console.log('ok preferência sincronizada só do dono');

// Memória: rejeição exige motivo; dono reabre com motivo para
// pendente; outra pessoa não reabre.
const memory = await asUser(MEM, () => one(`
  insert into public.ai_memories
    (scope, content, owner_id, proposed_by)
  values ('institucional', 'Prefere resumo curto.', '${MEM}', '${MEM}')
  returning id`));
await asUser(CAP, async () => {
  await assert.rejects(db.exec(`
    update public.ai_memories set status = 'rejeitada'
    where id = '${memory.id}'`), /motivo/i);
});
await asUser(CAP, () => db.exec(`
  update public.ai_memories
    set status = 'rejeitada', decision_reason = 'Duplicada da anterior.'
    where id = '${memory.id}'`));
await asUser(GER, async () => {
  await db.exec(`
    update public.ai_memories
      set status = 'pendente', reopen_reason = 'Tentativa alheia.'
      where id = '${memory.id}'`).catch(() => {});
});
assert.equal((await one(`
  select status from public.ai_memories where id = '${memory.id}'`
)).status, 'rejeitada', 'outra pessoa não reabre');
await asUser(MEM, async () => {
  await assert.rejects(db.exec(`
    update public.ai_memories set status = 'pendente'
    where id = '${memory.id}'`), /motivo/i);
});
await asUser(MEM, () => db.exec(`
  update public.ai_memories
    set status = 'pendente', reopen_reason = 'Contexto mudou.'
    where id = '${memory.id}'`));
assert.equal((await one(`
  select status from public.ai_memories where id = '${memory.id}'`
)).status, 'pendente');
console.log('ok memória com motivo e reabertura pelo dono');

// Prévia, conversa excluída e configuração geram auditoria sem
// conteúdo.
const preview = await asUser(MEM, () => one(`
  insert into public.ai_action_runs
    (owner_id, tool, payload, confirmation_hash, idempotency_key)
  values ('${MEM}', 'criar_lembrete', '{}', 'hash', 'idem-g5-1')
  returning id`));
await asUser(MEM, () => db.exec(`
  update public.ai_action_runs set status = 'recusada'
  where id = '${preview.id}'`));
const conversation = await asUser(MEM, () => one(`
  insert into public.ai_conversations (owner_id, title)
  values ('${MEM}', 'Conversa de teste') returning id`));
await asUser(MEM, () => db.exec(`
  delete from public.ai_conversations where id = '${conversation.id}'`));
await asUser(CAP, () => db.exec(`
  update public.ai_settings set retention_days = 30`));
const auditActions = (await q(`
  select distinct action from public.ai_audit_logs`))
  .map((r) => r.action);
for (const action of [
  'extracao_cadastrada', 'extracao_conferida', 'memoria_proposta',
  'memoria_rejeitada', 'memoria_reaberta', 'acao_previa',
  'acao_recusada', 'conversa_excluida', 'configuracao_alterada',
  'conhecimento_indexado',
]) assert.ok(auditActions.includes(action), `auditoria ${action}`);
const auditText = JSON.stringify(await q(
  'select detail from public.ai_audit_logs'));
assert.ok(!auditText.includes('Prefere resumo curto'),
  'auditoria sem conteúdo de memória');
console.log('ok auditoria dos eventos novos, sem conteúdo');

// Retenção: apaga vencido, preserva memória e extração, registra.
await db.exec(`
  insert into public.ai_conversations (owner_id, title, created_at, updated_at)
  values ('${MEM}', 'Velha', now() - interval '60 days',
    now() - interval '60 days');
  insert into public.ai_drafts (owner_id, kind, title, content, created_at, updated_at)
  values ('${MEM}', 'nota', 'Velho', 'x', now() - interval '60 days',
    now() - interval '60 days');
  update public.ai_memories set status = 'aprovada',
    created_at = now() - interval '60 days'
    where id = '${memory.id}';
  update public.ai_knowledge_extractions
    set created_at = now() - interval '60 days' where id = '${extId}';
`);
const deleted = await one('select public.cali_apply_retention() as n');
assert.ok(Number(deleted.n) >= 2, 'retenção apaga vencidos');
assert.equal((await q(`
  select id from public.ai_conversations where title = 'Velha'`)).length, 0);
assert.equal((await q(`
  select id from public.ai_memories where id = '${memory.id}'`)).length, 1,
  'memória aprovada fora da retenção');
assert.equal((await q(`
  select id from public.ai_knowledge_extractions
  where id = '${extId}'`)).length, 1, 'extração fora da retenção');
const retention = await asUser(CAP, () => one(
  'select public.cali_retention_status() as r'));
assert.equal(retention.r.scheduled, false);
assert.match(retention.r.manual_step, /pg_cron/);
assert.ok(retention.r.last_run_at, 'última execução registrada');
await asUser(MEM, async () => {
  await assert.rejects(db.query(
    'select public.cali_retention_status()'), /ai\.view_usage/);
});
console.log('ok retenção declarada, passo manual sem pg_cron');

// Uso companheiro soma orçamento, não consome limite diário de novo.
await db.exec(`
  update public.ai_settings
    set daily_message_limit = 5, monthly_budget_usd = 10;
  delete from public.ai_usage_records;
  insert into public.ai_usage_records
    (actor_id, mode, estimated_cost_usd, counts_daily)
  values ('${MEM}', 'provedor', 1, true),
         ('${MEM}', 'provedor', 2, false);
`);
const limits = await asUser(MEM, () => one(
  'select public.cali_limits_status() as r'));
assert.equal(Number(limits.r.provider_used_today), 1,
  'companheiro fora do limite diário');
assert.equal(Number(limits.r.budget_spent_known_usd), 3,
  'companheiro soma no orçamento');
console.log('ok uso companheiro no orçamento, fora do diário');

await db.close();
console.log('\nProva G5 em Postgres descartável aprovada.');
