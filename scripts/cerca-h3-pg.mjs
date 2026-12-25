// Prova da cerca H3 em Postgres descartável (PGlite WASM).
// Requer @electric-sql/pglite instalado fora das dependências do
// projeto (ex.: npm install --no-save @electric-sql/pglite) e roda
// com: node scripts/cerca-h3-pg.mjs
// Baseline até 0034 + 0035 + 0036,
// com stubs mínimos de auth/storage do Supabase. Só a extensão vector
// é substituída (embedding vira text) porque o PGlite não a traz.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const db = await PGlite.create({ extensions: { pgcrypto } });

const stubs = `
create role anon; create role authenticated; create role service_role;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text,
  raw_user_meta_data jsonb not null default '{}');
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as
  $$ select coalesce(nullif(current_setting('test.role', true), ''), 'authenticated') $$;
create table storage.buckets (id text primary key, name text,
  public boolean not null default false, file_size_limit bigint,
  allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(),
  bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[]
  language sql immutable as
  $$ select string_to_array(name, '/') $$;
grant usage on schema auth, storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.buckets to authenticated;
`;
await db.exec(stubs);

let baseline = readFileSync(`${root}/supabase/baseline/0000_baseline.sql`, 'utf8');
baseline = baseline
  .replace('create extension if not exists vector;', '-- vector ausente no PGlite')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
console.log('baseline 0001-0034 aplicada');

for (const f of ['0035_cerca_escopo_base.sql', '0036_cerca_escopo_gatilhos.sql']) {
  await db.exec(readFileSync(`${root}/supabase/migrations/${f}`, 'utf8'));
  console.log(f, 'aplicada');
}
// Idempotência: reaplicar 0035/0036 não pode quebrar.
for (const f of ['0035_cerca_escopo_base.sql', '0036_cerca_escopo_gatilhos.sql']) {
  await db.exec(readFileSync(`${root}/supabase/migrations/${f}`, 'utf8'));
}
console.log('0035/0036 reaplicadas sem erro (idempotentes)');

// ---- pessoas e vínculos (como sistema, sessão nula) -----------------------
const U = {
  cap: '11111111-1111-1111-1111-111111111111',
  vice: '22222222-2222-2222-2222-222222222222',
  gerFreios: '33333333-3333-3333-3333-333333333333',
  lidFreios: '44444444-4444-4444-4444-444444444444',
  memFreios: '55555555-5555-5555-5555-555555555555',
  memPow: '66666666-6666-6666-6666-666666666666',
  gerGestao: '77777777-7777-7777-7777-777777777777',
  memFinanceiro: '88888888-8888-8888-8888-888888888888',
  memRH: '99999999-9999-9999-9999-999999999999',
  trainee: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  orientador: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  memMarketing: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
};
const subs = {};
{
  const r = await db.query('select id, slug from public.subsystems');
  for (const row of r.rows) subs[row.slug] = row.id;
}
const nucleos = {};
{
  const r = await db.query('select id, slug from public.gestao_nucleos');
  for (const row of r.rows) nucleos[row.slug] = row.id;
}
console.log('subsistemas:', Object.keys(subs).join(','));
console.log('núcleos:', Object.keys(nucleos).join(','));

async function person(id, name, role, subSlug) {
  await db.query('insert into auth.users (id, email) values ($1,$2)',
    [id, `${name}@teste.local`]);
  // Perfil só nasce após aprovação (0015); aqui nasce direto, ativo.
  await db.query(
    `insert into public.profiles (id, full_name, email, status, primary_subsystem_id)
     values ($1,$2,$3,'ativo',$4)`,
    [id, name, `${name}@teste.local`, subSlug ? subs[subSlug] : null]);
  if (role) {
    await db.query(
      `insert into public.user_roles (user_id, role_id)
       select $1, id from public.roles where slug=$2`, [id, role]);
  }
  if (subSlug) {
    await db.query(
      'insert into public.subsystem_members (user_id, subsystem_id) values ($1,$2)',
      [id, subs[subSlug]]);
  }
}
await person(U.cap, 'Capitania', 'capitania', 'gestao');
await person(U.vice, 'Vice', 'vice-capitania', 'gestao');
await person(U.gerFreios, 'Gerente Freios', 'gerente', 'freios');
await person(U.lidFreios, 'Lider Freios', 'lider_subsistema', 'freios');
await person(U.memFreios, 'Membro Freios', 'membro', 'freios');
await person(U.memPow, 'Membro Powertrain', 'membro', 'powertrain');
await person(U.gerGestao, 'Gerente Gestao', 'gerente', 'gestao');
await person(U.memFinanceiro, 'Membro Financeiro', 'membro', 'gestao');
await person(U.memRH, 'Membro RH', 'membro', 'gestao');
await person(U.trainee, 'Trainee Freios', 'trainee', 'freios');
await person(U.orientador, 'Orientador', 'orientador', null);
await person(U.memMarketing, 'Membro Marketing', 'membro', 'gestao');
// Selo técnico na Capitania (para trocar o modo).
await db.query('insert into public.system_admins (user_id) values ($1)', [U.cap]);
await db.query(
  'insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader) values ($1,$2,true,false)',
  [U.memFinanceiro, nucleos['financeiro-compras-logistica']]);
