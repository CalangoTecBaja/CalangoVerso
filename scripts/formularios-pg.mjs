// Prova da 0085 em Postgres descartável (PGlite WASM): formulários
// e pesquisas. Público fora do escopo recusado, anônima sem vínculo
// no banco e resumo só com 5 respostas, selo sem leitura, conta
// oculta fora do público, pergunta arquivada sem apagar resposta,
// rótulo trocado vira versão nova, exportação registrada, editar
// resposta desligado recusado, prazo vencido recusado e sweep
// fecha, criador sem ser responsável lê mas não comanda. Baseline
// completa (já com a 0085) e reaplicação da 0085 duas vezes.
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

const baseline = readFileSync(`${root}/supabase/baseline/0000_baseline.sql`, 'utf8')
  .replace('create extension if not exists vector;', '-- vector ausente')
  .replace('embedding vector(1536)', 'embedding text');
await db.exec(baseline);
const mig = readFileSync(
  `${root}/supabase/migrations/0085_formularios_pesquisas.sql`, 'utf8');
await db.exec(mig);
await db.exec(mig);
console.log('baseline com 0085 aplicada e 0085 reaplicada duas vezes');

const CAP = '11111111-1111-1111-1111-111111111111';
const LIDER = '22222222-2222-2222-2222-222222222222';
const RESP = '33333333-3333-3333-3333-333333333333';
const SELO = '44444444-4444-4444-4444-444444444444';
const OCULTA = '55555555-5555-5555-5555-555555555555';
const FORA = '66666666-6666-6666-6666-666666666666';
const A = [1, 2, 3, 4, 5, 6].map(
  (i) => `77777777-7777-7777-7777-77777777777${i}`);
const todos = [CAP, LIDER, RESP, SELO, OCULTA, FORA, ...A];
await db.exec(`
insert into auth.users (id, email, last_sign_in_at)
select u, u || '@teste.local', now() from unnest(array[${todos.map((u) => `'${u}'`).join(',')}]::uuid[]) as u;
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
  select u, id from public.roles,
    unnest(array[${[RESP, SELO, OCULTA, FORA, ...A].map((u) => `'${u}'`).join(',')}]::uuid[]) as u
   where slug = 'membro'
  on conflict do nothing;
insert into public.system_admins (user_id) values ('${SELO}')
  on conflict do nothing;
insert into public.subsystem_members (user_id, subsystem_id, is_primary)
select u, s.id, true from public.subsystems s,
  unnest(array[${[LIDER, RESP, OCULTA, ...A].map((u) => `'${u}'`).join(',')}]::uuid[]) as u
 where s.slug = 'freios'
on conflict do nothing;
insert into public.subsystem_members (user_id, subsystem_id, is_primary)
select '${FORA}', id, true from public.subsystems
 where slug = 'powertrain'
on conflict do nothing;`);

let passed = 0;
const check = (name, ok) => {
  if (!ok) throw new Error(`FALHOU: ${name}`);
  passed += 1;
  console.log(`ok - ${name}`);
};
async function asUser(uid, sql) {
  await db.exec(`select set_config('test.uid', '${uid}', false); set role authenticated;`);
  try {
    return { ok: true, rows: (await db.query(sql)).rows };
  } catch (error) {
    return { ok: false, message: error.message };
  } finally {
    await db.exec('reset role;');
  }
}
const q = async (sql) => (await db.query(sql)).rows;

// Permissões e modelos de partida, sem duplicar na reaplicação.
const perms = await q(`
  select r.slug as role, p.slug as perm
    from public.role_permissions rp
    join public.roles r on r.id = rp.role_id
    join public.permissions p on p.id = rp.permission_id
   where p.slug like 'forms.%' order by 1, 2`);
check('forms.create para comando, gerente e líder; manage_all e export só comando',
  perms.length === 8
  && perms.filter((r) => r.perm === 'forms.create').length === 4
  && perms.filter((r) => r.perm !== 'forms.create')
    .every((r) => ['capitania', 'vice-capitania'].includes(r.role)));
const seeds = await q(`
  select title, status from public.form_templates
   where created_by is null order by title`);
