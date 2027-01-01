// Prova da 0095 em Postgres descartavel (PGlite WASM):
// Assinaturas com uniao de recortes no publico da coleta
// (onda L4). Baseline completa aplicada e 0095 reaplicada duas
// vezes. Coleta com dois recortes em uniao grava a origem e a
// lista nominal deduplicada, coleta antiga de um recorte e
// chamada antiga de doze argumentos leem igual, fora do escopo
// recusa o todo sem gravar parte, equipe toda sem comando e
// recusada, conta oculta e arquivada ficam fora.
// Requer @electric-sql/pglite fora das dependencias do projeto:
// npm install --no-save @electric-sql/pglite
// Rode com: node scripts/assinaturas-publico-pg.mjs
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

const baseline = readFileSync(
  `${root}/supabase/baseline/0000_baseline.sql`, 'utf8')
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
const mig95 = readFileSync(
  `${root}/supabase/migrations/0095_assinaturas_publico_recortes.sql`,
  'utf8');
await db.exec(mig95);
await db.exec(mig95);
console.log('baseline completa aplicada, 0095 reaplicada duas vezes');

const CAP = '11111111-1111-4111-8111-111111111111';
const LIDER = '22222222-2222-4222-8222-222222222222';
const GERENTE = '33333333-3333-4333-8333-333333333333';
const MEMBRO = '44444444-4444-4444-8444-444444444444';
const FORA = '55555555-5555-4555-8555-555555555555';
const OCULTA = '66666666-6666-4666-8666-666666666666';
const ARQUIVADA = '77777777-7777-4777-8777-777777777777';
const todos = [CAP, LIDER, GERENTE, MEMBRO, FORA, OCULTA, ARQUIVADA];
await db.exec(`
insert into auth.users (id, email, last_sign_in_at)
select u, u || '@teste.local', now()
  from unnest(array[${todos.map((u) => `'${u}'`).join(',')}]::uuid[]) as u;
insert into public.profiles (id, full_name, email, status)
select u, 'Pessoa ' || left(u::text, 4), u || '@teste.local', 'ativo'
  from unnest(array[${todos.map((u) => `'${u}'`).join(',')}]::uuid[]) as u
on conflict (id) do update set status = 'ativo';
insert into public.user_roles (user_id, role_id)
  select '${CAP}', id from public.roles where slug = 'capitania'
  on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select '${LIDER}', id from public.roles
   where slug = 'lider_subsistema'
  on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select '${GERENTE}', id from public.roles where slug = 'gerente'
  on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select u, id from public.roles,
    unnest(array[${[MEMBRO, FORA, OCULTA, ARQUIVADA]
      .map((u) => `'${u}'`).join(',')}]::uuid[]) as u
   where slug = 'membro'
  on conflict do nothing;
insert into public.subsystem_members (user_id, subsystem_id, is_primary)
select u, s.id, true from public.subsystems s,
  unnest(array[${[LIDER, GERENTE, MEMBRO, OCULTA, ARQUIVADA]
    .map((u) => `'${u}'`).join(',')}]::uuid[]) as u
 where s.slug = 'freios'
on conflict do nothing;
insert into public.subsystem_members (user_id, subsystem_id, is_primary)
select '${FORA}', id, true from public.subsystems
 where slug = 'powertrain'
on conflict do nothing;
`);

let passed = 0;
const check = (name, ok) => {
  if (!ok) throw new Error(`FALHOU: ${name}`);
  passed += 1;
  console.log(`ok - ${name}`);
};
async function asUser(uid, sql) {
  await db.exec(
    `select set_config('test.uid', '${uid}', false); set role authenticated;`);
  try {
    return { ok: true, rows: (await db.query(sql)).rows };
  } catch (error) {
    return { ok: false, message: error.message };
  } finally {
    await db.exec('reset role;');
  }
}
const q = async (sql) => (await db.query(sql)).rows;
await db.exec(`select set_config('app.governance_rpc', 'on', false);
  update public.profiles set status = 'arquivado'
   where id = '${ARQUIVADA}';
  select set_config('app.governance_rpc', '', false);`);
const ocultou = await asUser(CAP,
  `select public.set_member_hidden('${OCULTA}', true) as ok`);
check('conta oculta preparada pela RPC da 0084', ocultou.ok);

// Coleta externa dispensa modelo: o que esta em prova e o
// publico, nao o documento.
const abrir = (uid, titulo, ids, origem = '') => asUser(uid, `
  select public.signature_create_campaign(
    null, '${titulo}', 'individual',
    array[${ids.map((id) => `'${id}'`).join(',')}]::uuid[],
    now() + interval '7 days', 'todos', null, false,
    '${uid}', null, 'externo/${titulo}.pdf', null${origem}) as id`);
const origem = (kind, refs, descricao) =>
  `, '${kind}', array[${refs.map((r) => `'${r}'`).join(',')}]::text[], `
  + `'${descricao}'`;

// Uniao de dois cargos: lider e gerente, com a pessoa do
// cruzamento repetida na lista resolvida, entra uma vez so e
// a origem fica gravada com os dois recortes.
const uniao = await abrir(CAP, 'uniao-cargos',
  [LIDER, GERENTE, LIDER],
  origem('cargo', ['lider_subsistema', 'gerente'],
    'Cargo Lider de subsistema e Gerente'));
const uniaoRow = uniao.ok ? (await q(`
  select c.audience_kind, c.audience_refs,
         c.audience_description,
         (select count(*)::int from public.signature_participants p
           where p.campaign_id = c.id) as participantes
    from public.signature_campaigns c
   where c.id = '${uniao.rows[0].id}'`))[0] : null;
