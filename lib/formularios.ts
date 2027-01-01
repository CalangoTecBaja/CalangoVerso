// Formulários e pesquisas (revisão de 31/12/2026, ondas 1 a 3):
// lógica pura do hub. Modelo reutilizável, formulário aberto com
// público nominal congelado, resposta por pessoa e marca de quem
// já respondeu são coisas separadas. Na pesquisa anônima a
// resposta grava sem vínculo com a pessoa (member_id nulo) e a
// marca fica em registro próprio, sem ligação com a resposta:
// aqui isso aparece nos tipos FormResponseRow e FormMark.
// Fronteiras: formulário não gera termo nem coleta aceite com
// valor de assinatura (isso é Documentos e assinaturas), não é
// caixa de ideias (RIC), não substitui o NAAB e não coleta
// saúde, documento pessoal nem contato de emergência (isso é a
// ficha). CalangoGPT não lê resposta de formulário.

import {
  deadlineState, retentionLabel, resolveAudience, signatureSharesScope,
  type DeadlineState,
} from './assinaturas';

export { resolveAudience, signatureSharesScope };

export const FORMULARIOS_DEMO_KEY = 'calangoverso-formularios-demo-v1';

/** Resumo de pesquisa anônima só abre com este mínimo de respostas,
 *  para não expor grupo de duas ou três pessoas (decisão 2 da
 *  revisão). */
export const ANON_MIN_RESPONSES = 5;

export type FormQuestionType =
  | 'texto_curto' | 'texto_longo' | 'escolha_unica' | 'lista_suspensa'
  | 'caixas_selecao' | 'sim_nao' | 'escala' | 'numero' | 'data'
  | 'aceite' | 'secao' | 'texto_apoio';
export type FormStatus = 'rascunho' | 'aberto' | 'fechado' | 'arquivado';
export type FormTemplateStatus = 'rascunho' | 'ativo' | 'arquivado';

export interface FormQuestion {
  id: string;
  key: string;
  label: string;
  type: FormQuestionType;
  required: boolean;
  options?: string[];
  help?: string;
  /** Pergunta com resposta não é apagada ao editar formulário
   *  aberto: é arquivada e sai das respostas novas sem apagar as
   *  antigas. */
  archived?: boolean;
  added_after_open?: boolean;
  scale_min?: number;
  scale_max?: number;
  scale_min_label?: string;
  scale_max_label?: string;
  min?: number | null;
  max?: number | null;
}

export type FormAnswerValue = string | number | boolean | string[] | null;
export type FormAnswers = Record<string, FormAnswerValue>;

