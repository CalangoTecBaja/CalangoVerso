// Prova da 0085 em Postgres descartável (PGlite WASM): formulários
// e pesquisas. Público fora do escopo recusado, anônima sem vínculo
// no banco e resumo só com 5 respostas, selo sem leitura, conta
// oculta fora do público, pergunta arquivada sem apagar resposta,
// rótulo trocado vira versão nova, exportação registrada, editar
// resposta desligado recusado, prazo vencido recusado e sweep
// fecha, criador sem ser responsável lê mas não comanda. Onda M1
// (0087): Outro, validações, hora e data com hora, grade, matriz,
// ordenação e opções dinâmicas recusando inválido no servidor,
// conta oculta fora da opção pessoa e modelo de partida em grade.
// Onda M2 (0088): caminho condicional recusando fora do caminho,
// vaga com espera ordenada, promoção com aviso ao editar para
// fora e ao desistir, serialização da última vaga na trava da
// linha do formulário, anônima com vaga recusada, abertura
// agendada, lembrete programado 3d/1d no teto de um por dia
// somado ao manual e repetir do modelo mantendo o vínculo.
// Onda M4 (0089): cruzamento por subsistema com carimbo no envio,
// anônima só célula mínima de 5 no servidor sem vínculo, funil por
// seção a partir de evento mínimo sem conteúdo e exportação
// registrada do recorte ou do todo declarado, com recorte anônimo
// abaixo do mínimo recusado. Selo sem leitura também aqui.
// Onda M3 (0090): mapa de calor com recorte por subsistema,
// evento de disponibilidade convidando respondentes, tamanhos
// virando lista de compra em rascunho revisável antes do pedido,
// ponto fraco virando tarefa com responsável e prazo, presença
// com vaga alimentando o evento sem segunda lista e promovendo a
// espera no evento ao desistir. Ação só com confirmação de quem
// comanda e permissão do módulo destino; anônima só agregada,
// sem convite nominal nem nome, recorte pequeno suprimido.
// Onda M5 (0091): conferência com gabarito fora das perguntas,
// sem vazamento para quem responde antes da liberação, ponto e
// explicação por pergunta, resultado imediato, depois do
// fechamento e liberado pelo responsável, média e mais erradas
// sem ranking, anônima com conferência recusada, banco de
// perguntas do escopo e coeditor e leitor convidados dentro do
// escopo de quem criou, com leitura e edição em evento e selo
// sem acesso.
// Onda 0092: imagem em pergunta e bloco no bucket privado com
// leitura só de quem já lê o formulário, envio só de quem cria
// ou coeditor no próprio prefixo, troca de imagem respondida
// versionando a pergunta e público com vários recortes em
// união chegando como lista nominal deduplicada, com
// form_add_audience somando só quem é novo e recusando o todo
// com alguém fora do escopo.
// Onda 0094: público editável e janelas por grupo de acesso
// (P1 a P4): grupo padrão, adicionar, mover, retirar e
// readmitir com resposta e rascunho preservados, janela no
// servidor para ler, rascunhar, enviar, editar, progresso,
// vaga e imagem, anúncio mínimo, aviso de abertura uma vez,
// lembrete pelo fechamento da pessoa, prorrogar faltantes,
// fechar e reabrir grupo, leitura por grupo com célula
// mínima de 5 na anônima e modelo com divisão em dias
// relativos repetindo com deslocamento.
// Baseline completa, reaplicação da 0085, da 0087, da 0088, da
// 0089, da 0090, da 0091, da 0092 e da 0094 duas vezes cada,
// nesta ordem.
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
const mig87 = readFileSync(
  `${root}/supabase/migrations/0087_formularios_perguntar_melhor.sql`,
  'utf8');
await db.exec(mig87);
await db.exec(mig87);
const mig88 = readFileSync(
  `${root}/supabase/migrations/0088_formularios_caminho_vaga_ritmo.sql`,
  'utf8');
await db.exec(mig88);
await db.exec(mig88);
const mig89 = readFileSync(
  `${root}/supabase/migrations/0089_formularios_ler_profundidade.sql`,
  'utf8');
await db.exec(mig89);
await db.exec(mig89);
const mig90 = readFileSync(
  `${root}/supabase/migrations/0090_formularios_resposta_acao.sql`,
  'utf8');
await db.exec(mig90);
await db.exec(mig90);
const mig91 = readFileSync(
  `${root}/supabase/migrations/0091_formularios_conferencia_duas_maos.sql`,
  'utf8');
await db.exec(mig91);
await db.exec(mig91);
const mig92 = readFileSync(
  `${root}/supabase/migrations/0092_formularios_imagem_publico_recortes.sql`,
  'utf8');
await db.exec(mig92);
await db.exec(mig92);
const mig94 = readFileSync(
  `${root}/supabase/migrations/0094_formularios_publico_janelas.sql`,
  'utf8');
await db.exec(mig94);
await db.exec(mig94);
console.log('baseline aplicada, 0085, 0087, 0088, 0089, 0090, 0091, 0092 e 0094 reaplicadas duas vezes');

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
check('seis modelos de partida em rascunho, sem duplicar',
  seeds.length === 6 && seeds.every((s) => s.status === 'rascunho')
  && seeds.some((s) => s.title === 'Prioridade do semestre')
  && seeds.some((s) => s.title === 'Conferência de treinamento'));
const dispSeed = await q(`
  select questions from public.form_templates
   where title = 'Disponibilidade de horários'
     and created_by is null`);
check('disponibilidade de partida em grade, em rascunho',
  dispSeed.length === 1
  && dispSeed[0].questions.some((item) => item.type === 'grade'
    && item.columns.includes('Noite')));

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

// Onda M1: formulário com todos os recursos novos. Subsistema
// Freios existe na semente; protótipo e núcleo são criados aqui.
await db.exec(`
insert into public.prototypes (name) values ('Protótipo Teste M1')
on conflict do nothing;`);
const nucleoNome = (await q(`
  select name from public.gestao_nucleos
   where is_active order by sort_order limit 1`))[0].name;
const pessoaNome = (await q(`
  select coalesce(nullif(btrim(display_name), ''), full_name) as nome
    from public.profiles where id = '${A[0]}'`))[0].nome;
const ocultaNome = (await q(`
  select coalesce(nullif(btrim(display_name), ''), full_name) as nome
    from public.profiles where id = '${OCULTA}'`))[0].nome;
const perguntasM1 = JSON.stringify([
  { id: 'm1', key: 'turno', label: 'Turno', type: 'escolha_unica', required: true, options: ['Manhã', 'Noite'], allow_other: true },
  { id: 'm2', key: 'frentes', label: 'Frentes', type: 'caixas_selecao', required: true, options: ['Oficina', 'Gestão', 'Patrocínio'], allow_other: true, min_selections: 1, max_selections: 2 },
  { id: 'm3', key: 'resumo', label: 'Resumo', type: 'texto_curto', required: false, max_chars: 10 },
  { id: 'm4', key: 'pessoas', label: 'Pessoas', type: 'numero', required: true, number_kind: 'inteiro', min: 0 },
  { id: 'm5', key: 'horario', label: 'Horário', type: 'hora', required: true },
  { id: 'm6', key: 'saida', label: 'Saída', type: 'data_hora', required: true },
  { id: 'm7', key: 'disponibilidade', label: 'Disponibilidade', type: 'grade', required: true, rows: ['Segunda', 'Terça'], columns: ['Manhã', 'Noite'], max_selections: 3 },
  { id: 'm8', key: 'itens', label: 'Itens', type: 'matriz_escala', required: true, rows: ['Clareza', 'Ritmo'], scale_min: 1, scale_max: 5 },
  { id: 'm9', key: 'prioridades', label: 'Prioridades', type: 'ordenacao', required: true, options: ['Oficina', 'Gestão', 'Patrocínio'] },
  { id: 'm10', key: 'subsistema', label: 'Subsistema', type: 'escolha_unica', required: true, dynamic_source: 'subsistema', options: [] },
  { id: 'm11', key: 'nucleo', label: 'Núcleo', type: 'lista_suspensa', required: false, dynamic_source: 'nucleo', options: [] },
  { id: 'm12', key: 'prototipo', label: 'Protótipo', type: 'lista_suspensa', required: false, dynamic_source: 'prototipo', options: [] },
  { id: 'm13', key: 'sugerida', label: 'Pessoa sugerida', type: 'lista_suspensa', required: false, dynamic_source: 'pessoa', options: [] },
]);
const criouM1 = await asUser(CAP, `
  select public.form_create('M1 teste', null,
    $json$${perguntasM1}$json$::jsonb, false, true, false, null,
    null, null, null) as id`);
check('M1: formulário com tipos novos criado', criouM1.ok);
const m1Id = criouM1.rows[0].id;
await asUser(CAP, `
  select public.form_open('${m1Id}',
    array[${A.slice(0, 3).map((u) => `'${u}'`).join(',')}]::uuid[])`);
const respostaM1 = {
  turno: 'Outro: Madrugada',
  frentes: ['Oficina', 'Outro: Mídias'],
  resumo: 'Curto',
  pessoas: 3,
  horario: '19:30',
  saida: '2027-01-15T06:00',
  disponibilidade: { Segunda: ['Noite'], Terça: ['Manhã', 'Noite'] },
  itens: { Clareza: 5, Ritmo: 3 },
  prioridades: ['Gestão', 'Oficina', 'Patrocínio'],
  subsistema: 'Freios',
  nucleo: nucleoNome,
  prototipo: 'Protótipo Teste M1',
  sugerida: pessoaNome,
};
const enviouM1 = await asUser(A[0], `
  select public.form_submit('${m1Id}',
    $json$${JSON.stringify(respostaM1)}$json$::jsonb)`);
check('M1: resposta completa aceita, dinâmicas do cadastro vivo',
  enviouM1.ok);
const gravadaM1 = await q(`
  select answers from public.form_responses
   where form_id = '${m1Id}' and member_id = '${A[0]}'`);
check('M1: texto dinâmico congelado na resposta gravada',
  gravadaM1[0].answers.subsistema === 'Freios'
  && gravadaM1[0].answers.sugerida === pessoaNome
  && gravadaM1[0].answers.turno === 'Outro: Madrugada');
const recusasM1 = [
  ['Outro sem texto', { turno: 'Outro: ' }],
  ['caixas acima do máximo', {
    frentes: ['Oficina', 'Gestão', 'Patrocínio'] }],
  ['caixas abaixo do mínimo', { frentes: [] }],
  ['texto acima do limite', { resumo: 'texto maior que dez' }],
  ['inteiro com casa decimal', { pessoas: 2.5 }],
  ['hora inválida', { horario: '25:00' }],
  ['data com hora inválida', { saida: '2027-02-30T06:00' }],
  ['grade com linha fora', {
    disponibilidade: { Quarta: ['Noite'] } }],
  ['grade acima do máximo de células', {
    disponibilidade: { Segunda: ['Manhã', 'Noite'],
      Terça: ['Manhã', 'Noite'] } }],
  ['matriz incompleta obrigatória', { itens: { Clareza: 5 } }],
  ['matriz fora da escala', { itens: { Clareza: 5, Ritmo: 9 } }],
  ['ordenação incompleta', { prioridades: ['Gestão', 'Oficina'] }],
  ['ordenação repetida', {
    prioridades: ['Gestão', 'Gestão', 'Oficina'] }],
  ['dinâmica fora do cadastro', { subsistema: 'Inexistente' }],
  ['pessoa oculta como opção dinâmica', { sugerida: ocultaNome }],
  ['protótipo fora do cadastro', { prototipo: 'Não existe' }],
];
for (const [nome, patch] of recusasM1) {
  const tentativa = await asUser(A[1], `
    select public.form_submit('${m1Id}',
      $json$${JSON.stringify({ ...respostaM1, ...patch })}$json$::jsonb)`);
  check(`M1: servidor recusa ${nome}`, !tentativa.ok);
}
const seloM1 = await asUser(SELO, `
  select * from public.form_responses where form_id = '${m1Id}'`);
check('M1: selo continua sem leitura de resposta',
  seloM1.ok && seloM1.rows.length === 0);
// Definição inválida recusada já na criação.
const definicaoRuim = await asUser(CAP, `
  select public.form_create('M1 ruim', null,
    $json$${JSON.stringify([
      { id: 'x1', key: 'grade_ruim', label: 'Grade', type: 'grade',
        required: true, rows: ['Segunda'], columns: ['Noite'] },
    ])}$json$::jsonb, false, false, false, null, null, null, null)
    as id`);
check('M1: grade com uma coluna recusada na definição',
  !definicaoRuim.ok);
// Trocar colunas de grade respondida cria versão nova.
const atuaisM1 = (await q(`
  select questions from public.form_surveys where id = '${m1Id}'`
))[0].questions;
const gradeNova = atuaisM1.map((item) => item.key === 'disponibilidade'
  ? { ...item, columns: ['Manhã', 'Tarde', 'Noite'] } : item);
const salvouM1 = await asUser(CAP, `
  select public.form_save_questions('${m1Id}',
    $json$${JSON.stringify(gradeNova)}$json$::jsonb)`);
const depoisM1 = (await q(`
  select questions from public.form_surveys where id = '${m1Id}'`
))[0].questions;
const gradeAntiga = depoisM1.find((item) => item.id === 'm7');
const gradeVersao = depoisM1.find((item) => item.id !== 'm7'
  && item.type === 'grade' && !item.archived);
check('M1: mudar colunas de grade respondida arquiva e versiona',
  salvouM1.ok && gradeAntiga.archived === true
  && Boolean(gradeVersao)
  && gradeVersao.columns.includes('Tarde'));
// Anônima com grade: sem vínculo também no tipo novo.
const criouAnonM1 = await asUser(CAP, `
  select public.form_create('M1 anonima', null,
    $json$${JSON.stringify([
      { id: 'a1', key: 'disp', label: 'Disponibilidade',
        type: 'grade', required: true,
        rows: ['Segunda'], columns: ['Manhã', 'Noite'] },
    ])}$json$::jsonb, true, false, false, null, null, null, null)
    as id`);
const anonM1Id = criouAnonM1.rows[0].id;
await asUser(CAP, `
  select public.form_open('${anonM1Id}',
    array[${A.map((u) => `'${u}'`).join(',')}]::uuid[])`);
for (let i = 0; i < 5; i += 1) {
  const r = await asUser(A[i], `
    select public.form_submit('${anonM1Id}',
      '{"disp":{"Segunda":["Noite"]}}'::jsonb)`);
  if (!r.ok) throw new Error(`submit anonimo M1 ${i}: ${r.message}`);
}
const vinculoM1 = await q(`
  select count(*)::int as total,
         count(member_id)::int as com_vinculo
    from public.form_responses where form_id = '${anonM1Id}'`);
const resumoAnonM1 = await asUser(CAP,
  `select public.form_get_anonymous_responses('${anonM1Id}') as r`);
check('M1: anônima com grade sem vínculo e resumo com 5',
  vinculoM1[0].total === 5 && vinculoM1[0].com_vinculo === 0
  && resumoAnonM1.ok && resumoAnonM1.rows[0].r.length === 5);


// ---- Onda M2: caminho, vaga e ritmo -------------------------------------
const json = (value) => `$json$${JSON.stringify(value)}$json$::jsonb`;
const audienciaSql = (ids) =>
  `array[${ids.map((u) => `'${u}'`).join(',')}]::uuid[]`;

// Caminho: ir para seção, pular seção e encerrar.
const perguntasCaminho = [
  { id: 'c1', key: 'funcao', label: 'Sua função', type: 'escolha_unica', required: true, options: ['Piloto', 'Box', 'Não fui'], branch_rules: [
    { option: 'Piloto', action: 'secao', target: 'secao_piloto' },
    { option: 'Box', action: 'pular' },
    { option: 'Não fui', action: 'encerrar' } ] },
  { id: 'c2', key: 'secao_piloto', label: 'Piloto', type: 'secao', required: false },
  { id: 'c3', key: 'pilotagem', label: 'Pilotagem', type: 'escala', required: true, scale_min: 1, scale_max: 5 },
  { id: 'c4', key: 'secao_box', label: 'Box', type: 'secao', required: false },
  { id: 'c5', key: 'box', label: 'Box', type: 'escala', required: true, scale_min: 1, scale_max: 5 },
  { id: 'c6', key: 'secao_geral', label: 'Geral', type: 'secao', required: false },
  { id: 'c7', key: 'geral', label: 'Geral', type: 'texto_curto', required: false },
];
const criouCaminho = await asUser(CAP, `
  select public.form_create('M2 caminho', null,
    ${json(perguntasCaminho)}, false, true, false, null, null,
    null, null) as id`);