await db.query(
  'insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader) values ($1,$2,true,true)',
  [U.memRH, nucleos['recursos-humanos']]);
await db.query(
  'insert into public.nucleo_members (user_id, nucleo_id, is_primary, is_leader) values ($1,$2,true,false)',
  [U.memMarketing, nucleos['marketing-comunicacao-eventos']]);

let passed = 0; const failures = [];
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log('  ok -', name); }
  else { failures.push(name); console.log('  FALHOU -', name, extra); }
}
async function asUser(uid, fn) {
  await db.exec(`set role authenticated; set test.uid = '${uid}';`);
  try { return await fn(); }
  finally { await db.exec(`reset role; set test.uid = '';`); }
}
async function warnings() {
  const r = await db.query(
    'select area, action, table_name, record_label, subsystem_id, actor_id, actor_subsystem_ids from public.scope_fence_warnings order by created_at, area');
  return r.rows;
}
async function warnCount() {
  const r = await db.query('select count(*)::int as n from public.scope_fence_warnings');
  return r.rows[0].n;
}

// Registros base como sistema.
const projPow = (await db.query(
  `insert into public.projects (name, subsystem_id) values ('Projeto Powertrain',$1) returning id`,
  [subs.powertrain])).rows[0].id;
const taskPow = (await db.query(
  `insert into public.tasks (title, subsystem_id, project_id, assignee_ids)
   values ('Tarefa Powertrain',$1,$2, array[$3]::uuid[]) returning id`,
  [subs.powertrain, projPow, U.memFreios])).rows[0].id;
const taskPow2 = (await db.query(
  `insert into public.tasks (title, subsystem_id) values ('Tarefa Pow 2',$1) returning id`,
  [subs.powertrain])).rows[0].id;
const taskFreios = (await db.query(
  `insert into public.tasks (title, subsystem_id) values ('Tarefa Freios',$1) returning id`,
  [subs.freios])).rows[0].id;
const itemPow = (await db.query(
  `insert into public.inventory_items (name, subsystem_id, quantity, location)
   values ('Peça Powertrain',$1,0,'Gaveta 1') returning id`,
  [subs.powertrain])).rows[0].id;
await db.exec("select set_config('app.inventory_rpc','on',false)");
await db.query('update public.inventory_items set quantity=10 where id=$1',[itemPow]);
await db.exec("select set_config('app.inventory_rpc','',false)");

console.log('\n== MODO AVISO (padrão)');
{
  const r = await db.query('select mode from public.scope_fence_settings');
  check('modo inicial é aviso', r.rows[0].mode === 'aviso');
}

// 1. Dentro do escopo: sem aviso.
await asUser(U.gerFreios, async () => {
  await db.query(`insert into public.projects (name, subsystem_id) values ('Projeto Freios',$1)`, [subs.freios]);
  await db.query(`update public.tasks set status='em_andamento' where id=$1`, [taskFreios]);
});
check('gerente no próprio subsistema: sem aviso', (await warnCount()) === 0);

