// Temporadas T1, T2 e T3 (2026-12-26): entidade oficial com período
// civil, status e atual derivadas em America/Bahia, validação única
// de criação e edição, rótulo único e verdade de escopo.
// Uso: npm run test:temporadas
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'temporadas-test-'));

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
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

await loadTs('lib/format.ts', 'format.mjs');
const seasons = await loadTs('lib/seasons.ts', 'seasons.mjs');

let checks = 0;
function check(name, fn) {
  fn();
  checks += 1;
  void name;
}

const TODAY = '2026-12-26';
const current = {
  id: 'atual', name: 'Temporada 2026', year: 2026, is_current: false,
  starts_at: '2026-08-01', ends_at: '2027-07-31',
};
const past = {
  id: 'passada', name: 'Temporada 2025', year: 2025, is_current: true,
  starts_at: '2025-08-01', ends_at: '2026-07-31',
};
const future = {
  id: 'futura', name: 'Temporada 2027', year: 2027, is_current: false,
  starts_at: '2027-08-01', ends_at: '2028-07-31',
};
const pending = {
  id: 'pendente', name: 'Temporada 2024', year: 2024, is_current: false,
};
const archived = {
  id: 'arquivada', name: 'Temporada 2023', year: 2023, is_current: false,
  starts_at: '2023-01-01', ends_at: '2023-12-31',
  archived_at: '2026-01-01T00:00:00Z',
};
const list = [past, current, pending, archived];

check('atual derivada do período que cruza o ano', () => {
  const r = seasons.currentSeasonResolution(list, TODAY);
  assert.equal(r.season.id, 'atual');
  assert.equal(r.source, 'periodo');
  assert.equal(r.successorMissing, true);
  assert.equal(r.lastEnded.id, 'passada');
  assert.deepEqual(r.pendingPeriod.map((s) => s.id), ['pendente']);
});

check('sucessora planejada apaga o aviso', () => {
  const r = seasons.currentSeasonResolution([...list, future], TODAY);
  assert.equal(r.next.id, 'futura');
  assert.equal(r.successorMissing, false);
});

check('flag legada com período vencido não volta a ser atual', () => {
  const r = seasons.currentSeasonResolution([past], TODAY);
  assert.equal(r.season, null);
  assert.equal(r.source, 'nenhuma');
});

check('legado sem período segura a leitura, declarado', () => {
  const legacy = { ...pending, is_current: true };
  const r = seasons.currentSeasonResolution([legacy], TODAY);
  assert.equal(r.season.id, 'pendente');
  assert.equal(r.source, 'legado');
});

check('nenhuma cobre hoje: ausência declarada com vizinhas', () => {
  const r = seasons.currentSeasonResolution([past, future], TODAY);
  assert.equal(r.season, null);
  assert.equal(r.next.id, 'futura');
  assert.equal(r.lastEnded.id, 'passada');
});

check('sobreposição legada é ambiguidade declarada', () => {
  const overlap = {
    id: 'sobreposta', name: 'Extra', year: 2026, is_current: false,
    starts_at: '2026-12-01', ends_at: '2027-01-31',
  };
  const r = seasons.currentSeasonResolution([current, overlap], TODAY);
  assert.equal(r.ambiguous.length, 2);
  assert.equal(r.season.id, 'sobreposta');
});

check('status derivado de cada estado', () => {
  assert.equal(seasons.seasonStatus(current, TODAY), 'atual');
  assert.equal(seasons.seasonStatus(past, TODAY), 'encerrada');
  assert.equal(seasons.seasonStatus(future, TODAY), 'planejada');
  assert.equal(seasons.seasonStatus(pending, TODAY), 'sem_periodo');
  assert.equal(seasons.seasonStatus(archived, TODAY), 'arquivada');
});

check('rótulo único só com nome e ano, sem jargão', () => {
  assert.equal(seasons.seasonLabel(current), 'Temporada 2026');
  assert.equal(
    seasons.seasonLabel(
      { id: 'x', name: 'Estreia 4x4', year: 2027, is_current: false }),
    'Estreia 4x4 (2027)');
  assert.equal(
    seasons.seasonLabel({ ...pending, is_current: true }),
    'Temporada 2024');
  assert.equal(
    seasons.prototypeSeasonLabel(
      { name: 'Calango 4x4', season_id: 'atual' }, list, TODAY),
    'Calango 4x4 · 2026');
  assert.equal(
    seasons.prototypeSeasonLabel(
      { name: 'Calango 4x4', season_id: null }, list, TODAY),
    'Calango 4x4 · sem temporada');
});

