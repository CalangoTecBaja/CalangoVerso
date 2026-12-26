// Exercita a ficha obrigatória (2026-12-25, migration 0032): curso dos
// 8 do CIMATEC, documentos obrigatórios, modelo de identidade novo
// (RG = CPF), saúde emergencial sem "prefiro não informar", cobrança
// por categoria, completude de 8 itens e CSV. Só dados fictícios de
// teste. Sem navegador e sem Supabase.
// Uso: npm run test:ficha-obrigatorios
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'ficha-obrigatorios-test-'));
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
await loadTs('lib/permissions.ts', 'permissions.mjs');
await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
await loadTs('lib/csv.ts', 'csv.mjs');
const members = await loadTs('lib/members.ts', 'members.mjs');
const {
  MEMBER_COURSES, normalizeCourse, isMemberCourse, validateCourse,
  inferIdentityModel, applyIdentityModel, NEW_IDENTITY_ISSUER,
  validateRequiredDocuments, documentsComplete,
  REQUIRED_BLOOD_TYPES, REQUIRED_ALLERGY_STATUSES,
  validateRequiredHealth, healthAnswered,
  memberFormRequirementCharges, validateRequiredMemberForm,
  validateMemberFormField, computeCompleteness,
  validateImportRows, buildExport, DEFAULT_EXPORT_KEYS, EXPORT_FIELDS,
  isMissingIdentityModelColumn, withoutIdentityModel,
} = members;

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

// --- Curso ------------------------------------------------------------------
check('MEMBER_COURSES: os 8 nomes exatos do CimaTetris', () => {
  assert.deepEqual([...MEMBER_COURSES], [
    'Arquitetura e Urbanismo',
    'Engenharia Civil',
    'Engenharia de Computação',
    'Engenharia de Controle e Automação',
    'Engenharia Elétrica',
    'Engenharia Mecânica',
    'Engenharia de Produção',
    'Engenharia Química',
  ]);
});
check('curso: canoniza caixa/acento, completude só aceita nome exato', () => {
  assert.equal(normalizeCourse('engenharia mecanica'), 'Engenharia Mecânica');
  assert.equal(normalizeCourse('  Engenharia   Elétrica '), 'Engenharia Elétrica');
  assert.equal(normalizeCourse('Mecânica'), null);
  assert.equal(normalizeCourse(''), null);
  assert.equal(isMemberCourse('Engenharia Mecânica'), true);
  assert.equal(isMemberCourse('engenharia mecânica'), false);
  assert.equal(isMemberCourse('Engenharia [DEMO]'), false);
  assert.equal(isMemberCourse(undefined), false);
});
check('validateCourse: obrigatório cobra, opcional vazio passa', () => {
  assert.ok(validateCourse('', { required: true }));
  assert.equal(validateCourse('', { required: false }), null);
  assert.equal(validateCourse('Engenharia Civil', { required: true }), null);
  assert.ok(validateCourse('Direito', { required: true }));
});

// --- Modelo de identidade -----------------------------------------------------
check('inferência: declarado vence; sem declaração só RG = CPF vira novo', () => {
  assert.equal(inferIdentityModel({ identity_model: 'antigo', rg: '00000000191', cpf: '00000000191' }), 'antigo');
  assert.equal(inferIdentityModel({ identity_model: 'novo', rg: 'X', cpf: '00000000191' }), 'novo');
  assert.equal(inferIdentityModel({ rg: '000.000.001-91', cpf: '00000000191' }), 'novo');
  // RG diferente NÃO vira 'antigo' presumido.
  assert.equal(inferIdentityModel({ rg: 'DEMO-0001', cpf: '00000000191' }), null);
  assert.equal(inferIdentityModel({}), null);
  assert.equal(inferIdentityModel(undefined), null);
});
check('modelo novo espelha RG no CPF, órgão vazio vira CIN, UF editável', () => {
  const applied = applyIdentityModel({
    identity_model: 'novo', cpf: '000.000.001-91', rg: '',
    rg_issuer: '', rg_uf: 'ba',
  });
  assert.deepEqual(applied, {
    identity_model: 'novo', cpf: '000.000.001-91', rg: '00000000191',
    rg_issuer: NEW_IDENTITY_ISSUER, rg_uf: 'BA',
  });
  // Órgão copiado do documento é mantido.
  assert.equal(applyIdentityModel({
    identity_model: 'novo', cpf: '00000000191', rg: 'velho',
    rg_issuer: 'SSP', rg_uf: 'BA',
  }).rg_issuer, 'SSP');
  // Antigo não mexe em nada.
  const antigo = {
    identity_model: 'antigo', cpf: '00000000191', rg: 'DEMO-0001',
    rg_issuer: 'SSP', rg_uf: 'BA',
  };
  assert.deepEqual(applyIdentityModel(antigo), antigo);
});

