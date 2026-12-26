// Lógica pura do módulo de Membros (redesign 2026-12-23, migration 0012).
// Sem React, sem rede: CPF/telefone/e-mail, completude, busca/filtros do
// diretório, organograma, importação (validação/duplicidade), exportação
// (sem sensível por padrão) e regras de acesso por categoria. Testada por
// scripts/test-members.mjs.
//
// REGRA DE PRIVACIDADE que atravessa o arquivo: diretório, cards, tabela,
// busca e organograma trabalham só com dado institucional (nome, cargo,
// subsistema, situação, ingresso). CPF/RG/saúde/emergência vivem em
// coleções separadas, com permissão própria, e nunca entram em texto de
// busca, exportação padrão, QR/código da carteirinha ou log de acesso.

import { validateBirthDate } from './birthdays';
import { toCsv } from './csv';

export { parseCsv, toCsv } from './csv';
import {
  GESTAO_NUCLEO_NAMES, gestaoNucleoPendency, needsGestaoNucleo,
} from './hierarquia';
import {
  ROLE_LABELS,
  type AllergyStatus, type BloodType, type Competition,
  type CompetitionParticipant, type CompletenessStatus,
  type IdentityModel, type Member,
  type MemberCompleteness, type MemberDataRequest, type MemberEmergencyContact,
  type GestaoNucleo, type MemberHealthData, type MemberPersonalData,
  type NucleoMember, type Permission,
  type RoleSlug, type Season, type SensitiveAccessLog, type SensitiveCategory,
  type Subsystem,
} from './types';

// ---------------------------------------------------------------------------
// CPF: dígitos verificadores, normalização (só dígitos) e mascaramento.
// ---------------------------------------------------------------------------

export function normalizeCpf(value: string): string {
  return (value ?? '').replace(/\D/g, '');
}

export function isValidCpf(value: string): boolean {
  const cpf = normalizeCpf(value);
  if (cpf.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false; // 111.111.111-11 etc.
  const digit = (len: number): number => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}

export function formatCpf(value?: string | null): string {
  const cpf = normalizeCpf(value ?? '');
  if (cpf.length !== 11) return value ?? 'Não informado';
  return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
}

/** Máscara padrão de exibição: só os 2 dígitos verificadores aparecem. */
export function maskCpf(value?: string | null): string {
  const cpf = normalizeCpf(value ?? '');
  if (cpf.length !== 11) return '***.***.***-**';
  return `***.***.***-${cpf.slice(9)}`;
}

export function maskRg(value?: string | null): string {
  const rg = (value ?? '').trim();
  if (!rg) return 'Não informado';
  const tail = rg.replace(/\D/g, '').slice(-2);
  return tail ? `**.***.***-${tail}` : '***';
}

/** Máscara de digitação do CPF (000.000.000-00), sem validar. */
export function cpfInputMask(value: string): string {
  const d = normalizeCpf(value).slice(0, 11);
  return d
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}

// ---------------------------------------------------------------------------
// Telefone brasileiro: DDD + 8/9 dígitos, normalizado com +55.
// ---------------------------------------------------------------------------

export function normalizePhoneBR(value: string): string | null {
  let d = (value ?? '').replace(/\D/g, '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return null;
  const ddd = Number(d.slice(0, 2));
  if (ddd < 11 || ddd > 99) return null;
  // Celular (11 dígitos) começa com 9; fixo (10) com 2–5.
  if (d.length === 11 && d[2] !== '9') return null;
  if (d.length === 10 && !'2345'.includes(d[2])) return null;
  return `+55${d}`;
}

export function isValidPhoneBR(value: string): boolean {
  return normalizePhoneBR(value) !== null;
}

export function formatPhoneBR(value?: string | null): string {
  const normalized = value ? normalizePhoneBR(value) : null;
  if (!normalized) return value ?? 'Não informado';
  const d = normalized.slice(3);
  const [ddd, rest] = [d.slice(0, 2), d.slice(2)];
  const cut = rest.length === 9 ? 5 : 4;
  return `+55 (${ddd}) ${rest.slice(0, cut)}-${rest.slice(cut)}`;
}

/** Máscara de digitação do telefone ((71) 90000-0000), sem validar. */
export function phoneInputMask(value: string): string {
  let d = (value ?? '').replace(/\D/g, '');
  if (d.startsWith('55') && d.length > 11) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : '';
  const rest = d.slice(2);
  const cut = rest.length > 8 ? 5 : 4;
  return `(${d.slice(0, 2)}) ${rest.slice(0, cut)}${rest.length > cut ? `-${rest.slice(cut)}` : ''}`;
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((value ?? '').trim());
}

// ---------------------------------------------------------------------------
// Saúde: rótulos. Tipo sanguíneo é AUTODECLARADO (não validado
// clinicamente); alergia "não sabe" nunca é exibida como ausência.
// As listas completas incluem 'prefiro/prefere não informar' só para
// exibir ficha legada; o select da ficha usa REQUIRED_* (mais abaixo),
// sem essa opção: saúde emergencial exige resposta, com "Não sei" /
// "Não sabe" como respostas válidas.
// ---------------------------------------------------------------------------

export const BLOOD_TYPES: { value: BloodType; label: string }[] = [
  { value: 'A+', label: 'A+' }, { value: 'A-', label: 'A−' },
  { value: 'B+', label: 'B+' }, { value: 'B-', label: 'B−' },
  { value: 'AB+', label: 'AB+' }, { value: 'AB-', label: 'AB−' },
  { value: 'O+', label: 'O+' }, { value: 'O-', label: 'O−' },
  { value: 'nao_sei', label: 'Não sei' },
  { value: 'prefiro_nao_informar', label: 'Prefiro não informar' },
];

export const ALLERGY_STATUSES: { value: AllergyStatus; label: string }[] = [
  { value: 'possui', label: 'Possui alergias' },
  { value: 'nao_possui_conhecidas', label: 'Não possui alergias conhecidas' },
  { value: 'nao_sabe', label: 'Não sabe' },
  { value: 'prefere_nao_informar', label: 'Prefere não informar' },
];

export function bloodTypeLabel(value?: BloodType | null): string {
  return BLOOD_TYPES.find((b) => b.value === value)?.label ?? 'Não informado';
}

export function allergyLabel(health?: MemberHealthData | null): string {
  if (!health?.allergy_status) return 'Não informado';
  const base = ALLERGY_STATUSES.find((a) => a.value === health.allergy_status)?.label
    ?? 'Não informado';
  return health.allergy_status === 'possui' && health.allergy_description
    ? `${base}: ${health.allergy_description}`
    : base;
}

// ---------------------------------------------------------------------------
// Identidade institucional (o que o diretório pode mostrar).
// ---------------------------------------------------------------------------

export function displayName(member: Member): string {
  return member.display_name?.trim() || member.full_name;
}

export function initials(member: Member): string {
  const parts = displayName(member).replace(/\[DEMO\]/g, '').trim().split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : ''))
    .toUpperCase();
}

/** Hierarquia para o "cargo principal" do card/organograma (H1+H2:
 *  selo técnico e função piloto não são cargo e não entram aqui). */
export const ROLE_HIERARCHY: RoleSlug[] = [
  'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
  'orientador', 'membro', 'trainee',
];

export function primaryRole(member: Member): RoleSlug | null {
  return ROLE_HIERARCHY.find((r) => member.roles.includes(r)) ?? null;
}

export function isLeadership(member: Member): boolean {
  const role = primaryRole(member);
  return role !== null
    && ['capitania', 'vice-capitania', 'gerente', 'lider_subsistema'].includes(role);
}

export const SITUATION_LABELS: Record<Member['status'], string> = {
  ativo: 'Ativo',
  pendente: 'Pendente',
  arquivado: 'Inativo',
};

export function entryLabel(member: Member, seasons: Season[]): string {
  if (member.entry_date) {
    const d = new Date(`${member.entry_date}T12:00:00`);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' });
    }
  }
  const season = seasons.find((s) => s.id === member.entry_season_id);
  if (season) return season.name.replace(/\s*\[DEMO\]/g, '');
  if (member.entry_year) return String(member.entry_year);
  return 'Não informado';
}

// ---------------------------------------------------------------------------
// Ficha obrigatória (2026-12-25, migration 0032): curso em select com os
// 8 cursos do CIMATEC, etapa Documentos toda obrigatória e saúde
// emergencial respondida, sem "prefiro não informar". Funções puras para
// a UI reutilizar; quem edita terceiro SEM permissão de edição da
// categoria não é cobrado daquela categoria (memberFormRequirementCharges).
// ---------------------------------------------------------------------------

/** Os 8 cursos do CIMATEC, nomes exatos do CimaTetris
 *  (gradflow-next/supabase/seed_multicurso.sql). É esta lista que o
 *  select da ficha oferece e que CSV/completude aceitam como curso. */
export const MEMBER_COURSES = [
  'Arquitetura e Urbanismo',
  'Engenharia Civil',
  'Engenharia de Computação',
  'Engenharia de Controle e Automação',
  'Engenharia Elétrica',
  'Engenharia Mecânica',
  'Engenharia de Produção',
  'Engenharia Química',
] as const;

export type MemberCourse = (typeof MEMBER_COURSES)[number];

function foldCourseText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Nome exato da lista a partir de uma variação de caixa/acento/espaço
 *  (CSV antigo, digitação), ou null se não é nenhum dos 8 cursos. */
export function normalizeCourse(
  value?: string | null,
): MemberCourse | null {
  if (!value?.trim()) return null;
  return MEMBER_COURSES.find(
    (c) => foldCourseText(c) === foldCourseText(value)) ?? null;
}

/** Curso gravado conta como preenchido só no nome exato da lista:
 *  texto livre legado ('Mecânica', 'Engenharia [DEMO]') fica pendente
 *  até a pessoa escolher no select. */
export function isMemberCourse(value?: string | null): boolean {
  return Boolean(value)
    && (MEMBER_COURSES as readonly string[]).includes(value!.trim());
}

export function validateCourse(
  value?: string | null,
  opts: { required?: boolean } = {},
): string | null {
  if (!value?.trim()) {
    return opts.required
      ? 'Curso é obrigatório: selecione um dos cursos do CIMATEC.'
      : null;
  }
  return normalizeCourse(value)
    ? null
    : 'Curso fora da lista do CIMATEC: selecione uma das opções.';
}

// Modelo de identidade: 'novo' (CIN, RG igual ao CPF) ou 'antigo' (RG
// estadual com número próprio). Decisões declaradas:
// - novo: o número do RG ESPELHA o CPF (só dígitos, como o CPF gravado);
// - órgão emissor: a CIN é emitida pelo órgão de identificação de cada
//   estado, então não se inventa 'SSP' para todo mundo. Vazio vira 'CIN'
//   (o documento/modelo); quem copiar o órgão do documento mantém o que
//   digitou, o campo continua editável;
// - UF: mantida editável e obrigatória. A UF emissora NÃO deriva do CPF
//   (o dígito de região fiscal do CPF não é a UF que emitiu o documento).
export const IDENTITY_MODELS: { value: IdentityModel; label: string }[] = [
  { value: 'novo', label: 'Modelo novo de identidade digital (RG igual ao CPF)' },
  { value: 'antigo', label: 'Modelo antigo (RG com número próprio)' },
];

export const NEW_IDENTITY_ISSUER = 'CIN';

export function identityModelLabel(model?: IdentityModel | null): string {
  return IDENTITY_MODELS.find((m) => m.value === model)?.label
    ?? 'Não declarado';
}

/** Modelo de uma ficha existente: o declarado, quando há; sem declaração,
 *  infere 'novo' SOMENTE quando o RG gravado é igual ao CPF (11 dígitos).
 *  RG diferente não vira 'antigo' presumido: devolve null e a ficha pede
 *  a declaração na próxima edição. */
export function inferIdentityModel(
  personal?: Pick<MemberPersonalData, 'identity_model' | 'rg' | 'cpf'> | null,
): IdentityModel | null {
  if (personal?.identity_model === 'novo'
    || personal?.identity_model === 'antigo') {
    return personal.identity_model;
  }
  const cpf = normalizeCpf(personal?.cpf ?? '');
  const rg = normalizeCpf(personal?.rg ?? '');
  return cpf.length === 11 && rg === cpf ? 'novo' : null;
}

export interface IdentityDocumentValues {
  identity_model: string;
  cpf: string;
  rg: string;
  rg_issuer: string;
  rg_uf: string;
}

/** Aplica o espelho do modelo novo sobre os valores do formulário:
 *  RG = dígitos do CPF, órgão vazio vira 'CIN', UF em maiúsculas.
 *  Modelo antigo (ou não declarado) devolve os valores como estão. */
