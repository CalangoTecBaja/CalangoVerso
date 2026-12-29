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
import {
  lerFonteExpandida, prepararModulosPuros,
} from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'prototipos-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './provas-competicao'", "from './provas-competicao.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/provas-competicao.ts', 'provas-competicao.mjs');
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

check('sugestão de protótipo: carro do recorte, sem cair para a atual', () => {
  assert.equal(
    proto.suggestedPrototypeForCompetition(prototypes, seasons,
      { starts_at: '2025-11-01T12:00:00Z' })?.id,
    'meio');
  // Etapa de outro período não sugere o carro da temporada atual.
  assert.equal(
    proto.suggestedPrototypeForCompetition(prototypes, seasons,
      { starts_at: '2030-11-01T12:00:00Z' }),
    undefined);
  assert.equal(
    proto.suggestedPrototypeForCompetition(prototypes, seasons, {}),
    undefined);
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
  const ui = lerFonteExpandida(root, 'components/modules/participacoes.tsx');
  assert.match(ui, /Remover o fundo da foto ao enviar/);
  assert.match(ui, /checkerboard/, 'prévia quadriculada');
  assert.match(ui, /Fundo transparente/);
  assert.match(ui, /Fundo original/);
  assert.match(ui, /Tentar remover de novo/);
  assert.match(ui, /useState\(aspect === '16:9'\)/,
    'caixa ligada na capa e desligada na premiação');
});


// Canvas falso mínimo para exercitar o pipeline de otimização sem
// navegador: compõe com alfa (source-over), preenche branco quando
// pedido e codifica os pixels crus em base64. Se o pipeline
// preencher branco sobre um PNG já transparente, o alfa do canto
// da saída denuncia.
class FakeCanvas {
  constructor() {
    this._width = 0; this._height = 0;
    this.pixels = new Uint8ClampedArray(0);
    // Como no navegador, redimensionar limpa o canvas.
    for (const prop of ['width', 'height']) {
      Object.defineProperty(this, prop, {
        get() { return this[`_${prop}`]; },
        set(v) { this[`_${prop}`] = v; this.pixels = new Uint8ClampedArray(0); },
      });
    }
  }
  ensure() {
    if (this.pixels.length !== this.width * this.height * 4) {
      this.pixels = new Uint8ClampedArray(this.width * this.height * 4);
    }
  }
  getContext() {
    this.ensure();
    const canvas = this;
    return {
      fillStyle: '', imageSmoothingEnabled: true, imageSmoothingQuality: 'high',
      fillRect(x, y, w, h) {
        canvas.ensure();
        for (let yy = y; yy < y + h; yy += 1) {
          for (let xx = x; xx < x + w; xx += 1) {
            canvas.pixels.set([255, 255, 255, 255], (yy * canvas.width + xx) * 4);
          }
        }
      },
      drawImage(src, ...a) {
        canvas.ensure();
        const [sx, sy, sw, sh, dx, dy, dw, dh] = a.length === 4
          ? [0, 0, src.width, src.height, ...a] : a;
        for (let yy = 0; yy < dh; yy += 1) {
          for (let xx = 0; xx < dw; xx += 1) {
            const srcX = Math.min(src.width - 1, sx + Math.floor((xx / dw) * sw));
            const srcY = Math.min(src.height - 1, sy + Math.floor((yy / dh) * sh));
            const si = (srcY * src.width + srcX) * 4;
            const di = ((dy + yy) * canvas.width + (dx + xx)) * 4;
            const sA = src.pixels[si + 3] / 255;
            const dA = canvas.pixels[di + 3] / 255;
            const outA = sA + dA * (1 - sA);
            for (let c = 0; c < 3; c += 1) {
              canvas.pixels[di + c] = outA === 0 ? 0
                : (src.pixels[si + c] * sA
                  + canvas.pixels[di + c] * dA * (1 - sA)) / outA;
            }
            canvas.pixels[di + 3] = outA * 255;
          }
        }
      },
      getImageData(x, y, w, h) {
        canvas.ensure();
        return { data: new Uint8ClampedArray(canvas.pixels), width: w, height: h };
      },
      putImageData(img) { canvas.pixels.set(img.data); },
    };
  }
  toDataURL(type) {
    this.ensure();
    return `data:${type};base64,${Buffer.from(this.pixels).toString('base64')}`;
  }
}
function transparentPngBitmap(width, height) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const subject = x > width * 0.3 && x < width * 0.7
        && y > height * 0.3 && y < height * 0.8;
      if (subject) pixels.set([240, 200, 0, 255], (y * width + x) * 4);
    }
  }
  return { width, height, pixels, close() {} };
}
function outputPixels(dataUrl) {
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
}

