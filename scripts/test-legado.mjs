// PT2 restante + CP3: fonte sem sobrescrever, linha do tempo e
// conquistas do cadastro, checklist sem duplicar, importações
// guiadas com prévia, migration 0043 e CalangoGPT citando resultado.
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
const tmp = mkdtempSync(join(tmpdir(), 'legado-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relative, dependencies = {}) {
  let source = readFileSync(join(root, relative), 'utf8');
  for (const [from, to] of Object.entries(dependencies)) {
    source = source.replaceAll(from, to);
  }
  source = source.replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
    },
  });
  const out = join(tmp, relative.replaceAll('/', '-').replace(/\.ts$/, '.mjs'));
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/provas-competicao.ts');
const legado = await loadTs('lib/legado.ts', {
  "from './provas-competicao'": "from './lib-provas-competicao.mjs'",
});

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const competitions = [
  { id: 'c19', name: 'Baja SAE Brasil 2019', starts_at: '2019-03-01', status: 'Encerrada', created_at: '2019-01-01' },
  { id: 'c24', name: 'Baja SAE Nordeste 2024', starts_at: '2024-08-01', status: 'Encerrada', created_at: '2024-01-01', source_url: 'https://manual.example/fonte', source_label: 'Fonte manual' },
  { id: 'c25ne', name: 'Baja SAE Nordeste 2025', starts_at: '2025-08-01', status: 'Encerrada', created_at: '2025-01-01' },
];
const entries = [
  { id: 'e19', competition_id: 'c19', prototype_id: 'p19', overall_position: 5, teams_count: 30, total_points: 700, status: 'Competiu', created_at: '2019-03-02' },
  { id: 'e24', competition_id: 'c24', prototype_id: 'p24', overall_position: 2, teams_count: 18, total_points: 820, status: 'Competiu', created_at: '2024-08-02' },
];
const awards = [
  { id: 'a24', entry_id: 'e24', title: 'Troféu teste', award_type: 'Troféu', photo_path: 'premiacoes/c24/x.webp', created_at: '2024-08-02' },
];
const results = [
  { id: 'r24', entry_id: 'e24', event_name: 'Tração', event_kind: 'Dinâmica', position: 3, points: 90, measure: '850 N', measure_value: 850, measure_unit: 'N', status: 'Pontuou', created_at: '2024-08-02' },
];

check('fontes oficiais: sugere por ano e tipo, sem sobrescrever manual', () => {
  const suggestions = legado.sourceSuggestions(competitions);
  assert.equal(suggestions.length, 3);
  const c19 = suggestions.find((row) => row.competition.id === 'c19');
  assert.equal(c19.source.url, 'https://resultados.bajasaebrasil.net/19BR/');
  assert.deepEqual(legado.sourcePatchIfEmpty(c19.competition, c19.source), {
    source_url: 'https://resultados.bajasaebrasil.net/19BR/',
    source_label: 'Resultados oficiais Baja SAE Brasil 2019',
  });
  const c24 = suggestions.find((row) => row.competition.id === 'c24');
  assert.equal(c24.alreadyLinked, true);
  assert.equal(legado.sourcePatchIfEmpty(c24.competition, c24.source), null);
  const c25 = suggestions.find((row) => row.competition.id === 'c25ne');
  assert.equal(c25.source.url, null);
  assert.match(c25.source.pending, /pendência|extrair/i);
});

check('linha do tempo desde 2017 e conquistas só do cadastro', () => {
  const timeline = legado.legacyTimeline({
    seasons: [
      { id: 's19', name: '2019', year: 2019, is_current: false },
      { id: 's24', name: '2024', year: 2024, is_current: false },
    ],
    prototypes: [
      { id: 'p19', name: 'Carro 2019', season_id: 's19', status: 'Aposentado', created_at: '2019-01-01' },
      { id: 'p24', name: 'Carro 2024', season_id: 's24', status: 'Aposentado', created_at: '2024-01-01' },
    ],
    competitions, entries, awards,
  });
  assert.deepEqual(timeline.map((row) => row.year), [2019, 2024, 2025]);
  assert.equal(timeline[1].bestPosition, 2);
  assert.equal(timeline[1].awards.length, 1);
  const summary = legado.legacyAchievements({
    competitions, entries, results, awards,
  });
  assert.equal(summary.disputed, 2);
  assert.equal(summary.bestPosition, 2);
  assert.equal(summary.podiums, 1);
  assert.equal(summary.awardsWithPhoto, 1);
  assert.equal(summary.firstYear, 2019);
});

