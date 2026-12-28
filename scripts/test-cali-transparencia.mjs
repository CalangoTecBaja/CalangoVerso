// CalangoGPT Fase 8 (UX/transparência/base de conhecimento): citações
// numeradas clicáveis, limites restantes sem número inventado, indexação
// só de fonte publicada respeitando a permissão da fonte, estado da
// indexação, plano de reindexação e sugestões contextuais por tela.
// Puro: sem navegador, sem Supabase, sem provedor.
// Uso: npm run test:cali-transparencia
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
const tmp = mkdtempSync(join(tmpdir(), 'cali-transparencia-'));
prepararModulosPuros(root, tmp);
const read = (rel) => lerFonteExpandida(root, rel);

async function loadTs(relPath, outName) {
  let source = readFileSync(join(root, relPath), 'utf8')
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  for (const mod of ['csv', 'format', 'graph', 'members', 'permissions', 'hierarquia', 'projects',
    'schedule', 'types', 'birthdays', 'provas-competicao', 'patrocinios', 'financeiro', 'ric', 'demo-data', 'cali']) {
    source = source.replaceAll(`from './${mod}'`, `from './${mod}.mjs'`);
  }
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/format.ts', 'format.mjs');
await loadTs('lib/schedule.ts', 'schedule.mjs');
await loadTs('lib/projects.ts', 'projects.mjs');
await loadTs('lib/birthdays.ts', 'birthdays.mjs');
await loadTs('lib/permissions.ts', 'permissions.mjs');
await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
await loadTs('lib/csv.ts', 'csv.mjs');
await loadTs('lib/members.ts', 'members.mjs');
await loadTs('lib/graph.ts', 'graph.mjs');
await loadTs('lib/provas-competicao.ts', 'provas-competicao.mjs');
await loadTs('lib/patrocinios.ts', 'patrocinios.mjs');
await loadTs('lib/financeiro.ts', 'financeiro.mjs');
const cali = await loadTs('lib/cali.ts', 'cali.mjs');
const demo = await loadTs('lib/demo-data.ts', 'demo-data.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const actorWith = (permissions) => {
  const set = new Set(permissions);
  return {
    member: { id: 'u1', roles: [], subsystem_ids: [], status: 'ativo' },
    has: (p) => set.has(p),
  };
};
const ALL_KNOWLEDGE = actorWith([
  'ai.use', 'ai.use_internal_tools', 'ai.manage_knowledge',
  'knowledge.view', 'engineering.view', 'announcements.view',
  'projects.view', 'inventory.view', 'finance.view', 'purchases.view',
  'calendar.view', 'competitions.view', 'members.view_directory',
  'dashboard.view',
]);

// --- Citações numeradas -----------------------------------------------------

check('numberCitations deduplica, mascara sensível e preserva ordem', () => {
  const out = cali.numberCitations([
    { kind: 'interno', label: 'Tarefa A', href: '/projetos?tarefa=1' },
    { kind: 'interno', label: 'Tarefa A', href: '/projetos?tarefa=1' },
    { kind: 'interno', label: 'Contato a@b.com', href: '/equipe' },
    { kind: 'documento', label: '  ', href: '/x' },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].label, 'Tarefa A');
  assert.doesNotMatch(out[1].label, /a@b\.com/);
});

check('annotateCitations marca [n] após o registro, fora de código', () => {
  const citations = [
    { kind: 'interno', label: 'Freio dianteiro', href: '/projetos' },
    { kind: 'documento', label: 'Relatório do chassi', href: '/engenharia' },
  ];
  const md = '- **Freio dianteiro** — bloqueado\n'
    + '- Relatório do chassi em revisão\n'
    + '```\nFreio dianteiro em código não anota de novo\n```';
  const out = cali.annotateCitations(md, citations);
  assert.match(out, /\*\*Freio dianteiro\*\* \[1\] — bloqueado/);
  assert.match(out, /Relatório do chassi \[2\] em revisão/);
  assert.equal((out.match(/\[1\]/g) ?? []).length, 1);
});

check('annotateCitations não inventa marcador sem menção ao registro', () => {
  const out = cali.annotateCitations('Texto sem o registro citado.', [
    { kind: 'interno', label: 'Registro ausente', href: '/projetos' },
  ]);
  assert.doesNotMatch(out, /\[\d+\]/);
});

check('resposta local cita [n] e cada fonte tem href clicável', () => {
  const data = demo.buildDemoData();
  const membro = cali.caliActor(data.members.find((m) => m.id === 'm-membro'));
  const a = cali.answerLocal(
    data, membro, 'Quais itens estão abaixo do estoque mínimo?',
    'automatico', [{ kind: 'geral', label: 'Geral' }]);
  assert.ok(a.citations.length > 0);
  assert.ok(a.citations.every((c) => c.href?.startsWith('/')));
  assert.match(a.markdown, /\[\d+\]/);
  // Todo [n] do texto existe na lista de fontes.
  for (const m of a.markdown.matchAll(/\[(\d+)\]/g)) {
    assert.ok(Number(m[1]) >= 1 && Number(m[1]) <= a.citations.length, m[0]);
  }
});

// --- Limites restantes ------------------------------------------------------

check('limites: restante diário e orçamento calculados sem inventar', () => {
  const limits = cali.computeCaliLimits({
    dailyLimit: 200, providerUsedToday: 37,
    monthlyBudgetUsd: 10, budgetSpentKnownUsd: 2.5, budgetUnknownCount: 0,
  });
  assert.equal(limits.providerRemainingToday, 163);
  assert.equal(limits.budgetRemainingUsd, 7.5);
  const lines = cali.describeCaliLimits(limits).join('\n');
  assert.match(lines, /restam 163/);
  assert.match(lines, /restam US\$ 7\.50/);
  assert.match(lines, /Modo local não consome/);
});

check('limites: custo desconhecido => restante null declarado', () => {
  const limits = cali.computeCaliLimits({
    dailyLimit: 200, providerUsedToday: 200,
    monthlyBudgetUsd: 10, budgetSpentKnownUsd: 1, budgetUnknownCount: 3,
  });
  assert.equal(limits.providerRemainingToday, 0);
  assert.equal(limits.budgetRemainingUsd, null);
  assert.match(cali.describeCaliLimits(limits).join('\n'),
    /restante não calculável/);
});

check('limites: indisponível não mostra número presumido', () => {
  const lines = cali.describeCaliLimits(cali.CALI_LIMITS_UNAVAILABLE).join('\n');
  assert.match(lines, /não verificados/);
  assert.doesNotMatch(lines, /restam \d/);
  const semTeto = cali.computeCaliLimits({
    dailyLimit: 50, providerUsedToday: null,
    monthlyBudgetUsd: null, budgetSpentKnownUsd: null,
    budgetUnknownCount: null,
  });
  assert.equal(semTeto.providerRemainingToday, null);
  assert.match(cali.describeCaliLimits(semTeto).join('\n'),
    /sem teto configurado/);
});

// --- Base de conhecimento: só publicado, permissão da fonte ----------------

const kbData = {
  knowledge_articles: [
    { id: 'a-pub', title: 'Artigo publicado', body: 'procedimento de torque publicado', category: 'Procedimentos', is_published: true },
    { id: 'a-rasc', title: 'Artigo rascunho secreto', body: 'segredo nao publicado', category: 'Procedimentos', is_published: false },
  ],
  documents: [
    { id: 'd-aprov', title: 'Desenho aprovado', doc_type: 'Desenho', version: 'v1.0', status: 'Aprovado', notes: 'torque aprovado' },
    { id: 'd-rev', title: 'Documento em revisao', doc_type: 'Relatório', version: 'v0.3', status: 'Em revisão', notes: 'segredo em revisao' },
    { id: 'd-rasc', title: 'Documento rascunho', doc_type: 'Relatório', version: 'v0.1', status: 'Rascunho', notes: 'segredo rascunho' },
    { id: 'd-obs', title: 'Documento obsoleto', doc_type: 'Relatório', version: 'v0.9', status: 'Obsoleto', notes: 'segredo obsoleto' },
  ],
  announcements: [
    { id: 'c-pub', title: 'Comunicado publicado', body: 'mutirao sabado', category: 'Geral' },
    { id: 'c-rasc', title: 'Comunicado rascunho', body: 'segredo comunicado', category: 'Rascunho CalangoGPT' },
  ],
  ai_knowledge_chunks: [],
};

check('índice só de fonte publicada (artigo/documento Aprovado/comunicado)', () => {
  const chunks = cali.buildKnowledgeIndex(kbData, ALL_KNOWLEDGE);
  const titles = chunks.map((c) => c.title);
  assert.ok(titles.includes('Artigo publicado'));
  assert.ok(titles.includes('Desenho aprovado'));
  assert.ok(titles.includes('Comunicado publicado'));
  for (const forbidden of ['Artigo rascunho secreto', 'Documento em revisao',
    'Documento rascunho', 'Documento obsoleto', 'Comunicado rascunho']) {
    assert.ok(!titles.includes(forbidden), forbidden);
  }
  assert.doesNotMatch(chunks.map((c) => c.content).join(' '), /segredo/);
  for (const c of chunks) {
    assert.equal(c.required_permission,
      cali.KNOWLEDGE_SOURCE_PERMISSION[c.source_type]);
  }
});

check('quem não vê a fonte não recebe o trecho (permissão antes de recuperar)', () => {
  const semEngenharia = actorWith(['ai.use', 'knowledge.view', 'announcements.view']);
  const chunks = cali.buildKnowledgeIndex(kbData, semEngenharia);
  assert.ok(!chunks.some((c) => c.source_type === 'documento'));
  // Mesmo com o retrato completo em mãos, a busca filtra pela permissão.
  const full = cali.buildKnowledgeIndex(kbData, ALL_KNOWLEDGE);
  const hits = cali.searchChunks(full, semEngenharia, 'torque aprovado');
  assert.ok(!hits.some((h) => h.chunk.source_type === 'documento'));
  const semNada = actorWith(['ai.use']);
  assert.equal(cali.searchChunks(full, semNada, 'torque').length, 0);
});

check('isChunkSourceIndexable: matriz publicado × despublicado × ausente', () => {
  assert.equal(cali.isChunkSourceIndexable('artigo', { is_published: true }), true);
  assert.equal(cali.isChunkSourceIndexable('artigo', { is_published: false }), false);
  assert.equal(cali.isChunkSourceIndexable('documento', { status: 'Aprovado' }), true);
  assert.equal(cali.isChunkSourceIndexable('documento', { status: 'Em revisão' }), false);
  assert.equal(cali.isChunkSourceIndexable('comunicado', { category: 'Geral' }), true);
  assert.equal(cali.isChunkSourceIndexable('comunicado', { category: 'Rascunho CalangoGPT' }), false);
  assert.equal(cali.isChunkSourceIndexable('artigo', null), false);
  assert.equal(cali.isChunkSourceIndexable('financeiro', {}), false);
});

// --- Estado da indexação + plano de reindexação -----------------------------

const derived = cali.buildKnowledgeIndex(kbData, ALL_KNOWLEDGE);
const persistedFrom = (chunks) => chunks.map((c, i) => ({
  ...c, id: `chunk-${i}`, created_at: '2026-12-24T10:00:00Z',
  updated_at: '2026-12-24T10:00:00Z',
}));

check('estado: indexado quando retrato == derivado publicado', () => {
  const data = { ...kbData, ai_knowledge_chunks: persistedFrom(derived) };
  const states = cali.knowledgeSourceStates(data, ALL_KNOWLEDGE);
  assert.ok(states.length >= 3);
  assert.ok(states.every((s) => s.state === 'indexado'));
  assert.ok(states.every((s) => s.lastIndexedAt));
});

check('estado: aguardando gravação e desatualizado são visíveis', () => {
  const semRetrato = cali.knowledgeSourceStates(kbData, ALL_KNOWLEDGE);
  assert.ok(semRetrato.every((s) => s.state === 'nao_gravado'));
  const stale = persistedFrom(derived).map((c) => (
    c.source_id === 'a-pub' ? { ...c, content: 'texto antigo' } : c));
  const states = cali.knowledgeSourceStates(
    { ...kbData, ai_knowledge_chunks: stale }, ALL_KNOWLEDGE);
  assert.equal(
    states.find((s) => s.sourceId === 'a-pub')?.state, 'desatualizado');
});

check('estado: órfão de despublicado não vaza título para quem não gerencia', () => {
  const orphan = {
    id: 'chunk-orfao', source_type: 'artigo', source_id: 'a-rasc',
    title: 'Artigo rascunho secreto', section: 'Procedimentos',
    content: 'segredo nao publicado', required_permission: 'knowledge.view',
    subsystem_id: null, created_at: '2026-12-24T10:00:00Z',
  };
  const data = {
    ...kbData,
    ai_knowledge_chunks: [...persistedFrom(derived), orphan],
  };
  const manager = cali.knowledgeSourceStates(data, ALL_KNOWLEDGE);
  assert.equal(manager.find((s) => s.sourceId === 'a-rasc')?.state, 'orfao');
  const reader = actorWith([
    'ai.use', 'knowledge.view', 'engineering.view', 'announcements.view']);
  const readerStates = cali.knowledgeSourceStates(data, reader);
  assert.ok(!readerStates.some((s) => s.title.includes('secreto')));
  assert.ok(readerStates.some((s) => s.state === 'orfao'));
  // Trecho de fonte sem a permissão do leitor nem entra no estado.
  const docOrphan = {
    ...orphan, id: 'chunk-doc', source_type: 'documento',
    source_id: 'd-rev', title: 'Documento em revisao',
    required_permission: 'engineering.view',
  };
  const semEng = actorWith(['ai.use', 'knowledge.view']);
  const hidden = cali.knowledgeSourceStates(
    { ...kbData, ai_knowledge_chunks: [docOrphan] }, semEng);
  assert.ok(!hidden.some((s) => s.sourceId === 'd-rev'
    || s.title.includes('revisao')));
});

check('plano de reindexação: diferença, órfão removido, sem permissão preservado', () => {
  const persisted = persistedFrom(derived);
  const orphan = {
    id: 'chunk-orfao', source_type: 'artigo', source_id: 'a-rasc',
    title: 'Artigo rascunho secreto', content: 'segredo',
    required_permission: 'knowledge.view', subsystem_id: null,
    created_at: '2026-12-24T10:00:00Z',
  };
  const foreign = {
    id: 'chunk-foreign', source_type: 'documento', source_id: 'd-outro',
    title: 'Doc de outra permissão', content: 'x',
    required_permission: 'engineering.view', subsystem_id: null,
    created_at: '2026-12-24T10:00:00Z',
  };
  const semEng = actorWith([
    'ai.use', 'ai.manage_knowledge', 'knowledge.view', 'announcements.view']);
  const derivedSemEng = cali.buildKnowledgeIndex(kbData, semEng);
  const plan = cali.planKnowledgeReindex(
    derivedSemEng, [...persisted, orphan, foreign], semEng);
  assert.equal(plan.toCreate.length, 0);
  assert.ok(plan.toDeleteIds.includes('chunk-orfao'));
  assert.ok(!plan.toDeleteIds.includes('chunk-foreign'));
  assert.ok(plan.preserved >= 1);
  assert.ok(plan.unchanged >= 2);
  // Fonte nova publicada => entra no plano de criação.
  const planNovo = cali.planKnowledgeReindex(derived, [], ALL_KNOWLEDGE);
  assert.equal(planNovo.toCreate.length, derived.length);
  assert.equal(planNovo.toDeleteIds.length, 0);
});

// --- Sugestões contextuais por tela -----------------------------------------

check('sugestões contextuais respeitam permissão e não carregam dado', () => {
  const semFinanceiro = actorWith([
    'ai.use', 'projects.view', 'inventory.view', 'knowledge.view']);
  const financeiro = cali.contextualSuggestions('Financeiro', semFinanceiro);
  assert.ok(!financeiro.some((s) => /financeiro realizado/i.test(s.question)));
  const comFinanceiro = cali.contextualSuggestions('Financeiro', ALL_KNOWLEDGE);
  assert.ok(comFinanceiro.some((s) => /financeiro/i.test(s.question)));
  const estoque = cali.contextualSuggestions('/oficina-e-estoque', semFinanceiro);
  assert.ok(estoque.some((s) => /estoque mínimo/i.test(s.question)));
  assert.equal(cali.caliModuleKey('Mapa de Dependências'), 'mapa');
  assert.equal(cali.caliModuleKey('tela desconhecida'), null);
  assert.deepEqual(cali.contextualSuggestions('tela desconhecida', ALL_KNOWLEDGE), []);
  for (const hint of ['Dashboard', 'Projetos', 'Estoque', 'Financeiro',
    'Documentação', 'Mapa de Dependências', 'Competições']) {
    for (const s of cali.contextualSuggestions(hint, ALL_KNOWLEDGE)) {
      assert.doesNotMatch(s.question, /R\$|\d{2}\/\d{2}|@/, s.question);
    }
  }
});

check('suggestionsFor com tela prioriza contextual e mantém teto de 8', () => {
  const s = cali.suggestionsFor(ALL_KNOWLEDGE, 'Estoque');
  assert.equal(s.length, 8);
  assert.match(s[0], /estoque mínimo/i);
  assert.equal(new Set(s).size, s.length);
});

// --- Fronteira no servidor (checagem estática) ------------------------------

check('chat devolve fontes/ferramentas reais do servidor em headers', () => {
  const route = read('app/api/cali/chat/route.ts');
  for (const header of ['x-cali-citations', 'x-cali-tools',
    'x-cali-denied-tools', 'x-cali-internal-context', 'x-cali-specialty']) {
    assert.ok(route.includes(header), header);
  }
  const context = read('lib/cali-context-server.ts');
  assert.ok(context.includes('fontes_numeradas'));
  assert.ok(context.includes('loadCaliLimitsStatus'));
});

check('status expõe limites do servidor; demo declara indisponível', () => {
  const route = read('app/api/cali/status/route.ts');
  assert.ok(route.includes('loadCaliLimitsStatus'));
  assert.ok(route.includes('CALI_LIMITS_UNAVAILABLE'));
});

check('embeddings revalidam fonte publicada e permissão exata', () => {
  const route = read('app/api/cali/embeddings/route.ts');
  const semantica = read('lib/cali-semantica-server.ts');
  assert.ok(semantica.includes('isChunkSourceIndexable'));
  assert.ok(semantica.includes('KNOWLEDGE_SOURCE_PERMISSION'));
  assert.ok(semantica.includes("'knowledge_articles'"));
  assert.ok(semantica.includes("'documents'"));
  assert.ok(route.includes('semanticSearchServer'));
  assert.ok(route.includes('indexChunkEmbeddings'));
});

check('migration 0024 invalida trecho e está anexada à baseline', () => {
  const mig = read('supabase/migrations/0024_calangogpt_base_conhecimento.sql');
  for (const needle of [
    'invalidate_ai_chunks_article', 'invalidate_ai_chunks_document',
    'invalidate_ai_chunks_announcement', "status = 'Aprovado'",
    'is_published', 'Rascunho CalangoGPT',
    'required_permission is distinct from',
  ]) assert.ok(mig.includes(needle), needle);
  const baseline = read('supabase/baseline/0000_baseline.sql');
  assert.ok(baseline.includes(
    '-- ===== 0024_calangogpt_base_conhecimento.sql ====='));
  // Anexada verbatim; a ordem final 0020-0024 é da consolidação do
  // integrador (frentes em paralelo anexam fora de ordem).
  assert.ok(baseline.includes(mig));
});

console.log(`\n${passed} testes de transparência do CalangoGPT passaram.`);