export function applyIdentityModel(
  values: IdentityDocumentValues,
): IdentityDocumentValues {
  if (values.identity_model !== 'novo') return { ...values };
  return {
    ...values,
    rg: normalizeCpf(values.cpf),
    rg_issuer: values.rg_issuer.trim() || NEW_IDENTITY_ISSUER,
    rg_uf: values.rg_uf.trim().toUpperCase(),
  };
}

export interface RequiredDocumentsInput {
  identity_model?: string | null;
  cpf?: string | null;
  rg?: string | null;
  rg_issuer?: string | null;
  rg_uf?: string | null;
  birth_date?: string | null;
  contact_email?: string | null;
}

export type RequiredDocumentField =
  | 'cpf' | 'rg' | 'rg_issuer' | 'rg_uf' | 'birth_date' | 'contact_email';

/** Etapa Documentos toda obrigatória: CPF, RG, órgão, UF, nascimento e
 *  e-mail de contato. Erro por campo; objeto vazio = etapa completa.
 *  Sem modelo declarado, RG igual ao CPF é lido como modelo novo (e o
 *  espelho é conferido); RG diferente é conferido como documento comum,
 *  sem presumir o modelo. */
export function validateRequiredDocuments(
  input: RequiredDocumentsInput,
): Partial<Record<RequiredDocumentField, string>> {
  const errors: Partial<Record<RequiredDocumentField, string>> = {};
  const cpf = normalizeCpf(input.cpf ?? '');
  if (!cpf) errors.cpf = 'CPF é obrigatório.';
  else if (!isValidCpf(cpf)) {
    errors.cpf = 'CPF inválido: confira os dígitos verificadores.';
  }
  const model = input.identity_model === 'novo'
    || input.identity_model === 'antigo'
    ? input.identity_model
    : inferIdentityModel({
      identity_model: null,
      rg: input.rg ?? undefined,
      cpf: input.cpf ?? undefined,
    });
  if (model === 'novo') {
    if (normalizeCpf(input.rg ?? '') !== cpf || cpf.length !== 11) {
      errors.rg = 'No modelo novo, o RG é o próprio CPF: confira o CPF informado.';
    }
  } else if (!input.rg?.trim()) {
    errors.rg = 'RG é obrigatório.';
  }
  if (!input.rg_issuer?.trim()) {
    errors.rg_issuer = 'Órgão emissor é obrigatório.';
  }
  if (!input.rg_uf?.trim()) errors.rg_uf = 'UF do documento é obrigatória.';
  else if (!/^[A-Za-z]{2}$/.test(input.rg_uf.trim())) {
    errors.rg_uf = 'UF com 2 letras (ex.: BA).';
  }
  if (!input.birth_date?.trim()) {
    errors.birth_date = 'Data de nascimento é obrigatória.';
  } else {
    const birthError = validateBirthDate(input.birth_date);
    if (birthError) errors.birth_date = birthError;
  }
  if (!input.contact_email?.trim()) {
    errors.contact_email = 'E-mail de contato é obrigatório.';
  } else if (!isValidEmail(input.contact_email)) {
    errors.contact_email = 'E-mail de contato inválido.';
  }
  return errors;
}

export function documentsComplete(
  personal?: MemberPersonalData | null,
): boolean {
  return Boolean(personal)
    && Object.keys(validateRequiredDocuments(personal!)).length === 0;
}

// Saúde emergencial obrigatória: sangue (inclui 'Não sei') e alergias
// (possui / não possui conhecidas / não sabe). 'Prefiro não informar'
// legado não conta como respondido e a ficha cobra nova resposta.
export const REQUIRED_BLOOD_TYPES = BLOOD_TYPES
  .filter((b) => b.value !== 'prefiro_nao_informar');
export const REQUIRED_ALLERGY_STATUSES = ALLERGY_STATUSES
  .filter((a) => a.value !== 'prefere_nao_informar');

export interface RequiredHealthInput {
  blood_type?: string | null;
  allergy_status?: string | null;
  allergy_description?: string | null;
}

export type RequiredHealthField =
  | 'blood_type' | 'allergy_status' | 'allergy_description';

export function validateRequiredHealth(
  input: RequiredHealthInput,
): Partial<Record<RequiredHealthField, string>> {
  const errors: Partial<Record<RequiredHealthField, string>> = {};
  if (!input.blood_type) {
    errors.blood_type = 'Tipo sanguíneo é obrigatório (se não souber, selecione "Não sei").';
  } else if (input.blood_type === 'prefiro_nao_informar') {
    errors.blood_type = 'Selecione o tipo sanguíneo ou "Não sei": a saúde emergencial precisa de resposta.';
  } else if (!REQUIRED_BLOOD_TYPES.some((b) => b.value === input.blood_type)) {
    errors.blood_type = 'Tipo sanguíneo inválido.';
  }
  if (!input.allergy_status) {
    errors.allergy_status = 'Alergias: selecione uma opção (se não souber, selecione "Não sabe").';
  } else if (input.allergy_status === 'prefere_nao_informar') {
    errors.allergy_status = 'Selecione uma opção de alergias ou "Não sabe": a saúde emergencial precisa de resposta.';
  } else if (!REQUIRED_ALLERGY_STATUSES
    .some((a) => a.value === input.allergy_status)) {
    errors.allergy_status = 'Estado de alergias inválido.';
  }
  if (input.allergy_status === 'possui'
    && !input.allergy_description?.trim()) {
    errors.allergy_description = 'Descreva as alergias.';
  }
  if (input.allergy_status && input.allergy_status !== 'possui'
    && input.allergy_description?.trim()) {
    errors.allergy_description = 'Descrição de alergias só existe quando o estado é "possui".';
  }
  return errors;
}

export function healthAnswered(
  health?: MemberHealthData | null,
): boolean {
  return Boolean(health)
    && Object.keys(validateRequiredHealth(health!)).length === 0;
}

/** Quem é cobrado de cada obrigatoriedade ao salvar a ficha: a própria
 *  pessoa, sempre; terceiro, só com permissão de edição da categoria
 *  (curso é institucional: própria pessoa ou members.manage). Editar
 *  terceiro sem a permissão salva o restante sem ser barrado pelo que
 *  não pode nem ver. */
export interface MemberFormRequirementCharges {
  course: boolean;
  documents: boolean;
  health: boolean;
}

export function memberFormRequirementCharges(input: {
  isSelf: boolean;
  permissions: Set<Permission>;
}): MemberFormRequirementCharges {
  return {
    course: input.isSelf || input.permissions.has('members.manage'),
    documents: canAccessCategory(
      input.permissions, 'dados_pessoais', input.isSelf, 'edit'),
    health: canAccessCategory(
      input.permissions, 'saude', input.isSelf, 'edit'),
  };
}

/** Erros das obrigatoriedades cobradas deste ator, por campo do
 *  formulário. Objeto vazio = pode salvar (nas categorias cobradas). */
export function validateRequiredMemberForm(
  values: MemberFormValues,
  charges: MemberFormRequirementCharges,
): Partial<Record<MemberFormField, string>> {
  const errors: Partial<Record<MemberFormField, string>> = {};
  if (charges.course) {
    const courseError = validateCourse(values.course, { required: true });
    if (courseError) errors.course = courseError;
  }
  if (charges.documents) {
    const docs = applyIdentityModel({
      identity_model: values.identity_model ?? '',
      cpf: values.cpf,
      rg: values.rg,
      rg_issuer: values.rg_issuer,
      rg_uf: values.rg_uf,
    });
    Object.assign(errors, validateRequiredDocuments({
      ...docs,
      birth_date: values.birth_date,
      contact_email: values.contact_email,
    }));
  }
  if (charges.health) {
    Object.assign(errors, validateRequiredHealth(values));
  }
  return errors;
}

/** Migration 0032 ainda não aplicada: a coluna identity_model não
 *  existe. O store regrava sem ela e declara; nunca finge que gravou. */
export function isMissingIdentityModelColumn(
  error: { code?: string; message?: string },
): boolean {
  const message = (error.message ?? '').toLowerCase();
  return message.includes('identity_model')
    && (error.code === 'PGRST204' || error.code === '42703'
      || message.includes('schema cache')
      || message.includes('does not exist')
      || message.includes('could not find'));
}

export const MISSING_0032_MESSAGE =
  'Modelo de identidade não gravado: falta aplicar a migration '
  + '0032_ficha_obrigatoria.sql no Supabase. Os demais dados foram salvos.';

export function withoutIdentityModel(
  record: Record<string, unknown>,
): Record<string, unknown> {
  const { identity_model: _ignored, ...rest } = record;
  return rest;
}

// ---------------------------------------------------------------------------
// Completude do cadastro (2026-12-25, migration 0032): percentual e
// pendências do essencial operacional (telefone, emergência, cargo,
// subsistema, ingresso) MAIS o obrigatório da ficha: curso da lista,
// documentos completos e saúde respondida. Documentos e saúde entram
// como UM item genérico cada, sem listar campo nem valor: a pendência
// de terceiro é só 'documentos'/'saúde', nunca o conteúdo. Nome de
// exibição, foto e competências continuam fora da conta. Espelho da
// view member_directory_completeness (0032).
// ---------------------------------------------------------------------------

export const COMPLETENESS_LABELS: Record<CompletenessStatus, string> = {
  completo: 'Completo',
  parcial: 'Parcial',
  atualizacao_necessaria: 'Atualização necessária',
  aguardando: 'Aguardando',
};

const STALE_MS = 365 * 24 * 60 * 60 * 1000;

export interface CompletenessDetail extends MemberCompleteness {
  /** Campos pendentes nomeados — só para a própria pessoa ou quem tem
   *  permissão de edição da categoria (autocadastro). Documentos e
   *  saúde aparecem genéricos, sem campo sensível nomeado. */
  pending_fields: string[];
}

export function computeCompleteness(
  member: Member,
  personal: MemberPersonalData | undefined,
  health: MemberHealthData | undefined,
  emergencyCount: number,
  now: number = Date.now(),
  context: {
    subsystems?: Subsystem[];
    nucleoMembers?: NucleoMember[];
  } = {},
): CompletenessDetail {
  const items: { done: boolean; field: string; category: string }[] = [
    { done: Boolean(personal?.phone), field: 'Telefone de contato', category: 'contato' },
    { done: emergencyCount > 0, field: 'Contato de emergência', category: 'contato de emergência' },
    { done: member.roles.length > 0, field: 'Cargo', category: 'dados da equipe' },
    { done: member.subsystem_ids.length > 0, field: 'Subsistema', category: 'dados da equipe' },
    {
      done: Boolean(member.entry_date || member.entry_season_id || member.entry_year),
      field: 'Ingresso na equipe', category: 'dados da equipe',
    },
    { done: isMemberCourse(member.course), field: 'Curso', category: 'dados da equipe' },
    { done: documentsComplete(personal), field: 'Documentos obrigatórios', category: 'documentos' },
    { done: healthAnswered(health), field: 'Saúde emergencial', category: 'saúde' },
    // Cargo único: cargos acumulados legados são pendência declarada,
    // corrigida ao salvar a etapa Equipe com um cargo só.
    ...(member.roles.length > 1
      ? [{
        done: false,
        field: 'Cargo único (há cargos acumulados)',
        category: 'dados da equipe',
      }]
      : []),
    // Núcleo principal de Gestão: só entra na conta de quem precisa
    // dele (Gestão sem ser Gerente, Capitania ou Vice-capitania) e só
    // quando quem chama informa os subsistemas. Sem contexto, nada é
    // fingido: a pendência aparece onde o contexto existe.
    ...(context.subsystems
      && needsGestaoNucleo(member.roles, member.subsystem_ids, context.subsystems)
      ? [{
        done: !gestaoNucleoPendency(
          member, context.subsystems, context.nucleoMembers),
        field: 'Núcleo principal de Gestão',
        category: 'dados da equipe',
      }]
      : []),
  ];
  const done = items.filter((i) => i.done).length;
  const percent = Math.round((done / items.length) * 100);
  const pending = items.filter((i) => !i.done);
  const lastUpdated = [personal?.updated_at, health?.updated_at, member.updated_at]
    .filter(Boolean).sort().at(-1);
  const stale = (lastUpdated ? new Date(lastUpdated).getTime() : new Date(member.created_at).getTime())
    < now - STALE_MS;
  const status: CompletenessStatus = member.status === 'pendente'
    ? 'aguardando'
    : percent === 100 && !stale
      ? 'completo'
      : stale && percent >= 60
        ? 'atualizacao_necessaria'
        : 'parcial';
  return {
    id: member.id,
    member_id: member.id,
    percent,
    status,
    missing_categories: [...new Set(pending.map((i) => i.category))],
    pending_fields: pending.map((i) => i.field),
    last_updated_at: lastUpdated,
    created_at: member.created_at,
  };
}

// ---------------------------------------------------------------------------
// Diretório: busca e filtros. O texto de busca NUNCA inclui CPF/RG/saúde/
// emergência/telefone; e-mail só entra para quem tem members.manage (ou é a
// própria pessoa) — "e-mail autorizado".
// ---------------------------------------------------------------------------

