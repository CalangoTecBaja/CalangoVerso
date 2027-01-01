// Executor de suítes da CI por partição, com descoberta automática.
//
// Uso: node scripts/rodar-suites-ci.mjs principal|postgres [--list]
// As suítes vêm do package.json (scripts/suites-ci.mjs), na ordem em
// que estão declaradas lá. Cada uma roda como `npm run <suíte>`, com
// a saída agrupada no GitHub Actions, e a primeira falha para a
// partição com o código de saída dela, sem máscara. É este executor
// que o ci.yml chama, então suíte nova não pede passo novo no
// workflow nem colagem manual.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { suitesDaParticao } from './suites-ci.mjs';

const root = new URL('..', import.meta.url).pathname;
const [particao, ...opcoes] = process.argv.slice(2);
const listar = opcoes.includes('--list');
if (!['principal', 'postgres'].includes(particao) ||
    opcoes.some((opcao) => opcao !== '--list')) {
  console.error(
    'Uso: node scripts/rodar-suites-ci.mjs principal|postgres [--list]');
  process.exit(2);
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
let suites;
try {
  suites = suitesDaParticao(pkg, particao);
} catch (erro) {
  console.error(erro.message);
  process.exit(2);
}
if (suites.length === 0) {
  console.error(`nenhuma suíte na partição ${particao}`);
  process.exit(2);
}

if (listar) {
  console.log(suites.join('\n'));
  process.exit(0);
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const agrupar = process.env.GITHUB_ACTIONS === 'true';
console.log(
  `Partição ${particao}: ${suites.length} suítes descobertas do package.json.`);
for (const [indice, suite] of suites.entries()) {
  if (agrupar) console.log(`::group::${suite}`);
  console.log(`\n[${indice + 1}/${suites.length}] npm run ${suite}`);
  const resultado = spawnSync(npm, ['run', suite], {
    cwd: root,
    stdio: 'inherit',
  });
  if (agrupar) console.log('::endgroup::');
  if (resultado.error) {
    console.error(`falha ao executar ${suite}: ${resultado.error.message}`);
    process.exit(1);
  }
  if (resultado.status !== 0) {
    console.error(
      `\nSuíte ${suite} falhou (código ${resultado.status ?? 'sinal'}). ` +
      `${indice} de ${suites.length} suítes da partição ${particao} ` +
      'tinham passado antes dela.');
    process.exit(resultado.status ?? 1);
  }
}
console.log(
  `\nPartição ${particao}: ${suites.length} suítes aprovadas.`);