check('seletor de ano: um item por ano, sem repetição nem status', () => {
  const dup2024 = [
    { id: 'solto', name: '2024', year: 2024, is_current: false },
    { id: 'padrao', name: 'Temporada 2024', year: 2024, is_current: false },
  ];
  const options = seasons.seasonYearOptions(
    [past, current, future, ...dup2024], { today: TODAY });
  assert.deepEqual(options.map((o) => o.year), [2027, 2026, 2025, 2024]);
  assert.deepEqual(options.map((o) => o.label),
    ['2027', '2026 · atual', '2025', '2024']);
  // Duplicata real aparece uma vez e resolve para o nome padrão.
  assert.equal(
    options.find((o) => o.year === 2024).season.id, 'padrao');
  assert.ok(!options.some((o) => /sem período|legada|Temporada/.test(o.label)));
});

check('canônico do ano: atual, período e não arquivada vencem', () => {
  const legacyCurrent = {
    id: 'legada', name: '2027', year: 2027, is_current: true,
  };
  const standard = {
    id: 'padrao27', name: 'Temporada 2027', year: 2027,
    is_current: false,
  };
  assert.equal(
    seasons.canonicalSeasonForYear([standard, legacyCurrent], 2027, TODAY).id,
    'legada');
  const withPeriod = {
    ...standard, id: 'periodo27',
    starts_at: '2027-01-01', ends_at: '2027-12-31',
  };
  assert.equal(
    seasons.canonicalSeasonForYear([standard, withPeriod], 2027, TODAY).id,
    'periodo27');
  assert.equal(
    seasons.canonicalSeasonForYear(
      [{ ...standard, archived_at: 'x' }, standard], 2027, TODAY).id,
    'padrao27');
  assert.equal(seasons.canonicalSeasonForYear(list, 1999, TODAY), null);
});

check('ano do vínculo gravado, mesmo fora do canônico', () => {
  const dup = { id: 'solto', name: '2024', year: 2024, is_current: false };
  assert.equal(seasons.seasonYearOf([dup, ...list], 'solto'), 2024);
  assert.equal(seasons.seasonYearOf(list, ''), null);
  assert.equal(seasons.seasonYearOf(list, 'sumiu'), null);
  // Arquivada fora do campo, salvo quando é o ano já gravado;
  // filtro histórico inclui.
  assert.ok(!seasons.seasonYearOptions(list, { today: TODAY })
    .some((o) => o.year === 2023));
  assert.ok(seasons.seasonYearOptions(list, {
    today: TODAY, valueSeasonId: 'arquivada',
  }).some((o) => o.year === 2023));
  assert.ok(seasons.seasonYearOptions(list, {
    today: TODAY, includeArchived: true,
  }).some((o) => o.year === 2023));
});

check('ordenação: recente primeiro, arquivada por último', () => {
  assert.deepEqual(
    seasons.sortSeasons(list).map((s) => s.id),
    ['atual', 'passada', 'pendente', 'arquivada']);
});

check('período sugerido é o ano civil inteiro editável', () => {
  assert.deepEqual(seasons.suggestedPeriodForYear(2027), {
    startsAt: '2027-01-01', endsAt: '2027-12-31',
  });
});

check('sugestões de ano cobrem passado e futuro', () => {
  const suggested = seasons.suggestedSeasonYears(list, 2026);
  assert.ok(suggested.includes(2022) && suggested.includes(2029));
  assert.ok(!suggested.includes(2026));
});

check('criação válida cruzando o ano', () => {
  const r = seasons.validateSeasonInput([past], {
    name: ' Temporada   2026 ', year: 2026,
    startsAt: '2026-08-01', endsAt: '2027-07-31',
  });
  assert.deepEqual(r, {
    ok: true,
    value: {
      name: 'Temporada 2026', year: 2026,
      starts_at: '2026-08-01', ends_at: '2027-07-31',
    },
  });
});

check('mesmo ano permitido com nome e período distintos', () => {
  const r = seasons.validateSeasonInput([current], {
    name: 'Temporada de testes', year: 2027,
    startsAt: '2027-08-01', endsAt: '2027-12-31',
  });
  assert.equal(r.ok, true);
});

check('nome normalizado duplicado recusado', () => {
  const r = seasons.validateSeasonInput(list, {
    name: 'temporada   2026', year: 2028,
    startsAt: null, endsAt: null,
  });
  assert.equal(r.ok, false);
  assert.match(r.error, /Já existe/);
});

check('período sobreposto recusado', () => {
  const r = seasons.validateSeasonInput(list, {
    name: 'Outra', year: 2027,
    startsAt: '2027-07-31', endsAt: '2027-12-31',
  });
  assert.equal(r.ok, false);
  assert.match(r.error, /sobrepõe/);
});

