// Ondas A+B (frente preferências/notificações): preferência unificada
// do mascote e do CalangoGPT (lib/preferences.ts) com migração das
// chaves antigas sem ressuscitar presença ocultada, silêncio valendo
// para os dois e filtro de destinatário das notificações
// (lib/notifications.ts) compartilhado por sino e mascote. Mais guardas
// de fonte: seção unificada em Configurações, sino filtrado e sinal
// honesto de coleção no store. Sem navegador e sem Supabase.
// Uso: node scripts/test-assistente-prefs.mjs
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
const tmp = mkdtempSync(join(tmpdir(), 'assistente-prefs-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
const prefs = await loadTs('lib/preferences.ts', 'preferences.mjs');
const notifs = await loadTs('lib/notifications.ts', 'notifications.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const read = (rel) => lerFonteExpandida(root, rel);

// --- Chave e padrão --------------------------------------------------------

check('chave unificada é por usuário, no padrão calangoverso-<área>-v1', () => {
  assert.equal(prefs.assistenteStorageKey('u1'), 'calangoverso-assistente-v1:u1');
  assert.notEqual(prefs.assistenteStorageKey('u1'), prefs.assistenteStorageKey('u2'));
  assert.equal(prefs.legacyMascotePrefsKey('u1'), 'calangoverso-mascote-v1:u1');
  assert.equal(prefs.legacyCaliWidgetPrefsKey(), 'calangoverso-cali-widget-v1');
  assert.equal(prefs.legacyMapaMascoteOffKey(), 'calangoverso-mapa-mascote-off');
});

check('sem nada guardado: tudo visível, todas as dicas, sem silêncio', () => {
  assert.deepEqual(prefs.resolveAssistentePrefs({}), prefs.DEFAULT_ASSISTENTE_PREFS);
  assert.deepEqual(prefs.parseAssistentePrefs(null), prefs.DEFAULT_ASSISTENTE_PREFS);
  assert.deepEqual(prefs.parseAssistentePrefs('lixo'), prefs.DEFAULT_ASSISTENTE_PREFS);
});

// --- Migração sem ressuscitar ----------------------------------------------

check('migração: presença ocultada nas chaves antigas nasce oculta', () => {
  const migrated = prefs.resolveAssistentePrefs({
    mascote: JSON.stringify({ visible: false, frequency: 'importantes' }),
    widget: JSON.stringify({ hidden: true, reducedMotion: true }),
    mapaOff: '1',
  });
  assert.equal(migrated.mascoteVisivel, false);
  assert.equal(migrated.calangoGptVisivel, false);
  // MP1: toggle do Mapa absorvido na preferência geral. Quem desligou
  // só o Mapa migra para dicas desligadas, sem ressuscitar a dica.
  assert.equal(migrated.dicasMapaVisiveis, true);
  assert.equal(migrated.quaisDicas, 'desligado');
  assert.equal(migrated.movimentoReduzido, true);
  assert.equal(migrated.silencio, false);
});

check('migração parcial: só o que a chave antiga diz muda', () => {
  const migrated = prefs.resolveAssistentePrefs({
    widget: JSON.stringify({ hidden: true }),
  });
  assert.equal(migrated.calangoGptVisivel, false);
  assert.equal(migrated.mascoteVisivel, true);
  assert.equal(migrated.dicasMapaVisiveis, true);
  assert.equal(migrated.quaisDicas, 'importantes'); // OR6: padrão só importantes
});

check('unificada válida vence as antigas, inclusive para mostrar de novo', () => {
  const resolved = prefs.resolveAssistentePrefs({
    unificado: JSON.stringify({
      mascoteVisivel: true, calangoGptVisivel: true, dicasMapaVisiveis: true,
      quaisDicas: 'sempre', silencio: false, movimentoReduzido: false,
    }),
    mascote: JSON.stringify({ visible: false, frequency: 'desligado' }),
    widget: JSON.stringify({ hidden: true }),
    mapaOff: '1',
  });
  // OR6: escolha guardada "todas" é preservada, não vira o padrão novo.
  assert.deepEqual(resolved, { ...prefs.DEFAULT_ASSISTENTE_PREFS, quaisDicas: 'sempre' });
});

check('unificada vazia ou ilegível não ressuscita o que a antiga ocultou', () => {
  for (const unificado of ['{}', 'lixo', '[]', '"texto"']) {
    const resolved = prefs.resolveAssistentePrefs({
      unificado,
      mascote: JSON.stringify({ visible: false }),
      widget: JSON.stringify({ hidden: true }),
    });
    assert.equal(resolved.mascoteVisivel, false, unificado);
    assert.equal(resolved.calangoGptVisivel, false, unificado);
  }
});

check('parse: false explícito nunca vira true e valor inválido cai no padrão', () => {
  const parsed = prefs.parseAssistentePrefs(JSON.stringify({
    mascoteVisivel: false, calangoGptVisivel: 'sim', quaisDicas: 'muito',
    silencio: 1, movimentoReduzido: true,
  }));
  assert.equal(parsed.mascoteVisivel, false);
  assert.equal(parsed.calangoGptVisivel, true);
  assert.equal(parsed.quaisDicas, 'importantes');
  assert.equal(parsed.silencio, false);
  assert.equal(parsed.movimentoReduzido, true);
});

// --- Launcher único (onda C) ------------------------------------------------

check('launcher: modo oculto não ressuscita e último modo é lembrado', () => {
  const base = prefs.DEFAULT_ASSISTENTE_PREFS;
  assert.deepEqual(prefs.launcherState(base), {
    visible: true, dicas: true, perguntar: true, initialMode: 'dicas',
  });
  assert.equal(
    prefs.launcherState({ ...base, ultimoModo: 'perguntar' }).initialMode,
    'perguntar', 'abre lembrando o último modo');
  const semDicas = prefs.launcherState({ ...base, mascoteVisivel: false });
  assert.equal(semDicas.visible, true, 'launcher segue pelo outro modo');
  assert.equal(semDicas.dicas, false, 'dicas ocultas continuam ocultas');
  assert.equal(semDicas.initialMode, 'perguntar');
  const semPerguntar = prefs.launcherState({
    ...base, calangoGptVisivel: false, ultimoModo: 'perguntar',
  });
  assert.equal(semPerguntar.perguntar, false);
  assert.equal(semPerguntar.initialMode, 'dicas',
    'último modo ocultado cai para o visível');
  const nenhum = prefs.launcherState({
    ...base, mascoteVisivel: false, calangoGptVisivel: false,
  });
  assert.equal(nenhum.visible, false, 'ocultou os dois: sem launcher');
  assert.equal(prefs.parseAssistentePrefs('{"ultimoModo":"perguntar"}').ultimoModo,
    'perguntar');
  assert.equal(prefs.parseAssistentePrefs('{"ultimoModo":"x"}').ultimoModo,
    'dicas');
});

// --- Silêncio ---------------------------------------------------------------

check('silêncio desliga as dicas sem apagar a escolha guardada', () => {
  const silenciado = { ...prefs.DEFAULT_ASSISTENTE_PREFS, silencio: true, quaisDicas: 'importantes' };
  assert.equal(prefs.frequenciaEfetiva(silenciado), 'desligado');
  assert.equal(prefs.dicasAtivas(silenciado), false);
  assert.equal(silenciado.quaisDicas, 'importantes');
  assert.equal(prefs.frequenciaEfetiva(prefs.DEFAULT_ASSISTENTE_PREFS), 'importantes');
  assert.equal(prefs.dicasAtivas({
    ...prefs.DEFAULT_ASSISTENTE_PREFS, quaisDicas: 'desligado',
  }), false);
  assert.equal(prefs.dicasAtivas({
    ...prefs.DEFAULT_ASSISTENTE_PREFS, quaisDicas: 'importantes',
  }), true);
});

// --- Notificações por destinatário ------------------------------------------

const lista = [
  { id: 'n1', user_id: 'u1', is_read: false },
  { id: 'n2', user_id: 'u2', is_read: false },
  { id: 'n3', user_id: undefined, is_read: false },
  { id: 'n4', user_id: null, is_read: true },
  { id: 'n5', user_id: 'u1', is_read: true },
];

check('demo não conta notificação de outra pessoa', () => {
  assert.deepEqual(
    notifs.notificationsForUser(lista, 'u1').map((n) => n.id),
    ['n1', 'n3', 'n4', 'n5'],
  );
  assert.equal(notifs.unreadNotificationCount(lista, 'u1'), 2);
  assert.equal(notifs.unreadNotificationCount(lista, 'u2'), 2);
});

check('sem usuário atual, só aviso geral passa', () => {
  assert.deepEqual(
    notifs.notificationsForUser(lista, null).map((n) => n.id),
    ['n3', 'n4'],
  );
  assert.equal(notifs.isNotificationForUser({ user_id: 'u1' }, undefined), false);
  assert.equal(notifs.isNotificationForUser({}, 'u1'), true);
});

// --- Guardas de fonte da integração -----------------------------------------

check('Configurações tem a seção unificada lendo da fonte única', () => {
  const sistema = read('components/modules/sistema.tsx');
  assert.match(sistema, /title="Assistente: Dicas e CalangoGPT"/);
  assert.match(sistema, /readAssistentePrefs\(userId\)/);
  assert.match(sistema, /writeAssistentePrefs\(userId, next\)/);
  assert.match(sistema, /Silêncio para os dois/);
  assert.match(sistema, /Quais dicas mostrar/);
  assert.doesNotMatch(sistema, /MascotePrefsControls/);
});

check('sino filtra por destinatário e não lê a coleção crua', () => {
  const shell = read('components/shell.tsx');
  assert.match(shell, /notificationsForUser\(data\.notifications, currentUser\?\.id\)/);
  assert.doesNotMatch(shell, /data\.notifications\.(filter|slice|length)/);
});

check('store expõe o sinal honesto por coleção sem mudar o lazy', () => {
  const store = read('lib/store.tsx');
  assert.match(store, /collectionLoadState/);
  assert.match(store, /CollectionLoadState/);
  assert.match(read('lib/collection-load.ts'), /'carregada' \| 'parcial' \| 'erro'/);
  assert.match(store, /loadedCollections, ensureCollections, collectionLoadState/);
});

check('textos novos sem travessão', () => {
  for (const rel of ['lib/notifications.ts']) {
    assert.doesNotMatch(read(rel), /—/, rel);
  }
  const sistema = read('components/modules/sistema.tsx');
  const section = sistema.slice(
    sistema.indexOf('function AssistentePrefsControls'),
    sistema.indexOf('export function ConfiguracoesModule'),
  );
  assert.doesNotMatch(section, /—/);
});

console.log(`\n${passed} verificações passaram.`);
