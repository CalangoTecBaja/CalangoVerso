// Onda G2 do CalangoGPT: cobertura das áreas novas em leitura.
// Cada área executa a ferramenta sobre o demo marcado e sobre
// recortes injetados, com negação por cargo e cerca conferida:
// lembrete alheio nunca, regulamento sem texto de PDF inventado,
// financeiro restrito, administração só contagem, NAAB, pilotos e
// candidatos fora. Sem navegador, sem Supabase e sem provedor.
// Uso: npm run test:cali-g2
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'cali-g2-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(name) {
  const source = readFileSync(join(root, 'lib', `${name}.ts`), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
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
const mascote = await loadTs('mascote');
const cali = await loadTs('cali');
const contexto = await loadTs('contexto-tela');
const formato = await loadTs('format');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const data = demo.buildDemoData();
// Aniversário demo derivado: capitania hoje, gerente em 6 dias.
const [ty, tm, td] = formato.civilToday().split('-').map(Number);
const birthday = (offset) => {
  const date = new Date(Date.UTC(ty, tm - 1, td + offset));
  return { birth_day: date.getUTCDate(), birth_month: date.getUTCMonth() + 1 };
};
data.member_birthdays = [
  { member_id: 'm-capitania', ...birthday(0) },
  { member_id: 'm-gerente', ...birthday(6) },
  { member_id: 'm-membro', ...birthday(45) },
];
const actorOf = (id) => cali.caliActor(data.members.find((m) => m.id === id));
const membro = actorOf('m-membro');
const lider = actorOf('m-lider');
const gerente = actorOf('m-gerente');
const capitania = actorOf('m-capitania');
const trainee = actorOf('m-trainee');
const geral = [{ kind: 'geral', label: 'Geral' }];
const ask = (actor, question, refs = geral) =>
  cali.answerLocal(data, actor, question, 'automatico', refs);

check('catálogo de leitura cobre as áreas novas e o servidor carrega cada uma', () => {
  const names = cali.READ_TOOLS.map((t) => t.name);
  for (const name of ['lembretes', 'regulamento', 'temporadas', 'cad',
    'oficina', 'testes', 'prototipos', 'administracao']) {
    assert.ok(names.includes(name), name);
  }
  const server = read('lib/cali-context-server.ts');
  const block = server.slice(
    server.indexOf('TOOL_TABLES_BY_TOOL'),
    server.indexOf('TOOLS_NEEDING_MEMBERS'));
  const keys = [...block.matchAll(/^  (\w+):/gm)].map((m) => m[1]);
  assert.deepEqual([...keys].sort(), [...names].sort());
  for (const table of ['member_personal_data', 'member_health_data',
    'member_emergency_contacts', 'driver_records', 'candidates',
    'sponsor_contacts']) {
    assert.ok(!block.includes(`'${table}'`), table);
  }
  assert.ok(!/naab/i.test(block));
  // Lembrete entra só na ferramenta de lembretes, com recorte próprio.
  assert.equal((block.match(/'reminders'/g) ?? []).length, 1);
});

check('lembretes só de quem pergunta, vencido e semana', () => {
  const a = ask(membro, 'Quais lembretes meus estão vencidos?');
  assert.ok(a.toolsUsed.includes('lembretes'));
  assert.match(a.markdown, /Lembrete vencido \[DEMO\]/);
  assert.doesNotMatch(a.markdown, /Cobrar cotação|Revisar documentos da próxima/);
  const b = ask(capitania, 'Quais lembretes meus vencem nos próximos 7 dias?');
  assert.ok(b.toolsUsed.includes('lembretes'));
  assert.doesNotMatch(b.markdown, /Lembrete vencido/);
  const semAtor = cali.runReadTools(
    data, cali.caliActor(null), ['lembretes'],
    'Quais lembretes meus estão vencidos?', geral);
  assert.doesNotMatch(semAtor[0].markdown, /Lembrete vencido/);
});

check('regulamento para trainee: metadados, tópicos e link, sem regra inventada', () => {
  const a = ask(trainee, 'O que o regulamento diz sobre freio?');
  assert.ok(a.toolsUsed.includes('regulamento'));
  assert.deepEqual(a.deniedTools, []);
  assert.match(a.markdown, /Regulamento/);
  assert.match(a.markdown, /freios:/);
  assert.match(a.markdown, /texto do PDF oficial não é lido nem resumido/);
  assert.ok(a.citations.some((c) => c.href === '/regulamento'));
  assert.deepEqual(cali.detectMissingAreas('O que o regulamento diz?'), []);
});

check('trajetória, aniversário dia e mês, núcleo e ingresso no diretório', () => {
  const a = ask(membro, 'Qual é a trajetória do Líder Demo na equipe?');
  assert.ok(a.toolsUsed.includes('membros_diretorio'));
  assert.match(a.markdown, /Trajetória:/);
  assert.match(a.markdown, /Líder \[DEMO\]/);
  assert.match(a.markdown, /ingresso \d{4}/);
  const b = ask(membro, 'Quem faz aniversário hoje?');
  assert.match(b.markdown, /Capitania Demo/);
  assert.doesNotMatch(b.markdown, /Gerente Demo/);
  assert.match(b.markdown, /aniversário \d{2}\/\d{2}/);
  assert.doesNotMatch(b.markdown, /aniversário \d{2}\/\d{2}\/\d{4}/);
  const c = ask(membro, 'Quem está no núcleo Financeiro, Compras e Logística?');
  assert.match(c.markdown, /Financeiro, Compras e Logística/);
  assert.match(c.markdown, /liderança/);
  const d = ask(membro, 'Quais membros ativos estão sem subsistema?');
  assert.ok(d.toolsUsed.includes('membros_diretorio'));
  assert.match(d.markdown, /sem subsistema/);
});

check('temporadas: atual, próxima, pendência e filtro por ano', () => {
  const a = ask(trainee, 'Qual é a temporada atual e o período dela?');
  assert.ok(a.toolsUsed.includes('temporadas'));
  assert.match(a.markdown, /Temporada atual/);
  assert.match(a.markdown, /Próxima:|Sem próxima/);
  const year = data.seasons[1].year;
  const b = ask(membro, `Quais projetos são de ${year}?`);
  assert.ok(b.toolsUsed.includes('projetos'));
  const c = ask(membro, `Quais competições foram em ${year}?`);
  assert.ok(c.toolsUsed.includes('competicoes'));
  assert.match(c.markdown, new RegExp(`em ${year}`));
});

check('RIC completo: autor, adotante, template, checklist, pauta, decisão, histórico, materiais e votos', () => {
  const a = ask(membro, 'Detalhe a ideia RIC 2: autor, adotante, checklist, materiais e votos');
  assert.ok(a.toolsUsed.includes('ideias'));
  assert.match(a.markdown, /Autor: Membro Demo/);
  assert.match(a.markdown, /adotante: Líder Demo/);
  assert.match(a.markdown, /Checklist do avaliador:/);
  assert.match(a.markdown, /Materiais: apresentacao-bancada-freios-demo\.pdf/);
  assert.doesNotMatch(a.markdown, /ideias\/idea-2\/demo-apresentacao/);
  assert.match(a.markdown, /votos: 2/);
  assert.match(a.markdown, /Histórico:/);
  const b = ask(membro, 'Qual foi a decisão e o feedback da ideia RIC 3?');
  assert.match(b.markdown, /Decisão: aprovada/);
  const c = ask(membro, 'Quais ideias minhas estão em andamento no RIC?');
  assert.match(c.markdown, /Bancada de teste de freios/);
  const d = ask(membro, 'Como exporto a planilha do RIC?');
  assert.match(d.markdown, /menu Planilha/);
});

check('cronogramas C1 a C5 inteiros', () => {
  const a = ask(membro, 'Como está o cronograma C1 a C5, com linha de base e WIP?');
  assert.ok(a.toolsUsed.includes('cronogramas'));
  for (const term of [/data alvo/, /origem/, /Catálogo de marcos/,
    /Vínculo RIC e projeto/, /linha de base|Sem linha de base|sem linha de base/,
    /Semana/, /WIP por subsistema/, /Capacidade/, /Compras no cronograma/]) {
    assert.match(a.markdown, term);
  }
});

check('CAD: cena contada separada das peças associadas', () => {
  const a = ask(membro, 'Quantas peças tem o atual CAD?');
  assert.ok(a.toolsUsed.includes('cad'));
  // Total da cena gravado no registro, nao o zero das associadas.
  assert.match(a.markdown, /Peças na cena do modelo atual\*\*: 42 no total/);
  assert.match(a.markdown, /30 nomeadas, 7 genéricas e 5 sem nome/);
  assert.match(a.markdown,
    /Peças associadas a registros da plataforma\*\*: 3, 1 nomeadas, 1 genéricas e 1 sem nome/);
  assert.doesNotMatch(a.markdown, /0 peças/);
  // Peca do CAD nao e peca de estoque na mesma resposta.
  assert.ok(!cali.detectReadTools(
    'Quantas peças tem o atual CAD?', 'geral').includes('estoque'));
  assert.ok(cali.detectReadTools(
    'Quantas peças tem em estoque?', 'geral').includes('estoque'));
  assert.match(a.markdown, /unidade mm/);
  assert.match(a.markdown, /Associações por tipo/);
  // Modelo ainda nao contado declara a falta, nunca zero.
  const semContagem = {
    ...data,
    cad_models: data.cad_models.map((m) => ({
      ...m, part_count: null, parts_named: null,
      parts_generic: null, parts_unnamed: null,
    })),
    cad_component_links: [],
  };
  const b = cali.answerLocal(semContagem, membro,
    'Quantas peças tem o atual CAD?', 'automatico', geral);
  assert.match(b.markdown, /ainda não contadas no registro/);
  assert.match(b.markdown, /não é zero/);
  assert.doesNotMatch(b.markdown, /\*\*: 0 no total/);
  const negado = ask(trainee, 'Quais peças sem nome existem no CAD?');
  assert.ok(negado.deniedTools.includes('cad'));
  assert.doesNotMatch(negado.markdown, /Tubo principal/);
});

check('oficina e ferramentas: situação, responsável, manutenção e comigo', () => {
  const a = ask(lider, 'Quais ferramentas estão em manutenção ou indisponíveis?');
  assert.ok(a.toolsUsed.includes('oficina'));
  assert.match(a.markdown, /Paquímetro digital/);
  const b = ask(lider, 'Quais ferramentas estão sob minha responsabilidade?');
  assert.match(b.markdown, /Máquina de solda MIG/);
  assert.doesNotMatch(b.markdown, /Torquímetro \[DEMO\]: disponível/);
  const negado = ask(trainee, 'Quais ferramentas estão em manutenção?');
  assert.ok(negado.deniedTools.includes('oficina'));
});

check('testes e não conformidades, requisito declarado', () => {
  const a = ask(membro, 'Quais pendências de testes e validações existem?');
  assert.ok(a.toolsUsed.includes('testes'));
  assert.match(a.markdown, /Teste de frenagem/);
  assert.match(a.markdown, /Solda com porosidade/);
  assert.match(a.markdown, /Requisitos: sem coleção/);
  const negado = ask(trainee, 'Quais validações estão pendentes?');
  assert.ok(negado.deniedTools.includes('testes'));
});

check('protótipos e subsistemas como entidade, liderança e sem líder', () => {
  const a = ask(membro, 'Qual é o protótipo mais recente e como ele está?');
  assert.ok(a.toolsUsed.includes('prototipos'));
  assert.match(a.markdown, /Protótipo 4x4/);
  assert.match(a.markdown, /especificações do legado/);
  assert.match(a.markdown, /participações em competição/);
  const b = ask(membro, 'Quem lidera cada subsistema?');
  assert.match(b.markdown, /Subsistemas/);
  assert.match(b.markdown, /liderança:/);
  const c = ask(membro, 'Quais subsistemas estão sem líder?');
  assert.match(c.markdown, /sem líder cadastrado/);
});

check('movimentações de estoque e quem está com o quê', () => {
  const a = ask(membro, 'Quais movimentações de estoque recentes existem e quem está com o quê?');
  assert.ok(a.toolsUsed.includes('estoque'));
  assert.match(a.markdown, /Movimentações de estoque/);
  assert.match(a.markdown, /retirada de 30/);
  assert.match(a.markdown, /Quem está com o quê/);
  assert.match(a.markdown, /Líder Demo com 30/);
  const b = ask(lider, 'O que eu retirei do estoque recentemente e ainda não devolvi?');
  assert.match(b.markdown, /Movimentações de estoque \(suas\)/);
});

check('compras com datas, risco, fornecedor, quantidade, vínculo e aprovação', () => {
  const a = ask(lider, 'Quais compras têm risco de entrega?');
  assert.ok(a.toolsUsed.includes('compras'));
  assert.match(a.markdown, /Tubos de aço/);
  assert.match(a.markdown, /risco: entrega 4 dia\(s\) depois/);
  assert.match(a.markdown, /fornecedor Fornecedor de tubos/);
  assert.match(a.markdown, /quantidade 12 m/);
  assert.match(a.markdown, /projeto Chassi/);
  const b = ask(membro, 'Como estão as minhas solicitações de compra em aberto?');
  assert.match(b.markdown, /Pastilhas e fluido/);
  assert.match(b.markdown, /aprovada em/);
  assert.doesNotMatch(b.markdown, /Tubos de aço para o chassi/);
  const c = ask(lider, 'Quais cotações de compra existem?');
  assert.match(c.markdown, /Comparação de cotações: sem coleção/);
});

check('financeiro busca, ano e tipo só com acesso completo', () => {
  // Gerente Demo lidera o núcleo Financeiro com Gestão principal.
  // Líder Demo participa do núcleo com Estrutura principal: sem
  // segunda liderança, fica no agregado.
  const a = ask(gerente, 'Busca lançamentos de despesa com pastilhas no financeiro');
  assert.ok(a.toolsUsed.includes('financeiro'));
  assert.match(a.markdown, /Busca de lançamentos/);
  assert.match(a.markdown, /Pastilhas de freio/);
  const b = ask(membro, 'Busca lançamentos de despesa com pastilhas no financeiro');
  assert.match(b.markdown, /Busca por lançamento.*restrita/);
  assert.doesNotMatch(b.markdown, /Pastilhas de freio \[DEMO\]/);
  const c = ask(gerente, 'Quantos lançamentos previstos estão vencidos?');
  assert.match(c.markdown, /previstos vencidos/);
});

check('patrocínios busca por empresa, ano, histórico e contato fora', () => {
  const a = ask(membro, 'Quais patrocinadores estão em negociação?');
  assert.ok(a.toolsUsed.includes('patrocinios'));
  assert.match(a.markdown, /Empresa A/);
  assert.doesNotMatch(a.markdown, /Empresa C \[DEMO\]: ativo/);
  const b = ask(membro, 'Busca patrocínio da Empresa C, plano e contrapartidas');
  assert.match(b.markdown, /Empresa C/);
  assert.match(b.markdown, /Plano Platina/);
  assert.match(b.markdown, /Contato de patrocinador nunca entra/);
  assert.doesNotMatch(b.markdown, /@|contato.*demo/i);
});

check('competições busca, checklist com itens e notas', () => {
  const a = ask(membro, 'Qual é a próxima competição e o que falta no checklist de box?');
  assert.ok(a.toolsUsed.includes('competicoes'));
  assert.match(a.markdown, /Checklist de box no recorte/);
  const b = ask(membro, 'Quais notas cadastradas existem nas competições?');
  assert.match(b.markdown, /Notas cadastradas|Nenhuma nota cadastrada/);
});

check('calendário unificado com tarefas e marcos', () => {
  const a = ask(membro, 'Quais eventos, tarefas com prazo e marcos vêm aí no calendário?');
  assert.ok(a.toolsUsed.includes('calendario'));
  assert.match(a.markdown, /Calendário unificado/);
  assert.match(a.markdown, /eventos, \d+ tarefas com prazo, \d+ marcos/);
});

check('administração agregada só contagem e estado, com negação', () => {
  const a = ask(capitania, 'Quantos cadastros aguardam aprovação na administração?');
  assert.ok(a.toolsUsed.includes('administracao'));
  assert.match(a.markdown, /Cadastros aguardando aprovação: \*\*1\*\*/);
  assert.match(a.markdown, /Solicitações de cargo visíveis para você: 1 pendentes/);
  assert.doesNotMatch(a.markdown, /Cadastro Pendente Demo|Trainee Demo/);
  const negado = ask(membro, 'Quantos cadastros aguardam aprovação na administração?');
  assert.ok(negado.deniedTools.includes('administracao'));
  assert.doesNotMatch(negado.markdown, /Cadastros aguardando aprovação: \*\*1/);
});

check('NAAB, pilotos e candidatos seguem fora por desenho', () => {
  for (const [question, area] of [
    ['O que foi registrado no NAAB?', 'naab'],
    ['Qual a habilitação dos pilotos?', 'pilotos'],
    ['Quantos candidatos aguardam triagem?', 'candidatos'],
  ]) {
    const missing = cali.detectMissingAreas(question);
    assert.ok(missing.some((item) => item.area === area && item.excluded), area);
    const a = ask(capitania, question);
    assert.deepEqual(a.toolsUsed, [], question);
    assert.match(a.markdown, /fora do CalangoGPT por desenho/);
  }
});

check('declaração de falta atualizada: área coberta não declara falta', () => {
  for (const question of [
    'O que o regulamento diz sobre freio?',
    'Quais lembretes meus estão vencidos?',
    'Qual é a trajetória dela?',
    'Qual é a temporada atual?',
    'Quais peças sem nome existem no CAD?',
    'Quais ferramentas estão em manutenção?',
    'Quais validações estão pendentes?',
    'Quantos cadastros aguardam na administração?',
  ]) {
    assert.deepEqual(cali.detectMissingAreas(question), [], question);
    assert.ok(cali.hasReadIntent(question), question);
  }
  const pending = cali.PENDING_SOURCES.join('\n');
  assert.match(pending, /Texto do PDF do Regulamento/);
  assert.match(pending, /NAAB \(fora por desenho\)/);
  assert.doesNotMatch(pending, /Regulamento: sem ferramenta/);
  assert.doesNotMatch(pending, /Lembretes: sem ferramenta/);
});

check('toda dica e sugestão cai em ferramenta executável ou falta declarada', () => {
  for (const [id, question] of Object.entries(mascote.TIP_QUESTIONS)) {
    assert.ok(
      cali.detectMissingAreas(question).length > 0
        || cali.hasReadIntent(question),
      `dica ${id}: ${question}`);
  }
  for (const suggestion of cali.SUGGESTION_CATALOG) {
    assert.ok(cali.hasReadIntent(suggestion.question), suggestion.question);
    assert.deepEqual(
      cali.detectMissingAreas(suggestion.question), [], suggestion.question);
  }
  for (const id of ['regulamento-versao', 'temporada-pendente',
    'cronograma-risco', 'cad-sem-nome']) {
    assert.ok(mascote.TIP_QUESTIONS[id], id);
  }
});

check('especialidade de tela das áreas novas', () => {
  const has = (permission) => capitania.has(permission);
  assert.equal(contexto.screenContext({
    pathname: '/regulamento', aba: 'regulamento', has,
  }).suggestedSpecialty, 'competicao');
  assert.equal(contexto.screenContext({
    pathname: '/engenharia', aba: 'modelo-cad', has,
  }).suggestedSpecialty, 'engenharia');
  assert.equal(contexto.screenContext({
    pathname: '/inicio', aba: 'lembretes', has,
  }).suggestedSpecialty, 'gestao');
  assert.equal(contexto.screenContext({
    pathname: '/administracao', aba: 'administracao', has,
  }).suggestedSpecialty, 'gestao');
});

check('documento do CalangoGPT declara a cobertura G2 sem travessão novo', () => {
  const doc = read('docs/calangogpt.md');
  assert.match(doc, /0064/);
  assert.match(doc, /onda G2/);
  assert.match(doc, /lembretes próprios/i);
  assert.match(doc, /Regulamento é hub próprio/);
  assert.match(doc, /Mapa de Dependências\s*\nmora em Projetos/);
});

check('Oi responde social, sem ferramenta, cartão ou citação', () => {
  const a = ask(membro, 'Oi');
  assert.deepEqual(a.toolsUsed, []);
  assert.deepEqual(a.citations, []);
  assert.deepEqual(a.cards, []);
  assert.doesNotMatch(a.markdown, /Panorama|membros ativos|diretório/);
  assert.deepEqual(cali.detectReadTools('Oi', 'geral'), []);
  assert.ok(cali.detectReadTools(
    'Oi, quantas atividades estão atrasadas?', 'geral').length > 0);
});

console.log(`\n${passed} verificações da onda G2 do CalangoGPT aprovadas.`);

