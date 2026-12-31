// Exercita a lógica pura de Membros (lib/members.ts + lib/permissions.ts +
// seed demo + migration 0012): CPF, telefone, completude sem penalizar
// "prefiro não informar", organograma, importação com duplicidade,
// exportação padrão sem sensível e saúde isolada do administrador.
// Sem navegador e sem Supabase. Uso: npm run test:members
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'members-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './csv'", "from './csv.mjs'")
    .replaceAll("from './birthdays'", "from './birthdays.mjs'")
    .replaceAll("from './hierarquia'", "from './hierarquia.mjs'")
    .replaceAll("from './permissions'", "from './permissions.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/birthdays.ts', 'birthdays.mjs');
const perms = await loadTs('lib/permissions.ts', 'permissions.mjs');
const hier = await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
await loadTs('lib/csv.ts', 'csv.mjs');
const members = await loadTs('lib/members.ts', 'members.mjs');
const demo = await loadTs('lib/demo-data.ts', 'demo-data.mjs');
const {
  isValidCpf, normalizeCpf, formatCpf, maskCpf, normalizePhoneBR,
  isValidPhoneBR, formatPhoneBR, computeCompleteness, buildOrgChart,
  filterMembers, directorySearchText, validateImportRows, buildExport,
  DEFAULT_EXPORT_KEYS, EXPORT_FIELDS, canAccessCategory,
  sanitizeSelfMemberPatch, verificationCode, emergencyCardData,
  allergyLabel, parseCsv, importTemplateCsv, memberStats, fullNameWorthShowing,
  canTransitionDataRequest, validateDataRequestDecision, sortDataRequests,
  isDataRequestOpen, DEFAULT_PRIVACY_POLICY, privacyPolicyPending,
  validatePrivacyPolicy, exportAuditEntries, emergencyQuickList,
  EMERGENCY_PURPOSE_SUGGESTIONS,
} = members;

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const data = demo.buildDemoData();
const byId = (id) => data.members.find((m) => m.id === id);
const personalOf = (m) => data.member_personal_data.find((x) => x.member_id === m.id);
const healthOf = (m) => data.member_health_data.find((x) => x.member_id === m.id);
const emergencyOf = (m) => data.member_emergency_contacts.filter((x) => x.member_id === m.id);

// --- CPF -------------------------------------------------------------------
check('CPF válido (fictício sequencial) passa nos dígitos verificadores', () => {
  assert.equal(isValidCpf('000.000.001-91'), true);
  assert.equal(isValidCpf('00000000272'), true);
  assert.equal(normalizeCpf('000.000.001-91'), '00000000191');
  assert.equal(formatCpf('00000000191'), '000.000.001-91');
});
check('CPF inválido é rejeitado (dígito errado, repetido, curto)', () => {
  assert.equal(isValidCpf('000.000.001-92'), false);
  assert.equal(isValidCpf('111.111.111-11'), false);
  assert.equal(isValidCpf('123'), false);
  assert.equal(isValidCpf(''), false);
});
check('máscara de CPF mostra só os verificadores', () => {
  assert.equal(maskCpf('00000000191'), '***.***.***-91');
  assert.ok(!maskCpf('00000000191').includes('000.000'));
});

// --- Telefone --------------------------------------------------------------
check('telefone BR normaliza com +55 (celular e fixo)', () => {
  assert.equal(normalizePhoneBR('(71) 90000-0001'), '+5571900000001');
  assert.equal(normalizePhoneBR('+55 71 90000-0001'), '+5571900000001');
  assert.equal(normalizePhoneBR('71 3333-4444'), '+557133334444');
  assert.equal(formatPhoneBR('+5571900000001'), '+55 (71) 90000-0001');
});
check('telefone inválido é rejeitado', () => {
  assert.equal(isValidPhoneBR('90000-0001'), false); // sem DDD
  assert.equal(isValidPhoneBR('(71) 80000-0001'), false); // celular sem 9
  assert.equal(isValidPhoneBR('(01) 90000-0001'), false); // DDD inválido
  assert.equal(normalizePhoneBR('abc'), null);
});

// --- Completude ------------------------------------------------------------
check('completude: cadastro cheio = completo 100%', () => {
  const m = byId('m-capitania');
  const detail = computeCompleteness(m, personalOf(m), healthOf(m), emergencyOf(m).length);
  assert.equal(detail.percent, 100);
  assert.equal(detail.status, 'completo');
  assert.deepEqual(detail.pending_fields, []);
});
check('completude: "não sei" responde; prefiro legado e curso pendem', () => {
  const m = byId('m-gerente'); // sangue prefiro_nao_informar, sem curso
  const detail = computeCompleteness(m, personalOf(m), healthOf(m), emergencyOf(m).length);
  assert.equal(detail.percent, 75); // 6 de 8
  assert.deepEqual(detail.pending_fields, ['Curso', 'Saúde emergencial']);
  const piloto = byId('m-piloto'); // alergia prefere, sem nascimento/curso
  const d2 = computeCompleteness(piloto, personalOf(piloto), healthOf(piloto), 1);
  assert.equal(d2.percent, 63); // 5 de 8
  assert.deepEqual(d2.pending_fields,
    ['Curso', 'Documentos obrigatórios', 'Saúde emergencial']);
  const membro = byId('m-membro'); // nao_sei/nao_sabe + modelo novo, sem curso
  const d3 = computeCompleteness(membro, personalOf(membro), healthOf(membro), 1);
  assert.equal(d3.percent, 88); // 7 de 8
  assert.deepEqual(d3.pending_fields, ['Curso']);
  // Pendência de documento/saúde é genérica: campo sensível nunca nomeado.
  assert.ok(!d3.pending_fields.includes('RG'));
  assert.ok(!d3.pending_fields.includes('CPF'));
});
check('completude: pendente = aguardando; antigo = atualização necessária', () => {
  const pendente = byId('m-pendente');
  assert.equal(computeCompleteness(pendente, undefined, undefined, 0).status, 'aguardando');
  const m = byId('m-capitania');
  const old = { ...personalOf(m), updated_at: '2020-01-01T00:00:00Z' };
  const oldHealth = { ...healthOf(m), updated_at: '2020-01-01T00:00:00Z' };
  const oldMember = { ...m, updated_at: '2020-01-01T00:00:00Z' };
  const detail = computeCompleteness(oldMember, old, oldHealth, 1);
  assert.equal(detail.status, 'atualizacao_necessaria');
});
check('completude: categoria faltante é genérica, sem revelar saúde', () => {
  const trainee = byId('m-trainee');
  const detail = computeCompleteness(trainee, undefined, undefined, 0);
  // 0032: documentos/saúde entram como categoria genérica, sem campo
  // sensível nomeado e sem nenhum valor.
  assert.ok(detail.missing_categories.includes('documentos'));
  assert.ok(detail.missing_categories.includes('saúde'));
  assert.ok(!detail.missing_categories.join(' ').match(/sangue|alergia|\bcpf\b|\brg\b/i));
  assert.ok(detail.pending_fields.every((f) => [
    'Telefone de contato', 'Contato de emergência', 'Cargo',
    'Subsistema', 'Ingresso na equipe', 'Curso',
    'Documentos obrigatórios', 'Saúde emergencial',
  ].includes(f)));
});
check('alergia "não sabe" nunca vira ausência', () => {
  assert.equal(allergyLabel(healthOf(byId('m-membro'))), 'Não sabe');
  assert.match(allergyLabel(healthOf(byId('m-lider'))), /Possui/);
  assert.equal(allergyLabel(undefined), 'Não informado');
});

// --- Diretório: busca/filtros sem sensível ---------------------------------
check('busca do diretório nunca indexa CPF/RG/saúde/emergência/telefone', () => {
  const m = byId('m-lider');
  const text = directorySearchText(m, data.subsystems, false);
  for (const secret of ['00000000353', 'DEMO-0003', '9000000003', 'poeira', 'a-']) {
    assert.ok(!text.includes(secret.toLowerCase()), `vazou: ${secret}`);
  }
  assert.ok(text.includes('líder demo'));
  assert.ok(!text.includes(m.email)); // e-mail só autorizado
  assert.ok(directorySearchText(m, data.subsystems, true).includes(m.email));
});
check('filtros combináveis do diretório', () => {
  const ctx = {
    subsystems: data.subsystems,
    canSeeEmail: () => false,
    completenessOf: (m) => computeCompleteness(
      m, personalOf(m), healthOf(m), emergencyOf(m).length).status,
  };
  const base = {
    query: '', subsystemId: '', role: '', situation: '', entrySeasonId: '',
    leadership: '', trainee: '', completeness: '',
  };
  assert.equal(filterMembers(data.members, { ...base, trainee: 'trainees' }, ctx).length, 1);
  assert.equal(filterMembers(data.members, { ...base, situation: 'pendente' }, ctx).length, 1);
  assert.ok(filterMembers(data.members, { ...base, leadership: 'liderancas' }, ctx)
    .every((m) => members.isLeadership(m)));
  assert.equal(filterMembers(data.members,
    { ...base, subsystemId: 'sub-estrutura' }, ctx)[0].id, 'm-lider');
  assert.equal(filterMembers(data.members,
    { ...base, query: 'estrutura' }, ctx).length, 1);
  assert.equal(filterMembers(data.members,
    { ...base, completeness: 'aguardando' }, ctx).length, 1);
});
check('indicadores derivados do seed demo', () => {
  const stats = memberStats(data.members, data.subsystems);
  assert.deepEqual(stats, {
    total: 11, ativos: 9, inativos: 1, trainees: 1,
    liderancas: 4, subsistemas: 7, pendentes: 1,
  });
});

// --- Organograma -----------------------------------------------------------
check('organograma em faixas: pessoa uma vez, contagem fecha, Gestão nos núcleos', () => {
  const nucleos = hier.GESTAO_NUCLEO_NAMES.map((name, i) => ({
    id: `nuc-${i + 1}`, slug: `nucleo-${i + 1}`, name,
    sort_order: i, is_active: true,
  }));
  const links = [
    { user_id: 'm-vice', nucleo_id: 'nuc-1', is_primary: true, is_leader: true },
    { user_id: 'm-admin', nucleo_id: 'nuc-1', is_primary: true, is_leader: false },
    { user_id: 'm-gerente', nucleo_id: 'nuc-4', is_primary: true, is_leader: true },
  ];
  const org = buildOrgChart(data.members, data.subsystems, nucleos, links);
  // Comando e Orientador uma vez na faixa própria, fora dos cartões.
  assert.deepEqual(org.capitania.map((p) => p.member.id), ['m-capitania']);
  assert.deepEqual(org.viceCapitania.map((p) => p.member.id), ['m-vice']);
  assert.deepEqual(org.orientadores.map((p) => p.member.id), ['m-orientador']);
  assert.match(org.capitania[0].alsoIn.join(','), /Gestão/);
  assert.equal(org.cards.length, 7);
  const placedIds = [
    ...org.capitania, ...org.viceCapitania, ...org.orientadores,
    ...org.semSubsistema,
  ].map((p) => p.member.id);
  for (const card of org.cards) {
    const inCard = [
      ...card.gerentes, ...card.lideres, ...card.people, ...card.semNucleo,
      ...card.nucleos.flatMap((n) => [
        ...(n.leader ? [n.leader] : []), ...n.people,
      ]),
    ].map((p) => p.member.id);
    assert.equal(card.count, inCard.length, card.subsystem.name);
    placedIds.push(...inCard);
  }
  // Cada pessoa ativa aparece uma vez e a soma fecha.
  assert.equal(new Set(placedIds).size, placedIds.length);
  assert.equal(placedIds.length, org.activeCount);
  assert.equal(org.activeCount, 9);
  const gestao = org.cards.find((c) => /Gestão/.test(c.subsystem.name));
  assert.deepEqual(gestao.gerentes.map((p) => p.member.id), ['m-gerente']);
  assert.equal(gestao.nucleos.length, 6);
  assert.equal(gestao.nucleos[0].leader, null); // vice lidera, mas está no comando
  assert.deepEqual(
    gestao.nucleos[0].people.map((p) => p.member.id), ['m-admin']);
  assert.ok(org.nucleosSemLider >= 5);
  // Vínculo secundário é texto e linha cinza opcional, sem duplicar a
  // colocação: gerente também em Powertrain, líder também em Gestão.
  assert.match(gestao.gerentes[0].alsoIn.join(','), /Powertrain/);
  const powertrain = org.cards.find((c) => c.subsystem.id === 'sub-powertrain');
  assert.ok(powertrain.secondary.some((p) => p.member.id === 'm-gerente'));
  const estrutura = org.cards.find((c) => c.subsystem.id === 'sub-estrutura');
  assert.deepEqual(estrutura.lideres.map((p) => p.member.id), ['m-lider']);
  assert.match(estrutura.lideres[0].alsoIn.join(','), /Gestão/);
  const eletronica = org.cards.find((c) => c.subsystem.id === 'sub-eletronica');
  assert.deepEqual(eletronica.people.map((p) => p.member.id), ['m-trainee']);
  // Pendente e arquivado fora; nada sensível na estrutura.
  const all = JSON.stringify(org);
  assert.ok(!all.includes('m-pendente'));
  assert.ok(!all.includes('m-arquivado'));
  assert.ok(!/cpf|00000000|poeira/i.test(all));
  assert.ok(!/Administrador \(selo técnico\)|liderança do subsistema|núcleo principal/.test(all));
});
check('organograma: sem subsistema, sem núcleo e ordem por cargo', () => {
  const base = {
    email: 'x@demo.calangoverso', subsystem_ids: [], status: 'ativo',
    created_at: '2026-01-01T00:00:00Z',
  };
  const members = [
    { ...base, id: 'a-trainee', full_name: 'Ana Trainee', roles: ['trainee'], subsystem_ids: ['sub-freios'], primary_subsystem_id: 'sub-freios' },
    { ...base, id: 'b-membro', full_name: 'Bia Membro', roles: ['membro'], subsystem_ids: ['sub-freios'], primary_subsystem_id: 'sub-freios' },
    { ...base, id: 'c-sem', full_name: 'Caio Sem', roles: ['membro'] },
    { ...base, id: 'd-gestao', full_name: 'Duda Gestão', roles: ['membro'], subsystem_ids: ['sub-gestao'], primary_subsystem_id: 'sub-gestao' },
  ];
  const nucleos = [{ id: 'n1', slug: 'n1', name: 'Núcleo Um', sort_order: 0, is_active: true }];
  const org = buildOrgChart(members, data.subsystems, nucleos, []);
  const freios = org.cards.find((c) => c.subsystem.id === 'sub-freios');
  assert.deepEqual(freios.people.map((p) => p.member.id), ['b-membro', 'a-trainee']);
  assert.deepEqual(org.semSubsistema.map((p) => p.member.id), ['c-sem']);
  const gestao = org.cards.find((c) => c.subsystem.id === 'sub-gestao');
  assert.deepEqual(gestao.semNucleo.map((p) => p.member.id), ['d-gestao']);
  assert.equal(org.nucleosSemLider, 1);
});

check('organograma: Líder de Gestão conta e lidera o núcleo principal', () => {
  const base = {
    email: 'x@demo.calangoverso', status: 'ativo',
    created_at: '2026-01-01T00:00:00Z',
    subsystem_ids: ['sub-gestao', 'sub-freios'],
    primary_subsystem_id: 'sub-gestao',
  };
  const members = [
    { ...base, id: 'lider-plan', full_name: 'Líder Planejamento', roles: ['lider_subsistema'] },
    { ...base, id: 'membro-rh', full_name: 'Membro RH', roles: ['membro'] },
  ];
  const nucleos = [
    { id: 'n-rh', slug: 'recursos-humanos', name: 'Recursos Humanos', sort_order: 0, is_active: true },
    { id: 'n-plan', slug: 'planejamento', name: 'Planejamento', sort_order: 1, is_active: true },
  ];
  const links = [
    { user_id: 'lider-plan', nucleo_id: 'n-plan', is_primary: true, is_leader: false },
    { user_id: 'membro-rh', nucleo_id: 'n-rh', is_primary: true, is_leader: false },
  ];
  const org = buildOrgChart(members, data.subsystems, nucleos, links);
  const gestao = org.cards.find((c) => c.subsystem.id === 'sub-gestao');
  assert.equal(gestao.count, 2);
  assert.deepEqual(gestao.lideres, []);
  assert.equal(gestao.nucleos[1].count, 1);
  assert.equal(gestao.nucleos[1].leader.member.id, 'lider-plan');
  assert.equal(gestao.nucleos[0].count, 1);
  assert.equal(gestao.nucleos[0].leader, null);
});
check('um núcleo por pessoa: resíduo resolve pelo principal e troca sai inteira', () => {
  const links = [
    { user_id: 'u1', nucleo_id: 'plan', is_primary: true, is_leader: false },
    { user_id: 'u1', nucleo_id: 'rh', is_primary: false, is_leader: true },
    { user_id: 'u2', nucleo_id: 'plan', is_primary: true, is_leader: false },
  ];
  assert.deepEqual(hier.singleNucleoLinks(links)
    .filter((l) => l.user_id === 'u1')
    .map((l) => [l.nucleo_id, l.is_primary, l.is_leader]),
  [['plan', true, false]]);
  const trocado = hier.replacePrimaryNucleoLinks(links, 'u1', 'rh');
  assert.deepEqual(trocado.filter((l) => l.user_id === 'u1')
    .map((l) => [l.nucleo_id, l.is_primary, l.is_leader]),
  [['rh', true, true]]);
  const voltou = hier.replacePrimaryNucleoLinks(trocado, 'u1', 'plan');
  assert.deepEqual(voltou.filter((l) => l.user_id === 'u1')
    .map((l) => [l.nucleo_id, l.is_primary, l.is_leader]),
  [['plan', true, false]]);
  assert.equal(voltou.filter((l) => l.user_id === 'u2').length, 1);
});

// --- Permissões: saúde isolada ---------------------------------------------
const permsOf = (...roles) =>
  hier.effectiveMemberPermissions({ status: 'ativo', roles });
check('selo de Administrador NÃO tem saúde/emergência/pessoal/exportação sensível nem comando', () => {
  const admin = hier.effectiveMemberPermissions({
    status: 'ativo', roles: ['membro'], is_system_admin: true,
  });
  for (const p of [
    'members.view_health_data', 'members.edit_health_data',
    'members.view_emergency_contacts', 'members.edit_emergency_contacts',
    'members.view_personal_data', 'members.edit_personal_data',
    'members.export_sensitive_data',
  ]) assert.equal(admin.has(p), false, p);
  assert.equal(admin.has('admin.access'), true);
  assert.equal(admin.has('members.manage'), false);
  assert.equal(admin.has('members.approve'), false);
  assert.equal(admin.has('members.view_access_logs'), false);
  assert.equal(admin.has('members.view_directory'), true);
});
check('capitania é a guardiã; orientador só consulta saúde/emergência', () => {
  const cap = permsOf('capitania');
  assert.equal(cap.has('members.view_health_data'), true);
  assert.equal(cap.has('members.edit_health_data'), true);
  assert.equal(cap.has('members.export_sensitive_data'), true);
  assert.equal(cap.has('admin.access'), false);
  const ori = permsOf('orientador');
  assert.equal(ori.has('members.view_health_data'), true);
  assert.equal(ori.has('members.view_emergency_contacts'), true);
  assert.equal(ori.has('members.edit_health_data'), false);
  assert.equal(ori.has('members.export_sensitive_data'), false);
  const gerente = permsOf('gerente');
  assert.equal(gerente.has('members.edit_personal_data'), true);
  assert.equal(gerente.has('members.view_health_data'), false);
  for (const role of ['lider_subsistema', 'membro', 'trainee']) {
    const p = permsOf(role);
    assert.equal(p.has('members.view_directory'), true, role);
    assert.equal(p.has('members.view_health_data'), false, role);
    assert.equal(p.has('members.view_personal_data'), false, role);
  }
});
check('acesso por categoria: própria pessoa sempre; terceiro só com permissão', () => {
  const membro = permsOf('membro');
  assert.equal(canAccessCategory(membro, 'saude', true, 'edit'), true);
  assert.equal(canAccessCategory(membro, 'saude', false, 'view'), false);
  const admin = hier.effectiveMemberPermissions({
    status: 'ativo', roles: ['membro'], is_system_admin: true,
  });
  assert.equal(canAccessCategory(admin, 'emergencia', false, 'view'), false);
  const cap = permsOf('capitania');
  assert.equal(canAccessCategory(cap, 'emergencia', false, 'edit'), true);
});
check('autocadastro não eleva privilégio (patch sanitizado)', () => {
  const patch = sanitizeSelfMemberPatch({
    display_name: 'Novo nome', roles: ['administrador'],
    subsystem_ids: ['sub-gestao'], status: 'ativo', email: 'x@y.com',
    primary_subsystem_id: 'sub-gestao', entry_date: '2020-01-01',
  });
  assert.deepEqual(patch, { display_name: 'Novo nome' });
  assert.deepEqual(sanitizeSelfMemberPatch({ status: 'arquivado' }),
    { status: 'arquivado' }); // desativar a própria conta continua possível
});

// --- Importação ------------------------------------------------------------
const importCtx = (canEdit) => ({
  existingEmails: new Set(data.members.map((m) => m.email.toLowerCase())),
  existingCpfs: new Set(data.member_personal_data.map((x) => x.cpf).filter(Boolean)),
  subsystems: data.subsystems,
  seasons: data.seasons,
  canEditCategory: canEdit,
});
check('importação: linha válida passa; duplicidades são puladas, não sobrescritas', () => {
  const rows = [
    { nome_completo: 'Nova Pessoa [DEMO]', email_autenticacao: 'nova@demo.calangoverso', cargos: 'membro', subsistema_principal: 'Freios' },
    { nome_completo: 'Duplicada E-mail', email_autenticacao: 'membro@demo.calangoverso' },
    { nome_completo: 'Duplicada CPF', email_autenticacao: 'outra@demo.calangoverso', cpf: '000.000.001-91' },
    { nome_completo: 'Repetida no arquivo', email_autenticacao: 'nova@demo.calangoverso' },
  ];
  const result = validateImportRows(rows, importCtx(() => true));
  assert.deepEqual(result[0].errors, []);
  assert.equal(result[0].duplicate, null);
  assert.match(result[1].duplicate, /E-mail já cadastrado/);
  assert.match(result[2].duplicate, /CPF já cadastrado/);
  assert.match(result[3].duplicate, /repetido no arquivo/);
});
check('importação: inconsistências viram erro da linha', () => {
  const rows = [{
    nome_completo: '', email_autenticacao: 'invalido', cpf: '000.000.001-92',
    telefone: '123', tipo_sanguineo: 'X+', alergias_status: 'possui',
    cargos: 'chefao', subsistema_principal: 'Nárnia', situacao: 'voando',
  }];
  const [row] = validateImportRows(rows, importCtx(() => true));
  assert.ok(row.errors.length >= 7, row.errors.join(' | '));
});
check('importação: sensível sem permissão da categoria é erro explícito', () => {
  const rows = [{
    nome_completo: 'Pessoa [DEMO]', email_autenticacao: 'p@demo.calangoverso',
    tipo_sanguineo: 'O+', cpf: '000.000.006-04',
  }];
  const [row] = validateImportRows(rows, importCtx(() => false));
  assert.ok(row.errors.some((e) => e.includes('Tipo sanguíneo')));
  assert.ok(row.errors.some((e) => e.includes('CPF')));
  const [ok] = validateImportRows(rows, importCtx(() => true));
  assert.deepEqual(ok.errors, []);
});
check('modelo de importação e parser CSV (aspas, ; e ,)', () => {
  const template = importTemplateCsv(true);
  assert.match(template, /nome_completo/);
  assert.match(template, /tipo_sanguineo/);
  assert.ok(!importTemplateCsv(false).includes('tipo_sanguineo'));
  assert.deepEqual(parseCsv('a;b\n"x;y";2'), [['a', 'b'], ['x;y', '2']]);
  assert.deepEqual(parseCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
});

// --- Exportação ------------------------------------------------------------
const exportCtx = (canSensitive) => ({
  subsystems: data.subsystems,
  seasons: data.seasons,
  personalOf, healthOf, emergencyOf,
  completenessOf: (m) => computeCompleteness(
    m, personalOf(m), healthOf(m), emergencyOf(m).length).status,
  canExportSensitive: canSensitive,
});
check('exportação padrão NÃO contém campo nem valor sensível', () => {
  const { csv, fields, omitted } = buildExport(
    data.members, DEFAULT_EXPORT_KEYS, exportCtx(false));
  assert.equal(omitted.length, 0);
  assert.ok(fields.every((f) => !f.sensitive));
  for (const secret of ['00000000191', '000.000.001-91', 'DEMO-0001',
    '90000-0001', 'poeira', 'contato@demo']) {
    assert.ok(!csv.includes(secret), `vazou na exportação: ${secret}`);
  }
  assert.match(csv, /Capitania Demo/);
});
check('exportação sensível sem permissão omite e reporta; com permissão inclui', () => {
  const keys = [...DEFAULT_EXPORT_KEYS, 'cpf', 'tipo_sanguineo', 'emergencia'];
  const denied = buildExport(data.members, keys, exportCtx(false));
  assert.deepEqual(denied.omitted.map((f) => f.key),
    ['cpf', 'tipo_sanguineo', 'emergencia']);
  assert.ok(!denied.csv.includes('000.000.001-91'));
  const allowed = buildExport(data.members, keys, exportCtx(true));
  assert.equal(allowed.omitted.length, 0);
  assert.ok(allowed.csv.includes('000.000.001-91'));
  assert.ok(EXPORT_FIELDS.filter((f) => f.sensitive).length >= 8);
});

// --- Carteirinha / emergência ----------------------------------------------
check('código de verificação da carteirinha não carrega dado sensível', () => {
  const code = verificationCode('m-lider', 'Temporada atual');
  assert.match(code, /^CT-[A-Z0-9]{3}-[A-Z0-9]{3}$/);
  assert.equal(code, verificationCode('m-lider', 'Temporada atual'));
  assert.notEqual(code, verificationCode('m-membro', 'Temporada atual'));
});
check('modo emergência expõe só o necessário', () => {
  const m = byId('m-lider');
  const card = emergencyCardData(m, healthOf(m), emergencyOf(m));
  assert.deepEqual(Object.keys(card).sort(), [
    'allergies', 'blood_note', 'blood_type', 'emergency_contact',
    'last_updated_at', 'name', 'photo_url',
  ]);
  assert.equal(card.blood_type, 'A−');
  assert.match(card.allergies, /Poeira/);
  assert.equal(card.emergency_contact.phone, '+5571900000103');
  assert.ok(!JSON.stringify(card).includes('00000000353')); // sem CPF
});

// --- Seed demo + migration ---------------------------------------------------
check('seed demo: categorias separadas, fictícias e marcadas', () => {
  assert.ok(data.member_personal_data.length >= 5);
  for (const p of data.member_personal_data) {
    if (p.cpf) assert.ok(p.cpf.startsWith('00000000'), p.cpf);
    if (p.phone) assert.match(p.phone, /^\+55719000000/);
  }
  const allergyStates = new Set(data.member_health_data.map((h) => h.allergy_status));
  assert.deepEqual([...allergyStates].sort(), [
    'nao_possui_conhecidas', 'nao_sabe', 'possui', 'prefere_nao_informar',
  ]);
  assert.ok(data.sensitive_access_logs.every((l) => !('value' in l)));
});
check('migration 0012: tabelas, RLS por categoria e admin sem saúde', () => {
  const sql = readFileSync(
    join(root, 'supabase/migrations/0012_membros.sql'), 'utf8');
  for (const table of [
    'member_personal_data', 'member_health_data', 'member_emergency_contacts',
    'member_history', 'sensitive_data_access_logs', 'member_data_requests',
  ]) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}`), table);
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`), table);
  }
  for (const perm of [
    'members.view_directory', 'members.view_personal_data',
    'members.edit_personal_data', 'members.view_health_data',
    'members.edit_health_data', 'members.view_emergency_contacts',
    'members.edit_emergency_contacts', 'members.export_sensitive_data',
    'members.view_access_logs',
  ]) assert.ok(sql.includes(`'${perm}'`), perm);
  // Sessão nula negada explicitamente nas políticas sensíveis.
  assert.ok((sql.match(/auth\.uid\(\) is not null/g) ?? []).length >= 12);
  // Admin explicitamente removido das categorias sensíveis.
  assert.match(sql, /delete from public\.role_permissions[\s\S]*administrador[\s\S]*members\.export_sensitive_data/);
  // Log sem coluna de valor; view de completude sem conteúdo sensível.
  assert.ok(!/sensitive_data_access_logs \([^)]*\bvalue\b/.test(sql));
  assert.match(sql, /create or replace view public\.member_directory_completeness/);
  assert.match(sql, /revoke all on public\.member_directory_completeness from anon/);
});