const caminhoId = criouCaminho.rows[0].id;
await asUser(CAP, `
  select public.form_open('${caminhoId}', ${audienciaSql(A)})`);
const encerrouFora = await asUser(A[0], `
  select public.form_submit('${caminhoId}',
    '{"funcao":"Não fui","geral":"fui sim"}'::jsonb)`);
check('M2: encerrar recusa resposta fora do caminho',
  !encerrouFora.ok && encerrouFora.message.includes('fora do caminho'));
const encerrou = await asUser(A[0], `
  select public.form_submit('${caminhoId}',
    '{"funcao":"Não fui"}'::jsonb)`);
check('M2: encerrar aceita só o trecho percorrido', encerrou.ok);
const pulouFora = await asUser(A[1], `
  select public.form_submit('${caminhoId}',
    '{"funcao":"Box","pilotagem":5,"box":4}'::jsonb)`);
check('M2: pular seção recusa resposta da seção pulada',
  !pulouFora.ok && pulouFora.message.includes('fora do caminho'));
const pulou = await asUser(A[1], `
  select public.form_submit('${caminhoId}',
    '{"funcao":"Box","box":4,"geral":"ok"}'::jsonb)`);
check('M2: pular seção aceita box e geral sem piloto', pulou.ok);
const foiPiloto = await asUser(A[2], `
  select public.form_submit('${caminhoId}',
    '{"funcao":"Piloto","pilotagem":5,"box":3}'::jsonb)`);
check('M2: ir para seção segue a ordem depois dela', foiPiloto.ok);
const caminhoRuim = await asUser(CAP, `
  select public.form_create('M2 caminho ruim', null,
    ${json([{ id: 'x1', key: 'funcao', label: 'Função', type: 'escolha_unica', required: true, options: ['A', 'B'], branch_rules: [{ option: 'A', action: 'secao', target: 'nao_existe' }] }])},
    false, false, false, null, null, null, null) as id`);
check('M2: caminho para seção inexistente recusado na definição',
  !caminhoRuim.ok);

// Vaga: limite, espera ordenada, contagem, promoção ao editar
// para fora e ao desistir, com aviso interno.
const perguntasVaga = [
  { id: 'v1', key: 'turno', label: 'Turno da oficina', type: 'escolha_unica', required: true, options: ['Manhã', 'Tarde'], slot_limits: { 'Manhã': 1, 'Tarde': 1 } },
  { id: 'v2', key: 'frentes', label: 'Frentes', type: 'caixas_selecao', required: false, options: ['Freios', 'Gestão'], slot_limits: { Freios: 1 } },
];
const criouVaga = await asUser(CAP, `
  select public.form_create('M2 vaga', null, ${json(perguntasVaga)},
    false, true, false, null, null, null, null,
    'Obrigado. A escala sai depois do fechamento.', true, true)
    as id`);
const vagaId = criouVaga.rows[0].id;
const vagaForm = await q(`
  select confirmation_message, remind_3d, remind_1d
    from public.form_surveys where id = '${vagaId}'`);
check('M2: mensagem de confirmação e lembretes gravados',
  vagaForm[0].confirmation_message.includes('escala')
  && vagaForm[0].remind_3d === true && vagaForm[0].remind_1d === true);
await asUser(CAP, `
  select public.form_open('${vagaId}', ${audienciaSql(A)})`);
await asUser(A[0], `
  select public.form_submit('${vagaId}',
    '{"turno":"Manhã","frentes":["Freios"]}'::jsonb)`);
await asUser(A[1], `
  select public.form_submit('${vagaId}',
    '{"turno":"Manhã","frentes":["Freios"]}'::jsonb)`);
await asUser(A[2], `
  select public.form_submit('${vagaId}',
    '{"turno":"Tarde"}'::jsonb)`);
const claims1 = await q(`
  select member_id, question_key, option_value, status
    from public.form_slot_claims where form_id = '${vagaId}'
   order by id`);
const claimOf = (rows, member, key) => rows.find(
  (r) => r.member_id === member && r.question_key === key);
check('M2: última vaga confirma um e o outro espera em ordem',
  claimOf(claims1, A[0], 'turno').status === 'confirmada'
  && claimOf(claims1, A[1], 'turno').status === 'espera'
  && claimOf(claims1, A[1], 'frentes').status === 'espera'
  && claimOf(claims1, A[2], 'turno').status === 'confirmada');
const contagem = await asUser(A[1],
  `select public.form_slot_counts('${vagaId}') as c`);
const manha = contagem.rows[0].c.find(
  (item) => item.option_value === 'Manhã');
check('M2: contagem ao vivo sem nome, com a própria espera',
  contagem.ok && manha.limit === 1 && manha.confirmed === 1
  && manha.waiting === 1 && manha.own_status === 'espera'
  && manha.own_position === 1
  && !JSON.stringify(contagem.rows[0].c).includes(A[0]));
const seloVaga = await asUser(SELO,
  `select public.form_slot_counts('${vagaId}') as c`);
const seloClaims = await asUser(SELO,
  'select * from public.form_slot_claims');
check('M2: selo sozinho não conta nem lê vaga',
  !seloVaga.ok && seloClaims.ok && seloClaims.rows.length === 0);
const alheioClaims = await asUser(A[3],
  `select * from public.form_slot_claims
    where form_id = '${vagaId}'`);
check('M2: público lê só a própria vaga, não a dos outros',
  alheioClaims.ok && alheioClaims.rows.length === 0);
// Editar para fora libera Manhã e promove A[1] com aviso.
const notifAntes = (await q(`
  select count(*)::int as n from public.notifications
   where user_id = '${A[1]}' and title = 'Vaga confirmada'`))[0].n;
await asUser(A[0], `
  select public.form_submit('${vagaId}',
    '{"turno":"Tarde","frentes":[]}'::jsonb)`);
const claims2 = await q(`
  select member_id, question_key, option_value, status
    from public.form_slot_claims where form_id = '${vagaId}'
   order by id`);
const notifDepois = (await q(`
  select count(*)::int as n from public.notifications
   where user_id = '${A[1]}' and title = 'Vaga confirmada'`))[0].n;
check('M2: editar para fora promove a espera com aviso interno',
  claimOf(claims2, A[1], 'turno').status === 'confirmada'
  && claimOf(claims2, A[1], 'frentes').status === 'confirmada'
  && claimOf(claims2, A[0], 'turno').status === 'espera'
  && notifDepois === notifAntes + 2);
// Desistir libera Tarde e promove A[0].
const desistiu = await asUser(A[2],
  `select public.form_withdraw('${vagaId}')`);
const claims3 = await q(`
  select member_id, question_key, option_value, status
    from public.form_slot_claims where form_id = '${vagaId}'
   order by id`);
const marcaDesistiu = await q(`
  select count(*)::int as n from public.form_response_marks
   where form_id = '${vagaId}' and member_id = '${A[2]}'`);
check('M2: desistir apaga resposta e marca e promove a espera',
  desistiu.ok && marcaDesistiu[0].n === 0
  && claimOf(claims3, A[0], 'turno').status === 'confirmada'
  && !claims3.some((r) => r.member_id === A[2]));
// Aumentar o limite promove quem espera, sem versionar pergunta.
await asUser(A[3], `
  select public.form_submit('${vagaId}',
    '{"turno":"Manhã"}'::jsonb)`);
const perguntasVaga2 = perguntasVaga.map((item) =>
  item.key === 'turno'
    ? { ...item, slot_limits: { 'Manhã': 2, 'Tarde': 1 } } : item);
await asUser(CAP, `
  select public.form_save_questions('${vagaId}',
    ${json(perguntasVaga2)})`);
const claims4 = await q(`
  select member_id, question_key, status, promoted_at
    from public.form_slot_claims where form_id = '${vagaId}'`);
check('M2: aumentar limite promove a espera sem nova versão',
  claimOf(claims4, A[3], 'turno').status === 'confirmada'
  && Boolean(claimOf(claims4, A[3], 'turno').promoted_at));

// Serialização da última vaga: o envio trava a linha do
// formulário antes de reconciliar. PGlite é uma conexão só,
// então a prova é a trava segurada dentro da transação mais o
// desfecho de dois envios pela mesma última vaga: um confirma,
// o outro espera, e o limite nunca passa.
const criouCorrida = await asUser(CAP, `
  select public.form_create('M2 corrida', null,
    ${json([{ id: 'r1', key: 'vaga', label: 'Vaga', type: 'escolha_unica', required: true, options: ['Única', 'Outra'], slot_limits: { 'Única': 1 } }])},
    false, false, false, null, null, null, null) as id`);
const corridaId = criouCorrida.rows[0].id;
await asUser(CAP, `
  select public.form_open('${corridaId}', ${audienciaSql(A)})`);
await db.exec(`begin;
  select set_config('test.uid', '${A[0]}', false);
  set local role authenticated;`);
await db.query(`
  select public.form_submit('${corridaId}',
    '{"vaga":"Única"}'::jsonb)`);
const travas = await db.query(`
  select count(*)::int as n from pg_locks
   where relation = 'public.form_surveys'::regclass
     and pid = pg_backend_pid() and granted`);
await db.exec('commit;');
check('M2: envio segura a trava da linha do formulário',
  travas.rows[0].n >= 1);
await asUser(A[1], `
  select public.form_submit('${corridaId}',
    '{"vaga":"Única"}'::jsonb)`);
const corrida = await q(`
  select status, count(*)::int as n from public.form_slot_claims
   where form_id = '${corridaId}' group by status`);
check('M2: dois pela última vaga, um confirma e um espera',
  corrida.find((r) => r.status === 'confirmada').n === 1
  && corrida.find((r) => r.status === 'espera').n === 1);

// Anônima com vaga recusada; anônima com caminho pode, sem vínculo.
const anonVaga = await asUser(CAP, `
  select public.form_create('M2 anonima vaga', null,
    ${json(perguntasVaga)}, true, false, false, null, null,
    null, null) as id`);
check('M2: vaga em pesquisa anônima recusada no servidor',
  !anonVaga.ok && anonVaga.message.includes('anonima'));
const criouAnonCaminho = await asUser(CAP, `
  select public.form_create('M2 anonima caminho', null,
    ${json(perguntasCaminho)}, true, false, false, null, null,
    null, null) as id`);
const anonCaminhoId = criouAnonCaminho.rows[0].id;
await asUser(CAP, `
  select public.form_open('${anonCaminhoId}',
    ${audienciaSql(A)})`);
const anonFora = await asUser(A[0], `
  select public.form_submit('${anonCaminhoId}',
    '{"funcao":"Não fui","geral":"x"}'::jsonb)`);
const anonDentro = await asUser(A[0], `
  select public.form_submit('${anonCaminhoId}',
    '{"funcao":"Não fui"}'::jsonb)`);
const vinculoAnon = await q(`
  select count(*)::int as total,
         count(member_id)::int as com_vinculo
    from public.form_responses
   where form_id = '${anonCaminhoId}'`);
check('M2: anônima com caminho sem vínculo e fora recusado',
  !anonFora.ok && anonDentro.ok && vinculoAnon[0].total === 1
  && vinculoAnon[0].com_vinculo === 0);
const desistirAnon = await asUser(A[0],
  `select public.form_withdraw('${anonCaminhoId}')`);
check('M2: anônima não desiste, porque não tem vínculo',
  !desistirAnon.ok);

// Abertura agendada: varredura abre, oculta depois sai.
const criouAgendado = await asUser(CAP, `
  select public.form_create('M2 agendado', null,
    ${json([{ id: 'g1', key: 'ok', label: 'Ok', type: 'sim_nao', required: true }])},
    false, false, false, null, null,
    (now() + interval '5 days'), null) as id`);
const agendadoId = criouAgendado.rows[0].id;
const agendou = await asUser(CAP, `
  select public.form_schedule_open('${agendadoId}',
    now() + interval '1 hour',
    ${audienciaSql([A[0], A[1], A[2]])})`);
await asUser(CAP, 'select public.form_sweep_deadlines()');
const aindaRascunho = await q(`
  select status from public.form_surveys
   where id = '${agendadoId}'`);
check('M2: agendado não abre antes da hora',
  agendou.ok && aindaRascunho[0].status === 'rascunho');
await asUser(CAP,
  `select public.set_member_hidden('${A[2]}', true) as ok`);
await db.exec(`
  update public.form_surveys
     set opens_at = now() - interval '1 minute'
   where id = '${agendadoId}'`);
await asUser(CAP, 'select public.form_sweep_deadlines()');
const abriuAgendado = await q(`
  select status, opens_at, opened_at from public.form_surveys
   where id = '${agendadoId}'`);
const publicoAgendado = await q(`
  select member_id, removed_at from public.form_audience
   where form_id = '${agendadoId}' order by member_id`);
check('M2: varredura abre agendado e retira conta oculta do público',
  abriuAgendado[0].status === 'aberto'
  && abriuAgendado[0].opens_at === null
  && Boolean(abriuAgendado[0].opened_at)
  && publicoAgendado.filter((r) => r.removed_at === null).length === 2
  && publicoAgendado.some(
    (r) => r.member_id === A[2] && r.removed_at !== null));
await asUser(CAP,
  `select public.set_member_hidden('${A[2]}', false) as ok`);

// Lembrete programado 3d e 1d no teto de um por dia com o manual.
const criouRitmo = await asUser(CAP, `
  select public.form_create('M2 ritmo', null,
    ${json([{ id: 't1', key: 'ok', label: 'Ok', type: 'sim_nao', required: true }])},
    false, false, false, null, null,
    (((now() at time zone 'America/Bahia')::date + 3)::timestamp
      + interval '23 hours') at time zone 'America/Bahia',
    null, null, true, true) as id`);
const ritmoId = criouRitmo.rows[0].id;
await asUser(CAP, `
  select public.form_open('${ritmoId}',
    ${audienciaSql([A[0], A[1]])})`);
const manual = await asUser(CAP,
  `select public.form_remind('${ritmoId}') as n`);
const sweepMesmoDia = await asUser(CAP,
  'select public.form_sweep_deadlines() as n');
const marcoAposManual = await q(`
  select reminded_3d_on from public.form_audience
   where form_id = '${ritmoId}'`);
check('M2: programado respeita o teto do manual no mesmo dia',
  manual.rows[0].n === 2
  && marcoAposManual.every((r) => r.reminded_3d_on === null));
await db.exec(`
  update public.form_audience
     set last_reminded_on =
       (now() at time zone 'America/Bahia')::date - 1
   where form_id = '${ritmoId}'`);
await asUser(CAP, 'select public.form_sweep_deadlines()');
const marco3d = await q(`
  select reminded_3d_on, reminded_1d_on, last_reminded_on
    from public.form_audience where form_id = '${ritmoId}'`);
check('M2: lembrete de 3 dias sai e marca o marco por pessoa',
  marco3d.every((r) => r.reminded_3d_on !== null
    && r.reminded_1d_on === null));
await db.exec(`
  update public.form_surveys
     set deadline_at =
       (((now() at time zone 'America/Bahia')::date + 1)::timestamp
         + interval '23 hours') at time zone 'America/Bahia'
   where id = '${ritmoId}';
  update public.form_audience
     set last_reminded_on =
       (now() at time zone 'America/Bahia')::date - 1
   where form_id = '${ritmoId}'`);
await asUser(CAP, 'select public.form_sweep_deadlines()');
const marco1d = await q(`
  select reminded_1d_on from public.form_audience
   where form_id = '${ritmoId}'`);
const notifRitmo = await q(`
  select count(*)::int as n from public.notifications
   where user_id in ('${A[0]}', '${A[1]}')
     and body like '%M2 ritmo%'`);
check('M2: lembrete de 1 dia sai uma vez, sem repetir marco',
  marco1d.every((r) => r.reminded_1d_on !== null)
  && notifRitmo[0].n === 8);
  // abertura, manual, 3 dias e 1 dia, duas pessoas cada

// Repetir do modelo: título e datas novos, vínculo mantido.
const criouModelo = await asUser(CAP, `
  select public.form_create_template('M2 modelo pulso', null,
    ${json([{ id: 'm1', key: 'pulso', label: 'Pulso', type: 'escala', required: true, scale_min: 1, scale_max: 5 }])},
    false, true, false, 365, 'Obrigado pelo pulso.', true, false)
    as id`);