export interface DirectoryFilters {
  query: string;
  subsystemId: string;
  role: string;
  situation: string;
  entrySeasonId: string;
  leadership: '' | 'liderancas' | 'sem_lideranca';
  trainee: '' | 'trainees' | 'sem_trainees';
  completeness: string;
}

export const EMPTY_FILTERS: DirectoryFilters = {
  query: '', subsystemId: '', role: '', situation: '', entrySeasonId: '',
  leadership: '', trainee: '', completeness: '',
};

export function directorySearchText(
  member: Member,
  subsystems: Subsystem[],
  canSeeEmail: boolean,
): string {
  const parts = [
    member.full_name,
    member.display_name ?? '',
    primaryRole(member) ? ROLE_LABELS[primaryRole(member)!] : '',
    member.is_pilot ? 'piloto função' : '',
    member.is_system_admin ? 'administrador selo técnico' : '',
    ...member.subsystem_ids.map(
      (id) => subsystems.find((s) => s.id === id)?.name ?? ''),
    member.course ?? '',
    ...(member.skills ?? []),
  ];
  if (canSeeEmail) parts.push(member.email);
  return parts.join(' ').toLowerCase();
}

export function filterMembers(
  members: Member[],
  filters: DirectoryFilters,
  ctx: {
    subsystems: Subsystem[];
    canSeeEmail: (m: Member) => boolean;
    completenessOf: (m: Member) => CompletenessStatus | undefined;
  },
): Member[] {
  const q = filters.query.trim().toLowerCase();
  return members.filter((m) => {
    if (filters.subsystemId && !m.subsystem_ids.includes(filters.subsystemId)) return false;
    if (filters.role && primaryRole(m) !== filters.role) return false;
    if (filters.situation && m.status !== filters.situation) return false;
    if (filters.entrySeasonId && m.entry_season_id !== filters.entrySeasonId) return false;
    if (filters.leadership === 'liderancas' && !isLeadership(m)) return false;
    if (filters.leadership === 'sem_lideranca' && isLeadership(m)) return false;
    if (filters.trainee === 'trainees' && primaryRole(m) !== 'trainee') return false;
    if (filters.trainee === 'sem_trainees' && primaryRole(m) === 'trainee') return false;
    if (filters.completeness && ctx.completenessOf(m) !== filters.completeness) return false;
    if (q && !directorySearchText(m, ctx.subsystems, ctx.canSeeEmail(m)).includes(q)) {
      return false;
    }
    return true;
  });
}

export type MemberSortKey = 'nome' | 'cargo' | 'subsistema' | 'situacao' | 'ingresso' | 'completude';

export function sortMembers(
  members: Member[],
  key: MemberSortKey,
  dir: 1 | -1,
  ctx: {
    subsystems: Subsystem[];
    completenessOf: (m: Member) => number;
  },
): Member[] {
  const value = (m: Member): string | number => {
    switch (key) {
      case 'cargo': return primaryRole(m) ? ROLE_HIERARCHY.indexOf(primaryRole(m)!) : 99;
      case 'subsistema':
        return ctx.subsystems.find((s) => s.id === (m.primary_subsystem_id ?? m.subsystem_ids[0]))
          ?.name ?? '￿';
      case 'situacao': return SITUATION_LABELS[m.status];
      case 'ingresso': return m.entry_date ?? (m.entry_year ? `${m.entry_year}-01-01` : '9999');
      case 'completude': return ctx.completenessOf(m);
      default: return displayName(m).toLowerCase();
    }
  };
  return [...members].sort((a, b) => {
    const [va, vb] = [value(a), value(b)];
    const cmp = typeof va === 'number' && typeof vb === 'number'
      ? va - vb
      : String(va).localeCompare(String(vb), 'pt-BR');
    return cmp * dir || displayName(a).localeCompare(displayName(b), 'pt-BR');
  });
}

export function memberStats(members: Member[], subsystems: Subsystem[]) {
  return {
    total: members.length,
    ativos: members.filter((m) => m.status === 'ativo').length,
    inativos: members.filter((m) => m.status === 'arquivado').length,
    trainees: members.filter((m) => primaryRole(m) === 'trainee' && m.status === 'ativo').length,
    liderancas: members.filter((m) => isLeadership(m) && m.status === 'ativo').length,
    subsistemas: subsystems.filter((s) => s.is_active).length,
    pendentes: members.filter((m) => m.status === 'pendente').length,
  };
}

// ---------------------------------------------------------------------------
// Organograma: estrutura real derivada de cargos + subsistemas.
// Capitania → Gerentes → subsistemas (líder + membros/trainees) e ramos de
// Orientadores/Conselheiros e de quem está sem subsistema. Quem participa
// de vários subsistemas aparece em cada um (é a estrutura real), com o
// principal marcado. Só dado institucional — nada sensível.
// ---------------------------------------------------------------------------

export interface OrgNode {
  id: string;
  label: string;
  kind: 'raiz' | 'grupo' | 'subsistema' | 'nucleo' | 'membro';
  memberId?: string;
  roleLabel?: string;
  subsystemId?: string;
  color?: string;
  count?: number;
  children: OrgNode[];
}

export function buildOrgChart(
  members: Member[], subsystems: Subsystem[],
  gestaoNucleos: GestaoNucleo[] = [], nucleoMembers: NucleoMember[] = [],
): OrgNode {
  const active = members.filter((m) => m.status === 'ativo');
  const memberNode = (m: Member, subsystemId?: string): OrgNode => ({
    id: `m-${m.id}-${subsystemId ?? 'geral'}`,
    label: displayName(m),
    kind: 'membro',
    memberId: m.id,
    roleLabel: [
      primaryRole(m) ? ROLE_LABELS[primaryRole(m)!] : 'Sem cargo',
      // Função e selo somados ao cargo, nunca como cargo.
      m.is_pilot ? 'Piloto' : '',
      m.is_system_admin ? 'Administrador (selo técnico)' : '',
      subsystemId && m.primary_subsystem_id === subsystemId ? 'principal' : '',
    ].filter(Boolean).join(' · '),
    subsystemId,
    children: [],
  });
  const byName = (a: Member, b: Member) =>
    displayName(a).localeCompare(displayName(b), 'pt-BR');

  const capitania = active.filter(
    (m) => primaryRole(m) === 'capitania').sort(byName);
  const viceCapitania = active.filter(
    (m) => primaryRole(m) === 'vice-capitania').sort(byName);
  const gerentes = active.filter(
    (m) => primaryRole(m) === 'gerente').sort(byName);
  const orientadores = active.filter(
    (m) => primaryRole(m) === 'orientador').sort(byName);

  const subsystemNodes: OrgNode[] = [...subsystems]
    .filter((s) => s.is_active)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((sub) => {
      const inSub = active.filter((m) => m.subsystem_ids.includes(sub.id));
      const leader = inSub.find((m) => m.id === sub.leader_id)
        ?? inSub.find((m) => primaryRole(m) === 'lider_subsistema');
      const rest = inSub.filter((m) => m.id !== leader?.id).sort(byName);
      const isGestao = sub.slug === 'gestao' || sub.name === 'Gestão';
      // Gestão expandida: gerente de Gestão comanda os seis núcleos e
      // cada núcleo mostra liderança e membros. Quem é de Gestão e
      // ainda não tem núcleo aparece direto no subsistema, sem sumir.
      const nucleoNodes: OrgNode[] = isGestao
        ? [...gestaoNucleos]
          .filter((n) => n.is_active)
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((nucleo) => {
            const links = nucleoMembers.filter((l) => l.nucleo_id === nucleo.id);
            const people = links
              .map((link) => ({
                link,
                member: active.find((m) => m.id === link.user_id),
              }))
              .filter((row): row is { link: NucleoMember; member: Member } => Boolean(row.member))
              .sort((a, b) => Number(b.link.is_leader) - Number(a.link.is_leader)
                || byName(a.member, b.member));
            return {
              id: `nucleo-${nucleo.id}`,
              label: nucleo.name,
              kind: 'nucleo' as const,
              subsystemId: sub.id,
              color: sub.color,
              count: people.length,
              children: people.map(({ link, member }) => ({
                ...memberNode(member, sub.id),
                id: `m-${member.id}-nucleo-${nucleo.id}`,
                roleLabel: [
                  link.is_leader ? 'Liderança do núcleo' : '',
                  primaryRole(member) ? ROLE_LABELS[primaryRole(member)!] : 'Sem cargo',
                  member.is_pilot ? 'Piloto' : '',
                  member.is_system_admin ? 'Administrador (selo técnico)' : '',
                  link.is_primary ? 'núcleo principal' : '',
                ].filter(Boolean).join(' · '),
              })),
            };
          })
        : [];
      const inNucleo = new Set(
        nucleoMembers.map((link) => link.user_id));
      const semNucleo = isGestao && nucleoNodes.length
        ? rest.filter((m) => !inNucleo.has(m.id))
        : rest;
      return {
        id: `sub-${sub.id}`,
        label: sub.name,
        kind: 'subsistema' as const,
        subsystemId: sub.id,
        color: sub.color,
        count: inSub.length,
        children: [
          ...(leader
            ? [{
              ...memberNode(leader, sub.id),
              roleLabel: [
                primaryRole(leader) ? ROLE_LABELS[primaryRole(leader)!] : 'Sem cargo',
                leader.is_pilot ? 'Piloto' : '',
                leader.is_system_admin ? 'Administrador (selo técnico)' : '',
                'liderança do subsistema',
                leader.primary_subsystem_id === sub.id ? 'principal' : '',
              ].filter(Boolean).join(' · '),
            }]
            : []),
          ...nucleoNodes,
          ...semNucleo.map((m) => memberNode(m, sub.id)),
        ],
      };
    });

  const semSubsistema = active.filter(
    (m) => m.subsystem_ids.length === 0
      && !['orientador', 'capitania', 'vice-capitania', 'gerente']
        .includes(primaryRole(m) ?? ''),
  ).sort(byName);

  const group = (id: string, label: string, people: Member[]): OrgNode => ({
    id, label, kind: 'grupo', count: people.length,
    children: people.map((m) => memberNode(m)),
  });

  return {
    id: 'raiz',
    label: 'CalangoTec Baja',
    kind: 'raiz',
    count: active.length,
    children: [
      group('capitania', 'Capitania', capitania),
      group('vice-capitania', 'Vice-capitania', viceCapitania),
      group('gerentes', 'Gerentes', gerentes),
      {
        id: 'subsistemas', label: 'Subsistemas', kind: 'grupo' as const,
        count: subsystemNodes.reduce((acc, n) => acc + (n.count ?? 0), 0),
        children: subsystemNodes,
      },
      group('orientadores', 'Orientadores', orientadores),
      ...(semSubsistema.length
        ? [group('sem-subsistema', 'Sem subsistema', semSubsistema)]
        : []),
    ].filter((n) => (n.count ?? 0) > 0 || n.id === 'subsistemas'),
  };
}

// ---------------------------------------------------------------------------
// Acesso por categoria: a própria pessoa sempre acessa os próprios dados;
// terceiros só com a permissão granular da categoria. Administrador NÃO
// recebe saúde/emergência por ser administrador (lib/permissions.ts).
// ---------------------------------------------------------------------------

export const CATEGORY_PERMISSIONS: Record<
  Exclude<SensitiveCategory, 'exportacao'>,
  { view: Permission; edit: Permission }
> = {
  dados_pessoais: { view: 'members.view_personal_data', edit: 'members.edit_personal_data' },
  saude: { view: 'members.view_health_data', edit: 'members.edit_health_data' },
  emergencia: { view: 'members.view_emergency_contacts', edit: 'members.edit_emergency_contacts' },
};

export function canAccessCategory(
  permissions: Set<Permission>,
  category: Exclude<SensitiveCategory, 'exportacao'>,
  isSelf: boolean,
  mode: 'view' | 'edit',
): boolean {
  if (isSelf) return true;
  return permissions.has(CATEGORY_PERMISSIONS[category][mode]);
}

/** Patch que a própria pessoa pode aplicar no perfil institucional sem
 *  elevar privilégio: cargo/subsistema/situação/e-mail de autenticação são
 *  removidos (institucional só com members.manage). */
export const SELF_EDITABLE_MEMBER_FIELDS = [
  'full_name', 'display_name', 'photo_url', 'course', 'skills',
] as const;

export function sanitizeSelfMemberPatch(
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of SELF_EDITABLE_MEMBER_FIELDS) {
    if (key in patch) out[key] = patch[key];
  }
  // Desativar a própria conta continua permitido (Configurações).
  if (patch.status === 'arquivado') out.status = 'arquivado';
  return out;
}