export interface FormTemplate {
  id: string;
  title: string;
  description: string;
  status: FormTemplateStatus;
  questions: FormQuestion[];
  anonymous: boolean;
  allow_edit: boolean;
  release_summary: boolean;
  retention_days: number | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FormSurvey {
  id: string;
  title: string;
  description: string;
  status: FormStatus;
  questions: FormQuestion[];
  anonymous: boolean;
  allow_edit: boolean;
  release_summary: boolean;
  retention_days: number | null;
  responsible_id: string;
  created_by: string | null;
  template_id: string | null;
  deadline_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface FormAudienceRow {
  form_id: string;
  member_id: string;
  added_reason: string | null;
  last_reminded_on: string | null;
  created_at: string;
}

export interface FormResponseRow {
  id: string;
  form_id: string;
  /** Nulo na pesquisa anônima: resposta sem vínculo com a pessoa. */
  member_id: string | null;
  answers: FormAnswers;
  submitted_at: string;
  updated_at: string;
}

export interface FormMark {
  form_id: string;
  member_id: string;
  responded_at: string;
}

export interface FormDraft {
  form_id: string;
  member_id: string;
  answers: FormAnswers;
  updated_at: string;
}

export interface FormulariosState {
  templates: FormTemplate[];
  forms: FormSurvey[];
  audience: FormAudienceRow[];
  responses: FormResponseRow[];
  marks: FormMark[];
  drafts: FormDraft[];
}

export const emptyFormulariosState = (): FormulariosState => ({
  templates: [], forms: [], audience: [], responses: [], marks: [],
  drafts: [],
});

export const FORM_QUESTION_TYPES: FormQuestionType[] = [
  'texto_curto', 'texto_longo', 'escolha_unica', 'lista_suspensa',
  'caixas_selecao', 'sim_nao', 'escala', 'numero', 'data', 'aceite',
  'secao', 'texto_apoio',
];

export const QUESTION_TYPE_LABEL: Record<FormQuestionType, string> = {
  texto_curto: 'Texto curto',
  texto_longo: 'Texto longo',
  escolha_unica: 'Escolha única',
  lista_suspensa: 'Lista suspensa',
  caixas_selecao: 'Caixas de seleção',
  sim_nao: 'Sim ou não',
  escala: 'Escala linear',
  numero: 'Número',
  data: 'Data',
  aceite: 'Aceite',
  secao: 'Seção',
  texto_apoio: 'Texto de apoio',
};

export const FORM_STATUS_LABEL: Record<FormStatus, string> = {
  rascunho: 'Rascunho', aberto: 'Aberto', fechado: 'Fechado',
  arquivado: 'Arquivado',
};

export const FORM_TEMPLATE_STATUS_LABEL: Record<FormTemplateStatus, string> = {
  rascunho: 'Rascunho', ativo: 'Ativo', arquivado: 'Arquivado',
};

/** Seção e texto de apoio organizam a leitura, não coletam
 *  resposta. Pergunta arquivada não entra em resposta nova. */
export function isAnswerable(question: FormQuestion): boolean {
  return !question.archived
    && question.type !== 'secao' && question.type !== 'texto_apoio';
}

export function activeQuestions(questions: FormQuestion[]): FormQuestion[] {
  return questions.filter((q) => !q.archived);
}

const CHOICE_TYPES: FormQuestionType[] = [
  'escolha_unica', 'lista_suspensa', 'caixas_selecao',
];
const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;

export const scaleMin = (q: FormQuestion): number =>
  typeof q.scale_min === 'number' && Number.isFinite(q.scale_min)
    ? q.scale_min : 1;
export const scaleMax = (q: FormQuestion): number =>
  typeof q.scale_max === 'number' && Number.isFinite(q.scale_max)
    ? q.scale_max : 5;

/**
 * Valida a definição das perguntas antes de abrir ou ativar:
 * rótulo, chave única no padrão da casa, pelo menos duas opções
 * sem repetição nos tipos de escolha, escala inteira crescente e
 * mínimo menor que o máximo no número. Precisa de pelo menos uma
 * pergunta respondível ativa.
 */
export function validateQuestions(questions: FormQuestion[]): string | null {
  const keys = new Set<string>();
  const ids = new Set<string>();
  let answerable = 0;
  for (const question of questions) {
    if (!question.label.trim()) {
      return question.type === 'secao'
        ? 'Toda seção precisa de título.'
        : 'Toda pergunta precisa de rótulo.';
    }
    if (!KEY_RE.test(question.key)) {
      return `Chave de pergunta inválida: ${question.key}. Use letras minúsculas, números e sublinhado.`;
    }
    if (keys.has(question.key)) {
      return `Pergunta repetida: ${question.label}.`;
    }
    keys.add(question.key);
    if (question.id) {
      if (ids.has(question.id)) {
        return `Pergunta repetida: ${question.label}.`;
      }
      ids.add(question.id);
    }
    if (isAnswerable(question)) answerable += 1;
    if (CHOICE_TYPES.includes(question.type)) {
      const options = (question.options ?? [])
        .map((o) => o.trim()).filter(Boolean);
      if (options.length < 2) {
        return `A pergunta ${question.label} precisa de pelo menos duas opções.`;
      }
      if (new Set(options).size !== options.length) {
        return `A pergunta ${question.label} tem opção repetida.`;
      }
    }
    if (question.type === 'escala') {
      const min = scaleMin(question);
      const max = scaleMax(question);
      if (!Number.isInteger(min) || !Number.isInteger(max) || min >= max) {
        return `A escala de ${question.label} precisa de mínimo menor que o máximo, em números inteiros.`;
      }
      if (max - min > 20) {
        return `A escala de ${question.label} é larga demais. Use de 1 a 5 ou de 1 a 10.`;
      }
    }
    if (question.type === 'numero'
      && question.min != null && question.max != null
      && question.min > question.max) {
      return `Na pergunta ${question.label}, o mínimo não pode ser maior que o máximo.`;
    }
  }
  if (answerable === 0) {
    return 'O formulário precisa de pelo menos uma pergunta para responder.';
  }
  return null;
}

function isEmptyAnswer(value: FormAnswerValue | undefined): boolean {
  return value === null || value === undefined
    || (typeof value === 'string' && value.trim() === '')
    || (Array.isArray(value) && value.length === 0);
}

function isValidDateText(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const [, y, m, d] = match;
  const date = new Date(`${text}T12:00:00`);
  return !Number.isNaN(date.getTime())
    && date.getFullYear() === Number(y)
    && date.getMonth() + 1 === Number(m)
    && date.getDate() === Number(d);
}

/**
 * Valida respostas contra as perguntas ativas: obrigatória
 * preenchida, opção só das declaradas, caixas só com opções
 * válidas e sem repetição, escala inteira na faixa, número
 * dentro do mínimo e do máximo, data válida e aceite marcado
 * quando obrigatório. Aceite aqui é ciência simples, sem valor
 * de assinatura.
 */
export function validateAnswers(
  questions: FormQuestion[], answers: FormAnswers,
): string | null {
  for (const question of activeQuestions(questions)) {
    if (!isAnswerable(question)) continue;
    const value = answers[question.key];
    if (question.type === 'aceite') {
      if (question.required && value !== true) {
        return `Marque o aceite: ${question.label}.`;
      }
      if (!isEmptyAnswer(value) && typeof value !== 'boolean') {
        return `Marque o aceite: ${question.label}.`;
      }
      continue;
    }
    if (isEmptyAnswer(value)) {
      if (question.required) {
        return `Responda a pergunta obrigatória: ${question.label}.`;
      }
      continue;
    }
    switch (question.type) {
      case 'texto_curto':
      case 'texto_longo':
        if (typeof value !== 'string') {
          return `A pergunta ${question.label} precisa ser texto.`;
        }
        break;
      case 'escolha_unica':
      case 'lista_suspensa':
        if (typeof value !== 'string'
          || !(question.options ?? []).includes(value)) {
          return `Escolha uma opção válida em ${question.label}.`;
        }
        break;
      case 'caixas_selecao': {
        if (!Array.isArray(value)
          || value.some((item) => typeof item !== 'string'
            || !(question.options ?? []).includes(item))) {
          return `Marque só opções válidas em ${question.label}.`;
        }
        if (new Set(value).size !== value.length) {
          return `A pergunta ${question.label} tem opção marcada duas vezes.`;
        }
        break;
      }
      case 'sim_nao':
        if (typeof value !== 'boolean') {
          return `Responda sim ou não em ${question.label}.`;
        }
        break;
      case 'escala': {
        const min = scaleMin(question);
        const max = scaleMax(question);
        if (typeof value !== 'number' || !Number.isInteger(value)
          || value < min || value > max) {
          return `A pergunta ${question.label} pede um número de ${min} a ${max}.`;
        }
        break;
      }
      case 'numero':
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          return `A pergunta ${question.label} precisa ser um número.`;
        }
        if (question.min != null && value < question.min) {
          return `A pergunta ${question.label} pede no mínimo ${question.min}.`;
        }
        if (question.max != null && value > question.max) {
          return `A pergunta ${question.label} pede no máximo ${question.max}.`;
        }
        break;
      case 'data':
        if (typeof value !== 'string' || !isValidDateText(value)) {
          return `A pergunta ${question.label} precisa ser uma data válida.`;
        }
        break;
      default:
        break;
    }
  }
  return null;
}

/** Resposta exibível, sem inventar valor para pergunta vazia. */
export function answerText(
  question: FormQuestion, value: FormAnswerValue | undefined,
): string {
  if (isEmptyAnswer(value)) return 'Não preenchido';
  if (question.type === 'aceite') {
    return value === true ? 'Aceito' : 'Não aceito';
  }
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (Array.isArray(value)) return value.join(', ');
  if (question.type === 'data') {
    const [y, m, d] = String(value).split('-');
    return d && m && y ? `${d}/${m}/${y}` : String(value);
  }
  return String(value);
}

// ---------------------------------------------------------------------------
// Normalização das linhas do banco. A tela lê tabelas com RLS e o
// contrato é o das interfaces acima; linha estranha ou incompleta
// vira valor seguro declarado, nunca quebra a tela.
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;
const asRow = (value: unknown): Row =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Row : {};
const str = (row: Row, ...keys: string[]): string | undefined => {
  for (const key of keys) {
    if (typeof row[key] === 'string' && row[key]) return row[key] as string;
  }
  return undefined;
};
const bool = (row: Row, key: string, fallback = false): boolean =>
  typeof row[key] === 'boolean' ? row[key] as boolean : fallback;
const numOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const EPOCH = new Date(0).toISOString();

export function normalizeAnswers(value: unknown): FormAnswers {
  const row = asRow(value);
  const out: FormAnswers = {};
  for (const [key, item] of Object.entries(row)) {
    if (item === null || typeof item === 'string'
      || typeof item === 'boolean') {
      out[key] = item;
    } else if (typeof item === 'number' && Number.isFinite(item)) {
      out[key] = item;
    } else if (Array.isArray(item)) {
      out[key] = item.filter(
        (entry): entry is string => typeof entry === 'string');
    }
  }
  return out;
}

export function normalizeQuestion(value: unknown): FormQuestion {
  const row = asRow(value);
  const type = FORM_QUESTION_TYPES.includes(row.type as FormQuestionType)
    ? row.type as FormQuestionType : 'texto_curto';
  const key = str(row, 'key') ?? '';
  return {
    id: str(row, 'id') ?? key,
    key,
    label: str(row, 'label') ?? (key || 'Pergunta'),
    type,
    required: bool(row, 'required'),
    options: Array.isArray(row.options)
      ? row.options.map(String).filter(Boolean) : undefined,
    help: str(row, 'help'),
    archived: bool(row, 'archived'),
    added_after_open: bool(row, 'added_after_open'),
    scale_min: numOrNull(row.scale_min) ?? undefined,
    scale_max: numOrNull(row.scale_max) ?? undefined,
    scale_min_label: str(row, 'scale_min_label'),
    scale_max_label: str(row, 'scale_max_label'),
    min: numOrNull(row.min),
    max: numOrNull(row.max),
  };
}

export function normalizeQuestions(value: unknown): FormQuestion[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && typeof item === 'object')
    .map(normalizeQuestion)
    .filter((question) => question.key);
}

