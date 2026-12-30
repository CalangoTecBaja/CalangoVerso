// Prova das solicitações de cargo (0037) e da regra de cargo único +
// núcleo principal de Gestão (0038) em Postgres descartável (PGlite
// WASM). Requer @electric-sql/pglite instalado fora das dependências
// do projeto (ex.: npm install --no-save @electric-sql/pglite) e roda
// com: node scripts/cargo-solicitacoes-pg.mjs
// Baseline completa (já com a 0038) + reaplicação da 0038, com stubs
// mínimos de auth/storage do Supabase. Só a extensão vector é
// substituída porque o PGlite não a traz. A transição da 0038 é
// provada derrubando o índice único, semeando pessoas com dois
// cargos e reaplicando a migration, como num banco pré-0038.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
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
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
grant usage on schema auth, storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;`);
let baseline = readFileSync(`${root}/supabase/baseline/0000_baseline.sql`, 'utf8')
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline); console.log('baseline com 0038 aplicada');
const mig0038 = readFileSync(
  `${root}/supabase/migrations/0038_cargo_unico_nucleo_principal.sql`, 'utf8');
await db.exec(mig0038);
console.log('0038 reaplicada sem erro (idempotente)');
// A baseline ja traz a 0079 e reaplicar a 0038 volta as funcoes
// antigas de nucleo; reaplicar a 0079 restaura um nucleo por pessoa.
await db.exec(readFileSync(
  `${root}/supabase/migrations/0079_um_nucleo_por_pessoa.sql`, 'utf8'));
console.log('0079 reaplicada apos a 0038');

const U = {
  cap: '11111111-1111-1111-1111-111111111111',
  vice: '22222222-2222-2222-2222-222222222222',
  gerFreios: '33333333-3333-3333-3333-333333333333',
  mem: '55555555-5555-5555-5555-555555555555',
  mem2: '66666666-6666-6666-6666-666666666666',
  trainee: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  admin: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
  trans1: 'e1111111-1111-1111-1111-111111111111',
  trans2: 'e2222222-2222-2222-2222-222222222222',
  transSeal: 'e3333333-3333-3333-3333-333333333333',
  transVice: 'e4444444-4444-4444-4444-444444444444',
  semCargo: 'e5555555-5555-5555-5555-555555555555',
  gestMem: 'f1111111-1111-1111-1111-111111111111',
  gestLider: 'f2222222-2222-2222-2222-222222222222',
  gestReq: 'f3333333-3333-3333-3333-333333333333',
  gestReq2: 'f4444444-4444-4444-4444-444444444444',
  gestExempt: 'f5555555-5555-5555-5555-555555555555',
};
const subs = {}; for (const r of (await db.query('select id,slug from public.subsystems')).rows) subs[r.slug] = r.id;
const nucleos = {}; for (const r of (await db.query('select id,slug from public.gestao_nucleos')).rows) nucleos[r.slug] = r.id;
const RH = nucleos['recursos-humanos'];
const MKT = nucleos['marketing-comunicacao-eventos'];
async function person(id, name, role, sub) {
  await db.query('insert into auth.users(id,email) values($1,$2)', [id, name + '@t.local']);
  await db.query(
    `insert into public.profiles(id,full_name,email,status,primary_subsystem_id) values($1,$2,$3,'ativo',$4)`,
    [id, name, name + '@t.local', sub ? subs[sub] : null]);
  if (role) await db.query(
    `insert into public.user_roles(user_id,role_id) select $1,id from public.roles where slug=$2`, [id, role]);
  if (sub) await db.query(
    'insert into public.subsystem_members(user_id,subsystem_id,is_primary) values($1,$2,true)', [id, subs[sub]]);
}
await person(U.cap, 'Capitania', 'capitania', 'gestao');
await person(U.vice, 'Vice', 'vice-capitania', 'gestao');
await person(U.gerFreios, 'GerenteFreios', 'gerente', 'freios');
await person(U.mem, 'Membro', 'membro', 'freios');
await person(U.mem2, 'Membro2', 'membro', 'freios');
await person(U.trainee, 'Trainee', 'trainee', 'freios');
await person(U.admin, 'Admin', 'membro', 'gestao');
await db.query('insert into public.system_admins(user_id) values($1),($2)', [U.cap, U.admin]);
let passed = 0; const fails = [];
const check = (n, c) => { if (c) { passed++; console.log(' ok -', n); } else { fails.push(n); console.log(' FALHOU -', n); } };
async function asUser(uid, fn) {
  await db.exec(`set role authenticated; set test.uid='${uid}';`);
  try { return await fn(); } finally { await db.exec(`reset role; set test.uid='';`); }
}
async function expectFail(uid, sql, params) {
  try { await asUser(uid, () => db.query(sql, params)); return false; }
  catch (e) { return e.message; }
}
const rolesOf = async (id) => (await db.query(
  `select r.slug from public.user_roles ur join public.roles r on r.id=ur.role_id where ur.user_id=$1 order by 1`,
  [id])).rows.map((r) => r.slug);
const primaryNucleoOf = async (id) => {
  const r = await db.query(
    'select nucleo_id from public.nucleo_members where user_id=$1 and is_primary', [id]);
  return r.rows[0]?.nucleo_id ?? null;
};

// ---- transição 0038: banco pré-regra com dois cargos por pessoa ----
await person(U.trans1, 'TransLider', 'lider_subsistema', 'freios');
await person(U.trans2, 'TransOrientador', 'orientador', 'freios');
await person(U.transSeal, 'TransSelo', 'membro', 'gestao');
await person(U.transVice, 'TransVice', 'vice-capitania', 'gestao');
await person(U.semCargo, 'SemCargo', null, 'freios');
await db.query('insert into public.system_admins(user_id) values($1)', [U.transSeal]);
await db.exec('drop index public.user_roles_one_role_per_user');
for (const [id, role] of [[U.trans1, 'membro'], [U.trans2, 'membro'],
  [U.transSeal, 'trainee'], [U.transVice, 'gerente']]) {
  await db.query(
    `insert into public.user_roles(user_id,role_id) select $1,id from public.roles where slug=$2`,
    [id, role]);
}
await db.exec(mig0038);
console.log('0038 aplicada sobre estado com dois cargos (transição)');
await db.exec(readFileSync(
  `${root}/supabase/migrations/0079_um_nucleo_por_pessoa.sql`, 'utf8'));
console.log('0079 reaplicada apos a transicao 0038');
check('transição mantém o maior: líder sobre membro',
  JSON.stringify(await rolesOf(U.trans1)) === JSON.stringify(['lider_subsistema']));
check('transição mantém orientador sobre membro (consulta sensível)',
  JSON.stringify(await rolesOf(U.trans2)) === JSON.stringify(['orientador']));
check('transição mantém vice sobre gerente',
  JSON.stringify(await rolesOf(U.transVice)) === JSON.stringify(['vice-capitania']));
check('transição mantém membro sobre trainee e preserva o selo',
  JSON.stringify(await rolesOf(U.transSeal)) === JSON.stringify(['membro'])
  && (await db.query('select public.is_system_admin($1) as ok', [U.transSeal])).rows[0].ok === true);
check('ativo sem cargo recebe membro na transição',
  JSON.stringify(await rolesOf(U.semCargo)) === JSON.stringify(['membro']));
check('transição declarada em audit_logs com removidos',
  (await db.query(
    `select count(*)::int n from public.audit_logs
      where action='cargo_unico_transicao_0038' and record_id=$1
        and details->>'kept_role_slug'='lider_subsistema'
        and details->'removed_role_slugs' @> '["membro"]'::jsonb`,
    [U.trans1])).rows[0].n === 1);
check('transição declarada em member_history',
  (await db.query(
    `select count(*)::int n from public.member_history
      where member_id=$1 and detail like 'Cargo único (0038): mantido%'`,
    [U.trans2])).rows[0].n === 1);
let indexBlocked = false;
try {
  await db.query(
    `insert into public.user_roles(user_id,role_id) select $1,id from public.roles where slug='trainee'`,
    [U.mem]);
} catch (e) { indexBlocked = /user_roles_one_role_per_user|duplicate key/.test(e.message); }
check('índice único barra segundo cargo', indexBlocked);

// ---- pendência de núcleo: declarada, acesso não travado ----
await person(U.gestMem, 'GestaoMembro', 'membro', 'gestao');
await person(U.gestLider, 'GestaoLider', 'lider_subsistema', 'gestao');
await db.query(
  'insert into public.nucleo_members(user_id,nucleo_id,is_primary) values($1,$2,true)',
  [U.gestLider, RH]);
await person(U.gestReq, 'GestaoPedido', 'membro', 'freios');
await person(U.gestReq2, 'GestaoPedido2', 'membro', 'freios');
await person(U.gestExempt, 'GestaoIsento', 'lider_subsistema', 'gestao');
await db.query(
  'insert into public.nucleo_members(user_id,nucleo_id,is_primary) values($1,$2,true)',
  [U.gestExempt, MKT]);
const pendencyCount = async (ids) => asUser(U.cap, async () =>
  (await db.query(
    'select count(*)::int n from public.member_nucleo_pendency where member_id = any($1::uuid[])',
    [ids])).rows[0].n);
check('pendência lista Gestão sem núcleo principal',
  (await pendencyCount([U.gestMem])) === 1);
check('pendência não lista quem tem principal nem isento (capitania)',
  (await pendencyCount([U.gestLider, U.cap])) === 0);
check('acesso de quem está pendente não é travado',
  await asUser(U.gestMem, async () =>
    (await db.query(`select public.has_permission('dashboard.view') as ok`)).rows[0].ok) === true);

// ---- assign: cargo único, zero, núcleo exigido e gravado ----
check('assign com dois cargos recusado',
  /apenas um cargo/.test(await expectFail(U.cap,
    `select public.assign_member_roles_subsystems($1,array['membro','lider_subsistema'],array[$2]::uuid[],$2)`,
    [U.mem, subs.freios]) || ''));
check('assign com zero cargo para ativo recusado',
  !!(await expectFail(U.cap,
    `select public.assign_member_roles_subsystems($1,array[]::text[],array[$2]::uuid[],$2)`,
    [U.mem, subs.freios])));
check('assign mantendo Gestão sem núcleo recusado',
  /núcleo principal/.test(await expectFail(U.cap,
    `select public.assign_member_roles_subsystems($1,array['membro'],array[$2]::uuid[],$2)`,
    [U.gestMem, subs.gestao]) || ''));
await asUser(U.cap, () => db.query(
  `select public.assign_member_roles_subsystems($1,array['membro'],array[$2]::uuid[],$2,$3)`,
  [U.gestMem, subs.gestao, RH]));
check('assign com p_nucleo_id grava núcleo principal',
  (await primaryNucleoOf(U.gestMem)) === RH);
check('pendência some depois de gravar o núcleo',
  (await pendencyCount([U.gestMem])) === 0);
check('assign com núcleo inválido recusado',
  /inválido ou inativo/.test(await expectFail(U.cap,
    `select public.assign_member_roles_subsystems($1,array['membro'],array[$2]::uuid[],$2,$3)`,
    [U.gestMem, subs.gestao, '99999999-9999-9999-9999-999999999999']) || ''));
// gerente concede líder (cargo único, troca apaga antes de inserir)
await asUser(U.gerFreios, () => db.query(
  `select public.assign_member_roles_subsystems($1,array['lider_subsistema'],array[$2]::uuid[],$2)`,
  [U.mem2, subs.freios]));
check('gerente concede Líder trocando o cargo único',
  JSON.stringify(await rolesOf(U.mem2)) === JSON.stringify(['lider_subsistema']));
await asUser(U.gerFreios, () => db.query(
  `select public.assign_member_roles_subsystems($1,array['membro'],array[$2]::uuid[],$2)`,
  [U.mem2, subs.freios]));
check('gerente remove Líder voltando a Membro',
  JSON.stringify(await rolesOf(U.mem2)) === JSON.stringify(['membro']));
await asUser(U.gerFreios, () => db.query(
  `select public.assign_member_roles_subsystems($1,array['lider_subsistema'],array[$2]::uuid[],$2)`,
  [U.mem2, subs.freios]));
check('gerente não promove trainee direto a Líder',
  !!(await expectFail(U.gerFreios,
    `select public.assign_member_roles_subsystems($1,array['lider_subsistema'],array[$2]::uuid[],$2)`,
    [U.trainee, subs.freios])));

// ---- aprovação de cadastro: Gestão exige núcleo, isentos passam ----
async function pending(id, name) {
  await db.query('insert into auth.users(id,email) values($1,$2)', [id, name + '@t.local']);
  // O trigger de auth.users já cria a linha na fila (0015).
  await db.query(
    `insert into public.pending_registrations(id,full_name,email) values($1,$2,$3)
     on conflict (id) do update set full_name = excluded.full_name`,
    [id, name, name + '@t.local']);
}
const P = {
  gest: 'a1111111-1111-1111-1111-111111111111',
  gerente: 'a2222222-2222-2222-2222-222222222222',
  vice: 'a3333333-3333-3333-3333-333333333333',
  capitania: 'a4444444-4444-4444-4444-444444444444',
};
await pending(P.gest, 'NovoGestao');
check('aprovação Gestão sem núcleo recusada em português',
  /núcleo principal/.test(await expectFail(U.cap,
    `select public.approve_registration($1,'membro',$2)`, [P.gest, subs.gestao]) || ''));
check('aprovação com núcleo inválido recusada',
  /inválido ou inativo/.test(await expectFail(U.cap,
    `select public.approve_registration($1,'membro',$2,$3)`,
    [P.gest, subs.gestao, '99999999-9999-9999-9999-999999999999']) || ''));
await asUser(U.cap, () => db.query(
  `select public.approve_registration($1,'membro',$2,$3)`, [P.gest, subs.gestao, MKT]));
check('aprovação Gestão com núcleo grava principal e cargo único',
  (await primaryNucleoOf(P.gest)) === MKT
  && JSON.stringify(await rolesOf(P.gest)) === JSON.stringify(['membro']));
for (const [id, name, role] of [[P.gerente, 'NovoGerente', 'gerente'],
  [P.vice, 'NovaVice', 'vice-capitania'], [P.capitania, 'NovaCapitania', 'capitania']]) {
  await pending(id, name);
  await asUser(U.cap, () => db.query(
    `select public.approve_registration($1,$2,$3)`, [id, role, subs.gestao]));
}
check('isentos (gerente, vice, capitania) aprovam em Gestão sem núcleo',
  (await primaryNucleoOf(P.gerente)) === null
  && (await primaryNucleoOf(P.vice)) === null
  && (await primaryNucleoOf(P.capitania)) === null
  && JSON.stringify(await rolesOf(P.gerente)) === JSON.stringify(['gerente']));

// ---- solicitação: um cargo, núcleo guardado e aplicado na decisão ----
check('solicitação com dois cargos recusada',
  /apenas um cargo/.test(await expectFail(U.mem,
    `select public.request_role_change($1,array['membro','lider_subsistema'],null,null,'Pedido')`,
    [U.mem]) || ''));
check('solicitação para Gestão sem núcleo recusada pedindo selecionar',
  /Selecione o núcleo principal/.test(await expectFail(U.gestReq2,
    `select public.request_role_change($1,array['lider_subsistema'],array[$2]::uuid[],$2,'Assumi Gestão')`,
    [U.gestReq2, subs.gestao]) || ''));
const reqGest = (await asUser(U.gestReq, () => db.query(
  `select public.request_role_change($1,array['lider_subsistema'],array[$2]::uuid[],$2,'Assumi Gestão',$3) as id`,
  [U.gestReq, subs.gestao, RH]))).rows[0].id;
check('solicitação guarda o núcleo pedido sem aplicar',
  (await db.query('select requested_nucleo_id from public.role_change_requests where id=$1',
    [reqGest])).rows[0].requested_nucleo_id === RH
  && (await primaryNucleoOf(U.gestReq)) === null);
await asUser(U.admin, () => db.query(
  `select public.decide_role_change_request($1,true,'Autorizado')`, [reqGest]));
check('decisão aplica cargo único, Gestão e núcleo principal',
  JSON.stringify(await rolesOf(U.gestReq)) === JSON.stringify(['lider_subsistema'])
  && (await primaryNucleoOf(U.gestReq)) === RH);

// ---- fluxo 0037 adaptado ao cargo único ----
const req = (await asUser(U.mem, () => db.query(
  `select public.request_role_change($1,array['lider_subsistema'],null,null,'Assumi a frente de freios') as id`,
  [U.mem]))).rows[0].id;
check('solicitação criada sem aplicar cargo',
  JSON.stringify(await rolesOf(U.mem)) === JSON.stringify(['membro']));
check('administradores notificados',
  (await db.query('select count(*)::int n from public.notifications where user_id in ($1,$2)',
    [U.cap, U.admin])).rows[0].n >= 2);
check('duplicada recusada', !!(await expectFail(U.mem,
  `select public.request_role_change($1,array['gerente'],null,null,'outra')`, [U.mem])));
check('vice sem selo não decide', !!(await expectFail(U.vice,
  `select public.decide_role_change_request($1,true,null)`, [req])));
await asUser(U.admin, () => db.query(
  `select public.decide_role_change_request($1,true,'Autorizado')`, [req]));
check('admin aprova e aplica um cargo só',
  JSON.stringify(await rolesOf(U.mem)) === JSON.stringify(['lider_subsistema']));
check('solicitante notificado da aprovação',
  (await db.query(
    `select count(*)::int n from public.notifications where user_id=$1 and title like '%aprovada%'`,
    [U.mem])).rows[0].n >= 1);
// admin edita o próprio cargo direto (gerente em Gestão é isento de núcleo)
await asUser(U.admin, () => db.query(
  `select public.assign_member_roles_subsystems($1,array['gerente'],array[$2]::uuid[],$2)`,
  [U.admin, subs.gestao]));
check('admin edita próprio cargo direto e selo é preservado',
  JSON.stringify(await rolesOf(U.admin)) === JSON.stringify(['gerente'])
  && (await db.query('select public.is_system_admin($1) as ok', [U.admin])).rows[0].ok === true);
check('auditoria da edição direta do admin',
  (await db.query(
    `select count(*)::int n from public.audit_logs where action='admin_direct_role_edit' and actor_id=$1`,
    [U.admin])).rows[0].n >= 1);
// último capitania protegido mesmo para admin (fora de Gestão para
// a recusa ser a do último, não a do núcleo)
await asUser(U.admin, () => db.query(
  `select public.assign_member_roles_subsystems($1,array['membro'],array[$2]::uuid[],$2)`,
  [P.capitania, subs.freios]));
check('remover última capitania recusado para admin',
  !!(await expectFail(U.admin,
    `select public.assign_member_roles_subsystems($1,array['membro'],array[$2]::uuid[],$2)`,
    [U.cap, subs.freios])));
// trainee solicita, recusa exige nota
const req2 = (await asUser(U.trainee, () => db.query(
  `select public.request_role_change($1,array['membro'],null,null,'Efetivação') as id`,
  [U.trainee]))).rows[0].id;
check('recusa sem nota recusada', !!(await expectFail(U.admin,
  `select public.decide_role_change_request($1,false,null)`, [req2])));
await asUser(U.admin, () => db.query(
  `select public.decide_role_change_request($1,false,'Aguardar fim do treinamento')`, [req2]));
check('recusa com nota registrada',
  (await db.query('select status from public.role_change_requests where id=$1', [req2])).rows[0].status === 'recusada');
// snapshot stale
const req3 = (await asUser(U.mem2, () => db.query(
  `select public.request_role_change($1,array['gerente'],null,null,'Pedido') as id`,
  [U.mem2]))).rows[0].id;
await asUser(U.cap, () => db.query(
  `select public.assign_member_roles_subsystems($1,array['membro'],array[$2]::uuid[],$2)`,
  [U.mem2, subs.freios]));
check('aprovação com snapshot velho recusada', !!(await expectFail(U.admin,
  `select public.decide_role_change_request($1,true,null)`, [req3])));
await asUser(U.mem2, () => db.query(
  `select public.cancel_role_change_request($1)`, [req3]));
check('solicitante cancela',
  (await db.query('select status from public.role_change_requests where id=$1', [req3])).rows[0].status === 'cancelada');
// solicitação antiga com dois cargos: aprovação reaplica e recusa
const reqOld = (await db.query(
  `insert into public.role_change_requests
     (member_id, requested_by, current_role_slugs, requested_role_slugs, justification)
   values ($1,$1,array['membro'],array['membro','lider_subsistema'],'Pedido antigo')
   returning id`, [U.mem2])).rows[0].id;
check('aprovar solicitação antiga com dois cargos recusado e segue pendente',
  /apenas um cargo/.test(await expectFail(U.admin,
    `select public.decide_role_change_request($1,true,null)`, [reqOld]) || '')
  && (await db.query('select status from public.role_change_requests where id=$1',
    [reqOld])).rows[0].status === 'pendente');
await asUser(U.admin, () => db.query(
  `select public.decide_role_change_request($1,false,'Solicite de novo com um cargo só')`, [reqOld]));
// RLS: terceiro sem selo não lê solicitações alheias
const seen = await asUser(U.trainee, async () =>
  (await db.query('select count(*)::int n from public.role_change_requests')).rows[0].n);
check('RLS: trainee só vê a própria solicitação', seen === 1);

// ---- guarda do último núcleo principal ----
check('remover o unico nucleo de quem e Gestao pela RPC recusado',
  /precisa de um núcleo/.test(await expectFail(U.cap,
    `select public.set_nucleo_member($1,$2,false)`, [U.gestLider, RH]) || ''));
await asUser(U.cap, () => db.query(
  `select public.set_nucleo_member($1,$2,true,false,false)`, [U.gestLider, RH]));
check('vinculo unico continua principal mesmo pedindo nao principal',
  (await primaryNucleoOf(U.gestLider)) === RH);
check('remover último núcleo principal por escrita direta recusado',
  /núcleo principal/.test(await expectFail(U.cap,
    `delete from public.nucleo_members where user_id=$1 and nucleo_id=$2`,
    [U.gestLider, RH]) || ''));
await asUser(U.cap, () => db.query(
  `select public.set_nucleo_member($1,$2,true,true,false)`, [U.gestLider, MKT]));
check('trocar o núcleo principal pela RPC funciona',
  (await primaryNucleoOf(U.gestLider)) === MKT);
check('núcleo anterior ja saiu na troca, sem residuo',
  (await db.query('select count(*)::int n from public.nucleo_members where user_id=$1 and nucleo_id=$2',
    [U.gestLider, RH])).rows[0].n === 0
  && /não está neste núcleo/.test(await expectFail(U.cap,
    `select public.set_nucleo_member($1,$2,false)`, [U.gestLider, RH]) || ''));
// sair de Gestão libera remover o principal
await asUser(U.cap, () => db.query(
  `select public.assign_member_roles_subsystems($1,array['lider_subsistema'],array[$2]::uuid[],$2)`,
  [U.gestLider, subs.freios]));
await asUser(U.cap, () => db.query(
  `select public.set_nucleo_member($1,$2,false)`, [U.gestLider, MKT]));
check('sair de Gestão libera remover o núcleo principal',
  (await primaryNucleoOf(U.gestLider)) === null);
// virar cargo isento libera remover o principal
await asUser(U.cap, () => db.query(
  `select public.assign_member_roles_subsystems($1,array['gerente'],array[$2]::uuid[],$2)`,
  [U.gestExempt, subs.gestao]));
await asUser(U.cap, () => db.query(
  `select public.set_nucleo_member($1,$2,false)`, [U.gestExempt, MKT]));
check('virar gerente (isento) libera remover o núcleo principal',
  (await primaryNucleoOf(U.gestExempt)) === null);

console.log(`\n${passed} verificações PG verdes, falhas: ${fails.length}`);
if (fails.length) process.exit(1);