// 2. Fora do escopo: permitido + aviso registrado com os campos.
await asUser(U.gerFreios, async () => {
  await db.query(`update public.projects set name='Projeto Powertrain editado' where id=$1`, [projPow]);
});
{
  const w = await warnings();
  check('gerente fora do subsistema: escrita permitida e 1 aviso', w.length === 1, JSON.stringify(w));
  check('aviso tem quem/área/ação/registro/subsistema/subsistemas da pessoa',
    w[0].actor_id === U.gerFreios && w[0].area === 'projeto' && w[0].action === 'editar'
    && w[0].subsystem_id === subs.powertrain
    && JSON.stringify(w[0].actor_subsystem_ids).includes(subs.freios));
}

// 3. Capitania e Vice escrevem em tudo: sem aviso.
await asUser(U.cap, async () => {
  await db.query(`update public.projects set name='Projeto Powertrain' where id=$1`, [projPow]);
});
await asUser(U.vice, async () => {
  await db.query(`insert into public.tasks (title, subsystem_id) values ('Tarefa da Vice',$1)`, [subs.freios]);
});
check('capitania e vice em qualquer subsistema: sem aviso', (await warnCount()) === 1);

// 4. Exceção tarefa atribuída: membro de Freios move tarefa de Powertrain dele.
await asUser(U.memFreios, async () => {
  await db.query(`update public.tasks set status='concluido' where id=$1`, [taskPow]);
});
check('tarefa atribuída a pessoa de outro subsistema: sem aviso', (await warnCount()) === 1);

// 5. Membro fora do escopo sem exceção: aviso.
await asUser(U.memFreios, async () => {
  await db.query(`update public.tasks set title='Tarefa Pow 2 editada' where id=$1`, [taskPow2]);
});
check('membro editando tarefa alheia de outro subsistema: aviso', (await warnCount()) === 2);

// 6. Exceção dependência entre subsistemas.
await asUser(U.lidFreios, async () => {
  await db.query(
    `insert into public.task_dependencies (predecessor_id, successor_id, created_by)
     values ($1,$2,$3)`, [taskFreios, taskPow2, U.lidFreios]);
});
check('dependência Freios->Powertrain: sem aviso', (await warnCount()) === 2);
// Dependência dentro do subsistema alheio: aviso.
const taskPow3 = (await db.query(
  `insert into public.tasks (title, subsystem_id) values ('Tarefa Pow 3',$1) returning id`,
  [subs.powertrain])).rows[0].id;
await asUser(U.lidFreios, async () => {
  await db.query(
    `insert into public.task_dependencies (predecessor_id, successor_id, created_by)
     values ($1,$2,$3)`, [taskPow2, taskPow3, U.lidFreios]);
});
check('dependência dentro de Powertrain por líder de Freios: aviso', (await warnCount()) === 3);

// 7. Estoque: retirada livre entre subsistemas; cadastro/ajuste cercados.
await asUser(U.memFreios, async () => {
  const r = await db.query('select public.inventory_move($1,$2,$3,$4) as x',
    [itemPow, 'retirada', 2, 'uso em teste']);
  check('inventory_move retirada de outro subsistema funciona', true);
});
check('retirada de estoque: sem aviso', (await warnCount()) === 3);
await asUser(U.lidFreios, async () => {
  await db.query(`update inventory_items set name='Peça renomeada' where id=$1`, [itemPow]);
});
check('cadastro de item de outro subsistema: aviso', (await warnCount()) === 4);

// 8. Compra: pedir para o próprio subsistema ok; aprovar a de outro avisa;
//    núcleo Financeiro aprova qualquer uma sem aviso e lança financeiro.
const compraPow = (await db.query(
  `insert into public.purchase_requests (title, subsystem_id, requested_by, estimated_value, status)
   values ('Compra Powertrain',$1,$2,500,'solicitada') returning id`,
  [subs.powertrain, U.memPow])).rows[0].id;
await asUser(U.gerFreios, async () => {
  await db.query(`select public.op_decide_purchase($1,'aprovada','k-ger-freios')`, [compraPow]);
});
{
  const w = await warnings();
  const aprovar = w.filter((x) => x.action === 'aprovar');
  check('gerente aprovando compra de outro subsistema via RPC: 1 aviso aprovar',
    aprovar.length === 1 && aprovar[0].area === 'compra', JSON.stringify(w));
  const fin = await db.query(
    'select count(*)::int n from public.financial_transactions where purchase_request_id=$1', [compraPow]);
  check('lançamento ligado à compra nasceu sem aviso duplicado',
    fin.rows[0].n === 1 && (await warnCount()) === 5);
}
const compraFreios = (await db.query(
  `insert into public.purchase_requests (title, subsystem_id, requested_by, estimated_value, status)
   values ('Compra Freios',$1,$2,300,'solicitada') returning id`,
  [subs.freios, U.memFreios])).rows[0].id;
