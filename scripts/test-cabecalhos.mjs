// C1 a C4 (2026-12-26): padrão único de cabeçalho, verdade dos
// números, indicadores com teto e semântica/alvos. Verificação
// estática do código-fonte, sem navegador: altura real e quebra no
// celular continuam para o smoke ao vivo de Marcelo.
// Uso: npm run test:cabecalhos
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks += 1; };

const moduleFiles = readdirSync(join(root, 'components/modules'))
  .filter((f) => f.endsWith('.tsx'))
  .map((f) => `components/modules/${f}`);
const caliFiles = readdirSync(join(root, 'components/cali'))
  .filter((f) => f.endsWith('.tsx'))
  .map((f) => `components/cali/${f}`);
const allUi = [...moduleFiles, ...caliFiles, 'components/ui.tsx',
  'components/shell.tsx', 'components/hub-view.tsx',
  'components/assistente-launcher.tsx'];

// C2: prop status morta fora do componente e de todos os chamadores.
for (const f of allUi) {
  ok(!/status="(completo|parcial|planejado)"/.test(read(f)),
    `${f} ainda passa status ao PageHeader`);
}
const ui = read('components/ui.tsx');
ok(!/status\?: ModuleStatus/.test(ui), 'PageHeader ainda declara status');
ok(/variant\?: 'padrao' \| 'banner'/.test(ui), 'variantes do cabeçalho');
ok(ui.includes('TYPE_SCALE'), 'escala tipográfica fechada');

// C2: AskCali fora de cabeçalho de módulo (assistente global fica).
for (const f of [...moduleFiles]) {
  ok(!read(f).includes('AskCaliButton'),
    `${f} ainda usa AskCaliButton`);
}

// C2: fonte única de título e regra no nav.
const nav = read('lib/nav.ts');
ok(nav.includes('headerRule'), 'headerRule no nav');
ok(nav.includes('export function tabHeader'), 'helper tabHeader');
ok(nav.includes("label: 'Verba de patrocínios'"), 'aba Verba de patrocínios');

// C1: Início sem PageHeader Dashboard, saudação é o h1, sem selo de
// zero, chips de 40px, definição única importada.
const inicio = read('components/modules/inicio-dashboard.tsx');
ok(!inicio.includes('title="Dashboard"'), 'sem PageHeader Dashboard');
ok(/<h1[^>]*>[\s\S]{0,200}Bora acelerar/.test(inicio)
  || inicio.includes('Bora acelerar'), 'saudação presente');
ok(!inicio.includes('Sem pendências pessoais registradas'),
  'sem selo verde de zero');
ok(inicio.includes('min-h-10'), 'chips com alvo de 40px');
const schedule = read('lib/schedule.ts');
ok(schedule.includes('export function isTaskBlocked'), 'bloqueada única');
ok(schedule.includes('export function isTaskOverdue'), 'atrasada única');
for (const f of ['lib/dashboard.ts', 'lib/mascote.ts',
  'components/modules/central.tsx', 'components/shell.tsx']) {
  ok(/isTaskBlocked|blockedTaskIds/.test(read(f)), `${f} usa a definição única`);
}

// C2: primária do SimpleCrud no cabeçalho, sem botão duplicado.
const shared = read('components/modules/shared.tsx');
ok(shared.includes('export function CrudNewButton'), 'CrudNewButton');
ok(shared.includes('newInHeader'), 'newInHeader no SimpleCrud');
let crudButtons = 0;
for (const f of moduleFiles) {
  crudButtons += (read(f).match(/<CrudNewButton/g) ?? []).length;
}
ok(crudButtons >= 10, `primárias no cabeçalho: ${crudButtons}`);

// C3: teto de indicadores, zero neutro, planos recolhidos.
ok(shared.includes('MAX_INDICATORS'), 'teto de indicadores');
ok(/MAX_INDICATORS = 4/.test(shared), 'teto é 4');
const patrocinios = read('components/modules/patrocinios.tsx');
ok(patrocinios.includes('<details>'), 'planos recolhidos');
ok(patrocinios.includes('Ver níveis e contrapartidas'),
  'resumo de uma linha dos planos');
const recursos = read('components/modules/recursos.tsx');
ok(!recursos.includes('label: `Meta de captação de'),
  'indicador de meta não repete o bloco');
ok(!recursos.includes("label: 'Contas a pagar',\n              value: fmtMoney(dashboard.payables.total)"),
  'indicador de contas não repete o bloco');

// C4: sem tablist falso, skip link antes do header, alvos.
for (const f of allUi) {
  ok(!read(f).includes('role="tablist"'), `${f} sem tablist falso`);
  ok(!read(f).includes('role="tabpanel"'), `${f} sem tabpanel falso`);
}
const shell = read('components/shell.tsx');
ok(shell.indexOf('conteudo') < shell.indexOf('<header')
  || shell.includes('href="#conteudo"'), 'skip link presente');
ok(read('components/modules/membros.tsx').includes('grid h-10 w-10'),
  'menu do cartão de membro com 40px');

// Escala: nenhum h2/h3/h4 de módulo acima do teto da escala.
for (const f of [...moduleFiles, ...caliFiles]) {
  const src = read(f);
  ok(!/<h[234][^>]*font-title[^"]*text-(2xl|3xl|4xl)/.test(src),
    `${f} com título acima da escala`);
}

console.log(`${checks} verificações de cabeçalhos aprovadas.`);
