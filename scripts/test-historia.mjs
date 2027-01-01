// R3 + R4: URL direta, filtros, fila de completude, comparação,
// exportação sem dado sensível, evolução por prova, participantes,
// resultado ao vivo e migration 0045.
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
const tmp = mkdtempSync(join(tmpdir(), 'historia-test-'));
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

await loadTs('lib/competitions.ts');
await loadTs('lib/provas-competicao.ts');
await loadTs('lib/legado.ts', {
  "from './provas-competicao'": "from './lib-provas-competicao.mjs'",
});
const historia = await loadTs('lib/historia.ts', {
  "from './competitions'": "from './lib-competitions.mjs'",
  "from './legado'": "from './lib-legado.mjs'",
  "from './provas-competicao'": "from './lib-provas-competicao.mjs'",
});

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const seasons = [
  { id: 's24', name: 'Temporada 2024', year: 2024, is_current: false },
  { id: 's25', name: 'Temporada 2025', year: 2025, is_current: true },
];
const prototypes = [
  {
    id: 'p24', name: 'Carro 2024', season_id: 's24', status: 'Aposentado',
    cover_photo_path: 'p24/capa.webp', traction: '4x2', engine: 'Motor A',
    weight_kg: 210, dimensions: '2,7 m', created_at: '2024-01-01',
  },
  {
    id: 'p25', name: 'Carro 2025', season_id: 's25', status: 'Competindo',
    created_at: '2025-01-01',
  },
];
const competitions = [
  {
    id: 'c24', name: 'Baja SAE Brasil 2024', starts_at: '2024-03-01',
    status: 'Encerrada', created_at: '2024-01-01',
  },
  {
    id: 'c25', name: 'Baja SAE Nordeste 2025', starts_at: '2025-08-01',
    status: 'Encerrada', source_url: 'https://example.com/fonte',
    created_at: '2025-01-01',
  },
  {
    id: 'c26', name: 'Baja SAE Brasil 2026', starts_at: '2026-03-01',
    status: 'Inscrita', created_at: '2025-12-01',
  },
];
const entries = [
  {
    id: 'e24', competition_id: 'c24', prototype_id: 'p24',
    overall_position: 7, teams_count: 30, status: 'Competiu',
    notes: 'Observação interna secreta', created_at: '2024-03-02',
  },
  {
    id: 'e25', competition_id: 'c25', prototype_id: 'p25',
    overall_position: 3, teams_count: 20, status: 'Competiu',
    created_at: '2025-08-02',
  },
];
const results = [
  { id: 'r24', entry_id: 'e24', event_name: 'Enduro', event_key: 'enduro', event_kind: 'Dinâmica', position: 8, points: 100, status: 'Pontuou', created_at: '2024-03-02' },
  { id: 'r25', entry_id: 'e25', event_name: 'Enduro', event_key: 'enduro', event_kind: 'Dinâmica', position: 2, points: 220, status: 'Pontuou', created_at: '2025-08-02' },
  { id: 'r25t', entry_id: 'e25', event_name: 'Tração', event_key: 'tracao', event_kind: 'Dinâmica', position: 4, points: 80, status: 'Pontuou', created_at: '2025-08-02' },
];
const awards = [
  { id: 'a25', entry_id: 'e25', title: 'Troféu Enduro', award_type: 'Troféu', created_at: '2025-08-02' },
];

check('URL direta de carro e etapa com id codificado', () => {
  assert.equal(historia.prototypeHref('p 1'), '/prototipos?carro=p%201');
  assert.equal(historia.competitionHref('c/1'), '/competicoes?etapa=c%2F1');
});

check('filtros de carro por busca, temporada e status', () => {
  assert.deepEqual(historia.filterPrototypes(prototypes, seasons, {
    query: '2025', seasonId: '', status: '',
  }).map((p) => p.id), ['p25']);
  assert.deepEqual(historia.filterPrototypes(prototypes, seasons, {
    query: '', seasonId: 's24', status: 'Aposentado',
  }).map((p) => p.id), ['p24']);
  assert.deepEqual(historia.filterPrototypes(prototypes, seasons, {
    query: 'inexistente', seasonId: '', status: '',
  }), []);
});

check('filtros de etapa por ano, tipo, carro e busca', () => {
  const base = { query: '', year: '', scope: '', prototypeId: '' };
  assert.deepEqual(historia.filterCompetitions(
    competitions, entries, prototypes, { ...base, year: '2025' },
  ).map((c) => c.id), ['c25']);
  assert.deepEqual(historia.filterCompetitions(
    competitions, entries, prototypes, { ...base, scope: 'Regional' },
  ).map((c) => c.id), ['c25']);
  assert.deepEqual(historia.filterCompetitions(
    competitions, entries, prototypes, { ...base, prototypeId: 'p24' },
  ).map((c) => c.id), ['c24']);
  assert.deepEqual(historia.filterCompetitions(
    competitions, entries, prototypes, { ...base, query: 'carro 2025' },
  ).map((c) => c.id), ['c25']);
});