// --- Solicitações do titular (LGPD, 0023) -----------------------------------
const titular = { id: 'm-membro', canManage: false, isCapitania: false };
const gerente = { id: 'm-gerente', canManage: true, isCapitania: false };
const capitania = { id: 'm-capitania', canManage: true, isCapitania: true };
const req = (kind, status, extra = {}) => ({
  id: `r-${kind}-${status}`, member_id: 'm-membro', requested_by: 'm-membro',
  kind, status, created_at: '2026-12-20T12:00:00Z', ...extra,
});
check('titular não decide a própria correção/exclusão; só conclui atualização', () => {
  for (const kind of ['correcao', 'exclusao']) {
    assert.equal(canTransitionDataRequest(req(kind, 'aberta'), 'atendida', titular), false);
    assert.equal(canTransitionDataRequest(req(kind, 'em_analise'), 'recusada', titular), false);
    assert.equal(canTransitionDataRequest(req(kind, 'aberta'), 'em_analise', titular), false);
  }
  assert.equal(canTransitionDataRequest(req('atualizacao', 'aberta'), 'atendida', titular), true);
  assert.equal(canTransitionDataRequest(req('atualizacao', 'aberta'), 'recusada', titular), false);
  // Terceiro sem gestão não trata nada.
  const outro = { id: 'm-piloto', canManage: false, isCapitania: false };
  assert.equal(canTransitionDataRequest(req('correcao', 'aberta'), 'em_analise', outro), false);
});
check('exclusão só a Capitania decide; gerente analisa e trata correção', () => {
  assert.equal(canTransitionDataRequest(req('exclusao', 'aberta'), 'em_analise', gerente), true);
  assert.equal(canTransitionDataRequest(req('exclusao', 'em_analise'), 'atendida', gerente), false);
  assert.equal(canTransitionDataRequest(req('exclusao', 'em_analise'), 'recusada', gerente), false);
  assert.equal(canTransitionDataRequest(req('exclusao', 'em_analise'), 'atendida', capitania), true);
  assert.equal(canTransitionDataRequest(req('correcao', 'aberta'), 'atendida', gerente), true);
});
check('decidida é imutável e não volta para aberta', () => {
  for (const status of ['atendida', 'recusada']) {
    assert.equal(isDataRequestOpen(status), false);
    for (const next of ['aberta', 'em_analise', 'atendida', 'recusada']) {
      assert.equal(canTransitionDataRequest(req('correcao', status), next, capitania), false);
    }
  }
  assert.equal(canTransitionDataRequest(req('correcao', 'em_analise'), 'aberta', capitania), false);
  assert.equal(canTransitionDataRequest(req('correcao', 'aberta'), 'aberta', capitania), false);
});
check('decisão da gestão exige justificativa; conclusão do titular dispensa', () => {
  assert.match(
    validateDataRequestDecision(req('correcao', 'aberta'), 'atendida', '  ', gerente),
    /justificativa/);
  assert.equal(
    validateDataRequestDecision(req('correcao', 'aberta'), 'atendida', 'Corrigido.', gerente),
    null);
  assert.equal(
    validateDataRequestDecision(req('exclusao', 'em_analise'), 'recusada', '', capitania)
      .includes('justificativa'), true);
  assert.equal(
    validateDataRequestDecision(req('atualizacao', 'aberta'), 'atendida', '', titular),
    null);
  assert.match(
    validateDataRequestDecision(req('exclusao', 'aberta'), 'atendida', 'ok', gerente),
    /Transição não permitida/);
});
check('fila: abertas mais antigas primeiro, decididas recentes por último', () => {
  const list = sortDataRequests([
    req('correcao', 'atendida', { id: 'decidida-nova', created_at: '2026-12-23T12:00:00Z' }),
    req('exclusao', 'aberta', { id: 'aberta-nova', created_at: '2026-12-22T12:00:00Z' }),
    req('correcao', 'em_analise', { id: 'analise-velha', created_at: '2026-12-18T12:00:00Z' }),
    req('correcao', 'recusada', { id: 'decidida-velha', created_at: '2026-12-10T12:00:00Z' }),
  ]);
  assert.deepEqual(list.map((r) => r.id),
    ['analise-velha', 'aberta-nova', 'decidida-nova', 'decidida-velha']);
});

