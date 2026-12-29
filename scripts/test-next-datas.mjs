// OR1: destino interno seguro pós-login (lib/safe-next.ts) e datas
// civis em America/Bahia (lib/format.ts). Sem navegador e sem Supabase.
// Uso: npm run test:next-datas
// Esta suíte é nova: precisa entrar no ci.yml pela interface web do
// GitHub (a integração de publicação não empurra .github/workflows).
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
const tmp = mkdtempSync(join(tmpdir(), 'next-datas-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

const { safeInternalNext, SAFE_NEXT_FALLBACK } = await loadTs(
  'lib/safe-next.ts', 'safe-next.mjs');
const fmt = await loadTs('lib/format.ts', 'format.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

// --- next: destino interno preservado -----------------------------------
check('link profundo interno com query e fragmento é preservado', () => {
  assert.equal(
    safeInternalNext('/equipe?aba=membros&busca=ana#topo'),
    '/equipe?aba=membros&busca=ana#topo');
  assert.equal(safeInternalNext('/projetos/abc?aba=tarefas'),
    '/projetos/abc?aba=tarefas');
  assert.equal(safeInternalNext('/inicio?aba=dashboard'),
    '/inicio?aba=dashboard');
});

check('destino externo ou ambíguo cai na rota segura', () => {
  const externos = [
    'https://exemplo.com/equipe',
    'http://exemplo.com',
    '//exemplo.com/equipe',
    '///exemplo.com',
    '/\\exemplo.com',
    '\\\\exemplo.com',
    'javascript:alert(1)',
    'data:text/html,oi',
    'equipe?aba=membros',
    '/%2fexemplo.com',
    '/%5cexemplo.com',
    '/equipe%2f..%2flogin',
    '/equipe com espaco',
    '/equipe\nhttps://exemplo.com',
    ' /equipe',
    '',
    null,
    undefined,
  ];
  for (const valor of externos) {
    assert.equal(safeInternalNext(valor), SAFE_NEXT_FALLBACK,
      `deveria cair no seguro: ${JSON.stringify(valor)}`);
  }
});

check('telas públicas de entrada e raiz não viram destino pós-login', () => {
  for (const valor of ['/', '/login', '/login?next=/equipe', '/cadastro',
    '/recuperar-senha', '/auth/callback?code=abc']) {
    assert.equal(safeInternalNext(valor), SAFE_NEXT_FALLBACK, valor);
  }
});

check('middleware, login, callback e casca usam o validador único', () => {
  const read = (rel) => lerFonteExpandida(root, rel);
  assert.match(read('middleware.ts'), /safeInternalNext\(/);
  assert.match(read('middleware.ts'), /request\.nextUrl\.search/);
  assert.match(read('app/login/page.tsx'), /safeInternalNext\(searchParams\.get\('next'\)\)/);
  assert.match(read('app/auth/callback/route.ts'),
    /safeInternalNext\(searchParams\.get\('next'\)\)/);
  assert.match(read('components/shell.tsx'), /safeInternalNext\(/);
});

// --- datas civis ---------------------------------------------------------
check('fmtDate de data pura não desloca um dia na Bahia', () => {
  assert.equal(fmt.fmtDate('2026-12-26'), '26/12/2026');
  assert.equal(fmt.fmtDate('2026-01-01'), '01/01/2026');
  assert.equal(fmt.fmtDate(null), 'não informada');
  assert.equal(fmt.fmtDate('2026-02-30'), 'não informada');
  assert.equal(fmt.fmtDate('não-é-data'), 'não informada');
});

check('timestamp noturno é lido no dia civil da Bahia', () => {
  // 23h59 de 26/12 na Bahia já é 27/12 em UTC.
  assert.equal(fmt.civilDateOf('2026-12-27T02:59:00.000Z'), '2026-12-26');
  assert.equal(fmt.civilTimeOf('2026-12-27T02:59:00.000Z'), '23:59');
  assert.equal(fmt.fmtDate('2026-12-27T02:59:00.000Z'), '26/12/2026');
  assert.equal(fmt.fmtDateTime('2026-12-27T02:59:00.000Z'), '26/12/26, 23:59');
  assert.equal(fmt.fmtDateTime('2026-12-26'), '26/12/2026');
});

check('data e hora civil recusam datas e horas impossíveis de forma consistente', () => {
  for (const value of ['2026-02-30', '2026-02-30T10:00', '2026-12-29T24:00',
    '2026-12-29T10:60', '2026-12-29T10:20:60', '2026-12-29T24:00:00Z']) {
    assert.equal(fmt.civilDateOf(value), null, value);
    assert.equal(fmt.civilTimeOf(value), null, value);
    assert.equal(fmt.fmtDateTime(value), 'não informada', value);
  }
  assert.equal(fmt.civilTimeOf('2028-02-29T23:59:59'), '23:59');
  assert.equal(fmt.civilDateOf('2028-02-29T23:59:59'), '2028-02-29');
  assert.equal(fmt.civilTimeOf('2026-12-29T12:00:00-03:00'), '12:00');
});

check('editar tarefa ou lembrete não empurra o vencimento um dia', () => {
  // Ida e volta do formulário: dia civil + hora de parede da Bahia
  // viram instante, e o instante volta para o mesmo dia e hora.
  for (const [dia, hora] of [
    ['2026-12-26', '23:59'],
    ['2026-12-26', '21:30'],
    ['2026-12-26', '09:00'],
    ['2026-01-01', '00:30'],
    ['2026-06-15', '18:00'],
  ]) {
    const iso = fmt.civilDateTimeToIso(dia, hora);
    assert.ok(iso, `${dia} ${hora}`);
    assert.equal(fmt.civilDateOf(iso), dia, `${dia} ${hora} -> ${iso}`);
    assert.equal(fmt.civilTimeOf(iso), hora, `${dia} ${hora} -> ${iso}`);
    // Segundo salvamento sem mexer: estável, sem andar mais um dia.
    const iso2 = fmt.civilDateTimeToIso(fmt.civilDateOf(iso), fmt.civilTimeOf(iso));
    assert.equal(iso2, iso);
  }
  assert.equal(fmt.civilDateTimeToIso('2026-12-26', '23:59'),
    '2026-12-27T02:59:00.000Z');
  assert.equal(fmt.civilDateTimeToIso('2026-02-30', '10:00'), null);
  assert.equal(fmt.civilDateTimeToIso('26/12/2026', '10:00'), null);
});

check('meta do mês usa o mês civil da Bahia, não o mês UTC', () => {
  // 31/12 às 22h na Bahia já é 01/01 em UTC: a meta continua dezembro.
  const virada = new Date('2027-01-01T01:00:00.000Z');
  assert.equal(fmt.civilToday(virada), '2026-12-31');
  assert.equal(fmt.civilMonthStart(virada), '2026-12-01');
  const depois = new Date('2027-01-01T04:00:00.000Z');
  assert.equal(fmt.civilMonthStart(depois), '2027-01-01');
});

check('daysUntil conta dias civis da Bahia', () => {
  const noite = new Date('2026-12-27T02:30:00.000Z'); // 26/12 23h30 Bahia
  assert.equal(fmt.daysUntil('2026-12-26', noite), 0);
  assert.equal(fmt.daysUntil('2026-12-27', noite), 1);
  assert.equal(fmt.daysUntil('2026-12-25', noite), -1);
  assert.equal(fmt.daysUntil(null), null);
});

console.log(`\n${passed} verificações de next e datas civis passaram.`);