await asUser(U.memFinanceiro, async () => {
  // Membro do núcleo Financeiro não tem purchases.approve por cargo:
  // a RPC operacional continua negando (cerca não afrouxa permissão).
  let denied = false;
  try {
    await db.query(`select public.op_decide_purchase($1,'aprovada','k-fin')`, [compraFreios]);
  } catch (e) { denied = /Sem permissão/.test(e.message); }
  check('RPC op_decide_purchase segue exigindo purchases.approve do cargo', denied);
  // Escrita direta de aprovação pelo núcleo: política de núcleo permite.
  await db.query(`update purchase_requests set status='aprovada', approved_by=$2 where id=$1`,
    [compraFreios, U.memFinanceiro]);
  await db.query(
    `insert into financial_transactions (description, category, type, amount, subsystem_id, created_by)
     values ('Lançamento do núcleo','Peças','despesa',300,$1,$2)`,
    [subs.freios, U.memFinanceiro]);
});
check('núcleo Financeiro aprova e lança sem aviso', (await warnCount()) === 5);

// 9. RH edita ficha institucional de membro de Freios sem aviso;
//    gerente de Freios editando dado pessoal de membro de Powertrain avisa.
await asUser(U.memRH, async () => {
  await db.query(`update profiles set entry_year=2024 where id=$1`, [U.memFreios]);
});
check('RH editando ficha institucional de outro subsistema: sem aviso', (await warnCount()) === 5);
await asUser(U.memRH, async () => {
  let denied = false;
  try {
    await db.query(`update profiles set status='arquivado' where id=$1`, [U.memFreios]);
  } catch (e) { denied = /Recursos Humanos/.test(e.message); }
  check('RH não arquiva membro (guarda de perfil)', denied);
});
await asUser(U.gerFreios, async () => {
  await db.query(
    `insert into member_personal_data (member_id, cpf) values ($1,'00000000191')
     on conflict do nothing`, [U.memPow]);
});
check('gerente gravando documento de membro de outro subsistema: aviso', (await warnCount()) === 6);

// 10. Marketing aberto + orientador publica; gerente de Freios publica aviso.
await asUser(U.memMarketing, async () => {
  await db.query(`insert into announcements (title, body, author_id) values ('Comunicado Marketing','oi',$1)`, [U.memMarketing]);
});
await asUser(U.orientador, async () => {
  await db.query(`insert into announcements (title, body, author_id) values ('Comunicado Orientador','oi',$1)`, [U.orientador]);
});
check('marketing e orientador publicando comunicado: sem aviso', (await warnCount()) === 6);
await asUser(U.gerFreios, async () => {
  await db.query(`insert into announcements (title, body, author_id) values ('Comunicado Freios','oi',$1)`, [U.gerFreios]);
});
check('gerente de subsistema publicando comunicado da equipe: aviso', (await warnCount()) === 7);

// 11. Gerente de Gestão em área fechada sem aviso; em projeto de Freios avisa.
await asUser(U.gerGestao, async () => {
  await db.query(
    `insert into financial_transactions (description, category, type, amount, subsystem_id, created_by)
     values ('Lançamento gerente gestão','Peças','despesa',100,$1,$2)`,
    [subs.powertrain, U.gerGestao]);
  await db.query(`insert into sponsors (name, owner_id) values ('Patrocinador X',$1)`, [U.gerGestao]);
});
check('gerente de Gestão em financeiro/patrocínio: sem aviso', (await warnCount()) === 7);
await asUser(U.gerGestao, async () => {
  const p = await db.query(`select id from projects where subsystem_id=$1 limit 1`, [subs.freios]);
  await db.query(`update projects set description='integração' where id=$1`, [p.rows[0].id]);
});
check('gerente de Gestão editando projeto de Freios: aviso', (await warnCount()) === 8);