check('checklist de box: modelo reaplicável sem duplicar', () => {
  assert.ok(legado.BOX_CHECKLIST_TEMPLATE.length >= 10);
  const existing = [{
    id: 'i1', competition_id: 'c24', title: legado.BOX_CHECKLIST_TEMPLATE[0].title,
    category: 'Administração', is_done: true,
    template_key: legado.BOX_CHECKLIST_TEMPLATE[0].template_key,
    created_at: '2024-08-01',
  }];
  const missing = legado.missingBoxChecklistItems(existing);
  assert.equal(missing.length, legado.BOX_CHECKLIST_TEMPLATE.length - 1);
  assert.deepEqual(legado.checklistProgress(existing), {
    done: 1, total: 1, percent: 100,
  });
});

check('gráfico guiado: prévia com valor, duplicado e erro', () => {
  const rows = legado.parseGuidedResults(
    'Tração; Dinâmica; 3; 90; 850; N\nVelocidade máxima; Dinâmica; 4; 80; 42,5; km/h\n; Dinâmica; 0; -1; ;',
    results,
  );
  assert.equal(rows[0].duplicate, true);
  assert.equal(rows[1].measure_value, 42.5);
  assert.equal(rows[1].measure, '42,5 km/h');
  assert.ok(rows[2].error);
});

check('cronograma e disponibilidade: prévia sem importar duplicado', () => {
  const tasks = [{
    id: 't1', title: 'Estudar CVT', subsystem_id: 'sub-powertrain',
    status: 'a_fazer', priority: 'media', assignee_ids: [],
    is_milestone: false, depends_on_ids: [], created_at: '2026-01-01',
  }];
  const taskRows = legado.parseGuidedTasks(
    'Estudar CVT; 10/05/2026; alta\nValidar diferencial; 2026-05-12; média',
    tasks, 'sub-powertrain',
  );
  assert.equal(taskRows[0].duplicate, true);
  assert.equal(taskRows[1].duplicate, false);
  assert.equal(taskRows[1].due_at.slice(0, 10), '2026-05-12');
  const eventRows = legado.parseGuidedEvents(
    'Reunião do subsistema; 14/05/2026; 14/05/2026\nSem data',
    [], 'sub-powertrain',
  );
  assert.equal(eventRows[0].starts_at.slice(0, 10), '2026-05-14');
  assert.match(eventRows[1].error, /sem data/i);
});

check('migration 0043: aditiva, sem semear histórico, baseline anexada', () => {
  const migration = readFileSync(
    join(root, 'supabase/migrations/0043_legado_pt2_cp3.sql'), 'utf8');
  assert.match(migration, /competitions[\s\S]*source_url/);
  assert.match(migration, /create table if not exists public\.prototype_photos/);
  assert.match(migration, /competition_checklists_template_unique/);
  assert.match(migration, /manuais\/%/);
  assert.doesNotMatch(migration, /insert into public\.competitions/i);
  assert.doesNotMatch(migration, /insert into public\.prototypes/i);
  const baseline = readFileSync(
    join(root, 'supabase/baseline/0000_baseline.sql'), 'utf8');
  assert.ok(baseline.includes('0043_legado_pt2_cp3.sql'));
  const status = readFileSync(join(root, 'lib/platform-status.ts'), 'utf8');
  assert.match(status, /SCHEMA_MIGRATION = '0092'/);
});

check('interface: legado, fontes, box, manuais e importação guiada', () => {
  const legacyUi = readFileSync(
    join(root, 'components/modules/legado.tsx'), 'utf8');
  for (const text of [
    'Conquistas por prova',
    'Especificações mínimas',
    'Galeria', 'Checklist de box', 'Gráficos do subsistema',
    'pendência declarada',
  ]) assert.ok(legacyUi.includes(text), text);
  const pt2 = readFileSync(
    join(root, 'components/modules/pt2-subsistema.tsx'), 'utf8');
  for (const text of [
    'bucket privado', 'Registrar destino extraído',
    'Importação guiada do cronograma', 'Nada importa direto',
  ]) assert.ok(pt2.includes(text), text);
});

