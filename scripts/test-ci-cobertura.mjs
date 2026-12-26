// Guarda de cobertura da CI (OR5): todo script test:*/audit:* do
// package.json roda em .github/workflows/ci.yml, uma vez, em passo
// nomeado e sem máscara de erro. Script novo fora da CI falha aqui,
// em vez de virar suíte esquecida (foi assim que seis suítes ficaram
// fora, incluindo segurança do refinamento).
//
// Allowlist: só para script que exige Postgres ou ambiente que a CI
// não tem, com a justificativa escrita ao lado. Hoje ela é vazia de
// propósito: as provas *-pg.mjs rodam no job de Postgres descartável
// (PGlite instalado só no job), então nenhuma suíte precisa ficar de
// fora. Entrada na allowlist sem justificativa também falha.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');

// nome -> justificativa (exige Postgres/env indisponível na CI)
const ALLOWLIST = {};

const suites = Object.keys(pkg.scripts)
  .filter((n) => n.startsWith('test:') || n.startsWith('audit:'))
  .sort();
assert.ok(suites.length > 0, 'nenhum script test:/audit: no package.json');

// Ocorrências reais de execução na CI. Comentário citando o nome não
// conta: só linha de comando `run: npm run <nome>` (com ou sem passo
// nomeado na linha anterior).
const execucoes = new Map();
for (const linha of ci.split('\n')) {
  if (linha.trim().startsWith('#')) continue;
  for (const m of linha.matchAll(/npm run ([\w:-]+)/g)) {
    execucoes.set(m[1], (execucoes.get(m[1]) ?? 0) + 1);
    if ((m[1].startsWith('test:') || m[1].startsWith('audit:')) &&
        /\|\|/.test(linha)) {
      assert.fail(
        `ci.yml mascara erro de ${m[1]} com ||: ${linha.trim()}`);
    }
  }
}

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

check('toda suíte test:/audit: roda na CI ou está na allowlist justificada', () => {
  const fora = suites.filter((n) => !execucoes.has(n) && !(n in ALLOWLIST));
  assert.deepEqual(fora, [],
    `suítes fora do ci.yml: ${fora.join(', ')}. ` +
    'Adicione o passo nomeado na CI (ou, só se exigir Postgres/env ' +
    'indisponível, entrada justificada na ALLOWLIST deste arquivo).');
  for (const [nome, justificativa] of Object.entries(ALLOWLIST)) {
    assert.ok(suites.includes(nome),
      `allowlist cita ${nome}, que não existe no package.json`);
    assert.ok(typeof justificativa === 'string' && justificativa.trim().length >= 20,
      `allowlist de ${nome} sem justificativa escrita`);
    assert.ok(!execucoes.has(nome),
      `${nome} está na allowlist mas roda na CI: remova da allowlist`);
  }
});

check('nenhuma suíte roda duas vezes nem a CI chama script inexistente', () => {
  for (const [nome, vezes] of execucoes) {
    assert.ok(nome in pkg.scripts,
      `ci.yml chama npm run ${nome}, ausente do package.json`);
    if (nome.startsWith('test:') || nome.startsWith('audit:')) {
      assert.equal(vezes, 1, `${nome} roda ${vezes} vezes no ci.yml`);
    }
  }
});

check('todo passo de suíte é nomeado e sem continue-on-error', () => {
  // Blocos de passo: linhas a partir de "- name:"/"- run:"/"- uses:"
  // até o próximo passo. Suíte em passo sem nome esconde a frente que
  // falhou; continue-on-error transforma falha em enfeite.
  const linhas = ci.split('\n');
  const inicios = [];
  linhas.forEach((linha, i) => {
    if (/^\s*- (name|run|uses):/.test(linha)) inicios.push(i);
  });
  inicios.forEach((inicio, k) => {
    const fim = k + 1 < inicios.length ? inicios[k + 1] : linhas.length;
    const bloco = linhas.slice(inicio, fim).join('\n');
    const suite = bloco.match(/npm run ((?:test|audit):[\w-]+)/);
    if (!suite) return;
    assert.match(linhas[inicio], /^\s*- name:/,
      `passo de ${suite[1]} sem name: no ci.yml`);
    assert.doesNotMatch(bloco, /continue-on-error:\s*true/,
      `passo de ${suite[1]} com continue-on-error mascara a falha`);
  });
});

check('job de Postgres descartável instala PGlite pinado fora das deps', () => {
  assert.match(ci, /npm install --no-save[^\n]*@electric-sql\/pglite@\d+\.\d+\.\d+/,
    'ci.yml sem instalação pinada do PGlite só no job (--no-save)');
  assert.ok(!('@electric-sql/pglite' in (pkg.dependencies ?? {})) &&
            !('@electric-sql/pglite' in (pkg.devDependencies ?? {})),
    'PGlite entrou nas dependências do projeto; ele é só da CI/homologação');
});

console.log(`\n${passed} verificações de cobertura da CI aprovadas ` +
  `(${suites.length} suítes, allowlist com ${Object.keys(ALLOWLIST).length}).`);