// --- Documentos obrigatórios --------------------------------------------------
const docsAntigo = {
  identity_model: 'antigo', cpf: '00000000191', rg: 'DEMO-0001',
  rg_issuer: 'SSP', rg_uf: 'BA', birth_date: '2000-01-15',
  contact_email: 'pessoa.teste@exemplo.com',
};
check('documentos completos (antigo e novo) não têm erro', () => {
  assert.deepEqual(validateRequiredDocuments(docsAntigo), {});
  assert.deepEqual(validateRequiredDocuments({
    ...docsAntigo, identity_model: 'novo', rg: '00000000191',
    rg_issuer: 'CIN',
  }), {});
  assert.equal(documentsComplete(docsAntigo), true);
  assert.equal(documentsComplete(undefined), false);
});
check('documentos: cada campo faltante é cobrado', () => {
  const errors = validateRequiredDocuments({});
  assert.deepEqual(Object.keys(errors).sort(), [
    'birth_date', 'contact_email', 'cpf', 'rg', 'rg_issuer', 'rg_uf',
  ]);
  assert.ok(validateRequiredDocuments({ ...docsAntigo, cpf: '11111111111' }).cpf);
  assert.ok(validateRequiredDocuments({ ...docsAntigo, rg_uf: 'BAA' }).rg_uf);
  assert.ok(validateRequiredDocuments({ ...docsAntigo, birth_date: '2999-01-01' }).birth_date);
  assert.ok(validateRequiredDocuments({ ...docsAntigo, contact_email: 'x@' }).contact_email);
});
check('documentos: modelo novo com RG dessincronizado é erro', () => {
  const errors = validateRequiredDocuments({
    ...docsAntigo, identity_model: 'novo', rg: 'DEMO-9999',
  });
  assert.ok(errors.rg);
});

// --- Saúde obrigatória ---------------------------------------------------------
check('listas da ficha não oferecem "prefiro não informar"', () => {
  assert.ok(!REQUIRED_BLOOD_TYPES.some((b) => b.value === 'prefiro_nao_informar'));
  assert.ok(REQUIRED_BLOOD_TYPES.some((b) => b.value === 'nao_sei'));
  assert.ok(!REQUIRED_ALLERGY_STATUSES.some((a) => a.value === 'prefere_nao_informar'));
  assert.ok(REQUIRED_ALLERGY_STATUSES.some((a) => a.value === 'nao_sabe'));
});
check('saúde: "não sei"/"não sabe" respondem; legado prefiro não conta', () => {
  assert.deepEqual(validateRequiredHealth({
    blood_type: 'nao_sei', allergy_status: 'nao_sabe',
  }), {});
  assert.equal(healthAnswered({ blood_type: 'O+', allergy_status: 'nao_possui_conhecidas' }), true);
  assert.equal(healthAnswered({ blood_type: 'prefiro_nao_informar', allergy_status: 'nao_sabe' }), false);
  assert.equal(healthAnswered({ blood_type: 'O+', allergy_status: 'prefere_nao_informar' }), false);
  assert.equal(healthAnswered(undefined), false);
  assert.ok(validateRequiredHealth({}).blood_type);
  assert.ok(validateRequiredHealth({ blood_type: 'prefiro_nao_informar' }).blood_type);
  assert.ok(validateRequiredHealth({
    blood_type: 'O+', allergy_status: 'possui', allergy_description: ' ',
  }).allergy_description);
  assert.deepEqual(validateRequiredHealth({
    blood_type: 'O+', allergy_status: 'possui',
    allergy_description: 'Poeira [TESTE]',
  }), {});
});