const modeloId = criouModelo.rows[0].id;
const repetirRascunho = await asUser(CAP, `
  select public.form_repeat_template('${modeloId}',
    'Pulso repetido', null, null, null) as id`);
check('M2: repetir pede modelo ativo', !repetirRascunho.ok);
await asUser(CAP, `
  select public.form_set_template_status('${modeloId}', 'ativo')`);
const repetiuAgendado = await asUser(CAP, `
  select public.form_repeat_template('${modeloId}',
    'Pulso de janeiro', now() + interval '2 days',
    now() + interval '9 days',
    ${audienciaSql([A[0], A[1]])}) as id`);
const repetidoId = repetiuAgendado.rows[0].id;
const repetido = await q(`
  select title, status, template_id, opens_at, deadline_at,
         confirmation_message, remind_3d
    from public.form_surveys where id = '${repetidoId}'`);
check('M2: repetir agenda com título novo e vínculo com o modelo',
  repetiuAgendado.ok && repetido[0].title === 'Pulso de janeiro'
  && repetido[0].status === 'rascunho'
  && repetido[0].template_id === modeloId
  && Boolean(repetido[0].opens_at)
  && repetido[0].confirmation_message === 'Obrigado pelo pulso.'
  && repetido[0].remind_3d === true);
const repetiuAberto = await asUser(CAP, `
  select public.form_repeat_template('${modeloId}',
    'Pulso aberto agora', null, now() + interval '7 days',
    ${audienciaSql([A[0]])}) as id`);
const abertoAgora = await q(`
  select status, opened_at from public.form_surveys
   where id = '${repetiuAberto.rows[0].id}'`);
check('M2: repetir com público sem data abre no mesmo ato',
  repetiuAberto.ok && abertoAgora[0].status === 'aberto'
  && Boolean(abertoAgora[0].opened_at));
const repetiuRascunho = await asUser(CAP, `
  select public.form_repeat_template('${modeloId}',
    'Pulso rascunho', null, null, null) as id`);
const rascunhoRepetido = await q(`
  select status, template_id from public.form_surveys
   where id = '${repetiuRascunho.rows[0].id}'`);
check('M2: repetir sem público nasce rascunho vinculado',
  repetiuRascunho.ok && rascunhoRepetido[0].status === 'rascunho'
  && rascunhoRepetido[0].template_id === modeloId);

// M4: leitura profunda. Identificada cruza todo recorte; anônima
// só célula mínima de 5, agregada no servidor e sem vínculo.
const perguntasM4 = [
  { id: 's1', key: 'secao_inicio', label: 'Início', type: 'secao', required: false },
  { id: 'q1', key: 'turno', label: 'Turno', type: 'escolha_unica', required: true, options: ['Manhã', 'Noite'] },
  { id: 's2', key: 'secao_nota', label: 'Nota', type: 'secao', required: false },
  { id: 'q2', key: 'nota', label: 'Nota', type: 'escala', required: true, scale_min: 1, scale_max: 5 },
  { id: 'q3', key: 'obs', label: 'Observações', type: 'texto_longo', required: false },
];
const criouM4 = await asUser(CAP, `
  select public.form_create('M4 identificado', null,
    ${json(perguntasM4)}, false, false, false, null, null, null,
    null) as id`);
const m4Id = criouM4.rows[0].id;
await asUser(CAP, `
  select public.form_open('${m4Id}',
    ${audienciaSql([A[0], A[1], A[2], A[3], FORA])})`);
// Funil: abertura e seção sem conteúdo, antes do envio.
await asUser(A[2],
  `select public.form_record_progress('${m4Id}', '')`);
await asUser(A[3],
  `select public.form_record_progress('${m4Id}', 'secao_nota')`);
const progressoFora = await asUser(A[5],
  `select public.form_record_progress('${m4Id}', '')`);
check('M4: funil só registra quem está no público',
  !progressoFora.ok);
const progressoSecaoRuim = await asUser(A[2],
  `select public.form_record_progress('${m4Id}', 'turno')`);
check('M4: funil recusa chave que não é seção',
  !progressoSecaoRuim.ok);
await asUser(A[0],
  `select public.form_record_progress('${m4Id}', 'secao_nota')`);
await asUser(A[0], `
  select public.form_submit('${m4Id}',
    '{"turno":"Noite","nota":4}'::jsonb)`);
await asUser(A[1], `
  select public.form_submit('${m4Id}',
    '{"turno":"Manhã","nota":5}'::jsonb)`);
await asUser(FORA, `
  select public.form_submit('${m4Id}',
    '{"turno":"Noite","nota":2}'::jsonb)`);
const carimbo = await q(`
  select member_id, cross_subsystem, cross_role
    from public.form_responses where form_id = '${m4Id}'
   order by cross_subsystem`);
check('M4: envio carimba recorte de grupo, sem virar a pessoa',
  carimbo.length === 3
  && carimbo.every((r) => r.cross_subsystem && r.cross_role));
const cruzIdent = await asUser(CAP, `
  select public.form_cross_tab('${m4Id}', 'subsistema', 'turno')
    as data`);
const cruzIdentData = cruzIdent.rows[0].data;
check('M4: cruzamento identificado mostra recorte pequeno',
  cruzIdent.ok && cruzIdentData.total === 3
  && cruzIdentData.groups.length === 2
  && cruzIdentData.groups.some((g) => g.total === 1)
  && cruzIdentData.suppressed_groups === 0);
const cruzCargo = await asUser(CAP, `
  select public.form_cross_tab('${m4Id}', 'cargo', 'nota')
    as data`);
check('M4: cruzamento por cargo com média do recorte',
  cruzCargo.ok && cruzCargo.rows[0].data.groups.length >= 1
  && cruzCargo.rows[0].data.groups
    .every((g) => typeof g.average === 'number'));
const cruzNucleo = await asUser(CAP, `
  select public.form_cross_tab('${m4Id}', 'nucleo', 'turno')
    as data`);
const cruzTemporada = await asUser(CAP, `
  select public.form_cross_tab('${m4Id}', 'temporada', 'turno')
    as data`);
check('M4: cruzamento por núcleo e temporada declara sem registro',
  cruzNucleo.ok && cruzTemporada.ok
  && cruzNucleo.rows[0].data.groups
    .some((g) => g.label.includes('Sem núcleo'))
  && cruzTemporada.rows[0].data.groups
    .some((g) => g.label.includes('Sem temporada')));
const cruzInvalido = await asUser(CAP, `
  select public.form_cross_tab('${m4Id}', 'planeta', 'turno')
    as data`);
const cruzTexto = await asUser(CAP, `
  select public.form_cross_tab('${m4Id}', 'subsistema', 'obs')
    as data`);
check('M4: recorte inválido e texto fora do cruzamento recusados',
  !cruzInvalido.ok && !cruzTexto.ok);
const funil = await asUser(CAP,
  `select public.form_funnel('${m4Id}') as data`);
const funilData = funil.rows[0].data;
const funilNota = funilData.sections
  .find((item) => item.key === 'secao_nota');
check('M4: funil conta abriram, pararam e enviaram sem nome',
  funil.ok && funilData.audience === 5
  && funilData.opened === 3 && funilData.submitted === 3
  && funilNota.reached === 2 && funilNota.stopped === 1
  && !JSON.stringify(funilData).includes(A[3]));
const funilDireto = await asUser(CAP, `
  select member_id from public.form_progress_events
   where form_id = '${m4Id}'`);
check('M4: evento de funil alheio não é lido direto',
  funilDireto.ok && funilDireto.rows.length === 0);
const seloCruz = await asUser(SELO, `
  select public.form_cross_tab('${m4Id}', 'subsistema', 'turno')
    as data`);
const seloFunil = await asUser(SELO,
  `select public.form_funnel('${m4Id}') as data`);
const membroCruz = await asUser(A[0], `
  select public.form_cross_tab('${m4Id}', 'subsistema', 'turno')
    as data`);
check('M4: selo sozinho e membro comum sem cruzamento nem funil',
  !seloCruz.ok && !seloFunil.ok && !membroCruz.ok);

// Anônima: 5 de Freios e 1 de Powertrain. Só Freios detalha.
const criouM4Anon = await asUser(CAP, `
  select public.form_create('M4 anonima', null,
    ${json(perguntasM4)}, true, false, false, null, null, null,
    null) as id`);
const m4AnonId = criouM4Anon.rows[0].id;
await asUser(CAP, `
  select public.form_open('${m4AnonId}',
    ${audienciaSql([...A.slice(0, 5), FORA])})`);
for (const uid of A.slice(0, 5)) {
  await asUser(uid, `
    select public.form_submit('${m4AnonId}',
      '{"turno":"Noite","nota":4}'::jsonb)`);
}
await asUser(FORA, `
  select public.form_submit('${m4AnonId}',
    '{"turno":"Manhã","nota":1}'::jsonb)`);
const anonRows = await q(`
  select member_id, cross_subsystem from public.form_responses
   where form_id = '${m4AnonId}'`);
check('M4: anônima segue sem vínculo, com carimbo de grupo',
  anonRows.length === 6
  && anonRows.every((r) => r.member_id === null
    && r.cross_subsystem));
const cruzAnon = await asUser(CAP, `
  select public.form_cross_tab('${m4AnonId}', 'subsistema',
    'turno') as data`);
const cruzAnonData = cruzAnon.rows[0].data;
check('M4: anônima só detalha célula mínima de 5 no servidor',
  cruzAnon.ok && cruzAnonData.groups.length === 1
  && cruzAnonData.groups[0].total === 5
  && cruzAnonData.suppressed_groups === 1
  && cruzAnonData.suppressed_responses === 1
  && !JSON.stringify(cruzAnonData).includes('Powertrain'));
const cruzAnonDireto = await asUser(CAP, `
  select cross_subsystem from public.form_responses
   where form_id = '${m4AnonId}'`);
check('M4: carimbo anônimo não vaza por select direto',
  cruzAnonDireto.ok && cruzAnonDireto.rows.length === 0);

// Exportação registrada do recorte ou do todo, declarado.
const exportRecortePequeno = await asUser(CAP, `
  select public.form_log_export_scoped('${m4AnonId}', 'csv',
    'recorte', 3, 6)`);
check('M4: recorte anônimo abaixo de 5 não exporta',
  !exportRecortePequeno.ok);
const exportRecorte = await asUser(CAP, `
  select public.form_log_export_scoped('${m4AnonId}', 'csv',
    'recorte', 5, 6)`);
const exportTodo = await asUser(CAP, `
  select public.form_log_export_scoped('${m4Id}', 'planilha',
    'todo', 3, 3)`);
const exportInvalida = await asUser(CAP, `
  select public.form_log_export_scoped('${m4Id}', 'csv',
    'recorte', 9, 3)`);
const seloExport = await asUser(SELO, `
  select public.form_log_export_scoped('${m4Id}', 'csv',
    'todo', 3, 3)`);
const exportLog = await q(`
  select detail from public.form_events
   where event_type = 'exportacao'
     and form_id in ('${m4Id}', '${m4AnonId}')
   order by created_at`);
check('M4: exportação registra escopo e linhas, sem conteúdo',
  exportRecorte.ok && exportTodo.ok && !exportInvalida.ok
  && !seloExport.ok
  && exportLog.some((r) => r.detail === 'csv recorte 5 de 6')
  && exportLog.some((r) => r.detail === 'planilha todo 3 de 3'));
const cruzLog = await q(`
  select detail from public.form_events
   where event_type = 'cruzamento_lido'
     and form_id = '${m4AnonId}'`);
check('M4: leitura do cruzamento anônimo fica registrada',
  cruzLog.length >= 1
  && cruzLog.every((r) => !r.detail.includes('Noite')));


// M3: resposta virando ação, sempre confirmada, permissão do
// módulo destino no servidor e anônima só agregada.
const perguntasM3 = [
  { id: 'g1', key: 'disp', label: 'Disponibilidade', type: 'grade',
    required: true, rows: ['Terça', 'Quarta'],
    columns: ['Tarde', 'Noite'] },
  { id: 't1', key: 'tamanho', label: 'Tamanho da camisa',
    type: 'escolha_unica', required: true,
    options: ['P', 'M', 'G'] },
  { id: 'n1', key: 'nota', label: 'Nota geral', type: 'escala',
    required: true, scale_min: 1, scale_max: 5 },
  { id: 'm1', key: 'itens', label: 'Itens', type: 'matriz_escala',
    required: true, rows: ['Box', 'Transporte'],
    scale_min: 1, scale_max: 5 },
  { id: 'p1', key: 'presenca', label: 'Presença no turno',
    type: 'escolha_unica', required: false,
    options: ['Noite', 'Manhã'], slot_limits: { Noite: 2 } },
];
const criouM3 = await asUser(CAP, `
  select public.form_create('M3 acao', null,
    ${json(perguntasM3)}, false, true, false, null, null, null,
    null) as id`);
const m3Id = criouM3.rows[0].id;
await asUser(CAP, `
  select public.form_open('${m3Id}',
    ${audienciaSql([...A, FORA])})`);
const respostasM3 = [
  [A[0], { disp: { 'Terça': ['Noite'] }, tamanho: 'M', nota: 4,
    itens: { Box: 2, Transporte: 5 }, presenca: 'Noite' }],
  [A[1], { disp: { 'Terça': ['Noite'] }, tamanho: 'M', nota: 5,
    itens: { Box: 3, Transporte: 4 } }],
  [A[2], { disp: { Quarta: ['Tarde'] }, tamanho: 'G', nota: 2,
    itens: { Box: 2, Transporte: 3 }, presenca: 'Noite' }],
  [A[3], { disp: { 'Terça': ['Noite'] }, tamanho: 'P', nota: 3,
    itens: { Box: 4, Transporte: 4 }, presenca: 'Noite' }],
  [FORA, { disp: { 'Terça': ['Noite'] }, tamanho: 'M', nota: 1,
    itens: { Box: 1, Transporte: 2 } }],
];
for (const [uid, answers] of respostasM3) {
  const envio = await asUser(uid, `
    select public.form_submit('${m3Id}',
      ${json(answers)})`);
  if (!envio.ok) throw new Error(`M3 envio falhou: ${envio.message}`);
}
const calor = await asUser(CAP, `
  select public.form_grid_heatmap('${m3Id}', 'disp', null) as data`);
const calorFreios = await asUser(CAP, `
  select public.form_grid_heatmap('${m3Id}', 'disp', 'Freios')
    as data`);
const calorSelo = await asUser(SELO, `
  select public.form_grid_heatmap('${m3Id}', 'disp', null) as data`);
const calorMembro = await asUser(A[0], `
  select public.form_grid_heatmap('${m3Id}', 'disp', null) as data`);
check('M3: mapa de calor com recorte por subsistema no servidor',
  calor.ok && calor.rows[0].data.total === 5
  && calor.rows[0].data.best.row === 'Terça'
  && calor.rows[0].data.best.column === 'Noite'
  && calor.rows[0].data.best.count === 4
  && calorFreios.rows[0].data.total === 4
  && calorFreios.rows[0].data.best.count === 3
  && calorFreios.rows[0].data.suppressed === false
  && !calorSelo.ok && !calorMembro.ok);

const eventoMembro = await asUser(A[0], `
  select public.form_action_create_event('${m3Id}', 'disp',
    'Terça', 'Noite', 'Oficina terça', '2027-02-02T19:00:00-03:00',
    null, 'Oficina', null, true, 'Oficina') as data`);
const eventoSelo = await asUser(SELO, `
  select public.form_action_create_event('${m3Id}', 'disp',
    'Terça', 'Noite', 'Oficina terça', '2027-02-02T19:00:00-03:00',
    null, 'Oficina', null, true, 'Oficina') as data`);
const eventoM3 = await asUser(CAP, `
  select public.form_action_create_event('${m3Id}', 'disp',
    'Terça', 'Noite', 'Oficina terça à noite',
    '2027-02-02T19:00:00-03:00', null, 'Oficina', null, true,
    'Oficina') as data`);
const eventoM3Id = eventoM3.rows[0].data.event_id;
const convidados = await q(`
  select user_id, status from public.attendance
   where event_id = '${eventoM3Id}' order by user_id`);
const avisoConvite = await q(`
  select count(*)::int as total from public.notifications
   where href = '/inicio?aba=calendario'
     and title like 'Convite: Oficina terça%'`);
check('M3: evento confirmado convida quem marcou o horário',
  !eventoMembro.ok && !eventoSelo.ok && eventoM3.ok
  && eventoM3.rows[0].data.invited === 4
  && convidados.length === 4
  && convidados.every((r) => r.status === 'convidado')
  && avisoConvite[0].total === 4);

