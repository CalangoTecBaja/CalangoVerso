// V1 a V4 (2027-01-01): forma e fluidez do CalangoGPT. Brevidade
// padrão com detalhe sob pedido, nome interno fora da origem e da
// espera, cartão só acionável ou número pedido diferente de zero,
// chips de continuação no máximo três e nunca após prévia ou recusa,
// mascote só na primeira resposta e na espera, lateral e abertura
// agrupada. Permissão, escrita com prévia e modo honesto intactos:
// esta suíte trava também que nada disso afrouxou.
// Uso: npm run test:cali-visual
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'cali-visual-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = read(relPath)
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

const visual = await loadTs('lib/cali-visual.ts', 'cali-visual.mjs');
const contract = read('lib/cali-contract.ts');
const chat = read('components/cali/cali-chat.tsx');
const shared = read('components/cali/cali-shared.tsx');
const markdown = read('components/cali/markdown.tsx');
const sidebar = read('components/cali/cali-sidebar.tsx');
const launcher = read('components/assistente-launcher.tsx');
const route = read('app/api/cali/chat/route.ts');
const css = read('app/globals.css');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

// --- V1: forma no prompt, segurança intacta, teto proporcional ---

check('V1 regra de forma ao lado da segurança, sem tocar nela', () => {
  const rules = visual.CALI_FORM_RULES.join('\n');
  for (const needle of [
    'primeira frase', 'Sem saudação', 'duas a quatro linhas',
    'número e o recorte', 'Falta de dado em uma frase',
    'Nome de bloco de dados, ferramenta, tabela e campo nunca',
    'linguagem da equipe', 'Lista só com três itens ou mais',
    'Título só em resposta longa', 'Negrito só no dado que decide',
    'detalhe sob pedido', 'Análise',
  ]) assert.ok(rules.includes(needle), needle);
  // As cinco regras de segurança e honestidade seguem no prompt.
  for (const needle of [
    'Regras inegociáveis', 'Nunca invente número',
    'DADO NÃO CONFIÁVEL', 'dado sensível de membros',
    'Você não executa escrita', 'prévia para confirmação humana',
    '...CALI_FORM_RULES',
  ]) assert.ok(contract.includes(needle), needle);
  // Forma entra depois da segurança, não no lugar dela.
  assert.ok(contract.indexOf('Você não executa escrita')
    < contract.indexOf('...CALI_FORM_RULES'));
});

check('V1 teto de saída proporcional sem quebrar análise pedida', () => {
  const cap = (question, extra = {}) => visual.caliOutputTokenCap({
    question, configuredMax: 2048, ...extra,
  });
  assert.equal(cap('Onde vejo os formulários abertos para mim?'), 384);
  assert.equal(cap('Quantas atividades estão atrasadas?'), 640);
  assert.equal(cap('Analise o financeiro e compare os meses'), 2048);
  assert.equal(cap('Explique detalhadamente o regulamento'), 2048);
  assert.equal(cap('Resume este anexo', { attachmentChars: 900 }), 1024);
  assert.equal(cap('Analise este anexo', { attachmentChars: 900 }), 2048);
  // Teto configurado menor manda: nunca acima dele.
  assert.equal(visual.caliOutputTokenCap({
    question: 'Analise tudo', configuredMax: 500,
  }), 500);
  // Rota aplica o teto antes da reserva, principal e fallbacks.
  assert.match(route, /caliOutputTokenCap/);
  assert.ok(route.indexOf('caliOutputTokenCap')
    < route.indexOf('estimateChatReservedCostUsd'));
  assert.match(route, /\[cfg, \.\.\.fallbacks\]\.map/);
});

check('V1 nome interno fora: área em linguagem da equipe', () => {
  assert.deepEqual(
    visual.caliToolAreaLabels(['tarefas', 'financeiro', 'tarefas']),
    ['Atividades', 'Financeiro']);
  assert.deepEqual(
    visual.caliToolAreaLabels(['busca_semantica', 'conhecimento']),
    ['Base de conhecimento']);
  // Ferramenta desconhecida some, nunca vaza nome interno.
  assert.deepEqual(visual.caliToolAreaLabels(['ferramenta_secreta']), []);
  for (const label of Object.values(visual.CALI_TOOL_AREA_LABELS)) {
    assert.ok(!/_/.test(label), label);
  }
  // Origem da conversa e do painel sem nome interno em texto corrido.
  assert.ok(!chat.includes('tools.join'));
  assert.ok(!launcher.includes('toolsUsed.join'));
  assert.ok(!launcher.includes('deniedTools.join'));
});