// --- Cobrança por categoria -----------------------------------------------------
check('cobrança: própria pessoa sempre; terceiro só com permissão', () => {
  assert.deepEqual(
    memberFormRequirementCharges({ isSelf: true, permissions: new Set() }),
    { course: true, documents: true, health: true });
  assert.deepEqual(
    memberFormRequirementCharges({ isSelf: false, permissions: new Set() }),
    { course: false, documents: false, health: false });
  assert.deepEqual(memberFormRequirementCharges({
    isSelf: false, permissions: new Set(['members.manage']),
  }), { course: true, documents: false, health: false });
  assert.deepEqual(memberFormRequirementCharges({
    isSelf: false,
    permissions: new Set([
      'members.edit_personal_data', 'members.edit_health_data']),
  }), { course: false, documents: true, health: true });
});

const EMPTY_FORM = {
  full_name: 'Pessoa Teste', display_name: '', photo_url: '',
  auth_email: '', rg: '', rg_issuer: '', rg_uf: '', cpf: '', phone: '',
  contact_email: '', birth_date: '', blood_type: '', allergy_status: '',
  allergy_description: '', emergency_name: '', emergency_phone: '',
  emergency_relationship: '', roles: [], subsystem_ids: [],
  primary_subsystem_id: '', entry_date: '', entry_season_id: '',
  situation: 'ativo', course: '', skills: '', identity_model: '',
};
check('formulário vazio: sem cobrança passa, cobrado lista os campos', () => {
  assert.deepEqual(validateRequiredMemberForm(EMPTY_FORM, {
    course: false, documents: false, health: false,
  }), {});
  const errors = validateRequiredMemberForm(EMPTY_FORM, {
    course: true, documents: true, health: true,
  });
  assert.deepEqual(Object.keys(errors).sort(), [
    'allergy_status', 'birth_date', 'blood_type', 'contact_email',
    'course', 'cpf', 'rg', 'rg_issuer', 'rg_uf',
  ]);
});
check('formulário modelo novo: CPF preenchido dispensa RG digitado', () => {
  const errors = validateRequiredMemberForm({
    ...EMPTY_FORM, identity_model: 'novo', cpf: '000.000.001-91',
    rg_uf: 'BA', birth_date: '2000-01-15',
    contact_email: 'pessoa.teste@exemplo.com',
    course: 'Engenharia Civil', blood_type: 'nao_sei',
    allergy_status: 'nao_sabe',
  }, { course: true, documents: true, health: true });
  assert.deepEqual(errors, {});
});
check('campo a campo: obrigatório só com cobrança da categoria', () => {
  assert.equal(validateMemberFormField('cpf', EMPTY_FORM), null);
  assert.ok(validateMemberFormField('cpf', EMPTY_FORM,
    { requireDocuments: true }));
  assert.equal(validateMemberFormField('course',
    { ...EMPTY_FORM, course: 'Texto livre legado' }), null);
  assert.ok(validateMemberFormField('course', EMPTY_FORM,
    { requireCourse: true }));
  assert.equal(validateMemberFormField('blood_type',
    { ...EMPTY_FORM, blood_type: 'prefiro_nao_informar' }), null);
  assert.ok(validateMemberFormField('blood_type',
    { ...EMPTY_FORM, blood_type: 'prefiro_nao_informar' },
    { requireHealth: true }));
  assert.equal(validateMemberFormField('rg',
    { ...EMPTY_FORM, identity_model: 'novo' },
    { requireDocuments: true }), null);
});

