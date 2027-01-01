// Exercita a lógica pura da ficha de perfil (F1+F2, 2026-12-25):
// ordem das etapas, completude do essencial + obrigatório (0032), patches
// com null explícito, proteção de categoria não carregada, apagar
// contato de emergência, validação por campo e erro traduzido.
// Sem navegador e sem Supabase. Uso: node scripts/test-ficha-formulario.mjs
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
const tmp = mkdtempSync(join(tmpdir(), 'ficha-formulario-test-'));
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
  MEMBER_FORM_STEPS, PERSONAL_FORM_FIELDS, computeCompleteness,
  buildEntryMemberPatch, buildInstitutionalMemberPatch, buildTeamMemberPatch, changedFormFields,
  shouldSaveCategory, categoryPatchFields, emergencySaveAction,
  validateMemberFormField, friendlyMemberSaveError, splitLoginEmail,
} = members;

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const EMPTY = {
  full_name: '', display_name: '', photo_url: '', auth_email: '',
  rg: '', rg_issuer: '', rg_uf: '', cpf: '', phone: '', contact_email: '',
  birth_date: '', blood_type: '', allergy_status: '', allergy_description: '',
  emergency_name: '', emergency_phone: '', emergency_relationship: '',
  roles: [], subsystem_ids: [], primary_subsystem_id: '',
  entry_date: '', entry_season_id: '', situation: 'ativo', course: '', skills: '',
};
const form = (patch) => ({ ...EMPTY, ...patch });

// --- Etapas -----------------------------------------------------------------
check('etapas na ordem nova, índices do contrato', () => {
  assert.deepEqual([...MEMBER_FORM_STEPS],
    ['Você', 'Documentos', 'Saúde', 'Emergência', 'Equipe', 'Revisão']);
});

// --- Completude: essencial + curso/documentos/saúde (0032) -------------------
const now = Date.now();
const recent = new Date(now).toISOString();
const baseMember = {
  id: 'm-1', full_name: 'Pessoa Teste', email: 'pessoa@exemplo.com',
  roles: ['membro'], subsystem_ids: ['sub-1'], status: 'ativo',
  entry_date: '2026-01-10', course: 'Engenharia Mecânica',
  created_at: recent, updated_at: recent,
};
const fullPersonal = {
  member_id: 'm-1', phone: '+5571900000001', cpf: '00000000191',
  rg: 'DEMO-0001', rg_issuer: 'SSP', rg_uf: 'BA',
  birth_date: '2000-01-15', contact_email: 'pessoa.teste@exemplo.com',
  updated_at: recent,
};
const fullHealth = {
  member_id: 'm-1', blood_type: 'nao_sei', allergy_status: 'nao_sabe',
  updated_at: recent,
};
check('completude 100% com curso, documentos e saúde respondida', () => {
  const detail = computeCompleteness(
    baseMember, fullPersonal, fullHealth, 1, now);
  assert.equal(detail.percent, 100);
  assert.deepEqual(detail.pending_fields, []);
  assert.equal(detail.status, 'completo');
});
check('pendências genéricas, sem campo sensível nem valor', () => {
  const detail = computeCompleteness(
    {
      ...baseMember, roles: [], subsystem_ids: [],
      entry_date: undefined, course: undefined,
    },
    undefined, undefined, 0, now);
  assert.equal(detail.percent, 0);
  assert.deepEqual(detail.pending_fields, [
    'Telefone de contato', 'Contato de emergência', 'Cargo',
    'Subsistema', 'Ingresso na equipe', 'Curso',
    'Documentos obrigatórios', 'Saúde emergencial',
  ]);
  assert.ok(!detail.pending_fields.join(' ')
    .match(/\bcpf\b|\brg\b|sangue|alergia|exibição|e-mail/i));
  assert.deepEqual(detail.missing_categories, [
    'contato', 'contato de emergência', 'dados da equipe',
    'documentos', 'saúde',
  ]);
});
check('telefone e emergência faltando: 75% e só os dois pendentes', () => {
  const detail = computeCompleteness(
    baseMember, { ...fullPersonal, phone: undefined }, fullHealth, 0, now);
  assert.equal(detail.percent, 75);
  assert.deepEqual(detail.pending_fields,
    ['Telefone de contato', 'Contato de emergência']);
});