check('arquivada não bloqueia nome nem período', () => {
  const r = seasons.validateSeasonInput([archived], {
    name: 'Temporada 2023', year: 2023,
    startsAt: '2023-01-01', endsAt: '2023-12-31',
  });
  assert.equal(r.ok, true);
});

check('período incompleto, invertido e ano fora recusados', () => {
  const base = { name: 'Nova', year: 2028 };
  assert.equal(seasons.validateSeasonInput([], {
    ...base, startsAt: '2028-01-01', endsAt: null,
  }).ok, false);
  assert.equal(seasons.validateSeasonInput([], {
    ...base, startsAt: '2028-12-31', endsAt: '2028-01-01',
  }).ok, false);
  assert.equal(seasons.validateSeasonInput([], {
    ...base, year: 2030, startsAt: '2028-01-01', endsAt: '2028-12-31',
  }).ok, false);
  assert.equal(seasons.validateSeasonInput([], {
    name: ' ', year: 2028, startsAt: null, endsAt: null,
  }).ok, false);
  assert.equal(seasons.validateSeasonInput([], {
    name: 'Nova', year: 'abc', startsAt: null, endsAt: null,
  }).ok, false);
});

check('edição ignora a própria linha na unicidade', () => {
  const r = seasons.validateSeasonInput(list, {
    name: 'Temporada 2026', year: 2026,
    startsAt: '2026-08-01', endsAt: '2027-07-31',
  }, 'atual');
  assert.equal(r.ok, true);
});

check('validateNewSeason compartilha a mesma validação', () => {
  assert.deepEqual(
    seasons.validateNewSeason([], 'Temporada 2028', '2028',
      '2028-01-01', '2028-12-31'),
    {
      ok: true,
      value: {
        name: 'Temporada 2028', year: 2028,
        starts_at: '2028-01-01', ends_at: '2028-12-31',
      },
    });
  assert.equal(
    seasons.validateNewSeason(list, 'Temporada 2026', '2026').ok, false);
});

check('fila de duplicadas agrupa por nome normalizado', () => {
  const dup = { ...current, id: 'dup', name: ' temporada  2026 ' };
  const groups = seasons.duplicateSeasonGroups([current, dup, past]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].map((s) => s.id).sort(), ['atual', 'dup']);
  assert.deepEqual(
    seasons.duplicateSeasonGroups([current, { ...dup, archived_at: 'x' }]),
    []);
});

check('temporada da data civil pelo período', () => {
  assert.equal(
    seasons.seasonForCivilDate(list, '2027-02-10').id, 'atual');
  assert.equal(seasons.seasonForCivilDate(list, '2030-01-01'), null);
});

const read = (rel) => readFileSync(join(root, rel), 'utf8');

check('criação inline e Administração usam a mesma validação e RPC', () => {
  const shared = read('components/modules/shared.tsx');
  assert.ok(shared.includes('validateNewSeason'));
  assert.ok(shared.includes('saveSeason(check.value)'));
  assert.ok(!shared.includes("addRecordReturning('seasons'"));
  const admin = read('components/modules/temporadas-admin.tsx');
  assert.ok(admin.includes('validateSeasonInput'));
  assert.ok(admin.includes('mergeSeasons'));
  assert.ok(admin.includes('ConfirmModal'));
  const sistema = read('components/modules/sistema.tsx');
  assert.ok(sistema.includes('TemporadasAdminPanel'));
  assert.ok(!sistema.includes('Tornar atual'));
});

check('todo seletor de temporada pede só o ano', () => {
  const component = read('components/season-year-select.tsx');
  assert.ok(component.includes('seasonYearOptions'));
  assert.ok(component.includes('seasonYearOf'));
  assert.ok(!component.includes('seasonLabel'));
  const shared = read('components/modules/shared.tsx');
  assert.ok(shared.includes('SeasonYearSelect'));
  assert.ok(shared.includes('Outro ano…'));
  assert.ok(!shared.includes('Nova temporada'));
  assert.ok(!shared.includes('Nome da nova temporada'));
  for (const rel of [
    'components/shell.tsx',
    'components/modules/membros.tsx',
    'components/modules/engenharia.tsx',
  ]) {
    const source = read(rel);
    assert.ok(source.includes('SeasonYearSelect'), rel);
    assert.ok(!source.includes('{seasonLabel(s)}'), rel);
    assert.ok(!source.includes('{seasonLabel(season)}'), rel);
  }
  // Administração continua distinguindo registros para fundir e
  // gerir período: é a tela própria, não campo de formulário.
  const admin = read('components/modules/temporadas-admin.tsx');
  assert.ok(admin.includes('seasonLabel(other)'));
});