const templateStatus = (value: unknown): FormTemplateStatus =>
  value === 'ativo' || value === 'arquivado' ? value : 'rascunho';
const formStatus = (value: unknown): FormStatus =>
  value === 'aberto' || value === 'fechado' || value === 'arquivado'
    ? value : 'rascunho';

export function normalizeTemplate(value: unknown): FormTemplate {
  const row = asRow(value);
  const createdAt = str(row, 'created_at') ?? EPOCH;
  return {
    id: str(row, 'id') ?? String(row.id ?? ''),
    title: str(row, 'title') ?? 'Modelo sem título',
    description: str(row, 'description') ?? '',
    status: templateStatus(row.status),
    questions: normalizeQuestions(row.questions ?? row.questions_snapshot),
    anonymous: bool(row, 'anonymous'),
    allow_edit: bool(row, 'allow_edit'),
    release_summary: bool(row, 'release_summary'),
    retention_days: numOrNull(row.retention_days),
    created_by: str(row, 'created_by') ?? null,
    created_at: createdAt,
    updated_at: str(row, 'updated_at') ?? createdAt,
  };
}

export function normalizeForm(value: unknown): FormSurvey {
  const row = asRow(value);
  const createdAt = str(row, 'created_at') ?? EPOCH;
  return {
    id: str(row, 'id') ?? String(row.id ?? ''),
    title: str(row, 'title') ?? 'Formulário sem título',
    description: str(row, 'description') ?? '',
    status: formStatus(row.status),
    questions: normalizeQuestions(row.questions ?? row.questions_snapshot),
    anonymous: bool(row, 'anonymous'),
    allow_edit: bool(row, 'allow_edit'),
    release_summary: bool(row, 'release_summary'),
    retention_days: numOrNull(row.retention_days),
    responsible_id: str(row, 'responsible_id', 'created_by') ?? '',
    created_by: str(row, 'created_by') ?? null,
    template_id: str(row, 'template_id') ?? null,
    deadline_at: str(row, 'deadline_at', 'due_at') ?? null,
    closed_at: str(row, 'closed_at') ?? null,
    created_at: createdAt,
    updated_at: str(row, 'updated_at') ?? createdAt,
  };
}