// ---------------------------------------------------------------------------
// Carteirinha: código de verificação determinístico SEM dado sensível
// (deriva só do id interno + temporada). QR não é gerado: sem biblioteca
// leve no projeto, um QR desenhado à mão seria falso — a carteirinha leva
// o código e a declaração de documento interno não oficial.
// ---------------------------------------------------------------------------

export function verificationCode(memberId: string, seasonName = ''): string {
  let hash = 0;
  const input = `${memberId}|${seasonName}`;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) - hash + input.charCodeAt(i)) | 0;
  }
  const body = Math.abs(hash).toString(36).toUpperCase().padStart(6, '0').slice(-6);
  return `CT-${body.slice(0, 3)}-${body.slice(3)}`;
}

export function internalId(memberId: string): string {
  return memberId.replace(/[^a-z0-9]/gi, '').slice(-8).toUpperCase() || memberId;
}

/** Dados do modo emergência: SOMENTE o necessário, nada além. */
export function emergencyCardData(
  member: Member,
  health: MemberHealthData | undefined,
  contacts: MemberEmergencyContact[],
) {
  const primary = [...contacts].sort(
    (a, b) => Number(b.is_primary) - Number(a.is_primary) || a.sort_order - b.sort_order,
  )[0];
  return {
    name: displayName(member),
    photo_url: member.photo_url,
    blood_type: bloodTypeLabel(health?.blood_type),
    blood_note: 'Tipo sanguíneo autodeclarado, não validado clinicamente.',
    allergies: allergyLabel(health),
    emergency_contact: primary
      ? { name: primary.name, phone: primary.phone, relationship: primary.relationship }
      : null,
    last_updated_at: health?.updated_at ?? member.updated_at ?? member.created_at,
  };
}

// ---------------------------------------------------------------------------
// CSV: leitura (aspas, ; ou ,) e escrita com escape. Sem biblioteca.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Importação: campos, modelo, validação e duplicidade. Linha duplicada
// (e-mail de autenticação ou CPF já existentes, ou repetidos no arquivo) é
// PULADA e reportada — nunca sobrescreve cadastro existente em silêncio.
// Campo sensível preenchido sem a permissão de edição da categoria é erro
// da linha, não importação parcial silenciosa.
// ---------------------------------------------------------------------------

export interface ImportField {
  key: string;
  label: string;
  required?: boolean;
  sensitive?: Exclude<SensitiveCategory, 'exportacao'>;
  hint?: string;
}

export const IMPORT_FIELDS: ImportField[] = [
  { key: 'nome_completo', label: 'Nome completo', required: true },
  { key: 'nome_exibicao', label: 'Nome de exibição' },
  { key: 'email_autenticacao', label: 'E-mail de login', required: true, hint: 'único' },
  { key: 'email_contato', label: 'E-mail de contato', sensitive: 'dados_pessoais' },
  { key: 'telefone', label: 'Telefone', sensitive: 'dados_pessoais', hint: '(71) 90000-0000' },
  { key: 'cpf', label: 'CPF', sensitive: 'dados_pessoais', hint: '000.000.000-00' },
  { key: 'rg', label: 'RG', sensitive: 'dados_pessoais' },
  { key: 'rg_orgao', label: 'Órgão emissor do RG', sensitive: 'dados_pessoais' },
  { key: 'rg_uf', label: 'UF do RG', sensitive: 'dados_pessoais', hint: 'BA' },
  { key: 'modelo_identidade', label: 'Modelo de identidade', sensitive: 'dados_pessoais', hint: 'novo (RG = CPF) ou antigo' },
  { key: 'data_nascimento', label: 'Data de nascimento', sensitive: 'dados_pessoais', hint: 'AAAA-MM-DD' },
  { key: 'tipo_sanguineo', label: 'Tipo sanguíneo', sensitive: 'saude', hint: 'A+, O-, nao_sei' },
  { key: 'alergias_status', label: 'Alergias (estado)', sensitive: 'saude', hint: 'possui, nao_possui_conhecidas, nao_sabe' },
  { key: 'alergias_descricao', label: 'Alergias (descrição)', sensitive: 'saude', hint: 'só se possui' },
  { key: 'emergencia_nome', label: 'Emergência: nome', sensitive: 'emergencia' },
  { key: 'emergencia_telefone', label: 'Emergência: telefone', sensitive: 'emergencia' },
  { key: 'emergencia_vinculo', label: 'Emergência: vínculo', sensitive: 'emergencia' },
  { key: 'cargos', label: 'Cargo', hint: 'um cargo só: slug (membro, trainee…)' },
  { key: 'nucleo_principal', label: 'Núcleo principal de Gestão', hint: 'nome exato de um dos seis núcleos; obrigatório para Gestão sem ser Gerente, Capitania ou Vice-capitania' },
  { key: 'subsistema_principal', label: 'Subsistema principal', hint: 'nome ou slug' },
  { key: 'subsistemas_adicionais', label: 'Subsistemas adicionais', hint: 'nomes/slugs separados por |' },
  { key: 'data_ingresso', label: 'Data de ingresso', hint: 'AAAA-MM-DD' },
  { key: 'temporada_ingresso', label: 'Temporada de ingresso', hint: 'nome da temporada' },
  { key: 'situacao', label: 'Situação', hint: 'ativo, pendente ou inativo' },
  { key: 'curso', label: 'Curso', hint: 'um dos 8 cursos do CIMATEC (nome exato)' },
  { key: 'competencias', label: 'Competências', hint: 'separadas por |' },
];

export function importTemplateCsv(includeSensitive: boolean): string {
  const fields = IMPORT_FIELDS.filter((f) => includeSensitive || !f.sensitive);
  return toCsv(fields.map((f) => f.key), [
    fields.map((f) => {
      if (f.key === 'nome_completo') return 'Nome Exemplo [DEMO]';
      if (f.key === 'email_autenticacao') return 'exemplo@demo.calangoverso';
      return '';
    }),
  ]);
}

export interface ImportRowResult {
  line: number;
  values: Record<string, string>;
  errors: string[];
  duplicate: string | null;
}

export function validateImportRows(
  rows: Record<string, string>[],
  ctx: {
    existingEmails: Set<string>;
    existingCpfs: Set<string>;
    subsystems: Subsystem[];
    seasons: Season[];
    canEditCategory: (c: Exclude<SensitiveCategory, 'exportacao'>) => boolean;
  },
): ImportRowResult[] {
  const seenEmails = new Set<string>();
  const seenCpfs = new Set<string>();
  const subByKey = new Map<string, Subsystem>();
  for (const s of ctx.subsystems) {
    subByKey.set(s.slug.toLowerCase(), s);
    subByKey.set(s.name.toLowerCase(), s);
  }
  return rows.map((values, idx) => {
    const errors: string[] = [];
    const get = (k: string) => (values[k] ?? '').trim();
    if (!get('nome_completo')) errors.push('Nome completo é obrigatório.');
    const email = get('email_autenticacao').toLowerCase();
    if (!email) errors.push('E-mail de login é obrigatório.');
    else if (!isValidEmail(email)) errors.push('E-mail de login inválido.');
    if (get('email_contato') && !isValidEmail(get('email_contato'))) {
      errors.push('E-mail de contato inválido.');
    }
    if (get('telefone') && !isValidPhoneBR(get('telefone'))) {
      errors.push('Telefone inválido (esperado DDD + número brasileiro).');
    }
    const cpf = normalizeCpf(get('cpf'));
    if (get('cpf') && !isValidCpf(cpf)) errors.push('CPF inválido (dígitos verificadores).');
    if (get('rg_uf') && !/^[A-Za-z]{2}$/.test(get('rg_uf'))) {
      errors.push('UF do RG deve ter 2 letras.');
    }
    const birthError = validateBirthDate(get('data_nascimento'));
    if (birthError) errors.push(birthError);
    const blood = get('tipo_sanguineo');
    if (blood && !BLOOD_TYPES.some((b) => b.value === blood)) {
      errors.push(`Tipo sanguíneo inválido: "${blood}".`);
    }
    const allergy = get('alergias_status');
    if (allergy && !ALLERGY_STATUSES.some((a) => a.value === allergy)) {
      errors.push(`Estado de alergias inválido: "${allergy}".`);
    }
    if (allergy === 'possui' && !get('alergias_descricao')) {
      errors.push('Alergias "possui" exige a descrição.');
    }
    if (allergy && allergy !== 'possui' && get('alergias_descricao')) {
      errors.push('Descrição de alergias só pode existir quando o estado é "possui".');
    }
    const emergencyParts = ['emergencia_nome', 'emergencia_telefone', 'emergencia_vinculo']
      .filter((k) => get(k));
    if (emergencyParts.length > 0 && emergencyParts.length < 3) {
      errors.push('Contato de emergência incompleto (nome, telefone e vínculo).');
    }
    if (get('emergencia_telefone') && !isValidPhoneBR(get('emergencia_telefone'))) {
      errors.push('Telefone de emergência inválido.');
    }
    const importRoles = [...new Set(
      get('cargos').split('|').map((r) => r.trim()).filter(Boolean))];
    for (const role of importRoles) {
      if (!(role in ROLE_LABELS)) {
        errors.push(role === 'administrador' || role === 'piloto' || role === 'conselheiro'
          ? `Cargo "${role}" não existe mais: Administrador é selo técnico, Piloto é função e Conselheiro saiu da hierarquia. Use um dos sete cargos.`
          : `Cargo desconhecido: "${role}".`);
      }
    }
    // Cargo único: linha com mais de um cargo é recusada por inteiro,
    // declarada na prévia. Nada de manter o maior em silêncio.
    if (importRoles.length > 1) {
      errors.push(
        'Informe apenas um cargo por pessoa. Esta linha traz '
        + `${importRoles.length} cargos (${importRoles.join(', ')}): `
        + 'deixe só o cargo da pessoa e importe de novo.');
    }
    const subKeys = [get('subsistema_principal'),
      ...get('subsistemas_adicionais').split('|').map((s) => s.trim())].filter(Boolean);
    for (const key of subKeys) {
      if (!subByKey.has(key.toLowerCase())) errors.push(`Subsistema desconhecido: "${key}".`);
    }
    // Núcleo principal de Gestão na planilha: nome exato de um dos
    // seis. Obrigatório quando a linha põe a pessoa em Gestão com
    // cargo não isento; Gerente, Capitania e Vice são isentos.
    const nucleoPrincipal = get('nucleo_principal');
    if (nucleoPrincipal
      && !(GESTAO_NUCLEO_NAMES as readonly string[]).includes(nucleoPrincipal)) {
      errors.push(
        `Núcleo principal desconhecido: "${nucleoPrincipal}". `
        + `Use o nome exato de um dos seis núcleos: ${GESTAO_NUCLEO_NAMES.join('; ')}.`);
    }
    const importSubsystemIds = subKeys
      .map((key) => subByKey.get(key.toLowerCase())?.id)
      .filter(Boolean) as string[];
    if (importRoles.length === 1
      && needsGestaoNucleo(importRoles[0], importSubsystemIds, ctx.subsystems)
      && !nucleoPrincipal) {
      errors.push(
        'Núcleo principal de Gestão obrigatório nesta linha: a pessoa '
        + 'entra em Gestão sem ser Gerente, Capitania ou Vice-capitania. '
        + 'Preencha a coluna nucleo_principal com um dos seis núcleos.');
    }
    if (get('data_ingresso') && Number.isNaN(new Date(`${get('data_ingresso')}T12:00:00`).getTime())) {
      errors.push('Data de ingresso inválida (AAAA-MM-DD).');
    }
    if (get('temporada_ingresso')
      && !ctx.seasons.some((s) => s.name.toLowerCase() === get('temporada_ingresso').toLowerCase())) {
      errors.push(`Temporada desconhecida: "${get('temporada_ingresso')}".`);
    }
    if (get('situacao') && !['ativo', 'pendente', 'inativo', 'arquivado'].includes(get('situacao').toLowerCase())) {
      errors.push(`Situação inválida: "${get('situacao')}".`);
    }
    // Curso: opcional na importação (arquivo antigo sem a coluna ou sem
    // o valor continua importando e a completude cobra depois), mas,
    // quando preenchido, precisa ser um dos 8 cursos. Variação de
    // caixa/acento é canonizada para o nome exato nos valores devolvidos.
    const course = get('curso') ? normalizeCourse(get('curso')) : null;
    if (get('curso') && !course) {
      errors.push(`Curso fora da lista do CIMATEC: "${get('curso')}". Use um dos 8 cursos (ex.: Engenharia Mecânica).`);
    }
    // Modelo de identidade: coluna nova e opcional (arquivo antigo sem
    // ela importa igual). 'novo' exige CPF e espelha o RG nele; RG
    // preenchido diferente do CPF é erro da linha, não correção muda.
    const identityModel = get('modelo_identidade').toLowerCase();
    if (identityModel && !['novo', 'antigo'].includes(identityModel)) {
      errors.push(`Modelo de identidade inválido: "${get('modelo_identidade')}" (use novo ou antigo).`);
    }
    if (identityModel === 'novo' && !cpf) {
      errors.push('Modelo novo de identidade exige o CPF (o RG é o próprio CPF).');
    }
    if (identityModel === 'novo' && get('rg')
      && normalizeCpf(get('rg')) !== cpf) {
      errors.push('Modelo novo: o RG precisa ser igual ao CPF (ou deixe o RG vazio para espelhar).');
    }
    // Saúde legada: 'prefiro/prefere não informar' de arquivo antigo
    // continua aceito na importação (não quebra o arquivo), mas não
    // conta como saúde respondida na completude.
    // Sensível preenchido sem permissão da categoria: erro explícito.
    for (const field of IMPORT_FIELDS) {
      if (field.sensitive && get(field.key) && !ctx.canEditCategory(field.sensitive)) {
        errors.push(`Sem permissão para importar "${field.label}" (dado sensível).`);
      }
    }
    let duplicate: string | null = null;
    if (email && ctx.existingEmails.has(email)) duplicate = 'E-mail já cadastrado';
    else if (email && seenEmails.has(email)) duplicate = 'E-mail repetido no arquivo';
    else if (cpf && ctx.existingCpfs.has(cpf)) duplicate = 'CPF já cadastrado';
    else if (cpf && seenCpfs.has(cpf)) duplicate = 'CPF repetido no arquivo';
    if (email) seenEmails.add(email);
    if (cpf) seenCpfs.add(cpf);
    // Valores canonizados para a gravação: curso no nome exato, modelo
    // em minúsculas e, no modelo novo, RG espelhado do CPF e órgão
    // vazio como 'CIN' (mesma regra de applyIdentityModel).
    const normalizedValues = {
      ...values,
      ...(course ? { curso: course } : {}),
      ...(identityModel ? { modelo_identidade: identityModel } : {}),
      ...(identityModel === 'novo' && cpf ? { rg: cpf } : {}),
      ...(identityModel === 'novo' && !get('rg_orgao')
        ? { rg_orgao: NEW_IDENTITY_ISSUER } : {}),
    };
    return {
      line: idx + 2, values: normalizedValues,
      errors: [...new Set(errors)], duplicate,
    };
  });
}

