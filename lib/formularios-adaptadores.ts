// Adaptadores puros entre a estrutura canônica e a visão da interface.
// Extraídos sem alterar normalização, escrita ou regras de negócio.
import {
  FORM_STATUS_LABEL, FORM_TEMPLATE_STATUS_LABEL, QUESTION_TYPE_LABEL, activeQuestions,
  answerText, defaultAudienceGroup, formProgress, isAnswerable, missingMembers, newQuestion,
  normalizeActionLink, normalizeAudience, normalizeAudienceGroup, normalizeCollaborator,
  normalizeProgressEvent, normalizeQuestionBankItem, normalizeQuizKey, normalizeQuizScore,
  normalizeSlotClaim, normalizeTemplateAudienceGroups, pathQuestions, retentionLabelForm,
  validateAnswers, validateQuestions, type DynamicOptions, type FormAnswers,
  type FormAnswerValue, type FormAudienceGroup, type FormAudienceOrigin,
  type FormAudienceRow, type FormBranchAction, type FormBranchRule, type FormDraft,
  type FormDynamicSource, type FormMark, type FormActionLink, type FormCollaborator,
  type FormProgressEvent, type FormQuestion, type FormQuestionBankItem,
  type FormQuestionType, type FormQuizKey, type FormQuizRelease, type FormQuizScore,
  type FormResponseRow, type FormSlotClaim, type FormStatus, type FormSurvey,
  type FormTemplate, type FormTemplateAudienceGroup, type FormTemplateStatus,
  type FormulariosState,
} from './formularios';

type Row = Record<string, unknown>;

export const asRow = (value: unknown): Row =>
  (value && typeof value === 'object' ? value as Row : {});
export const str = (row: Row, ...keys: string[]): string => {
  for (const key of keys) {
    if (typeof row[key] === 'string' && row[key]) return row[key] as string;
  }
  return '';
};
export const strOrNull = (row: Row, ...keys: string[]): string | null =>
  str(row, ...keys) || null;
const bool = (row: Row, ...keys: string[]): boolean =>
  keys.some((key) => row[key] === true);
export const numOrNull = (row: Row, ...keys: string[]): number | null => {
  for (const key of keys) {
    if (typeof row[key] === 'number') return row[key] as number;
    if (typeof row[key] === 'string' && row[key] !== ''
      && !Number.isNaN(Number(row[key]))) return Number(row[key]);
  }
  return null;
};
export const arr = (value: unknown): unknown[] =>
  (Array.isArray(value) ? value : []);

export const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Chave de pergunta no padrão da lib: minúsculas, números e
 *  sublinhado, sem hífen. */
