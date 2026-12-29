// Cerca de escopo H3, frente interface: lógica pura de lib/escopo.ts
// (Capitania e Vice tudo, Gerente e Líder próprio subsistema, Membro
// próprio e próprias tarefas, Gestão por núcleo nas áreas fechadas,
// exceções) e presença do aviso nas telas que escrevem. Sem navegador.
// Uso: node scripts/test-escopo.mjs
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
const tmp = mkdtempSync(join(tmpdir(), 'escopo-'));
prepararModulosPuros(root, tmp);

async function loadTs(rel, out) {
  const src = readFileSync(join(root, rel), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './permissions'", "from './permissions.mjs'")
    .replaceAll("from './hierarquia'", "from './hierarquia.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  writeFileSync(join(tmp, out), outputText);
  return import(pathToFileURL(join(tmp, out)).href);
}

await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/permissions.ts', 'permissions.mjs');
await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
const escopo = await loadTs('lib/escopo.ts', 'escopo.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const subsystems = [
  { id: 'freios', name: 'Freios', slug: 'freios', sort_order: 1, is_active: true },
  { id: 'powertrain', name: 'Powertrain', slug: 'powertrain', sort_order: 2, is_active: true },
  { id: 'gestao', name: 'Gestão', slug: 'gestao', sort_order: 3, is_active: true },
];
const nucleos = [
  { id: 'n-rh', name: 'Recursos Humanos', slug: 'recursos-humanos', sort_order: 0, is_active: true },
  { id: 'n-pat', name: 'Patrocínios e Parcerias', slug: 'patrocinios', sort_order: 1, is_active: true },
  { id: 'n-mkt', name: 'Marketing, Comunicação e Eventos', slug: 'marketing', sort_order: 2, is_active: true },
  { id: 'n-fin', name: 'Financeiro, Compras e Logística', slug: 'financeiro', sort_order: 3, is_active: true },
  { id: 'n-plan', name: 'Planejamento Estratégico e Gestão de Projetos', slug: 'planejamento', sort_order: 4, is_active: true },
  { id: 'n-qual', name: 'Qualidade, Processos e Gestão do Conhecimento', slug: 'qualidade', sort_order: 5, is_active: true },
];
const ctx = { subsystems, nucleos, nucleoMembers: [] };
const person = (over = {}) => ({
  id: 'u1', status: 'ativo', roles: ['membro'], subsystem_ids: ['freios'],
  ...over,
});
const ev = (actor, target) => escopo.evaluateScope(actor, target, ctx);

check('Capitania e Vice escrevem na equipe toda', () => {
  for (const roles of [['capitania'], ['vice-capitania']]) {
    const actor = person({ roles, subsystem_ids: [] });
    assert.equal(ev(actor, { area: 'projeto', subsystemId: 'powertrain' }).inScope, true);
    assert.equal(ev(actor, { area: 'financeiro' }).inScope, true);
    assert.equal(ev(actor, { area: 'membros', targetSubsystemIds: ['powertrain'] }).inScope, true);
  }
});

check('Gerente e Líder só no próprio subsistema', () => {
  for (const roles of [['gerente'], ['lider_subsistema']]) {
    const actor = person({ roles });
    assert.equal(ev(actor, { area: 'tarefa', subsystemId: 'freios' }).inScope, true);
    assert.equal(ev(actor, { area: 'tarefa', subsystemId: 'powertrain' }).inScope, false);
    assert.equal(ev(actor, { area: 'projeto', subsystemId: null }).inScope, false);
  }
});

check('Membro no próprio subsistema e nas próprias tarefas', () => {
  const membro = person();
  assert.equal(ev(membro, { area: 'tarefa', subsystemId: 'freios' }).inScope, true);
  assert.equal(ev(membro, { area: 'compra', action: 'criar', subsystemId: 'powertrain' }).inScope, false);
  const atribuida = ev(membro, {
    area: 'tarefa', action: 'mover', subsystemId: 'powertrain', assigneeIds: ['u1'],
  });
  assert.equal(atribuida.inScope, true);
  assert.equal(atribuida.reason, 'tarefa_atribuida');
  // Criar tarefa em outro subsistema se atribuindo não é exceção.
  assert.equal(ev(membro, {
    area: 'tarefa', action: 'criar', subsystemId: 'powertrain', assigneeIds: ['u1'],
  }).inScope, false);
});

check('Gestão por núcleo nas áreas fechadas', () => {
  const financeiro = person({
    roles: ['lider_subsistema'], subsystem_ids: ['gestao'], nucleo_ids: ['n-fin'],
  });
  assert.equal(ev(financeiro, { area: 'financeiro' }).inScope, true);
  // Núcleo Financeiro aprova compra de qualquer subsistema; pedir
  // compra para outro subsistema continua fora.
  assert.equal(ev(financeiro, { area: 'compra', action: 'aprovar', subsystemId: 'powertrain' }).inScope, true);
  assert.equal(ev(financeiro, { area: 'compra', action: 'criar', subsystemId: 'powertrain' }).inScope, false);
  assert.equal(ev(financeiro, { area: 'financeiro', subsystemId: 'powertrain' }).inScope, true);
  assert.equal(ev(financeiro, { area: 'patrocinio' }).inScope, false);
  const rh = person({ subsystem_ids: ['gestao'], nucleo_ids: ['n-rh'] });
  assert.equal(ev(rh, { area: 'membros', targetSubsystemIds: ['powertrain'] }).inScope, true);
  assert.equal(ev(rh, { area: 'seletivo' }).inScope, true);
  const marketing = person({ subsystem_ids: ['gestao'], nucleo_ids: ['n-mkt'] });
  assert.equal(ev(marketing, { area: 'comunicado', action: 'criar' }).inScope, true);
  // Marketing aberto: qualquer pessoa de Gestão publica comunicado.
  const gestaoSemNucleo = person({ subsystem_ids: ['gestao'] });
  assert.equal(ev(gestaoSemNucleo, { area: 'comunicado', action: 'criar' }).inScope, true);
  assert.equal(ev(person(), { area: 'oficina', subsystemId: null }).inScope, true);
  const patrocinios = person({ subsystem_ids: ['gestao'], nucleo_ids: ['n-pat'] });
  assert.equal(ev(patrocinios, { area: 'patrocinio' }).inScope, true);
  const qualidade = person({ subsystem_ids: ['gestao'], nucleo_ids: ['n-qual'] });
  assert.equal(ev(qualidade, { area: 'qualidade', subsystemId: 'gestao' }).inScope, true);
  const planejamento = person({ subsystem_ids: ['gestao'], nucleo_ids: ['n-plan'] });
  assert.equal(ev(planejamento, { area: 'projeto', subsystemId: null }).inScope, true);
  assert.equal(ev(planejamento, {
    area: 'projeto', action: 'excluir', subsystemId: 'powertrain',
  }).inScope, false);
});

check('núcleo dono da área em registro de outro subsistema, igual ao banco', () => {
  // Espelho de scope_actor_in_scope (0035): quem cuida da área é o
  // núcleo, mesmo quando o registro é ligado a outro subsistema.
  const financeiro = person({ subsystem_ids: ['gestao'], nucleo_ids: ['n-fin'] });
  for (const action of ['criar', 'editar', 'excluir', 'aprovar']) {
    assert.equal(ev(financeiro, {
      area: 'financeiro', action, subsystemId: 'powertrain',
    }).inScope, true, `financeiro ${action} em outro subsistema`);
  }
  // Exceção parcial da compra: aprovar e acompanhar sim, pedir não.
  assert.equal(ev(financeiro, {
    area: 'compra', action: 'editar', subsystemId: 'powertrain',
  }).inScope, true);
  assert.equal(ev(financeiro, {
    area: 'compra', action: 'criar', subsystemId: 'powertrain',
  }).inScope, false);
  const rh = person({ subsystem_ids: ['gestao'], nucleo_ids: ['n-rh'] });
  assert.equal(ev(rh, {
    area: 'membros', subsystemId: 'powertrain',
    targetSubsystemIds: ['powertrain'],
  }).inScope, true);
  assert.equal(ev(rh, {
    area: 'seletivo', subsystemId: 'powertrain',
  }).inScope, true);
  const patrocinios = person({ subsystem_ids: ['gestao'], nucleo_ids: ['n-pat'] });
  assert.equal(ev(patrocinios, {
    area: 'patrocinio', subsystemId: 'powertrain',
  }).inScope, true);
  const marketing = person({ subsystem_ids: ['gestao'], nucleo_ids: ['n-mkt'] });
  assert.equal(ev(marketing, {
    area: 'comunicado', subsystemId: 'powertrain',
  }).inScope, true);
  assert.equal(ev(marketing, {
    area: 'calendario', subsystemId: 'powertrain',
  }).inScope, true);
  const qualidade = person({ subsystem_ids: ['gestao'], nucleo_ids: ['n-qual'] });
  assert.equal(ev(qualidade, {
    area: 'qualidade', subsystemId: 'powertrain',
  }).inScope, true);
  assert.equal(ev(qualidade, {
    area: 'conhecimento', subsystemId: 'powertrain',
  }).inScope, true);
  // Núcleo de outra área não ganha o registro do outro subsistema.
  assert.equal(ev(financeiro, {
    area: 'patrocinio', subsystemId: 'powertrain',
  }).inScope, false);
  assert.equal(ev(rh, {
    area: 'financeiro', subsystemId: 'powertrain',
  }).inScope, false);
  // Trainee vinculado ao núcleo não escreve por núcleo; núcleo
  // inativo também não dá escrita de área.
  const traineeNucleo = person({
    roles: ['trainee'], subsystem_ids: ['gestao'],
    nucleo_ids: ['n-fin'],
  });
  assert.equal(ev(traineeNucleo, {
    area: 'financeiro', subsystemId: 'powertrain',
  }).inScope, false);
  const ctxInativo = {
    ...ctx,
    nucleos: nucleos.map((n) => (n.id === 'n-fin'
      ? { ...n, is_active: false } : n)),
  };
  assert.equal(escopo.evaluateScope(financeiro, {
    area: 'financeiro', subsystemId: 'powertrain',
  }, ctxInativo).inScope, false);
});

check('Gerente de Gestão comanda os núcleos, sem invadir outro subsistema', () => {
  const gerenteGestao = person({ roles: ['gerente'], subsystem_ids: ['gestao'] });
  assert.equal(ev(gerenteGestao, { area: 'financeiro' }).inScope, true);
  assert.equal(ev(gerenteGestao, { area: 'patrocinio' }).inScope, true);
  assert.equal(ev(gerenteGestao, { area: 'tarefa', subsystemId: 'gestao' }).inScope, true);
  assert.equal(ev(gerenteGestao, { area: 'tarefa', subsystemId: 'powertrain' }).inScope, false);
});

check('exceções: compra ligada, emergência, próprio registro, estoque', () => {
  const membro = person();
  const ligada = ev(membro, {
    area: 'compra', action: 'criar', subsystemId: 'powertrain',
    linkedSubsystemId: 'freios',
  });
  assert.equal(ligada.inScope, true);
  assert.equal(ligada.reason, 'compra_ligada');
  // Aprovar a própria compra ligada não é exceção.
  assert.equal(ev(membro, {
    area: 'compra', action: 'aprovar', subsystemId: 'powertrain',
    linkedSubsystemId: 'freios',
  }).inScope, false);
  assert.equal(ev(membro, {
    area: 'membros', targetSubsystemIds: ['powertrain'], emergency: true,
  }).inScope, true);
  assert.equal(ev(membro, {
    area: 'membros', ownerId: 'u1', targetSubsystemIds: ['powertrain'],
  }).inScope, true);
  assert.equal(ev(membro, {
    area: 'estoque', action: 'registrar', subsystemId: 'powertrain',
    inventoryMoveType: 'retirada',
  }).inScope, true);
  assert.equal(ev(membro, {
    area: 'estoque', action: 'registrar', subsystemId: 'powertrain',
    inventoryMoveType: 'ajuste',
  }).inScope, false);
  assert.equal(ev(membro, {
    area: 'estoque', action: 'criar', subsystemId: 'freios',
  }).inScope, true);
});

check('Trainee e Orientador sem escrita operacional; selo não dá escopo', () => {
  const trainee = person({ roles: ['trainee'] });
  assert.equal(ev(trainee, { area: 'tarefa', subsystemId: 'freios' }).inScope, false);
  const orientador = person({ roles: ['orientador'], subsystem_ids: [] });
  assert.equal(ev(orientador, { area: 'comunicado', action: 'criar' }).inScope, true);
  assert.equal(ev(orientador, { area: 'tarefa', subsystemId: 'freios' }).inScope, false);
  const selo = person({ roles: ['membro'], subsystem_ids: [], is_system_admin: true });
  assert.equal(ev(selo, { area: 'projeto', subsystemId: 'freios' }).inScope, false);
});

check('texto do aviso: dentro, fora em aviso, fora na trava, sem cerca', () => {
  const membro = person();
  const dentro = escopo.scopeNoticeText(
    ev(membro, { area: 'tarefa', subsystemId: 'freios' }),
    { mode: 'aviso', available: true });
  assert.match(dentro, /Escopo: Freios/);
  const fora = ev(membro, { area: 'tarefa', subsystemId: 'powertrain' });
  const aviso = escopo.scopeNoticeText(fora, { mode: 'aviso', available: true });
  assert.match(aviso, /Fora do seu escopo \(Freios\)/);
  assert.match(aviso, /Você pode continuar/);
  assert.match(aviso, /registrada para conferência/);
  const trava = escopo.scopeNoticeText(fora, { mode: 'trava', available: true });
  assert.match(trava, /será recusada/);
  const semCerca = escopo.scopeNoticeText(fora, { mode: null, available: false });
  assert.match(semCerca, /ainda não está ativa/);
  for (const text of [dentro, aviso, trava, semCerca]) {
    assert.ok(!text.includes('—'), `travessão em: ${text}`);
  }
  // Compacto do formulário (L3): uma linha curta dentro do escopo e
  // consequência preservada fora dele, nos três estados da cerca.
  const dentroCurto = escopo.scopeNoticeText(
    ev(membro, { area: 'tarefa', subsystemId: 'freios' }),
    { mode: 'aviso', available: true }, true);
  assert.equal(dentroCurto, 'Escopo: Freios. Dentro do seu escopo.');
  const avisoCurto = escopo.scopeNoticeText(
    fora, { mode: 'aviso', available: true }, true);
  assert.match(avisoCurto, /Fora do seu escopo \(Freios\)/);
  assert.match(avisoCurto, /Você pode continuar; fica registrado/);
  assert.ok(avisoCurto.length < aviso.length);
  assert.match(escopo.scopeNoticeText(
    fora, { mode: 'trava', available: true }, true), /será recusada/);
  assert.match(escopo.scopeNoticeText(
    fora, { mode: null, available: false }, true),
  /sem registro de aviso/);
});

check('recusa clara sem nome de tabela e tradução de erro do banco', () => {
  const fora = ev(person(), { area: 'compra', subsystemId: 'powertrain' });
  const recusa = escopo.scopeRefusalText(fora);
  assert.match(recusa, /cerca de escopo/);
  assert.ok(!/scope_fence|purchase_requests/.test(recusa));
  assert.match(
    escopo.scopeFenceErrorText('scope_fence: fora do escopo em purchase_requests'),
    /cerca de escopo/);
  assert.equal(escopo.scopeFenceErrorText('duplicate key value'), null);
});

check('quem vê avisos e quem troca o modo', () => {
  assert.equal(escopo.canViewScopeWarnings(person({ roles: ['capitania'] })), true);
  assert.equal(escopo.canViewScopeWarnings(person({ roles: ['vice-capitania'] })), true);
  assert.equal(escopo.canViewScopeWarnings(person({ roles: ['gerente'] })), false);
  assert.equal(escopo.canToggleScopeFence(
    person({ roles: ['capitania'], is_system_admin: true })), true);
  assert.equal(escopo.canToggleScopeFence(person({ roles: ['capitania'] })), false);
  assert.equal(escopo.canToggleScopeFence(
    person({ roles: ['vice-capitania'], is_system_admin: true })), false);
  assert.match(escopo.scopeFenceToggleRefusal(person({ roles: ['capitania'] })), /selo/);
  assert.match(escopo.scopeFenceModeConsequence('trava'), /recusada/);
  assert.match(escopo.scopeFenceModeConsequence('aviso'), /registrada/);
});

check('contrato do banco: normalização tolerante', () => {
  assert.equal(escopo.normalizeScopeFenceMode('aviso'), 'aviso');
  assert.equal(escopo.normalizeScopeFenceMode('trava'), 'trava');
  assert.equal(escopo.normalizeScopeFenceMode('outra'), null);
  const settings = escopo.normalizeScopeFenceSettings({
    mode: 'aviso', updated_by: 'u9', updated_at: '2026-12-25T00:00:00Z',
  });
  assert.equal(settings.mode, 'aviso');
  assert.equal(settings.updatedBy, 'u9');
  const warning = escopo.normalizeScopeFenceWarning({
    id: 'w1', actor_id: 'u1', area: 'tarefa', action: 'editar',
    record_id: 't1', record_label: 'Tarefa X', subsystem_id: 'freios',
    created_at: '2026-12-25T00:00:00Z',
  });
  assert.equal(warning.actorId, 'u1');
  assert.equal(escopo.scopeAreaLabel(warning.area), 'Tarefa');
});

check('aviso de escopo presente nas telas que escrevem', () => {
  const read = (rel) => lerFonteExpandida(root, rel);
  const expectations = [
    ['components/modules/projetos.tsx', /area: 'tarefa'/, /area: 'projeto'/],
    ['components/modules/recursos.tsx', /area: 'compra'/, /area: 'estoque'/],
    ['components/modules/patrocinios.tsx', /area: 'patrocinio'/],
    ['components/modules/central.tsx', /area: 'comunicado'/, /area: 'calendario'/],
    ['components/modules/equipe.tsx', /area: 'conhecimento'/],
    ['components/modules/membros.tsx', /area: 'membros'/],
    ['components/modules/engenharia.tsx', /area: 'engenharia'/],
    ['components/modules/shared.tsx', /engenharia/, /qualidade/, /financeiro/],
    ['components/modules/integracao-operacional.tsx', /area: 'compra'/, /retirada/],
    ['components/modules/sistema.tsx', /ScopeFencePanel/, /Avisos de cerca/],
    ['components/modules/escopo.tsx', /canViewScopeWarnings/, /scopeFenceModeConsequence/],
    ['lib/store.tsx', /scope_fence_settings/, /scope_fence_warnings/, /set_scope_fence_mode/],
  ];
  for (const [file, ...patterns] of expectations) {
    const source = read(file);
    for (const pattern of patterns) {
      assert.match(source, pattern, `${file} sem ${pattern}`);
    }
    assert.match(source, /ScopeNotice|ScopeFencePanel|scopeFence/);
  }
});

console.log(`test:escopo OK (${passed} verificações)`);
