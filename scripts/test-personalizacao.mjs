// Personalização do Início depois da I4: ordem e visibilidade dos
// blocos, migração da preferência antiga (ids antigos e visão padrão
// virando a configuração atual, visões nomeadas aposentadas),
// densidade só em Configurações, padrão de chaves de preferência e
// guardas estáticas de contraste/densidade. Sem navegador e sem
// Supabase. Uso: npm run test:personalizacao
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import {
  lerFonteExpandida, prepararModulosPuros,
} from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'personalizacao-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replaceAll("from './schedule'", "from './schedule.mjs'")
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './preferences'", "from './preferences.mjs'")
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
const schedule = await loadTs('lib/schedule.ts', 'schedule.mjs');
const prefs = await loadTs('lib/preferences.ts', 'preferences.mjs');
await loadTs('lib/birthdays.ts', 'birthdays.mjs');
await loadTs('lib/permissions.ts', 'permissions.mjs');
await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
const dash = await loadTs('lib/dashboard.ts', 'dashboard.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const read = (rel) => lerFonteExpandida(root, rel);

// --- Padrão de chaves (sidebar/dashboard/densidade/tema) -------------------

check('chaves seguem calangoverso-<área>-v1[:usuário]; pessoais por usuário', () => {
  const pattern = /^calangoverso-[a-z]+-v1(:.+)?$/;
  for (const key of [
    prefs.themeStorageKey(), prefs.densityStorageKey(),
    prefs.shellStorageKey('u1'), prefs.dashboardStorageKey('u1'),
    dash.prefsStorageKey('u1'),
  ]) assert.match(key, pattern, key);
  // Tema/densidade são do dispositivo; dashboard/sidebar, por usuário.
  assert.equal(prefs.themeStorageKey(), 'calangoverso-theme-v1');
  assert.equal(prefs.densityStorageKey(), 'calangoverso-density-v1');
  assert.equal(prefs.shellStorageKey('u1'), 'calangoverso-shell-v1:u1');
  assert.notEqual(prefs.shellStorageKey('u1'), prefs.shellStorageKey('u2'));
  assert.equal(dash.prefsStorageKey('u1'), prefs.dashboardStorageKey('u1'));
  // Legadas só para migração (leitura), nunca padrão novo.
  assert.equal(prefs.legacyThemeStorageKey(), 'calangoverso-theme');
  assert.equal(prefs.legacyShellStorageKey(), 'calangoverso-shell-v1');
});

check('tema/densidade: parse com padrão seguro', () => {
  assert.equal(prefs.parseTheme('light'), 'light');
  assert.equal(prefs.parseTheme('dark'), 'dark');
  assert.equal(prefs.parseTheme(null), 'dark');
  assert.equal(prefs.parseTheme('lixo'), 'dark');
  assert.equal(prefs.parseDensity('confortavel'), 'confortavel');
  assert.equal(prefs.parseDensity('compacta'), 'compacta');
  assert.equal(prefs.parseDensity(null), 'compacta');
  assert.equal(prefs.parseDensity('enorme'), 'compacta');
  assert.equal(prefs.densityClass('confortavel'), 'density-confortavel');
  assert.equal(prefs.densityClass('compacta'), 'density-compacta');
});

// --- Migração da preferência antiga (visões aposentadas na I4) --------------

const ALL = [...dash.DASHBOARD_WIDGETS];
const SEM_FINANCEIRO = ALL.filter((id) => id !== 'financeiro');

check('migração: ordem e ocultos antigos migram com ids novos', () => {
  const migrated = dash.parsePrefs(JSON.stringify({
    order: ['agenda', 'indicadores', 'marco', 'radar', 'aniversarios', 'financeiro'],
    hidden: ['indicadores', 'financeiro'],
  }), ALL);
  assert.deepEqual(migrated.order,
    ['agenda', 'precisa', 'carro', 'radar', 'aniversarios', 'financeiro']);
  assert.deepEqual(migrated.hidden, ['precisa', 'financeiro']);
  assert.ok(!dash.visibleWidgets(migrated).includes('precisa'));
});

check('migração: visão padrão vira a configuração atual', () => {
  const migrated = dash.parsePrefs(JSON.stringify({
    current: { order: ['precisa', 'carro', 'radar', 'agenda', 'aniversarios', 'financeiro'], hidden: ['financeiro'] },
    views: [
      {
        id: 'v1', name: 'Dia de competição',
        prefs: {
          order: ['marco', 'agenda', 'indicadores', 'radar', 'aniversarios'],
          hidden: ['radar'],
        },
      },
      {
        id: 'v2', name: 'Outra',
        prefs: { order: ['indicadores'], hidden: [] },
      },
    ],
    defaultViewId: 'v1',
    activeViewId: 'v2',
  }), ALL);
  // Ordem da visão padrão, ids migrados; Financeiro, que ela não
  // conhecia, entra oculto no fim em vez de aparecer de surpresa.
  assert.deepEqual(migrated.order,
    ['carro', 'agenda', 'precisa', 'radar', 'aniversarios', 'financeiro']);
  assert.deepEqual(migrated.hidden, ['radar', 'financeiro']);
});

check('migração: sem visão padrão, vale a última configuração usada', () => {
  const migrated = dash.parsePrefs(JSON.stringify({
    current: { order: ['radar', 'precisa', 'carro', 'agenda', 'aniversarios', 'financeiro'], hidden: ['agenda'] },
    views: [{
      id: 'v1', name: 'Guardada',
      prefs: { order: ['agenda'], hidden: [] },
    }],
    defaultViewId: null,
    activeViewId: 'v1',
  }), ALL);
  assert.equal(migrated.order[0], 'radar');
  assert.deepEqual(migrated.hidden, ['agenda']);
});

check('migração: visão padrão sem permissão hoje não entrega o bloco', () => {
  const migrated = dash.parsePrefs(JSON.stringify({
    current: { order: ALL, hidden: [] },
    views: [{
      id: 'v1', name: 'Gestão',
      prefs: {
        order: ['financeiro', 'indicadores', 'marco', 'radar', 'agenda', 'aniversarios'],
        hidden: [],
      },
    }],
    defaultViewId: 'v1',
    activeViewId: null,
  }), SEM_FINANCEIRO);
  assert.ok(!migrated.order.includes('financeiro'));
  assert.deepEqual(migrated.order,
    ['precisa', 'carro', 'radar', 'agenda', 'aniversarios']);
  assert.deepEqual(migrated.hidden, []);
});

check('migração: registro quebrado ou vazio cai no preset', () => {
  assert.deepEqual(dash.parsePrefs('{quebrado', ALL), dash.defaultPrefs(ALL));
  assert.deepEqual(dash.parsePrefs(null, ALL), dash.defaultPrefs(ALL));
  assert.deepEqual(dash.parsePrefs('42', ALL), dash.defaultPrefs(ALL));
  // Visão padrão apontando para id que não existe: vale o current.
  const orphan = dash.parsePrefs(JSON.stringify({
    current: { order: ['agenda', 'precisa', 'carro', 'radar', 'aniversarios', 'financeiro'], hidden: [] },
    views: [],
    defaultViewId: 'sumiu',
    activeViewId: null,
  }), ALL);
  assert.equal(orphan.order[0], 'agenda');
});

check('visões nomeadas aposentadas: API fora da lib e da tela', () => {
  for (const gone of [
    'createView', 'applyView', 'renameView', 'deleteView', 'setDefaultView',
    'viewSummary', 'isActiveViewModified', 'emptyDashboardState',
    'parseDashboardState', 'resolveInitialState', 'MAX_DASHBOARD_VIEWS',
  ]) assert.equal(dash[gone], undefined, gone);
});

// --- Contraste calculado + texto sobre cor de subsistema --------------------

function ratio(a, b) {
  const lum = (hex) => [0, 2, 4]
    .map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

check('pares corrigidos passam AA; os antigos falhavam', () => {
  const pass = [
    ['neutral-600/branco', '#525252', '#FFFFFF'],
    ['neutral-600/fundo #F5F5F5', '#525252', '#F5F5F5'],
    ['neutral-400/carbon-850', '#A3A3A3', '#171717'],
    ['branco/emerald-700', '#FFFFFF', '#047857'],
    ['branco/red-600 e hover red-700', '#FFFFFF', '#B91C1C'],
    ['red-700/branco (alerta)', '#B91C1C', '#FFFFFF'],
    ['emerald-700/branco', '#047857', '#FFFFFF'],
    ['amber-700/branco', '#B45309', '#FFFFFF'],
    ['yellow-700/branco (contorno seleção CAD)', '#A16207', '#FFFFFF'],
  ];
  for (const [name, fg, bg] of pass) {
    assert.ok(ratio(fg, bg) >= 4.5, `${name}: ${ratio(fg, bg).toFixed(2)}:1`);
  }
  for (const [fg, bg] of [
    ['#A3A3A3', '#FFFFFF'], ['#737373', '#F5F5F5'], ['#737373', '#171717'],
    ['#FFFFFF', '#059669'], ['#FFFFFF', '#EF4444'], ['#F87171', '#FFFFFF'],
  ]) assert.ok(ratio(fg, bg) < 4.5, `${fg}/${bg} deveria falhar`);
});

check('readableTextOn escolhe preto/branco pelo maior contraste', () => {
  for (const color of Object.values(schedule.SUBSYSTEM_COLORS)) {
    const text = schedule.readableTextOn(color);
    assert.ok(ratio(text, color) >= 4.5, `${text} sobre ${color}`);
  }
  assert.equal(schedule.readableTextOn('#0A0A0A'), '#FFFFFF');
  assert.equal(schedule.readableTextOn('#FFCC00'), '#000000');
  assert.equal(schedule.readableTextOn('não-é-cor'), '#000000');
});

// --- Guardas estáticas: telas novas sem o contraste quebrado ----------------

const scopedFiles = [
  ...readdirSync(join(root, 'components/modules'))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => `components/modules/${f}`),
  'components/cad/cad-tree-panel.tsx',
];
// Superfícies sempre escuras (bg-neutral-950 + classe dark): neutral-400
// nelas é 7,9:1, correto nos dois temas.
const ALWAYS_DARK = [
  'Toda equipe tem uma história. A nossa tem um verso.</p>',
  'ID interno {internalId(member.id)}',
  'text-neutral-400">{member.full_name}',
  'text-neutral-400">Ingresso</dt>',
  'text-neutral-400">Curso</dt>',
];

check('telas novas: sem text-neutral-400/500 solto (ilegível num dos temas)', () => {
  const bad = [];
  for (const file of scopedFiles) {
    read(file).split('\n').forEach((line, index) => {
      if (ALWAYS_DARK.some((snippet) => line.includes(snippet))) return;
      for (const m of line.matchAll(/(?<![\w:-])text-neutral-(400|500)\b/g)) {
        bad.push(`${file}:${index + 1} ${m[0]}`);
      }
    });
  }
  assert.deepEqual(bad, []);
});

check('telas novas: sem branco sobre emerald claro, hover vermelho claro etc.', () => {
  const bad = [];
  for (const file of scopedFiles) {
    read(file).split('\n').forEach((line, index) => {
      if (/text-white/.test(line) && /(?<![\w:-])bg-emerald-(500|600)\b/.test(line)) {
        bad.push(`${file}:${index + 1} branco/emerald-claro`);
      }
      if (/hover:bg-(red|emerald)-500(?![/\w-])/.test(line)) {
        bad.push(`${file}:${index + 1} hover claro`);
      }
      if (/(?<![\w:-])text-(red-400|amber-600|emerald-600)\b/.test(line)) {
        bad.push(`${file}:${index + 1} texto claro no tema claro`);
      }
      if (/color: node\.color/.test(line)) {
        bad.push(`${file}:${index + 1} ícone na cor da entidade`);
      }
    });
  }
  assert.deepEqual(bad, []);
});

check('superfícies sempre escuras declaram dark (Pill/botões internos legíveis)', () => {
  assert.match(read('components/modules/membro-perfil.tsx'),
    /className="dark relative mb-4 overflow-hidden rounded-2xl bg-neutral-950/);
  // C2: diretório leve com banner do cabeçalho único, sem faixa
  // escura própria; identidade fica no título Nossa equipe.
  assert.match(read('components/modules/membros.tsx'), /variant="banner"/);
});

// --- Guardas estáticas: densidade + fiação das preferências ------------------

check('densidade: variáveis com piso de 40px e confortável de 44px', () => {
  const css = read('app/globals.css');
  assert.match(css, /--density-target: 2\.5rem/);
  assert.match(css, /html\.density-confortavel \{[^}]*--density-target: 2\.75rem/s);
  for (const cls of [
    'density-target', 'density-card', 'density-gap', 'density-list',
    'density-row', 'density-cell', 'density-indicator',
  ]) assert.ok(css.includes(`.${cls}`), cls);
  // Aplicada antes da pintura, junto do tema, nas chaves padronizadas.
  const layout = read('app/layout.tsx');
  assert.ok(layout.includes('calangoverso-theme-v1'));
  assert.ok(layout.includes('calangoverso-density-v1'));
  assert.ok(layout.includes('density-confortavel'));
  // Componentes compartilhados e base consomem as classes.
  const shared = read('components/modules/shared.tsx');
  for (const cls of ['density-card', 'density-indicator', 'density-cell', 'density-target']) {
    assert.ok(shared.includes(cls), `shared ${cls}`);
  }
  const ui = read('components/ui.tsx');
  assert.ok((ui.match(/density-target/g) ?? []).length >= 3);
  assert.match(ui, /placeholder:text-neutral-600/);
});

check('fiação: sidebar por usuário com migração; dashboard sem visões nem densidade', () => {
  const shell = read('components/shell.tsx');
  assert.ok(shell.includes('shellStorageKey(userId)'));
  assert.ok(shell.includes('legacyShellStorageKey()'));
  assert.ok(!shell.includes("localStorage.setItem('calangoverso-theme'"));
  assert.ok(shell.includes("export { useTheme } from './preferences'"));
  for (const removed of [
    'favorites', 'recents', 'Favoritos', 'Recentes', 'Favoritar',
    'Desfavoritar', 'toggleFavorite',
  ]) assert.ok(!shell.includes(removed), `sidebar sem ${removed}`);
  assert.ok(shell.includes('parseShellPrefs(legacy)'));
  assert.ok(shell.includes('JSON.stringify(migrated)'));
  const dashboard = read('components/modules/inicio-dashboard.tsx');
  for (const needle of [
    'parsePrefs', 'moveWidget', 'toggleWidget', 'defaultPrefs',
    'Densidade fica em Configurações',
  ]) assert.ok(dashboard.includes(needle), needle);
  for (const gone of [
    'createView', 'applyView', 'renameView', 'deleteView', 'setDefaultView',
    'DensityControl', 'Minhas visões',
  ]) assert.ok(!dashboard.includes(gone), `sem ${gone} no painel`);
  const sistema = read('components/modules/sistema.tsx');
  assert.ok(sistema.includes('DensityControl'));
  const hook = read('components/preferences.tsx');
  assert.ok(hook.includes('PREFERENCES_EVENT'));
  assert.ok(hook.includes("addEventListener('storage'"));
});

console.log(`\n${passed} verificações de personalização passaram.`);
