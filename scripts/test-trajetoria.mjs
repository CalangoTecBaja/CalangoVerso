// Trajetória na equipe (0056, Piloto na 0059): linha do tempo
// cadastrada pela própria pessoa no perfil, no lugar dos eventos
// do site. Validação igual à do banco, quem edita, ordem
// decrescente com o atual no topo, cor de subsistema e núcleo,
// cargo selecionável com Piloto como função combinável, marco
// antigo só de Piloto legível, Gestão com núcleo salvo Gerente e
// conferência de que o perfil não mostra mais member_history nem
// o sugestor.
// Uso: npm run test:trajetoria
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'trajetoria-test-'));
prepararModulosPuros(root, tmp);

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

const traj = await loadTs('lib/trajetoria.ts', 'trajetoria.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const texto = (rel) => readFileSync(join(root, rel), 'utf8');

// 26/12/2026 em America/Bahia.
const now = new Date('2026-12-26T15:00:00.000Z');

check('exemplo de Marcelo: rótulo, ordem e contexto', () => {
  assert.equal(traj.trajectoryDateLabel(4, 2025), 'Abril 2025');
  assert.equal(traj.trajectoryDateLabel(1, 2026), 'Janeiro 2026');
  assert.equal(traj.trajectoryDateLabel(11, 2026), 'Novembro 2026');
  const entries = [
    { id: 'c', member_id: 'm', month: 11, year: 2026, role_label: 'Líder do núcleo de Gestão', nucleo_id: 'nuc-plan', is_current: true, created_at: '2026-12-01' },
    { id: 'a', member_id: 'm', month: 4, year: 2025, role_label: 'Trainee', subsystem_id: 'sub-freios', is_current: false, created_at: '2026-12-01' },
    { id: 'b', member_id: 'm', month: 1, year: 2026, role_label: 'Membro', subsystem_id: 'sub-freios', is_current: false, created_at: '2026-12-01' },
  ];
  assert.deepEqual(traj.sortTrajectory(entries).map((e) => e.id),
    ['c', 'b', 'a'], 'atual no topo, primeiro embaixo');
  const atualAntigo = entries.map((e) => ({
    ...e, is_current: e.id === 'a',
  }));
  assert.deepEqual(traj.sortTrajectory(atualAntigo).map((e) => e.id),
    ['a', 'c', 'b'], 'marco atual primeiro mesmo com data antiga');
  const subsystems = [{ id: 'sub-freios', name: 'Freios', slug: 'freios', color: '#EC4899', sort_order: 1, is_active: true }];
  const nucleos = [{ id: 'nuc-plan', slug: 'planejamento-estrategico-gestao-projetos', name: 'Planejamento Estratégico e Gestão de Projetos', sort_order: 4, is_active: true }];
  assert.equal(traj.trajectoryEntryColor(entries[1], subsystems, nucleos),
    '#EC4899', 'cor do subsistema Freios');
  assert.equal(traj.trajectoryEntryColor(entries[0], subsystems, nucleos),
    '#FFCC00', 'cor do núcleo de Planejamento');
  assert.equal(traj.trajectoryContextLabel(entries[0], subsystems, nucleos),
    'Gestão · Planejamento Estratégico e Gestão de Projetos',
  'Gestão antes do núcleo');
  assert.equal(traj.trajectoryContextLabel(
    { subsystem_id: null, nucleo_id: null }, subsystems, nucleos),
  'Equipe inteira');
});

check('marca ao lado do mês por cargo e vínculo', () => {
  const subsystems = [
    { id: 'sub-freios', name: 'Freios', slug: 'freios', color: '#EC4899', sort_order: 1, is_active: true },
    { id: 'sub-gestao', name: 'Gestão', slug: 'gestao', color: '#FFCC00', sort_order: 6, is_active: true },
  ];
  assert.deepEqual(traj.trajectoryHeaderMark(
    { role_label: 'Capitania', subsystem_id: null, nucleo_id: null },
    subsystems), { kind: 'logo' }, 'Capitania usa o logotipo da equipe');
  assert.deepEqual(traj.trajectoryHeaderMark(
    { role_label: ' capitania ', subsystem_id: 'sub-freios', nucleo_id: null },
    subsystems), { kind: 'logo' },
  'logotipo vence ícone mesmo com vínculo antigo');
  assert.deepEqual(traj.trajectoryHeaderMark(
    { role_label: 'Membro', subsystem_id: 'sub-freios', nucleo_id: null },
    subsystems),
  { kind: 'subsystem', slug: 'freios', color: '#EC4899' },
  'ícone na cor do subsistema');
  assert.deepEqual(traj.trajectoryHeaderMark(
    { role_label: 'Líder', subsystem_id: null, nucleo_id: 'nuc-rh' },
    subsystems),
  { kind: 'subsystem', slug: 'gestao', color: '#FFCC00' },
  'núcleo usa ícone e cor de Gestão');
  assert.deepEqual(traj.trajectoryHeaderMark(
    { role_label: 'Gerente', subsystem_id: 'sub-gestao', nucleo_id: null },
    subsystems),
  { kind: 'subsystem', slug: 'gestao', color: '#FFCC00' });
  for (const role_label of ['Vice-capitania', 'Orientador', 'Membro']) {
    assert.deepEqual(traj.trajectoryHeaderMark(
      { role_label, subsystem_id: null, nucleo_id: null }, subsystems),
    { kind: 'dash' }, `${role_label} sem subsistema mantém o traço`);
  }
  assert.deepEqual(traj.trajectoryHeaderMark(
    { role_label: 'Orientador', subsystem_id: 'sub-freios', nucleo_id: null },
    subsystems),
  { kind: 'subsystem', slug: 'freios', color: '#EC4899' },
  'vínculo cadastrado manda no ícone fora da Capitania');
  const ui = texto('components/modules/membro-trajetoria.tsx');
  assert.match(ui, /logo-calangotec-baja\.png/);
  assert.match(ui, /trajectoryHeaderMark/);
  assert.equal((ui.match(/<SubsystemIcon/g) ?? []).length, 1,
    'ícone só ao lado do mês, fora da linha do contexto');
});

check('validação igual à do banco', () => {
  const valid = {
    month: 4, year: 2025, role_label: 'Trainee', is_pilot: false,
    subsystem_id: 'sub-freios', nucleo_id: null,
    description: null, is_current: false,
  };
  assert.equal(traj.validateTrajectoryInput(valid, now), null);
  assert.match(traj.validateTrajectoryInput(
    { ...valid, month: 13 }, now), /mês/);
  assert.match(traj.validateTrajectoryInput(
    { ...valid, year: 2016 }, now), /2017/);
  assert.match(traj.validateTrajectoryInput(
    { ...valid, month: 1, year: 2027 }, now), /futuro/);
  assert.match(traj.validateTrajectoryInput(
    { ...valid, role_label: 'x' }, now), /2 a 80/);
  assert.match(traj.validateTrajectoryInput(
    { ...valid, nucleo_id: 'nuc' }, now), /um dos dois/);
  assert.match(traj.validateTrajectoryInput(
    { ...valid, description: 'a'.repeat(281) }, now), /280/);
});

check('quem edita: própria pessoa, Capitania e Vice, selo não', () => {
  assert.equal(traj.canEditTrajectory(
    { id: 'm', roles: ['membro'] }, 'm'), true);
  assert.equal(traj.canEditTrajectory(
    { id: 'c', roles: ['capitania'] }, 'm'), true);
  assert.equal(traj.canEditTrajectory(
    { id: 'v', roles: ['vice-capitania'] }, 'm'), true);
  assert.equal(traj.canEditTrajectory(
    { id: 'g', roles: ['gerente'] }, 'm'), false);
  assert.equal(traj.canEditTrajectory(
    { id: 's', roles: ['membro'], isSystemAdmin: true }, 'm'), false,
  'selo sozinho não edita trajetória alheia');
  assert.equal(traj.canEditTrajectory(null, 'm'), false);
});

check('cargo selecionável e Gestão com núcleo salvo Gerente', () => {
  assert.deepEqual([...traj.TRAJECTORY_ROLE_OPTIONS], [
    'Capitania', 'Vice-capitania', 'Gerente', 'Líder', 'Membro',
    'Trainee', 'Orientador',
  ], 'Piloto fora da lista de cargos: é função separada');
  const subsystems = [
    { id: 'sub-freios', name: 'Freios', slug: 'freios', color: '#EC4899', sort_order: 1, is_active: true },
    { id: 'sub-gestao', name: 'Gestão', slug: 'gestao', color: '#FFCC00', sort_order: 6, is_active: true },
  ];
  assert.equal(traj.isGestaoSubsystem(subsystems[1]), true);
  assert.equal(traj.trajectoryAreaOf(
    { subsystem_id: null, nucleo_id: 'nuc-plan' }, subsystems), 'gestao');
  assert.equal(traj.trajectoryAreaOf(
    { subsystem_id: 'sub-gestao', nucleo_id: null }, subsystems), 'gestao');
  assert.equal(traj.trajectoryAreaOf(
    { subsystem_id: 'sub-freios', nucleo_id: null }, subsystems),
  'sub-freios');
  assert.equal(traj.trajectoryAreaOf(
    { subsystem_id: null, nucleo_id: null }, subsystems), '');
  assert.equal(traj.trajectoryNeedsNucleo('gestao', 'Líder'), true);
  assert.equal(traj.trajectoryNeedsNucleo('gestao', 'Membro'), true);
  assert.equal(traj.trajectoryNeedsNucleo('gestao', 'Gerente'), false);
  assert.equal(traj.trajectoryNeedsNucleo('sub-freios', 'Líder'), false);
  assert.deepEqual(traj.applyTrajectoryArea(
    { nucleo_id: 'nuc-plan' }, 'gestao', 'Líder', 'sub-gestao'),
  { subsystem_id: null, nucleo_id: 'nuc-plan' });
  assert.deepEqual(traj.applyTrajectoryArea(
    { nucleo_id: 'nuc-plan' }, 'gestao', 'Gerente', 'sub-gestao'),
  { subsystem_id: 'sub-gestao', nucleo_id: null },
  'Gerente de Gestão sem núcleo');
  assert.deepEqual(traj.applyTrajectoryArea(
    { nucleo_id: 'nuc-plan' }, 'sub-freios', 'Membro', 'sub-gestao'),
  { subsystem_id: 'sub-freios', nucleo_id: null });
  const base = {
    month: 11, year: 2026, role_label: 'Líder', is_pilot: false,
    subsystem_id: null, nucleo_id: null,
    description: null, is_current: true,
  };
  assert.match(traj.validateTrajectoryForm(base, 'gestao', now),
    /núcleo de Gestão/);
  assert.equal(traj.validateTrajectoryForm(
    { ...base, nucleo_id: 'nuc-plan' }, 'gestao', now), null);
  assert.equal(traj.validateTrajectoryForm(
    { ...base, role_label: 'Gerente', subsystem_id: 'sub-gestao' },
    'gestao', now), null, 'Gerente não pede núcleo');
  assert.match(traj.validateTrajectoryForm(
    { ...base, role_label: '' }, '', now), /Escolha o cargo/);
  assert.equal(traj.validateTrajectoryForm(
    { ...base, role_label: 'Líder do núcleo de Gestão', nucleo_id: 'nuc-plan' },
    'gestao', now), null, 'marco antigo em texto livre segue válido');
});

check('Piloto é função combinável ao cargo, legado legível', () => {
  const gerentePiloto = {
    month: 10, year: 2024, role_label: 'Gerente', is_pilot: true,
    subsystem_id: 'sub-powertrain', nucleo_id: null,
    description: null, is_current: false,
  };
  assert.equal(traj.validateTrajectoryInput(gerentePiloto, now), null,
    'Gerente e Piloto no mesmo marco');
  assert.equal(traj.trajectoryIsPilot(gerentePiloto), true);
  assert.equal(traj.trajectoryShowsPilotBadge(gerentePiloto), true,
    'selo Piloto ao lado do cargo');
  const legado = { role_label: 'Piloto', is_pilot: false };
  assert.equal(traj.isLegacyPilotOnly(legado), true);
  assert.equal(traj.trajectoryIsPilot(legado), true,
    'marco antigo só de Piloto conta como Piloto sem a coluna');
  assert.equal(traj.trajectoryShowsPilotBadge(legado), false,
    'legado não repete Piloto em selo');
  assert.equal(traj.validateTrajectoryInput(
    { ...gerentePiloto, role_label: 'Piloto', is_pilot: true }, now),
  null, 'legado regravado continua válido');
  assert.match(traj.validateTrajectoryInput(
    { ...gerentePiloto, is_pilot: undefined }, now), /Piloto/);
  const ui = texto('components/modules/membro-trajetoria.tsx');
  assert.match(ui, /Também era Piloto neste marco/);
  assert.match(ui, /Piloto é função somada ao cargo/);
  assert.match(ui, /marco antigo, escolha o cargo da época/);
  assert.match(ui, /trajectoryShowsPilotBadge/);
  assert.match(ui, /linear-gradient\(to bottom/,
    'trilho em gradiente entre os nós');
  assert.ok(!ui.includes('Escolha o cargo ou função'),
    'cargo e função separados no formulário');
  const store = texto('lib/store.tsx');
  assert.match(store, /p_is_pilot: clean\.is_pilot/);
  assert.match(store, /MISSING_0059_MESSAGE/);
});

check('perfil mostra trajetória e não os eventos do site', () => {
  const perfil = texto('components/modules/membro-perfil.tsx');
  assert.match(perfil, /label: 'Trajetória'/);
  assert.match(perfil, /<MemberTrajectory member=\{member\} \/>/);
  assert.ok(!perfil.includes('member_history'),
    'eventos do site fora do perfil');
  assert.ok(!perfil.includes('Histórico na equipe'),
    'título antigo fora');
  const ui = texto('components/modules/membro-trajetoria.tsx');
  assert.match(ui, /Marco atual/);
  assert.ok(!ui.includes('Sugestão pelo cargo atual'),
    'sugestor retirado');
  assert.ok(!ui.includes('Sparkles'), 'sugestor retirado');
  assert.match(ui, /TRAJECTORY_ROLE_OPTIONS/);
  assert.match(ui, /Escolha o cargo</);
  assert.match(ui, /já cadastrado/);
  assert.match(ui, /Núcleo de Gestão \*/);
  assert.match(ui, /Gerente de Gestão comanda todos os núcleos/);
  assert.ok(!ui.includes('—'), 'sem travessão');
});

check('migrations 0056 e 0059, baseline anexada, versão do esquema no código', () => {
  const mig = texto('supabase/migrations/0056_trajetoria_equipe.sql');
  assert.match(mig, /create table if not exists public\.member_trajectory_entries/);
  assert.match(mig, /member_trajectory_one_current_idx/);
  assert.match(mig, /r\.slug in \('capitania', 'vice-capitania'\)/);
  assert.match(mig, /revoke all on public\.member_trajectory_entries/);
  assert.match(mig, /insert into public\.audit_logs/);
  assert.ok(!/drop table.*member_history/i.test(mig),
    'histórico do site preservado');
  assert.ok(texto('supabase/baseline/0000_baseline.sql')
    .includes('-- 0056_trajetoria_equipe.sql (anexada a baseline)'));
  const mig59 = texto('supabase/migrations/0059_trajetoria_piloto_funcao.sql');
  assert.match(mig59, /add column if not exists is_pilot boolean/);
  assert.match(mig59, /lower\(btrim\(role_label\)\) = 'piloto'/,
    'legado marcado sem inventar cargo');
  assert.match(mig59, /p_is_pilot boolean default false/);
  assert.ok(texto('supabase/baseline/0000_baseline.sql')
    .includes('-- 0059_trajetoria_piloto_funcao.sql (anexada a baseline)'));
  assert.match(texto('lib/platform-status.ts'),
    /export const SCHEMA_MIGRATION = '0085';/,
  'schema em 0059 após Marcelo rodar a 0059');
});

check('coleção preguiçosa, demo marcado e escrita só pela RPC', () => {
  assert.match(texto('lib/lazy-collections.ts'),
    /'member_trajectory',/);
  assert.match(texto('components/modules/membro-trajetoria.tsx'),
    /ensureCollections\(\['member_trajectory'\]\)/);
  assert.match(texto('lib/demo-data.ts'), /member_trajectory: \[/);
  assert.match(texto('lib/demo-data.ts'), /Trainee \[DEMO\]/);
  assert.match(texto('lib/demo-data.ts'), /Membro e Piloto ao mesmo tempo/);
  const store = texto('lib/store.tsx');
  assert.match(store, /save_member_trajectory_entry/);
  assert.match(store, /delete_member_trajectory_entry/);
  assert.match(store, /Marco de trajetória se cadastra no perfil/);
});

console.log(`${passed} verificações da trajetória aprovadas.`);