check('CalangoGPT cita resultado, premiação, fonte e checklist', () => {
  const cali = lerFonteExpandida(root, 'lib/cali.ts');
  assert.match(cali, /Competições e resultados cadastrados/);
  assert.match(cali, /premiações:/);
  assert.match(cali, /checklist de box/);
  const server = readFileSync(join(root, 'lib/cali-context-server.ts'), 'utf8');
  assert.match(server, /competition_entries/);
  assert.match(server, /competition_checklists/);
});

check('R1+R2: ordem, repetição, correções e cadastro único', () => {
  const read = (rel) => lerFonteExpandida(root, rel);
  const engenharia = read('components/modules/engenharia.tsx');
  const equipe = read('components/modules/equipe.tsx');
  const legado = read('components/modules/legado.tsx');
  const participacoes = read('components/modules/participacoes.tsx');
  // Casa única do legado: completo em Competições depois da lista,
  // resumo com link em Protótipos, sem repetir no topo.
  assert.ok(!engenharia.includes('<LegacyOverview'));
  assert.ok(engenharia.includes('<LegacySummaryLine'));
  assert.ok(equipe.indexOf('<LegacyOverview') > equipe.indexOf('<HistoricoEquipe'));
  assert.ok(legado.includes('href="/competicoes"'));
  // Indicadores sem repetir melhor geral e premiações do painel.
  assert.ok(!engenharia.includes("label: 'Melhor colocação geral'"));
  assert.ok(!equipe.includes("label: 'Melhor colocação geral'"));
  assert.ok(!equipe.includes("label: 'Premiações'"));
  // Selo alinhado com a navegação; fonte mora na fila única (CE2).
  assert.ok(equipe.includes("tabHeader('competicoes', 'competicoes')"));
  assert.ok(!equipe.includes('SourceReconciliation'));
  assert.ok(!legado.includes('SourceReconciliation'));
  // Filtro combinado filtra o conjunto inteiro que o número soma.
  assert.ok(engenharia.includes("setStatusFilter(['Em projeto', 'Em construção'])"));
  assert.ok(engenharia.includes("setStatusFilter(['Em testes', 'Competindo'])"));
  assert.ok(engenharia.includes('statusFilter.includes(proto.status)'));
  // Fonte da etapa uma vez; fonte própria junto da geral.
  assert.equal(
    participacoes.split('competition.source_label').length - 1, 1);
  assert.ok(participacoes.includes('entry.source_url !== competition.source_url'));
  // Checklist por tempo: passado recolhido no fim do painel.
  assert.ok(participacoes.includes('{!past && ('));
  assert.ok(participacoes.includes('<CompetitionBoxChecklist competition={competition} />'));
  assert.ok(participacoes.includes('recolhido />'));
  assert.ok(legado.includes('<details'));
  // Gráficos junto das provas, fora de Premiações, barra por prova.
  assert.ok(participacoes.indexOf('<GuidedChartResults')
    < participacoes.indexOf('aria-label="Premiações"'));
  assert.ok(legado.includes('history.count > 1'));
  assert.ok(!legado.includes('const max = Math.max(...chartRows'));
  // Um caminho só para as sete provas: botão abre o editor focado.
  assert.ok(participacoes.includes('onFillEvents'));
  assert.ok(participacoes.includes('focusEvents={focusEvents}'));
  assert.ok(!participacoes.includes('Salvar as sete provas'));
  // Campos das sete só no editor de participação e no cadastro
  // guiado de histórico, sem terceiro caminho no painel.
  assert.equal(
    participacoes.split('<CatalogResultsFields').length - 1, 2);
  // Extensão da capa coerente com os bytes.
  assert.ok(participacoes.includes("coverPhoto.mime === 'image/png' ? 'png'"));
  // Remoções confirmadas e quem/quando no item de box.
  assert.ok(legado.includes('Remove esta foto da galeria'));
  assert.ok(legado.includes('deste checklist'));
  assert.ok(legado.includes('names.member(item.completed_by)'));
  assert.ok(legado.includes('fmtDate(item.completed_at)'));
  // Permissão sem nome técnico na tela das duas abas.
  assert.ok(!participacoes.includes('quem tem competitions.manage'));
  assert.ok(!participacoes.includes('quem tem prototypes.manage'));
});

