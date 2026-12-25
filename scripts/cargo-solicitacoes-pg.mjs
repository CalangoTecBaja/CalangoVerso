// Prova das solicitações de cargo (0037) em Postgres descartável
// (PGlite WASM). Requer @electric-sql/pglite instalado fora das
// dependências do projeto (ex.: npm install --no-save
// @electric-sql/pglite) e roda com:
// node scripts/cargo-solicitacoes-pg.mjs
// Baseline completa (já com a 0037) + reaplicação da 0037, com stubs
// mínimos de auth/storage do Supabase. Só a extensão vector é
// substituída porque o PGlite não a traz.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const db=await PGlite.create({extensions:{pgcrypto}});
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
let baseline=readFileSync(`${root}/supabase/baseline/0000_baseline.sql`,'utf8')
 .replace('create extension if not exists vector;','-- vector ausente')
 .replace('embedding vector(1536)','embedding text');
await db.exec(baseline); console.log('baseline com 0037 aplicada');
await db.exec(readFileSync(`${root}/supabase/migrations/0037_solicitacoes_cargo.sql`,'utf8'));
console.log('0037 reaplicada sem erro');
const U={cap:'11111111-1111-1111-1111-111111111111',vice:'22222222-2222-2222-2222-222222222222',mem:'55555555-5555-5555-5555-555555555555',mem2:'66666666-6666-6666-6666-666666666666',trainee:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',admin:'dddddddd-dddd-dddd-dddd-dddddddddddd'};
const subs={}; for(const r of (await db.query('select id,slug from public.subsystems')).rows) subs[r.slug]=r.id;
async function person(id,name,role,sub){await db.query('insert into auth.users(id,email) values($1,$2)',[id,name+'@t.local']);
 await db.query(`insert into public.profiles(id,full_name,email,status,primary_subsystem_id) values($1,$2,$3,'ativo',$4)`,[id,name,name+'@t.local',sub?subs[sub]:null]);
 await db.query(`insert into public.user_roles(user_id,role_id) select $1,id from public.roles where slug=$2`,[id,role]);
 if(sub) await db.query('insert into public.subsystem_members(user_id,subsystem_id) values($1,$2)',[id,subs[sub]]);}
await person(U.cap,'Capitania','capitania','gestao');
await person(U.vice,'Vice','vice-capitania','gestao');
await person(U.mem,'Membro','membro','freios');
await person(U.mem2,'Membro2','membro','freios');
await person(U.trainee,'Trainee','trainee','freios');
await person(U.admin,'Admin','membro','gestao');
await db.query('insert into public.system_admins(user_id) values($1),($2)',[U.cap,U.admin]);
let passed=0; const fails=[];
const check=(n,c)=>{if(c){passed++;console.log(' ok -',n)}else{fails.push(n);console.log(' FALHOU -',n)}};
async function asUser(uid,fn){await db.exec(`set role authenticated; set test.uid='${uid}';`);try{return await fn()}finally{await db.exec(`reset role; set test.uid='';`)}}
async function expectFail(uid,sql,params){try{await asUser(uid,()=>db.query(sql,params));return false}catch(e){return e.message}}
const rolesOf=async(id)=>(await db.query(`select r.slug from public.user_roles ur join public.roles r on r.id=ur.role_id where ur.user_id=$1 order by 1`,[id])).rows.map(r=>r.slug);
// membro solicita lider para si
const req=(await asUser(U.mem,()=>db.query(`select public.request_role_change($1,array['membro','lider_subsistema'],null,null,'Assumi a frente de freios') as id`,[U.mem]))).rows[0].id;
check('solicitação criada sem aplicar cargo', JSON.stringify(await rolesOf(U.mem))===JSON.stringify(['membro']));
check('administradores notificados', (await db.query(`select count(*)::int n from public.notifications where user_id in ($1,$2)`,[U.cap,U.admin])).rows[0].n>=2);
check('duplicada recusada', !!(await expectFail(U.mem,`select public.request_role_change($1,array['gerente'],null,null,'outra')`,[U.mem])));
check('vice sem selo não decide', !!(await expectFail(U.vice,`select public.decide_role_change_request($1,true,null)`,[req])));
await asUser(U.admin,()=>db.query(`select public.decide_role_change_request($1,true,'Autorizado')`,[req]));
check('admin aprova e aplica', JSON.stringify(await rolesOf(U.mem))===JSON.stringify(['lider_subsistema','membro']));
check('solicitante notificado da aprovação', (await db.query(`select count(*)::int n from public.notifications where user_id=$1 and title like '%aprovada%'`,[U.mem])).rows[0].n>=1);
// admin edita próprio cargo direto
await asUser(U.admin,()=>db.query(`select public.assign_member_roles_subsystems($1,array['membro','gerente'],array[$2]::uuid[],$2)`,[U.admin,subs.gestao]));
check('admin edita próprio cargo direto', (await rolesOf(U.admin)).includes('gerente'));
check('auditoria da edição direta do admin', (await db.query(`select count(*)::int n from public.audit_logs where action='admin_direct_role_edit' and actor_id=$1`,[U.admin])).rows[0].n>=1);
// último capitania protegido mesmo para admin
check('remover última capitania recusado para admin', !!(await expectFail(U.admin,`select public.assign_member_roles_subsystems($1,array['membro'],array[$2]::uuid[],$2)`,[U.cap,subs.gestao])));
// trainee solicita, recusa exige nota
const req2=(await asUser(U.trainee,()=>db.query(`select public.request_role_change($1,array['membro'],null,null,'Efetivação') as id`,[U.trainee]))).rows[0].id;
check('recusa sem nota recusada', !!(await expectFail(U.admin,`select public.decide_role_change_request($1,false,null)`,[req2])));
await asUser(U.admin,()=>db.query(`select public.decide_role_change_request($1,false,'Aguardar fim do treinamento')`,[req2]));
check('recusa com nota registrada', (await db.query(`select status from public.role_change_requests where id=$1`,[req2])).rows[0].status==='recusada');
// snapshot stale
const req3=(await asUser(U.mem2,()=>db.query(`select public.request_role_change($1,array['membro','lider_subsistema'],null,null,'Pedido') as id`,[U.mem2]))).rows[0].id;
await asUser(U.cap,()=>db.query(`select public.assign_member_roles_subsystems($1,array['gerente'],array[$2]::uuid[],$2)`,[U.mem2,subs.freios]));
check('aprovação com snapshot velho recusada', !!(await expectFail(U.admin,`select public.decide_role_change_request($1,true,null)`,[req3])));
await asUser(U.mem2,()=>db.query(`select public.cancel_role_change_request($1)`,[req3]));
check('solicitante cancela', (await db.query(`select status from public.role_change_requests where id=$1`,[req3])).rows[0].status==='cancelada');
// RLS: terceiro sem selo não lê solicitações alheias
const seen=await asUser(U.trainee,async()=>(await db.query('select count(*)::int n from public.role_change_requests')).rows[0].n);
check('RLS: trainee só vê a própria solicitação', seen===1);
console.log(`\n${passed} verificações PG verdes, falhas: ${fails.length}`);
if(fails.length) process.exit(1);