check('quatro modelos de partida em rascunho, sem duplicar',
  seeds.length === 4 && seeds.every((s) => s.status === 'rascunho'));

// Conta oculta pela RPC da 0084.
const ocultou = await asUser(CAP,
  `select public.set_member_hidden('${OCULTA}', true) as ok`);
check('conta oculta preparada', ocultou.ok);

// Líder cria indicando outro responsável; membro comum não cria.
const perguntas = JSON.stringify([
  { id: 'q1', key: 'camisa', label: 'Tamanho da camisa', type: 'escolha_unica', required: true, options: ['P', 'M', 'G'] },
  { id: 'q2', key: 'nota', label: 'Nota do levantamento', type: 'escala', required: true, scale_min: 1, scale_max: 5 },
]);
const criou = await asUser(LIDER, `
  select public.form_create('Levantamento teste', null,
    $json$${perguntas}$json$::jsonb, false, false, false, null,
    '${RESP}', null, null) as id`);
check('líder cria formulário indicando responsável', criou.ok);
const formId = criou.rows[0].id;
const membroCria = await asUser(A[0], `
  select public.form_create('Nao pode', null, '[]'::jsonb,
    false, false, false, null, null, null, null) as id`);
check('membro comum não cria formulário', !membroCria.ok);
const seloCria = await asUser(SELO, `
  select public.form_create('Nao pode', null, '[]'::jsonb,
    false, false, false, null, null, null, null) as id`);
check('selo sozinho não cria formulário', !seloCria.ok);

// Criador sem ser responsável não comanda: abrir é do responsável.
const criadorAbre = await asUser(LIDER, `
  select public.form_open('${formId}',
    array['${A[0]}']::uuid[])`);
check('criador que indicou responsável não abre', !criadorAbre.ok);
// Conta oculta e pessoa fora do escopo recusadas na abertura.
const abreOculta = await asUser(RESP, `
  select public.form_open('${formId}',
    array['${A[0]}', '${OCULTA}']::uuid[])`);
check('conta oculta fora do público na abertura',
  !abreOculta.ok && abreOculta.message.includes('oculta'));
const abreFora = await asUser(RESP, `
  select public.form_open('${formId}',
    array['${A[0]}', '${FORA}']::uuid[])`);
check('público fora do escopo recusado sem manage_all',
  !abreFora.ok && abreFora.message.includes('escopo'));
const abriu = await asUser(RESP, `
  select public.form_open('${formId}',
    array[${A.slice(0, 5).map((u) => `'${u}'`).join(',')}]::uuid[])`);
check('responsável abre dentro do escopo de quem criou', abriu.ok);
const notif = await q(`
  select count(*)::int as n from public.notifications
   where href = '/formularios-e-pesquisas?aba=para-responder'`);
check('abertura notifica o público com o href do hub', notif[0].n === 5);

// Responder: validação, uma resposta, editar desligado recusado.
const invalida = await asUser(A[1], `
  select public.form_submit('${formId}',
    '{"camisa":"XG","nota":9}'::jsonb)`);
check('opção fora da lista e escala fora da faixa recusadas',
  !invalida.ok);
const r1 = await asUser(A[0], `
  select public.form_submit('${formId}',
    '{"camisa":"M","nota":4}'::jsonb)`);
const r2 = await asUser(A[1], `
  select public.form_submit('${formId}',
    '{"camisa":"P","nota":5}'::jsonb)`);
check('duas respostas identificadas gravadas', r1.ok && r2.ok);
const edita = await asUser(A[0], `
  select public.form_submit('${formId}',
    '{"camisa":"G","nota":3}'::jsonb)`);
check('editar resposta desligado recusado',
  !edita.ok && edita.message.includes('nao permite editar'));
const direta = await asUser(A[2], `
  insert into public.form_responses (form_id, member_id, answers)
  values ('${formId}', '${A[2]}', '{}'::jsonb)`);
check('escrita direta revogada', !direta.ok);

// Rascunho privado da própria pessoa.
await asUser(A[2], `
  select public.form_save_draft('${formId}',
    '{"camisa":"G"}'::jsonb)`);
const rascunhoAlheio = await asUser(A[3],
  'select * from public.form_drafts');
const rascunhoProprio = await asUser(A[2],
  'select * from public.form_drafts');