check('conquistas por prova: tabela por tipo de competição', () => {
  const comps = [
    { id: 'ne15', name: '15ª competição Baja SAE BRASIL - Etapa Nordeste - Powered by Ford', status: 'Encerrada', created_at: '2025-01-01' },
    { id: 'br28', name: '28ª Competição Baja SAE BRASIL', status: 'Encerrada', created_at: '2025-01-01' },
    { id: 'sul25', name: 'Baja SAE - Etapa Sul 2025', status: 'Encerrada', created_at: '2025-01-01' },
    { id: 'copa25', name: 'Copa Baja SAE 2025', status: 'Encerrada', created_at: '2025-01-01' },
    { id: 'copa26', name: 'Copa Baja SAE 2026', status: 'Encerrada', created_at: '2026-01-01' },
  ];
  assert.equal(legado.competitionGroup(comps[0]).label, 'Etapa Nordeste');
  assert.equal(legado.competitionGroup(comps[1]).label, 'Nacional');
  assert.equal(legado.competitionGroup(comps[2]).label, 'Etapa Sul');
  assert.equal(legado.competitionGroup(comps[3]).key,
    legado.competitionGroup(comps[4]).key);
  const groupEntries = [
    { id: 'ene', competition_id: 'ne15', prototype_id: 'p1', overall_position: 4, status: 'Competiu', created_at: '2025-08-02' },
    { id: 'ebr', competition_id: 'br28', prototype_id: 'p1', overall_position: 1, status: 'Competiu', created_at: '2025-03-02' },
    { id: 'esul', competition_id: 'sul25', prototype_id: 'p1', overall_position: 7, status: 'Competiu', created_at: '2025-09-02' },
    { id: 'ecopa', competition_id: 'copa25', prototype_id: 'p1', overall_position: 3, status: 'Competiu', created_at: '2025-10-02' },
  ];
  const groupResults = [
    { id: 'rne', entry_id: 'ene', event_name: 'Tração', event_key: 'tracao', event_kind: 'Dinâmica', position: 2, status: 'Pontuou', created_at: '2025-08-02' },
    { id: 'rbr', entry_id: 'ebr', event_name: 'Tração', event_key: 'tracao', event_kind: 'Dinâmica', position: 12, status: 'Pontuou', created_at: '2025-03-02' },
  ];
  const groups = legado.bestPositionsByCompetitionGroup({
    competitions: comps, entries: groupEntries, results: groupResults,
  });
  assert.deepEqual(groups.map((row) => row.group.label),
    ['Etapa Nordeste', 'Nacional', 'Copa Baja SAE', 'Etapa Sul']);
  const nordeste = groups[0];
  const nacional = groups[1];
  // Recorde de um grupo não vaza para o outro.
  assert.equal(nordeste.overall.bestPosition, 4);
  assert.equal(nacional.overall.bestPosition, 1);
  const tracao = (row) => row.byEvent
    .find((event) => event.event.key === 'tracao');
  assert.equal(tracao(nordeste).bestPosition, 2);
  assert.equal(tracao(nordeste).podiums, 1);
  assert.equal(tracao(nacional).bestPosition, 12);
  assert.equal(tracao(nacional).podiums, 0);
  // Prova sem colocação no grupo declara ausência, não herda do outro.
  const suspensao = nacional.byEvent
    .find((event) => event.event.key === 'suspensao');
  assert.equal(suspensao.bestPosition, null);
  assert.equal(nordeste.disputedCount, 1);
  assert.equal(nordeste.competitionCount, 1);
  // Competição cadastrada sem participação não gera tabela vazia.
  const semParticipacao = legado.bestPositionsByCompetitionGroup({
    competitions: comps, entries: [], results: [],
  });
  assert.equal(semParticipacao.length, 0);
  const ui = lerFonteExpandida(root, 'components/modules/participacoes.tsx');
  assert.ok(ui.includes('BestPositionsByGroupTables'));
  assert.ok(ui.includes('Melhores colocações por tipo de competição'));
  const legacyUi = readFileSync(
    join(root, 'components/modules/legado.tsx'), 'utf8');
  assert.ok(legacyUi.includes(
    'Melhor geral separada das sete provas, por tipo de competição.'));
});