// --- Completude de 8 itens -------------------------------------------------------
const now = Date.now();
const recent = new Date(now).toISOString();
const fullMember = {
  id: 'm-teste', full_name: 'Pessoa Teste', email: 'pessoa@exemplo.com',
  roles: ['membro'], subsystem_ids: ['sub-1'], status: 'ativo',
  entry_date: '2026-01-10', course: 'Engenharia Mecânica',
  created_at: recent, updated_at: recent,
};
const fullPersonal = {
  member_id: 'm-teste', phone: '+5571900000001', ...docsAntigo,
  updated_at: recent,
};
const fullHealth = {
  member_id: 'm-teste', blood_type: 'nao_sei', allergy_status: 'nao_sabe',
  updated_at: recent,
};
check('completude 100% com curso, documentos e saúde respondida', () => {
  const detail = computeCompleteness(
    fullMember, fullPersonal, fullHealth, 1, now);
  assert.equal(detail.percent, 100);
  assert.equal(detail.status, 'completo');
  assert.deepEqual(detail.pending_fields, []);
  assert.deepEqual(detail.missing_categories, []);
});
check('completude: curso/documentos/saúde pendentes genéricos, sem valor', () => {
  const detail = computeCompleteness(
    { ...fullMember, course: 'Mecânica' },
    { member_id: 'm-teste', phone: '+5571900000001' },
    { member_id: 'm-teste', blood_type: 'prefiro_nao_informar' },
    1, now);
  assert.equal(detail.percent, 63); // 5 de 8
  assert.deepEqual(detail.pending_fields, [
    'Curso', 'Documentos obrigatórios', 'Saúde emergencial',
  ]);
  assert.deepEqual(detail.missing_categories, [
    'dados da equipe', 'documentos', 'saúde',
  ]);
  assert.ok(!JSON.stringify(detail).match(/00000000191|DEMO-0001|exemplo\.com/));
});
check('completude não pressiona exibição, foto nem competências', () => {
  const detail = computeCompleteness(
    { ...fullMember, display_name: undefined, photo_url: undefined, skills: [] },
    fullPersonal, fullHealth, 1, now);
  assert.equal(detail.percent, 100);
});