check('rascunho só a dona lê',
  rascunhoAlheio.ok && rascunhoAlheio.rows.length === 0
  && rascunhoProprio.rows.length === 1);

// Criador lê respostas sem comandar; selo não lê nada.
const criadorLe = await asUser(LIDER, `
  select member_id, answers from public.form_responses
   where form_id = '${formId}'`);
check('criador sem ser responsável lê as respostas',
  criadorLe.ok && criadorLe.rows.length === 2);
const criadorLembra = await asUser(LIDER,
  `select public.form_remind('${formId}') as n`);
check('criador sem ser responsável não lembra faltantes',
  !criadorLembra.ok);
const seloLe = await asUser(SELO,
  'select * from public.form_responses');
const seloForm = await asUser(SELO,
  'select * from public.form_surveys');
check('selo sozinho não lê resposta nem formulário',
  seloLe.ok && seloLe.rows.length === 0
  && seloForm.ok && seloForm.rows.length === 0);
const alheiaLe = await asUser(A[2], `
  select * from public.form_responses where form_id = '${formId}'`);
check('quem responde não lê resposta alheia identificada',
  alheiaLe.ok && alheiaLe.rows.length === 0);

// Lembrar faltantes: uma vez por dia.
const lembrou = await asUser(RESP,
  `select public.form_remind('${formId}') as n`);
const lembrouDeNovo = await asUser(RESP,
  `select public.form_remind('${formId}') as n`);
check('lembrar faltantes uma vez por dia',
  lembrou.ok && lembrou.rows[0].n === 3
  && lembrouDeNovo.rows[0].n === 0);

// Pergunta respondida: remover recusa, rótulo novo vira versão,
// arquivar preserva a resposta.
const atuais = (await q(
  `select questions from public.form_surveys where id = '${formId}'`
))[0].questions;
const semQ1 = atuais.filter((p) => p.id !== 'q1');
const removeu = await asUser(RESP, `
  select public.form_save_questions('${formId}',
    $json$${JSON.stringify(semQ1)}$json$::jsonb)`);
check('remover pergunta com resposta recusado', !removeu.ok);
const rotuloNovo = atuais.map((p) => p.id === 'q2'
  ? { ...p, label: 'Nota final do levantamento' } : p);
const salvou = await asUser(RESP, `
  select public.form_save_questions('${formId}',
    $json$${JSON.stringify(rotuloNovo)}$json$::jsonb)`);
check('trocar rótulo de pergunta respondida aceito como versão',
  salvou.ok);
let depois = (await q(
  `select questions from public.form_surveys where id = '${formId}'`
))[0].questions;
const antiga = depois.find((p) => p.id === 'q2');
const nova = depois.find(
  (p) => p.label === 'Nota final do levantamento');
check('antiga arquivada e nova com id e key novos',
  antiga.archived === true && nova && nova.id !== 'q2'
  && nova.key !== 'nota' && nova.archived === false);
const arquivaQ1 = depois.map((p) => p.id === 'q1'
  ? { ...p, archived: true } : p);
const arquivou = await asUser(RESP, `
  select public.form_save_questions('${formId}',
    $json$${JSON.stringify(arquivaQ1)}$json$::jsonb)`);
const respostasIntactas = await q(`
  select count(*)::int as n from public.form_responses
   where form_id = '${formId}' and answers ? 'camisa'
     and answers ? 'nota'`);
check('arquivar pergunta não apaga resposta',
  arquivou.ok && respostasIntactas[0].n === 2);
const eventoVersao = await q(`
  select detail from public.form_events
   where form_id = '${formId}' and event_type = 'perguntas_editadas'
     and detail like '%versao nova%'`);
check('versão nova declarada no evento', eventoVersao.length === 1);

// Exportação registrada pelo criador; faltante não exporta.
const exportou = await asUser(LIDER,
  `select public.form_log_export('${formId}', 'csv')`);
const exportoAlheio = await asUser(A[2],
  `select public.form_log_export('${formId}', 'csv')`);
const eventoExport = await q(`
  select actor_id, detail from public.form_events
   where form_id = '${formId}' and event_type = 'exportacao'`);