// --- V2: leitura fluida ---

check('V2 tipografia de conversa e título discreto em caixa normal', () => {
  assert.match(markdown, /text-\[15px\] leading-\[1\.7\] sm:text-base/);
  assert.match(markdown, /space-y-3/);
  assert.ok(!markdown.includes('font-display text-lg font-bold uppercase'));
  assert.match(markdown, /font-bold leading-snug/);
});

check('V2 cartão só acionável ou número pedido diferente de zero', () => {
  const zeroCard = {
    kind: 'indicadores', title: 'Atividades abertas', href: '/projetos',
    indicators: [
      { label: 'Abertas no recorte', value: '0' },
      { label: 'Em atraso', value: '0' },
    ],
  };
  // Print da revisão: navegação com cartão de zeros não pedido some.
  assert.deepEqual(visual.visibleCaliCards(
    [zeroCard], 'Onde vejo os formulários abertos para mim?'), []);
  // Zero pedido também não vira cartão: o texto diz o zero.
  assert.deepEqual(visual.visibleCaliCards(
    [zeroCard], 'Quantas atividades abertas?'), []);
  const nonzero = {
    ...zeroCard,
    indicators: [
      { label: 'Abertas no recorte', value: '3' },
      { label: 'Em atraso', value: '0' },
    ],
  };
  // Número diferente de zero sem pedido nem área nomeada some.
  assert.deepEqual(visual.visibleCaliCards(
    [nonzero], 'Onde vejo os formulários abertos para mim?'), []);
  // Pedido pela área: aparece, e o indicador zero sai da faixa.
  const shown = visual.visibleCaliCards(
    [nonzero], 'Minhas atividades e prazos?');
  assert.equal(shown.length, 1);
  assert.deepEqual(shown[0].indicators,
    [{ label: 'Abertas no recorte', value: '3' }]);
  // Acionável aparece: linha, tabela e barra com valor.
  assert.equal(visual.visibleCaliCards([{
    kind: 'financeiro', title: 'Resumo financeiro',
    lines: ['- R$ 10,00: item'], href: '/financeiro',
  }], 'Onde fica o financeiro?').length, 1);
  assert.equal(visual.visibleCaliCards([{
    kind: 'tabela', title: 'Estoque',
    table: { headers: ['Item'], rows: [['Parafuso']] },
  }], 'Onde fica o estoque?').length, 1);
  assert.deepEqual(visual.visibleCaliCards([{
    kind: 'grafico', title: 'Progresso',
    bars: [{ label: 'Feito', value: 0, max: 5 }],
  }], 'Progresso?'), []);
  // Dinheiro zerado é zero; texto sem número não sustenta cartão.
  assert.equal(visual.caliIndicatorNumber('R$ 0,00'), 0);
  assert.equal(visual.caliIndicatorNumber('R$ 1.234,56'), 1234.56);
  assert.equal(visual.caliIndicatorNumber('Sem meta definida'), null);
});