// ---------------------------------------------------------------------------
// Exportação: campos institucionais por padrão; sensível só com
// members.export_sensitive_data + finalidade + auditoria (a UI registra o
// log antes de baixar). Campo sensível pedido sem permissão é REMOVIDO e
// reportado em `omitted` — nunca exportado em silêncio.
// ---------------------------------------------------------------------------

export interface ExportField {
  key: string;
  label: string;
  sensitive?: Exclude<SensitiveCategory, 'exportacao'>;
}

export const EXPORT_FIELDS: ExportField[] = [
  { key: 'nome_completo', label: 'Nome completo' },
  { key: 'nome_exibicao', label: 'Nome de exibição' },
  { key: 'cargos', label: 'Cargo' },
  { key: 'subsistema_principal', label: 'Subsistema principal' },
  { key: 'subsistemas', label: 'Subsistemas' },
  { key: 'situacao', label: 'Situação' },
  { key: 'ingresso', label: 'Ingresso' },
  { key: 'temporada_ingresso', label: 'Temporada de ingresso' },
  { key: 'curso', label: 'Curso' },
  { key: 'competencias', label: 'Competências' },
  { key: 'completude', label: 'Completude' },
  { key: 'email_autenticacao', label: 'E-mail de login', sensitive: 'dados_pessoais' },
  { key: 'email_contato', label: 'E-mail de contato', sensitive: 'dados_pessoais' },
  { key: 'telefone', label: 'Telefone', sensitive: 'dados_pessoais' },
  { key: 'cpf', label: 'CPF', sensitive: 'dados_pessoais' },
  { key: 'rg', label: 'RG', sensitive: 'dados_pessoais' },
  { key: 'modelo_identidade', label: 'Modelo de identidade', sensitive: 'dados_pessoais' },
  { key: 'data_nascimento', label: 'Data de nascimento', sensitive: 'dados_pessoais' },
  { key: 'tipo_sanguineo', label: 'Tipo sanguíneo (autodeclarado)', sensitive: 'saude' },
  { key: 'alergias', label: 'Alergias', sensitive: 'saude' },
  { key: 'emergencia', label: 'Contato de emergência', sensitive: 'emergencia' },
];

export const DEFAULT_EXPORT_KEYS = EXPORT_FIELDS.filter((f) => !f.sensitive)
  .map((f) => f.key);

export type MemberExportScope =
  | 'geral' | 'subsistema' | 'ativos' | 'competicao' | 'selecionados' | 'ficha';

/** Quem pode incluir campo sensível NESTE escopo, recalculado a cada
 *  troca de escopo (OR1). Regra vigente: members.export_sensitive_data
 *  é só da Capitania; a própria pessoa exporta a própria ficha. Abrir
 *  pela ficha própria e trocar para geral NÃO libera sensível de
 *  terceiros para Vice, Orientador ou Gerente. */
export function canExportSensitiveForScope(input: {
  hasExportSensitivePermission: boolean;
  scope: MemberExportScope;
  memberId?: string | null;
  currentUserId?: string | null;
}): boolean {
  if (input.hasExportSensitivePermission) return true;
  return input.scope === 'ficha'
    && Boolean(input.memberId)
    && input.memberId === input.currentUserId;
}

/**
 * Escopo "para competição" da exportação (OR3): só quem está em
 * competition_participants (0045) da etapa escolhida. Antes exportava
 * todos os ativos, com risco de expor dado sensível de quem não vai.
 * Participante sem perfil no diretório (arquivado ou fora da leitura)
 * não entra nem é inventado: a contagem de vínculos sem perfil volta
 * separada para a tela declarar. Sem competição escolhida ou sem
 * participante, o resultado é vazio declarado, nunca a equipe toda.
 */
export function membersForCompetitionExport(input: {
  members: readonly Member[];
  participants: readonly CompetitionParticipant[];
  competitionId: string | null | undefined;
}): { members: Member[]; participantCount: number; missingProfiles: number } {
  if (!input.competitionId) {
    return { members: [], participantCount: 0, missingProfiles: 0 };
  }
  const participantIds = [...new Set(input.participants
    .filter((p) => p.competition_id === input.competitionId)
    .map((p) => p.member_id))];
  const byId = new Map(input.members.map((m) => [m.id, m]));
  const members = participantIds
    .map((id) => byId.get(id))
    .filter((m): m is Member => Boolean(m))
    .sort((a, b) => a.full_name.localeCompare(b.full_name, 'pt-BR'));
  return {
    members,
    participantCount: participantIds.length,
    missingProfiles: participantIds.length - members.length,
  };
}

/** Finalidade auditada da exportação: escopo, competição e
 *  quantidade entram no log, sem nenhum valor exportado. */
export function exportAuditPurpose(input: {
  purpose: string;
  scope: MemberExportScope;
  count: number;
  sensitiveKeys: readonly string[];
  competition?: Pick<Competition, 'id' | 'name'> | null;
}): string {
  const parts = [
    input.purpose.trim(),
    input.sensitiveKeys.length
      ? `[com campos sensíveis: ${input.sensitiveKeys.join(', ')}]`
      : '[sem campos sensíveis]',
    `escopo ${input.scope}`,
  ];
  if (input.scope === 'competicao' && input.competition) {
    parts.push(
      `competição ${input.competition.name} (${input.competition.id})`);
  }
  parts.push(
    `${input.count} ${input.count === 1 ? 'registro' : 'registros'}`);
  return parts.join(' · ');
}

/** Categorias sensíveis que os campos pedidos exigem, para buscar só
 *  o necessário pela leitura auditada. */
export function sensitiveCategoriesForExportKeys(
  keys: readonly string[],
): Exclude<SensitiveCategory, 'exportacao'>[] {
  const categories = new Set<Exclude<SensitiveCategory, 'exportacao'>>();
  for (const key of keys) {
    const field = EXPORT_FIELDS.find((f) => f.key === key);
    if (field?.sensitive) categories.add(field.sensitive);
  }
  return [...categories];
}

export function buildExport(
  members: Member[],
  requestedKeys: string[],
  ctx: {
    subsystems: Subsystem[];
    seasons: Season[];
    personalOf: (m: Member) => MemberPersonalData | undefined;
    healthOf: (m: Member) => MemberHealthData | undefined;
    emergencyOf: (m: Member) => MemberEmergencyContact[];
    completenessOf: (m: Member) => CompletenessStatus | undefined;
    canExportSensitive: boolean;
    /** E-mail de login vindo da leitura sensível auditada (0048). O
     *  diretório não carrega e-mail de terceiro: sem isto, o campo
     *  sensível email_autenticacao sai vazio para terceiros. */
    loginEmailOf?: (m: Member) => string | undefined;
  },
): { csv: string; fields: ExportField[]; omitted: ExportField[] } {
  const fields: ExportField[] = [];
  const omitted: ExportField[] = [];
  for (const key of requestedKeys) {
    const field = EXPORT_FIELDS.find((f) => f.key === key);
    if (!field) continue;
    if (field.sensitive && !ctx.canExportSensitive) omitted.push(field);
    else fields.push(field);
  }
  const subName = (id?: string) =>
    ctx.subsystems.find((s) => s.id === id)?.name ?? '';
  const value = (m: Member, key: string): string => {
    const personal = ctx.personalOf(m);
    const health = ctx.healthOf(m);
    switch (key) {
      case 'nome_completo': return m.full_name;
      case 'nome_exibicao': return displayName(m);
      case 'cargos': return [
        primaryRole(m) ? ROLE_LABELS[primaryRole(m)!] : '',
        ...(m.is_pilot ? ['Piloto (função)'] : []),
        ...(m.is_system_admin ? ['Administrador (selo técnico)'] : []),
      ].filter(Boolean).join(' | ');
      case 'subsistema_principal': return subName(m.primary_subsystem_id ?? m.subsystem_ids[0]);
      case 'subsistemas': return m.subsystem_ids.map(subName).join(' | ');
      case 'situacao': return SITUATION_LABELS[m.status];
      case 'ingresso': return m.entry_date ?? (m.entry_year ? String(m.entry_year) : '');
      case 'temporada_ingresso':
        return ctx.seasons.find((s) => s.id === m.entry_season_id)?.name ?? '';
      case 'curso': return m.course ?? '';
      case 'competencias': return (m.skills ?? []).join(' | ');
      case 'completude': {
        const c = ctx.completenessOf(m);
        return c ? COMPLETENESS_LABELS[c] : '';
      }
      case 'email_autenticacao': return ctx.loginEmailOf?.(m) ?? m.email;
      case 'email_contato': return personal?.contact_email ?? '';
      case 'telefone': return personal?.phone ? formatPhoneBR(personal.phone) : '';
      case 'cpf': return personal?.cpf ? formatCpf(personal.cpf) : '';
      case 'rg': return [personal?.rg, personal?.rg_issuer, personal?.rg_uf]
        .filter(Boolean).join(' ');
      // Declarado ou inferido só pelo RG igual ao CPF (nunca presumido
      // 'antigo'); vazio quando não dá para saber.
      case 'modelo_identidade': return inferIdentityModel(personal) ?? '';
      case 'data_nascimento': return personal?.birth_date ?? '';
      case 'tipo_sanguineo': return health?.blood_type ? bloodTypeLabel(health.blood_type) : '';
      case 'alergias': return health?.allergy_status ? allergyLabel(health) : '';
      case 'emergencia': {
        const primary = [...ctx.emergencyOf(m)].sort(
          (a, b) => Number(b.is_primary) - Number(a.is_primary))[0];
        return primary
          ? `${primary.name} (${primary.relationship}) ${formatPhoneBR(primary.phone)}`
          : '';
      }
      default: return '';
    }
  };
  return {
    csv: toCsv(fields.map((f) => f.key), members.map((m) => fields.map((f) => value(m, f.key)))),
    fields,
    omitted,
  };
}

// ---------------------------------------------------------------------------
// Solicitações de dados do titular (LGPD, migration 0023): correção,
// exclusão e atualização de cadastro. Fluxo completo e auditável:
//   titular (ou gestão, p/ atualização) solicita → responsável trata
//   (aberta → em_analise) → decisão registrada (atendida/recusada, com
//   justificativa, autor e data) → titular vê o desfecho no próprio perfil.
// Nada é apagado pela solicitação: exclusão atendida registra a DECISÃO;
// a remoção em si é ato separado, posterior e também registrado. Solicitação
// decidida é imutável (trigger no banco; aqui é o espelho puro da regra).
// ---------------------------------------------------------------------------