// Capa e premiação com PNG já transparente: alfa preservado na
// saída, sem rodar remoção e sem gerar fundo branco, inclusive com
// a caixa desligada (premiação nasce assim).
writeFileSync(join(tmp, 'supabase-client.mjs'),
  'export const getSupabaseBrowserClient = () => null;\n');
{
  const profileSource = readFileSync(join(root, 'lib/profile-photo.ts'), 'utf8');
  writeFileSync(join(tmp, 'profile-photo.mjs'), ts.transpileModule(profileSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText);
  const coverSource = readFileSync(join(root, 'lib/cover-photo.ts'), 'utf8')
    .replaceAll("from './supabase/client'", "from './supabase-client.mjs'")
    .replaceAll("from './profile-photo'", "from './profile-photo.mjs'");
  writeFileSync(join(tmp, 'cover-photo.mjs'), ts.transpileModule(coverSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText);
}
const coverPhoto = await import(pathToFileURL(join(tmp, 'cover-photo.mjs')).href);
globalThis.document = { createElement: () => new FakeCanvas() };
globalThis.createImageBitmap = async (file) => file.bitmap;
for (const [label, options] of [
  ['capa 16:9 com remoção ligada', {}],
  ['capa 16:9 com remoção desligada', { removeBackground: false }],
  ['premiação livre com fundo original', { aspect: 'livre', removeBackground: false }],
]) {
  const out = await coverPhoto.optimizeCoverPhoto(
    { size: 80_000, type: 'image/png', bitmap: transparentPngBitmap(320, 180) },
    options);
  assert.equal(out.sourceTransparent, true, label);
  assert.equal(out.backgroundMethod, 'original', label);
  assert.equal(out.backgroundFailed, false, label);
  assert.equal(out.transparent, true, label);
  const px = outputPixels(out.dataUrl);
  assert.equal(px.length, out.width * out.height * 4, label);
  assert.equal(px[3], 0, `${label}: canto continua transparente, sem fundo branco`);
  const center = (Math.floor(out.height / 2) * out.width
    + Math.floor(out.width / 2)) * 4;
  assert.equal(px[center + 3], 255, `${label}: carro continua opaco`);
  const forced = coverPhoto.chooseCoverVariant(out, false);
  assert.equal(forced.transparent, true,
    `${label}: alternar não volta para fundo branco`);
  assert.equal(outputPixels(forced.dataUrl)[3], 0, label);
  passed += 1;
  console.log(`ok - PNG transparente mantém alfa na saída: ${label}`);
}
{
  const ui = lerFonteExpandida(root, 'components/modules/participacoes.tsx');
  assert.match(ui, /fundo transparente original mantido/);
  assert.match(ui, /Foto já transparente mantém a\s+transparência/);
  passed += 1;
  console.log('ok - tela declara a transparência original mantida');
}

check('card do protótipo tem uma porta só para o legado', () => {
  const engenharia = readFileSync(
    join(root, 'components/modules/engenharia.tsx'), 'utf8');
  const shared = readFileSync(
    join(root, 'components/modules/shared.tsx'), 'utf8');
  // A primária amarela do cartão e o botão da linha chamavam o
  // mesmo openPanel: no cartão sobra a primária, na tabela sobra
  // o botão da linha. A variante é o que separa as duas telas.
  assert.match(engenharia, /extraActions=\{\(r, variant\) => \(/);
  assert.match(engenharia, /variant === 'tabela' && \(/);
  assert.equal(
    (engenharia.match(/Legado do protótipo/g) ?? []).length, 2,
    'uma porta no cartão e uma na tabela, nunca as duas juntas');
  assert.match(shared, /renderCard\(row, rowActions\(row, 'cartao'\)\)/);
  assert.match(shared, /extraActions\?\.\(row, variant\)/);
  // Irmão de competição: cartão genérico recebe as ações uma vez
  // e não soma primária própria, então não duplica.
  const historico = readFileSync(
    join(root, 'components/modules/historico-equipe.tsx'), 'utf8');
  assert.equal(
    (historico.match(/Participação e resultado/g) ?? []).length, 1);
});

console.log(`\n${passed} verificações de protótipos passaram.`);