const compraFora = await asUser(CAP, `
  select public.form_action_purchase_draft('${m3Id}', 'tamanho',
    'Camisas', null,
    '[{"label":"XG","quantity":1}]'::jsonb, 0) as data`);
const compraM3 = await asUser(CAP, `
  select public.form_action_purchase_draft('${m3Id}', 'tamanho',
    'Camisas da temporada', null,
    '[{"label":"M","quantity":3},{"label":"G","quantity":1}]'::jsonb,
    0) as data`);
const compraM3Id = compraM3.rows[0].data.purchase_request_id;
const compraRow = await q(`
  select status, description, requested_by
    from public.purchase_requests where id = '${compraM3Id}'`);
check('M3: tamanhos viram lista em rascunho com quem falta contado',
  !compraFora.ok && compraM3.ok
  && compraM3.rows[0].data.total_quantity === 4
  && compraM3.rows[0].data.missing === 2
  && compraRow[0].status === 'rascunho'
  && compraRow[0].description.includes('M: 3')
  && compraRow[0].description.includes('Faltam 2 pessoa(s)'));
const compraPulo = await asUser(CAP, `
  update public.purchase_requests set status = 'aprovada'
   where id = '${compraM3Id}'`);
const compraRevisao = await asUser(CAP, `
  update public.purchase_requests
     set title = 'Camisas revisadas' where id = '${compraM3Id}'`);
const compraEnvio = await asUser(CAP, `
  update public.purchase_requests set status = 'solicitada'
   where id = '${compraM3Id}'`);
const compraDepois = await q(`
  select status, title from public.purchase_requests
   where id = '${compraM3Id}'`);
check('M3: rascunho revisa e só vira pedido, sem pular aprovação',
  !compraPulo.ok && compraRevisao.ok && compraEnvio.ok
  && compraDepois[0].status === 'solicitada'
  && compraDepois[0].title === 'Camisas revisadas');

const tarefaSemPrazo = await asUser(CAP, `
  select public.form_action_create_task('${m3Id}', 'itens', 'Box',
    'Melhorar o box', '${A[1]}', null, null, null) as data`);
const tarefaOculta = await asUser(CAP, `
  select public.form_action_create_task('${m3Id}', 'itens', 'Box',
    'Melhorar o box', '${OCULTA}', '2027-02-10T23:59:00-03:00',
    null, null) as data`);
const tarefaM3 = await asUser(CAP, `
  select public.form_action_create_task('${m3Id}', 'itens', 'Box',
    'Melhorar o box', '${A[1]}', '2027-02-10T23:59:00-03:00',
    null, null) as data`);
const tarefaRow = await q(`
  select title, status, assignee_ids, description
    from public.tasks
   where id = '${tarefaM3.rows[0].data.task_id}'`);
check('M3: ponto fraco vira tarefa com responsável e prazo',
  !tarefaSemPrazo.ok && !tarefaOculta.ok && tarefaM3.ok
  && Number(tarefaM3.rows[0].data.average) === 2.4
  && tarefaM3.rows[0].data.total === 5
  && tarefaRow[0].status === 'a_fazer'
  && tarefaRow[0].assignee_ids.includes(A[1])
  && tarefaRow[0].description.includes('média 2.40'));

const presencaM3 = await asUser(CAP, `
  select public.form_action_presence_event('${m3Id}', 'presenca',
    'Noite', 'Turno de oficina', '2027-02-03T19:00:00-03:00',
    null, 'Oficina', null, 'Oficina') as data`);
const presencaEventoId = presencaM3.rows[0].data.event_id;
const presencaSegunda = await asUser(CAP, `
  select public.form_action_presence_event('${m3Id}', 'presenca',
    'Noite', 'Outro turno', '2027-02-04T19:00:00-03:00',
    null, 'Oficina', null, 'Oficina') as data`);
const presencaRows = await q(`
  select user_id, status from public.attendance
   where event_id = '${presencaEventoId}'`);
check('M3: presença com vaga alimenta o evento, sem segundo evento',
  presencaM3.ok && presencaM3.rows[0].data.confirmed === 2
  && presencaM3.rows[0].data.waiting === 1
  && !presencaSegunda.ok
  && presencaRows.length === 3
  && presencaRows.filter((r) => r.status === 'confirmado').length === 2
  && presencaRows.some((r) => r.user_id === A[3]
    && r.status === 'espera'));
await asUser(A[0],
  `select public.form_withdraw('${m3Id}')`);
const presencaDepois = await q(`
  select user_id, status from public.attendance
   where event_id = '${presencaEventoId}'`);
check('M3: desistência promove a espera no evento, sem segunda lista',
  presencaDepois.length === 2
  && !presencaDepois.some((r) => r.user_id === A[0])
  && presencaDepois.some((r) => r.user_id === A[3]
    && r.status === 'confirmado'));

const linksCap = await asUser(CAP, `
  select kind from public.form_action_links
   where form_id = '${m3Id}' order by kind`);
const linksMembro = await asUser(A[1], `
  select kind from public.form_action_links
   where form_id = '${m3Id}'`);
const linksSelo = await asUser(SELO, `
  select kind from public.form_action_links
   where form_id = '${m3Id}'`);
check('M3: vínculo de ação só para quem lê respostas',
  linksCap.ok && linksCap.rows.length === 4
  && linksMembro.rows.length === 0
  && linksSelo.rows.length === 0);

// Criador que indicou outro responsável lê sem comandar; quem
// comanda sem permissão do destino também não gera ação.
const criouSemComando = await asUser(LIDER, `
  select public.form_create('M3 sem comando', null,
    ${json(perguntasM3)}, false, true, false, null, '${RESP}',
    null, null) as id`);
const semComandoId = criouSemComando.rows[0].id;
await asUser(RESP, `
  select public.form_open('${semComandoId}',
    ${audienciaSql([A[0]])})`);
await asUser(A[0], `
  select public.form_submit('${semComandoId}',
    ${json(respostasM3[0][1])})`);
const acaoCriador = await asUser(LIDER, `
  select public.form_action_create_event('${semComandoId}',
    'disp', 'Terça', 'Noite', 'Oficina',
    '2027-02-02T19:00:00-03:00', null, null, null, true,
    'Oficina') as data`);
const acaoResponsavel = await asUser(RESP, `
  select public.form_action_create_event('${semComandoId}',
    'disp', 'Terça', 'Noite', 'Oficina',
    '2027-02-02T19:00:00-03:00', null, null, null, true,
    'Oficina') as data`);
check('M3: comando do formulário e permissão do destino juntos',
  !acaoCriador.ok && !acaoResponsavel.ok);

// Anônima: abaixo de 5 nada, convite nominal recusado, ação
// agregada sem nome e recorte pequeno suprimido.
const criouM3Anon = await asUser(CAP, `
  select public.form_create('M3 anonima', null,
    ${json(perguntasM3.filter((item) => item.key !== 'presenca'))},
    true, false, false, null, null, null, null) as id`);
const m3AnonId = criouM3Anon.rows[0].id;
await asUser(CAP, `
  select public.form_open('${m3AnonId}',
    ${audienciaSql([...A.slice(0, 5), FORA])})`);
for (const uid of A.slice(0, 4)) {
  await asUser(uid, `
    select public.form_submit('${m3AnonId}',
      ${json({ disp: { 'Terça': ['Noite'] }, tamanho: 'M',
        nota: 3, itens: { Box: 2, Transporte: 4 } })})`);
}
const anonCedo = await asUser(CAP, `
  select public.form_action_create_task('${m3AnonId}', 'itens',
    'Box', 'Melhorar o box', '${A[1]}',
    '2027-02-10T23:59:00-03:00', null, null) as data`);
await asUser(A[4], `
  select public.form_submit('${m3AnonId}',
    ${json({ disp: { 'Terça': ['Noite'] }, tamanho: 'G',
      nota: 4, itens: { Box: 3, Transporte: 4 } })})`);
await asUser(FORA, `
  select public.form_submit('${m3AnonId}',
    ${json({ disp: { Quarta: ['Tarde'] }, tamanho: 'P',
      nota: 2, itens: { Box: 1, Transporte: 2 } })})`);
const calorAnonFreios = await asUser(CAP, `
  select public.form_grid_heatmap('${m3AnonId}', 'disp', 'Freios')
    as data`);
const calorAnonPequeno = await asUser(CAP, `
  select public.form_grid_heatmap('${m3AnonId}', 'disp',
    'Powertrain') as data`);
const anonConvite = await asUser(CAP, `
  select public.form_action_create_event('${m3AnonId}', 'disp',
    'Terça', 'Noite', 'Oficina', '2027-02-02T19:00:00-03:00',
    null, null, null, true, 'Oficina') as data`);
const anonEvento = await asUser(CAP, `
  select public.form_action_create_event('${m3AnonId}', 'disp',
    'Terça', 'Noite', 'Oficina agregada',
    '2027-02-02T19:00:00-03:00', null, null, null, false,
    'Oficina') as data`);
const anonPresenca = await q(`
  select count(*)::int as total from public.attendance
   where event_id = '${anonEvento.rows[0].data.event_id}'`);
const anonCompra = await asUser(CAP, `
  select public.form_action_purchase_draft('${m3AnonId}',
    'tamanho', 'Camisas anonimas', null,
    '[{"label":"M","quantity":4}]'::jsonb, 0) as data`);
const anonCompraRow = await q(`
  select description from public.purchase_requests
   where id = '${anonCompra.rows[0].data.purchase_request_id}'`);
check('M3: anônima só ação agregada, sem convite nem nome',
  !anonCedo.ok
  && calorAnonFreios.rows[0].data.total === 5
  && calorAnonFreios.rows[0].data.suppressed === false
  && calorAnonPequeno.rows[0].data.suppressed === true
  && calorAnonPequeno.rows[0].data.cells
    .every((cell) => cell.count === 0)
  && !anonConvite.ok && anonEvento.ok
  && anonEvento.rows[0].data.invited === 0
  && anonPresenca[0].total === 0
  && anonCompra.ok
  && anonCompraRow[0].description.includes('sem nome'));

// Rascunho direto de quem pede: nasce rascunho ou solicitada,
// nunca aprovada, e pedido enviado não volta para a mão do dono.
const rascunhoDireto = await asUser(A[1], `
  insert into public.purchase_requests
    (title, status, requested_by, estimated_value)
  values ('Rascunho direto', 'rascunho', '${A[1]}', 10)
  returning id, status`);
const rascunhoId = rascunhoDireto.rows[0].id;
const aprovadaDireta = await asUser(A[1], `
  insert into public.purchase_requests
    (title, status, requested_by, estimated_value)
  values ('Aprovada direta', 'aprovada', '${A[1]}', 10)
  returning id, status`);
await asUser(A[1], `
  update public.purchase_requests set status = 'solicitada'
   where id = '${rascunhoId}'`);
await asUser(A[1], `
  update public.purchase_requests set status = 'aprovada'
   where id = '${rascunhoId}'`);
const rascunhoDepois = await q(`
  select status from public.purchase_requests
   where id = '${rascunhoId}'`);
check('M3: compra nasce rascunho ou solicitada, nunca aprovada',
  rascunhoDireto.ok
  && rascunhoDireto.rows[0].status === 'rascunho'
  && aprovadaDireta.rows[0].status === 'solicitada'
  && rascunhoDepois[0].status === 'solicitada');


// ---- Onda M5: conferência e trabalho a duas mãos ---------------------------

const COED = '88888888-8888-8888-8888-888888888881';
const LEITOR = '88888888-8888-8888-8888-888888888882';
const FORA_LIDER = '88888888-8888-8888-8888-888888888883';
await db.exec(`
insert into auth.users (id, email, last_sign_in_at)
select u, u || '@teste.local', now()
  from unnest(array['${COED}', '${LEITOR}', '${FORA_LIDER}']::uuid[]) as u;
insert into public.profiles (id, full_name, email, status)
select u, 'Pessoa ' || left(u::text, 4), u || '@teste.local', 'ativo'
  from unnest(array['${COED}', '${LEITOR}', '${FORA_LIDER}']::uuid[]) as u
on conflict (id) do update set status = 'ativo';
insert into public.user_roles (user_id, role_id)
  select '${COED}', id from public.roles
   where slug = 'lider_subsistema' on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select '${LEITOR}', id from public.roles
   where slug = 'gerente' on conflict do nothing;
insert into public.user_roles (user_id, role_id)
  select '${FORA_LIDER}', id from public.roles
   where slug = 'lider_subsistema' on conflict do nothing;
insert into public.subsystem_members (user_id, subsystem_id, is_primary)
select u, s.id, true from public.subsystems s,
  unnest(array['${COED}', '${LEITOR}']::uuid[]) as u
 where s.slug = 'freios' on conflict do nothing;
insert into public.subsystem_members (user_id, subsystem_id, is_primary)
select '${FORA_LIDER}', id, true from public.subsystems
 where slug = 'powertrain' on conflict do nothing;`);

const perguntasQuiz = [
  { id: 'q1', key: 'seguranca', label: 'Antes de ligar a máquina?', type: 'escolha_unica', required: true, options: ['Conferir EPI', 'Ligar logo'] },
  { id: 'q2', key: 'epi', label: 'EPI básico?', type: 'caixas_selecao', required: true, options: ['Óculos', 'Calçado fechado', 'Chinelo'] },
  { id: 'q3', key: 'registro', label: 'Onde registra?', type: 'lista_suspensa', required: true, options: ['No registro', 'Na memória'] },
  { id: 'q4', key: 'duvida', label: 'Na dúvida, o que faz?', type: 'texto_curto', required: true },
];
const gabaritoQuiz = [
  { question_key: 'seguranca', answer: 'Conferir EPI', points: 1, explanation: 'EPI primeiro.' },
  { question_key: 'epi', answer: ['Óculos', 'Calçado fechado'], points: 2, explanation: 'Óculos e calçado fechado.' },
  { question_key: 'registro', answer: 'No registro', points: 1, explanation: 'Registro da equipe.' },
  { question_key: 'duvida', answer: ['parar e pedir ajuda', 'pedir ajuda'], points: 1, explanation: 'Pare e peça ajuda.' },
];

// Anônima com conferência recusada, declarada.
const criouAnonQuiz = await asUser(LIDER, `
  select public.form_create('Quiz anonimo', null,
    ${json(perguntasQuiz)}, true, false, false, null,
    '${LIDER}', null, null) as id`);
const anonQuiz = await asUser(LIDER, `
  select public.form_quiz_configure(
    '${criouAnonQuiz.rows[0].id}', true, 'apos_fechamento',
    true, ${json(gabaritoQuiz)})`);
check('M5: conferência com anônima recusada no servidor',
  !anonQuiz.ok && anonQuiz.message.includes('anonima'));

// Conferência com vaga recusada.
const perguntasVagaQuiz = [
  { id: 'q1', key: 'turno', label: 'Turno?', type: 'escolha_unica', required: true, options: ['Manhã', 'Noite'], slot_limits: { 'Manhã': 2 } },
];
const criouVagaQuiz = await asUser(LIDER, `
  select public.form_create('Quiz com vaga', null,
    ${json(perguntasVagaQuiz)}, false, false, false, null,
    '${LIDER}', null, null) as id`);
const vagaQuiz = await asUser(LIDER, `
  select public.form_quiz_configure(
    '${criouVagaQuiz.rows[0].id}', true, 'imediato', false,
    ${json([{ question_key: 'turno', answer: 'Manhã', points: 1, explanation: '' }])})`);
check('M5: conferência com vaga recusada no servidor',
  !vagaQuiz.ok && vagaQuiz.message.includes('vaga'));

// Gabarito inválido recusado: opção fora da lista e Outro.
const criouQuiz = await asUser(LIDER, `
  select public.form_create('Conferencia oficina', null,
    ${json(perguntasQuiz)}, false, true, false, null,
    '${LIDER}', null, null) as id`);
const quizId = criouQuiz.rows[0].id;
const gabaritoRuim = await asUser(LIDER, `
  select public.form_quiz_configure('${quizId}', true,
    'apos_fechamento', true,
    ${json([{ question_key: 'seguranca', answer: 'Tanto faz', points: 1, explanation: '' }])})`);
check('M5: gabarito fora das opções recusado', !gabaritoRuim.ok);

// Configura com padrão depois do fechamento e embaralhar ligado.
const configurouQuiz = await asUser(LIDER, `
  select public.form_quiz_configure('${quizId}', true,
    'apos_fechamento', true, ${json(gabaritoQuiz)})`);