export function normalizeAudience(value: unknown): FormAudienceRow {
  const row = asRow(value);
  return {
    form_id: str(row, 'form_id') ?? '',
    member_id: str(row, 'member_id') ?? '',
    added_reason: str(row, 'added_reason') ?? null,
    last_reminded_on: str(row, 'last_reminded_on', 'last_reminded_at')
      ?? null,
    created_at: str(row, 'created_at') ?? EPOCH,
  };
}

export function normalizeResponse(value: unknown): FormResponseRow {
  const row = asRow(value);
  const submittedAt = str(row, 'submitted_at', 'created_at') ?? EPOCH;
  return {
    id: str(row, 'id') ?? String(row.id ?? ''),
    form_id: str(row, 'form_id') ?? '',
    member_id: str(row, 'member_id') ?? null,
    answers: normalizeAnswers(row.answers ?? row.responses),
    submitted_at: submittedAt,
    updated_at: str(row, 'updated_at') ?? submittedAt,
  };
}

export function normalizeMark(value: unknown): FormMark {
  const row = asRow(value);
  return {
    form_id: str(row, 'form_id') ?? '',
    member_id: str(row, 'member_id') ?? '',
    responded_at: str(row, 'responded_at', 'created_at') ?? EPOCH,
  };
}

export function normalizeDraft(value: unknown): FormDraft {
  const row = asRow(value);
  return {
    form_id: str(row, 'form_id') ?? '',
    member_id: str(row, 'member_id') ?? '',
    answers: normalizeAnswers(row.answers ?? row.responses),
    updated_at: str(row, 'updated_at', 'created_at') ?? EPOCH,
  };
}

// ---------------------------------------------------------------------------
// Resumo por pergunta, progresso e faltantes. A contagem fecha:
// pessoa do público contada uma vez, respondidos mais faltantes
// igual ao público.
// ---------------------------------------------------------------------------

export interface FormQuestionSummary {
  /** Respostas não vazias para esta pergunta. */
  total: number;
  options?: { label: string; count: number; percent: number }[];
  average?: number | null;
  min?: number | null;
  max?: number | null;
  texts?: string[];
}

const percentOf = (count: number, total: number): number =>
  total === 0 ? 0 : Math.round((count / total) * 100);