check('0095: dois recortes em uniao, pessoa contada uma vez',
  uniao.ok && uniaoRow.audience_kind === 'cargo'
  && JSON.stringify([...uniaoRow.audience_refs].sort())
    === JSON.stringify(['gerente', 'lider_subsistema'])
  && uniaoRow.audience_description
    === 'Cargo Lider de subsistema e Gerente'
  && uniaoRow.participantes === 2);

// Coleta antiga, de um recorte so e sem origem gravada (linha
// como a de antes da 0095), le igual: origem nula, recortes
// vazios e a lista nominal intacta.
await db.exec(`
insert into public.signature_campaigns
  (title, category, mode, status, verification_code,
   responsible_id, created_by, deadline_at, completion_rule,
   external_file_path)
values ('antiga-um-recorte', 'externo', 'individual', 'aberta',
        'ANTIGA0095', '${CAP}', '${CAP}',
        now() + interval '7 days', 'todos', 'externo/antiga.pdf');
insert into public.signature_participants (campaign_id, member_id)
select id, '${MEMBRO}' from public.signature_campaigns
 where title = 'antiga-um-recorte';`);
const antiga = (await q(`
  select c.audience_kind, c.audience_refs,
         c.audience_description,
         (select count(*)::int from public.signature_participants p
           where p.campaign_id = c.id) as participantes
    from public.signature_campaigns c
   where c.title = 'antiga-um-recorte'`))[0];
check('0095: coleta antiga de um recorte le igual',
  antiga.audience_kind === null
  && antiga.audience_refs.length === 0
  && antiga.audience_description === null
  && antiga.participantes === 1);

// Chamada antiga de doze argumentos continua abrindo, com
// origem nula, como cliente anterior a L4.
const compativel = await abrir(CAP, 'chamada-antiga', [MEMBRO]);
const compativelRow = compativel.ok ? (await q(`
  select audience_kind, audience_refs
    from public.signature_campaigns
   where id = '${compativel.rows[0].id}'`))[0] : null;
check('0095: chamada antiga de doze argumentos compativel',
  compativel.ok && compativelRow.audience_kind === null
  && compativelRow.audience_refs.length === 0);

// Fora do escopo recusa o todo: lider de Freios com membro de
// Powertrain no meio nao grava coleta nem participacao parcial.
const foraEscopo = await abrir(LIDER, 'fora-do-escopo',
  [MEMBRO, FORA],
  origem('subsistema', ['freios', 'powertrain'],
    'Subsistema Freios e Powertrain'));
const foraGravou = (await q(`
  select count(*)::int as n from public.signature_campaigns
   where title = 'fora-do-escopo'`))[0].n;
check('0095: fora do escopo recusa o todo, sem gravar parte',
  !foraEscopo.ok && foraGravou === 0);

// Dentro do escopo, o mesmo lider abre com uniao de recortes.
const dentro = await abrir(LIDER, 'dentro-do-escopo',
  [LIDER, GERENTE, MEMBRO],
  origem('cargo', ['lider_subsistema', 'gerente', 'membro'],
    'Cargo Lider de subsistema, Gerente e Membro'));
check('0095: uniao dentro do escopo abre', dentro.ok);

// Equipe toda so comando: lider e recusado mesmo com lista
// toda dentro do escopo dele; capitania abre.
const equipeLider = await abrir(LIDER, 'equipe-toda-lider',
  [LIDER, MEMBRO], origem('equipe_toda', [], 'Equipe toda ativa'));
const equipeCap = await abrir(CAP, 'equipe-toda-capitania',
  [CAP, LIDER, GERENTE, MEMBRO],
  origem('equipe_toda', [], 'Equipe toda ativa'));
check('0095: equipe toda recusada sem comando, aberta com comando',
  !equipeLider.ok && equipeCap.ok);

// Conta oculta e arquivada (inativa) fora do publico tambem
// no servidor,
// mesmo para o comando e mesmo nomeadas uma a uma.
const oculta = await abrir(CAP, 'com-oculta', [MEMBRO, OCULTA],
  origem('pessoas', [], 'Pessoas nomeadas'));
const inativa = await abrir(CAP, 'com-arquivada', [MEMBRO, ARQUIVADA],
  origem('pessoas', [], 'Pessoas nomeadas'));
const gravouRuim = (await q(`
  select count(*)::int as n from public.signature_campaigns
   where title in ('com-oculta', 'com-arquivada')`))[0].n;
check('0095: conta oculta e arquivada fora do publico',
  !oculta.ok && !inativa.ok && gravouRuim === 0);

// Origem incoerente nao grava: tipo invalido, recorte sem
// recorte escolhido e pessoas nomeadas com recorte.
const tipoRuim = await abrir(CAP, 'tipo-ruim', [MEMBRO],
  origem('planeta', [], 'Planeta'));
const semRecorte = await abrir(CAP, 'sem-recorte', [MEMBRO],
  origem('cargo', [], 'Cargo'));
const pessoasComRecorte = await abrir(CAP, 'pessoas-recorte',
  [MEMBRO], origem('pessoas', ['membro'], 'Pessoas nomeadas'));
check('0095: origem incoerente recusada sem gravar',
  !tipoRuim.ok && !semRecorte.ok && !pessoasComRecorte.ok);

console.log(`\nassinaturas-publico-pg: ${passed} verificacoes ok`);