export type DataRequestKind = MemberDataRequest['kind'];
/** 'em_analise' entra na 0023; lib/types.ts ainda declara o trio antigo. */
export type DataRequestStatus = MemberDataRequest['status'] | 'em_analise';

export interface MemberDataRequestDetail extends Omit<MemberDataRequest, 'status'> {
  status: DataRequestStatus;
  /** Justificativa da decisão (0023) — nunca contém o valor do dado. */
  decision_note?: string;
  decided_by?: string;
  decided_at?: string;
}

export const DATA_REQUEST_KIND_LABELS: Record<DataRequestKind, string> = {
  atualizacao: 'Atualização de cadastro',
  correcao: 'Correção de dados',
  exclusao: 'Exclusão de dados',
};

export const DATA_REQUEST_STATUS_LABELS: Record<DataRequestStatus, string> = {
  aberta: 'Aberta',
  em_analise: 'Em análise',
  atendida: 'Atendida',
  recusada: 'Recusada',
};

export function isDataRequestOpen(status: DataRequestStatus): boolean {
  return status === 'aberta' || status === 'em_analise';
}

export interface DataRequestActor {
  id?: string;
  /** members.manage (Administrador, Capitania, Gerente). */
  canManage: boolean;
  /** Cargo capitania: guardiã dos dados sensíveis; decide exclusão. */
  isCapitania: boolean;
}

/**
 * Transições permitidas (espelho do trigger da 0023):
 * - decidida (atendida/recusada) não muda mais;
 * - aberta → em_analise → atendida/recusada (ou aberta → decisão direta);
 * - o titular só conclui a PRÓPRIA solicitação de atualização (depois de
 *   atualizar o cadastro) — nunca decide a própria correção/exclusão;
 * - decisão de exclusão é só da Capitania (nem Administrador/Gerente);
 * - demais tratativas exigem members.manage.
 */
export function canTransitionDataRequest(
  req: Pick<MemberDataRequestDetail, 'member_id' | 'kind' | 'status'>,
  next: DataRequestStatus,
  actor: DataRequestActor,
): boolean {
  if (!isDataRequestOpen(req.status)) return false;
  if (next === 'aberta' || next === req.status) return false;
  const isSelf = Boolean(actor.id) && actor.id === req.member_id;
  if (isSelf && !actor.canManage) {
    return req.kind === 'atualizacao' && next === 'atendida';
  }
  if (!actor.canManage) return false;
  if (req.kind === 'exclusao' && next !== 'em_analise' && !actor.isCapitania) {
    return false;
  }
  return true;
}

/** Decisão sem justificativa não existe: retorna o erro ou null. */
export function validateDataRequestDecision(
  req: Pick<MemberDataRequestDetail, 'member_id' | 'kind' | 'status'>,
  next: DataRequestStatus,
  decisionNote: string,
  actor: DataRequestActor,
): string | null {
  if (!canTransitionDataRequest(req, next, actor)) {
    return 'Transição não permitida para o seu papel nesta solicitação.';
  }
  const isSelf = Boolean(actor.id) && actor.id === req.member_id;
  // Conclusão de atualização pelo próprio titular dispensa justificativa
  // (a UI grava a nota padrão); toda decisão da gestão exige justificativa.
  if (next !== 'em_analise' && !isSelf && !decisionNote.trim()) {
    return 'Registre a justificativa da decisão (sem incluir o valor de nenhum dado).';
  }
  return null;
}

/** Fila de tratativa: abertas primeiro (mais antigas antes), decididas por
 *  último (mais recentes antes). */
export function sortDataRequests<T extends MemberDataRequestDetail>(
  requests: T[],
): T[] {
  return [...requests].sort((a, b) => {
    const openA = isDataRequestOpen(a.status);
    const openB = isDataRequestOpen(b.status);
    if (openA !== openB) return openA ? -1 : 1;
    return openA
      ? a.created_at.localeCompare(b.created_at)
      : b.created_at.localeCompare(a.created_at);
  });
}

/**
 * Patch de tratativa no formato da 0023. lib/types.ts (arquivo compartilhado)
 * ainda não declara em_analise/decision_*; o cast fica concentrado aqui em
 * vez de espalhado pela UI.
 */
export function dataRequestPatch(patch: {
  status: DataRequestStatus;
  decision_note?: string;
  decided_by?: string;
  decided_at?: string;
}): Partial<MemberDataRequest> {
  return patch as Partial<MemberDataRequest>;
}

// ---------------------------------------------------------------------------
// Política de privacidade declarada (0023): finalidade, retenção e base
// legal VISÍVEIS para a equipe e configuráveis só pela Capitania. O texto
// padrão NÃO inventa base legal nem prazo: declara "a definir" até a equipe
// decidir (pendência de Marcelo/equipe). Sem base/prazo definidos, a tela
// diz isso em vez de fingir conformidade.
// ---------------------------------------------------------------------------

export interface MemberPrivacyPolicy {
  purpose_text: string;
  retention_text: string;
  legal_basis_text: string;
  updated_by?: string;
  updated_at?: string;
}

export const DEFAULT_PRIVACY_POLICY: MemberPrivacyPolicy = {
  purpose_text:
    'Gestão interna da equipe e segurança em oficina, viagem e competição: '
    + 'identificação, contato, e, só com permissão própria, documentos, '
    + 'saúde autodeclarada e contato de emergência.',
  retention_text:
    'Prazo de retenção ainda não definido pela equipe. Até a definição, '
    + 'nenhum dado é apagado automaticamente e toda exclusão exige decisão '
    + 'registrada da Capitania.',
  legal_basis_text:
    'Base legal ainda não definida pela equipe (a registrar aqui após a '
    + 'decisão, sem presumir enquadramento).',
};

/** true quando retenção/base legal ainda são o texto "a definir". */
export function privacyPolicyPending(policy: MemberPrivacyPolicy): boolean {
  return /ainda não definid|a definir/i.test(
    `${policy.retention_text} ${policy.legal_basis_text}`);
}