const round2 = (value: number): number => Math.round(value * 100) / 100;

function answersOf(
  responses: readonly (FormResponseRow | FormAnswers)[],
): FormAnswers[] {
  return responses.map((response) => {
    const row = asRow(response);
    return row.answers && typeof row.answers === 'object'
      && !Array.isArray(row.answers)
      ? row.answers as FormAnswers
      : response as FormAnswers;
  });
}

/**
 * Resumo de uma pergunta: barras com contagem e porcentagem em
 * escolha, lista, caixas, sim ou não e aceite; média e
 * distribuição em escala; média, menor e maior em número; lista
 * em texto e data. Nas caixas a porcentagem é sobre quem
 * respondeu a pergunta, então a soma pode passar de 100.
 */
export function summarizeQuestion(
  question: FormQuestion,
  responses: readonly (FormResponseRow | FormAnswers)[],
): FormQuestionSummary {
  if (question.type === 'secao' || question.type === 'texto_apoio') {
    return { total: 0 };
  }
  const values = answersOf(responses)
    .map((answers) => answers[question.key])
    .filter((value) => !isEmptyAnswer(value));
  const total = values.length;

  if (CHOICE_TYPES.includes(question.type)) {
    const counts = new Map<string, number>(
      (question.options ?? []).map((option) => [option, 0]));
    for (const value of values) {
      const picked = Array.isArray(value) ? value : [value];
      for (const item of picked) {
        if (typeof item === 'string' && counts.has(item)) {
          counts.set(item, (counts.get(item) ?? 0) + 1);
        }
      }
    }
    return {
      total,
      options: [...counts.entries()].map(([label, count]) => ({
        label, count, percent: percentOf(count, total),
      })),
    };
  }

  if (question.type === 'sim_nao' || question.type === 'aceite') {
    const labels = question.type === 'aceite'
      ? ['Aceito', 'Não aceito'] : ['Sim', 'Não'];
    const yes = values.filter((value) => value === true).length;
    const no = values.filter((value) => value === false).length;
    return {
      total: yes + no,
      options: [
        { label: labels[0], count: yes, percent: percentOf(yes, yes + no) },
        { label: labels[1], count: no, percent: percentOf(no, yes + no) },
      ],
    };
  }

  if (question.type === 'escala' || question.type === 'numero') {
    const numbers = values.filter(
      (value): value is number =>
        typeof value === 'number' && Number.isFinite(value));
    const summary: FormQuestionSummary = {
      total: numbers.length,
      average: numbers.length
        ? round2(numbers.reduce((sum, n) => sum + n, 0) / numbers.length)
        : null,
      min: numbers.length ? Math.min(...numbers) : null,
      max: numbers.length ? Math.max(...numbers) : null,
    };
    if (question.type === 'escala') {
      const min = scaleMin(question);
      const max = scaleMax(question);
      summary.options = [];
      for (let step = min; step <= max; step += 1) {
        const count = numbers.filter((n) => n === step).length;
        summary.options.push({
          label: String(step), count,
          percent: percentOf(count, numbers.length),
        });
      }
    }
    return summary;
  }

  return {
    total,
    texts: values.map((value) => answerText(question, value)),
  };
}

/** Resumo anônimo só abre com o mínimo de respostas. Formulário
 *  identificado não tem essa trava. */
export function anonSummaryAvailable(
  form: Pick<FormSurvey, 'anonymous'>,
  responses: number | readonly unknown[],
): boolean {
  if (!form.anonymous) return true;
  const count = typeof responses === 'number'
    ? responses : responses.length;
  return count >= ANON_MIN_RESPONSES;
}

export interface FormProgress {
  audience: number;
  responded: number;
  missing: number;
  percent: number;
}

function audienceIds(
  form: Pick<FormSurvey, 'id'>, audience: readonly FormAudienceRow[],
): string[] {
  return [...new Set(audience
    .filter((row) => row.form_id === form.id && row.member_id)
    .map((row) => row.member_id))];
}

function respondedIds(
  form: Pick<FormSurvey, 'id'>, marks: readonly FormMark[],
): Set<string> {
  return new Set(marks
    .filter((mark) => mark.form_id === form.id && mark.member_id)
    .map((mark) => mark.member_id));
}

export function formProgress(
  form: FormSurvey,
  audience: readonly FormAudienceRow[],
  marks: readonly FormMark[],
): FormProgress {
  const ids = audienceIds(form, audience);
  const responded = respondedIds(form, marks);
  const done = ids.filter((id) => responded.has(id)).length;
  return {
    audience: ids.length,
    responded: done,
    missing: ids.length - done,
    percent: percentOf(done, ids.length),
  };
}

/** Quem está no público nominal e ainda não respondeu, na ordem
 *  do público e sem repetir pessoa. */
