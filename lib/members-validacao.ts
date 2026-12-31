// Validação de membro (OR7: separado de lib/members.ts): CPF,
// telefone, e-mail, curso, documentos, saúde e completude da ficha.

import { validateBirthDate } from './birthdays';
import { fmtMonthYearShort } from './format';
import { gestaoNucleoPendency, needsGestaoNucleo } from './hierarquia';
import { type AllergyStatus, type BloodType, type CompletenessStatus, type IdentityModel, type Member, type MemberCompleteness, type MemberHealthData, type MemberPersonalData, type NucleoMember, type Permission, type RoleSlug, type Season, type Subsystem } from './types';
import { canAccessCategory } from './members-diretorio';
import { MemberFormField, MemberFormValues } from './members-governanca';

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

const nameTokens = (value: string) => value
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** Nome completo só informa no card quando o nome de exibição não é
 *  formado por partes dele (apelido). "Marcelo Freitas" dentro de
 *  "Marcelo Luis Freitas Santos Junior" não ganha segunda linha. */
export function fullNameWorthShowing(member: Member): boolean {
  const shown = nameTokens(displayName(member));
  const full = new Set(nameTokens(member.full_name));
  if (!shown.length || !full.size) return false;
  return shown.some((token) => !full.has(token));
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
      return fmtMonthYearShort(d);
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
    /** Contato completo (nome, telefone e vínculo). Sem isto, conta
     *  qualquer contato, como antes da ficha parcial (0075). */
    emergencyComplete?: boolean;
  } = {},
): CompletenessDetail {
  const items: { done: boolean; field: string; category: string }[] = [
    { done: Boolean(personal?.phone), field: 'Telefone de contato', category: 'contato' },
    { done: context.emergencyComplete ?? emergencyCount > 0, field: 'Contato de emergência', category: 'contato de emergência' },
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
    // Núcleo de Gestão: só entra na conta de quem precisa
    // dele (Gestão sem ser Gerente, Capitania ou Vice-capitania) e só
    // quando quem chama informa os subsistemas. Sem contexto, nada é
    // fingido: a pendência aparece onde o contexto existe.
    ...(context.subsystems
      && needsGestaoNucleo(member.roles, member.subsystem_ids, context.subsystems)
      ? [{
        done: !gestaoNucleoPendency(
          member, context.subsystems, context.nucleoMembers),
        field: 'Núcleo de Gestão',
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