export function validatePrivacyPolicy(policy: MemberPrivacyPolicy): string | null {
  for (const [label, value] of [
    ['Finalidade', policy.purpose_text],
    ['Retenção', policy.retention_text],
    ['Base legal', policy.legal_basis_text],
  ] as const) {
    if (!value.trim()) return `${label} não pode ficar vazia (declare "a definir" se ainda não houver decisão).`;
    if (value.trim().length > 2000) return `${label} acima de 2000 caracteres.`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Auditoria de exportação: quem exportou o quê/quando. O log nunca guarda o
// valor exportado; a finalidade gravada já nomeia campos sensíveis, escopo e
// nº de registros (ExportMembersModal). Exportação geral tem alvo nulo —
// por isso ela só aparece nesta lista, não no perfil de uma pessoa.
// ---------------------------------------------------------------------------

export function exportAuditEntries(
  logs: SensitiveAccessLog[],
): SensitiveAccessLog[] {
  return logs
    .filter((l) => l.action === 'exportacao' || l.category === 'exportacao')
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export const SENSITIVE_CATEGORY_LABELS: Record<SensitiveCategory, string> = {
  dados_pessoais: 'Dados pessoais',
  saude: 'Saúde',
  emergencia: 'Emergência',
  exportacao: 'Exportação',
};

export const SENSITIVE_ACTION_LABELS: Record<SensitiveAccessLog['action'], string> = {
  consulta: 'Consulta',
  revelacao: 'Revelação',
  criacao: 'Criação',
  alteracao: 'Alteração',
  exclusao: 'Exclusão',
  exportacao: 'Exportação',
  modo_emergencia: 'Modo emergência',
};

// ---------------------------------------------------------------------------
// Emergência rápida: lista de escolha por nome/cargo/subsistema (só dado
// institucional, ativos primeiro). Chegar ao contato em poucos toques NÃO
// remove a finalidade nem o log — eles continuam antes da revelação.
// ---------------------------------------------------------------------------

export function emergencyQuickList(
  members: Member[],
  query: string,
  subsystems: Subsystem[],
): Member[] {
  const q = query.trim().toLowerCase();
  return members
    .filter((m) => m.status === 'ativo')
    .filter((m) => !q
      || directorySearchText(m, subsystems, false).includes(q))
    .sort((a, b) => displayName(a).localeCompare(displayName(b), 'pt-BR'));
}

/** Finalidades rápidas do modo emergência: um toque preenche, mas a escolha
 *  continua explícita e é ela que entra no log. */
export const EMERGENCY_PURPOSE_SUGGESTIONS = [
  'Atendimento em competição',
  'Mal-estar em oficina/teste',
  'Acidente ou lesão',
  'Contato urgente com a família',
] as const;

// ---------------------------------------------------------------------------
// Atribuição de cargos/subsistemas por diferença (correção 2026-12-25).
// Salvar a ficha NÃO reescreve cargos: só insere o que entrou e remove o
// que saiu. Reescrever com delete+insert quebrava ao editar a própria
// ficha: o delete removia os cargos de quem salva, a permissão
// members.manage sumia no meio do caminho e a RLS recusava o insert
// seguinte, deixando a pessoa sem cargo. Sem mudança, nada é tocado.
// ---------------------------------------------------------------------------

export interface AssignmentDiff<T> {
  added: T[];
  removed: T[];
  kept: T[];
  unchanged: boolean;
}

export function diffAssignment<T>(current: T[], next: T[]): AssignmentDiff<T> {
  const currentSet = new Set(current);
  const nextSet = new Set(next);
  const added = [...nextSet].filter((x) => !currentSet.has(x));
  const removed = [...currentSet].filter((x) => !nextSet.has(x));
  const kept = [...nextSet].filter((x) => currentSet.has(x));
  return { added, removed, kept, unchanged: added.length === 0 && removed.length === 0 };
}

/** Ninguém remove o próprio último cargo de gestão: além de travar o
 *  salvamento no meio (a permissão some antes de concluir), a equipe
 *  ficaria sem quem gerencia membros. Outra pessoa com members.manage
 *  faz a troca. Devolve a mensagem de recusa ou null. */
export function validateRoleAssignment(input: {
  actorId: string | null;
  memberId: string;
  currentRoles: RoleSlug[];
  nextRoles: RoleSlug[];
  managerRoles: RoleSlug[];
}): string | null {
  if (!input.actorId || input.actorId !== input.memberId) return null;
  const managers = new Set(input.managerRoles);
  const currentSingle = ROLE_HIERARCHY.find(
    (r) => input.currentRoles.includes(r)) ?? null;
  const hadManager = currentSingle !== null && managers.has(currentSingle);
  const keepsManager = input.nextRoles.length === 1
    && managers.has(input.nextRoles[0]);
  if (hadManager && !keepsManager) {
    return 'Você não pode remover seu próprio cargo de gestão. Peça a outra pessoa com permissão de gerenciar membros para fazer essa troca.';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Hierarquia de cargos e últimos protegidos (migrations 0029 + 0033/0034,
// ondas H1+H2). Espelho puro das travas do servidor (RPC
// assign_member_roles_subsystems, trigger de arquivamento e
// approve_registration): o cliente recusa antes de gravar e o demo, sem
// servidor, aplica a mesma regra. Quem decide no modo Supabase continua
// sendo o banco; isto aqui nunca amplia permissão.
//   capitania, vice-capitania e orientador: só a Capitania concede/remove.
//   gerente, membro e trainee: Capitania ou Vice-capitania.
//   líder: Capitania, Vice ou Gerente do subsistema (subsistema comum
//     entre gerente e pessoa; sem os subsistemas no input, o espelho
//     aceita o gerente e o servidor confere o subsistema comum).
//   ninguém adiciona cargo a si mesmo (manter os atuais pode) e ninguém
//     se autoaprova na fila de cadastro.
//   a troca não pode deixar a equipe sem capitania ativa, sem
//     vice-capitania ativa depois de ocupada, sem ativo com
//     members.approve/manage, sem administrador (selo) ativo, nem membro
//     ativo sem nenhum cargo. Gerente de subsistema ativo que já teve
//     um e líder de núcleo que já teve um também são protegidos quando
//     os vínculos vêm no input (subsystem_ids/nucleo_leader_ids).
//   selo de administrador cai se a pessoa virar trainee ou arquivar;
//     se for o último selo ativo, a troca é recusada antes.
// ---------------------------------------------------------------------------

export interface GovernanceMember {
  id: string;
  status: Member['status'];
  roles: RoleSlug[];
  /** Selo técnico (system_admins); ausente = sem selo conhecido. */
  is_system_admin?: boolean;
  subsystem_ids?: string[];
  nucleo_leader_ids?: string[];
}

/** O ator pode conceder (ou remover) este cargo? A concessão também
 *  exige members.approve no servidor (Capitania/Vice), exceto o Gerente
 *  concedendo Líder do próprio subsistema pela mesma RPC. */
export function canGrantRole(actorRoles: RoleSlug[], role: RoleSlug): boolean {
  const actorRole = ROLE_HIERARCHY.find((r) => actorRoles.includes(r)) ?? null;
  const isCapitania = actorRole === 'capitania';
  const isVice = actorRole === 'vice-capitania';
  if (role === 'capitania' || role === 'vice-capitania' || role === 'orientador') {
    return isCapitania;
  }
  if (role === 'lider_subsistema') {
    return isCapitania || isVice || actorRole === 'gerente';
  }
  return isCapitania || isVice;
}

/** Cargos que a tela pode oferecer a este ator (aprovação e formulário). */
export function grantableRoles(
  actorRoles: RoleSlug[], allRoles: RoleSlug[],
): RoleSlug[] {
  return allRoles.filter((role) => canGrantRole(actorRoles, role));
}

function governanceCounts(
  members: GovernanceMember[], managerRoles: RoleSlug[],
): { managers: number; administradores: number; capitanias: number; vices: number } {
  const managers = new Set(managerRoles);
  const active = members.filter((m) => m.status === 'ativo');
  const singleOf = (m: GovernanceMember) =>
    ROLE_HIERARCHY.find((r) => m.roles.includes(r)) ?? null;
  return {
    managers: active.filter((m) => {
      const role = singleOf(m);
      return role !== null && managers.has(role);
    }).length,
    administradores: active.filter(
      (m) => m.is_system_admin && singleOf(m) !== 'trainee').length,
    capitanias: active.filter((m) => singleOf(m) === 'capitania').length,
    vices: active.filter((m) => singleOf(m) === 'vice-capitania').length,
  };
}

const GRANT_REFUSALS: Partial<Record<RoleSlug, string>> = {
  capitania: 'Cargo Capitania só pode ser concedido ou removido pela Capitania ativa.',
  'vice-capitania': 'Cargo Vice-capitania só pode ser concedido ou removido pela Capitania ativa.',
  orientador: 'Cargo Orientador só pode ser concedido ou removido pela Capitania ativa.',
  gerente: 'Cargo Gerente só pode ser concedido ou removido por Capitania ou Vice-capitania ativa.',
  lider_subsistema: 'Cargo Líder só pode ser concedido ou removido por Capitania, Vice-capitania ou Gerente do subsistema.',
  membro: 'Cargo Membro só pode ser concedido ou removido por Capitania ou Vice-capitania ativa.',
  trainee: 'Cargo Trainee só pode ser concedido ou removido por Capitania ou Vice-capitania ativa.',
};

/** Valida cargos + situação juntos, antes de qualquer escrita. members é
 *  o estado atual de todos; o alvo entra com nextRoles/nextStatus no
 *  estado resultante. Devolve a mensagem de recusa ou null. */
export function validateRoleGovernance(input: {
  actorId: string | null;
  actorRoles: RoleSlug[];
  memberId: string;
  currentRoles: RoleSlug[];
  nextRoles: RoleSlug[];
  nextStatus: Member['status'];
  members: GovernanceMember[];
  managerRoles: RoleSlug[];
  /** Subsistemas do ator e do alvo (regra do Gerente concedendo Líder
   *  e proteção do último gerente por subsistema). Opcionais: sem eles
   *  o espelho não recusa por subsistema e o servidor decide. */
  actorSubsystemIds?: string[];
  memberSubsystemIds?: string[];
  nextSubsystemIds?: string[];
  /** Administrador do sistema (selo técnico, 0037): edita o próprio
   *  cargo e outros diretamente, sem autoridade por cargo e sem trava
   *  de autoelevação. Últimos protegidos e ativo com cargo continuam. */
  actorIsSystemAdmin?: boolean;
}): string | null {
  if (input.nextRoles.length > 1) {
    return 'Cada pessoa tem apenas um cargo. Selecione um cargo só.';
  }
  const diff = diffAssignment(input.currentRoles, input.nextRoles);
  if (!input.actorIsSystemAdmin
    && input.actorId && input.actorId === input.memberId && diff.added.length) {
    return 'Você não pode adicionar cargos a si mesmo. Peça a Capitania ou à Vice-capitania.';
  }
  const changed = [...diff.added, ...diff.removed];
  const actorRole = ROLE_HIERARCHY.find(
    (r) => input.actorRoles.includes(r)) ?? null;
  const actorIsCommand = actorRole === 'capitania'
    || actorRole === 'vice-capitania';
  const currentSingle = ROLE_HIERARCHY.find(
    (r) => input.currentRoles.includes(r)) ?? null;
  const nextSingle = input.nextRoles[0] ?? null;
  // Gerente sem comando só troca o cargo entre Líder e Membro ou
  // Trainee, de outra pessoa, do subsistema dele: cargo único, então
  // promover a Líder remove o cargo anterior na mesma troca.
  const gerenteLiderSwap = actorRole === 'gerente'
    && ((nextSingle === 'lider_subsistema'
      && (currentSingle === 'membro' || currentSingle === 'trainee'
        || currentSingle === null))
      || (currentSingle === 'lider_subsistema'
        && (nextSingle === 'membro' || nextSingle === 'trainee')));
  if (changed.length && !actorIsCommand && !input.actorIsSystemAdmin) {
    if (!gerenteLiderSwap) {
      const first = changed.find((r) => !canGrantRole(input.actorRoles, r))
        ?? changed[0];
      return GRANT_REFUSALS[first]
        ?? 'Sem permissão para alterar cargos. Aprovação e concessão de cargo são de Capitania e Vice-capitania.';
    }
    if (input.actorId && input.actorId === input.memberId) {
      return 'Você não pode alterar o próprio cargo de Líder. Peça a Capitania ou à Vice-capitania.';
    }
    if (input.actorSubsystemIds && input.memberSubsystemIds
      && !input.memberSubsystemIds.some(
        (id) => input.actorSubsystemIds!.includes(id))) {
      return 'Gerente só concede ou remove Líder dentro do próprio subsistema.';
    }
  }
  for (const role of changed) {
    if (gerenteLiderSwap && !actorIsCommand) continue;
    if (!input.actorIsSystemAdmin && !canGrantRole(input.actorRoles, role)) {
      return GRANT_REFUSALS[role]
        ?? 'Sem permissão para conceder ou remover este cargo.';
    }
  }
  if (input.nextStatus === 'ativo' && input.nextRoles.length === 0) {
    return 'Membro ativo precisa de um cargo. Selecione o cargo ou arquive o cadastro.';
  }
  const target = input.members.find((m) => m.id === input.memberId);
  // Selo cai ao virar trainee ou arquivar: o estado resultante já entra
  // sem selo para a trava do último administrador enxergar a queda.
  const sealFalls = Boolean(target?.is_system_admin)
    && (nextSingle === 'trainee' || input.nextStatus !== 'ativo');
  const before = governanceCounts(input.members, input.managerRoles);
  const resulting = input.members.map((m) => (m.id === input.memberId
    ? {
      ...m,
      roles: input.nextRoles,
      status: input.nextStatus,
      is_system_admin: sealFalls ? false : m.is_system_admin,
      subsystem_ids: input.nextSubsystemIds ?? m.subsystem_ids,
    }
    : m));
  // Alvo fora da lista (cadastro novo no demo): entra no estado resultante.
  if (!target) {
    resulting.push({
      id: input.memberId, status: input.nextStatus, roles: input.nextRoles,
      subsystem_ids: input.nextSubsystemIds,
    });
  }
  const after = governanceCounts(resulting, input.managerRoles);
  if (before.capitanias > 0 && after.capitanias === 0) {
    return 'A equipe ficaria sem capitania ativa. Atribua o cargo Capitania a outra pessoa ativa antes.';
  }
  if (before.vices > 0 && after.vices === 0) {
    return 'A equipe ficaria sem vice-capitania ativa. Atribua o cargo Vice-capitania a outra pessoa ativa antes.';
  }
  if (before.managers > 0 && after.managers === 0) {
    return 'A equipe ficaria sem ninguém com permissão de aprovar cadastros e gerenciar membros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes.';
  }
  if (before.administradores > 0 && after.administradores === 0) {
    return 'A equipe ficaria sem administrador ativo (selo técnico). Aprove o selo de outra pessoa ativa antes.';
  }
  // Último gerente de subsistema que já teve um (só com vínculos no input).
  if (target?.status === 'ativo' && currentSingle === 'gerente'
    && target.subsystem_ids?.length) {
    const nextSubs = input.nextSubsystemIds ?? target.subsystem_ids;
    const staysGerente = input.nextStatus === 'ativo'
      && input.nextRoles.includes('gerente');
    for (const subId of target.subsystem_ids) {
      if (staysGerente && nextSubs.includes(subId)) continue;
      const other = resulting.some((m) => m.id !== input.memberId
        && m.status === 'ativo'
        && ROLE_HIERARCHY.find((r) => m.roles.includes(r)) === 'gerente'
        && (m.subsystem_ids ?? []).includes(subId));
      if (!other) {
        return 'Um subsistema ativo ficaria sem gerente. Nomeie o próximo gerente do subsistema antes de tirar o atual.';
      }
    }
  }
  // Último líder de núcleo que já teve um: arquivar ou virar trainee
  // não pode deixar núcleo sem líder (troca de liderança é pela RPC de
  // núcleo, nomeando o próximo antes).
  if (target?.status === 'ativo' && target.nucleo_leader_ids?.length
    && (input.nextStatus !== 'ativo' || nextSingle === 'trainee')) {
    for (const nucleoId of target.nucleo_leader_ids) {
      const other = resulting.some((m) => m.id !== input.memberId
        && m.status === 'ativo'
        && (m.nucleo_leader_ids ?? []).includes(nucleoId));
      if (!other) {
        return 'Um núcleo de Gestão ficaria sem líder. Nomeie o próximo líder do núcleo antes.';
      }
    }
  }
  return null;
}

/** Arquivar/desativar: mesmas travas de últimos protegidos, sem mexer
 *  em cargo. Vale para auto-desativação e arquivamento por terceiro. */
export function validateMemberArchive(input: {
  memberId: string;
  members: GovernanceMember[];
  managerRoles: RoleSlug[];
}): string | null {
  const member = input.members.find((m) => m.id === input.memberId);
  if (!member || member.status !== 'ativo') return null;
  return validateRoleGovernance({
    actorId: null,
    actorRoles: member.roles,
    memberId: input.memberId,
    currentRoles: member.roles,
    nextRoles: member.roles,
    nextStatus: 'arquivado',
    members: input.members,
    managerRoles: input.managerRoles,
    memberSubsystemIds: member.subsystem_ids,
    nextSubsystemIds: member.subsystem_ids,
  });
}

/** RPC de governança ausente = migration ainda não aplicada (0029 ou
 *  0033/0034 da hierarquia). Sem fallback inseguro: o cliente recusa e
 *  declara, nunca volta a gravar direto. */
export function isMissingGovernanceRpc(
  error: { code?: string; message?: string },
): boolean {
  const message = (error.message ?? '').toLowerCase();
  return error.code === 'PGRST202'
    || message.includes('assign_member_roles_subsystems')
    || message.includes('set_current_season')
    || message.includes('grant_system_admin')
    || message.includes('revoke_system_admin')
    || message.includes('set_member_pilot')
    || message.includes('set_nucleo_member')
    || message.includes('request_role_change')
    || message.includes('decide_role_change_request')
    || message.includes('cancel_role_change_request')
    || message.includes('role_change_requests')
    || message.includes('schema cache');
}

export const MISSING_HIERARQUIA_MESSAGE =
  'Alteração indisponível: faltam aplicar as migrations 0033 e 0034 (hierarquia H1+H2) no Supabase. Nada foi gravado.';

export const MISSING_0037_MESSAGE =
  'Solicitação de cargo indisponível: falta aplicar a migration 0037_solicitacoes_cargo.sql no Supabase. Nada foi gravado.';

export const MISSING_0029_MESSAGE =
  'Alteração indisponível: falta aplicar a migration 0029_cargos_ultimo_gestor.sql no Supabase. Nada foi gravado.';

/** Erro cru do banco nunca vai para a tela neste fluxo: RLS vira recusa
 *  compreensível em português, sem expor nome de tabela nem política.
 *  Mensagem que já vem em português das nossas RPCs passa; inglês cru
 *  vira texto genérico traduzido, nunca a frase original. */
export function friendlyMemberSaveError(message: string): string {
  const raw = message ?? '';
  if (/row-level security|violates.*policy|permission denied/i.test(raw)) {
    return 'Sem permissão para salvar esta parte do cadastro. Confira seu cargo ou peça a quem gerencia membros.';
  }
  if (/duplicate key|already exists|unique constraint/i.test(raw)) {
    return 'Este registro já existe. Recarregue a página e confira o cadastro.';
  }
  if (/rate limit|too many requests/i.test(raw)) {
    return 'Muitas tentativas em pouco tempo. Aguarde um pouco e tente de novo.';
  }
  if (/failed to fetch|network|load failed|timeout/i.test(raw)) {
    return 'Falha de conexão ao salvar. Confira a internet e tente de novo.';
  }
  if (/jwt|session.*expired|not authenticated|invalid.*token/i.test(raw)) {
    return 'Sua sessão expirou. Entre de novo e repita o salvamento.';
  }
  if (/invalid input syntax|invalid.*uuid|date\/time field value/i.test(raw)) {
    return 'Algum campo está em formato inválido. Confira as datas e tente de novo.';
  }
  if (/check constraint|violates.*constraint|not-null|null value/i.test(raw)) {
    return 'Algum campo obrigatório ficou vazio ou fora do formato aceito. Confira e tente de novo.';
  }
  if (/foreign key/i.test(raw)) {
    return 'Um vínculo deste cadastro não existe mais. Recarregue a página e confira.';
  }
  if (/value too long/i.test(raw)) {
    return 'Algum texto passou do tamanho aceito. Encurte e tente de novo.';
  }
  // Já em português (mensagem das nossas RPCs): mantém. Sem marca de
  // português, não arrisca inglês cru nem nome de tabela na tela.
  if (/[ãçéêáíóúàõ]/i.test(raw)
    || /\b(não|você|membro|cargo|permissão|equipe|cadastro|salvar)\b/i.test(raw)) {
    return raw;
  }
  return 'Não foi possível salvar agora. Tente de novo; se continuar, avise a Capitania.';
}

// ---------------------------------------------------------------------------
// Formulário da ficha (F1+F2, 2026-12-25): ordem das etapas, valores,
// patches com null explícito, proteção de categoria não carregada e
// validação por campo. Lógica pura, testada por
// scripts/test-ficha-formulario.mjs; a UI fica em
// components/modules/membros.tsx (MemberFormModal).
// ---------------------------------------------------------------------------

/** Ordem nova: primeiro o que a pessoa sabe de cabeça; documentos,
 *  saúde e emergência depois, com opcional sinalizado. Índices são
 *  contrato com o perfil (initialStep): 0 Você, 1 Documentos,
 *  2 Saúde, 3 Emergência, 4 Equipe, 5 Revisão. */
export const MEMBER_FORM_STEPS = [
  'Você', 'Documentos', 'Saúde', 'Emergência', 'Equipe', 'Revisão',
] as const;

export interface MemberFormValues {
  full_name: string; display_name: string; photo_url: string;
  auth_email: string; rg: string; rg_issuer: string; rg_uf: string; cpf: string;
  /** 'novo' | 'antigo' | '' (0032). Opcional no tipo para não quebrar
   *  quem monta os valores sem a caixa do modelo novo; a UI da ficha
   *  preenche a partir de inferIdentityModel e grava em
   *  member_personal_data.identity_model. */
  identity_model?: string;
  phone: string; contact_email: string; birth_date: string;
  blood_type: string; allergy_status: string; allergy_description: string;
  emergency_name: string; emergency_phone: string; emergency_relationship: string;
  roles: RoleSlug[]; subsystem_ids: string[]; primary_subsystem_id: string;
  /** Núcleo principal de Gestão selecionado na etapa Equipe. Opcional
   *  no tipo para não quebrar quem monta valores sem o campo; a ficha
   *  sempre preenche a partir do vínculo principal atual. */
  primary_nucleo_id?: string;
  entry_date: string; entry_season_id: string; situation: string;
  course: string; skills: string;
}

export type MemberFormField = keyof MemberFormValues;

/** Blocos de gravação por etapa. Telefone é dado pessoal (categoria),
 *  mesmo morando na etapa Você; curso, competências, foto e nome de
 *  exibição são institucionais e não dependem da permissão de dados
 *  pessoais. */
export const INSTITUTIONAL_FORM_FIELDS: MemberFormField[] = [
  'full_name', 'display_name', 'photo_url', 'course', 'skills',
];
export const PERSONAL_FORM_FIELDS: MemberFormField[] = [
  'phone', 'cpf', 'rg', 'rg_issuer', 'rg_uf', 'identity_model',
  'birth_date', 'contact_email',
];
export const HEALTH_FORM_FIELDS: MemberFormField[] = [
  'blood_type', 'allergy_status', 'allergy_description',
];
export const EMERGENCY_FORM_FIELDS: MemberFormField[] = [
  'emergency_name', 'emergency_phone', 'emergency_relationship',
];
export const TEAM_FORM_FIELDS: MemberFormField[] = [
  'roles', 'subsystem_ids', 'primary_subsystem_id', 'primary_nucleo_id',
  'entry_date', 'entry_season_id', 'situation',
];

function normalizedFormValue(
  values: MemberFormValues, field: MemberFormField,
): string {
  const value = values[field] ?? '';
  if (Array.isArray(value)) return [...value].sort().join('|');
  if (field === 'skills') {
    return value.split(',').map((x) => x.trim()).filter(Boolean).join('|');
  }
  if (field === 'cpf') return normalizeCpf(value);
  if (field === 'phone' || field === 'emergency_phone') {
    return normalizePhoneBR(value) ?? value.replace(/\D/g, '');
  }
  return value.trim();
}

/** Campos que mudaram entre dois retratos do formulário (abertura,
 *  último salvamento ou revisão). Comparação normalizada: máscara de
 *  CPF/telefone e ordem de cargos não contam como mudança. */
export function changedFormFields(
  before: MemberFormValues,
  after: MemberFormValues,
  fields?: MemberFormField[],
): MemberFormField[] {
  const keys = fields ?? (Object.keys(after) as MemberFormField[]);
  return keys.filter(
    (field) => normalizedFormValue(before, field)
      !== normalizedFormValue(after, field));
}

/**
 * Patch institucional com null explícito: limpar nome de exibição,
 * foto, curso grava null (a store só remove undefined; null chega ao
 * banco e limpa de verdade). Competências vazias gravam [].
 * lib/types.ts declara esses campos como string opcional, sem null;
 * o patch sai como Record e o cast mínimo fica na chamada, porque a
 * coluna é anulável e updateRecord aceita patch genérico.
 */
export function buildInstitutionalMemberPatch(
  values: MemberFormValues,
): Record<string, unknown> {
  return {
    full_name: values.full_name.trim(),
    display_name: values.display_name.trim() || null,
    photo_url: values.photo_url || null,
    // Curso canonizado para o nome exato da lista quando reconhece;
    // texto fora da lista só chega aqui sem cobrança (legado), e a
    // validação de obrigatoriedade é quem barra quem é cobrado.
    course: normalizeCourse(values.course)
      ?? (values.course.trim() || null),
    skills: values.skills.split(',').map((x) => x.trim()).filter(Boolean),
  };
}

/** Parte institucional da etapa Equipe (só members.manage): limpar
 *  data ou temporada de ingresso grava null explícito. Separado do
 *  patch da etapa Você para situação nunca gravar antes da validação
 *  de governança de cargos. */
export function buildTeamMemberPatch(
  values: MemberFormValues,
): Record<string, unknown> {
  return {
    entry_date: values.entry_date || null,
    entry_season_id: values.entry_season_id || null,
    status: values.situation,
  };
}

/**
 * Proteção de categoria (F1): categoria sensível só é gravada se a
 * pessoa editou campo dela nesta sessão (mudou em relação ao retrato
 * de abertura ou do último salvamento). Abrir a edição de terceiro
 * sem carregar a categoria deixa os campos vazios; salvar sem tocar
 * neles NÃO grava nada, então nada é apagado em silêncio.
 */
export function shouldSaveCategory(input: {
  canEdit: boolean;
  changedFields: MemberFormField[];
}): boolean {
  return input.canEdit && input.changedFields.length > 0;
}

/**
 * Quais campos da categoria entram no patch. Categoria carregada na
 * abertura: todos, com null explícito no que foi apagado. Não
 * carregada: só os campos editados, para um telefone novo não apagar
 * CPF/RG que a tela nunca mostrou.
 */
export function categoryPatchFields(input: {
  loaded: boolean;
  changedFields: MemberFormField[];
  allFields: MemberFormField[];
}): MemberFormField[] {
  return input.loaded ? input.allFields : input.changedFields;
}

export type EmergencySaveAction = 'skip' | 'remove' | 'upsert';

/**
 * Emergência: apagar os três campos de um contato principal que a
 * tela carregou remove o registro de verdade (nunca mantém número
 * velho em silêncio). Sem contato carregado e campos vazios, nada
 * acontece: apagar o que nunca foi exibido não remove contato
 * adicional nem principal não carregado. Contatos adicionais são
 * gerenciados na aba Emergência do perfil.
 */
export function emergencySaveAction(input: {
  canEdit: boolean;
  loadedExisting: boolean;
  changed: boolean;
  allEmpty: boolean;
}): EmergencySaveAction {
  if (!input.canEdit || !input.changed) return 'skip';
  if (input.allEmpty) return input.loadedExisting ? 'remove' : 'skip';
  return 'upsert';
}

/** Validação de um campo ao sair dele (onBlur) e ao avançar de etapa.
 *  Devolve a mensagem ou null. Formato errado é erro sempre; campo
 *  obrigatório vazio só é erro para quem é COBRADO daquela categoria
 *  (opts.require*, de memberFormRequirementCharges): editar terceiro
 *  sem permissão da categoria não é barrado pelo que não pode ver.
 *  Sem opts, mantém o comportamento anterior (opcional vazio válido),
 *  exceto curso/saúde preenchidos fora das listas novas. */
export function validateMemberFormField(
  field: MemberFormField,
  values: MemberFormValues,
  opts: {
    authEmailRequired?: boolean;
    requireCourse?: boolean;
    requireDocuments?: boolean;
    requireHealth?: boolean;
  } = {},
): string | null {
  switch (field) {
    case 'full_name':
      return values.full_name.trim() ? null : 'Nome completo é obrigatório.';
    case 'auth_email':
      if (!values.auth_email.trim()) {
        return opts.authEmailRequired
          ? 'E-mail de login válido é obrigatório.' : null;
      }
      return isValidEmail(values.auth_email)
        ? null : 'E-mail de login inválido.';
    case 'course':
      // Sem cobrança, nem o texto livre legado vira erro neste campo.
      return opts.requireCourse
        ? validateCourse(values.course, { required: true })
        : null;
    case 'identity_model':
      return !values.identity_model
        || ['novo', 'antigo'].includes(values.identity_model)
        ? null : 'Modelo de identidade inválido.';
    case 'cpf':
      if (!values.cpf) {
        return opts.requireDocuments ? 'CPF é obrigatório.' : null;
      }
      return isValidCpf(values.cpf)
        ? null : 'CPF inválido: confira os dígitos verificadores.';
    case 'rg':
      // Modelo novo: RG espelha o CPF, quem carrega o erro é o CPF.
      if (values.identity_model === 'novo') return null;
      return values.rg.trim() || !opts.requireDocuments
        ? null : 'RG é obrigatório.';
    case 'rg_issuer':
      return values.rg_issuer.trim() || !opts.requireDocuments
        ? null : 'Órgão emissor é obrigatório.';
    case 'rg_uf':
      if (!values.rg_uf) {
        return opts.requireDocuments
          ? 'UF do documento é obrigatória.' : null;
      }
      return /^[A-Za-z]{2}$/.test(values.rg_uf)
        ? null : 'UF com 2 letras (ex.: BA).';
    case 'birth_date':
      if (!values.birth_date) {
        return opts.requireDocuments
          ? 'Data de nascimento é obrigatória.' : null;
      }
      return validateBirthDate(values.birth_date);
    case 'phone':
      return !values.phone || isValidPhoneBR(values.phone)
        ? null : 'Telefone inválido: DDD + número (celular com 9).';
    case 'contact_email':
      if (!values.contact_email) {
        return opts.requireDocuments
          ? 'E-mail de contato é obrigatório.' : null;
      }
      return isValidEmail(values.contact_email)
        ? null : 'E-mail de contato inválido.';
    case 'blood_type':
      if (opts.requireHealth) {
        return validateRequiredHealth(values).blood_type ?? null;
      }
      return !values.blood_type
        || BLOOD_TYPES.some((b) => b.value === values.blood_type)
        ? null : 'Tipo sanguíneo inválido.';
    case 'allergy_status':
      if (opts.requireHealth) {
        return validateRequiredHealth(values).allergy_status ?? null;
      }
      return !values.allergy_status
        || ALLERGY_STATUSES.some((a) => a.value === values.allergy_status)
        ? null : 'Estado de alergias inválido.';
    case 'emergency_phone':
      return !values.emergency_phone || isValidPhoneBR(values.emergency_phone)
        ? null : 'Telefone de emergência inválido.';
    case 'allergy_description':
      return values.allergy_status !== 'possui'
        || values.allergy_description.trim()
        ? null : 'Descreva as alergias.';
    default:
      return null;
  }
}