export function missingMembers(
  form: FormSurvey,
  audience: readonly FormAudienceRow[],
  marks: readonly FormMark[],
): string[] {
  const responded = respondedIds(form, marks);
  return audienceIds(form, audience)
    .filter((id) => !responded.has(id));
}

// ---------------------------------------------------------------------------
// Prazo e faixa Precisa de você, no mesmo padrão das assinaturas.
// ---------------------------------------------------------------------------

export type FormDeadlineState = DeadlineState | 'sem_prazo';

export const FORM_DEADLINE_LABEL: Record<FormDeadlineState, string> = {
  no_prazo: 'No prazo',
  vence_hoje: 'Vence hoje',
  atrasado: 'Atrasado',
  encerrado: 'Encerrado',
  sem_prazo: 'Sem prazo',
};

export function deadlineStateForm(
  form: FormSurvey, now: Date = new Date(),
): FormDeadlineState {
  if (form.status !== 'aberto') return 'encerrado';
  if (!form.deadline_at) return 'sem_prazo';
  return deadlineState(form.deadline_at, 'aberta', now);
}

/**
 * Quantos formulários abertos para a pessoa, ainda sem resposta
 * dela, vencem em até 3 dias ou já venceram. É a contagem da
 * faixa Precisa de você do Início, na regra das assinaturas.
 */
export function dueSoonForms(
  forms: readonly FormSurvey[],
  audience: readonly FormAudienceRow[],
  marks: readonly FormMark[],
  userId: string,
  now: Date = new Date(),
): number {
  const limit = now.getTime() + 3 * 24 * 60 * 60 * 1000;
  return forms.filter((form) => {
    if (form.status !== 'aberto' || !form.deadline_at) return false;
    if (new Date(form.deadline_at).getTime() > limit) return false;
    if (!audienceIds(form, audience).includes(userId)) return false;
    return !respondedIds(form, marks).has(userId);
  }).length;
}

/** Retenção declarada em linguagem curta, como nas assinaturas. */
export function retentionLabelForm(days?: number | null): string {
  return retentionLabel(days);
}

// ---------------------------------------------------------------------------
// Pergunta nova do editor e os quatro modelos de partida.
// ---------------------------------------------------------------------------

let questionCounter = 0;

/** Pergunta nova com id e chave únicos, pronta para o editor. */
export function newQuestion(type: FormQuestionType): FormQuestion {
  questionCounter += 1;
  const unique = `${Date.now().toString(36)}${questionCounter.toString(36)}`
    + Math.random().toString(36).slice(2, 6);
  const label = type === 'secao' ? 'Nova seção'
    : type === 'texto_apoio' ? 'Texto de apoio' : 'Nova pergunta';
  const question: FormQuestion = {
    id: `pergunta-${unique}`,
    key: `pergunta_${unique}`.slice(0, 40),
    label,
    type,
    required: false,
  };
  if (CHOICE_TYPES.includes(type)) {
    question.options = ['Opção 1', 'Opção 2'];
  }
  if (type === 'escala') {
    question.scale_min = 1;
    question.scale_max = 5;
  }
  if (type === 'numero') {
    question.min = null;
    question.max = null;
  }
  return question;
}

const starterQuestion = (
  key: string, label: string, type: FormQuestionType,
  extra: Partial<FormQuestion> = {},
): FormQuestion => ({
  id: `partida-${key}`, key, label, type, required: true, ...extra,
});

const REVISAR = 'Modelo de partida: revise as perguntas com o comando '
  + 'antes de ativar.';

/**
 * Quatro modelos de partida em rascunho, sem dado inventado:
 * disponibilidade de horários, tamanho de camisa e uniforme,
 * avaliação de treinamento e feedback de competição. Pesquisa de
 * clima não entra, porque encosta no NAAB e pede decisão própria.
 * Resumo liberado nasce desligado nos quatro.
 */