check('CE1 a CE5: aba Competições enxuta sem perder função', () => {
  const read = (rel) => lerFonteExpandida(root, rel);
  const equipe = read('components/modules/equipe.tsx');
  const legadoUi = read('components/modules/legado.tsx');
  const historiaUi = read('components/modules/historia.tsx');
  const participacoes = read('components/modules/participacoes.tsx');
  const engenharia = read('components/modules/engenharia.tsx');
  // CE1: faixa de indicadores sai, contagem nos títulos dos grupos,
  // sem coluna Participantes nem Status, link direto fora da linha.
  assert.ok(!equipe.includes('Competições em números'));
  const historico = read('components/modules/historico-equipe.tsx');
  assert.ok(historico.includes('Histórico da equipe'));
  assert.ok(historico.includes('Próximas competições ({upcoming.length})'));
  assert.ok(historico.includes('Sem ano definido ({undated.length})'));
  assert.ok(!historico.includes('Competições passadas'));
  assert.ok(!legadoUi.includes('Linha do tempo da equipe'));
  assert.ok(!historiaUi.includes('Completude do legado'));
  const competicoes = equipe.slice(
    equipe.indexOf('export function CompeticoesModule'),
    equipe.indexOf('export function ConhecimentoModule'));
  assert.ok(!competicoes.includes("label: 'Participantes'"));
  assert.ok(!competicoes.includes("key: 'status', label: 'Status', render"));
  assert.ok(!competicoes.includes('Link direto'));
  assert.ok(participacoes.includes('Link direto'));
  // Destaque só com pendência com prazo e status com intenção.
  assert.ok(historiaUi.includes('Sem participantes registrados'));
  assert.ok(historiaUi.includes("['Inscrita', 'Em preparação']"));
  assert.ok(!historiaUi.includes('participantes</Pill>'));
  // CE2: uma casa para o legado.
  assert.ok(!legadoUi.includes('Painel de conquistas'));
  assert.ok(!legadoUi.includes('História para patrocínio'));
  assert.ok(!legadoUi.includes('Provas: {catalogLine}'));
  assert.ok(legadoUi.includes('<EventEvolutionPanel recolhido />'));
  assert.ok(historico.includes('item.action'));
  assert.ok(historico.includes('sourcePatchIfEmpty'));
  // CE3: painel enxuto, âncoras, participantes e gráficos recolhidos,
  // ao vivo junto da grade sem resumo duplicado.
  for (const id of ['etapa-box', 'etapa-resultado', 'etapa-premiacoes', 'etapa-participantes']) {
    assert.ok(participacoes.includes(id), id);
  }
  assert.ok(historiaUi.includes('Participantes da etapa ({participants.length})'));
  assert.ok(historiaUi.includes('showForm'));
  assert.ok(legadoUi.includes('sem dado importado'));
  assert.ok(participacoes.includes('Abrir no celular do box'));
  assert.equal(
    historiaUi.split('de 7 provas registradas').length - 1, 1);
  // CE4: comparar carros em Protótipos, recolhido, fora de Competições.
  assert.ok(engenharia.includes('<PrototypeComparison />'));
  assert.ok(!legadoUi.includes('PrototypeComparison'));
  assert.ok(historiaUi.includes('Comparar carros'));
  // CE5: histórico antigo recolhido com completude alta e estado
  // vazio da próxima etapa em uma linha.
  assert.ok(equipe.includes('historyCollapsed'));
  assert.ok(equipe.includes('Mais ações'));
  assert.ok(historiaUi.includes('Cadastre em Nova competição, na lista abaixo.'));
  // Não mexer: conquistas por tipo, sete provas, pendência acionável
  // na linha do bloco único.
  assert.ok(legadoUi.includes('BestPositionsByGroupTables'));
  assert.ok(historico.includes('Com pendência'));
});


console.log(`\n${passed} verificações de legado PT2/CP3 aprovadas.`);
