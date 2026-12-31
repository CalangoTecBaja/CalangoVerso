// Operação Refinamento OR1 e OR2, frente de segurança: exportação sem
// escalação, geração e dono da carga, CSV único com antifórmula e fim
// da carga coletiva de sensíveis. Lógica pura executada de verdade;
// o resto é conferência estática de código e migration, no padrão das
// outras suítes. A prova em Postgres descartável é
// scripts/leitura-sensivel-pg.mjs.
// Uso: npm run test:refinamento-seguranca
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import {
  lerFonteExpandida, prepararModulosPuros,
} from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => lerFonteExpandida(root, rel);
const tmp = mkdtempSync(join(tmpdir(), 'refinamento-seguranca-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './csv'", "from './csv.mjs'")
    .replaceAll("from './birthdays'", "from './birthdays.mjs'")
    .replaceAll("from './hierarquia'", "from './hierarquia.mjs'")
    .replaceAll("from './permissions'", "from './permissions.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/birthdays.ts', 'birthdays.mjs');
await loadTs('lib/permissions.ts', 'permissions.mjs');
await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
const csvLib = await loadTs('lib/csv.ts', 'csv.mjs');
const guardLib = await loadTs('lib/load-guard.ts', 'load-guard.mjs');
const members = await loadTs('lib/members.ts', 'members.mjs');
const perms = await loadTs('lib/permissions.ts', 'permissions.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

// --- CSV único com antifórmula ---------------------------------------------
check('CSV: fórmula em texto é neutralizada (=, +, -, @, tab, CR, espaços)', () => {
  for (const cell of ['=1+1', '+1+1', '-1+1', '@SUM(A1)', '\t=1+1',
    '\r=1+1', '  =1+1', '=HYPERLINK("http://x")']) {
    const out = csvLib.escapeCsvCell(cell);
    assert.ok(out.startsWith("'") || out.startsWith('"\''),
      `célula não neutralizada: ${JSON.stringify(cell)} -> ${out}`);
  }
});

check('CSV: número de verdade não vira fórmula, nem negativo', () => {
  assert.equal(csvLib.escapeCsvCell(-5), '-5');
  assert.equal(csvLib.escapeCsvCell(0), '0');
  assert.equal(csvLib.escapeCsvCell(12.5), '12.5');
  assert.equal(csvLib.escapeCsvCell(null), '');
  assert.equal(csvLib.escapeCsvCell(undefined), '');
});

check('CSV: aspas, separador, quebra de linha CRLF e leitura de volta', () => {
  const text = csvLib.toCsv(['nome', 'obs'], [
    ['Ana; Maria', 'disse "oi"'],
    ['=perigoso', 'linha1\nlinha2'],
    ['simples', 'sem aspas'],
  ]);
  assert.ok(text.includes('\r\n'), 'quebra de linha CRLF');
  assert.ok(text.includes('"Ana; Maria"'), 'separador entre aspas');
  assert.ok(text.includes('"disse ""oi"""'), 'aspas duplicadas');
  assert.ok(text.includes("'=perigoso"), 'antifórmula no arquivo');
  const rows = csvLib.parseCsv(`${csvLib.CSV_BOM}${text}`);
  assert.deepEqual(rows[0], ['nome', 'obs']);
  assert.deepEqual(rows[1], ['Ana; Maria', 'disse "oi"']);
  assert.equal(rows[3][0], 'simples');
});

check('CSV: as quatro exportações usam lib/csv.ts, sem implementação local', () => {
  for (const file of [
    'components/modules/recursos.tsx',
    'components/modules/sistema.tsx',
    'components/modules/mapa-dependencias.tsx',
    'lib/graph.ts',
    'lib/members.ts',
  ]) {
    assert.ok(read(file).includes("from '@/lib/csv'")
      || read(file).includes("from './csv'"), `${file} fora do CSV único`);
  }
  for (const file of [
    'components/modules/recursos.tsx',
    'components/modules/sistema.tsx',
    'lib/graph.ts',
  ]) {
    assert.ok(!read(file).includes("replaceAll('\"', '\"\"')"),
      `${file} ainda escapa CSV na mão`);
  }
});

// --- Exportação sem escalação ----------------------------------------------
check('exportação: sensível recalculado pelo escopo atual', () => {
  const { canExportSensitiveForScope } = members;
  // Vice, Orientador e Gerente: sem a permissão, ficha própria sim,
  // qualquer escopo de terceiros não, mesmo abrindo pela ficha.
  for (const scope of ['geral', 'subsistema', 'ativos', 'competicao', 'selecionados']) {
    assert.equal(canExportSensitiveForScope({
      hasExportSensitivePermission: false, scope,
      memberId: 'eu', currentUserId: 'eu',
    }), false, `escopo ${scope} liberou sensível`);
  }
  assert.equal(canExportSensitiveForScope({
    hasExportSensitivePermission: false, scope: 'ficha',
    memberId: 'eu', currentUserId: 'eu',
  }), true);
  assert.equal(canExportSensitiveForScope({
    hasExportSensitivePermission: false, scope: 'ficha',
    memberId: 'outra', currentUserId: 'eu',
  }), false);
  // Capitania: todos os escopos.
  assert.equal(canExportSensitiveForScope({
    hasExportSensitivePermission: true, scope: 'geral',
    memberId: undefined, currentUserId: 'cap',
  }), true);
});

check('exportação: matriz vigente, sensível só Capitania e Vice exporta institucional', () => {
  const { ROLE_PERMISSIONS } = perms;
  assert.ok(ROLE_PERMISSIONS.capitania
    .includes('members.export_sensitive_data'));
  for (const role of ['vice-capitania', 'gerente', 'lider_subsistema',
    'membro', 'trainee', 'orientador']) {
    assert.ok(!ROLE_PERMISSIONS[role]
      .includes('members.export_sensitive_data'), `${role} exporta sensível`);
  }
  assert.ok(ROLE_PERMISSIONS['vice-capitania'].includes('members.manage'));
  assert.ok(!ROLE_PERMISSIONS.gerente.includes('members.manage'));
});

check('exportação: modal trava seletor na ficha própria e usa o escopo atual', () => {
  const membros = read('components/modules/membros.tsx');
  assert.ok(membros.includes('ownFichaOpening'));
  assert.ok(membros.includes('disabled={ownFichaOpening}'));
  assert.ok(membros.includes('canExportSensitiveForScope({'));
  assert.ok(!membros.includes(
    "|| (initialScope === 'ficha' && currentUser?.id === memberId)"));
  assert.ok(membros.includes('sensitiveExport: false'));
  assert.ok(membros.includes('loadMembersSensitiveForExport('));
});

check('exportação: e-mail de login vem da leitura auditada, não do diretório', () => {
  const member = {
    id: 'm1', full_name: 'Pessoa', email: '', roles: ['membro'],
    subsystem_ids: [], status: 'ativo', created_at: '2026-01-01',
  };
  const { csv } = members.buildExport([member],
    ['nome_completo', 'email_autenticacao'], {
      subsystems: [], seasons: [],
      personalOf: () => undefined, healthOf: () => undefined,
      emergencyOf: () => [], completenessOf: () => 'completo',
      canExportSensitive: true,
      loginEmailOf: () => 'pessoa@exemplo.com',
    });
  assert.ok(csv.includes('pessoa@exemplo.com'));
});

// --- Geração e dono da carga -------------------------------------------------
check('carga: geração descarta resposta obsoleta e troca de conta', () => {
  const guard = new guardLib.LoadGuard();
  const first = guard.begin(null);
  assert.equal(guard.claimOwner(first, 'conta-a'), true);
  assert.equal(guard.isCurrent(first), true);
  const second = guard.begin(null);
  assert.equal(guard.isCurrent(first), false, 'carga antiga continua válida');
  assert.equal(guard.claimOwner(first, 'conta-a'), false);
  assert.equal(guard.claimOwner(second, 'conta-b'), true);
  assert.equal(guard.isCurrent(second), true);
  guard.invalidate();
  assert.equal(guard.isCurrent(second), false, 'logout não venceu a carga');
  assert.equal(guard.currentOwner, null);
});

check('carga: token de sessão não invalida leitura irmã da mesma conta', () => {
  const guard = new guardLib.LoadGuard();
  guard.begin('conta-a');
  const tabA = guard.tokenFor('conta-a');
  const tabB = guard.tokenFor('conta-a');
  assert.equal(guard.isCurrent(tabA), true);
  assert.equal(guard.isCurrent(tabB), true);
  guard.begin('conta-b');
  assert.equal(guard.isCurrent(tabA), false);
});

check('store: loadSupabase com geração, dono e limpeza síncrona de sessão', () => {
  const store = read('lib/store.tsx');
  assert.ok(store.includes('loadGuardRef.current.begin(null)'));
  assert.ok(store.includes('claimOwner(token, uidAuth)'));
  assert.ok(store.includes('clearSessionState()'));
  assert.ok(store.includes('sessionGuardRef.current.tokenFor(me)'));
  const signOut = store.slice(store.indexOf('const signOut'));
  assert.ok(signOut.indexOf('clearSessionState()')
    < signOut.indexOf('auth.signOut()'),
  'limpeza precisa vir antes da rede no logout');
});

// --- Fim da carga coletiva ---------------------------------------------------
check('sensível: nenhuma carga coletiva ao abrir Equipe', () => {
  const membros = read('components/modules/membros.tsx');
  const perfil = read('components/modules/membro-perfil.tsx');
  const store = read('lib/store.tsx');
  for (const [name, text] of [['membros', membros], ['perfil', perfil], ['store', store]]) {
    assert.ok(!text.includes('loadSensitiveCollections'),
      `${name} ainda usa a carga coletiva antiga`);
  }
  assert.ok(!membros.includes('sensitiveLoadedFor'));
  assert.ok(store.includes("get_members_sensitive_for_export"));
  assert.ok(store.includes('get_member_sensitive'));
  // Terceiro não entra no estado global: leitura por alvo devolve
  // objeto local, sem applyData no caminho.
  const fn = store.slice(store.indexOf('const loadMemberSensitive'),
    store.indexOf('const loadMembersSensitiveForExport'));
  assert.ok(!fn.includes('applyData'));
});

check('diretório: sem e-mail de login no estado global de terceiro', () => {
  const store = read('lib/store.tsx');
  assert.ok(store.includes("fetchDirectory('member_directory')"));
  assert.ok(store.includes("email: p.id === input.uid ? input.authEmail : ''"));
  assert.ok(!store.includes("from('profiles').select('*')"));
});

// --- Migration 0048 ----------------------------------------------------------
check('0048: revoga select direto e mantém escrita com auditoria', () => {
  const sql = read('supabase/migrations/0048_leitura_sensivel_auditada.sql');
  for (const table of ['member_personal_data', 'member_health_data',
    'member_emergency_contacts']) {
    assert.ok(sql.includes(
      `revoke select on public.${table} from authenticated, anon;`), table);
    assert.ok(sql.includes(
      `grant select (id, member_id) on public.${table} to authenticated;`), table);
  }
  assert.ok(sql.includes('create or replace view public.member_directory'));
  assert.ok(sql.includes('revoke select on public.profiles from authenticated, anon;'));
  assert.ok(sql.includes('get_members_sensitive_for_export'));
  assert.ok(sql.includes('check_member_import_duplicates'));
  assert.ok(sql.includes('nullify_legacy_sponsor_columns'));
  assert.ok(sql.includes('[exportacao_institucional]'));
  assert.ok(sql.includes('[exportacao_sensivel]'));
  // Gerente: decisão pendente registrada, sem mudança de recorte.
  assert.ok(sql.includes('decisao de Marcelo, ainda pendente'));
  // Sem drop de tabela nem de coluna sensível.
  assert.ok(!/drop table/i.test(sql));
  assert.ok(!/drop column/i.test(sql));
});

check('0048: baseline anexada e versão do esquema no código', () => {
  const baseline = read('supabase/baseline/0000_baseline.sql');
  assert.ok(baseline.includes(
    '0048_leitura_sensivel_auditada.sql (anexada a baseline)'));
  assert.ok(read('lib/platform-status.ts')
    .includes("SCHEMA_MIGRATION = '0083'"));
  assert.ok(read('docs/migrations.md').includes('0048'));
});

console.log(`\n${passed} verificações do refinamento de segurança passaram.`);
