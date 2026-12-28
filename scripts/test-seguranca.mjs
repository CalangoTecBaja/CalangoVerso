// Verificações estáticas da 0018 (segurança RLS + código): policies,
// RPCs, limites de storage, baseline anexada, cabeçalhos, fail-fast
// demo, carga preguiçosa de sensíveis e URL assinada curta do CAD.
// Não substitui aplicar a migration em Postgres/Supabase real
// (homologação). Uso: npm run test:seguranca
import assert from 'node:assert/strict';
import { lerFonteExpandida } from './modulos-puros.mjs';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => lerFonteExpandida(root, rel);
const mig = read('supabase/migrations/0018_seguranca_rls.sql');
const baseline = read('supabase/baseline/0000_baseline.sql');
const store = read('lib/store.tsx');
const client = read('lib/supabase/client.ts');
const middleware = read('middleware.ts');
const membros = read('components/modules/membros.tsx');
const perfil = read('components/modules/membro-perfil.tsx');
const cad = read('components/modules/modelo-cad.tsx');

let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`ok - ${name}`); };
const has = (hay, needle) => assert.ok(hay.includes(needle), `faltou: ${needle}`);

await check('0018: mensagens/action_runs amarram conversa ao dono', () => {
  has(mig, 'create policy ai_messages_owner');
  has(mig, 'create policy ai_action_runs_owner');
  assert.ok((mig.match(/c\.owner_id = auth\.uid\(\)/g) ?? []).length >= 4);
});

await check('0018: ai_memories insert/select/update/delete com escopo', () => {
  has(mig, 'owner_id = auth.uid()');
  has(mig, 'proposed_by = auth.uid()');
  has(mig, 'approved_by is null');
  has(mig, 'ai_memory_scope_member(scope, scope_id, auth.uid())');
  has(mig, "scope in ('subsistema', 'projeto', 'prototipo', 'institucional')");
  has(mig, 'create trigger guard_ai_memories');
  has(mig, 'Quem propôs não aprova a própria memória.');
  has(mig, "array['capitania', 'administrador']");
  has(mig, 'new.approved_by := case when new.status = \'aprovada\'');
});

await check('0018: auditoria/uso sem insert direto, RPC log_ai_event fechada', () => {
  has(mig, 'drop policy if exists ai_audit_insert');
  has(mig, 'drop policy if exists ai_usage_insert');
  has(mig, 'revoke insert, update, delete on public.ai_audit_logs');
  has(mig, 'revoke insert, update, delete on public.ai_usage_records');
  has(mig, 'create or replace function public.log_ai_event(');
  has(mig, "'consulta_local', 'consulta_provedor'");
  has(mig, 'char_length(p_detail), 0) > 300');
  has(mig, 'ai_usage_cost_nonneg');
  has(mig, 'add column if not exists usage_source');
  has(mig, "'real', 'estimado', 'desconhecido', 'local'");
});

await check('0018: rate limit persistente atômico, sem acesso direto', () => {
  has(mig, 'create table if not exists public.ai_rate_limits');
  has(mig, 'primary key (user_id, route, window_start)');
  has(mig, 'revoke all on public.ai_rate_limits from authenticated, anon');
  has(mig, 'create or replace function public.cali_consume_rate_limit(');
  has(mig, 'on conflict (user_id, route, window_start)');
  has(mig, 'return v_count <= p_limit;');
});

await check('0018: ai_settings linha única, só select/update', () => {
  has(mig, 'create unique index if not exists ai_settings_singleton');
  has(mig, 'create policy ai_settings_update');
  has(mig, 'revoke insert, delete on public.ai_settings');
  assert.ok(!mig.includes('create policy ai_settings_write'));
});

await check('0018: chunks validam permissão e fonte', () => {
  has(mig, 'create trigger guard_ai_knowledge_chunks');
  has(mig, 'from public.permissions p');
  has(mig, 'from public.knowledge_articles a');
  has(mig, 'from public.documents d');
  has(mig, 'from public.announcements an');
});

await check('0018: storage com limites e prefixo modelo-cad/', () => {
  has(mig, "('documentos', 'documentos', false, 52428800");
  has(mig, "('avatars', 'avatars', false, 2097152");
  has(mig, "('competicoes', 'competicoes', false, 52428800");
  has(mig, "'model/gltf-binary'");
  assert.ok((mig.match(/name like 'modelo-cad\/%'/g) ?? []).length >= 3);
  has(mig, "bucket_id = 'documentos' and public.has_permission('engineering.view')");
  has(mig, "bucket_id = 'avatars' and public.is_member()");
});

await check('0018: member_data_requests e decisão do arquivado documentada', () => {
  has(mig, 'create trigger guard_member_data_requests');
  has(mig, 'Só members.manage muda o status da solicitação.');
  has(mig, 'DECISÃO MANTIDA (arquivado');
  has(mig, 'acesso do');
});

await check('0018: get_member_sensitive loga antes de devolver, sem revogar select', () => {
  const fn = mig.slice(mig.indexOf('create or replace function public.get_member_sensitive'));
  const logAt = fn.indexOf('insert into public.sensitive_data_access_logs');
  const returnAt = fn.indexOf('return v_result');
  assert.ok(logAt > 0 && returnAt > logAt, 'log precisa vir antes do retorno');
  has(mig, 'NÃO revoga o select direto');
  assert.ok(!/revoke select on public\.member_(personal|health)/.test(mig));
});