const quizRow = await q(`
  select quiz_mode, quiz_release, quiz_shuffle_options
    from public.form_surveys where id = '${quizId}'`);
check('M5: conferência configurada com gabarito fora das perguntas',
  configurouQuiz.ok && quizRow[0].quiz_mode === true
  && quizRow[0].quiz_release === 'apos_fechamento'
  && quizRow[0].quiz_shuffle_options === true);

// Convites: membro sem cerca, líder fora do escopo e selo fora;
// coeditor e leitor dentro do escopo entram.
const convidaMembro = await asUser(LIDER, `
  select public.form_collaborator_invite(
    '${quizId}', '${A[0]}', 'leitor')`);
const convidaFora = await asUser(LIDER, `
  select public.form_collaborator_invite(
    '${quizId}', '${FORA_LIDER}', 'coeditor')`);
const convidaSelo = await asUser(LIDER, `
  select public.form_collaborator_invite(
    '${quizId}', '${SELO}', 'leitor')`);
const convidaCoed = await asUser(LIDER, `
  select public.form_collaborator_invite(
    '${quizId}', '${COED}', 'coeditor')`);
const convidaLeitor = await asUser(LIDER, `
  select public.form_collaborator_invite(
    '${quizId}', '${LEITOR}', 'leitor')`);
check('M5: colaborador só dentro do escopo e com cerca de criação',
  !convidaMembro.ok && !convidaFora.ok && !convidaSelo.ok
  && convidaCoed.ok && convidaLeitor.ok);

// Abrir e responder: pontuação do servidor, texto sem acento.
const abriuQuiz = await asUser(LIDER, `
  select public.form_open('${quizId}',
    array['${A[0]}', '${A[1]}', '${A[2]}', '${LEITOR}']::uuid[])`);
const respQuiz1 = await asUser(A[0], `
  select public.form_submit('${quizId}',
    '{"seguranca":"Conferir EPI","epi":["Calçado fechado","Óculos"],"registro":"No registro","duvida":"PARAR E PEDIR AJUDA"}'::jsonb)`);
const respQuiz2 = await asUser(A[1], `
  select public.form_submit('${quizId}',
    '{"seguranca":"Ligar logo","epi":["Óculos"],"registro":"No registro","duvida":"pedir ajuda"}'::jsonb)`);
const respQuiz3 = await asUser(A[2], `
  select public.form_submit('${quizId}',
    '{"seguranca":"Conferir EPI","epi":["Óculos","Calçado fechado","Chinelo"],"registro":"Na memória","duvida":"continuar"}'::jsonb)`);
const pontosQuiz = await q(`
  select member_id, score, max_score from public.form_quiz_scores
   where form_id = '${quizId}' order by member_id`);
check('M5: pontuação gravada pelo servidor, caixas pelo conjunto exato',
  abriuQuiz.ok && respQuiz1.ok && respQuiz2.ok && respQuiz3.ok
  && pontosQuiz.length === 3
  && Number(pontosQuiz.find((r) => r.member_id === A[0]).score) === 5
  && Number(pontosQuiz.find((r) => r.member_id === A[1]).score) === 2
  && Number(pontosQuiz.find((r) => r.member_id === A[2]).score) === 1
  && pontosQuiz.every((r) => Number(r.max_score) === 5));

// Gabarito não vaza: respondente e leitor sem leitura direta
// nem pela RPC do editor; resultado antes da liberação sem ponto.
const vazouDireto = await asUser(A[0],
  'select * from public.form_quiz_keys');
const vazouRpc = await asUser(A[0], `
  select public.form_quiz_get_keys('${quizId}', null) as data`);
const vazouLeitor = await asUser(LEITOR, `
  select public.form_quiz_get_keys('${quizId}', null) as data`);
const resultadoCedo = await asUser(A[0], `
  select public.form_quiz_my_result('${quizId}') as data`);
const pontoDireto = await asUser(A[0],
  'select * from public.form_quiz_scores');
check('M5: gabarito e ponto não vazam antes da liberação',
  !vazouDireto.ok && !vazouRpc.ok && !vazouLeitor.ok
  && resultadoCedo.ok
  && resultadoCedo.rows[0].data.released === false
  && !('score' in resultadoCedo.rows[0].data)
  && !JSON.stringify(resultadoCedo.rows[0].data)
    .includes('Conferir EPI')
  && pontoDireto.ok && pontoDireto.rows.length === 0);

// Leitor lê pela porta registrada, sem select direto alheio,
// sem editar, sem duplicar e sem comandar.
await asUser(LEITOR, `
  select public.form_submit('${quizId}',
    '{"seguranca":"Conferir EPI","epi":["Óculos","Calçado fechado"],"registro":"No registro","duvida":"pedir ajuda"}'::jsonb)`);
const leitorDireto = await asUser(LEITOR, `
  select member_id from public.form_responses
   where form_id = '${quizId}'`);
const leitorLe = await asUser(LEITOR, `
  select public.form_get_form_responses('${quizId}') as data`);
const leitorEdita = await asUser(LEITOR, `
  select public.form_save_questions('${quizId}',
    ${json(perguntasQuiz)})`);
const leitorDuplica = await asUser(LEITOR, `
  select public.form_duplicate('${quizId}') as id`);
const leitorFecha = await asUser(LEITOR, `
  select public.form_close('${quizId}')`);
const eventoLeitura = await q(`
  select count(*)::int as n from public.form_events
   where form_id = '${quizId}'
     and event_type = 'leitura_colaborador'
     and actor_id = '${LEITOR}'`);
check('M5: leitor lê registrado, sem editar, duplicar ou comandar',
  leitorDireto.ok && leitorDireto.rows.length === 1
  && leitorDireto.rows[0].member_id === LEITOR
  && leitorLe.ok
  && leitorLe.rows[0].data.responses.length === 4
  && leitorLe.rows[0].data.scores.length === 4
  && !leitorEdita.ok && !leitorDuplica.ok && !leitorFecha.ok
  && eventoLeitura[0].n >= 1);

// Coeditor lê gabarito e edita, registrado; não comanda nem convida.
const coedGabarito = await asUser(COED, `
  select public.form_quiz_get_keys('${quizId}', null) as data`);
const perguntasComApoio = [
  ...perguntasQuiz,
  { id: 'q5', key: 'apoio_final', label: 'Obrigado.', type: 'texto_apoio', required: false },
];
const coedEdita = await asUser(COED, `
  select public.form_save_questions('${quizId}',
    ${json(perguntasComApoio)})`);
const coedFecha = await asUser(COED, `
  select public.form_close('${quizId}')`);
const coedConvida = await asUser(COED, `
  select public.form_collaborator_invite(
    '${quizId}', '${LEITOR}', 'coeditor')`);
const eventoEdicao = await q(`
  select count(*)::int as n from public.form_events
   where form_id = '${quizId}'
     and event_type = 'edicao_colaborador'
     and actor_id = '${COED}'`);
check('M5: coeditor edita e lê gabarito registrado, sem comandar',
  coedGabarito.ok && coedGabarito.rows[0].data.length === 4
  && coedEdita.ok && !coedFecha.ok && !coedConvida.ok
  && eventoEdicao[0].n >= 1);

// Resumo: média e mais erradas, sem gabarito e sem ranking.
const resumoQuiz = await asUser(LEITOR, `
  select public.form_quiz_summary('${quizId}') as data`);
const resumoData = resumoQuiz.rows[0].data;
check('M5: resumo com média e mais erradas, sem gabarito',
  resumoQuiz.ok && resumoData.respondents === 4
  && Number(resumoData.average_score) === 3.3
  && resumoData.questions[0].wrong >= resumoData.questions.at(-1).wrong
  && !JSON.stringify(resumoData).includes('Conferir EPI')
  && !JSON.stringify(resumoData).includes(A[0]));

// Fechar libera o padrão: resultado com explicação; editar e
// desistir depois de ver o gabarito recusados.
const fechouQuiz = await asUser(LIDER, `
  select public.form_close('${quizId}')`);
const resultadoDepois = await asUser(A[0], `
  select public.form_quiz_my_result('${quizId}') as data`);
const desisteDepois = await asUser(A[0], `
  select public.form_withdraw('${quizId}')`);
check('M5: resultado depois do fechamento com explicação',
  fechouQuiz.ok && resultadoDepois.ok
  && resultadoDepois.rows[0].data.released === true
  && Number(resultadoDepois.rows[0].data.score) === 5
  && resultadoDepois.rows[0].data.questions
    .every((item) => item.explanation.length > 0)
  && !desisteDepois.ok);

// Manual: só libera quem comanda; depois não edita mesmo com
// editar ligado.
const criouManual = await asUser(LIDER, `
  select public.form_create('Conferencia manual', null,
    ${json(perguntasQuiz)}, false, true, false, null,
    '${LIDER}', null, null) as id`);
const manualId = criouManual.rows[0].id;
await asUser(LIDER, `
  select public.form_quiz_configure('${manualId}', true,
    'manual', false, ${json(gabaritoQuiz)})`);
await asUser(LIDER, `
  select public.form_collaborator_invite(
    '${manualId}', '${COED}', 'coeditor')`);
await asUser(LIDER, `
  select public.form_open('${manualId}',
    array['${A[0]}']::uuid[])`);
await asUser(A[0], `
  select public.form_submit('${manualId}',
    '{"seguranca":"Conferir EPI","epi":["Óculos","Calçado fechado"],"registro":"No registro","duvida":"pedir ajuda"}'::jsonb)`);
const manualCedo = await asUser(A[0], `
  select public.form_quiz_my_result('${manualId}') as data`);
const coedLibera = await asUser(COED, `
  select public.form_quiz_release_result('${manualId}')`);
const liberouManual = await asUser(LIDER, `
  select public.form_quiz_release_result('${manualId}')`);
const manualDepois = await asUser(A[0], `
  select public.form_quiz_my_result('${manualId}') as data`);
const editaDepoisManual = await asUser(A[0], `
  select public.form_submit('${manualId}',
    '{"seguranca":"Ligar logo","epi":["Chinelo"],"registro":"Na memória","duvida":"continuar"}'::jsonb)`);
check('M5: manual só libera quem comanda e trava edição depois',
  manualCedo.rows[0].data.released === false
  && !coedLibera.ok && liberouManual.ok
  && manualDepois.rows[0].data.released === true
  && !editaDepoisManual.ok);

// Imediato: resultado na hora e edição travada.
const criouImediato = await asUser(LIDER, `
  select public.form_create('Conferencia imediata', null,
    ${json(perguntasQuiz)}, false, true, false, null,
    '${LIDER}', null, null) as id`);
const imediatoId = criouImediato.rows[0].id;
await asUser(LIDER, `
  select public.form_quiz_configure('${imediatoId}', true,
    'imediato', true, ${json(gabaritoQuiz)})`);
await asUser(LIDER, `
  select public.form_open('${imediatoId}',
    array['${A[1]}']::uuid[])`);
await asUser(A[1], `
  select public.form_submit('${imediatoId}',
    '{"seguranca":"Conferir EPI","epi":["Óculos"],"registro":"No registro","duvida":"pedir ajuda"}'::jsonb)`);
const imediatoResultado = await asUser(A[1], `
  select public.form_quiz_my_result('${imediatoId}') as data`);
const imediatoEdita = await asUser(A[1], `
  select public.form_submit('${imediatoId}',
    '{"seguranca":"Ligar logo","epi":["Chinelo"],"registro":"Na memória","duvida":"continuar"}'::jsonb)`);
check('M5: imediato mostra resultado e trava edição',
  imediatoResultado.rows[0].data.released === true
  && Number(imediatoResultado.rows[0].data.score) === 3
  && !imediatoEdita.ok);

// Abrir conferência sem gabarito recusado.
const criouSemGabarito = await asUser(LIDER, `
  select public.form_create('Conferencia sem gabarito', null,
    ${json(perguntasQuiz)}, false, false, false, null,
    '${LIDER}', null, null) as id`);
const semGabaritoId = criouSemGabarito.rows[0].id;
await asUser(LIDER, `
  select public.form_quiz_configure('${semGabaritoId}', true,
    'apos_fechamento', false, ${json(gabaritoQuiz)})`);
await q(`delete from public.form_quiz_keys
          where form_id = '${semGabaritoId}'`);
const abreSemGabarito = await asUser(LIDER, `
  select public.form_open('${semGabaritoId}',
    array['${A[0]}']::uuid[])`);
check('M5: conferência abre só com gabarito gravado',
  !abreSemGabarito.ok
  && abreSemGabarito.message.includes('gabarito'));

// Banco de perguntas do escopo: quem compartilha escopo lê,
// fora do escopo e membro comum não; arquivar é da dona.
const bancoPergunta = {
  id: 'b1', key: 'banco_seguranca', label: 'Antes de ligar?',
  type: 'escolha_unica', required: true,
  options: ['Conferir EPI', 'Ligar logo'],
};
const salvouBanco = await asUser(COED, `
  select public.form_question_bank_save(null,
    ${json(bancoPergunta)}, '"Conferir EPI"'::jsonb, 1,
    'EPI primeiro.') as id`);
const bancoId = salvouBanco.rows[0].id;
const bancoEscopo = await asUser(LIDER,
  'select id, answer from public.form_question_bank');
const bancoFora = await asUser(FORA_LIDER,
  'select id from public.form_question_bank');
const bancoMembro = await asUser(A[0],
  'select id from public.form_question_bank');
const bancoSelo = await asUser(SELO,
  'select id from public.form_question_bank');
const arquivaAlheio = await asUser(LIDER, `
  select public.form_question_bank_archive('${bancoId}', true)`);
const arquivaDona = await asUser(COED, `
  select public.form_question_bank_archive('${bancoId}', true)`);
const bancoDepois = await asUser(LIDER,
  'select id from public.form_question_bank');
check('M5: banco reutilizável só dentro do escopo de quem guardou',
  salvouBanco.ok
  && bancoEscopo.rows.some((r) => r.id === bancoId)
  && bancoFora.rows.length === 0
  && bancoMembro.rows.length === 0
  && bancoSelo.rows.length === 0
  && !arquivaAlheio.ok && arquivaDona.ok
  && !bancoDepois.rows.some((r) => r.id === bancoId));

// Modelo de partida de conferência: repetir copia gabarito no
// servidor e a edição nova já pontua.
const starterQuiz = await q(`
  select id, quiz_mode, quiz_release from public.form_templates
   where title = 'Conferência de treinamento'
     and created_by is null`);
const starterKeys = await q(`
  select count(*)::int as n from public.form_quiz_keys
   where template_id = '${starterQuiz[0].id}'`);
await asUser(CAP, `
  select public.form_set_template_status(
    '${starterQuiz[0].id}', 'ativo')`);
const repetiuQuiz = await asUser(LIDER, `
  select public.form_repeat_template(
    '${starterQuiz[0].id}', 'Conferencia repetida', null, null,
    array['${A[0]}']::uuid[]) as id`);
const repetidoQuizId = repetiuQuiz.rows[0].id;
const repetidoQuizRow = await q(`
  select quiz_mode, quiz_shuffle_options, status
    from public.form_surveys where id = '${repetidoQuizId}'`);
const repetidoQuizKeys = await q(`
  select count(*)::int as n from public.form_quiz_keys
   where form_id = '${repetidoQuizId}'`);
await asUser(A[0], `
  select public.form_submit('${repetidoQuizId}',
    '{"conferencia_seguranca":"Conferir proteção, área livre e EPI","conferencia_registro":"No registro da atividade da equipe","conferencia_duvida":"pedir ajuda"}'::jsonb)`);
const repetidoQuizPonto = await q(`
  select score from public.form_quiz_scores
   where form_id = '${repetidoQuizId}' and member_id = '${A[0]}'`);
check('M5: repetir modelo de conferência copia gabarito e pontua',
  starterQuiz[0].quiz_mode === true
  && starterQuiz[0].quiz_release === 'apos_fechamento'
  && starterKeys[0].n === 3
  && repetiuQuiz.ok && repetidoQuizRow[0].quiz_mode === true
  && repetidoQuizRow[0].status === 'aberto'
  && repetidoQuizKeys[0].n === 3
  && Number(repetidoQuizPonto[0].score) === 3);

// Duplicar copia gabarito; selo continua sem acesso nenhum.
const duplicouQuiz = await asUser(LIDER, `
  select public.form_duplicate('${quizId}') as id`);