// --- Política de privacidade declarada (0023) -------------------------------
check('política padrão não inventa retenção nem base legal', () => {
  assert.equal(privacyPolicyPending(DEFAULT_PRIVACY_POLICY), true);
  assert.match(DEFAULT_PRIVACY_POLICY.retention_text, /ainda não definido/);
  assert.match(DEFAULT_PRIVACY_POLICY.legal_basis_text, /ainda não definida/);
  assert.equal(validatePrivacyPolicy(DEFAULT_PRIVACY_POLICY), null);
  const definida = {
    purpose_text: 'Gestão interna.',
    retention_text: 'Dados sensíveis apagados 12 meses após a saída, salvo obrigação da competição.',
    legal_basis_text: 'Consentimento registrado no cadastro (decisão da equipe em ata).',
  };
  assert.equal(privacyPolicyPending(definida), false);
  assert.equal(validatePrivacyPolicy(definida), null);
  assert.match(validatePrivacyPolicy({ ...definida, retention_text: ' ' }), /Retenção/);
  assert.match(
    validatePrivacyPolicy({ ...definida, legal_basis_text: 'x'.repeat(2001) }),
    /2000/);
});

// --- Auditoria de exportação + emergência rápida ----------------------------
check('auditoria de exportação: só exportações, recentes primeiro, sem valor', () => {
  const logs = [
    { id: 'l1', actor_id: 'm-capitania', category: 'exportacao', action: 'exportacao', purpose: 'Lista competição [sem campos sensíveis] · escopo ativos · 8 registro(s)', created_at: '2026-12-20T12:00:00Z' },
    { id: 'l2', actor_id: 'm-capitania', target_member_id: 'm-lider', category: 'saude', action: 'modo_emergencia', purpose: 'Atendimento', created_at: '2026-12-23T12:00:00Z' },
    { id: 'l3', actor_id: 'm-gerente', category: 'exportacao', action: 'exportacao', purpose: 'Inscrição [com campos sensíveis: cpf] · escopo geral · 10 registro(s)', created_at: '2026-12-22T12:00:00Z' },
  ];
  const entries = exportAuditEntries(logs);
  assert.deepEqual(entries.map((l) => l.id), ['l3', 'l1']);
  // Exportação geral (sem alvo) continua visível na auditoria.
  assert.equal(entries[0].target_member_id, undefined);
  assert.ok(entries.every((l) => !('value' in l)));
});
check('diretório sem os três quadros, perfil mantém solicitação e política', () => {
  const diretorio = readFileSync(
    join(root, 'components/modules/membros.tsx'), 'utf8');
  const perfil = readFileSync(
    join(root, 'components/modules/membro-perfil.tsx'), 'utf8');
  const paineis = readFileSync(
    join(root, 'components/modules/membros-paineis.tsx'), 'utf8');
  // Fim do diretório sem fila geral, auditoria de exportações e política.
  assert.ok(!diretorio.includes('<DataRequestsPanel />'));
  assert.ok(!diretorio.includes('ExportAuditPanel'));
  assert.ok(!diretorio.includes('<PrivacyPolicyPanel />'));
  assert.ok(!paineis.includes('Auditoria de exportações'));
  // Proteção continua: pedir e decidir no perfil, política gravada visível
  // e editável pela Capitania em Configurações.
  assert.match(perfil, /<DataRequestsPanel memberId=\{member\.id\} \/>/);
  assert.match(perfil, /<PrivacyPolicyPanel compact \/>/);
  assert.match(perfil, /Solicitar correção/);
  assert.match(perfil, /Solicitar exclusão dos meus dados/);
});
check('emergência rápida: só ativos, busca institucional, sem sensível', () => {
  const all = emergencyQuickList(data.members, '', data.subsystems);
  assert.ok(all.every((m) => m.status === 'ativo'));
  assert.ok(!all.some((m) => m.id === 'm-pendente' || m.id === 'm-arquivado'));
  const bySubsystem = emergencyQuickList(data.members, 'estrutura', data.subsystems);
  assert.deepEqual(bySubsystem.map((m) => m.id), ['m-lider']);
  // CPF/telefone/saúde não encontram ninguém na busca de emergência.
  for (const secret of ['00000000353', '9000000003', 'poeira']) {
    assert.equal(emergencyQuickList(data.members, secret, data.subsystems).length, 0, secret);
  }
  assert.ok(EMERGENCY_PURPOSE_SUGGESTIONS.length >= 3);
});