await check('baseline: cabeçalho de consolidação e anexos verbatim 0018+0019+0024', async () => {
  // Faixa do cabeçalho avança com as frentes (0020+); o que não muda é
  // a consolidação ordenada e os anexos verbatim conferidos abaixo.
  assert.match(baseline, /Consolidação ORDENADA das migrations 0001-00\d\d/);
  has(baseline, '-- ===== 0018_seguranca_rls.sql =====');
  const mig19 = read('supabase/migrations/0019_cad_unidade.sql');
  const mig24 = read('supabase/migrations/0024_calangogpt_base_conhecimento.sql');
  assert.ok(baseline.includes(mig), 'baseline deve conter a 0018 verbatim');
  assert.ok(baseline.includes(mig19), 'baseline deve conter a 0019 verbatim');
  // 0024 (CalangoGPT, Fase 8) anexada ao fim; 0020-0023 são de outras
  // frentes e entram na consolidação do integrador, na ordem.
  has(baseline, '-- ===== 0024_calangogpt_base_conhecimento.sql =====');
  assert.ok(baseline.includes(mig24), 'baseline deve conter a 0024 verbatim');
});

await check('cabeçalhos: CSP/HSTS/XFO/nosniff/referrer/permissions, sem powered-by', async () => {
  const require = createRequire(import.meta.url);
  const config = require(join(root, 'next.config.js'));
  assert.equal(config.poweredByHeader, false);
  const [entry] = await config.headers();
  const byKey = Object.fromEntries(entry.headers.map((h) => [h.key, h.value]));
  has(byKey['Content-Security-Policy'], "frame-ancestors 'none'");
  has(byKey['Content-Security-Policy'], "object-src 'none'");
  has(byKey['Content-Security-Policy'], "frame-src 'self' https://*.supabase.co");
  assert.ok(!byKey['Content-Security-Policy'].includes('drive.google.com'),
    'CSP sem incorporação do Google');
  assert.ok(!byKey['Content-Security-Policy'].includes('docs.google.com'),
    'CSP sem incorporação do Google');
  assert.equal(byKey['X-Frame-Options'], 'DENY');
  assert.equal(byKey['X-Content-Type-Options'], 'nosniff');
  has(byKey['Referrer-Policy'], 'strict-origin-when-cross-origin');
  has(byKey['Permissions-Policy'], 'camera=()');
  // HSTS é condicional a produção no config (dev local é http).
  has(read('next.config.js'), 'Strict-Transport-Security');
  has(read('next.config.js'), 'max-age=63072000');
});

await check('fail-fast: produção sem Supabase não serve demo', () => {
  has(client, 'SUPABASE_CONFIG_ERROR');
  has(client, "process.env.NEXT_PUBLIC_ALLOW_DEMO === 'true'");
  has(client, 'IS_DEMO_MODE = !HAS_SUPABASE_ENV');
  has(middleware, "process.env.VERCEL_ENV === 'production'");
  has(middleware, 'status: 503');
});

await check('store: sensíveis fora da carga inicial, só própria linha via RPC', () => {
  has(store, 'LAZY_SENSITIVE_COLLECTIONS');
  has(store, '!LAZY_SENSITIVE_COLLECTIONS.includes(collection)');
  has(store, 'rpcGetMemberSensitive(');
  has(store, 'loadMemberSensitive');
  // Sem carga coletiva e sem select direto em tabela sensível.
  assert.ok(!store.includes('loadSensitiveCollections'));
  assert.ok(!store.includes("from('member_personal_data')"));
  assert.ok(!store.includes("from('profiles').select('*')"));
  has(store, "fetchDirectory('member_directory')");
});

await check('store: leitura sensível só pela RPC auditada; erro visível', () => {
  const fn = store.slice(store.indexOf('const loadMemberSensitive'));
  has(fn, 'rpcGetMemberSensitive(');
  has(fn, 'Erro ao carregar dados sensíveis');
  // Resultado de terceiro não entra no estado global.
  assert.ok(!fn.slice(0, fn.indexOf('loadMembersSensitiveForExport'))
    .includes('applyData'));
});

await check('store: cliente nao grava auditoria/uso do CalangoGPT (0028)', () => {
  assert.ok(!store.includes("supabase.rpc('log_ai_event'"),
    'cliente nao pode chamar log_ai_event');
  has(store, 'são gravados pelo servidor');
});

await check('telas: sem carga coletiva; sensível por alvo e categoria', () => {
  assert.ok(!membros.includes('loadSensitiveCollections'));
  assert.ok(!perfil.includes('loadSensitiveCollections'));
  has(membros, 'loadMemberSensitive(member.id, categories');
  has(membros, 'loadMembersSensitiveForExport(');
  has(perfil, 'loadMemberSensitive(targetId, [category]');
  has(perfil, 'loadSensitiveAccessLogs(targetId)');
  has(perfil, 'openEditing');
});

await check('CAD: URL assinada download 300s, prévia 15 min', () => {
  has(cad, 'createSignedUrl(version.storagePath, 300');
  has(cad, 'createSignedUrl(previewVersion.storagePath, 15 * 60)');
  assert.ok(!cad.includes('createSignedUrl(version.storagePath, 60 * 60'));
});

console.log(`\n${passed} verificações de segurança (0018) passaram.`);
