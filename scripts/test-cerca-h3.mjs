// Cerca de escopo H3 (0035/0036): contrato com a interface, modo
// aviso como padrão, trava só por Capitania com selo, gatilhos por
// tabela cercada, exceções e políticas de núcleo. Estático; a prova
// em Postgres descartável é scripts/cerca-h3-pg.mjs (47 verificações).
import assert from 'node:assert/strict';
import { lerFonteExpandida } from './modulos-puros.mjs';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => lerFonteExpandida(root, rel);
const m35 = read('supabase/migrations/0035_cerca_escopo_base.sql');
const m36 = read('supabase/migrations/0036_cerca_escopo_gatilhos.sql');
const baseline = read('supabase/baseline/0000_baseline.sql');
const status = read('lib/platform-status.ts');
const escopo = read('lib/escopo.ts');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('contrato com a interface: settings, warnings e RPC de modo', () => {
  for (const name of ['scope_fence_settings', 'scope_fence_warnings',
    'set_scope_fence_mode']) {
    assert.match(m35, new RegExp(name));
    assert.match(escopo, new RegExp(name));
  }
  assert.match(m35, /mode text not null default 'aviso'/);
  assert.match(m35, /check \(mode in \('aviso', 'trava'\)\)/);
  assert.match(m35, /values \(true, 'aviso'\)/);
});

check('avisos guardam quem, quando, área, registro e escopos', () => {
  for (const col of ['actor_id', 'created_at', 'area', 'action',
    'record_id', 'record_label', 'subsystem_id', 'nucleo_id',
    'actor_subsystem_ids', 'actor_nucleo_ids']) {
    assert.match(m35, new RegExp(`\\b${col}\\b`));
  }
  // Leitura só comando; sem policy de escrita para authenticated.
  assert.match(m35, /scope_fence_warnings_select[\s\S]*?capitania', 'vice-capitania/);
  assert.doesNotMatch(m35, /create policy scope_fence_warnings_(insert|update|delete)/);
  assert.doesNotMatch(m35, /create policy scope_fence_settings_(insert|update|delete)/);
});

check('troca de modo só Capitania com selo, auditada', () => {
  assert.match(m35, /governance_actor_has_role\(array\['capitania'\]\)/);
  assert.match(m35, /is_system_admin\(v_actor\)/);
  assert.match(m35, /insert into public\.audit_logs[\s\S]*?set_scope_fence_mode/);
});

check('função de escopo reutilizável com as regras aprovadas', () => {
  assert.match(m35, /create or replace function public\.scope_actor_in_scope\(/);
  assert.match(m35, /array\['capitania', 'vice-capitania'\]/);
  assert.match(m35, /array\['gerente', 'lider_subsistema', 'membro'\]/);
  assert.match(m35, /actor_is_gestao_gerente\(\)/);
  assert.match(m35, /financeiro-compras-logistica/);
  assert.match(m35, /recursos-humanos/);
  assert.match(m35, /marketing-comunicacao-eventos/);
  // Trainee nunca escreve por núcleo.
  assert.match(m35, /r\.slug = 'trainee'/);
});

check('políticas de núcleo nas áreas fechadas, sem afrouxar sensível', () => {
  for (const pol of ['financial_transactions_nucleo_insert',
    'purchase_requests_nucleo_update', 'sponsors_nucleo_insert',
    'announcements_nucleo_insert', 'candidates_nucleo_insert',
    'profiles_nucleo_rh_update', 'nonconformities_nucleo_insert',
    'projects_nucleo_insert']) {
    assert.match(m35, new RegExp(`create policy ${pol} on`));
  }
  assert.doesNotMatch(m35, /member_health_data_nucleo/);
  assert.doesNotMatch(m35, /member_emergency_contacts_nucleo/);
  assert.doesNotMatch(m35, /member_personal_data_nucleo/);
});

check('gatilhos nas 34 tabelas cercadas, por área', () => {
  const triggers = [...m36.matchAll(
    /create trigger scope_fence_(\w+)\n  before insert or update or delete on public\.(\w+)\n  for each row execute function public\.scope_fence_trigger\('(\w+)'\);/g)];
  assert.equal(triggers.length, 34);
  const areas = new Set(triggers.map((t) => t[3]));
  for (const area of ['projeto', 'tarefa', 'compra', 'financeiro',
    'estoque', 'oficina', 'engenharia', 'qualidade', 'membros',
    'patrocinio', 'comunicado', 'calendario', 'conhecimento',
    'seletivo']) {
    assert.ok(areas.has(area), `área ${area} cercada`);
  }
  for (const t of triggers) assert.equal(t[1], t[2]);
});

check('exceções sem aviso estão no gatilho', () => {
  assert.match(m36, /Dependência entre subsistemas/);
  assert.match(m36, /severity'\) = 'critica'/);
  assert.match(m36, /Retirada, devolução e entrada mudam só o saldo/);
  assert.match(m36, /purchase_request_id'\) is not null/);
  assert.match(m35, /Tarefa atribuída à pessoa/);
  assert.match(m35, /Compra ligada/);
  assert.match(m35, /Próprio registro/);
});

check('trava recusa em português, sem nome de tabela na mensagem', () => {
  assert.match(m36, /Ação recusada pela cerca de escopo/);
  assert.match(m36, /Peça a quem é do subsistema ou à Capitania/);
  const raise = m36.match(/raise exception\n([\s\S]*?);/)[1];
  assert.doesNotMatch(raise, /public\.|_requests|_items|scope_fence_/);
});

check('baseline anexa 0035/0036 e SCHEMA_MIGRATION segue a aplicada (0038)', () => {
  assert.match(baseline, /0035_cerca_escopo_base\.sql/);
  assert.match(baseline, /0036_cerca_escopo_gatilhos\.sql/);
  assert.match(status, /export const SCHEMA_MIGRATION = '0051';/);
});

check('documentação da cerca declara áreas, exceções e fora', () => {
  const doc = read('docs/CERCA-H3.md');
  assert.match(doc, /modo aviso/i);
  assert.match(doc, /Fora da cerca/);
  assert.match(doc, /Exceções sem aviso/);
  // Integração final: interface alinhada ao banco no núcleo dono da
  // área em registro de outro subsistema.
  assert.match(doc, /Alinhamento interface e banco/);
  assert.match(doc, /outro subsistema/);
  assert.doesNotMatch(doc, /alinhar `evaluateScope` é decisão/);
});

console.log(`\n${passed} verificações da cerca H3 ok`);