check('fila de completude acionável e ordenada', () => {
  const queue = historia.legacyCompletenessQueue({
    prototypes, competitions, entries, results, awards,
    photos: [{ id: 'ph24', prototype_id: 'p24', photo_path: 'x', sort_order: 0, created_at: '2024-01-01' }],
    participants: [{ id: 'part25', competition_id: 'c25', member_id: 'm1', role: 'Piloto', created_at: '2025-08-01' }],
    checklists: [],
    now: new Date('2025-12-26T12:00:00'),
  });
  assert.ok(queue.length > 5);
  assert.ok(queue.every((item) => item.href.startsWith('/prototipos?carro=')
    || item.href.startsWith('/competicoes?etapa=')));
  assert.ok(queue.some((item) => item.id === 'carro-capa-p25'));
  assert.ok(queue.some((item) => item.id === 'etapa-fonte-c24'));
  assert.ok(queue.some((item) => item.id === 'participacao-provas-e24'));
  assert.ok(queue.some((item) => item.id === 'premiacao-foto-a25'));
  assert.ok(queue.some((item) => item.id === 'etapa-carro-c26'));
  assert.ok(queue.some((item) => item.id === 'etapa-box-c26'));
  assert.deepEqual(
    [...queue].sort((a, b) => a.priority - b.priority).map((i) => i.id),
    queue.map((i) => i.id));
  // CE2: fonte conhecida entra na fila com ação de ligar, sem
  // bloco separado e sem sobrescrever fonte manual.
  const fonte = queue.find((item) => item.id === 'etapa-fonte-c24');
  assert.equal(fonte.action, 'Ligar fonte');
  assert.match(fonte.sourceAction.url, /24BR/);
  assert.ok(!queue.some((item) => item.id === 'etapa-fonte-c25'));
  // CE1/CE2: sem data e status divergente são pendência da fila.
  const extra = historia.legacyCompletenessQueue({
    prototypes: [], entries: [], results: [], awards: [],
    photos: [], participants: [], checklists: [],
    competitions: [
      { id: 'csd', name: 'Etapa sem data', status: 'Planejada', created_at: '2025-01-01' },
      { id: 'cdiv', name: 'Baja SAE Brasil 2023', starts_at: '2023-03-01', status: 'Planejada', created_at: '2023-01-01' },
    ],
    now: new Date('2025-12-26T12:00:00'),
  });
  assert.ok(extra.some((item) => item.id === 'etapa-data-csd'));
  assert.ok(extra.some((item) => item.id === 'etapa-status-cdiv'));
});

check('comparação entre carros com geral separada das provas', () => {
  const [left, right] = historia.comparePrototypes(
    prototypes[0], prototypes[1],
    { seasons, entries, results, awards });
  assert.equal(left.bestOverall, 7);
  assert.equal(right.bestOverall, 3);
  assert.equal(right.podiums, 1);
  assert.equal(right.awards, 1);
  assert.equal(
    right.bestByEvent.find((row) => row.name === 'Enduro').position, 2);
  assert.equal(
    left.bestByEvent.find((row) => row.name === 'Tração').position, null);
});

check('evolução por prova em ordem cronológica com delta', () => {
  const evolution = historia.eventEvolution({
    competitions, prototypes, entries, results,
  });
  const enduro = evolution.find((row) => row.key === 'enduro');
  assert.deepEqual(enduro.points.map((p) => p.position), [8, 2]);
  assert.deepEqual(enduro.points.map((p) => p.delta), [null, 6]);
  const tracao = evolution.find((row) => row.key === 'tracao');
  assert.deepEqual(tracao.points.map((p) => p.position), [4]);
});

check('exportação de patrocínio sem dado sensível nem observação interna', () => {
  const sheet = historia.sponsorshipExport({
    prototype: prototypes[0], seasons, prototypes,
    competitions, entries, results, awards,
  });
  const text = JSON.stringify(sheet);
  assert.match(text, /Carro 2024/);
  assert.match(text, /7º de 30/);
  assert.doesNotMatch(text, /Observação interna secreta/);
  assert.doesNotMatch(text, /participante|cpf|telefone|saude|emergencia/i);
  const team = historia.sponsorshipExport({
    seasons, prototypes, competitions, entries, results, awards,
  });
  assert.match(team.title, /conquistas da equipe/);
  assert.equal(team.history.length, 2);
});