const copiaKeys = await q(`
  select count(*)::int as n from public.form_quiz_keys
   where form_id = '${duplicouQuiz.rows[0].id}'`);
const seloResumo = await asUser(SELO, `
  select public.form_quiz_summary('${quizId}') as data`);
const seloRespostas = await asUser(SELO, `
  select public.form_get_form_responses('${quizId}') as data`);
const seloBanco = await asUser(SELO, `
  select public.form_question_bank_save(null,
    ${json(bancoPergunta)}, null, 1, '') as id`);
check('M5: duplicar copia gabarito e selo segue sem acesso',
  duplicouQuiz.ok && copiaKeys[0].n === 4
  && !seloResumo.ok && !seloRespostas.ok && !seloBanco.ok);

// Remover colaborador encerra o acesso na hora.
const removeuLeitor = await asUser(LIDER, `
  select public.form_collaborator_remove(
    '${quizId}', '${LEITOR}')`);
const leitorDepois = await asUser(LEITOR, `
  select public.form_get_form_responses('${quizId}') as data`);
check('M5: remover colaborador encerra leitura registrada',
  removeuLeitor.ok && !leitorDepois.ok);



// 0092: bucket privado, envio no próprio prefixo e leitura só
// de quem já lê o formulário que mostra a imagem.
const bucketImg = await q(`
  select public, file_size_limit, allowed_mime_types
    from storage.buckets where id = 'formularios'`);
check('0092: bucket de imagens privado com teto e tipos',
  bucketImg.length === 1 && bucketImg[0].public === false
  && Number(bucketImg[0].file_size_limit) === 1048576
  && bucketImg[0].allowed_mime_types.includes('image/webp'));
const imgPath = `${LIDER}/99999999-9999-9999-9999-999999999991.webp`;
const imgPath2 = `${LIDER}/99999999-9999-9999-9999-999999999992.webp`;
const enviouImg = await asUser(LIDER, `
  insert into storage.objects (bucket_id, name)
  values ('formularios', '${imgPath}') returning name`);
const enviouOutra = await asUser(LIDER, `
  insert into storage.objects (bucket_id, name)
  values ('formularios', '${imgPath2}') returning name`);
const membroEnvia = await asUser(A[0], `
  insert into storage.objects (bucket_id, name)
  values ('formularios',
    '${A[0]}/99999999-9999-9999-9999-999999999993.webp')
  returning name`);
const prefixoAlheio = await asUser(LIDER, `
  insert into storage.objects (bucket_id, name)
  values ('formularios',
    '${CAP}/99999999-9999-9999-9999-999999999994.webp')
  returning name`);
const seloEnvia = await asUser(SELO, `
  insert into storage.objects (bucket_id, name)
  values ('formularios',
    '${SELO}/99999999-9999-9999-9999-999999999995.webp')
  returning name`);
check('0092: envio só de quem cria, no próprio prefixo',
  enviouImg.ok && enviouOutra.ok && !membroEnvia.ok
  && !prefixoAlheio.ok && !seloEnvia.ok);

const perguntasImg = [
  { id: 'qi1', key: 'peca', label: 'Qual peça é esta?',
    type: 'texto_curto', required: true,
    image_path: imgPath, image_alt: 'Pinça de freio' },
  { id: 'bi1', key: 'esquema', label: 'Esquema da oficina',
    type: 'imagem', required: true, image_path: imgPath },
];
const criouImg = await asUser(LIDER, `
  select public.form_create('Imagem teste', null,
    ${json(perguntasImg)}, false, false, false, null,
    '${LIDER}', null, null) as id`);
const imgFormId = criouImg.rows[0].id;
// União de dois recortes chega como lista nominal com repetido:
// o servidor deduplica e grava uma linha por pessoa.
const abriuImg = await asUser(LIDER, `
  select public.form_open('${imgFormId}',
    array['${A[0]}', '${A[1]}', '${A[0]}']::uuid[])`);
const publicoImg = await q(`
  select count(*)::int as n from public.form_audience
   where form_id = '${imgFormId}'`);
check('0092: pergunta e bloco com imagem, público deduplicado',
  criouImg.ok && abriuImg.ok && publicoImg[0].n === 2);
const leImgPublico = await asUser(A[0], `
  select name from storage.objects
   where bucket_id = 'formularios' and name = '${imgPath}'`);
const leImgFora = await asUser(FORA, `
  select name from storage.objects
   where bucket_id = 'formularios' and name = '${imgPath}'`);
const leImgSelo = await asUser(SELO, `
  select name from storage.objects
   where bucket_id = 'formularios' and name = '${imgPath}'`);
const leImgDono = await asUser(LIDER, `
  select name from storage.objects
   where bucket_id = 'formularios' and name = '${imgPath}'`);
check('0092: imagem só para quem já lê o formulário',
  leImgPublico.rows.length === 1 && leImgFora.rows.length === 0
  && leImgSelo.rows.length === 0 && leImgDono.rows.length === 1);

// Caminho inválido, data URL e bloco sem imagem recusam.
const imgInvalida = await asUser(LIDER, `
  select public.form_create('Imagem invalida', null,
    ${json([{ ...perguntasImg[0],
      image_path: 'https://exemplo.com/x.png' }])},
    false, false, false, null, '${LIDER}', null, null) as id`);
const imgDataUrl = await asUser(LIDER, `
  select public.form_create('Imagem data', null,
    ${json([{ ...perguntasImg[0],
      image_path: 'data:image/webp;base64,AAAA' }])},
    false, false, false, null, '${LIDER}', null, null) as id`);
const blocoSemImg = await asUser(LIDER, `
  select public.form_create('Bloco sem imagem', null,
    ${json([perguntasImg[0],
      { id: 'bi2', key: 'vazio', label: 'Vazio', type: 'imagem',
        required: false }])},
    false, false, false, null, '${LIDER}', null, null) as id`);
check('0092: caminho inválido, data URL e bloco vazio recusam',
  !imgInvalida.ok && !imgDataUrl.ok && !blocoSemImg.ok
  && blocoSemImg.message.includes('bloco de imagem'));

// Trocar a imagem de pergunta respondida versiona: a antiga
// arquiva com a imagem dela e a nova entra no lugar.
await asUser(A[0], `
  select public.form_submit('${imgFormId}',
    '{"peca":"Pinça"}'::jsonb)`);
const trocouImg = await asUser(LIDER, `
  select public.form_save_questions('${imgFormId}',
    ${json([{ ...perguntasImg[0], image_path: imgPath2 },
      perguntasImg[1]])})`);
const perguntasDepois = await q(`
  select questions from public.form_surveys
   where id = '${imgFormId}'`);
const versoesPeca = perguntasDepois[0].questions
  .filter((item) => item.label === 'Qual peça é esta?');
check('0092: trocar imagem respondida versiona a pergunta',
  trocouImg.ok && versoesPeca.length === 2
  && versoesPeca.some((item) => item.archived
    && item.image_path === imgPath && item.key === 'peca')
  && versoesPeca.some((item) => !item.archived
    && item.image_path === imgPath2 && item.key !== 'peca'));

// Adicionar público com sobreposição soma só quem é novo, com
// motivo dos recortes; com alguém fora do escopo recusa o todo
// sem gravar ninguém.
const adicionou = await asUser(LIDER, `
  select public.form_add_audience('${imgFormId}',
    array['${A[1]}', '${A[2]}']::uuid[],
    'Adicionado depois da abertura pelo responsável: '
    || 'Líder + Gerente.')`);
const publicoDepois = await q(`
  select member_id, added_reason from public.form_audience
   where form_id = '${imgFormId}' order by member_id`);
const adicionaFora = await asUser(LIDER, `
  select public.form_add_audience('${imgFormId}',
    array['${A[3]}', '${FORA}']::uuid[], 'teste')`);
const publicoFinal = await q(`
  select count(*)::int as n from public.form_audience
   where form_id = '${imgFormId}'`);
check('0092: adicionar público soma só novos e cerca recusa o todo',
  adicionou.ok && publicoDepois.length === 3
  && publicoDepois.some((row) => row.member_id === A[2]
    && row.added_reason.includes('Líder + Gerente'))
  && !adicionaFora.ok && publicoFinal[0].n === 3);



// ---- 0094: público editável e janelas por grupo (P1 a P4) -----------

const notifCount = async (user, title, like) => (await q(`
  select count(*)::int as n from public.notifications
   where user_id = '${user}' and title = '${title}'
     and body like '%${like}%'`))[0].n;

// Grupo padrão nasce com o formulário e recebe o público sem
// divisão, com janela herdada do teto geral.
const imgJanela = `${CAP}/99999999-9999-9999-9999-999999999996.webp`;
await asUser(CAP, `
  insert into storage.objects (bucket_id, name)
  values ('formularios', '${imgJanela}') returning name`);
const perguntasJanela = [
  { id: 'j1', key: 'camisa', label: 'Tamanho da camisa', type: 'escolha_unica', required: true, options: ['P', 'M', 'G'] },
  { id: 'j2', key: 'peca', label: 'Qual peça é esta?', type: 'texto_curto', required: false, image_path: imgJanela, image_alt: 'Peça da oficina' },
];
const criouJanela = await asUser(CAP, `
  select public.form_create('Janelas teste', null,
    ${json(perguntasJanela)}, false, true, true, null, null,
    now() + interval '10 days', null, null, true, true) as id`);
const janelaId = criouJanela.rows[0].id;
const grupoPadrao = await q(`
  select id, name, is_default from public.form_audience_groups
   where form_id = '${janelaId}'`);
await asUser(CAP, `
  select public.form_open('${janelaId}',
    ${audienciaSql([A[0], A[1], A[2], A[3]])})`);
const publicoPadrao = await q(`
  select group_id, removed_at from public.form_audience
   where form_id = '${janelaId}'`);
const janelaA0 = await asUser(A[0], `
  select public.form_audience_window('${janelaId}', '${A[0]}') as w,
         public.form_person_closes_at('${janelaId}', '${A[0]}')
           > now() + interval '9 days' as teto`);
check('0094: grupo padrão Público geral recebe quem não dividiu',
  criouJanela.ok && grupoPadrao.length === 1
  && grupoPadrao[0].name === 'Público geral'
  && grupoPadrao[0].is_default === true
  && publicoPadrao.length === 4
  && publicoPadrao.every(
    (r) => r.group_id === grupoPadrao[0].id && r.removed_at === null)
  && janelaA0.rows[0].w === 'aberto'
  && janelaA0.rows[0].teto === true);
const padraoId = grupoPadrao[0].id;

// Liderança responde antes, restante só depois, uma pessoa em
// um grupo só e conferência de quem já está em outro grupo.
const criouLideranca = await asUser(CAP, `
  select public.form_group_create('${janelaId}', 'Liderança',
    ${audienciaSql([A[0], A[1]])}, 'Cargo Líder + Gerente',
    '{"type":"cargo","values":["lider","gerente"]}'::jsonb,
    null, now() + interval '2 days', false, true) as r`);
const liderancaId = criouLideranca.rows[0].r.group_id;
const criouRestante = await asUser(CAP, `
  select public.form_group_create('${janelaId}',
    'Restante da equipe', ${audienciaSql([A[2], A[3]])},
    'Equipe toda menos liderança',
    '{"type":"equipe"}'::jsonb,
    now() + interval '3 days', now() + interval '9 days',
    true, true) as r`);
const restanteId = criouRestante.rows[0].r.group_id;
const jaEmOutro = await asUser(CAP, `
  select public.form_group_add_people('${liderancaId}',
    array['${A[2]}']::uuid[], null, null, false) as r`);
const moveuA2 = await asUser(CAP, `
  select public.form_group_move_people('${janelaId}',
    array['${A[2]}']::uuid[], '${liderancaId}') as r`);
const voltouA2 = await asUser(CAP, `
  select public.form_group_move_people('${janelaId}',
    array['${A[2]}']::uuid[], '${restanteId}') as r`);
check('0094: grupos com janela própria e uma pessoa em um grupo',
  criouLideranca.ok && criouLideranca.rows[0].r.moved === 2
  && criouRestante.ok && criouRestante.rows[0].r.moved === 2
  && jaEmOutro.rows[0].r.already_elsewhere === 1
  && jaEmOutro.rows[0].r.added === 0
  && moveuA2.rows[0].r.moved === 1
  && voltouA2.rows[0].r.moved === 1);
const janelaPassaTeto = await asUser(CAP, `
  select public.form_group_create('${janelaId}', 'Tardia demais',
    null, null, null, null, now() + interval '20 days',
    false, false) as r`);
const janelaInvertida = await asUser(CAP, `
  select public.form_group_update_window('${restanteId}', null,
    now() + interval '5 days', now() + interval '4 days',
    null) as r`);
check('0094: janela fora do teto ou invertida recusada',
  !janelaPassaTeto.ok && !janelaInvertida.ok);

// Quem comanda é responsável ou manage_all: líder sem ser
// responsável, coeditor e selo não mexem em público.
await asUser(CAP, `
  select public.form_collaborator_invite(
    '${janelaId}', '${COED}', 'coeditor')`);
const liderMexe = await asUser(LIDER, `
  select public.form_group_create('${janelaId}', 'X', null,
    null, null, null, null, false, false) as r`);
const coedMexe = await asUser(COED, `
  select public.form_remove_audience('${janelaId}',
    array['${A[0]}']::uuid[], null, false) as r`);
const seloMexe = await asUser(SELO, `
  select public.form_group_close_now('${liderancaId}') as r`);
const coedLeGrupos = await asUser(COED, `
  select id from public.form_audience_groups
   where form_id = '${janelaId}'`);
const a2LeGrupos = await asUser(A[2], `
  select id, name from public.form_audience_groups
   where form_id = '${janelaId}'`);
const seloLeGrupos = await asUser(SELO, `
  select id from public.form_audience_groups
   where form_id = '${janelaId}'`);
check('0094: só comando mexe em público, leitura de grupo estreita',
  !liderMexe.ok && !coedMexe.ok && !seloMexe.ok
  && coedLeGrupos.rows.length === 3
  && a2LeGrupos.rows.length === 1
  && a2LeGrupos.rows[0].id === restanteId
  && seloLeGrupos.rows.length === 0);

// Antes da janela não lê formulário, pergunta nem imagem, não
// rascunha, não envia e não registra progresso. Anúncio ligado
// entrega só metadados mínimos.
const a2VeForm = await asUser(A[2], `
  select id, questions from public.form_surveys
   where id = '${janelaId}'`);
const a2EnviaCedo = await asUser(A[2], `
  select public.form_submit('${janelaId}',
    '{"camisa":"M"}'::jsonb)`);
const a2RascunhaCedo = await asUser(A[2], `
  select public.form_save_draft('${janelaId}',
    '{"camisa":"M"}'::jsonb)`);
const a2ProgressoCedo = await asUser(A[2], `
  select public.form_record_progress('${janelaId}', '')`);
const a2VeImagem = await asUser(A[2], `
  select name from storage.objects
   where bucket_id = 'formularios' and name = '${imgJanela}'`);
const a0VeImagem = await asUser(A[0], `
  select name from storage.objects
   where bucket_id = 'formularios' and name = '${imgJanela}'`);
const anuncioA2 = await asUser(A[2],
  'select public.form_announced_for_me() as data');
const anuncioItem = anuncioA2.rows[0].data.find(
  (item) => item.form_id === janelaId);
check('0094: aguardando não vê nem responde, anúncio é mínimo',
  a2VeForm.rows.length === 0 && !a2EnviaCedo.ok
  && a2EnviaCedo.message.includes('janela')
  && !a2RascunhaCedo.ok && !a2ProgressoCedo.ok
  && a2VeImagem.rows.length === 0
  && a0VeImagem.rows.length === 1
  && Boolean(anuncioItem)
  && anuncioItem.title === 'Janelas teste'
  && anuncioItem.group_name === 'Restante da equipe'
  && !('questions' in anuncioItem)
  && !JSON.stringify(anuncioItem).includes('camisa'));

// Responder e editar dentro da janela, com carimbo de grupo.
const a0Responde = await asUser(A[0], `
  select public.form_submit('${janelaId}',
    '{"camisa":"M"}'::jsonb)`);
const a0Edita = await asUser(A[0], `
  select public.form_submit('${janelaId}',
    '{"camisa":"G"}'::jsonb)`);
const carimboA0 = await q(`
  select cross_group from public.form_responses
   where form_id = '${janelaId}' and member_id = '${A[0]}'`);
await asUser(A[1], `
  select public.form_save_draft('${janelaId}',
    '{"camisa":"P"}'::jsonb)`);