check('V2 faixa integrada, citação chip pequeno e origem discreta', () => {
  assert.match(shared, /border-l-4 border-calango/);
  assert.ok(!shared.includes('sm:grid-cols-2'));
  assert.match(shared, /min-h-8 max-w-full items-center gap-1 rounded-full/);
  // Provedor e modelo visíveis; áreas atrás de detalhes recolhido.
  assert.match(chat, /Provedor \$\{message\.provider/);
  assert.match(chat, /message\.model/);
  assert.match(chat, /<details className="min-w-0">/);
  assert.match(chat, /Áreas consultadas/);
  assert.match(chat, /visibleCaliCards\(cards, question\)/);
  assert.match(launcher, /visibleCaliCards\(answer\.cards/);
});

check('V2 mascote só na primeira resposta e na espera', () => {
  assert.match(chat, /firstAssistantId/);
  assert.match(chat, /showMascot=\{m\.id === firstAssistantId\}/);
  assert.match(chat, /showMascot\s*\n?\s*\? <CaliMascot/);
  // Espera mantém o mascote com estado real.
  assert.match(chat, /busy && !streamText[\s\S]*?<CaliMascot/);
  assert.match(chat, /busy && streamText[\s\S]*?<CaliMascot/);
});

check('V2 resposta longa recolhe com Mostrar tudo', () => {
  assert.equal(visual.isLongCaliAnswer('curta'), false);
  assert.equal(visual.isLongCaliAnswer('x'.repeat(2000)), true);
  assert.match(chat, /Mostrar tudo/);
  assert.match(chat, /Recolher/);
  assert.match(chat, /max-h-\[420px\] overflow-hidden/);
});

// --- V3: fluidez da conversa ---

check('V3 espera nomeada por etapa sem nome interno', () => {
  assert.equal(visual.caliWaitingLabel({ tools: ['projetos'] }),
    'Lendo seus projetos');
  assert.equal(visual.caliWaitingLabel({ tools: ['financeiro'] }),
    'Conferindo o financeiro');
  assert.equal(visual.caliWaitingLabel({
    tools: ['projetos', 'tarefas'],
  }), 'Lendo seus projetos e outras áreas');
  assert.equal(visual.caliWaitingLabel({ phase: 'escrevendo' }),
    'Escrevendo');
  assert.equal(visual.caliWaitingLabel({ tools: [] }),
    'Consultando os registros');
  assert.equal(visual.caliWaitingLabel({ tools: ['segredo_interno'] }),
    'Consultando os registros');
  assert.match(chat, /caliWaitingLabel\(\{\s*\n?\s*tools: waitingTools/);
  assert.ok(!chat.includes('Consultando…'));
});

check('V3 cursor de streaming, rolagem perto do fim e movimento reduzido', () => {
  assert.match(chat, /cali-cursor/);
  assert.match(css, /@keyframes cali-cursor/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\n  \.cali-bob[\s\S]*?\.cali-cursor \{ animation: none; \}/);
  assert.match(chat, /nearBottomRef/);
  assert.match(chat, /if \(!nearBottomRef\.current\) return;/);
  assert.match(chat, /reducedMotion \? 'auto' : 'smooth'/);
  // Enter, Shift+Enter e Parar intactos.
  assert.match(chat, /e\.key === 'Enter' && !e\.shiftKey/);
  assert.match(chat, /aria-label="Interromper resposta"/);
  assert.match(chat, /abortRef\.current\?\.abort\(\)/);
});

check('V3 chips de continuação máx. 3, nunca após prévia ou recusa', () => {
  const chips = visual.caliContinuationSuggestions({
    question: 'Minhas atividades e prazos?',
    answer: 'Você tem 3 atividades abertas.',
    tools: ['tarefas'],
    pool: ['Próximos eventos?', 'Comunicados recentes?'],
    canWrite: true,
  });
  assert.ok(chips.length >= 1 && chips.length <= 3, chips.join('|'));
  assert.ok(!chips.includes('Minhas atividades e prazos?'));
  assert.deepEqual(visual.caliContinuationSuggestions({
    question: 'Crie uma atividade',
    answer: 'Prévia gerada.',
    tools: ['tarefas'], previewOpen: true,
  }), []);
  assert.deepEqual(visual.caliContinuationSuggestions({
    question: 'Saldo completo?',
    answer: 'Sem acesso: seu cargo não lê lançamentos individuais.',
    tools: ['financeiro'],
  }), []);
  // Sem poder pedir ação, chip de escrita não aparece.
  const semEscrita = visual.caliContinuationSuggestions({
    question: 'Onde vejo os formulários abertos?',
    answer: 'Em Formulários e pesquisas, Para responder. '
      + 'Agora não há nenhum aberto para o seu cargo.',
    tools: [], pool: [], canWrite: false,
  });
  assert.ok(!semEscrita.some((c) => /criar/i.test(c)));
  assert.match(chat, /Sugestões de continuação/);
  assert.match(chat, /overflow-x-auto/);
  assert.match(chat, /onClick=\{\(\) => void ask\(chip\)\}/);
});

check('V3 rodapé do campo enxuto e sombra ao rolar', () => {
  // Pesquisa externa só quando disponível de verdade.
  assert.match(chat, /externalAvailable/);
  assert.match(chat, /external_search_enabled/);
  assert.match(chat, /externalSearchConfigured/);
  assert.match(chat, /ai\.use_external_search/);
  assert.ok(!chat.includes('(indisponível)'));
  // Destino da próxima pergunta saiu do rodapé; selo continua no topo.
  assert.ok(!chat.includes('Próxima pergunta:'));
  assert.match(chat, /CaliModeBadge/);
  // Regenerar e exportar discretos no menu de mais.
  assert.match(chat, /Regenerar última resposta/);
  assert.match(chat, /Exportar conversa \(\.md\)/);
  // Sombra suave ao rolar, sem moldura nova.
  assert.match(chat, /fieldShadow \? 'shadow-lg' : 'shadow-sm'/);
});

// --- V4: acabamento ---

check('V4 lateral ativa, Recentes único e busca por ícone acessível', () => {
  assert.match(sidebar, /w-1 rounded-full bg-calango/);
  assert.match(sidebar, /onlyRecent/);
  assert.match(sidebar, /group\('Recentes', recent, onlyRecent\)/);
  assert.match(sidebar, /aria-label="Buscar conversa"/);
  assert.match(sidebar, /aria-expanded=\{searchOpen\}/);
  assert.match(sidebar, /searchRef\.current\?\.focus\(\)/);
  assert.match(sidebar, /Fechar busca de conversa/);
  assert.match(sidebar, /e\.key === 'Escape'/);
});

check('V4 abertura agrupada Navegar, Conferir e Pedir', () => {
  const groups = visual.caliOpeningGroups({
    pool: [
      'Minhas atividades e prazos?',
      'Como registro retirada de estoque?',
      'Próximos eventos?',
    ],
    canWrite: true,
  });
  assert.deepEqual(groups.map((g) => g.label),
    ['Navegar', 'Conferir', 'Pedir']);
  assert.ok(groups[0].items.some((i) => i.startsWith('Onde')));
  assert.ok(groups[1].items.includes('Minhas atividades e prazos?'));
  // Sem poder pedir ação, grupo Pedir não aparece.
  const semPedir = visual.caliOpeningGroups({
    pool: ['Próximos eventos?'], canWrite: false,
  });
  assert.ok(!semPedir.some((g) => g.label === 'Pedir'));
  assert.match(chat, /caliOpeningGroups/);
  assert.match(chat, /group\.label/);
});

check('V4 celular e tema claro sem estourar nem perder contraste', () => {
  // Campo acima da navegação inferior, com área segura, sem cobrir a
  // última resposta (margem de rolagem no fim da conversa).
  assert.match(chat, /bottom-\[calc\(5rem\+env\(safe-area-inset-bottom\)\)\]/);
  assert.match(chat, /scroll-mb-44/);
  // Chips roláveis e cartão em faixa com tabela rolável própria.
  assert.match(chat, /flex gap-2 overflow-x-auto/);
  assert.match(shared, /max-w-full overflow-x-auto/);
  assert.match(shared, /min-w-0 flex-wrap/);
  // Tema claro: texto e ação em tons com contraste sobre branco.
  assert.match(chat, /text-yellow-800 underline dark:text-calango/);
  assert.match(shared, /bg-neutral-100\/80/);
  assert.match(sidebar, /text-neutral-700 transition hover:border-calango-dark/);
});

check('o que não muda: prévia única destacada e escrita intacta', () => {
  assert.match(chat, /border-2 border-calango bg-calango\/10/);
  assert.match(chat, /Confirmar e executar/);
  assert.match(chat, /\/api\/cali\/actions\/confirm/);
  // Texto de interface novo sem travessão.
  for (const source of [chat, shared, sidebar]) {
    const added = source.split('\n')
      .filter((line) => /V[1-4]|Áreas consultadas|Mostrar tudo|Sugestões de continuação/
        .test(line));
    for (const line of added) assert.ok(!line.includes('—'), line);
  }
});

check('conversa social sem pedido não vira panorama', () => {
  for (const q of ['Oi', 'oi!', 'Olá, tudo bem?', 'Bom dia',
    'Obrigado', 'Valeu!', 'Tchau', 'Quem é você?']) {
    assert.ok(visual.conversationalCaliReply(q), q);
  }
  // Pedido junto não é conversa social: ferramenta continua.
  for (const q of ['Oi, quantas atividades estão atrasadas?',
    'Obrigado, e o financeiro?', 'Onde vejo os formulários?',
    'Quantas peças tem o atual CAD?']) {
    assert.equal(visual.conversationalCaliReply(q), null, q);
  }
  assert.equal(visual.caliOutputTokenCap({
    question: 'Oi', configuredMax: 2048,
  }), 160);
  const ferramentas = read('lib/cali-ferramentas.ts');
  assert.match(ferramentas,
    /if \(conversationalCaliReply\(question\)\) return \[\];/);
  const contexto = read('lib/cali-context-server.ts');
  assert.match(contexto, /Conversa social sem pedido de dado/);
  assert.match(route, /conversationalCaliReply\(input\.question\)/);
});

console.log(`\n${passed} verificações V1 a V4 passaram.`);