check('dashboard sem filtro de ano nem de protótipo', () => {
  const dashboard = read('lib/dashboard.ts');
  assert.ok(dashboard.includes('currentSeasonResolution'));
  assert.ok(!dashboard.includes('selectedSeason'));
  assert.ok(!dashboard.includes('selectedPrototypeId'));
  assert.ok(!dashboard.includes('s.is_current'));
  const shell = read('components/shell.tsx');
  assert.ok(shell.includes('Recorte de visualização'));
  assert.ok(shell.includes('prototypeSeasonLabel'));
  // Os dois filtros saíram do Início e ficam só onde filtram:
  // Projetos, ou outra tela com seleção ativa para limpar.
  assert.ok(shell.includes("pathname === '/inicio'"));
  // Aba Mapa, no hub Projetos, não consome a seleção: sem seletor morto.
  assert.ok(shell.includes("aba !== 'mapa-dependencias'"));
  assert.ok(shell.includes("pathname === '/projetos'"));
  const inicio = read('components/modules/inicio-dashboard.tsx');
  assert.ok(!inicio.includes('Vendo:'));
  assert.ok(!inicio.includes('selectedSeasonId'));
  assert.ok(!inicio.includes('selectedPrototypeId'));
  assert.ok(inicio.includes('Sem temporada atual hoje'));
  assert.ok(inicio.includes('Protótipo atual'));
});

check('carro de outra temporada não vira atual nem sugestão', () => {
  const dashboard = read('lib/dashboard.ts');
  assert.ok(!dashboard.includes("active.find((p) => /constru/i"));
  const prototypes = read('lib/prototypes.ts');
  assert.ok(prototypes.includes('seasonForCivilDate'));
  assert.ok(!prototypes.includes('s.is_current'));
  assert.ok(prototypes.includes('civilDateOf(competition.starts_at)'));
});

check('ano de competição civil em America/Bahia', () => {
  const legado = read('lib/legado.ts');
  assert.ok(legado.includes('civilDateOf(competition.starts_at)'));
  const base = read('components/modules/participacoes-base.tsx');
  assert.ok(base.includes('civilCompetitionYear'));
});

check('briefing do CalangoGPT declara escopo não aplicado', () => {
  const cali = read('lib/cali-escrita.ts');
  assert.ok(cali.includes('Escopo de temporada ainda não aplicado'));
  assert.ok(!cali.includes("x.is_current ? ' (atual)'"));
  const caliBase = read('lib/cali-base.ts');
  assert.ok(caliBase.includes("actor.has('dashboard.view')"));
  assert.ok(caliBase.includes('seasonLabel(season)'));
});

check('migration 0052 aditiva e schema declarado 0052', () => {
  const migration = read(
    'supabase/migrations/0052_temporadas_entidade_oficial.sql');
  for (const needle of [
    'starts_at', 'ends_at', 'archived_at', 'save_season',
    'merge_seasons', 'can_manage_seasons', 'audit_season_write',
    'guard_season_write',
  ]) assert.ok(migration.includes(needle), needle);
  assert.ok(!/drop table/i.test(migration));
  assert.ok(read('lib/platform-status.ts')
    .includes("export const SCHEMA_MIGRATION = '0084';"));
  const store = read('lib/store.tsx');
  assert.ok(store.includes("rpc('save_season'"));
  assert.ok(store.includes("rpc('merge_seasons'"));
  assert.ok(!store.includes('setCurrentSeason'));
});

check('nenhuma superfície mostra jargão de temporada', () => {
  const jargon = /legada|período pendente|sem período|atual pelo período|derivada do período|pendente de preenchimento/i;
  for (const rel of [
    'lib/seasons.ts',
    'lib/cali-base.ts',
    'lib/cali-escrita.ts',
    'components/modules/inicio-dashboard.tsx',
    'components/modules/engenharia.tsx',
    'components/modules/sistema.tsx',
    'components/modules/temporadas-admin.tsx',
    'components/modules/colaboracao.tsx',
    'components/modules/historia.tsx',
    'components/modules/membros-exportacao.tsx',
    'components/modules/participacoes-editores.tsx',
    'components/modules/shared.tsx',
  ]) {
    const source = read(rel);
    // Comentário interno não é superfície; string exibida é.
    const visible = source.split('\n')
      .filter((line) => !line.trim().startsWith('//')
        && !line.trim().startsWith('*'))
      .join('\n');
    assert.ok(!jargon.test(visible), rel);
  }
  // Pendência de datas: uma vez, acionável, só na Administração.
  const admin = read('components/modules/temporadas-admin.tsx');
  assert.equal(admin.split('Falta preencher as datas de').length - 1, 1);
  assert.ok(admin.includes('Use Editar na lista abaixo'));
  const inicio = read('components/modules/inicio-dashboard.tsx');
  assert.ok(inicio.includes('String(greeting.season.year)'));
});

console.log(`test:temporadas ok (${checks} verificações)`);