check('0094: envio e edição na janela, cross_group carimbado',
  a0Responde.ok && a0Edita.ok
  && carimboA0[0].cross_group === 'Liderança');

// Retirar sela rascunho e acesso; readmitir devolve os dois.
const retirouA1 = await asUser(CAP, `
  select public.form_remove_audience('${janelaId}',
    array['${A[1]}']::uuid[], 'Saiu da função', false) as r`);
const a1Janela = await asUser(A[1], `
  select public.form_audience_window('${janelaId}', '${A[1]}')
    as w`);
const a1RascunhoSelado = await asUser(A[1], `
  select answers from public.form_drafts
   where form_id = '${janelaId}'`);
const a1VeForm = await asUser(A[1], `
  select id from public.form_surveys where id = '${janelaId}'`);
const readmitiuA1 = await asUser(CAP, `
  select public.form_readmit_audience('${janelaId}',
    array['${A[1]}']::uuid[], null) as r`);
const a1RascunhoVolta = await asUser(A[1], `
  select answers from public.form_drafts
   where form_id = '${janelaId}'`);
check('0094: retirar sela rascunho e readmitir devolve',
  retirouA1.rows[0].r.removed === 1
  && a1Janela.rows[0].w === 'retirado'
  && a1RascunhoSelado.rows.length === 0
  && a1VeForm.rows.length === 0
  && readmitiuA1.rows[0].r.readmitted === 1
  && a1RascunhoVolta.rows.length === 1
  && a1RascunhoVolta.rows[0].answers.camisa === 'P');

// Retirar quem respondeu mantém resposta e marca contadas,
// tira o acesso e avisa só porque p_notify ligou.
const notifRetiradaAntes = await notifCount(
  A[0], 'Formulário retirado do seu público', 'Janelas teste');
const retirouA0 = await asUser(CAP, `
  select public.form_remove_audience('${janelaId}',
    array['${A[0]}']::uuid[], 'Correção de recorte', true) as r`);
const respostaA0 = await q(`
  select count(*)::int as n from public.form_responses
   where form_id = '${janelaId}' and member_id = '${A[0]}'`);
const marcaA0 = await q(`
  select count(*)::int as n from public.form_response_marks
   where form_id = '${janelaId}' and member_id = '${A[0]}'`);
const a0LePropria = await asUser(A[0], `
  select id from public.form_responses
   where form_id = '${janelaId}'`);
const funilRetirado = await asUser(CAP, `
  select public.form_funnel('${janelaId}') as data`);
const notifRetiradaDepois = await notifCount(
  A[0], 'Formulário retirado do seu público', 'Janelas teste');
await asUser(CAP, `
  select public.form_readmit_audience('${janelaId}',
    array['${A[0]}']::uuid[], '${liderancaId}')`);
check('0094: retirado depois de responder mantém resposta contada',
  retirouA0.rows[0].r.removed === 1
  && retirouA0.rows[0].r.responded === 1
  && respostaA0[0].n === 1 && marcaA0[0].n === 1
  && a0LePropria.rows.length === 0
  && funilRetirado.rows[0].data.audience === 3
  && funilRetirado.rows[0].data.removed === 1
  && funilRetirado.rows[0].data.submitted === 1
  && notifRetiradaDepois === notifRetiradaAntes + 1);

// Prorrogar só faltantes, dentro do teto, sem tocar em quem
// já respondeu.
const prorrogou1 = await asUser(CAP, `
  select public.form_group_extend_missing(
    '${liderancaId}', 1) as n`);
const extensaoA1 = await q(`
  select extension_closes_at from public.form_audience
   where form_id = '${janelaId}' and member_id = '${A[1]}'`);
const extensaoA0 = await q(`
  select extension_closes_at from public.form_audience
   where form_id = '${janelaId}' and member_id = '${A[0]}'`);
check('0094: prorrogar faltantes só alcança quem falta',
  prorrogou1.rows[0].n === 1
  && extensaoA1[0].extension_closes_at !== null
  && extensaoA0[0].extension_closes_at === null);

// Lembrete programado pelo fechamento da pessoa: liderança
// faltante lembra, restante aguardando não.
const lembreteA1Antes = await notifCount(
  A[1], 'Formulário aguardando a sua resposta', 'Janelas teste');
const lembreteA2Antes = await notifCount(
  A[2], 'Formulário aguardando a sua resposta', 'Janelas teste');
await asUser(CAP, 'select public.form_sweep_deadlines()');
const lembreteA1Depois = await notifCount(
  A[1], 'Formulário aguardando a sua resposta', 'Janelas teste');
const lembreteA2Depois = await notifCount(
  A[2], 'Formulário aguardando a sua resposta', 'Janelas teste');
check('0094: lembrete conta do fechamento da pessoa, não do teto',
  lembreteA1Depois === lembreteA1Antes + 1
  && lembreteA2Depois === lembreteA2Antes);
const prorrogouTeto = await asUser(CAP, `
  select public.form_group_extend_missing(
    '${liderancaId}', 30) as n`);
const fechaA1 = await asUser(CAP, `
  select public.form_person_closes_at('${janelaId}', '${A[1]}')
           <= (select deadline_at from public.form_surveys
                where id = '${janelaId}') as dentro`);
const prorrogouDeNovo = await asUser(CAP, `
  select public.form_group_extend_missing(
    '${liderancaId}', 30) as n`);
check('0094: extensão individual nunca passa do teto geral',
  prorrogouTeto.rows[0].n === 1
  && fechaA1.rows[0].dentro === true
  && prorrogouDeNovo.rows[0].n === 0);

// Abertura da janela do restante avisa uma vez e o lembrete
// de 1 dia sai pelo fechamento do grupo, no teto diário.
await db.exec(`
  update public.form_audience_groups
     set opens_at = now() - interval '1 minute',
         closes_at = (((now() at time zone 'America/Bahia')::date
                        + 1)::timestamp + interval '23 hours')
                      at time zone 'America/Bahia'
   where id = '${restanteId}'`);
const aberturaA2Antes = await notifCount(
  A[2], 'Novo formulário para responder', 'Janelas teste');
await asUser(CAP, 'select public.form_sweep_deadlines()');
const aberturaA2Depois = await notifCount(
  A[2], 'Novo formulário para responder', 'Janelas teste');
const lembreteA2Aberto = await notifCount(
  A[2], 'Formulário aguardando a sua resposta', 'Janelas teste');
await asUser(CAP, 'select public.form_sweep_deadlines()');
const aberturaA2Repetida = await notifCount(
  A[2], 'Novo formulário para responder', 'Janelas teste');
const manualMesmoDia = await asUser(CAP, `
  select public.form_remind('${janelaId}') as n`);
check('0094: aviso de abertura uma vez e teto diário do lembrete',
  aberturaA2Depois === aberturaA2Antes + 1
  && aberturaA2Repetida === aberturaA2Depois
  && lembreteA2Aberto === lembreteA2Depois + 1
  && manualMesmoDia.rows[0].n === 0);

// Fechar um grupo não fecha o formulário; reabrir o grupo
// devolve a janela sem mexer nos outros.
const a2Responde = await asUser(A[2], `
  select public.form_submit('${janelaId}',
    '{"camisa":"P"}'::jsonb)`);
const fechouRestante = await asUser(CAP, `
  select public.form_group_close_now('${restanteId}') as r`);
const a3EnviaFechado = await asUser(A[3], `
  select public.form_submit('${janelaId}',
    '{"camisa":"M"}'::jsonb)`);
const formSegueAberto = await q(`
  select status from public.form_surveys where id = '${janelaId}'`);
await asUser(CAP, 'select public.form_sweep_deadlines()');
const formSegueAberto2 = await q(`
  select status from public.form_surveys where id = '${janelaId}'`);
const reabriuRestante = await asUser(CAP, `
  select public.form_group_reopen('${restanteId}',
    now() + interval '5 days') as r`);
const a3Responde = await asUser(A[3], `
  select public.form_submit('${janelaId}',
    '{"camisa":"M"}'::jsonb)`);
check('0094: fechar e reabrir grupo sem fechar o formulário',
  a2Responde.ok && fechouRestante.rows[0].r.state === 'encerrado'
  && !a3EnviaFechado.ok
  && formSegueAberto[0].status === 'aberto'
  && formSegueAberto2[0].status === 'aberto'
  && reabriuRestante.rows[0].r.state === 'aberto'
  && a3Responde.ok);

// Retirar grupo inteiro mantém respostas; readmitir sem grupo
// cai no padrão porque o anterior foi retirado.
const retirouRestante = await asUser(CAP, `
  select public.form_remove_group('${restanteId}',
    'Recorte errado', false) as r`);
const respostasRestante = await q(`
  select count(*)::int as n from public.form_responses
   where form_id = '${janelaId}'
     and member_id in ('${A[2]}', '${A[3]}')`);
await asUser(CAP, `
  select public.form_readmit_audience('${janelaId}',
    array['${A[2]}']::uuid[], null)`);
const grupoA2Depois = await q(`
  select group_id, removed_at from public.form_audience
   where form_id = '${janelaId}' and member_id = '${A[2]}'`);
check('0094: retirar grupo mantém resposta e readmissão cai no padrão',
  retirouRestante.rows[0].r.removed === 2
  && retirouRestante.rows[0].r.responded === 2
  && respostasRestante[0].n === 2
  && grupoA2Depois[0].group_id === padraoId
  && grupoA2Depois[0].removed_at === null);

// Editar resposta vale até o fechamento do grupo da pessoa.
await asUser(CAP, `
  select public.form_group_close_now('${liderancaId}')`);
const a0EditaFechado = await asUser(A[0], `
  select public.form_submit('${janelaId}',
    '{"camisa":"P"}'::jsonb)`);
await asUser(CAP, `
  select public.form_group_reopen('${liderancaId}',
    now() + interval '4 days')`);
const a0EditaReaberto = await asUser(A[0], `
  select public.form_submit('${janelaId}',
    '{"camisa":"P"}'::jsonb)`);
check('0094: edição da própria resposta segue a janela do grupo',
  !a0EditaFechado.ok && a0EditaReaberto.ok);

// Resumo liberado só no fechamento inteiro, e a varredura não
// fecha enquanto houver grupo aguardando.
const resumoCedo = await asUser(A[0], `
  select public.form_get_released_responses('${janelaId}')
    as data`);
const criouTardia = await asUser(CAP, `
  select public.form_group_create('${janelaId}', 'Tardia',
    array['${A[3]}']::uuid[], null, null,
    now() + interval '2 days', now() + interval '4 days',
    false, false) as r`);
const tardiaId = criouTardia.rows[0].r.group_id;
await db.exec(`
  update public.form_audience_groups
     set closes_at = now() - interval '1 hour'
   where form_id = '${janelaId}' and id <> '${tardiaId}'
     and removed_at is null;
  update public.form_audience
     set extension_closes_at = now() - interval '1 hour'
   where form_id = '${janelaId}'
     and extension_closes_at is not null`);
await asUser(CAP, 'select public.form_sweep_deadlines()');
const formAguardandoTardia = await q(`
  select status from public.form_surveys where id = '${janelaId}'`);
await db.exec(`
  update public.form_audience_groups
     set opens_at = now() - interval '2 hours',
         closes_at = now() - interval '1 hour'
   where id = '${tardiaId}'`);
await asUser(CAP, 'select public.form_sweep_deadlines()');
const formFechouUltima = await q(`
  select status from public.form_surveys where id = '${janelaId}'`);
const resumoDepois = await asUser(A[0], `
  select public.form_get_released_responses('${janelaId}')
    as data`);
check('0094: varredura fecha na última janela e resumo espera o fim',
  !resumoCedo.ok
  && criouTardia.rows[0].r.readmitted === 1
  && formAguardandoTardia[0].status === 'aberto'
  && formFechouUltima[0].status === 'fechado'
  && resumoDepois.ok && resumoDepois.rows[0].data.length === 3);
const eventosJanela = await q(`
  select event_type, detail from public.form_events
   where form_id = '${janelaId}'`);
check('0094: trilha registra atos do público sem guardar resposta',
  ['grupo_criado', 'grupo_pessoas_adicionadas',
   'grupo_pessoas_movidas', 'publico_retirado',
   'publico_readmitido', 'grupo_retirado', 'grupo_fechado',
   'grupo_reaberto', 'grupo_prorrogado_faltantes',
   'grupo_aberto'].every(
     (tipo) => eventosJanela.some((e) => e.event_type === tipo))
  && !eventosJanela.some(
    (e) => (e.detail || '').includes('camisa')));

// Cerca de escopo pessoa a pessoa recusa o todo ao criar
// grupo, e conta oculta não entra.
const criouEscopo = await asUser(LIDER, `
  select public.form_create('Escopo grupo', null,
    ${json(perguntasJanela)}, false, false, false, null,
    '${LIDER}', null, null) as id`);
const escopoId = criouEscopo.rows[0].id;
await asUser(LIDER, `
  select public.form_open('${escopoId}',
    array['${A[0]}']::uuid[])`);
const grupoForaEscopo = await asUser(LIDER, `
  select public.form_group_create('${escopoId}', 'Fora',
    array['${A[1]}', '${FORA}']::uuid[], null, null,
    null, null, false, false) as r`);
const gruposEscopo = await q(`
  select count(*)::int as n from public.form_audience_groups
   where form_id = '${escopoId}' and name = 'Fora'`);
await asUser(CAP,
  `select public.set_member_hidden('${OCULTA}', true) as ok`);
const grupoOculta = await asUser(CAP, `
  select public.form_group_add_people(
    (select id from public.form_audience_groups
      where form_id = '${escopoId}' and is_default),
    array['${OCULTA}']::uuid[], null, null, false) as r`);
await asUser(CAP,
  `select public.set_member_hidden('${OCULTA}', false) as ok`);
check('0094: cerca de escopo e conta oculta recusam o todo',
  !grupoForaEscopo.ok && gruposEscopo[0].n === 0
  && !grupoOculta.ok);

// Criador que indicou outro responsável lê sem comandar
// público, como nas outras frentes.
const criouOutroResp = await asUser(LIDER, `
  select public.form_create('Outro responsável grupo', null,
    ${json(perguntasJanela)}, false, false, false, null,
    '${RESP}', null, null) as id`);
const outroRespId = criouOutroResp.rows[0].id;
await asUser(RESP, `
  select public.form_open('${outroRespId}',
    array['${A[0]}']::uuid[])`);
const criadorMexeGrupo = await asUser(LIDER, `
  select public.form_group_create('${outroRespId}', 'X', null,
    null, null, null, null, false, false) as r`);
const respMexeGrupo = await asUser(RESP, `
  select public.form_group_create('${outroRespId}', 'Recorte',
    array['${A[1]}']::uuid[], null, null, null, null,
    false, false) as r`);
check('0094: criador sem ser responsável não comanda público',
  !criadorMexeGrupo.ok && respMexeGrupo.ok
  && respMexeGrupo.rows[0].r.added === 1);

// Adicionar público compatível: três argumentos readmite
// retirado, quarto argumento escolhe o grupo.
await asUser(RESP, `
  select public.form_remove_audience('${outroRespId}',
    array['${A[1]}']::uuid[], null, false)`);
const adicionouTresArgs = await asUser(RESP, `
  select public.form_add_audience('${outroRespId}',
    array['${A[1]}']::uuid[], 'Voltou pelo recorte')`);
const a1Voltou = await q(`
  select removed_at, added_reason from public.form_audience
   where form_id = '${outroRespId}' and member_id = '${A[1]}'`);
const grupoRecorte = await q(`
  select id from public.form_audience_groups
   where form_id = '${outroRespId}' and name = 'Recorte'`);
const adicionouComGrupo = await asUser(RESP, `
  select public.form_add_audience('${outroRespId}',
    array['${A[2]}']::uuid[], 'Entrou no recorte',
    '${grupoRecorte[0].id}')`);
const a2NoRecorte = await q(`
  select group_id from public.form_audience
   where form_id = '${outroRespId}' and member_id = '${A[2]}'`);
check('0094: form_add_audience compatível e com grupo opcional',
  adicionouTresArgs.ok && a1Voltou[0].removed_at === null
  && adicionouComGrupo.ok
  && a2NoRecorte[0].group_id === grupoRecorte[0].id);

// Vaga liberada e promovida ao retirar, e volta para a espera
// ao readmitir se lotou.
const criouVagaJanela = await asUser(CAP, `
  select public.form_create('Vaga janela', null,
    ${json([{ id: 'v1', key: 'turno', label: 'Turno?', type: 'escolha_unica', required: true, options: ['Manhã', 'Tarde'], slot_limits: { 'Manhã': 1 } }])},
    false, true, false, null, null, null, null) as id`);