export const newQuestionKey = () =>
  `pergunta_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
    .slice(0, 40);



export function normalizeSearchText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim();
}
export const matches = (haystack: string, query: string) =>
  !normalizeSearchText(query)
  || normalizeSearchText(haystack).includes(normalizeSearchText(query));





export const MISSING_FORMULARIOS =
  'Formulários e pesquisas indisponível neste ambiente: falta '
  + 'aplicar as migrations de formulários e pesquisas (0085, '
  + '0087, 0088, 0089, 0090, 0091, 0092 e 0094) no Supabase '
  + 'antes do '
  + 'deploy deste '
  + 'código. '
  + 'Nada foi gravado nem fingido como lista vazia.';

/** Migration de formulários ausente: declarado, nunca fingido. Só
 *  tabela ou função form_* que não existe prova ausência; erro de
 *  permissão ou de regra aparece como ele é. */
export function isMissingFormularios(error: {
  code?: string; message?: string;
}): boolean {
  const message = error.message ?? '';
  if (error.code === '42P01' || error.code === '42883'
    || error.code === 'PGRST202' || error.code === 'PGRST205') {
    return /form_/i.test(message) || error.code !== '42P01';
  }
  if (/(relation|function) .*form_[a-z_]+.* does not exist/i
    .test(message)) return true;
  return /could not find the (table|function) .*form_[a-z_]+/i
    .test(message);
}

// ---- perguntas -------------------------------------------------------------

export interface QView {
  id: string;
  key: string;
  label: string;
  description: string;
  type: FormQuestionType;
  required: boolean;
  options: string[];
  scaleMin: number;
  scaleMax: number;
  scaleMinLabel: string;
  scaleMaxLabel: string;
  minValue: number | null;
  maxValue: number | null;
  allowOther: boolean;
  minSelections: number | null;
  maxSelections: number | null;
  maxChars: number | null;
  numberKind: 'inteiro' | 'decimal';
  rows: string[];
  columns: string[];
  dynamicSource: FormDynamicSource | null;
  branchRules: FormBranchRule[];
  slotLimits: Record<string, number>;
  imagePath: string;
  imageAlt: string;
  archived: boolean;
  addedAfterOpen: boolean;
  raw: FormQuestion;
}

export function qView(question: FormQuestion, index: number): QView {
  const row = asRow(question);
  return {
    id: str(row, 'id', 'key') || `pergunta-${index + 1}`,
    key: str(row, 'key') || `pergunta_${index + 1}`,
    label: str(row, 'label', 'title', 'text', 'question'),
    description: str(row, 'description', 'help', 'hint'),
    type: (str(row, 'type', 'kind') || 'texto_curto') as FormQuestionType,
    required: bool(row, 'required', 'is_required'),
    options: arr(row.options).map((o) => String(
      typeof o === 'object' && o !== null
        ? str(asRow(o), 'label', 'value', 'text') : o)),
    scaleMin: numOrNull(row, 'scale_min', 'min_scale') ?? 1,
    scaleMax: numOrNull(row, 'scale_max', 'max_scale') ?? 5,
    scaleMinLabel: str(row, 'scale_min_label', 'min_label'),
    scaleMaxLabel: str(row, 'scale_max_label', 'max_label'),
    minValue: numOrNull(row, 'min_value', 'min'),
    maxValue: numOrNull(row, 'max_value', 'max'),
    allowOther: bool(row, 'allow_other'),
    minSelections: numOrNull(row, 'min_selections'),
    maxSelections: numOrNull(row, 'max_selections'),
    maxChars: numOrNull(row, 'max_chars'),
    numberKind: row.number_kind === 'inteiro' ? 'inteiro' : 'decimal',
    rows: arr(row.rows).map((item) => String(item)),
    columns: arr(row.columns).map((item) => String(item)),
    dynamicSource: (['subsistema', 'nucleo', 'prototipo', 'pessoa']
      .includes(String(row.dynamic_source))
      ? row.dynamic_source : null) as FormDynamicSource | null,
    branchRules: arr(row.branch_rules).flatMap((item) => {
      const rule = asRow(item);
      const option = str(rule, 'option');
      const action = rule.action;
      if (!option || (action !== 'secao' && action !== 'pular'
        && action !== 'encerrar')) return [];
      return [{
        option, action: action as FormBranchAction,
        target: strOrNull(rule, 'target'),
      }];
    }),
    slotLimits: row.slot_limits && typeof row.slot_limits === 'object'
      && !Array.isArray(row.slot_limits)
      ? Object.fromEntries(Object.entries(
        row.slot_limits as Row).flatMap(([option, limit]) => {
        const value = typeof limit === 'number' ? limit : null;
        return value === null ? [] : [[option, value]];
      }))
      : {},
    imagePath: str(row, 'image_path'),
    imageAlt: str(row, 'image_alt'),
    archived: bool(row, 'archived', 'is_archived'),
    addedAfterOpen: bool(row, 'added_after_open', 'is_addition',
      'acrescimo'),
    raw: question,
  };
}

export function qRaw(view: QView): FormQuestion {
  return {
    id: view.id || view.key,
    key: view.key,
    label: view.label,
    help: view.description || undefined,
    type: view.type,
    required: view.required,
    options: view.options,
    scale_min: view.scaleMin,
    scale_max: view.scaleMax,
    scale_min_label: view.scaleMinLabel || null,
    scale_max_label: view.scaleMaxLabel || null,
    min: view.minValue,
    max: view.maxValue,
    allow_other: view.allowOther,
    min_selections: view.minSelections,
    max_selections: view.maxSelections,
    max_chars: view.maxChars,
    number_kind: view.numberKind,
    rows: view.rows,
    columns: view.columns,
    dynamic_source: view.dynamicSource,
    branch_rules: view.branchRules,
    slot_limits: view.slotLimits,
    image_path: view.imagePath || null,
    image_alt: view.imageAlt.trim() || null,
    archived: view.archived,
    added_after_open: view.addedAfterOpen,
  } as unknown as FormQuestion;
}

const qViews = (questions: unknown): QView[] =>
  arr(questions).map((q, i) => qView(q as FormQuestion, i));
export const qRaws = (views: QView[]): FormQuestion[] => views.map(qRaw);

/** M5: gabarito em edição, por chave de pergunta. Vive fora da
 *  pergunta: quem responde lê a pergunta, nunca isto. */
export interface QuizKeyEdit {
  answer: string | string[];
  points: number;
  explanation: string;
}
export type QuizKeysEdit = Record<string, QuizKeyEdit>;

export const quizKeysEditOf = (keys: FormQuizKey[]): QuizKeysEdit =>
  Object.fromEntries(keys.map((key) => [key.question_key, {
    answer: Array.isArray(key.answer) ? [...key.answer] : key.answer,
    points: key.points,
    explanation: key.explanation,
  }]));

export const QUIZ_RELEASES: FormQuizRelease[] = [
  'apos_fechamento', 'imediato', 'manual',
];

export const quizAcceptedText = (key: QuizKeyEdit): string =>
  (Array.isArray(key.answer) ? key.answer : [key.answer]).join('\n');

export const quizKeysPayload = (
  questions: QView[], edit: QuizKeysEdit,
): FormQuizKey[] => questions
  .filter((q) => !q.archived && edit[q.key])
  .map((q) => ({
    form_id: null,
    template_id: null,
    question_key: q.key,
    answer: edit[q.key].answer,
    points: edit[q.key].points,
    explanation: edit[q.key].explanation,
  }));

export const isSection = (q: QView) => /secao|section/.test(q.type);
export const isSupport = (q: QView) =>
  /apoio|support|informativo/.test(q.type);
export const isImageBlock = (q: QView) => q.type === 'imagem';
export const isAnswerableQ = (q: QView) =>
  !isSection(q) && !isSupport(q) && !isImageBlock(q);
export const hasOptions = (q: QView) =>
  q.type === 'escolha_unica' || q.type === 'lista_suspensa'
  || q.type === 'caixas_selecao' || q.type === 'ordenacao';
export const isMulti = (q: QView) => q.type === 'caixas_selecao';
export const isScale = (q: QView) => q.type === 'escala';
export const isMatrix = (q: QView) => q.type === 'matriz_escala';
export const isGrade = (q: QView) => q.type === 'grade';
export const isRanking = (q: QView) => q.type === 'ordenacao';
export const isYesNo = (q: QView) => q.type === 'sim_nao';
export const isAccept = (q: QView) => q.type === 'aceite';
export const isLongText = (q: QView) => q.type === 'texto_longo';
export const isNumber = (q: QView) => q.type === 'numero';
export const isDate = (q: QView) => q.type === 'data';
export const isTime = (q: QView) => q.type === 'hora';
export const isDateTime = (q: QView) => q.type === 'data_hora';
export const isDropdown = (q: QView) => q.type === 'lista_suspensa';
export const allowsOther = (q: QView) =>
  q.type === 'escolha_unica' || q.type === 'caixas_selecao';
export const allowsDynamic = (q: QView) => hasOptions(q);

/** Opções que quem responde vê: cadastro vivo quando a fonte é
 *  dinâmica, opções digitadas quando é manual. */
export function resolvedOptions(
  q: QView, dynamicOptions?: DynamicOptions,
): string[] {
  if (q.dynamicSource) {
    return [...new Set(
      (dynamicOptions?.[q.dynamicSource] ?? [])
        .map((item) => item.trim()).filter(Boolean))];
  }
  return q.options.filter((option) => option.trim());
}

export function activeQViews(questions: QView[]): QView[] {
  try {
    const active = activeQuestions(qRaws(questions));
    if (Array.isArray(active)) {
      const keys = new Set(active.map((q, i) => qView(q, i).key));
      return questions.filter((q) => keys.has(q.key));
    }
  } catch { /* filtro local abaixo */ }
  return questions.filter((q) => !q.archived);
}

export function makeQuestion(
  type: FormQuestionType, addedAfterOpen = false,
): QView {
  let raw: FormQuestion;
  try {
    raw = newQuestion(type);
  } catch {
    raw = { key: newQuestionKey(), type } as unknown as FormQuestion;
  }
  const view = qView(raw, 0);
  if (!view.key || view.key === 'pergunta_1') {
    view.key = newQuestionKey();
    view.id = uid('pergunta');
  }
  view.type = type;
  view.addedAfterOpen = addedAfterOpen;
  if (hasOptions(view) && view.options.length === 0) {
    view.options = ['Opção 1', 'Opção 2'];
  }
  if (isSection(view) && !view.label) view.label = 'Nova seção';
  if (isSupport(view) && !view.label) view.label = 'Texto de apoio';
  if (isImageBlock(view)) view.required = false;
  return view;
}

export const QUESTION_TYPES = Object.keys(
  QUESTION_TYPE_LABEL ?? {}) as FormQuestionType[];
export const defaultQuestionType = (): FormQuestionType =>
  QUESTION_TYPES.find((t) => /texto_curto|curto/.test(t))
  ?? QUESTION_TYPES.find((t) => !/secao|apoio/.test(t))
  ?? ('texto_curto' as FormQuestionType);
export const sectionType = (): FormQuestionType | null =>
  QUESTION_TYPES.find((t) => /secao|section/.test(t)) ?? null;
export const supportType = (): FormQuestionType | null =>
  QUESTION_TYPES.find((t) => /apoio|support/.test(t)) ?? null;
export const imageType = (): FormQuestionType | null =>
  QUESTION_TYPES.find((t) => t === 'imagem') ?? null;

function errorList(result: unknown): string[] {
  if (!result) return [];
  if (typeof result === 'string') return [result];
  if (Array.isArray(result)) {
    return result.map((item) => typeof item === 'string'
      ? item : str(asRow(item), 'message', 'error', 'label'))
      .filter(Boolean);
  }
  const row = asRow(result);
  if (Array.isArray(row.errors)) return errorList(row.errors);
  if (row.ok === false) {
    return [str(row, 'error', 'message') || 'Confira o preenchimento.'];
  }
  return [];
}

export function questionErrors(views: QView[]): string[] {
  const local: string[] = [];
  const answerable = views.filter(isAnswerableQ);
  if (!answerable.length) {
    local.push('O formulário precisa de pelo menos uma pergunta.');
  }
  views.forEach((q, i) => {
    if (!q.label.trim() && !isImageBlock(q)) {
      local.push(isSection(q)
        ? `A seção ${i + 1} está sem título.`
        : `A pergunta ${i + 1} está sem texto.`);
    }
    if (isImageBlock(q) && !q.imagePath) {
      local.push('O bloco de imagem está sem imagem. '
        + 'Anexe a imagem ou tire o bloco.');
    }
    if (hasOptions(q)
      && q.options.filter((o) => o.trim()).length < 2) {
      local.push(`"${q.label || `Pergunta ${i + 1}`}" precisa de `
        + 'pelo menos duas opções.');
    }
  });
  try {
    return [...new Set([...errorList(validateQuestions(qRaws(views))),
      ...local])];
  } catch {
    return local;
  }
}

export const isEmptyValue = (value: FormAnswerValue | undefined): boolean =>
  value === null || value === undefined || value === ''
  || (Array.isArray(value) && value.length === 0)
  || (typeof value === 'object'
    && (Object.keys(value).length === 0
      || Object.values(value).every(
        (entry) => Array.isArray(entry) && entry.length === 0)));

export function answerErrors(
  views: QView[], answers: FormAnswers,
  dynamicOptions?: DynamicOptions,
): string[] {
  const local: string[] = [];
  const onPath = new Set(pathQuestions(qRaws(views), answers)
    .map((item) => item.key));
  for (const q of activeQViews(views)
    .filter((item) => isAnswerable(qRaw(item))
      && onPath.has(item.key))) {
    const value = answers[q.key];
    if (q.required && isEmptyValue(value)) {
      local.push(`Responda "${q.label}".`);
    }
    if (isAccept(q) && q.required && value !== true) {
      local.push(`Confirme "${q.label}".`);
    }
    if (isNumber(q) && typeof value === 'number') {
      if (q.minValue !== null && value < q.minValue) {
        local.push(`"${q.label}" precisa ser pelo menos ${q.minValue}.`);
      }
      if (q.maxValue !== null && value > q.maxValue) {
        local.push(`"${q.label}" precisa ser no máximo ${q.maxValue}.`);
      }
    }
  }
  try {
    return [...new Set([...errorList(
      validateAnswers(qRaws(views), answers, dynamicOptions)),
      ...local])];
  } catch {
    return local;
  }
}

export function valueText(q: QView, value: FormAnswerValue | undefined): string {
  if (isEmptyValue(value)) return '';
  try {
    const text = answerText(qRaw(q), value as FormAnswerValue);
    if (typeof text === 'string' && text) return text;
  } catch { /* texto local abaixo */ }
  if (Array.isArray(value)) return value.join(', ');
  if (value === true) return isAccept(q) ? 'Confirmado' : 'Sim';
  if (value === false) return 'Não';
  return String(value);
}

// ---- formulário, modelo e linhas ------------------------------------------

export interface FormView {
  id: string;
  templateId: string | null;
  title: string;
  description: string;
  questions: QView[];
  status: FormStatus;
  anonymous: boolean;
  allowEdit: boolean;
  releaseSummary: boolean;
  retentionDays: number | null;
  responsibleId: string;
  deadlineAt: string | null;
  opensAt: string | null;
  openedAt: string | null;
  confirmationMessage: string;
  remind3d: boolean;
  remind1d: boolean;
  quizMode: boolean;
  quizRelease: FormQuizRelease;
  quizShuffleOptions: boolean;
  quizReleasedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  closedAt: string | null;
  lastRemindedAt: string | null;
  audienceDescription: string;
  isDemo: boolean;
  raw: FormSurvey;
}

function formView(form: FormSurvey): FormView {
  const row = asRow(form);
  return {
    id: str(row, 'id'),
    templateId: strOrNull(row, 'template_id'),
    title: str(row, 'title') || 'Formulário sem título',
    description: str(row, 'description'),
    questions: qViews(row.questions ?? row.questions_snapshot),
    status: (str(row, 'status') || 'rascunho') as FormStatus,
    anonymous: bool(row, 'anonymous', 'is_anonymous'),
    allowEdit: bool(row, 'allow_edit', 'allow_edit_response'),
    releaseSummary: bool(row, 'release_summary',
      'release_summary_after_close'),
    retentionDays: numOrNull(row, 'retention_days'),
    responsibleId: str(row, 'responsible_id'),
    deadlineAt: strOrNull(row, 'deadline_at', 'closes_at'),
    opensAt: strOrNull(row, 'opens_at'),
    openedAt: strOrNull(row, 'opened_at'),
    confirmationMessage: str(row, 'confirmation_message'),
    remind3d: bool(row, 'remind_3d'),
    remind1d: bool(row, 'remind_1d'),
    quizMode: bool(row, 'quiz_mode'),
    quizRelease: (row.quiz_release === 'imediato'
      || row.quiz_release === 'manual'
      ? row.quiz_release : 'apos_fechamento') as FormQuizRelease,
    quizShuffleOptions: bool(row, 'quiz_shuffle_options'),
    quizReleasedAt: strOrNull(row, 'quiz_released_at'),
    createdBy: strOrNull(row, 'created_by'),
    createdAt: str(row, 'created_at'),
    closedAt: strOrNull(row, 'closed_at'),
    lastRemindedAt: strOrNull(row, 'last_reminded_at'),
    audienceDescription: str(row, 'audience_description'),
    isDemo: bool(row, 'is_demo') || /\[DEMO\]/.test(str(row, 'title')),
    raw: form,
  };
}

export const isOpenStatus = (status: string) =>
  status === 'aberto' || status === 'aberta' || status === 'open';
export const isDraftStatus = (status: string) => status === 'rascunho';
export const isClosedStatus = (status: string) =>
  status === 'fechado' || status === 'encerrado' || status === 'closed';
export const isArchivedStatus = (status: string) =>
  status === 'arquivado' || status === 'archived';

function formAnswerable(form: FormView): boolean {
  if (!isOpenStatus(form.status)) return false;
  return !form.deadlineAt
    || new Date(form.deadlineAt).getTime() > Date.now();
}

export const formOverdue = (form: FormView) =>
  isOpenStatus(form.status) && Boolean(form.deadlineAt)
  && new Date(form.deadlineAt as string).getTime() <= Date.now();

export interface TemplateView {
  id: string;
  title: string;
  description: string;
  questions: QView[];
  status: FormTemplateStatus;
  anonymous: boolean;
  allowEdit: boolean;
  releaseSummary: boolean;
  retentionDays: number | null;
  confirmationMessage: string;
  remind3d: boolean;
  remind1d: boolean;
  quizMode: boolean;
  quizRelease: FormQuizRelease;
  quizShuffleOptions: boolean;
  audienceGroups: FormTemplateAudienceGroup[];
  isStarter: boolean;
  createdBy: string | null;
  createdAt: string;
  raw: FormTemplate;
}

export function templateView(template: FormTemplate): TemplateView {
  const row = asRow(template);
  return {
    id: str(row, 'id'),
    title: str(row, 'title') || 'Modelo sem título',
    description: str(row, 'description'),
    questions: qViews(row.questions),
    status: (str(row, 'status') || 'rascunho') as FormTemplateStatus,
    anonymous: bool(row, 'anonymous', 'is_anonymous'),
    allowEdit: bool(row, 'allow_edit', 'allow_edit_response'),
    releaseSummary: bool(row, 'release_summary',
      'release_summary_after_close'),
    retentionDays: numOrNull(row, 'retention_days'),
    confirmationMessage: str(row, 'confirmation_message'),
    remind3d: bool(row, 'remind_3d'),
    remind1d: bool(row, 'remind_1d'),
    quizMode: bool(row, 'quiz_mode'),
    quizRelease: (row.quiz_release === 'imediato'
      || row.quiz_release === 'manual'
      ? row.quiz_release : 'apos_fechamento') as FormQuizRelease,
    quizShuffleOptions: bool(row, 'quiz_shuffle_options'),
    audienceGroups: normalizeTemplateAudienceGroups(
      row.audience_groups),
    isStarter: bool(row, 'is_starter'),
    createdBy: strOrNull(row, 'created_by'),
    createdAt: str(row, 'created_at'),
    raw: template,
  };
}

export interface AudienceView {
  id: string; formId: string; memberId: string;
  lastRemindedOn: string | null;
  groupId: string | null;
  removedAt: string | null;
  removedBy: string | null;
  removedReason: string | null;
  extensionClosesAt: string | null;
  originLabel: string;
  origin: FormAudienceOrigin | null;
  addedReason: string;
  createdAt: string;
}
export interface ResponseView {
  id: string; formId: string; memberId: string | null;
  answers: FormAnswers; createdAt: string; updatedAt: string;
  crossSubsystem: string | null; crossNucleo: string | null;
  crossRole: string | null; crossSeason: string | null;
  crossGroup: string | null;
}
interface MarkView { formId: string; memberId: string; at: string }
interface DraftView {
  formId: string; memberId: string; answers: FormAnswers;
  updatedAt: string;
}
interface ClaimView {
  formId: string; questionKey: string; optionValue: string;
  memberId: string; status: 'confirmada' | 'espera';
  createdAt: string; promotedAt: string | null;
}
export const claimView = (row: FormSlotClaim): ClaimView => ({
  formId: row.form_id, questionKey: row.question_key,
  optionValue: row.option_value, memberId: row.member_id,
  status: row.status, createdAt: row.created_at,
  promotedAt: row.promoted_at,
});
export const claimRaw = (claim: ClaimView): FormSlotClaim => ({
  form_id: claim.formId, question_key: claim.questionKey,
  option_value: claim.optionValue, member_id: claim.memberId,
  status: claim.status, created_at: claim.createdAt,
  promoted_at: claim.promotedAt,
});

const audienceView = (row: FormAudienceRow): AudienceView => {
  const normalized = normalizeAudience(row);
  const r = asRow(row);
  return {
    id: str(r, 'id'), formId: normalized.form_id,
    memberId: normalized.member_id,
    lastRemindedOn: normalized.last_reminded_on,
    groupId: normalized.group_id ?? null,
    removedAt: normalized.removed_at ?? null,
    removedBy: normalized.removed_by ?? null,
    removedReason: normalized.removed_reason ?? null,
    extensionClosesAt: normalized.extension_closes_at ?? null,
    originLabel: normalized.origin_label ?? '',
    origin: normalized.origin ?? null,
    addedReason: normalized.added_reason ?? '',
    createdAt: normalized.created_at,
  };
};
export const audienceRaw = (row: AudienceView): FormAudienceRow => ({
  form_id: row.formId, member_id: row.memberId,
  added_reason: row.addedReason || null,
  last_reminded_on: row.lastRemindedOn,
  created_at: row.createdAt,
  group_id: row.groupId, removed_at: row.removedAt,
  removed_by: row.removedBy, removed_reason: row.removedReason,
  extension_closes_at: row.extensionClosesAt,
  origin_label: row.originLabel || null, origin: row.origin,
});
/** Formulário no contrato da lib, com os campos da tela por
 *  cima do original: formulário criado no demo nasce sem raw
 *  completo e a janela precisa de status e datas certos. */
export const surveyRaw = (form: FormView): FormSurvey => ({
  ...asRow(form.raw),
  id: form.id, template_id: form.templateId, title: form.title,
  description: form.description, questions: qRaws(form.questions),
  status: form.status, anonymous: form.anonymous,
  allow_edit: form.allowEdit, release_summary: form.releaseSummary,
  retention_days: form.retentionDays,
  responsible_id: form.responsibleId, deadline_at: form.deadlineAt,
  opens_at: form.opensAt, opened_at: form.openedAt,
  confirmation_message: form.confirmationMessage,
  remind_3d: form.remind3d, remind_1d: form.remind1d,
  quiz_mode: form.quizMode, quiz_release: form.quizRelease,
  quiz_shuffle_options: form.quizShuffleOptions,
  quiz_released_at: form.quizReleasedAt,
  created_by: form.createdBy,
  created_at: form.createdAt || new Date(0).toISOString(),
  closed_at: form.closedAt,
} as unknown as FormSurvey);
export const responseView = (row: FormResponseRow): ResponseView => {
  const r = asRow(row);
  return {
    id: str(r, 'id'), formId: str(r, 'form_id', 'survey_id'),
    memberId: strOrNull(r, 'member_id'),
    answers: (asRow(r.answers)) as FormAnswers,
    createdAt: str(r, 'submitted_at', 'created_at'),
    updatedAt: str(r, 'updated_at'),
    crossSubsystem: strOrNull(r, 'cross_subsystem'),
    crossNucleo: strOrNull(r, 'cross_nucleo'),
    crossRole: strOrNull(r, 'cross_role'),
    crossSeason: strOrNull(r, 'cross_season'),
    crossGroup: strOrNull(r, 'cross_group'),
  };
};
const markView = (row: FormMark): MarkView => {
  const r = asRow(row);
  return {
    formId: str(r, 'form_id', 'survey_id'),
    memberId: str(r, 'member_id'),
    at: str(r, 'responded_at', 'created_at'),
  };
};
const draftView = (row: FormDraft): DraftView => {
  const r = asRow(row);
  return {
    formId: str(r, 'form_id', 'survey_id'),
    memberId: str(r, 'member_id'),
    answers: asRow(r.answers) as FormAnswers,
    updatedAt: str(r, 'updated_at', 'created_at'),
  };
};

export interface StateView {
  templates: TemplateView[];
  forms: FormView[];
  audience: AudienceView[];
  groups: FormAudienceGroup[];
  responses: ResponseView[];
  marks: MarkView[];
  drafts: DraftView[];
  claims: ClaimView[];
  progressEvents: FormProgressEvent[];
  actionLinks: FormActionLink[];
  quizKeys: FormQuizKey[];
  collaborators: FormCollaborator[];
  questionBank: FormQuestionBankItem[];
  quizScores: FormQuizScore[];
}

export function stateView(state: FormulariosState): StateView {
  const row = asRow(state);
  const forms = arr(row.forms ?? row.surveys)
    .map((f) => formView(f as FormSurvey));
  const audience = arr(row.audience)
    .map((a) => audienceView(a as FormAudienceRow));
  const groups = arr(row.audience_groups)
    .map((g) => normalizeAudienceGroup(g))
    .filter((g) => g.id && g.form_id);
  // Linha sem grupo ganha o padrão do formulário; formulário
  // com público e nenhum grupo lido ganha o Público geral
  // virtual, para demo antigo e linha anterior à 0094 não
  // quebrarem a janela. No servidor o grupo padrão é real.
  for (const form of forms) {
    const own = groups.filter((g) => g.form_id === form.id);
    const rows = audience.filter((a) => a.formId === form.id);
    if (!own.length && rows.length) {
      const fallback = defaultAudienceGroup({
        id: form.id,
        created_at: form.createdAt || new Date(0).toISOString(),
      });
      groups.push(fallback);
      own.push(fallback);
    }
    const fallbackGroup = own.find(
      (g) => g.is_default && !g.removed_at) ?? own[0];
    for (const item of rows) {
      if (!item.groupId && fallbackGroup) {
        item.groupId = fallbackGroup.id;
      }
    }
  }
  return {
    templates: arr(row.templates)
      .map((t) => templateView(t as FormTemplate)),
    forms,
    audience,
    groups,
    responses: arr(row.responses)
      .map((r) => responseView(r as FormResponseRow)),
    marks: arr(row.marks ?? row.response_marks)
      .map((m) => markView(m as FormMark)),
    drafts: arr(row.drafts).map((d) => draftView(d as FormDraft)),
    claims: arr(row.slot_claims)
      .map((c) => claimView(normalizeSlotClaim(c))),
    progressEvents: arr(row.progress_events)
      .map((e) => normalizeProgressEvent(e)),
    actionLinks: arr(row.action_links)
      .map((link) => normalizeActionLink(link)),
    quizKeys: arr(row.quiz_keys).map(normalizeQuizKey),
    collaborators: arr(row.collaborators)
      .map(normalizeCollaborator),
    questionBank: arr(row.question_bank)
      .map(normalizeQuestionBankItem),
    quizScores: arr(row.quiz_scores).map(normalizeQuizScore),
  };
}

interface ProgressView {
  responded: number; total: number; released: number;
  waiting: number; removed: number; missing: number;
  percent: number; percentTotal: number;
}

export function progressOf(
  form: FormView, audience: AudienceView[], marks: MarkView[],
  responses: ResponseView[], groups: FormAudienceGroup[] = [],
): ProgressView {
  const result = formProgress(
    surveyRaw(form),
    audience.filter((a) => a.formId === form.id).map(audienceRaw),
    marks.filter((m) => m.formId === form.id)
      .map((m) => ({ form_id: m.formId, member_id: m.memberId,
        responded_at: m.at })),
    groups,
  );
  // Anônima: resposta sem vínculo pode ser a contagem maior
  // quando a marca de outra pessoa não veio para esta tela.
  const responded = form.anonymous
    ? Math.max(result.responded,
      responses.filter((r) => r.formId === form.id).length)
    : result.responded || new Set(responses
      .filter((r) => r.formId === form.id && r.memberId)
      .map((r) => r.memberId)).size;
  return {
    responded,
    total: result.total,
    released: result.released,
    waiting: result.waiting,
    removed: result.removed,
    missing: result.missing,
    percent: result.released
      ? Math.min(100, Math.round((responded / result.released) * 100))
      : 0,
    percentTotal: result.total
      ? Math.min(100, Math.round((responded / result.total) * 100))
      : 0,
  };
}

export function missingIdsOf(
  form: FormView, audience: AudienceView[], marks: MarkView[],
  groups: FormAudienceGroup[] = [],
): string[] {
  return missingMembers(
    surveyRaw(form),
    audience.filter((a) => a.formId === form.id).map(audienceRaw),
    marks.filter((m) => m.formId === form.id)
      .map((m) => ({ form_id: m.formId, member_id: m.memberId,
        responded_at: m.at })),
    groups,
  );
}

export const STATUS_TONE: Record<string, 'neutral' | 'yellow' | 'green' | 'red'> = {
  rascunho: 'neutral', aberto: 'yellow', aberta: 'yellow',
  fechado: 'green', encerrado: 'green', arquivado: 'neutral',
  ativo: 'green',
};

export const statusLabel = (status: string) =>
  (FORM_STATUS_LABEL as Record<string, string>)?.[status] ?? status;
export const templateStatusLabel = (status: string) =>
  (FORM_TEMPLATE_STATUS_LABEL as Record<string, string>)?.[status]
  ?? status;
export const typeLabel = (type: FormQuestionType) =>
  (QUESTION_TYPE_LABEL as Record<string, string>)?.[type] ?? type;

export function retentionText(days: number | null): string {
  try {
    const text = retentionLabelForm(days);
    if (typeof text === 'string' && text) return text;
  } catch { /* texto local */ }
  if (!days) return 'sem retenção declarada';
  if (days % 365 === 0) {
    const years = days / 365;
    return years === 1 ? 'guarda de 1 ano' : `guarda de ${years} anos`;
  }
  return `guarda de ${days} dias`;
}

export const ANON_NOTICE =
  'Resposta anônima: a resposta grava sem vínculo com a pessoa e '
  + 'a marca de já respondeu fica em registro separado. Mesmo '
  + 'assim, em grupo pequeno, horário e ordem podem sugerir quem '
  + 'respondeu. Não use pesquisa anônima para relato sensível de '
  + 'acolhimento: isso é o NAAB.';


export function serializeState(view: StateView): FormulariosState {
  const forms = view.forms.map((form) => ({
    ...asRow(form.raw),
    id: form.id, template_id: form.templateId, title: form.title,
    description: form.description, questions: qRaws(form.questions),
    status: form.status, anonymous: form.anonymous,
    allow_edit: form.allowEdit, release_summary: form.releaseSummary,
    retention_days: form.retentionDays,
    responsible_id: form.responsibleId, deadline_at: form.deadlineAt,
    opens_at: form.opensAt, opened_at: form.openedAt,
    confirmation_message: form.confirmationMessage,
    remind_3d: form.remind3d, remind_1d: form.remind1d,
    quiz_mode: form.quizMode, quiz_release: form.quizRelease,
    quiz_shuffle_options: form.quizShuffleOptions,
    quiz_released_at: form.quizReleasedAt,
    created_by: form.createdBy, created_at: form.createdAt,
    closed_at: form.closedAt, last_reminded_at: form.lastRemindedAt,
    audience_description: form.audienceDescription,
  }));
  return {
    templates: view.templates.map((template) => ({
      ...asRow(template.raw),
      id: template.id, title: template.title,
      description: template.description,
      questions: qRaws(template.questions), status: template.status,
      anonymous: template.anonymous, allow_edit: template.allowEdit,
      release_summary: template.releaseSummary,
      retention_days: template.retentionDays,
      confirmation_message: template.confirmationMessage,
      remind_3d: template.remind3d, remind_1d: template.remind1d,
      quiz_mode: template.quizMode,
      quiz_release: template.quizRelease,
      quiz_shuffle_options: template.quizShuffleOptions,
      audience_groups: template.audienceGroups,
      is_starter: template.isStarter, created_by: template.createdBy,
      created_at: template.createdAt,
    })),
    forms,
    surveys: forms,
    audience: view.audience.map(audienceRaw),
    audience_groups: view.groups,
    responses: view.responses.map((r) => ({
      id: r.id, form_id: r.formId, member_id: r.memberId,
      answers: r.answers, submitted_at: r.createdAt,
      updated_at: r.updatedAt,
      cross_subsystem: r.crossSubsystem,
      cross_nucleo: r.crossNucleo,
      cross_role: r.crossRole,
      cross_season: r.crossSeason,
      cross_group: r.crossGroup,
    })),
    marks: view.marks.map((m) => ({
      form_id: m.formId, member_id: m.memberId, responded_at: m.at,
    })),
    drafts: view.drafts.map((d) => ({
      form_id: d.formId, member_id: d.memberId, answers: d.answers,
      updated_at: d.updatedAt,
    })),
    slot_claims: view.claims.map(claimRaw),
    progress_events: view.progressEvents,
    action_links: view.actionLinks,
    quiz_keys: view.quizKeys,
    collaborators: view.collaborators,
    question_bank: view.questionBank,
    quiz_scores: view.quizScores,
  } as unknown as FormulariosState;
}