// --- Null explícito ao limpar ------------------------------------------------
check('limpar institucional grava null e competências []', () => {
  const patch = buildInstitutionalMemberPatch(form({
    full_name: '  Pessoa Teste  ', display_name: ' ', photo_url: '',
    course: '', skills: ' , ',
  }));
  assert.deepEqual(patch, {
    full_name: 'Pessoa Teste', display_name: null, photo_url: null,
    course: null, skills: [],
  });
  assert.ok(!Object.values(patch).includes(undefined));
});
check('ingresso do dono grava sem situação junto', () => {
  assert.deepEqual(buildEntryMemberPatch(form({
    entry_date: '2025-03-10', entry_season_id: 'season-2025',
    situation: 'arquivado',
  })), { entry_date: '2025-03-10', entry_season_id: 'season-2025' });
});
check('limpar ingresso grava null na etapa Equipe', () => {
  assert.deepEqual(buildTeamMemberPatch(form({ situation: 'ativo' })), {
    entry_date: null, entry_season_id: null, status: 'ativo',
  });
});

// --- Mudança normalizada ------------------------------------------------------
check('máscara e ordem não contam como mudança', () => {
  const before = form({
    cpf: '000.000.001-91', phone: '(71) 90000-0001',
    roles: ['membro', 'piloto'], skills: 'CAD, Soldagem',
  });
  const after = form({
    cpf: '00000000191', phone: '+55 71 90000-0001',
    roles: ['piloto', 'membro'], skills: 'CAD,Soldagem',
  });
  assert.deepEqual(changedFormFields(before, after), []);
  assert.deepEqual(
    changedFormFields(before, form({ ...after, course: 'Mecânica' })),
    ['course']);
});

// --- Proteção de categoria não carregada --------------------------------------
check('categoria sem edição na sessão não grava', () => {
  assert.equal(shouldSaveCategory({ canEdit: true, changedFields: [] }), false);
  assert.equal(shouldSaveCategory({ canEdit: true, changedFields: ['phone'] }), true);
  assert.equal(shouldSaveCategory({ canEdit: false, changedFields: ['phone'] }), false);
});
check('não carregada grava só campo editado; carregada grava tudo', () => {
  assert.deepEqual(categoryPatchFields({
    loaded: false, changedFields: ['phone'], allFields: PERSONAL_FORM_FIELDS,
  }), ['phone']);
  assert.deepEqual(categoryPatchFields({
    loaded: true, changedFields: ['phone'], allFields: PERSONAL_FORM_FIELDS,
  }), PERSONAL_FORM_FIELDS);
});

// --- Emergência: apagar de verdade --------------------------------------------
check('apagar contato carregado remove; não carregado não mexe', () => {
  assert.equal(emergencySaveAction({
    canEdit: true, loadedExisting: true, changed: true, allEmpty: true,
  }), 'remove');
  assert.equal(emergencySaveAction({
    canEdit: true, loadedExisting: false, changed: true, allEmpty: true,
  }), 'skip');
  assert.equal(emergencySaveAction({
    canEdit: true, loadedExisting: true, changed: false, allEmpty: true,
  }), 'skip');
  assert.equal(emergencySaveAction({
    canEdit: true, loadedExisting: false, changed: true, allEmpty: false,
  }), 'upsert');
  assert.equal(emergencySaveAction({
    canEdit: false, loadedExisting: true, changed: true, allEmpty: true,
  }), 'skip');
});