check('progresso ao vivo marca faltantes e status final', () => {
  const progress = historia.liveResultProgress([
    ...results.filter((r) => r.entry_id === 'e25'),
    { id: 'rx', entry_id: 'e25', event_name: 'Suspensão', event_key: 'suspensao', event_kind: 'Dinâmica', status: 'Não participou', created_at: '2025-08-02' },
  ]);
  assert.equal(progress.filled, 3);
  assert.deepEqual(progress.missing, [
    'Aceleração', 'Velocidade máxima', 'Manobrabilidade', 'Super Prime',
  ]);
  assert.equal(progress.complete, false);
});

check('migration 0045 participantes com RLS e baseline', () => {
  const migration = readFileSync(
    join(root, 'supabase/migrations/0045_participantes_competicao.sql'), 'utf8');
  assert.match(migration, /create table if not exists public\.competition_participants/);
  assert.match(migration, /unique \(competition_id, member_id\)/);
  assert.match(migration, /competitions\.view/);
  assert.match(migration, /competitions\.manage/);
  assert.doesNotMatch(migration, /insert into public\.competition_participants/i);
  const baseline = readFileSync(
    join(root, 'supabase/baseline/0000_baseline.sql'), 'utf8');
  assert.ok(baseline.includes('0045_participantes_competicao.sql'));
  const status = readFileSync(join(root, 'lib/platform-status.ts'), 'utf8');
  assert.match(status, /SCHEMA_MIGRATION = '0091'/);
});

check('título curto derivado dos nomes reais, sem renomear no banco', () => {
  assert.equal(
    historia.competitionShortTitle(
      '19ª Competição Baja SAE BRASIL - Etapa Nordeste - Powered by Ford'),
    '19ª Baja SAE BRASIL, Nordeste');
  assert.equal(
    historia.competitionShortTitle(
      '12ª Competição Baja SAE BRASIL - Etapa Nordeste - Ford Motor Company'),
    '12ª Baja SAE BRASIL, Nordeste');
  assert.equal(
    historia.competitionShortTitle('32ª Competição Baja SAE BRASIL'),
    '32ª Baja SAE BRASIL');
  assert.equal(
    historia.competitionShortTitle(
      '15ª competição Baja SAE BRASIL - Etapa Nordeste - Powered by Ford'),
    '15ª Baja SAE BRASIL, Nordeste');
  assert.equal(historia.competitionShortTitle('Baja Mauritsstad'),
    'Baja Mauritsstad');
});

check('pendência carrega o dono para morar na linha certa', () => {
  const queue = historia.legacyCompletenessQueue({
    prototypes, competitions, entries, results: [], awards: [],
    photos: [], participants: [], checklists: [],
    now: new Date('2026-01-01T12:00:00Z'),
  });
  assert.ok(queue.length > 0);
  for (const item of queue) {
    assert.ok(item.competitionId || item.prototypeId, item.id);
  }
});

check('interface R3 e R4 ligada nas duas abas e painéis', () => {
  const read = (rel) => lerFonteExpandida(root, rel);
  const engenharia = read('components/modules/engenharia.tsx');
  const equipe = read('components/modules/equipe.tsx');
  const historiaUi = read('components/modules/historia.tsx');
  const legado = read('components/modules/legado.tsx');
  const participacoes = read('components/modules/participacoes.tsx');
  for (const text of [
    'CurrentPrototypeHighlight', 'viewMode', 'Filtrar ano do protótipo',
    'openPanel', "searchParams.get('carro')",
  ]) assert.ok(engenharia.includes(text), text);
  for (const text of [
    'NextCompetitionHighlight', 'Filtrar ano', 'Filtrar tipo',
    'Filtrar carro', "searchParams.get('etapa')",
  ]) assert.ok(equipe.includes(text), text);
  for (const text of [
    'Comparar carros', 'Evolução por prova',
    'Exportar para patrocínio', 'Participantes da etapa',
    'Resultado ao vivo',
    // Folha no papel timbrado compartilhado com o documento por
    // empresa da aba Patrocínios.
    'SponsorDocumentDialog',
  ]) assert.ok(historiaUi.includes(text), text);
  const folha = read('components/modules/documento-patrocinador.tsx');
  assert.ok(folha.includes('print-export sponsor-doc'));
  const historico = read('components/modules/historico-equipe.tsx');
  assert.ok(historico.includes('PrototypeCoverThumb'));
  assert.ok(historico.includes('prototypeHref'));
  assert.ok(historico.includes('Histórico da equipe'));
  for (const text of [
    'carro-capa', 'carro-especificacoes', 'carro-galeria',
    'carro-competicoes', 'carro-evolucao',
    'CompetitionParticipantsPanel', 'LiveResultMode',
    'Abrir no celular do box',
    'EventEvolutionPanel', 'SponsorshipExport',
  ]) assert.ok(participacoes.includes(text), text);
});

console.log(`\n${passed} verificações de história aprovadas.`);
