// Onda G6 do CalangoGPT: homologação por cargo como roteiro e
// processo anti-buraco como trava de código. Toda aba declara em
// lib/cali-cobertura.ts o que o assistente lê, escreve, cita e
// sugere dela, com dica e especialidade, ou declara fora por
// desenho com motivo. Aba nova sem declaração quebra aqui, na CI,
// em vez de nascer sem contrapartida no assistente.
// Uso: npm run test:cali-g6
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'cali-g6-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(name) {
  const source = readFileSync(join(root, 'lib', `${name}.ts`), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'")
    .replaceAll("from 'zod'",
      `from '${join(root, 'node_modules/zod/index.js')}'`);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    },
  });
  const out = join(tmp, `${name}.mjs`);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

for (const name of [
  'types', 'format', 'schedule', 'projects', 'birthdays', 'permissions',
  'hierarquia', 'csv', 'members', 'graph', 'provas-competicao',
  'patrocinios', 'financeiro', 'ric', 'preferences', 'nav', 'seasons',
  'lembretes', 'dashboard', 'mascote-prefs', 'contexto-tela', 'cad',
  'regulamento', 'subsystem-pages', 'cronogramas',
]) await loadTs(name);
const demo = await loadTs('demo-data');
const nav = await loadTs('nav');
const mascote = await loadTs('mascote');
const contexto = await loadTs('contexto-tela');
const cali = await loadTs('cali');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const tabs = nav.HUBS.flatMap((hub) => hub.tabs.map((tab) => ({
  hub, tab, key: `${hub.slug}/${tab.slug}`,
  label: hub.tabs.length > 1 && tab.label !== hub.label
    ? `${hub.label} › ${tab.label}` : hub.label,
})));
const coverage = cali.CALI_TAB_COVERAGE;
const readTools = new Set(cali.READ_TOOLS.map((t) => t.name));
const writeTools = new Set(cali.WRITE_TOOLS.map((t) => t.name));

check('toda aba declara cobertura e nenhuma declaração é velha', () => {
  assert.deepEqual(
    Object.keys(coverage).sort(),
    tabs.map((t) => t.key).sort(),
    'aba sem entrada em lib/cali-cobertura.ts ou entrada sem aba: '
    + 'declare leitura, escrita, citação, sugestão, dica e '
    + 'especialidade, ou fora por desenho com motivo, no mesmo ato');
});

check('leitura e escrita citam ferramenta real e nenhuma é órfã', () => {
  const claimedRead = new Set();
  const claimedWrite = new Set();
  for (const [key, entry] of Object.entries(coverage)) {
    if (entry.leitura !== 'fora') {
      assert.ok(entry.leitura.length, `${key}: leitura vazia sem declarar fora`);
      for (const tool of entry.leitura) {
        assert.ok(readTools.has(tool), `${key}: leitura ${tool} não existe`);
        claimedRead.add(tool);
      }
    }
    if (entry.escrita !== 'fora') {
      assert.ok(entry.escrita.length, `${key}: escrita vazia sem declarar fora`);
      for (const tool of entry.escrita) {
        assert.ok(writeTools.has(tool), `${key}: escrita ${tool} não existe`);
        claimedWrite.add(tool);
      }
    }
  }
  assert.deepEqual([...readTools].filter((t) => !claimedRead.has(t)), [],
    'ferramenta de leitura sem aba dona declarada');
  assert.deepEqual([...writeTools].filter((t) => !claimedWrite.has(t)), [],
    'ferramenta de escrita sem aba dona declarada');
});

check('fora por desenho exige motivo e cerca declarada', () => {
  for (const [key, entry] of Object.entries(coverage)) {
    const fora = [entry.leitura, entry.escrita, entry.citacao,
      entry.sugestao, entry.dica, entry.especialidade]
      .some((value) => value === 'fora');
    if (fora) {
      assert.ok(entry.nota && entry.nota.length >= 40,
        `${key}: campo fora sem motivo declarado`);
    }
    assert.ok(['ferramenta', 'base-indexada', 'fora'].includes(entry.citacao),
      `${key}: citação inválida`);
    if (entry.leitura !== 'fora') {
      assert.notEqual(entry.citacao, 'fora',
        `${key}: lê sem declarar como cita`);
    }
  }
  for (const key of ['naab/naab', 'equipe/pilotos',
    'equipe/processos-seletivos']) {
    assert.equal(coverage[key].leitura, 'fora', key);
    assert.equal(coverage[key].escrita, 'fora', key);
    assert.equal(coverage[key].sugestao, 'fora', key);
  }
});

check('dica declarada confere com o mapa real de dicas', () => {
  const screens = new Set(mascote.SCREEN_TIP_SCREENS);
  const personal = new Set(mascote.PERSONAL_TIP_SCREENS);
  for (const { key } of tabs) {
    const dica = coverage[key].dica;
    if (dica === 'propria') {
      assert.ok(screens.has(key) && !personal.has(key),
        `${key}: declara dica própria sem construtor próprio`);
    } else if (dica === 'pessoais') {
      assert.ok(personal.has(key),
        `${key}: declara dicas pessoais sem entrada no mapa`);
    } else {
      assert.ok(!screens.has(key),
        `${key}: declara dica fora mas tem entrada no mapa`);
    }
  }
  const stale = [...screens].filter(
    (key) => !tabs.some((t) => t.key === key)
      && key !== 'oficina-estoque/ferramentas');
  assert.deepEqual(stale, [], 'dica para aba que não existe mais');
});

