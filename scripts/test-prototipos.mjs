// Exercita a lógica pura de protótipos/participações (lib/prototypes.ts,
// CP1+CP2): ordenação declarada, leitura de resultado, indicadores sem
// zero inventado, sugestões, coerência e convenções de caminho do
// Storage. Também confere que os valores de texto da lógica são os
// mesmos dos checks das migrations 0039/0040 e que o contrato de
// tipos existe. Sem navegador e sem Supabase.
// Uso: npm run test:prototipos
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'prototipos-test-'));

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
const proto = await loadTs('lib/prototypes.ts', 'prototypes.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const seasons = [
  { id: 's2024', name: '2024', year: 2024, is_current: false },
  { id: 's2025', name: '2025', year: 2025, is_current: false },
  { id: 's2026', name: '2026', year: 2026, is_current: true },
];
const mkProto = (id, name, season_id, started_at, created_at) => ({
  id, name, season_id, started_at, created_at, status: 'Em projeto',
});
const prototypes = [
  mkProto('antigo', 'Calango 2024', 's2024', '2024-02-01T12:00:00Z', '2024-02-01T12:00:00Z'),
  mkProto('sem-temporada', 'Sem temporada', undefined, '2026-06-01T12:00:00Z', '2026-06-01T12:00:00Z'),
  mkProto('atual-cedo', 'Calango 2026 A', 's2026', '2026-01-10T12:00:00Z', '2026-01-10T12:00:00Z'),
  mkProto('atual-tarde', 'Calango 2026 B', 's2026', '2026-03-10T12:00:00Z', '2026-01-05T12:00:00Z'),
  mkProto('meio', 'Calango 2025', 's2025', '2025-02-01T12:00:00Z', '2025-02-01T12:00:00Z'),
  mkProto('temporada-sumida', 'Temporada desconhecida', 's-inexistente', '2026-07-01T12:00:00Z', '2026-07-01T12:00:00Z'),
];

check('ordenação: temporada desc, início desc, sem temporada por último', () => {
  const ordered = proto.sortPrototypes(prototypes, seasons).map((p) => p.id);
  assert.deepEqual(ordered, [
    'atual-tarde', 'atual-cedo', 'meio', 'antigo',
    'temporada-sumida', 'sem-temporada',
  ]);
  // Não muta a lista recebida.
  assert.equal(prototypes[0].id, 'antigo');
});

check('ordenação: cadastro desc e nome desempatam', () => {
  const list = [
    mkProto('b', 'Beta', 's2026', undefined, '2026-01-01T12:00:00Z'),
    mkProto('a', 'Alfa', 's2026', undefined, '2026-01-01T12:00:00Z'),
    mkProto('c', 'Gama', 's2026', undefined, '2026-02-01T12:00:00Z'),
    mkProto('d', 'Delta', 's2026', '2026-01-01T12:00:00Z', '2025-01-01T12:00:00Z'),
  ];
  assert.deepEqual(
    proto.sortPrototypes(list, seasons).map((p) => p.id),
    ['d', 'c', 'a', 'b']);
});

check('sugestão de protótipo: carro do ano, senão temporada atual', () => {
  assert.equal(
    proto.suggestedPrototypeForCompetition(prototypes, seasons,
      { starts_at: '2025-11-01T12:00:00Z' })?.id,
    'meio');
  assert.equal(
    proto.suggestedPrototypeForCompetition(prototypes, seasons,
      { starts_at: '2030-11-01T12:00:00Z' })?.id,
    'atual-tarde');
  assert.equal(
    proto.suggestedPrototypeForCompetition(prototypes, seasons, {})?.id,
    'atual-tarde');
  assert.equal(
    proto.suggestedPrototypeForCompetition([], seasons,
      { starts_at: '2026-11-01T12:00:00Z' }),
    undefined);
});

const competitions = [
  { id: 'c2025', name: 'Nacional 2025', starts_at: '2025-11-01T12:00:00Z', status: 'Realizada', created_at: '2025-01-01T12:00:00Z' },
  { id: 'c2026', name: 'Regional 2026', starts_at: '2026-08-01T12:00:00Z', status: 'Planejada', created_at: '2026-01-01T12:00:00Z' },
  { id: 'csem', name: 'Sem data', status: 'Planejada', created_at: '2026-02-01T12:00:00Z' },
];
const mkEntry = (id, competition_id, prototype_id, status, overall_position, extra = {}) => ({
  id, competition_id, prototype_id, status, overall_position,
  created_at: '2026-01-01T12:00:00Z', ...extra,
});
const entries = [
  mkEntry('e1', 'c2025', 'meio', 'Competiu', 5, { teams_count: 32, total_points: 1234.5 }),
  mkEntry('e2', 'c2026', 'atual-tarde', 'Confirmada', null),
  mkEntry('e3', 'csem', 'meio', 'Inscrita', null),
  mkEntry('e4', 'c2025', 'antigo', 'Desclassificada', 1, { teams_count: 32 }),
];
const awards = [
  { id: 'a1', entry_id: 'e1', title: 'Melhor projeto', award_type: 'Troféu', created_at: '2025-11-02T12:00:00Z' },
  { id: 'a2', entry_id: 'e1', title: 'Enduro', award_type: 'Medalha', created_at: '2025-11-02T12:00:00Z' },
  { id: 'a3', entry_id: 'fora', title: 'Fora do recorte', award_type: 'Outro', created_at: '2025-11-02T12:00:00Z' },
];