// 12. Emergência: NC crítica de outro subsistema sem aviso; NC média avisa.
await asUser(U.lidFreios, async () => {
  await db.query(
    `insert into nonconformities (title, subsystem_id, severity, responsible_id)
     values ('NC crítica Pow',$1,'critica',$2)`, [subs.powertrain, U.lidFreios]);
});
check('não conformidade crítica (emergência): sem aviso', (await warnCount()) === 8);
await asUser(U.lidFreios, async () => {
  await db.query(
    `insert into nonconformities (title, subsystem_id, severity, responsible_id)
     values ('NC média Pow',$1,'media',$2)`, [subs.powertrain, U.lidFreios]);
});
check('não conformidade média de outro subsistema: aviso', (await warnCount()) === 9);

// 13. Trainee sem escrita operacional continua negado pela matriz.
await asUser(U.trainee, async () => {
  let denied = false;
  try {
    await db.query(`insert into tasks (title, subsystem_id) values ('Tarefa trainee',$1)`, [subs.freios]);
  } catch (e) { denied = /row-level security/.test(e.message); }
  check('trainee criando tarefa: RLS nega (cerca não afrouxa)', denied);
});

// 14. Leitura livre: membro de Freios lê projeto/tarefa de Powertrain.
await asUser(U.memFreios, async () => {
  const r = await db.query('select count(*)::int n from projects where subsystem_id=$1', [subs.powertrain]);
  const t = await db.query('select count(*)::int n from tasks where subsystem_id=$1', [subs.powertrain]);
  check('leitura de outro subsistema livre', r.rows[0].n >= 1 && t.rows[0].n >= 1);
  const w = await db.query('select count(*)::int n from scope_fence_warnings');
  check('avisos não são legíveis por membro', w.rows[0].n === 0);
});
await asUser(U.vice, async () => {
  const w = await db.query('select count(*)::int n from scope_fence_warnings');
  check('vice lê os avisos', w.rows[0].n === 9);
  const s = await db.query('select mode from scope_fence_settings');
  check('configuração legível por autenticado', s.rows[0].mode === 'aviso');
});


// 14b. Compra ligada, próprio registro, conhecimento, seletivo,
// patrocínio, oficina e mover de subsistema.
{
  const before = await warnCount();
  // Compra ligada à tarefa atribuída ao membro de Freios, mas do
  // subsistema Powertrain: pedir acompanha o trabalho, sem aviso.
  await asUser(U.memFreios, async () => {
    await db.query(
      `insert into purchase_requests (title, subsystem_id, requested_by, task_id, estimated_value, status)
       values ('Compra ligada',$1,$2,$3,100,'solicitada')`,
      [subs.powertrain, U.memFreios, taskPow]);
  });
  check('compra ligada à tarefa atribuída: sem aviso', (await warnCount()) === before);
  // Próprio registro: gerente de Freios edita comunicado que ele criou.
  await asUser(U.gerFreios, async () => {
    const a = await db.query(
      `select id from announcements where author_id=$1 limit 1`, [U.gerFreios]);
    await db.query(`update announcements set body='editado' where id=$1`, [a.rows[0].id]);
  });
  check('próprio registro ao editar: sem aviso', (await warnCount()) === before);
  // Conhecimento aberto entre subsistemas para quem escreve.
  await asUser(U.memFreios, async () => {
    await db.query(
      `insert into knowledge_articles (title, body, subsystem_id, author_id)
       values ('Artigo Pow','texto',$1,$2)`, [subs.powertrain, U.memFreios]);
  });
  check('conhecimento de outro subsistema: sem aviso (aberto)', (await warnCount()) === before);
  // Seletivo: gerente de Freios mexe em candidato de Powertrain avisa;
  // RH mexe sem aviso.
  const cand = (await db.query(
    `insert into candidates (name, subsystem_interest, stage)
     values ('Candidata Pow','Powertrain','inscrito') returning id`)).rows[0].id;
  await asUser(U.gerFreios, async () => {
    await db.query(`update candidates set stage='entrevista' where id=$1`, [cand]);
  });
  check('gerente em candidato de outro subsistema: aviso', (await warnCount()) === before + 1);
  await asUser(U.memRH, async () => {
    await db.query(`update candidates set stage='aprovado' where id=$1`, [cand]);
  });
  check('RH em seletivo: sem aviso', (await warnCount()) === before + 1);
  // Patrocínio: gerente de Freios criando patrocinador avisa.
  await asUser(U.gerFreios, async () => {
    await db.query(`insert into sponsors (name, owner_id) values ('Patrocinador Freios',$1)`, [U.gerFreios]);
  });
  check('gerente de subsistema em patrocínio: aviso', (await warnCount()) === before + 2);
  // Oficina: ferramenta sem subsistema fora da cerca; com subsistema alheio avisa.
  await asUser(U.lidFreios, async () => {
    await db.query(`insert into tools (name, category, location) values ('Furadeira','elétrica','Oficina')`);
    await db.query(
      `insert into tools (name, category, location, subsystem_id) values ('Torquímetro Pow','medição','Oficina',$1)`,
      [subs.powertrain]);
  });
  check('oficina sem subsistema sem aviso; com subsistema alheio avisa',
    (await warnCount()) === before + 3);
  // Mover projeto do próprio subsistema para outro: avisa (dois lados).
  await asUser(U.gerFreios, async () => {
    const p = await db.query(
      `select id from projects where subsystem_id=$1 limit 1`, [subs.freios]);
    await db.query(`update projects set subsystem_id=$2 where id=$1`,
      [p.rows[0].id, subs.powertrain]);
    await db.query(`update projects set subsystem_id=$2 where id=$1`,
      [p.rows[0].id, subs.freios]);
  });
  check('mover registro entre subsistemas: aviso nos dois sentidos',
    (await warnCount()) === before + 5);
}