check('exportação registrada sem conteúdo, só de quem pode',
  exportou.ok && !exportoAlheio.ok
  && eventoExport.length === 1
  && eventoExport[0].actor_id === LIDER
  && eventoExport[0].detail === 'csv');

// Anônima: sem vínculo no banco, resumo só com 5, nunca edita.
const anonPerguntas = JSON.stringify([
  { id: 'q1', key: 'opiniao', label: 'Sua opinião', type: 'texto_longo', required: true },
]);
const criouAnon = await asUser(CAP, `
  select public.form_create('Pesquisa anonima teste', null,
    $json$${anonPerguntas}$json$::jsonb, true, false, true, null,
    null, null, null) as id`);
const anonId = criouAnon.rows[0].id;
const abriuAnon = await asUser(CAP, `
  select public.form_open('${anonId}',
    array[${A.map((u) => `'${u}'`).join(',')}]::uuid[])`);
check('capitania abre anônima para o público', abriuAnon.ok);
for (let i = 0; i < 4; i += 1) {
  const r = await asUser(A[i], `
    select public.form_submit('${anonId}',
      '{"opiniao":"resposta ${i}"}'::jsonb)`);
  if (!r.ok) throw new Error(`submit anonimo ${i}: ${r.message}`);
}
const resumo4 = await asUser(CAP,
  `select public.form_get_anonymous_responses('${anonId}') as r`);
check('resumo anônimo recusado com 4 respostas',
  !resumo4.ok && resumo4.message.includes('5 respostas'));
const quinta = await asUser(A[4], `
  select public.form_submit('${anonId}',
    '{"opiniao":"resposta 4"}'::jsonb)`);
const resumo5 = await asUser(CAP,
  `select public.form_get_anonymous_responses('${anonId}') as r`);
check('resumo anônimo liberado com 5, só respostas',
  quinta.ok && resumo5.ok && resumo5.rows[0].r.length === 5
  && resumo5.rows[0].r.every((r) => Object.keys(r).join() === 'opiniao'));
const vinculo = await q(`
  select count(*)::int as total,
         count(member_id)::int as com_vinculo
    from public.form_responses where form_id = '${anonId}'`);
const marcas = await q(`
  select count(*)::int as n from public.form_response_marks
   where form_id = '${anonId}'`);
check('anônima sem vínculo no banco, marca separada',
  vinculo[0].total === 5 && vinculo[0].com_vinculo === 0
  && marcas[0].n === 5);
const diretaAnon = await asUser(CAP, `
  select * from public.form_responses where form_id = '${anonId}'`);
check('nem o comando lê linha anônima direto',
  diretaAnon.ok && diretaAnon.rows.length === 0);
const seloAnon = await asUser(SELO,
  `select public.form_get_anonymous_responses('${anonId}') as r`);
check('selo não lê resumo anônimo', !seloAnon.ok);
const reenviaAnon = await asUser(A[0], `
  select public.form_submit('${anonId}',
    '{"opiniao":"de novo"}'::jsonb)`);
check('anônima nunca edita nem reenvia', !reenviaAnon.ok);
// Resumo liberado só após fechamento, só para quem respondeu.
const resumoAberto = await asUser(A[0],
  `select public.form_get_anonymous_responses('${anonId}') as r`);
check('resumo liberado não abre antes do fechamento',
  !resumoAberto.ok);
await asUser(CAP, `select public.form_close('${anonId}')`);
const resumoRespondente = await asUser(A[0],
  `select public.form_get_anonymous_responses('${anonId}') as r`);
const resumoFaltante = await asUser(A[5],
  `select public.form_get_anonymous_responses('${anonId}') as r`);
check('após fechar, quem respondeu vê o resumo e quem faltou não',
  resumoRespondente.ok && resumoRespondente.rows[0].r.length === 5
  && !resumoFaltante.ok);

// Prazo vencido recusa envio e o sweep fecha.
const criouPrazo = await asUser(LIDER, `
  select public.form_create('Prazo teste', null,
    $json$${perguntas}$json$::jsonb, false, false, false, null,
    null, now() + interval '1 hour', null) as id`);
const prazoId = criouPrazo.rows[0].id;
await asUser(LIDER, `
  select public.form_open('${prazoId}', array['${A[0]}']::uuid[])`);
