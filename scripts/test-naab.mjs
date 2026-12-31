// NAAB (0055): lógica pura, recorte por autoria e liderança de RH,
// validação igual à do banco, indicador agregado sem conteúdo e
// conferência de que aba, navegação e CalangoGPT respeitam a
// fronteira. Uso: npm run test:naab
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'naab-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

const naab = await loadTs('lib/naab.ts', 'naab.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const texto = (rel) => readFileSync(join(root, rel), 'utf8');

const base = {
  id: 'c1', author_id: 'autora', category: 'ocorrencia_comigo',
  title: 'Titulo', body: 'Texto do registro com tamanho.',
  urgency: 'sem_pressa', status: 'recebido', consent_forward: false,
  created_at: '2026-12-20T12:00:00.000Z',
  updated_at: '2026-12-20T12:00:00.000Z',
};

check('recorte: autoria e liderança de RH, mais ninguém', () => {
  const rows = [
    { ...base, id: 'a', author_id: 'autora' },
    { ...base, id: 'b', author_id: 'outro' },
  ];
  assert.deepEqual(
    naab.visibleNaabCases(rows, 'autora', false).map((c) => c.id), ['a']);
  assert.deepEqual(
    naab.visibleNaabCases(rows, 'capitania', false), [],
    'Capitania sem liderança de RH não lê');
  assert.deepEqual(
    naab.visibleNaabCases(rows, 'selo', false), [],
    'selo sem liderança de RH não lê');
  assert.deepEqual(
    naab.visibleNaabCases(rows, 'lider-rh', true).map((c) => c.id),
    ['a', 'b']);
  assert.deepEqual(naab.visibleNaabCases(rows, null, true), []);
});

check('validação igual à do banco', () => {
  const valid = {
    category: 'mediacao_conflito', title: 'Conversa difícil',
    body: 'Quero ajuda para conversar sobre isso.',
    urgency: 'preciso_resposta', consent_forward: false,
  };
  assert.equal(naab.validateNaabCaseInput(valid), null);
  assert.match(naab.validateNaabCaseInput({ ...valid, title: 'oi' }),
    /Título/);
  assert.match(naab.validateNaabCaseInput({ ...valid, body: 'curto' }),
    /pelo menos 10/);
  assert.match(naab.validateNaabMessage('  '), /1 a 4000/);
  assert.equal(naab.validateNaabMessage('Obrigado.'), null);
  const now = new Date('2026-12-26T15:00:00.000Z');
  assert.match(naab.validateNaabSlot({
    starts_at: '2026-12-26T14:00:00.000Z',
    ends_at: '2026-12-26T15:30:00.000Z', mode: 'ambos',
  }, now), /futuro/);
  assert.equal(naab.validateNaabSlot({
    starts_at: '2026-12-27T14:00:00.000Z',
    ends_at: '2026-12-27T15:00:00.000Z', mode: 'virtual',
  }, now), null);
});

check('ordem da caixa: aberto e urgente na frente', () => {
  const rows = [
    { ...base, id: 'feito', status: 'concluido', urgency: 'urgente' },
    { ...base, id: 'calmo', urgency: 'sem_pressa' },
    { ...base, id: 'urgente', urgency: 'urgente' },
  ];
  assert.deepEqual(naab.sortNaabCases(rows).map((c) => c.id),
    ['urgente', 'calmo', 'feito']);
});

check('indicador agregado sem conteúdo nem nome', () => {
  const summary = naab.naabLeaderSummary([
    { ...base, first_response_at: '2026-12-20T18:00:00.000Z' },
    { ...base, id: 'c2', status: 'concluido', urgency: 'urgente' },
  ], [{
    id: 's1', leader_id: 'lider-rh', starts_at: '2027-01-05T14:00:00.000Z',
    ends_at: '2027-01-05T15:00:00.000Z', mode: 'ambos',
    status: 'ativo', is_booked: true, booked_by_me: false,
  }], new Date('2026-12-26T15:00:00.000Z'));
  assert.equal(summary.by_status.recebido, 1);
  assert.equal(summary.by_urgency_open.urgente ?? 0, 0,
    'urgente concluído não conta como aberto');
  assert.equal(summary.avg_first_response_hours, 6);
  assert.equal(summary.slots_booked_upcoming, 1);
  assert.ok(!JSON.stringify(summary).includes('Titulo'));
  assert.ok(!JSON.stringify(summary).includes('autora'));
});

check('regras declaradas sem promessa clínica nem anonimato falso', () => {
  const rules = naab.NAAB_RULES.join(' ');
  assert.match(rules, /não é anônimo/);
  assert.match(rules, /Capitania, Vice, Gerente e administrador/);
  assert.match(rules, /não substitui atendimento profissional/);
  assert.match(rules, /CalangoGPT/);
  assert.ok(!rules.includes('—'), 'sem travessão');
});

check('aba na barra lateral, rota própria e recorte local', () => {
  const nav = texto('lib/nav.ts');
  assert.match(nav, /slug: 'naab', href: '\/naab', label: 'NAAB'/);
  assert.match(nav, /Núcleo de Apoio e Acolhimento ao Bajeiro/);
  assert.match(texto('app/(app)/naab/page.tsx'), /hubSlug="naab"/);
  const ui = texto('components/modules/naab.tsx');
  assert.match(ui, /naab_create_case/);
  assert.match(ui, /naab_list_slots/);
  assert.match(ui, /ownerRef\.current !== userId/,
    'troca de conta limpa o recorte');
  assert.ok(!ui.includes('addRecord'), 'fora das coleções globais');
});

check('CalangoGPT e exportação geral fora do NAAB', () => {
  for (const file of [
    'lib/cali-base.ts', 'lib/cali-escrita.ts',
    'components/modules/sistema.tsx',
  ]) {
    assert.ok(!/naab/i.test(texto(file)), `${file} sem NAAB`);
  }
  // G1: a única menção permitida é a declaração de área excluída,
  // sem tabela, ferramenta, contexto ou leitura de registro do NAAB.
  const ferramentas = texto('lib/cali-ferramentas.ts');
  assert.match(ferramentas, /NAAB é área excluída do CalangoGPT por desenho/);
  assert.ok(!/naab_cases|naab_slots|naab_create|naab_list/.test(ferramentas),
    'ferramentas sem acesso ao NAAB');
  const servidor = texto('lib/cali-context-server.ts');
  assert.ok(!/naab_cases|naab_slots/.test(servidor),
    'servidor do assistente sem tabela do NAAB');
  assert.ok(!texto('lib/store-tabelas.ts').includes('naab_cases'),
    'NAAB fora das coleções globais do store');
});

check('migration 0055, baseline anexada, versão do esquema no código', () => {
  const mig = texto('supabase/migrations/0055_naab.sql');
  assert.match(mig, /create table if not exists public\.naab_cases/);
  assert.match(mig, /author_id = auth\.uid\(\)\s+or public\.naab_is_rh_leader/);
  assert.match(mig, /revoke all on public\.naab_slots/);
  assert.ok(!/create trigger .*log_audit/i.test(mig),
    'sem auditoria genérica com metadado de quem registrou');
  assert.ok(!/has_permission\('admin\.access'\)/.test(mig),
    'selo não abre o NAAB');
  assert.ok(texto('supabase/baseline/0000_baseline.sql')
    .includes('-- 0055_naab.sql (anexada a baseline)'));
  assert.match(texto('lib/platform-status.ts'),
    /export const SCHEMA_MIGRATION = '0084';/);
});

check('demo fictício marcado e liderança resolvida por vínculo', () => {
  const seed = naab.naabDemoSeed(new Date('2026-12-26T15:00:00.000Z'));
  assert.match(seed.cases[0].title, /\[DEMO\]/);
  assert.match(seed.messages[0].body, /\[DEMO\]/);
  assert.match(texto('lib/store-tabelas.ts'), /export function rhLeaderOf/);
  assert.match(texto('lib/demo-data.ts'), /rh_leader: true/);
});

console.log(`${passed} verificações do NAAB aprovadas.`);