export function starterFormTemplates(): FormTemplate[] {
  const now = new Date().toISOString();
  const base = {
    status: 'rascunho' as FormTemplateStatus,
    release_summary: false,
    created_by: null,
    created_at: now,
    updated_at: now,
  };
  return [
    {
      ...base,
      id: 'modelo-partida-disponibilidade',
      title: 'Disponibilidade de horários',
      description: `${REVISAR} Levantamento de dias e turnos livres `
        + 'para montar escala de oficina, reunião e treinamento.',
      anonymous: false,
      allow_edit: true,
      retention_days: 180,
      questions: [
        starterQuestion('dias_livres',
          'Em quais dias da semana você costuma estar livre?',
          'caixas_selecao', {
            options: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta',
              'Sábado', 'Domingo'],
          }),
        starterQuestion('turnos_livres',
          'Em quais turnos você costuma estar livre?', 'caixas_selecao', {
            options: ['Manhã', 'Tarde', 'Noite'],
          }),
        starterQuestion('horas_semana',
          'Quantas horas por semana você consegue dedicar à equipe?',
          'numero', { min: 0, max: 80 }),
        starterQuestion('fim_de_semana',
          'Você consegue participar de atividades no fim de semana?',
          'sim_nao'),
        starterQuestion('observacoes', 'Observações sobre a sua agenda',
          'texto_longo', { required: false }),
      ],
    },
    {
      ...base,
      id: 'modelo-partida-camisa-uniforme',
      title: 'Tamanho de camisa e uniforme',
      description: `${REVISAR} Levantamento de tamanhos para o pedido `
        + 'de camisa e uniforme da temporada.',
      anonymous: false,
      allow_edit: true,
      retention_days: 365,
      questions: [
        starterQuestion('tamanho_camisa', 'Tamanho da camisa',
          'escolha_unica', {
            options: ['PP', 'P', 'M', 'G', 'GG', 'XG'],
          }),
        starterQuestion('tamanho_uniforme',
          'Tamanho da calça ou bermuda do uniforme', 'escolha_unica', {
            required: false,
            options: ['PP', 'P', 'M', 'G', 'GG', 'XG'],
          }),
        starterQuestion('nome_camisa',
          'Nome para estampar na camisa, se houver', 'texto_curto', {
            required: false,
          }),
        starterQuestion('observacoes', 'Observações sobre o uniforme',
          'texto_longo', { required: false }),
      ],
    },
    {
      ...base,
      id: 'modelo-partida-avaliacao-treinamento',
      title: 'Avaliação de treinamento',
      description: `${REVISAR} Pesquisa anônima sobre um treinamento `
        + 'realizado. Ajuste o título com o nome do treinamento ao abrir.',
      anonymous: true,
      allow_edit: false,
      retention_days: 730,
      questions: [
        starterQuestion('clareza', 'O conteúdo foi apresentado com clareza?',
          'escala', {
            scale_min: 1, scale_max: 5,
            scale_min_label: 'Muito confuso',
            scale_max_label: 'Muito claro',
          }),
        starterQuestion('ritmo', 'O ritmo do treinamento foi adequado?',
          'escala', {
            scale_min: 1, scale_max: 5,
            scale_min_label: 'Muito ruim', scale_max_label: 'Muito bom',
          }),
        starterQuestion('aplicabilidade',
          'Você consegue aplicar o que aprendeu nas atividades da equipe?',
          'escolha_unica', {
            options: ['Sim, direto', 'Sim, com prática',
              'Ainda não', 'Não se aplica ao meu subsistema'],
          }),
        starterQuestion('ponto_forte', 'O que funcionou bem no treinamento?',
          'texto_longo', { required: false }),
        starterQuestion('melhorar', 'O que deve melhorar no próximo?',
          'texto_longo', { required: false }),
      ],
    },
    {
      ...base,
      id: 'modelo-partida-feedback-competicao',
      title: 'Feedback de competição',
      description: `${REVISAR} Pesquisa anônima depois da competição. `
        + 'Ajuste o título com o nome da competição ao abrir.',
      anonymous: true,
      allow_edit: false,
      retention_days: 730,
      questions: [
        starterQuestion('organizacao',
          'Como foi a organização da equipe na competição?', 'escala', {
            scale_min: 1, scale_max: 5,
            scale_min_label: 'Muito ruim', scale_max_label: 'Muito boa',
          }),
        starterQuestion('comunicacao',
          'Como foi a comunicação durante a competição?', 'escala', {
            scale_min: 1, scale_max: 5,
            scale_min_label: 'Muito ruim', scale_max_label: 'Muito boa',
          }),
        starterQuestion('preparacao',
          'Você se sentiu preparado para a sua função na competição?',
          'sim_nao'),
        starterQuestion('funcionou', 'O que funcionou bem?',
          'texto_longo', { required: false }),
        starterQuestion('melhorar',
          'O que a equipe deve fazer diferente na próxima?',
          'texto_longo', { required: false }),
      ],
    },
  ];
}

// ---------------------------------------------------------------------------
// Seed sintético do demo, marcado como demonstração e removível:
// um formulário aberto para a pessoa responder, um formulário meu
// com respostas e faltantes, e um modelo. Nada de dado real.
// ---------------------------------------------------------------------------