check('especialidade declarada é explícita na tela', () => {
  for (const { key } of tabs) {
    const declared = coverage[key].especialidade;
    if (declared === 'fora') {
      assert.equal(contexto.SPECIALTY_BY_SCREEN[key], undefined,
        `${key}: declara especialidade fora mas a tela sugere uma`);
    } else {
      assert.equal(contexto.SPECIALTY_BY_SCREEN[key], declared,
        `${key}: especialidade sem entrada explícita ou divergente`);
    }
  }
});

check('sugestão declarada resolve pela tela e existe no catálogo', () => {
  for (const { key, label } of tabs) {
    const declared = coverage[key].sugestao;
    const resolved = cali.caliModuleKey(label);
    if (declared === 'fora') {
      assert.equal(resolved, null,
        `${key}: declara sugestão fora mas a tela resolve ${resolved}`);
    } else {
      assert.equal(resolved, declared,
        `${key}: tela ${label} resolve ${resolved}, declarado ${declared}`);
      assert.ok(
        cali.SUGGESTION_CATALOG.some((s) => s.modules?.[declared]),
        `${key}: módulo ${declared} sem sugestão no catálogo`);
    }
  }
});

check('launcher sugere pela tela real, não só pelo pathname', () => {
  const launcher = read('components/assistente-launcher.tsx');
  assert.match(launcher, /contextualSuggestions\(screenLabel, actor, 4\)/);
  assert.doesNotMatch(launcher, /contextualSuggestions\(pathname/);
});

const data = demo.buildDemoData();
const actorOf = (id) => cali.caliActor(
  data.members.find((m) => m.id === id));
const capitania = actorOf('m-capitania');
const membro = actorOf('m-membro');
const trainee = actorOf('m-trainee');

check('briefing e relatório cobrem as áreas novas com cerca', () => {
  const briefing = cali.generateBriefing('semanal', data, membro);
  for (const title of ['Cronogramas', 'Mapa de Dependências', 'RIC',
    'Patrocínios', 'Regulamento', 'Meus lembretes', 'Modelo CAD',
    'Pilotos']) {
    assert.match(briefing.content, new RegExp(`## ${title}`), title);
  }
  assert.doesNotMatch(briefing.content, /contato@|@example|telefone/i);
  const draft = cali.generateDraft('relatorio_semanal', data, membro);
  assert.match(draft.content, /## Patrocínios/);
  assert.match(draft.content, /## Regulamento/);
});

check('briefing declara coleção não carregada em vez de zero', () => {
  const briefing = cali.generateBriefing(
    'semanal', data, capitania, [], Date.now(),
    { loadedCollections: [] });
  assert.match(briefing.content,
    /## Patrocínios\nNão incluído: os registros desta seção ainda não foram carregados/);
  assert.match(briefing.content, /vazio aqui não significa zero/);
  const loaded = cali.generateBriefing(
    'semanal', data, capitania, [], Date.now(),
    { loadedCollections: ['sponsors'] });
  assert.doesNotMatch(loaded.content,
    /## Patrocínios\nNão incluído: os registros/);
});

check('briefing do trainee nega seção sem permissão sem vazar', () => {
  const briefing = cali.generateBriefing('semanal', data, trainee);
  assert.match(briefing.content, /## Mapa de Dependências\nNão incluído/);
  assert.match(briefing.content, /## Modelo CAD\nNão incluído/);
  assert.match(briefing.content, /## Regulamento/);
  assert.match(briefing.content, /## Meus lembretes/);
});

check('markdown não carrega imagem externa e nota vira texto', () => {
  const blocks = cali.parseMarkdownSafe(
    'Veja ![foto do cubo](https://exemplo.invalid/x.png) e a nota[^1].\n\n'
    + '[^1]: Conferir torque antes da prova.');
  const text = blocks.map((b) => b.text ?? '').join('\n');
  assert.match(text, /\[imagem não carregada: foto do cubo\]/);
  assert.doesNotMatch(text, /exemplo\.invalid/);
  assert.match(text, /Nota: Conferir torque/);
});

check('documento da regra anti-buraco e da homologação no repo', () => {
  const doc = read('docs/calangogpt.md');
  assert.match(doc, /lib\/cali-cobertura\.ts/);
  assert.match(doc, /test:cali-g6/);
  assert.match(doc, /no mesmo ato/);
  assert.match(doc, /HOMOLOGACAO-CALANGOGPT\.md/);
  assert.match(doc, /Nada\s+está homologado sem ter sido clicado/);
});

check('textos novos da G6 sem travessão', () => {
  for (const rel of ['lib/cali-cobertura.ts', 'scripts/test-cali-g6.mjs']) {
    assert.doesNotMatch(read(rel), /\u2014/, rel);
  }
});

console.log(`\n${passed} verificações da onda G6 do CalangoGPT aprovadas `
  + `(${tabs.length} abas declaradas).`);