check('participações por protótipo e por competição', () => {
  assert.deepEqual(
    proto.entriesForPrototype(entries, 'meio', competitions).map((e) => e.id),
    ['e1', 'e3']);
  assert.deepEqual(
    proto.entriesForCompetition(entries, 'c2025').map((e) => e.id),
    ['e1', 'e4']);
});

check('leitura de resultado: 5º de 32, pontos pt-BR, ausência é null', () => {
  assert.equal(proto.formatOverallPosition(entries[0]), '5º de 32');
  assert.equal(proto.formatOverallPosition({ overall_position: 3 }), '3º');
  assert.equal(proto.formatOverallPosition({ overall_position: null }), null);
  assert.equal(proto.formatOverallPosition({ overall_position: 0, teams_count: 32 }), null);
  assert.equal(proto.formatTotalPoints(entries[0]), '1.234,5');
  assert.equal(proto.formatTotalPoints({ total_points: null }), null);
  assert.equal(proto.formatTotalPoints({ total_points: 0 }), '0');
});

check('indicadores: melhor colocação só de quem competiu, sem zero inventado', () => {
  const team = proto.achievementsSummary(entries, awards);
  assert.deepEqual(team, {
    entriesCount: 4, disputedCount: 1, bestPosition: 5, awardsCount: 2,
  });
  const empty = proto.achievementsSummary([], []);
  assert.deepEqual(empty, {
    entriesCount: 0, disputedCount: 0, bestPosition: null, awardsCount: null,
  });
  const onlyFuture = proto.achievementsSummary([entries[1]], []);
  assert.equal(onlyFuture.bestPosition, null);
  assert.equal(onlyFuture.awardsCount, null);
});

check('coerência da participação: erros do banco e avisos sem trava', () => {
  const ok = proto.validateEntryCoherence(entries[0],
    { competitionYear: 2025, seasonYear: 2025 });
  assert.deepEqual(ok, { errors: [], warnings: [] });

  const bad = proto.validateEntryCoherence({
    competition_id: 'c1', prototype_id: 'p1', status: 'Inventado',
    overall_position: 40, teams_count: 32, total_points: -1,
  });
  assert.equal(bad.errors.length, 3);

  const missing = proto.validateEntryCoherence({ status: 'Inscrita' });
  assert.equal(missing.errors.length, 2);

  const reused = proto.validateEntryCoherence(
    { competition_id: 'c1', prototype_id: 'p1', status: 'Competiu' },
    { competitionYear: 2026, seasonYear: 2025 });
  assert.deepEqual(reused.errors, []);
  assert.equal(reused.warnings.length, 2);

  const early = proto.validateEntryCoherence({
    competition_id: 'c1', prototype_id: 'p1', status: 'Confirmada',
    overall_position: 5,
  });
  assert.equal(early.warnings.length, 1);
});

check('coerência de resultado e premiação', () => {
  assert.deepEqual(
    proto.validateResultCoherence({
      event_name: 'Enduro', event_kind: 'Dinâmica', status: 'Pontuou',
      position: 4, points: 180,
    }),
    { errors: [], warnings: [] });
  const badResult = proto.validateResultCoherence({
    event_name: ' ', event_kind: 'Inventada', status: 'Pontuou',
    position: 0, points: -5,
  });
  assert.equal(badResult.errors.length, 4);
  const warnResult = proto.validateResultCoherence({
    event_name: 'Tração', event_kind: 'Dinâmica', status: 'Não pontuou',
    position: 2,
  });
  assert.equal(warnResult.warnings.length, 1);

  assert.deepEqual(
    proto.validateAwardCoherence({
      title: 'Melhor projeto', award_type: 'Troféu', position: 1,
      photo_path: 'premiacoes/c1/foto.webp',
    }),
    { errors: [], warnings: [] });
  const badAward = proto.validateAwardCoherence({
    title: '', award_type: 'Inventado', position: 0,
  });
  assert.equal(badAward.errors.length, 3);
  assert.equal(badAward.warnings.length, 1);
});

check('caminhos do Storage seguem o prefixo das policies', () => {
  assert.equal(proto.PROTOTYPE_COVER_BUCKET, 'prototipos');
  assert.equal(proto.AWARD_PHOTO_BUCKET, 'competicoes');
  assert.equal(proto.prototypeCoverPath('abc', '.WEBP'), 'abc/capa.webp');
  assert.equal(proto.prototypeCoverPath('abc', ''), 'abc/capa.webp');
  assert.equal(
    proto.awardPhotoPath('c1', 'trofeu.webp'), 'premiacoes/c1/trofeu.webp');
  assert.equal(
    proto.awardPhotoPath('c1', '../fora/trofeu.webp'),
    'premiacoes/c1/trofeu.webp');
});