export function formulariosDemoSeed(
  currentUserId: string, memberIds: string[], now: Date = new Date(),
): FormulariosState {
  const iso = (offsetDays: number) =>
    new Date(now.getTime() + offsetDays * 24 * 60 * 60 * 1000).toISOString();
  const audienceIdsList = [...new Set([currentUserId, ...memberIds])]
    .filter(Boolean);
  const other = audienceIdsList.find((id) => id !== currentUserId)
    ?? currentUserId;

  const openQuestions: FormQuestion[] = [
    {
      id: 'demo-aberto-dias', key: 'dias_oficina',
      label: 'Em quais dias você consegue ir à oficina?',
      type: 'caixas_selecao', required: true,
      options: ['Segunda', 'Quarta', 'Sexta', 'Sábado'],
    },
    {
      id: 'demo-aberto-turno', key: 'turno_preferido',
      label: 'Qual turno você prefere?', type: 'escolha_unica',
      required: true, options: ['Manhã', 'Tarde', 'Noite'],
    },
    {
      id: 'demo-aberto-observacoes', key: 'observacoes',
      label: 'Observações', type: 'texto_longo', required: false,
    },
  ];
  const openForm: FormSurvey = {
    id: 'demo-formulario-aberto',
    title: '[DEMO] Disponibilidade para a oficina',
    description: '[DEMO] Formulário sintético de demonstração para '
      + 'exercitar responder, salvar rascunho e enviar.',
    status: 'aberto',
    questions: openQuestions,
    anonymous: false,
    allow_edit: true,
    release_summary: false,
    retention_days: 180,
    responsible_id: other,
    created_by: other,
    template_id: null,
    deadline_at: iso(2),
    closed_at: null,
    created_at: iso(-2),
    updated_at: iso(-2),
  };

  const mineQuestions: FormQuestion[] = [
    {
      id: 'demo-meu-tamanho', key: 'tamanho_camisa',
      label: 'Tamanho da camisa', type: 'escolha_unica', required: true,
      options: ['PP', 'P', 'M', 'G', 'GG', 'XG'],
    },
    {
      id: 'demo-meu-satisfacao', key: 'satisfacao_uniforme',
      label: 'Satisfação com o uniforme atual', type: 'escala',
      required: true, scale_min: 1, scale_max: 5,
      scale_min_label: 'Muito insatisfeito',
      scale_max_label: 'Muito satisfeito',
    },
    {
      id: 'demo-meu-observacoes', key: 'observacoes_uniforme',
      label: 'Observações sobre o uniforme', type: 'texto_longo',
      required: false,
    },
  ];
  const mineForm: FormSurvey = {
    id: 'demo-formulario-meu',
    title: '[DEMO] Tamanhos de camisa da temporada',
    description: '[DEMO] Formulário sintético de demonstração com '
      + 'respostas, resumo e faltantes para acompanhar.',
    status: 'aberto',
    questions: mineQuestions,
    anonymous: false,
    allow_edit: true,
    release_summary: false,
    retention_days: 365,
    responsible_id: currentUserId,
    created_by: currentUserId,
    template_id: 'demo-modelo-camisa',
    deadline_at: iso(5),
    closed_at: null,
    created_at: iso(-4),
    updated_at: iso(-4),
  };

  const template: FormTemplate = {
    id: 'demo-modelo-camisa',
    title: '[DEMO] Tamanho de camisa e uniforme',
    description: '[DEMO] Modelo sintético de demonstração, reutilizável '
      + 'a cada temporada.',
    status: 'ativo',
    questions: mineQuestions,
    anonymous: false,
    allow_edit: true,
    release_summary: false,
    retention_days: 365,
    created_by: currentUserId,
    created_at: iso(-10),
    updated_at: iso(-10),
  };

  const audience: FormAudienceRow[] = [openForm, mineForm].flatMap((form) =>
    audienceIdsList.map((memberId) => ({
      form_id: form.id,
      member_id: memberId,
      added_reason: '[DEMO] Público sintético de demonstração',
      last_reminded_on: null,
      created_at: form.created_at,
    })));

  const demoAnswers: FormAnswers[] = [
    { tamanho_camisa: 'M', satisfacao_uniforme: 4 },
    { tamanho_camisa: 'G', satisfacao_uniforme: 5 },
    { tamanho_camisa: 'M', satisfacao_uniforme: 3 },
    { tamanho_camisa: 'P', satisfacao_uniforme: 4 },
    { tamanho_camisa: 'GG', satisfacao_uniforme: 2 },
    { tamanho_camisa: 'G', satisfacao_uniforme: 5 },
  ];
  const responders = audienceIdsList.length > 1
    ? audienceIdsList.slice(0, audienceIdsList.length - 1)
    : audienceIdsList;
  const responses: FormResponseRow[] = responders.map((memberId, index) => ({
    id: `demo-resposta-${index + 1}`,
    form_id: mineForm.id,
    member_id: memberId,
    answers: demoAnswers[index % demoAnswers.length],
    submitted_at: iso(-1),
    updated_at: iso(-1),
  }));
  const marks: FormMark[] = responders.map((memberId) => ({
    form_id: mineForm.id,
    member_id: memberId,
    responded_at: iso(-1),
  }));
  const drafts: FormDraft[] = [{
    form_id: openForm.id,
    member_id: currentUserId,
    answers: { turno_preferido: 'Tarde' },
    updated_at: iso(0),
  }];

  return {
    templates: [template],
    forms: [openForm, mineForm],
    audience,
    responses,
    marks,
    drafts,
  };
}