const vagaJanelaId = criouVagaJanela.rows[0].id;
await asUser(CAP, `
  select public.form_open('${vagaJanelaId}',
    ${audienciaSql([A[0], A[1]])})`);
await asUser(A[0], `
  select public.form_submit('${vagaJanelaId}',
    '{"turno":"Manhã"}'::jsonb)`);
await asUser(A[1], `
  select public.form_submit('${vagaJanelaId}',
    '{"turno":"Manhã"}'::jsonb)`);
await asUser(CAP, `
  select public.form_remove_audience('${vagaJanelaId}',
    array['${A[0]}']::uuid[], null, false)`);
const claimsRetirada = await q(`
  select member_id, status from public.form_slot_claims
   where form_id = '${vagaJanelaId}' order by id`);
await asUser(CAP, `
  select public.form_readmit_audience('${vagaJanelaId}',
    array['${A[0]}']::uuid[], null)`);
const claimsReadmissao = await q(`
  select member_id, status from public.form_slot_claims
   where form_id = '${vagaJanelaId}' order by id`);
check('0094: retirar libera vaga, promove espera e readmitir volta à espera',
  claimsRetirada.length === 1
  && claimsRetirada[0].member_id === A[1]
  && claimsRetirada[0].status === 'confirmada'
  && claimsReadmissao.find((r) => r.member_id === A[0]).status
     === 'espera');

// Fechar manual fecha todos; reabrir formulário não
// ressuscita grupo encerrado, reabrir grupo reabre junto.
const criouManualJanela = await asUser(CAP, `
  select public.form_create('Fechamento manual janela', null,
    ${json(perguntasJanela)}, false, false, false, null, null,
    now() + interval '10 days', null) as id`);
const manualJanelaId = criouManualJanela.rows[0].id;
await asUser(CAP, `
  select public.form_open('${manualJanelaId}',
    ${audienciaSql([A[0], A[1]])})`);
const grupoManual = await asUser(CAP, `
  select public.form_group_create('${manualJanelaId}', 'Primeiro',
    array['${A[0]}']::uuid[], null, null, null,
    now() + interval '1 day', false, true) as r`);
await db.exec(`
  update public.form_audience_groups
     set closes_at = now() - interval '1 hour'
   where id = '${grupoManual.rows[0].r.group_id}'`);
await asUser(CAP, `select public.form_close('${manualJanelaId}')`);
await asUser(CAP, `
  select public.form_reopen('${manualJanelaId}',
    now() + interval '10 days')`);
const janelaManualA0 = await asUser(A[0], `
  select public.form_audience_window('${manualJanelaId}', '${A[0]}')
    as w`);
const janelaManualA1 = await asUser(A[1], `
  select public.form_audience_window('${manualJanelaId}', '${A[1]}')
    as w`);
await asUser(CAP, `select public.form_close('${manualJanelaId}')`);
const reabriuGrupoManual = await asUser(CAP, `
  select public.form_group_reopen(
    '${grupoManual.rows[0].r.group_id}',
    now() + interval '3 days') as r`);
const formManualDepois = await q(`
  select status from public.form_surveys where id = '${manualJanelaId}'`);
check('0094: reabrir formulário não ressuscita grupo encerrado',
  janelaManualA0.rows[0].w === 'encerrado'
  && janelaManualA1.rows[0].w === 'aberto'
  && reabriuGrupoManual.rows[0].r.form_reopened === true
  && formManualDepois[0].status === 'aberto');

// Agendado com grupos montados no rascunho: cancelar mantém
// público e grupos, varredura abre avisando só janela aberta.
const criouAgendadoGrupo = await asUser(CAP, `
  select public.form_create('Agendado com grupo', null,
    ${json(perguntasJanela)}, false, false, false, null, null,
    now() + interval '10 days', null) as id`);
const agendadoGrupoId = criouAgendadoGrupo.rows[0].id;
const grupoAgendado = await asUser(CAP, `
  select public.form_group_create('${agendadoGrupoId}',
    'Depois', array['${A[0]}']::uuid[], null, null,
    now() + interval '2 days', now() + interval '5 days',
    true, false) as r`);
await asUser(CAP, `
  select public.form_schedule_open('${agendadoGrupoId}',
    now() + interval '12 hours', array['${A[1]}']::uuid[])`);
await asUser(CAP, `
  select public.form_cancel_schedule('${agendadoGrupoId}')`);
const publicoAgendadoGrupo = await q(`
  select member_id from public.form_audience
   where form_id = '${agendadoGrupoId}'
     and removed_at is null order by member_id`);
await asUser(CAP, `
  select public.form_schedule_open('${agendadoGrupoId}',
    now() + interval '12 hours', array['${A[1]}']::uuid[])`);
const anuncioAgendado = await asUser(A[0],
  'select public.form_announced_for_me() as data');
await db.exec(`
  update public.form_surveys
     set opens_at = now() - interval '1 minute'
   where id = '${agendadoGrupoId}'`);
const aberturaAgendadoA1Antes = await notifCount(
  A[1], 'Novo formulário para responder', 'Agendado com grupo');
const aberturaAgendadoA0Antes = await notifCount(
  A[0], 'Novo formulário para responder', 'Agendado com grupo');
await asUser(CAP, 'select public.form_sweep_deadlines()');
const aberturaAgendadoA1Depois = await notifCount(
  A[1], 'Novo formulário para responder', 'Agendado com grupo');
const aberturaAgendadoA0Depois = await notifCount(
  A[0], 'Novo formulário para responder', 'Agendado com grupo');
check('0094: agendado com grupo abre avisando só janela aberta',
  grupoAgendado.ok && publicoAgendadoGrupo.length === 2
  && anuncioAgendado.rows[0].data.some(
    (item) => item.form_id === agendadoGrupoId)
  && aberturaAgendadoA1Depois === aberturaAgendadoA1Antes + 1
  && aberturaAgendadoA0Depois === aberturaAgendadoA0Antes);

// Anônima por grupo com célula mínima de 5 e sem vínculo.
const criouAnonGrupo = await asUser(CAP, `
  select public.form_create('Anônima por grupo', null,
    ${json([{ id: 'g1', key: 'ok', label: 'Ok?', type: 'sim_nao', required: true }])},
    true, false, false, null, null, null, null) as id`);
const anonGrupoId = criouAnonGrupo.rows[0].id;
const publicoAnonGrupo = [...A, RESP, LIDER, SELO, FORA, CAP];
await asUser(CAP, `
  select public.form_open('${anonGrupoId}',
    ${audienciaSql(publicoAnonGrupo)})`);
await asUser(CAP, `
  select public.form_group_create('${anonGrupoId}', 'Grupo um',
    ${audienciaSql(A)}, null, null, null, null, false, true)`);
await asUser(CAP, `
  select public.form_group_create('${anonGrupoId}', 'Grupo dois',
    ${audienciaSql([RESP, LIDER, SELO, FORA, CAP])},
    null, null, null, null, false, true)`);
for (const pessoa of publicoAnonGrupo) {
  await asUser(pessoa, `
    select public.form_submit('${anonGrupoId}',
      '{"ok":true}'::jsonb)`);
}
const vinculoAnonGrupo = await q(`
  select count(*)::int as total,
         count(member_id)::int as com_vinculo,
         count(cross_group)::int as com_grupo
    from public.form_responses where form_id = '${anonGrupoId}'`);
const cruzamentoGrupo = await asUser(CAP, `
  select public.form_cross_tab('${anonGrupoId}', 'grupo', 'ok')
    as data`);
check('0094: cruzamento por grupo na anônima sem vínculo',
  vinculoAnonGrupo[0].total === 11
  && vinculoAnonGrupo[0].com_vinculo === 0
  && vinculoAnonGrupo[0].com_grupo === 11
  && cruzamentoGrupo.ok
  && cruzamentoGrupo.rows[0].data.groups.length === 2
  && cruzamentoGrupo.rows[0].data.groups.every(
    (g) => g.total >= 5));
const criouAnonPequena = await asUser(CAP, `
  select public.form_create('Anônima célula pequena', null,
    ${json([{ id: 'g1', key: 'ok', label: 'Ok?', type: 'sim_nao', required: true }])},
    true, false, false, null, null, null, null) as id`);
const anonPequenaId = criouAnonPequena.rows[0].id;
await asUser(CAP, `
  select public.form_open('${anonPequenaId}',
    ${audienciaSql(A)})`);
await asUser(CAP, `
  select public.form_group_create('${anonPequenaId}', 'Pequeno',
    ${audienciaSql(A.slice(0, 3))}, null, null, null, null,
    false, true)`);
for (const pessoa of A) {
  await asUser(pessoa, `
    select public.form_submit('${anonPequenaId}',
      '{"ok":true}'::jsonb)`);
}
const cruzamentoPequeno = await asUser(CAP, `
  select public.form_cross_tab('${anonPequenaId}', 'grupo', 'ok')
    as data`);
check('0094: célula de grupo abaixo de 5 some na anônima',
  cruzamentoPequeno.ok
  && cruzamentoPequeno.rows[0].data.groups.length === 0
  && cruzamentoPequeno.rows[0].data.suppressed_groups === 2);

// Conferência imediata com janelas escalonadas só libera no
// fechamento inteiro.
const criouQuizJanela = await asUser(CAP, `
  select public.form_create('Conferência janela', null,
    ${json(perguntasQuiz)}, false, true, false, null, null,
    null, null) as id`);
const quizJanelaId = criouQuizJanela.rows[0].id;
await asUser(CAP, `
  select public.form_quiz_configure('${quizJanelaId}', true,
    'imediato', false, ${json(gabaritoQuiz)})`);
await asUser(CAP, `
  select public.form_open('${quizJanelaId}',
    ${audienciaSql([A[0], A[1]])})`);
await asUser(CAP, `
  select public.form_group_create('${quizJanelaId}', 'Depois',
    array['${A[1]}']::uuid[], null, null,
    now() + interval '2 days', now() + interval '5 days',
    false, true)`);
await asUser(A[0], `
  select public.form_submit('${quizJanelaId}',
    '{"seguranca":"Conferir EPI","epi":["Óculos","Calçado fechado"],"registro":"No registro","duvida":"pedir ajuda"}'::jsonb)`);
const resultadoEscalonado = await asUser(A[0], `
  select public.form_quiz_my_result('${quizJanelaId}') as data`);
await asUser(CAP, `select public.form_close('${quizJanelaId}')`);
const resultadoFechado = await asUser(A[0], `
  select public.form_quiz_my_result('${quizJanelaId}') as data`);
check('0094: resultado escalonado só no fechamento inteiro',
  resultadoEscalonado.rows[0].data.released === false
  && !('score' in resultadoEscalonado.rows[0].data)
  && resultadoFechado.rows[0].data.released === true
  && Number(resultadoFechado.rows[0].data.score) === 5);

// Modelo guarda divisão em dias relativos, editar modelo sem
// o campo preserva, repetir desloca e distribui pela origem
// nominal sem perder pessoa.
const divisaoModelo = [
  { name: 'Liderança', origin_label: 'Cargo', origin: { type: 'cargo', member_ids: [A[0], A[1]] }, open_offset_days: 0, close_offset_days: 2, announce_before: false },
  { name: 'Restante', origin_label: 'Equipe', origin: { type: 'equipe', member_ids: [A[2], A[3]] }, open_offset_days: 3, close_offset_days: 9, announce_before: true },
];
const criouModeloGrupo = await asUser(CAP, `
  select public.form_create_template('Modelo com grupos', null,
    ${json(perguntasJanela)}, false, false, false, null, null,
    false, false, ${json(divisaoModelo)}) as id`);
const modeloGrupoId = criouModeloGrupo.rows[0].id;
await asUser(CAP, `
  select public.form_update_template('${modeloGrupoId}',
    'Modelo com grupos editado', null, ${json(perguntasJanela)},
    false, false, false, null, null, false, false)`);
const modeloPreservado = await q(`
  select audience_groups from public.form_templates
   where id = '${modeloGrupoId}'`);
await asUser(CAP, `
  select public.form_set_template_status(
    '${modeloGrupoId}', 'ativo')`);
const repetiuGrupo = await asUser(CAP, `
  select public.form_repeat_template('${modeloGrupoId}',
    'Repetido com grupos', null, now() + interval '12 days',
    ${audienciaSql([A[0], A[1], A[2], A[3]])}) as id`);
const repetidoGrupoId = repetiuGrupo.rows[0].id;
const gruposRepetido = await q(`
  select g.name, g.opens_at, g.announce_before,
         count(a.member_id)::int as pessoas
    from public.form_audience_groups g
    left join public.form_audience a
      on a.group_id = g.id and a.removed_at is null
   where g.form_id = '${repetidoGrupoId}' and not g.is_default
   group by g.id, g.name, g.opens_at, g.announce_before,
            g.created_at
   order by g.created_at`);
const janelaRepetidoA2 = await asUser(A[2], `
  select public.form_audience_window(
    '${repetidoGrupoId}', '${A[2]}') as w`);
const divisaoDoRepetido = await asUser(CAP, `
  select public.form_template_groups_from_form(
    '${repetidoGrupoId}') as data`);
check('0094: modelo em dias relativos repete com deslocamento',
  modeloPreservado[0].audience_groups.length === 2
  && repetiuGrupo.ok && gruposRepetido.length === 2
  && gruposRepetido[0].name === 'Liderança'
  && gruposRepetido[0].pessoas === 2
  && gruposRepetido[1].name === 'Restante'
  && gruposRepetido[1].pessoas === 2
  && gruposRepetido[1].announce_before === true
  && janelaRepetidoA2.rows[0].w === 'aguardando'
  && divisaoDoRepetido.rows[0].data.length === 2
  && divisaoDoRepetido.rows[0].data[1].open_offset_days === 3);

// Origem sem lista nominal: grupos nascem declarados e o
// público cai no primeiro grupo, sem perder pessoa.
const criouModeloRecorte = await asUser(CAP, `
  select public.form_create_template('Modelo recorte', null,
    ${json(perguntasJanela)}, false, false, false, null, null,
    false, false, ${json([
      { name: 'Primeiro', origin_label: 'Cargo', origin: { type: 'cargo', values: ['lider'] }, open_offset_days: 0, close_offset_days: 2, announce_before: false },
      { name: 'Segundo', origin_label: 'Equipe', origin: { type: 'equipe' }, open_offset_days: 3, close_offset_days: 9, announce_before: false },
    ])}) as id`);
await asUser(CAP, `
  select public.form_set_template_status(
    '${criouModeloRecorte.rows[0].id}', 'ativo')`);
const repetiuRecorte = await asUser(CAP, `
  select public.form_repeat_template(
    '${criouModeloRecorte.rows[0].id}', 'Repetido recorte',
    now() + interval '1 day', now() + interval '12 days',
    ${audienciaSql([A[0], A[1]])}) as id`);
const gruposRecorte = await q(`
  select g.name, count(a.member_id)::int as pessoas
    from public.form_audience_groups g
    left join public.form_audience a
      on a.group_id = g.id and a.removed_at is null
   where g.form_id = '${repetiuRecorte.rows[0].id}'
     and not g.is_default
   group by g.id, g.name, g.created_at
   order by g.created_at`);
check('0094: origem sem nominal cria grupo vazio sem perder pessoa',
  gruposRecorte.length === 2
  && gruposRecorte[0].pessoas === 2
  && gruposRecorte[1].pessoas === 0);

// Duplicar copia estrutura de grupos vazia, sem público.
const duplicouGrupo = await asUser(CAP, `
  select public.form_duplicate('${repetidoGrupoId}') as id`);
const gruposDuplicado = await q(`
  select g.name, g.opens_at, g.closes_at,
         count(a.member_id)::int as pessoas
    from public.form_audience_groups g
    left join public.form_audience a on a.group_id = g.id
   where g.form_id = '${duplicouGrupo.rows[0].id}'
     and not g.is_default
   group by g.id, g.name, g.opens_at, g.closes_at, g.created_at
   order by g.created_at`);
check('0094: duplicar copia grupos vazios sem janela velha',
  duplicouGrupo.ok && gruposDuplicado.length === 2
  && gruposDuplicado.every(
    (g) => g.pessoas === 0 && g.opens_at === null
      && g.closes_at === null));


console.log(`formularios-pg: ${passed} verificações verdes`);