check('valores da lógica são os checks das migrations 0039/0040', () => {
  const mig39 = readFileSync(
    join(root, 'supabase/migrations/0039_participacao_competicao_prototipo.sql'), 'utf8');
  const mig40 = readFileSync(
    join(root, 'supabase/migrations/0040_resultados_premiacoes.sql'), 'utf8');
  for (const value of proto.ENTRY_STATUSES) assert.ok(mig39.includes(`'${value}'`), value);
  for (const value of [...proto.RESULT_EVENT_KINDS, ...proto.RESULT_STATUSES, ...proto.AWARD_TYPES]) {
    assert.ok(mig40.includes(`'${value}'`), value);
  }
  assert.match(mig39, /unique \(competition_id, prototype_id\)/);
  assert.match(mig39, /references public\.competitions \(id\) on delete cascade/);
  assert.match(mig39, /references public\.prototypes \(id\) on delete restrict/);
  assert.match(mig40, /references public\.competition_entries \(id\) on delete cascade/);
});

check('contrato de tipos CP1+CP2 presente em lib/types.ts', () => {
  const types = readFileSync(join(root, 'lib/types.ts'), 'utf8');
  assert.match(types, /cover_photo_path\?: string \| null/);
  assert.match(types, /export interface CompetitionEntry \{/);
  assert.match(types, /export interface CompetitionResult \{/);
  assert.match(types, /export interface CompetitionAward \{/);
  assert.match(types, /competition_entries: CompetitionEntry\[\]/);
  assert.match(types, /competition_results: CompetitionResult\[\]/);
  assert.match(types, /competition_awards: CompetitionAward\[\]/);
});

check('0041 corrige a ambiguidade de coluna das policies de foto', () => {
  const mig41 = readFileSync(
    join(root, 'supabase/migrations/0041_corrige_policies_fotos.sql'), 'utf8');
  // A causa ao vivo: dentro do EXISTS, name solto resolvia para
  // prototypes.name e competitions.name, recusando até Capitania.
  const mig41Code = mig41.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  assert.ok(!mig41Code.includes('storage.foldername(name)'),
    'nenhum foldername sem qualificar na 0041');
  assert.equal(
    (mig41Code.match(/storage\.foldername\(objects\.name\)/g) ?? []).length, 8,
    'oito usos qualificados: insert, update x2 e delete dos dois buckets');
  for (const policy of ['prototipos_insert', 'prototipos_update',
    'prototipos_delete', 'competicoes_insert', 'competicoes_update',
    'competicoes_delete']) {
    assert.ok(mig41.includes(`create policy "${policy}"`), policy);
  }
  assert.match(mig41, /has_permission\('prototypes\.manage'\)/);
  assert.match(mig41, /has_permission\('competitions\.manage'\)/);
  const baseline = readFileSync(
    join(root, 'supabase/baseline/0000_baseline.sql'), 'utf8');
  assert.ok(baseline.includes('0041_corrige_policies_fotos'),
    'baseline anexa a 0041');
  const cover = readFileSync(join(root, 'lib/cover-photo.ts'), 'utf8');
  assert.match(cover, /migration 0041/,
    'erro de RLS aponta a migration que corrige');
});

check('capa remove o fundo e premiação nasce com fundo original', () => {
  const cover = readFileSync(join(root, 'lib/cover-photo.ts'), 'utf8');
  assert.match(cover, /removeBackground \?\? aspect === '16:9'/,
    'capa remove por padrão, foto livre não');
  assert.match(cover, /segmentVehicle/, 'modelo geral para fundo movimentado');
  assert.match(cover, /cornerColorSpread/, 'fundo uniforme dispensa modelo');
  assert.match(cover, /backgroundFailed/, 'falha declarada, nunca silenciosa');
  assert.match(cover, /chooseCoverVariant/, 'alternância sem recodificar');
  const removal = readFileSync(
    join(root, 'lib/background-removal.ts'), 'utf8');
  assert.match(removal, /deeplab_v3/, 'DeepLab v3 local');
  assert.match(removal, /VEHICLE_SEGMENT_CLASSES = \[1, 2, 4, 6, 7, 14, 15, 19\]/,
    'classes de veículo e pessoa mantidas');
  const ui = readFileSync(
    join(root, 'components/modules/participacoes.tsx'), 'utf8');
  assert.match(ui, /Remover o fundo da foto ao enviar/);
  assert.match(ui, /checkerboard/, 'prévia quadriculada');
  assert.match(ui, /Fundo transparente/);
  assert.match(ui, /Fundo original/);
  assert.match(ui, /Tentar remover de novo/);
  assert.match(ui, /useState\(aspect === '16:9'\)/,
    'caixa ligada na capa e desligada na premiação');
});

console.log(`\n${passed} verificações de protótipos passaram.`);