// --- Validação por campo (onBlur) ----------------------------------------------
check('validação por campo: CPF, telefone, e-mails, nascimento, UF', () => {
  assert.ok(validateMemberFormField('cpf', form({ cpf: '111.111.111-11' })));
  assert.equal(validateMemberFormField('cpf', form({ cpf: '' })), null);
  assert.ok(validateMemberFormField('phone', form({ phone: '90000-0001' })));
  assert.equal(validateMemberFormField('phone', form({ phone: '(71) 90000-0001' })), null);
  assert.ok(validateMemberFormField('contact_email', form({ contact_email: 'x@' })));
  assert.ok(validateMemberFormField('auth_email', form({ auth_email: '' }),
    { authEmailRequired: true }));
  assert.equal(validateMemberFormField('auth_email', form({ auth_email: '' })), null);
  assert.ok(validateMemberFormField('birth_date', form({ birth_date: '2999-01-01' })));
  assert.ok(validateMemberFormField('rg_uf', form({ rg_uf: 'BAA' })));
  assert.ok(validateMemberFormField('emergency_phone',
    form({ emergency_phone: '123' })));
  assert.ok(validateMemberFormField('allergy_description',
    form({ allergy_status: 'possui', allergy_description: ' ' })));
});

// --- Erro traduzido -------------------------------------------------------------
check('erro do banco vira português, sem inglês cru nem tabela', () => {
  assert.match(friendlyMemberSaveError(
    'new row violates row-level security policy for table "profiles"'),
  /Sem permissão/);
  assert.match(friendlyMemberSaveError('email rate limit exceeded'),
    /Muitas tentativas/);
  assert.match(friendlyMemberSaveError('Failed to fetch'), /conexão/);
  const generic = friendlyMemberSaveError(
    'insert into member_personal_data failed mysteriously');
  assert.ok(!generic.includes('member_personal_data'));
  assert.ok(!/failed|insert/i.test(generic));
  assert.equal(
    friendlyMemberSaveError('Você não pode adicionar cargos a si mesmo.'),
    'Você não pode adicionar cargos a si mesmo.');
});

// --- Linha pessoal ainda inexistente (conta nova completando a ficha) ---------
check('sem linha pessoal, RPC devolve só login e não vira registro', () => {
  // get_member_sensitive sem linha em member_personal_data devolve
  // { member_id, login_email }, sem id. Tratar isso como registro
  // existente fazia a ficha gravar update com id undefined e o banco
  // recusava com formato inválido: quem nasceu sem dados pessoais
  // nunca conseguia completar a ficha.
  const semLinha = splitLoginEmail({
    member_id: 'm-1', login_email: 'pessoa@exemplo.com',
  });
  assert.equal(semLinha.row, null);
  assert.equal(semLinha.loginEmail, 'pessoa@exemplo.com');
  const comLinha = splitLoginEmail({
    id: 'pd-1', member_id: 'm-1', cpf: '00000000191',
    login_email: 'pessoa@exemplo.com',
  });
  assert.equal(comLinha.row.id, 'pd-1');
  assert.equal(comLinha.row.cpf, '00000000191');
  assert.ok(!('login_email' in comLinha.row));
  assert.equal(splitLoginEmail(null).row, null);
});

// --- Contrato na UI (leitura da fonte) ------------------------------------------
const ui = lerFonteExpandida(root, 'components/modules/membros.tsx');
check('UI: FORM_STEPS, initialStep e convite em 2 campos', () => {
  assert.ok(ui.includes('export const FORM_STEPS = MEMBER_FORM_STEPS'));
  assert.ok(ui.includes('initialStep?: number'));
  assert.ok(ui.includes('function InviteMemberModal'));
  assert.ok(!ui.includes('inviteNote'));
});
check('UI: salvar por etapa, parcial declarado e emergência removível', () => {
  assert.ok(ui.includes('const saveStep'));
  assert.ok(ui.includes('Salvo ·'));
  assert.ok(ui.includes('partialMessage'));
  assert.ok(ui.includes("removeRecord('member_emergency_contacts'"));
  assert.ok(ui.includes("lockedNote('Telefone')"));
  assert.ok(ui.includes("sensitiveAutoComplete('bday')"));
  assert.ok(ui.includes('newMemberIdRef'));
});

console.log(`\n${passed} verificações da ficha de formulário passaram.`);