// --- Migration 0023 ----------------------------------------------------------
check('migration 0023: decisão registrada, trigger e política só-Capitania', () => {
  const sql = readFileSync(
    join(root, 'supabase/migrations/0023_membros_lgpd.sql'), 'utf8');
  const baseline = readFileSync(
    join(root, 'supabase/baseline/0000_baseline.sql'), 'utf8');
  // Anexada ao baseline, byte a byte no fim da seção.
  assert.ok(baseline.includes('-- ===== 0023_membros_lgpd.sql ====='));
  assert.ok(baseline.includes(sql.trim()));
  for (const col of ['decision_note', 'decided_by', 'decided_at']) {
    assert.ok(sql.includes(`add column if not exists ${col}`), col);
  }
  assert.match(sql, /check \(status in \('aberta', 'em_analise', 'atendida', 'recusada'\)\)/);
  assert.match(sql, /create trigger guard_member_data_request_trg/);
  // Titular não decide correção/exclusão; exclusão só Capitania; decidida imutável.
  assert.match(sql, /não decide a própria solicitação de correção\/exclusão/);
  assert.match(sql, /Decisão de exclusão de dados é só da Capitania/);
  assert.match(sql, /já decidida .* é imutável/);
  assert.match(sql, /exige justificativa registrada/);
  // Autor/data da decisão vêm do servidor.
  assert.match(sql, /new\.decided_by := coalesce\(v_actor/);
  assert.match(sql, /new\.decided_at := now\(\)/);
  // Política: tabela singleton, RLS, leitura autenticada, escrita só capitania,
  // sem delete para authenticated e sem inventar base legal no seed.
  assert.match(sql, /create table if not exists public\.member_privacy_policy/);
  assert.match(sql, /alter table public\.member_privacy_policy enable row level security/);
  assert.match(sql, /create policy member_privacy_policy_select/);
  assert.match(sql, /create policy member_privacy_policy_update/);
  assert.ok((sql.match(/r\.slug = 'capitania'/g) ?? []).length >= 3);
  assert.ok(!/create policy member_privacy_policy_delete/.test(sql));
  assert.ok(!/grant[^;]*delete[^;]*member_privacy_policy/.test(sql));
  assert.match(sql, /ainda não definido pela equipe/);
  assert.match(sql, /ainda não definida pela equipe/);
  // Nada destrutivo sobre dado existente.
  assert.ok(!/drop table|delete from|truncate/i.test(sql));
});

check('cards de membros M1 a M3: identidade por cor, zonas e repetição fora', () => {
  // Nome completo só quando o exibido é apelido.
  assert.equal(fullNameWorthShowing({
    display_name: 'Marcelo Freitas',
    full_name: 'Marcelo Luis Freitas Santos Junior',
  }), false);
  assert.equal(fullNameWorthShowing({
    display_name: 'Luís Eduardo Chaves Sena',
    full_name: 'Luís Eduardo Chaves Sena',
  }), false);
  assert.equal(fullNameWorthShowing({
    display_name: 'Calango',
    full_name: 'Marcelo Luis Freitas Santos Junior',
  }), true);
  const source = readFileSync(join(root, 'components/modules/membros.tsx'), 'utf8');
  const cards = source.slice(source.indexOf("view === 'cards'"),
    source.indexOf('${cardCls} overflow-hidden'));
  assert.match(cards, /auto-rows-fr/);
  assert.match(cards, /borderTop: `4px solid/);
  assert.match(cards, /accentColor=\{accent\}/);
  assert.match(cards, /SubsystemIcon slug=\{primarySub\.slug\} size=\{20\}/);
  assert.match(cards, /memberMenu\(m, true\)/);
  assert.match(cards, /min-h-\[2\.55rem\]/);
  assert.match(cards, /min-h-\[2\.5rem\]/);
  assert.match(cards, />Ingresso</);
  assert.match(cards, />Curso</);
  assert.match(cards, /m\.status !== 'ativo'/);
  // Ficha completa não avisa e não reserva faixa: só a incompleta
  // mostra porcentagem, na linha dos rótulos do rodapé.
  assert.ok(!cards.includes("'Ficha completa'"));
  assert.match(cards, /detail\.percent < 100/);
  assert.match(cards, /Ficha em/);
  assert.ok(!cards.includes('mt-2 flex h-6 items-center'));
  assert.ok(!cards.includes('CompletenessPill'));
  assert.ok(!cards.includes('SubsystemChip'));
  // Tabela e organograma fora do escopo: pílulas continuam lá.
  assert.ok(source.includes('CompletenessPill detail={detail}'));
});

console.log(`\n${passed} testes de membros passaram.`);
