// L1 a L3: layout do CalangoGPT no padrão das outras IA, identidade
// da casa mantida. Coluna lateral com grupos e áreas no rodapé, centro
// de leitura com abertura e sugestões em linha, campo em pílula com
// menu de mais e especialidade dentro dele. Permissão, limite de
// acesso, escrita com prévia e modo honesto intactos.
// Uso: npm run test:cali-layout
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const sidebar = read('components/cali/cali-sidebar.tsx');
const chat = read('components/cali/cali-chat.tsx');
const page = read('app/(app)/cali/page.tsx');
const hubView = read('components/hub-view.tsx');

check('L1 coluna lateral com grupos, menu de três pontos e gaveta', () => {
  for (const needle of [
    'Nova conversa', 'Fixadas', 'Recentes', 'Arquivadas',
    'Ações da conversa', 'drawerOpen', 'Abrir conversas',
    'Confirmações aguardando fechamento',
  ]) assert.ok(sidebar.includes(needle), needle);
  // Caixa Mostrar arquivadas aposentada: grupo recolhido com contagem.
  assert.ok(!sidebar.includes('Mostrar arquivadas'));
  assert.ok(!chat.includes('Mostrar arquivadas'));
  // Quatro botões com moldura por conversa não voltam.
  assert.ok(!sidebar.includes('grid h-10 w-10 place-items-center rounded-lg border'));
});

check('L1 áreas secundárias no rodapé da coluna, barra de abas fora', () => {
  assert.match(sidebar, /permittedTabs\(hub/);
  assert.match(sidebar, /\.slug !== 'conversa'/);
  assert.match(sidebar, /Áreas do CalangoGPT/);
  assert.match(page, /hideTabBar/);
  assert.match(hubView, /hideTabBar/);
  // URLs ?aba= e permissão por aba seguem no HubView.
  assert.match(hubView, /resolveHubTab/);
  assert.match(page, /aba=\{searchParams\.get\('aba'\)\}/);
});

check('L2 centro de leitura, abertura curta e sugestões em linha', () => {
  assert.match(chat, /max-w-\[760px\]/);
  assert.match(chat, /Por onde começamos\?/);
  assert.ok(!chat.includes('Olá{currentUser'));
  assert.ok(!chat.includes('sm:grid-cols-2 xl:grid-cols-3'));
  assert.match(chat, /Sem sugestões para o seu cargo/);
  // Pergunta em bolha, resposta em texto corrido com origem discreta.
  assert.match(chat, /rounded-3xl bg-neutral-200\/80/);
  assert.match(chat, /Local · custo zero/);
  assert.match(chat, /lg:group-hover:opacity-100/);
});

check('L3 campo em pílula com menu de mais e especialidade dentro', () => {
  assert.match(chat, /rounded-\[28px\]/);
  assert.match(chat, /Mais opções da pergunta/);
  for (const needle of [
    'Anexar texto', 'Adicionar contexto', 'Pedir ação (com prévia)',
    'Sugerir memória', 'Não amplia seu acesso',
    // V3: regenerar e exportar no menu de mais; destino saiu do
    // rodapé porque o selo de modo já declara a origem.
    'Regenerar última resposta', 'Exportar conversa (.md)',
  ]) assert.ok(chat.includes(needle), needle);
  assert.ok(!chat.includes('Próxima pergunta:'));
  assert.match(chat, /aria-label="Perguntar"/);
  assert.match(chat, /Interromper resposta/);
  // Formulário de especialidade e contexto saiu do cabeçalho: uma
  // casa só, painel do campo.
  assert.equal((chat.match(/Especialidade do CalangoGPT/g) ?? []).length, 1);
  assert.equal((chat.match(/Tipo de contexto/g) ?? []).length, 1);
});

check('modo honesto recolhido atrás do selo, nada some', () => {
  assert.match(chat, /Modo, aviso e limites do CalangoGPT/);
  assert.match(chat, /LOCAL_PROCESSING_NOTICE/);
  assert.match(chat, /EXTERNAL_PROCESSING_NOTICE/);
  assert.match(chat, /CaliLimitsStrip/);
  assert.match(chat, /Movimento reduzido/);
  assert.match(chat, /Usar provedor/);
  assert.match(chat, /Dados \[DEMO\]/);
});

check('escrita com prévia e limite de acesso intactos', () => {
  assert.match(chat, /Prévia: \{preview\.label\}/);
  assert.match(chat, /Confirmar e executar/);
  assert.match(chat, /can\(currentUser, 'ai\.execute_actions'\)/);
  assert.match(chat, /tabHeader\('cali', 'conversa'\)/);
  // Histórico e reconciliação com uma casa só: a coluna lateral.
  assert.ok(!chat.includes('reconcileStuckRun'));
  assert.match(sidebar, /reconcileStuckRun/);
  assert.ok(!chat.includes('myConversations'));
});

check('textos novos sem travessão', () => {
  for (const code of [sidebar, chat, page]) {
    const uiStrings = code.match(/'[^'\n]*—[^'\n]*'/g) ?? [];
    assert.deepEqual(uiStrings, []);
  }
});

console.log(`\n${passed} verificações do layout do CalangoGPT aprovadas.`);