await db.exec(`
  update public.form_surveys
     set deadline_at = now() - interval '1 minute'
   where id = '${prazoId}'`);
const vencido = await asUser(A[0], `
  select public.form_submit('${prazoId}',
    '{"camisa":"M","nota":4}'::jsonb)`);
check('envio após o prazo recusado', !vencido.ok);
const sweep = await asUser(A[0],
  'select public.form_sweep_deadlines() as n');
const fechado = await q(
  `select status from public.form_surveys where id = '${prazoId}'`);
check('sweep fecha aberto vencido',
  sweep.ok && sweep.rows[0].n >= 1
  && fechado[0].status === 'fechado');

// Duplicar vira rascunho novo do criador; arquivar preserva.
const duplicou = await asUser(LIDER,
  `select public.form_duplicate('${formId}') as id`);
const copia = await q(`
  select status, created_by, responsible_id from public.form_surveys
   where id = '${duplicou.rows[0].id}'`);
check('duplicar cria rascunho novo do criador',
  duplicou.ok && copia[0].status === 'rascunho'
  && copia[0].created_by === LIDER
  && copia[0].responsible_id === LIDER);
await asUser(RESP, `select public.form_archive('${formId}')`);
const preservadas = await q(`
  select count(*)::int as n from public.form_responses
   where form_id = '${formId}'`);
check('arquivar não apaga resposta', preservadas[0].n === 2);

// Modelo próprio: criar, ativar, editar arquivado recusado.
const modelo = await asUser(LIDER, `
  select public.form_create_template('Modelo teste', null,
    $json$${perguntas}$json$::jsonb, false, false, false, null)
    as id`);
await asUser(LIDER, `
  select public.form_set_template_status(
    '${modelo.rows[0].id}', 'ativo')`);
const modeloAtivo = await q(`
  select status from public.form_templates
   where id = '${modelo.rows[0].id}'`);
check('modelo próprio nasce rascunho e ativa',
  modelo.ok && modeloAtivo[0].status === 'ativo');


// Resumo liberado identificado e acréscimo declarado que persiste.
const criouLib = await asUser(LIDER, `
  select public.form_create('Liberado teste', null,
    $json$${perguntas}$json$::jsonb, false, false, false, null,
    null, null, null) as id`);
const libId = criouLib.rows[0].id;
await asUser(LIDER, `
  select public.form_open('${libId}',
    array['${A[0]}','${A[1]}']::uuid[])`);
const comAcrescimo = JSON.stringify([
  ...JSON.parse(perguntas),
  { id: 'q3', key: 'extra', label: 'Extra', type: 'texto_curto',
    required: false, options: [], added_after_open: true },
]);
await asUser(LIDER, `
  select public.form_save_questions('${libId}',
    $json$${comAcrescimo}$json$::jsonb)`);
const acrescimo = await q(`
  select questions from public.form_surveys where id = '${libId}'`);
check('acréscimo depois da abertura persiste no banco',
  acrescimo[0].questions.some(
    (item) => item.key === 'extra' && item.added_after_open));
await asUser(A[0], `
  select public.form_submit('${libId}',
    '{"camisa":"M","nota":4}'::jsonb)`);
await asUser(LIDER, `select public.form_close('${libId}')`);
const antesLiberar = await asUser(A[0], `
  select public.form_get_released_responses('${libId}') as r`);
check('resumo identificado fechado sem liberação é recusado',
  !antesLiberar.ok);
const liberou = await asUser(LIDER, `
  select public.form_update('${libId}', 'Liberado teste', null,
    '[]'::jsonb, false, false, true, null, null, null)`);
const resumoLib = await asUser(A[0], `
  select public.form_get_released_responses('${libId}') as r`);
const resumoFaltou = await asUser(A[1], `
  select public.form_get_released_responses('${libId}') as r`);
check('fechado libera resumo e quem respondeu lê sem pessoa',
  liberou.ok && resumoLib.ok
  && resumoLib.rows[0].r.length === 1
  && resumoLib.rows[0].r[0].camisa === 'M'
  && !resumoFaltou.ok);

console.log(`formularios-pg: ${passed} verificações verdes`);