// --- CSV -------------------------------------------------------------------------
const importCtx = (canEdit = () => true) => ({
  existingEmails: new Set(), existingCpfs: new Set(),
  subsystems: [], seasons: [], canEditCategory: canEdit,
});
const row = (patch) => ({
  nome_completo: 'Pessoa Teste', email_autenticacao: 'pessoa@exemplo.com',
  ...patch,
});
check('CSV: curso canonizado; fora da lista é erro; sem curso importa', () => {
  const [ok] = validateImportRows(
    [row({ curso: 'engenharia quimica' })], importCtx());
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.values.curso, 'Engenharia Química');
  const [bad] = validateImportRows([row({ curso: 'Direito' })], importCtx());
  assert.ok(bad.errors.some((e) => e.includes('Curso fora da lista')));
  // Arquivo antigo: sem curso e sem modelo_identidade continua válido.
  const [legacy] = validateImportRows([row({})], importCtx());
  assert.deepEqual(legacy.errors, []);
});
check('CSV: modelo novo espelha RG e órgão; divergência é erro', () => {
  const [ok] = validateImportRows([row({
    cpf: '000.000.001-91', modelo_identidade: 'NOVO', rg_uf: 'BA',
  })], importCtx());
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.values.modelo_identidade, 'novo');
  assert.equal(ok.values.rg, '00000000191');
  assert.equal(ok.values.rg_orgao, 'CIN');
  const [bad] = validateImportRows([row({
    cpf: '00000000191', modelo_identidade: 'novo', rg: 'DEMO-9999',
  })], importCtx());
  assert.ok(bad.errors.some((e) => e.includes('RG precisa ser igual')));
  const [invalid] = validateImportRows(
    [row({ modelo_identidade: 'digital' })], importCtx());
  assert.ok(invalid.errors.some((e) => e.includes('Modelo de identidade')));
  const [noCpf] = validateImportRows(
    [row({ modelo_identidade: 'novo' })], importCtx());
  assert.ok(noCpf.errors.some((e) => e.includes('exige o CPF')));
});
check('CSV: saúde legada prefiro aceita; modelo sem permissão é erro', () => {
  const [legacy] = validateImportRows([row({
    tipo_sanguineo: 'prefiro_nao_informar',
    alergias_status: 'prefere_nao_informar',
  })], importCtx());
  assert.deepEqual(legacy.errors, []);
  const [denied] = validateImportRows(
    [row({ modelo_identidade: 'antigo' })], importCtx(() => false));
  assert.ok(denied.errors.some((e) => e.includes('Sem permissão')));
});
check('exportação: modelo é sensível, fora do padrão e omitido sem permissão', () => {
  assert.ok(!DEFAULT_EXPORT_KEYS.includes('modelo_identidade'));
  assert.ok(EXPORT_FIELDS.find((f) => f.key === 'modelo_identidade').sensitive);
  const member = { ...fullMember };
  const ctx = {
    subsystems: [], seasons: [],
    personalOf: () => ({ ...fullPersonal, identity_model: 'novo', rg: '00000000191' }),
    healthOf: () => fullHealth, emergencyOf: () => [],
    completenessOf: () => 'completo',
  };
  const denied = buildExport([member], ['nome_completo', 'modelo_identidade'],
    { ...ctx, canExportSensitive: false });
  assert.deepEqual(denied.omitted.map((f) => f.key), ['modelo_identidade']);
  assert.ok(!denied.csv.includes('novo'));
  const allowed = buildExport([member], ['nome_completo', 'modelo_identidade'],
    { ...ctx, canExportSensitive: true });
  assert.ok(allowed.csv.includes('novo'));
});

// --- Degradação sem a migration ---------------------------------------------------
check('sem 0032: detecta coluna ausente e remove só identity_model', () => {
  assert.equal(isMissingIdentityModelColumn({
    code: 'PGRST204',
    message: "Could not find the 'identity_model' column in the schema cache",
  }), true);
  assert.equal(isMissingIdentityModelColumn({
    code: '42501', message: 'permission denied',
  }), false);
  assert.deepEqual(
    withoutIdentityModel({ identity_model: 'novo', cpf: '00000000191' }),
    { cpf: '00000000191' });
});

// --- Migration e baseline -----------------------------------------------------------
check('migration 0032 aditiva, view só com booleanos e categorias genéricas', () => {
  const sql = readFileSync(
    join(root, 'supabase/migrations/0032_ficha_obrigatoria.sql'), 'utf8');
  assert.ok(sql.includes('add column if not exists identity_model'));
  assert.ok(sql.includes("identity_model in ('novo', 'antigo')"));
  assert.ok(!/add column[^;]*not null/i.test(sql));
  assert.ok(!/alter column identity_model set not null/i.test(sql));
  for (const course of MEMBER_COURSES) assert.ok(sql.includes(course), course);
  assert.ok(sql.includes('has_documents') && sql.includes('has_health'));
  assert.ok(sql.includes('coalesce(hd.blood_type in'));
  assert.ok(sql.includes("'documentos'") && sql.includes("'saúde'"));
  assert.ok(!sql.includes('prefiro_nao_informar\')\n      and'));
  const baseline = readFileSync(
    join(root, 'supabase/baseline/0000_baseline.sql'), 'utf8');
  assert.ok(baseline.includes('-- ===== 0032_ficha_obrigatoria.sql ====='));
});

console.log(`\n${passed} verificações da ficha obrigatória passaram.`);