// 15. Troca de modo: só Capitania com selo, auditada.
await asUser(U.vice, async () => {
  let denied = false;
  try { await db.query(`select public.set_scope_fence_mode('trava')`); }
  catch (e) { denied = /Capitania com o selo/.test(e.message); }
  check('vice não liga a trava', denied);
});
await asUser(U.cap, async () => {
  const r = await db.query(`select public.set_scope_fence_mode('trava') as m`);
  check('capitania com selo liga a trava sem nova migration', r.rows[0].m === 'trava');
});
{
  const a = await db.query(
    `select details from audit_logs where action='set_scope_fence_mode' order by created_at desc limit 1`);
  check('troca de modo auditada', a.rows.length === 1
    && a.rows[0].details.antes === 'aviso' && a.rows[0].details.depois === 'trava');
}

console.log('\n== TRAVA DURA');
// 16. Fora do escopo recusa com mensagem PT sem nome de tabela.
await asUser(U.gerFreios, async () => {
  let msg = '';
  try {
    await db.query(`update projects set name='não pode' where id=$1`, [projPow]);
  } catch (e) { msg = e.message; }
  check('trava recusa escrita fora do escopo', /cerca de escopo/.test(msg), msg);
  check('recusa em português, com subsistema e sem nome de tabela',
    /Powertrain/.test(msg) && !/projects|scope_fence/.test(msg), msg);
  await db.query(`insert into projects (name, subsystem_id) values ('Projeto Freios 2',$1)`, [subs.freios]);
  check('trava permite dentro do escopo', true);
});
// 17. Exceções continuam na trava.
await asUser(U.memFreios, async () => {
  await db.query(`update tasks set status='em_andamento' where id=$1`, [taskPow]);
  await db.query('select public.inventory_move($1,$2,$3,$4)', [itemPow, 'devolucao', 1, 'devolução']);
  check('trava mantém tarefa atribuída e devolução de estoque', true);
});
await asUser(U.lidFreios, async () => {
  let denied = false;
  try {
    await db.query(`delete from inventory_items where id=$1`, [itemPow]);
  } catch (e) { denied = /cerca de escopo/.test(e.message); }
  check('trava recusa exclusão de item de outro subsistema', denied);
});
// 18. Volta ao aviso.
await asUser(U.cap, async () => {
  await db.query(`select public.set_scope_fence_mode('aviso')`);
});
await asUser(U.gerFreios, async () => {
  await db.query(`update projects set description='de volta ao aviso' where id=$1`, [projPow]);
});
check('voltando ao aviso, fora do escopo volta a registrar',
  (await warnCount()) === 15);

console.log(`\nRESULTADO: ${passed} ok, ${failures.length} falhas`);
if (failures.length) { console.log('Falhas:', failures); process.exit(1); }
