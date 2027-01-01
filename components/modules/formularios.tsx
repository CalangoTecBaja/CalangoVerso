'use client';

// Formulários e pesquisas (hub novo no Dia a dia).
//
// Três abas: Para responder, Meus formulários e Modelos. Estado
// local por conta, fora das coleções globais, da busca global e do
// CalangoGPT: a tela lê as tabelas form_* direto com RLS e escreve
// só pelas RPCs form_*. Trocar de conta limpa o estado antes de
// qualquer nova leitura. No demo, o mesmo fluxo roda sobre estado
// local persistido com seed sintético marcado, sem dado real.
//
// Decisões da revisão que esta tela sustenta: só comando, gerente e
// líder no próprio escopo criam; resposta anônima grava sem vínculo
// com a pessoa e o resumo só abre com o mínimo de respostas;
// editar a própria resposta nasce desligado; resumo para quem
// respondeu só depois do fechamento; sem envio de arquivo.
// Formulário vencendo fecha pela varredura do servidor ao abrir o
// hub. Pesquisa anônima não substitui o NAAB e formulário não gera
// documento nem aceite com valor de assinatura.

import {
  Archive, ArrowLeft, BarChart3, Bell, Check, ChevronDown,
  ChevronLeft, ChevronRight, ChevronUp, Clock, Copy, Download,
  Eye, GripVertical, ListChecks, Lock, Plus, RotateCcw, Save,
  Search, Send, Settings, Trash2, UserPlus, Users, X,
} from 'lucide-react';
import {
  useCallback, useEffect, useMemo, useRef, useState,
  type ReactNode,
} from 'react';
import {
  resolveAudience, signatureSharesScope, type AudienceKind,
} from '@/lib/assinaturas';
import { downloadCsv } from '@/lib/csv';
import { downloadBlob } from '@/lib/download';
import {
  ANON_MIN_RESPONSES, FORMULARIOS_DEMO_KEY, FORM_STATUS_LABEL,
  FORM_TEMPLATE_STATUS_LABEL, QUESTION_TYPE_LABEL, activeQuestions,
  answerText, dueSoonForms, emptyFormulariosState, formProgress,
  formulariosDemoSeed, isAnswerable, missingMembers, newQuestion,
  normalizeAudience, normalizeDraft, normalizeForm, normalizeMark,
  normalizeResponse, normalizeTemplate, retentionLabelForm,
  starterFormTemplates, summarizeQuestion, validateAnswers,
  validateQuestions,
  type FormAnswers, type FormAnswerValue, type FormAudienceRow,
  type FormDraft, type FormMark, type FormQuestion,
  type FormQuestionType, type FormResponseRow, type FormStatus,
  type FormSurvey, type FormTemplate, type FormTemplateStatus,
  type FormulariosState,
} from '@/lib/formularios';
import { fmtDateTime } from '@/lib/format';
import {
  canHierarquia as can, roleLabel, singleNucleoLink,
} from '@/lib/hierarquia';
import { tabHeader } from '@/lib/nav';
import { useHub } from '@/lib/store';
import { visibleMembers } from '@/lib/conta-oculta';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { Member } from '@/lib/types';
import { buildXlsx } from '@/lib/xlsx';
import {
  btnGhost, btnPrimary, cardCls, chipCls, Field, inputCls, Modal,
  PageHeader, warnCls,
} from '../ui';
import { CompactEmpty, Pill } from './shared';

export type FormulariosTab =
  | 'para-responder' | 'meus-formularios' | 'modelos';

// ---------------------------------------------------------------------------
// Adaptadores do contrato da lib: a tela lê os campos canônicos e
// aceita sinônimo, para a integração entre frentes não quebrar por
// nome. Escrita devolve o objeto original com os campos canônicos
// atualizados, sem apagar campo que a lib conheça e a tela não.
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

const asRow = (value: unknown): Row =>
  (value && typeof value === 'object' ? value as Row : {});
const str = (row: Row, ...keys: string[]): string => {
  for (const key of keys) {
    if (typeof row[key] === 'string' && row[key]) return row[key] as string;
  }
  return '';
};
const strOrNull = (row: Row, ...keys: string[]): string | null =>
  str(row, ...keys) || null;
const bool = (row: Row, ...keys: string[]): boolean =>
  keys.some((key) => row[key] === true);
const numOrNull = (row: Row, ...keys: string[]): number | null => {
  for (const key of keys) {
    if (typeof row[key] === 'number') return row[key] as number;
    if (typeof row[key] === 'string' && row[key] !== ''
      && !Number.isNaN(Number(row[key]))) return Number(row[key]);
  }
  return null;
};
const arr = (value: unknown): unknown[] =>
  (Array.isArray(value) ? value : []);

const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Chave de pergunta no padrão da lib: minúsculas, números e
 *  sublinhado, sem hífen. */
const newQuestionKey = () =>
  `pergunta_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
    .slice(0, 40);

function memberDisplay(member?: Member | null): string {
  return member?.display_name || member?.full_name || 'Pessoa da equipe';
}

function normalizeSearchText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim();
}
const matches = (haystack: string, query: string) =>
  !normalizeSearchText(query)
  || normalizeSearchText(haystack).includes(normalizeSearchText(query));

function deadlineInputValue(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bahia', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

function deadlineFromInput(value: string): string {
  // Hora de parede da Bahia (UTC-3, sem horário de verão desde 2019).
  return new Date(`${value}:00-03:00`).toISOString();
}

const MISSING_FORMULARIOS =
  'Formulários e pesquisas indisponível neste ambiente: falta '
  + 'aplicar a migration de formulários e pesquisas (a partir da '
  + '0085) no Supabase antes do deploy deste código. Nada foi '
  + 'gravado nem fingido como lista vazia.';

/** Migration de formulários ausente: declarado, nunca fingido. Só
 *  tabela ou função form_* que não existe prova ausência; erro de
 *  permissão ou de regra aparece como ele é. */
function isMissingFormularios(error: {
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

interface QView {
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
  archived: boolean;
  addedAfterOpen: boolean;
  raw: FormQuestion;
}

function qView(question: FormQuestion, index: number): QView {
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
    archived: bool(row, 'archived', 'is_archived'),
    addedAfterOpen: bool(row, 'added_after_open', 'is_addition',
      'acrescimo'),
    raw: question,
  };
}

function qRaw(view: QView): FormQuestion {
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
    archived: view.archived,
    added_after_open: view.addedAfterOpen,
  } as unknown as FormQuestion;
}

const qViews = (questions: unknown): QView[] =>
  arr(questions).map((q, i) => qView(q as FormQuestion, i));
const qRaws = (views: QView[]): FormQuestion[] => views.map(qRaw);

const isSection = (q: QView) => /secao|section/.test(q.type);
const isSupport = (q: QView) =>
  /apoio|support|informativo/.test(q.type);
const isAnswerableQ = (q: QView) => !isSection(q) && !isSupport(q);
const hasOptions = (q: QView) =>
  /escolha|lista|caixa|multipla|dropdown|select/.test(q.type)
  && !/sim/.test(q.type);
const isMulti = (q: QView) => /caixa|multipla|varias|checkbox/.test(q.type);
const isScale = (q: QView) => /escala|scale/.test(q.type);
const isYesNo = (q: QView) => /sim_nao|sim|yes_no|boolean/.test(q.type);
const isAccept = (q: QView) => /aceite|accept/.test(q.type);
const isLongText = (q: QView) => /longo|long|paragrafo/.test(q.type);
const isNumber = (q: QView) => /numero|number/.test(q.type);
const isDate = (q: QView) => /data|date/.test(q.type);
const isDropdown = (q: QView) => /lista|dropdown|select|suspensa/.test(q.type);

function activeQViews(questions: QView[]): QView[] {
  try {
    const active = activeQuestions(qRaws(questions));
    if (Array.isArray(active)) {
      const keys = new Set(active.map((q, i) => qView(q, i).key));
      return questions.filter((q) => keys.has(q.key));
    }
  } catch { /* filtro local abaixo */ }
  return questions.filter((q) => !q.archived);
}

function makeQuestion(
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
  return view;
}

const QUESTION_TYPES = Object.keys(
  QUESTION_TYPE_LABEL ?? {}) as FormQuestionType[];
const defaultQuestionType = (): FormQuestionType =>
  QUESTION_TYPES.find((t) => /texto_curto|curto/.test(t))
  ?? QUESTION_TYPES.find((t) => !/secao|apoio/.test(t))
  ?? ('texto_curto' as FormQuestionType);
const sectionType = (): FormQuestionType | null =>
  QUESTION_TYPES.find((t) => /secao|section/.test(t)) ?? null;
const supportType = (): FormQuestionType | null =>
  QUESTION_TYPES.find((t) => /apoio|support/.test(t)) ?? null;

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

function questionErrors(views: QView[]): string[] {
  const local: string[] = [];
  const answerable = views.filter(isAnswerableQ);
  if (!answerable.length) {
    local.push('O formulário precisa de pelo menos uma pergunta.');
  }
  views.forEach((q, i) => {
    if (!q.label.trim()) {
      local.push(isSection(q)
        ? `A seção ${i + 1} está sem título.`
        : `A pergunta ${i + 1} está sem texto.`);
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

const isEmptyValue = (value: FormAnswerValue | undefined): boolean =>
  value === null || value === undefined || value === ''
  || (Array.isArray(value) && value.length === 0);

function answerErrors(
  views: QView[], answers: FormAnswers,
): string[] {
  const local: string[] = [];
  for (const q of activeQViews(views)
    .filter((item) => isAnswerable(qRaw(item)))) {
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
      validateAnswers(qRaws(views), answers)), ...local])];
  } catch {
    return local;
  }
}

function valueText(q: QView, value: FormAnswerValue | undefined): string {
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

interface FormView {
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
    createdBy: strOrNull(row, 'created_by'),
    createdAt: str(row, 'created_at'),
    closedAt: strOrNull(row, 'closed_at'),
    lastRemindedAt: strOrNull(row, 'last_reminded_at'),
    audienceDescription: str(row, 'audience_description'),
    isDemo: bool(row, 'is_demo') || /\[DEMO\]/.test(str(row, 'title')),
    raw: form,
  };
}

const isOpenStatus = (status: string) =>
  status === 'aberto' || status === 'aberta' || status === 'open';
const isDraftStatus = (status: string) => status === 'rascunho';
const isClosedStatus = (status: string) =>
  status === 'fechado' || status === 'encerrado' || status === 'closed';
const isArchivedStatus = (status: string) =>
  status === 'arquivado' || status === 'archived';

function formAnswerable(form: FormView): boolean {
  if (!isOpenStatus(form.status)) return false;
  return !form.deadlineAt
    || new Date(form.deadlineAt).getTime() > Date.now();
}

const formOverdue = (form: FormView) =>
  isOpenStatus(form.status) && Boolean(form.deadlineAt)
  && new Date(form.deadlineAt as string).getTime() <= Date.now();

interface TemplateView {
  id: string;
  title: string;
  description: string;
  questions: QView[];
  status: FormTemplateStatus;
  anonymous: boolean;
  allowEdit: boolean;
  releaseSummary: boolean;
  retentionDays: number | null;
  isStarter: boolean;
  createdBy: string | null;
  createdAt: string;
  raw: FormTemplate;
}

function templateView(template: FormTemplate): TemplateView {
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
    isStarter: bool(row, 'is_starter'),
    createdBy: strOrNull(row, 'created_by'),
    createdAt: str(row, 'created_at'),
    raw: template,
  };
}

interface AudienceView {
  id: string; formId: string; memberId: string;
  lastRemindedOn: string | null;
}
interface ResponseView {
  id: string; formId: string; memberId: string | null;
  answers: FormAnswers; createdAt: string; updatedAt: string;
}
interface MarkView { formId: string; memberId: string; at: string }
interface DraftView {
  formId: string; memberId: string; answers: FormAnswers;
  updatedAt: string;
}

const audienceView = (row: FormAudienceRow): AudienceView => {
  const r = asRow(row);
  return {
    id: str(r, 'id'), formId: str(r, 'form_id', 'survey_id'),
    memberId: str(r, 'member_id'),
    lastRemindedOn: strOrNull(r, 'last_reminded_on', 'last_reminded_at'),
  };
};
const responseView = (row: FormResponseRow): ResponseView => {
  const r = asRow(row);
  return {
    id: str(r, 'id'), formId: str(r, 'form_id', 'survey_id'),
    memberId: strOrNull(r, 'member_id'),
    answers: (asRow(r.answers)) as FormAnswers,
    createdAt: str(r, 'submitted_at', 'created_at'),
    updatedAt: str(r, 'updated_at'),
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

interface StateView {
  templates: TemplateView[];
  forms: FormView[];
  audience: AudienceView[];
  responses: ResponseView[];
  marks: MarkView[];
  drafts: DraftView[];
}

function stateView(state: FormulariosState): StateView {
  const row = asRow(state);
  return {
    templates: arr(row.templates)
      .map((t) => templateView(t as FormTemplate)),
    forms: arr(row.forms ?? row.surveys)
      .map((f) => formView(f as FormSurvey)),
    audience: arr(row.audience)
      .map((a) => audienceView(a as FormAudienceRow)),
    responses: arr(row.responses)
      .map((r) => responseView(r as FormResponseRow)),
    marks: arr(row.marks ?? row.response_marks)
      .map((m) => markView(m as FormMark)),
    drafts: arr(row.drafts).map((d) => draftView(d as FormDraft)),
  };
}

function progressOf(
  form: FormView, audience: AudienceView[], marks: MarkView[],
  responses: ResponseView[],
): { responded: number; total: number; percent: number } {
  const total = new Set(audience
    .filter((a) => a.formId === form.id).map((a) => a.memberId)).size;
  const respondedIds = new Set(marks
    .filter((m) => m.formId === form.id).map((m) => m.memberId));
  const responded = form.anonymous
    ? Math.max(respondedIds.size,
      responses.filter((r) => r.formId === form.id).length)
    : respondedIds.size || new Set(responses
      .filter((r) => r.formId === form.id && r.memberId)
      .map((r) => r.memberId)).size;
  try {
    const result = asRow(formProgress(
      form.raw,
      audience.filter((a) => a.formId === form.id)
        .map((a) => ({ id: a.id, form_id: a.formId,
          member_id: a.memberId })) as unknown as FormAudienceRow[],
      marks.filter((m) => m.formId === form.id)
        .map((m) => ({ form_id: m.formId, member_id: m.memberId,
          responded_at: m.at })) as unknown as FormMark[],
    ));
    const libResponded = numOrNull(result,
      'responded', 'answered', 'done', 'respondidos');
    const libTotal = numOrNull(result, 'total', 'audience', 'publico');
    if (libResponded !== null && libTotal !== null && libTotal > 0) {
      return {
        responded: libResponded, total: libTotal,
        percent: Math.round((libResponded / libTotal) * 100),
      };
    }
  } catch { /* contagem local abaixo */ }
  return {
    responded, total,
    percent: total ? Math.round((responded / total) * 100) : 0,
  };
}

function missingIdsOf(
  form: FormView, audience: AudienceView[], marks: MarkView[],
): string[] {
  const responded = new Set(marks
    .filter((m) => m.formId === form.id).map((m) => m.memberId));
  const local = [...new Set(audience
    .filter((a) => a.formId === form.id).map((a) => a.memberId))]
    .filter((id) => !responded.has(id));
  try {
    const result = missingMembers(
      form.raw,
      audience.filter((a) => a.formId === form.id)
        .map((a) => ({ id: a.id, form_id: a.formId,
          member_id: a.memberId })) as unknown as FormAudienceRow[],
      marks.filter((m) => m.formId === form.id)
        .map((m) => ({ form_id: m.formId, member_id: m.memberId,
          responded_at: m.at })) as unknown as FormMark[],
    );
    if (Array.isArray(result) && result.length) {
      const ids = result.map((item) => typeof item === 'string'
        ? item : str(asRow(item), 'member_id', 'id')).filter(Boolean);
      if (ids.length) return [...new Set(ids)];
    }
  } catch { /* lista local */ }
  return local;
}

const STATUS_TONE: Record<string, 'neutral' | 'yellow' | 'green' | 'red'> = {
  rascunho: 'neutral', aberto: 'yellow', aberta: 'yellow',
  fechado: 'green', encerrado: 'green', arquivado: 'neutral',
  ativo: 'green',
};

const statusLabel = (status: string) =>
  (FORM_STATUS_LABEL as Record<string, string>)?.[status] ?? status;
const templateStatusLabel = (status: string) =>
  (FORM_TEMPLATE_STATUS_LABEL as Record<string, string>)?.[status]
  ?? status;
const typeLabel = (type: FormQuestionType) =>
  (QUESTION_TYPE_LABEL as Record<string, string>)?.[type] ?? type;

function retentionText(days: number | null): string {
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

const ANON_NOTICE =
  'Resposta anônima: a resposta grava sem vínculo com a pessoa e '
  + 'a marca de já respondeu fica em registro separado. Mesmo '
  + 'assim, em grupo pequeno, horário e ordem podem sugerir quem '
  + 'respondeu. Não use pesquisa anônima para relato sensível de '
  + 'acolhimento: isso é o NAAB.';

function ProgressBar({ percent }: { percent: number }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-700"
      role="progressbar" aria-valuenow={percent} aria-valuemin={0}
      aria-valuemax={100}>
      <div className="h-full rounded-full bg-calango"
        style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
    </div>
  );
}

function SearchBox({ value, onChange, label }: {
  value: string; onChange: (value: string) => void; label: string;
}) {
  return (
    <label className="relative block min-w-0 flex-1 basis-56">
      <Search size={16} aria-hidden
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-600 dark:text-neutral-400" />
      <input className={`${inputCls} pl-9`} value={value}
        placeholder={label} aria-label={label}
        onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Switch({ label, hint, checked, disabled, onChange }: {
  label: string; hint?: string; checked: boolean;
  disabled?: boolean; onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-10 items-start justify-between gap-3 text-sm">
      <span>
        <span className="font-semibold">{label}</span>
        {hint && (
          <span className="block text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            {hint}
          </span>
        )}
      </span>
      <input type="checkbox" role="switch" aria-label={label}
        className="mt-1 h-5 w-5 shrink-0 accent-yellow-500"
        checked={checked} disabled={disabled}
        onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

// ---- responder: um cartão por pergunta ------------------------------------

function AnswerField({ question, value, disabled, onChange }: {
  question: QView;
  value: FormAnswerValue | undefined;
  disabled?: boolean;
  onChange: (value: FormAnswerValue) => void;
}) {
  const q = question;
  if (isAccept(q)) {
    return (
      <label className="flex min-h-10 items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0"
          checked={value === true} disabled={disabled}
          onChange={(e) => onChange(e.target.checked)} />
        <span>Confirmo{q.required ? ' (obrigatório)' : ''}</span>
      </label>
    );
  }
  if (isYesNo(q)) {
    return (
      <div className="grid gap-1.5" role="radiogroup" aria-label={q.label}>
        {([['Sim', true], ['Não', false]] as const).map(([label, v]) => (
          <label key={label}
            className="flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-sm dark:border-carbon-700">
            <input type="radio" name={q.key} className="h-4 w-4"
              checked={value === v} disabled={disabled}
              onChange={() => onChange(v)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    );
  }
  if (isMulti(q)) {
    const selected = Array.isArray(value) ? value : [];
    return (
      <div className="grid gap-1.5">
        {q.options.filter((o) => o.trim()).map((option) => (
          <label key={option}
            className="flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-sm dark:border-carbon-700">
            <input type="checkbox" className="h-4 w-4"
              checked={selected.includes(option)} disabled={disabled}
              onChange={(e) => onChange(e.target.checked
                ? [...selected, option]
                : selected.filter((o) => o !== option))} />
            <span>{option}</span>
          </label>
        ))}
      </div>
    );
  }
  if (hasOptions(q) && isDropdown(q)) {
    return (
      <select className={inputCls} value={String(value ?? '')}
        disabled={disabled} aria-label={q.label}
        onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Escolha</option>
        {q.options.filter((o) => o.trim()).map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
      </select>
    );
  }
  if (hasOptions(q)) {
    return (
      <div className="grid gap-1.5" role="radiogroup" aria-label={q.label}>
        {q.options.filter((o) => o.trim()).map((option) => (
          <label key={option}
            className="flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-sm dark:border-carbon-700">
            <input type="radio" name={q.key} className="h-4 w-4"
              checked={value === option} disabled={disabled}
              onChange={() => onChange(option)} />
            <span>{option}</span>
          </label>
        ))}
      </div>
    );
  }
  if (isScale(q)) {
    const values: number[] = [];
    for (let v = q.scaleMin; v <= q.scaleMax; v += 1) values.push(v);
    return (
      <div>
        <div className="flex flex-wrap gap-1.5" role="radiogroup"
          aria-label={q.label}>
          {values.map((v) => (
            <button key={v} type="button" disabled={disabled}
              aria-pressed={value === v}
              className={chipCls(value === v)}
              onClick={() => onChange(v)}>
              {v}
            </button>
          ))}
        </div>
        {(q.scaleMinLabel || q.scaleMaxLabel) && (
          <p className="mt-1 flex justify-between gap-3 text-xs text-neutral-600 dark:text-neutral-400">
            <span>{q.scaleMin}: {q.scaleMinLabel}</span>
            <span>{q.scaleMax}: {q.scaleMaxLabel}</span>
          </p>
        )}
      </div>
    );
  }
  if (isLongText(q)) {
    return (
      <textarea className={inputCls} rows={4} disabled={disabled}
        value={String(value ?? '')} aria-label={q.label}
        placeholder="Sua resposta"
        onChange={(e) => onChange(e.target.value)} />
    );
  }
  return (
    <input className={inputCls} disabled={disabled}
      type={isNumber(q) ? 'number' : isDate(q) ? 'date' : 'text'}
      min={isNumber(q) && q.minValue !== null ? q.minValue : undefined}
      max={isNumber(q) && q.maxValue !== null ? q.maxValue : undefined}
      value={value === null || value === undefined ? '' : String(value)}
      aria-label={q.label} placeholder="Sua resposta"
      onChange={(e) => onChange(isNumber(q)
        ? (e.target.value === '' ? null : Number(e.target.value))
        : e.target.value)} />
  );
}

/** Coluna central de quem responde, com progresso por seção. A
 *  mesma peça serve para pré-visualizar sem gravar. */
function AnswerForm({ title, description, questions, answers,
  disabled, onChange, headerExtra }: {
  title: string;
  description: string;
  questions: QView[];
  answers: FormAnswers;
  disabled?: boolean;
  onChange: (answers: FormAnswers) => void;
  headerExtra?: ReactNode;
}) {
  const active = activeQViews(questions);
  const sections = useMemo(() => {
    const groups: { title: string; items: QView[] }[] = [
      { title: '', items: [] },
    ];
    for (const q of active) {
      if (isSection(q)) groups.push({ title: q.label, items: [q] });
      else groups[groups.length - 1].items.push(q);
    }
    return groups.filter((g) => g.items.length);
  }, [active]);
  const answerable = active.filter(isAnswerableQ);
  const answered = answerable
    .filter((q) => !isEmptyValue(answers[q.key])).length;
  const percent = answerable.length
    ? Math.round((answered / answerable.length) * 100) : 0;
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-3">
      <div className={`${cardCls} overflow-hidden`}>
        <div className="h-2 bg-calango" aria-hidden />
        <div className="grid gap-2 p-4 sm:p-5">
          <h2 className="font-title text-xl leading-tight">{title}</h2>
          {description && (
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
              {description}
            </p>
          )}
          {headerExtra}
          <div className="grid gap-1">
            <ProgressBar percent={percent} />
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              {answered} de {answerable.length} pergunta(s) respondida(s)
            </p>
            {sections.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {sections.map((section, i) => {
                  const items = section.items.filter(isAnswerableQ);
                  const done = items
                    .filter((q) => !isEmptyValue(answers[q.key])).length;
                  return (
                    <Pill key={i} tone={done === items.length && items.length
                      ? 'green' : 'neutral'}>
                      {section.title || 'Início'}: {done}/{items.length}
                    </Pill>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
      {active.map((q) => {
        if (isSection(q)) {
          return (
            <div key={q.key} className={`${cardCls} overflow-hidden`}>
              <div className="h-1.5 bg-calango" aria-hidden />
              <div className="p-4">
                <h3 className="font-title text-lg leading-tight">
                  {q.label}
                </h3>
                {q.description && (
                  <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">
                    {q.description}
                  </p>
                )}
              </div>
            </div>
          );
        }
        if (isSupport(q)) {
          return (
            <div key={q.key} className={`${cardCls} p-4`}>
              <p className="whitespace-pre-wrap text-sm leading-relaxed">
                {q.label}
              </p>
              {q.description && (
                <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">
                  {q.description}
                </p>
              )}
            </div>
          );
        }
        return (
          <div key={q.key} className={`${cardCls} grid gap-2 p-4`}>
            <p className="text-sm font-semibold">
              {q.label}
              {q.required && (
                <span className="text-red-600 dark:text-red-400"> *</span>
              )}
              {q.addedAfterOpen && (
                <span className="ml-2">
                  <Pill tone="yellow">acréscimo depois da abertura</Pill>
                </span>
              )}
            </p>
            {q.description && (
              <p className="-mt-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                {q.description}
              </p>
            )}
            <AnswerField question={q} value={answers[q.key]}
              disabled={disabled}
              onChange={(value) => onChange(
                { ...answers, [q.key]: value })} />
          </div>
        );
      })}
    </div>
  );
}

// ---- editor em cartões ------------------------------------------------------

function QuestionEditor({ questions, onChange, locked,
  answeredKeys, markAdditions }: {
  questions: QView[];
  onChange: (questions: QView[]) => void;
  /** Formulário já aberto: pergunta respondida não apaga, arquiva. */
  locked: boolean;
  answeredKeys: Set<string>;
  markAdditions: boolean;
}) {
  const [editingKey, setEditingKey] = useState<string | null>(
    questions[0]?.key ?? null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const patch = (index: number, changes: Partial<QView>) =>
    onChange(questions.map((q, i) =>
      (i === index ? { ...q, ...changes } : q)));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= questions.length || from === to) return;
    const next = [...questions];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };
  const add = (type: FormQuestionType) => {
    const question = makeQuestion(type, markAdditions);
    onChange([...questions, question]);
    setEditingKey(question.key);
  };
  const duplicate = (index: number) => {
    const copy: QView = {
      ...questions[index],
      id: uid('pergunta'),
      key: newQuestionKey(),
      options: [...questions[index].options],
      addedAfterOpen: markAdditions,
      raw: {} as FormQuestion,
    };
    const next = [...questions];
    next.splice(index + 1, 0, copy);
    onChange(next);
    setEditingKey(copy.key);
  };

  return (
    <div className="grid gap-3">
      {questions.map((q, index) => {
        const editing = editingKey === q.key;
        const answered = answeredKeys.has(q.key);
        const canDelete = !locked || !answered;
        return (
          <article key={q.key}
            className={`${cardCls} overflow-hidden ${q.archived ? 'opacity-70' : ''}`}
            onDragOver={(e) => {
              if (dragIndex !== null) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragIndex !== null) move(dragIndex, index);
              setDragIndex(null);
            }}>
            <div className="flex">
              <div aria-hidden
                className={`w-1.5 shrink-0 ${editing ? 'bg-calango' : 'bg-transparent'}`} />
              <div className="grid min-w-0 flex-1 gap-2 p-4">
                <div className="flex flex-wrap items-start gap-2">
                  <button type="button" draggable
                    aria-label={`Arrastar para reordenar: ${q.label || 'pergunta'}`}
                    title="Arrastar para reordenar"
                    className="grid h-10 w-8 shrink-0 cursor-grab place-items-center rounded-lg text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                    onDragStart={() => setDragIndex(index)}
                    onDragEnd={() => setDragIndex(null)}>
                    <GripVertical size={16} aria-hidden />
                  </button>
                  <div className="min-w-0 flex-1 basis-56">
                    <input className={inputCls} value={q.label}
                      aria-label={isSection(q) ? 'Título da seção'
                        : isSupport(q) ? 'Texto de apoio' : 'Pergunta'}
                      placeholder={isSection(q) ? 'Título da seção'
                        : isSupport(q) ? 'Texto de apoio' : 'Pergunta'}
                      onFocus={() => setEditingKey(q.key)}
                      onChange={(e) => patch(index,
                        { label: e.target.value })} />
                    {locked && answered && (
                      <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                        Pergunta já respondida: mudar o texto fica
                        declarado e a resposta antiga não muda de
                        sentido em silêncio. Para tirar das respostas
                        novas, arquive a pergunta.
                      </p>
                    )}
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {q.addedAfterOpen && (
                        <Pill tone="yellow">
                          acréscimo depois da abertura
                        </Pill>
                      )}
                      {q.archived && (
                        <Pill tone="neutral">
                          arquivada, fora das respostas novas
                        </Pill>
                      )}
                      {answered && (
                        <Pill tone="neutral">já tem resposta</Pill>
                      )}
                    </div>
                  </div>
                  <label className="block w-full sm:w-52">
                    <span className="sr-only">Tipo da pergunta</span>
                    <select className={inputCls} value={q.type}
                      disabled={locked && answered}
                      onFocus={() => setEditingKey(q.key)}
                      onChange={(e) => {
                        const type = e.target.value as FormQuestionType;
                        const fresh = makeQuestion(type, q.addedAfterOpen);
                        patch(index, {
                          type,
                          options: hasOptions(fresh) && q.options.length < 2
                            ? fresh.options : q.options,
                          required: isAnswerableQ(fresh)
                            ? q.required : false,
                        });
                      }}>
                      {QUESTION_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {typeLabel(type)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {editing && (
                  <div className="grid gap-2">
                    <input className={inputCls} value={q.description}
                      aria-label="Descrição ou ajuda da pergunta"
                      placeholder="Descrição ou ajuda (opcional)"
                      onChange={(e) => patch(index,
                        { description: e.target.value })} />
                    {hasOptions(q) && (
                      <div className="grid gap-1.5">
                        {q.options.map((option, optionIndex) => (
                          <div key={optionIndex}
                            className="flex items-center gap-2">
                            <span aria-hidden
                              className="text-neutral-600 dark:text-neutral-400">
                              {isMulti(q) ? '▢' : '○'}
                            </span>
                            <input className={inputCls} value={option}
                              aria-label={`Opção ${optionIndex + 1}`}
                              disabled={locked && answered}
                              onChange={(e) => patch(index, {
                                options: q.options.map((o, i) =>
                                  (i === optionIndex
                                    ? e.target.value : o)),
                              })} />
                            <button type="button" className={btnGhost}
                              aria-label={`Excluir opção ${optionIndex + 1}`}
                              disabled={locked && answered}
                              onClick={() => patch(index, {
                                options: q.options
                                  .filter((_, i) => i !== optionIndex),
                              })}>
                              <X size={16} aria-hidden />
                            </button>
                          </div>
                        ))}
                        <button type="button"
                          className={`${btnGhost} justify-self-start`}
                          disabled={locked && answered}
                          onClick={() => patch(index, {
                            options: [...q.options,
                              `Opção ${q.options.length + 1}`],
                          })}>
                          <Plus size={16} aria-hidden /> Adicionar opção
                        </button>
                      </div>
                    )}
                    {isScale(q) && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Field label="Escala">
                          <select className={inputCls} value={q.scaleMax}
                            disabled={locked && answered}
                            onChange={(e) => patch(index, {
                              scaleMin: 1,
                              scaleMax: Number(e.target.value),
                            })}>
                            <option value={5}>De 1 a 5</option>
                            <option value={10}>De 1 a 10</option>
                          </select>
                        </Field>
                        <div className="grid grid-cols-2 gap-2">
                          <Field label="Rótulo do 1">
                            <input className={inputCls}
                              value={q.scaleMinLabel}
                              placeholder="Ex.: discordo"
                              onChange={(e) => patch(index,
                                { scaleMinLabel: e.target.value })} />
                          </Field>
                          <Field label={`Rótulo do ${q.scaleMax}`}>
                            <input className={inputCls}
                              value={q.scaleMaxLabel}
                              placeholder="Ex.: concordo"
                              onChange={(e) => patch(index,
                                { scaleMaxLabel: e.target.value })} />
                          </Field>
                        </div>
                      </div>
                    )}
                    {isNumber(q) && (
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="Mínimo (opcional)">
                          <input className={inputCls} type="number"
                            value={q.minValue ?? ''}
                            onChange={(e) => patch(index, {
                              minValue: e.target.value === ''
                                ? null : Number(e.target.value),
                            })} />
                        </Field>
                        <Field label="Máximo (opcional)">
                          <input className={inputCls} type="number"
                            value={q.maxValue ?? ''}
                            onChange={(e) => patch(index, {
                              maxValue: e.target.value === ''
                                ? null : Number(e.target.value),
                            })} />
                        </Field>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 border-t border-neutral-200 pt-2 dark:border-carbon-700">
                  {isAnswerableQ(q) && (
                    <span className="mr-auto min-w-40 flex-1 basis-40">
                      <Switch label="Obrigatória" checked={q.required}
                        onChange={(checked) => patch(index,
                          { required: checked })} />
                    </span>
                  )}
                  <button type="button" className={btnGhost}
                    aria-label={`Mover para cima: ${q.label || 'pergunta'}`}
                    disabled={index === 0}
                    onClick={() => move(index, index - 1)}>
                    <ChevronUp size={16} aria-hidden />
                  </button>
                  <button type="button" className={btnGhost}
                    aria-label={`Mover para baixo: ${q.label || 'pergunta'}`}
                    disabled={index === questions.length - 1}
                    onClick={() => move(index, index + 1)}>
                    <ChevronDown size={16} aria-hidden />
                  </button>
                  <button type="button" className={btnGhost}
                    aria-label={`Duplicar: ${q.label || 'pergunta'}`}
                    onClick={() => duplicate(index)}>
                    <Copy size={16} aria-hidden />
                  </button>
                  {locked && (
                    <button type="button" className={btnGhost}
                      onClick={() => patch(index,
                        { archived: !q.archived })}>
                      <Archive size={16} aria-hidden />
                      {q.archived ? 'Desarquivar' : 'Arquivar pergunta'}
                    </button>
                  )}
                  <button type="button" className={btnGhost}
                    aria-label={`Excluir: ${q.label || 'pergunta'}`}
                    disabled={!canDelete}
                    title={canDelete ? undefined
                      : 'Pergunta respondida não é apagada: arquive.'}
                    onClick={() => onChange(
                      questions.filter((_, i) => i !== index))}>
                    <Trash2 size={16} aria-hidden />
                  </button>
                </div>
              </div>
            </div>
          </article>
        );
      })}

      <div className={`${cardCls} flex flex-wrap items-center gap-2 p-3`}>
        <button type="button" className={btnPrimary}
          onClick={() => add(defaultQuestionType())}>
          <Plus size={16} aria-hidden /> Adicionar pergunta
        </button>
        {sectionType() && (
          <button type="button" className={btnGhost}
            onClick={() => add(sectionType() as FormQuestionType)}>
            Adicionar seção
          </button>
        )}
        {supportType() && (
          <button type="button" className={btnGhost}
            onClick={() => add(supportType() as FormQuestionType)}>
            Adicionar texto de apoio
          </button>
        )}
        <p className="w-full text-xs text-neutral-600 dark:text-neutral-400">
          Sem envio de arquivo, grade de múltipla escolha nem lógica
          condicional nesta entrega. Pergunta de saúde, documento
          pessoal e contato de emergência é ficha, não pesquisa.
        </p>
      </div>
    </div>
  );
}

// ---- resumo por pergunta ----------------------------------------------------

interface SummaryView {
  total: number;
  options: { label: string; count: number; percent: number }[];
  average: number | null;
  min: number | null;
  max: number | null;
  distribution: { value: number; count: number }[];
  texts: string[];
}

function summaryOf(q: QView, responses: ResponseView[]): SummaryView {
  const values = responses
    .map((r) => r.answers[q.key])
    .filter((v) => !isEmptyValue(v));
  const local: SummaryView = {
    total: values.length, options: [], average: null, min: null,
    max: null, distribution: [], texts: [],
  };
  if (hasOptions(q) || isYesNo(q) || isAccept(q)) {
    const labels = isYesNo(q) ? ['Sim', 'Não']
      : isAccept(q) ? ['Confirmado']
        : q.options.filter((o) => o.trim());
    local.options = labels.map((label) => {
      const count = values.filter((v) => Array.isArray(v)
        ? v.includes(label)
        : valueText(q, v) === label).length;
      return {
        label, count,
        percent: values.length
          ? Math.round((count / values.length) * 100) : 0,
      };
    });
  }
  if (isScale(q) || isNumber(q)) {
    const numbers = values
      .map((v) => Number(v)).filter((v) => !Number.isNaN(v));
    if (numbers.length) {
      local.average = numbers.reduce((a, b) => a + b, 0) / numbers.length;
      local.min = Math.min(...numbers);
      local.max = Math.max(...numbers);
      const byValue = new Map<number, number>();
      numbers.forEach((v) => byValue.set(v, (byValue.get(v) ?? 0) + 1));
      local.distribution = [...byValue.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([value, count]) => ({ value, count }));
    }
  }
  if (!hasOptions(q) && !isYesNo(q) && !isAccept(q)
    && !isScale(q) && !isNumber(q)) {
    local.texts = values.map((v) => valueText(q, v)).filter(Boolean);
  }
  try {
    const result = asRow(summarizeQuestion(qRaw(q),
      responses.map((r) => ({
        id: r.id, form_id: r.formId, member_id: r.memberId,
        answers: r.answers, created_at: r.createdAt,
        updated_at: r.updatedAt,
      })) as unknown as FormResponseRow[]));
    const libOptions = arr(result.options ?? result.counts)
      .map((item) => {
        const row = asRow(item);
        return {
          label: str(row, 'label', 'option', 'value'),
          count: numOrNull(row, 'count', 'total') ?? 0,
          percent: numOrNull(row, 'percent', 'percentage') ?? 0,
        };
      }).filter((o) => o.label);
    if (libOptions.length && local.options.length) {
      local.options = libOptions.map((o) => ({
        ...o,
        percent: o.percent || (values.length
          ? Math.round((o.count / values.length) * 100) : 0),
      }));
    }
    const average = numOrNull(result, 'average', 'mean', 'media');
    if (average !== null) local.average = average;
    const min = numOrNull(result, 'min', 'minimum', 'menor');
    if (min !== null) local.min = min;
    const max = numOrNull(result, 'max', 'maximum', 'maior');
    if (max !== null) local.max = max;
  } catch { /* resumo local acima */ }
  return local;
}

function BarRow({ label, count, percent, total }: {
  label: string; count: number; percent: number; total: number;
}) {
  return (
    <div className="grid gap-1">
      <p className="flex flex-wrap justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className="text-neutral-600 dark:text-neutral-400">
          {count} de {total} ({percent}%)
        </span>
      </p>
      <ProgressBar percent={percent} />
    </div>
  );
}

function SummaryList({ form, responses }: {
  form: FormView; responses: ResponseView[];
}) {
  const [query, setQuery] = useState('');
  const questions = form.questions.filter(isAnswerableQ);
  if (!responses.length) {
    return (
      <CompactEmpty title="Nenhuma resposta ainda"
        hint="O resumo aparece aqui conforme as respostas chegam." />
    );
  }
  return (
    <div className="grid gap-3">
      {questions.map((q) => {
        const summary = summaryOf(q, responses);
        const texts = summary.texts.filter((t) => matches(t, query));
        return (
          <article key={q.key} className={`${cardCls} grid gap-2 p-4`}>
            <p className="text-sm font-semibold">
              {q.label}
              {q.archived && (
                <span className="ml-2">
                  <Pill tone="neutral">pergunta arquivada</Pill>
                </span>
              )}
              {q.addedAfterOpen && (
                <span className="ml-2">
                  <Pill tone="yellow">acréscimo depois da abertura</Pill>
                </span>
              )}
            </p>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              {summary.total} resposta(s) nesta pergunta
            </p>
            {summary.options.map((option) => (
              <BarRow key={option.label} label={option.label}
                count={option.count} percent={option.percent}
                total={summary.total} />
            ))}
            {isScale(q) && summary.average !== null && (
              <>
                <p className="text-sm">
                  Média {summary.average.toFixed(2).replace('.', ',')}
                  {' '}na escala de {q.scaleMin} a {q.scaleMax}
                  {q.scaleMinLabel ? ` (${q.scaleMinLabel}` : ''}
                  {q.scaleMaxLabel ? ` a ${q.scaleMaxLabel})` : ''}
                </p>
                {summary.distribution.map((item) => (
                  <BarRow key={item.value} label={String(item.value)}
                    count={item.count}
                    percent={summary.total
                      ? Math.round((item.count / summary.total) * 100)
                      : 0}
                    total={summary.total} />
                ))}
              </>
            )}
            {isNumber(q) && summary.average !== null && (
              <p className="text-sm">
                Média {summary.average.toFixed(2).replace('.', ',')}
                {' · '}menor {summary.min}{' · '}maior {summary.max}
              </p>
            )}
            {summary.texts.length > 0 && (
              <div className="grid gap-2">
                <SearchBox value={query} onChange={setQuery}
                  label="Buscar nas respostas de texto" />
                {texts.length === 0 ? (
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    Nenhuma resposta com esse texto.
                  </p>
                ) : (
                  <ul className="grid max-h-72 gap-1.5 overflow-y-auto">
                    {texts.map((text, i) => (
                      <li key={i}
                        className="rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
                        {text}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

// ---- público: mesmo desenho das assinaturas --------------------------------

interface AudiencePick {
  kind: AudienceKind;
  ref: string;
  namedIds: string[];
}

function AudienceBuilder({ pick, onChange, canManageAll,
  refOptions, namedMembers, resolvedNames, outsideScopeNames }: {
  pick: AudiencePick;
  onChange: (pick: AudiencePick) => void;
  canManageAll: boolean;
  refOptions: (kind: AudienceKind) => { id: string; label: string }[];
  namedMembers: Member[];
  resolvedNames: string[];
  outsideScopeNames: string[];
}) {
  const [query, setQuery] = useState('');
  const visibleNamed = namedMembers
    .filter((m) => matches(memberDisplay(m), query));
  return (
    <div className="grid gap-3">
      <Field label="Público do formulário">
        <select className={inputCls} value={pick.kind}
          onChange={(e) => onChange({
            kind: e.target.value as AudienceKind, ref: '', namedIds: [],
          })}>
          <option value="pessoas">Pessoas nomeadas</option>
          <option value="subsistema">Subsistema</option>
          <option value="nucleo">Núcleo de Gestão</option>
          <option value="cargo">Cargo</option>
          <option value="temporada_ingresso">
            Temporada de ingresso
          </option>
          <option value="competicao">
            Participantes de competição
          </option>
          {canManageAll && (
            <option value="equipe_toda">
              Equipe toda ativa (só comando)
            </option>
          )}
        </select>
      </Field>
      {pick.kind !== 'pessoas' && pick.kind !== 'equipe_toda' && (
        <Field label="Recorte do público">
          <select className={inputCls} value={pick.ref}
            onChange={(e) => onChange({ ...pick, ref: e.target.value })}>
            <option value="">Escolha</option>
            {refOptions(pick.kind).map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
      )}
      {pick.kind === 'pessoas' && (
        <div>
          <SearchBox value={query} onChange={setQuery}
            label="Buscar pessoa do público" />
          <div className="mt-2 grid max-h-48 gap-1 overflow-y-auto">
            {visibleNamed.map((member) => (
              <label key={member.id}
                className="flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-sm dark:border-carbon-700">
                <input type="checkbox" className="h-4 w-4"
                  checked={pick.namedIds.includes(member.id)}
                  onChange={(e) => onChange({
                    ...pick,
                    namedIds: e.target.checked
                      ? [...pick.namedIds, member.id]
                      : pick.namedIds.filter((id) => id !== member.id),
                  })} />
                <span>{memberDisplay(member)}</span>
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
            {visibleNamed.length} pessoa(s) ativa(s) neste recorte de
            busca, sem corte. Conta oculta fica fora das listas.
          </p>
        </div>
      )}
      <div className="rounded-lg border border-neutral-200 p-3 text-sm dark:border-carbon-700">
        <h3 className="mb-1 font-semibold">Conferência do público</h3>
        {resolvedNames.length ? (
          <>
            <p>
              {resolvedNames.length} pessoa(s). Ao abrir, vira lista
              nominal congelada; quem entrar na equipe depois só
              entra se o responsável adicionar, declarado.
            </p>
            <p className="mt-2 max-h-32 overflow-y-auto leading-relaxed">
              {resolvedNames.join(', ')}
            </p>
          </>
        ) : (
          <p className="font-semibold">
            Ninguém neste público ainda. Ajuste o recorte acima.
          </p>
        )}
        {outsideScopeNames.length > 0 && (
          <p className="mt-2 font-semibold text-red-700 dark:text-red-300">
            Fora do seu escopo: {outsideScopeNames.join(', ')}. Sem
            forms.manage_all, o formulário só alcança quem tem o
            mesmo subsistema principal que você ou participa do
            núcleo que você lidera. Vínculo secundário não basta.
          </p>
        )}
      </div>
    </div>
  );
}

// ---- módulo -----------------------------------------------------------------

interface FormEdit {
  title: string;
  description: string;
  questions: QView[];
  anonymous: boolean;
  allowEdit: boolean;
  releaseSummary: boolean;
  retentionDays: number;
  responsibleId: string;
  deadline: string;
}

const editOfForm = (form: FormView): FormEdit => ({
  title: form.title,
  description: form.description,
  questions: form.questions,
  anonymous: form.anonymous,
  allowEdit: form.allowEdit,
  releaseSummary: form.releaseSummary,
  retentionDays: form.retentionDays ?? 1095,
  responsibleId: form.responsibleId,
  deadline: deadlineInputValue(form.deadlineAt),
});

interface TemplateEdit {
  title: string;
  description: string;
  questions: QView[];
  anonymous: boolean;
  allowEdit: boolean;
  releaseSummary: boolean;
  retentionDays: number;
}

const editOfTemplate = (template: TemplateView): TemplateEdit => ({
  title: template.title,
  description: template.description,
  questions: template.questions,
  anonymous: template.anonymous,
  allowEdit: template.allowEdit,
  releaseSummary: template.releaseSummary,
  retentionDays: template.retentionDays ?? 1095,
});

function serializeState(view: StateView): FormulariosState {
  const forms = view.forms.map((form) => ({
    ...asRow(form.raw),
    id: form.id, template_id: form.templateId, title: form.title,
    description: form.description, questions: qRaws(form.questions),
    status: form.status, anonymous: form.anonymous,
    allow_edit: form.allowEdit, release_summary: form.releaseSummary,
    retention_days: form.retentionDays,
    responsible_id: form.responsibleId, deadline_at: form.deadlineAt,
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
      is_starter: template.isStarter, created_by: template.createdBy,
      created_at: template.createdAt,
    })),
    forms,
    surveys: forms,
    audience: view.audience.map((a) => ({
      form_id: a.formId, member_id: a.memberId,
      added_reason: null, last_reminded_on: a.lastRemindedOn,
      created_at: new Date(0).toISOString(),
    })),
    responses: view.responses.map((r) => ({
      id: r.id, form_id: r.formId, member_id: r.memberId,
      answers: r.answers, submitted_at: r.createdAt,
      updated_at: r.updatedAt,
    })),
    marks: view.marks.map((m) => ({
      form_id: m.formId, member_id: m.memberId, responded_at: m.at,
    })),
    drafts: view.drafts.map((d) => ({
      form_id: d.formId, member_id: d.memberId, answers: d.answers,
      updated_at: d.updatedAt,
    })),
  } as unknown as FormulariosState;
}

export function FormulariosModule({ tab }: { tab: FormulariosTab }) {
  const {
    mode, data, currentUser, gestaoNucleos, nucleoMembers, toast,
  } = useHub();
  const userId = currentUser?.id ?? null;
  const canCreate = can(currentUser, 'forms.create');
  const canManageAll = can(currentUser, 'forms.manage_all');
  const canExport = can(currentUser, 'forms.export');

  const [state, setState] = useState<FormulariosState>(
    emptyFormulariosState);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ownerRef = useRef<string | null>(null);
  const sweptForRef = useRef<string | null>(null);

  const [answerFormId, setAnswerFormId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<FormAnswers>({});
  const [draftSavedAt, setDraftSavedAt] = useState<Date | null>(null);
  const [draftSaveError, setDraftSaveError] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [submittedFormId, setSubmittedFormId] = useState<string | null>(
    null);
  const [releasedSummaryId, setReleasedSummaryId] = useState<
    string | null>(null);
  const [answerQuery, setAnswerQuery] = useState('');
  const answersDirtyRef = useRef(false);

  const [selectedFormId, setSelectedFormId] = useState<string | null>(
    null);
  const [formViewTab, setFormViewTab] = useState<
    'perguntas' | 'respostas' | 'configuracoes'>('perguntas');
  const [responsesTab, setResponsesTab] = useState<
    'resumo' | 'individuais' | 'tabela' | 'faltantes'>('resumo');
  const [formEdit, setFormEdit] = useState<FormEdit | null>(null);
  const formEditForRef = useRef<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [previewAnswers, setPreviewAnswers] = useState<FormAnswers>({});
  const [myQuery, setMyQuery] = useState('');
  const [myFilter, setMyFilter] = useState<string>('todos');
  const [audiencePick, setAudiencePick] = useState<AudiencePick>({
    kind: 'pessoas', ref: '', namedIds: [],
  });
  const [addPick, setAddPick] = useState<AudiencePick>({
    kind: 'pessoas', ref: '', namedIds: [],
  });
  const [individualIndex, setIndividualIndex] = useState(0);
  const [anonByForm, setAnonByForm] = useState<
    Record<string, ResponseView[]>>({});
  const [anonCountByForm, setAnonCountByForm] = useState<
    Record<string, number>>({});
  const anonFetchedRef = useRef<Set<string>>(new Set());

  const [selectedTemplateId, setSelectedTemplateId] = useState<
    string | null>(null);
  const [templateEdit, setTemplateEdit] = useState<TemplateEdit | null>(
    null);
  const templateEditForRef = useRef<string | null>(null);
  const [templateQuery, setTemplateQuery] = useState('');
  const [templateFilter, setTemplateFilter] = useState<string>('todos');
  const [templatePreview, setTemplatePreview] = useState(false);

  const view = useMemo(() => stateView(state), [state]);
  const membersById = useMemo(
    () => new Map(data.members.map((m) => [m.id, m])), [data.members]);
  const memberName = useCallback(
    (id?: string | null) => memberDisplay(id ? membersById.get(id) : null),
    [membersById]);
  const activeMembers = useMemo(
    () => visibleMembers(data.members, currentUser?.id)
      .filter((m) => m.status === 'ativo'),
    [data.members, currentUser?.id]);
  const audienceMembers = useMemo(() => activeMembers.map((member) => ({
    id: member.id, status: member.status,
    roles: member.roles as string[],
    subsystem_ids: member.subsystem_ids,
    primary_subsystem_id: member.primary_subsystem_id,
    nucleo_ids: (() => {
      const link = singleNucleoLink(nucleoMembers, member.id);
      return link ? [link.nucleo_id] : [];
    })(),
    entry_season_id: member.entry_season_id,
    entry_year: member.entry_year,
  })), [activeMembers, nucleoMembers]);

  const resolvePick = useCallback((pick: AudiencePick): string[] =>
    resolveAudience(pick.kind, pick.ref || null, audienceMembers,
      data.competition_participants, pick.namedIds),
  [audienceMembers, data.competition_participants]);
  const outsideScope = useCallback((ids: string[]): string[] => {
    if (canManageAll || !currentUser) return [];
    return ids.filter((id) => {
      const member = audienceMembers.find((m) => m.id === id);
      return !member || !signatureSharesScope(currentUser, member, {
        nucleos: gestaoNucleos, nucleoMembers,
        subsystems: data.subsystems,
      });
    });
  }, [canManageAll, currentUser, audienceMembers, gestaoNucleos,
    nucleoMembers, data.subsystems]);
  const refOptions = useCallback((kind: AudienceKind) => {
    switch (kind) {
      case 'subsistema':
        return data.subsystems.map((s) => ({ id: s.id, label: s.name }));
      case 'nucleo':
        return gestaoNucleos.map((n) => ({ id: n.id, label: n.name }));
      case 'cargo':
        return ['capitania', 'vice-capitania', 'gerente',
          'lider_subsistema', 'membro', 'trainee', 'orientador']
          .map((role) => ({ id: role, label: roleLabel(role) }));
      case 'temporada_ingresso':
        return data.seasons.map((s) => ({
          id: s.id, label: `${s.name} (${s.year})`,
        }));
      case 'competicao':
        return data.competitions.map((c) => ({ id: c.id, label: c.name }));
      default:
        return [];
    }
  }, [data.subsystems, data.seasons, data.competitions, gestaoNucleos]);

  // ---- carga ---------------------------------------------------------------

  const loadDemo = useCallback((): FormulariosState => {
    try {
      const raw = window.localStorage.getItem(FORMULARIOS_DEMO_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as FormulariosState;
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch { /* seed abaixo */ }
    let seed: FormulariosState;
    try {
      seed = formulariosDemoSeed(userId ?? '',
        activeMembers.map((m) => m.id));
    } catch {
      seed = emptyFormulariosState();
    }
    const seedView = stateView(seed);
    if (!seedView.templates.length) {
      try {
        seedView.templates = arr(starterFormTemplates()).map((item, i) => {
          const template = templateView(item as FormTemplate);
          return {
            ...template,
            id: template.id || uid(`modelo-partida-${i}`),
            status: 'rascunho' as FormTemplateStatus,
            isStarter: true,
            createdAt: template.createdAt || new Date().toISOString(),
          };
        });
        seed = serializeState(seedView);
      } catch { /* seed sem modelos de partida */ }
    }
    try {
      window.localStorage.setItem(
        FORMULARIOS_DEMO_KEY, JSON.stringify(seed));
    } catch { /* memória basta */ }
    return seed;
  }, [activeMembers, userId]);

  const saveDemo = useCallback((next: FormulariosState) => {
    try {
      window.localStorage.setItem(
        FORMULARIOS_DEMO_KEY, JSON.stringify(next));
    } catch { /* memória basta */ }
  }, []);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setLoadError(null);
    if (mode === 'demo') {
      const demoView = stateView(loadDemo());
      let changed = false;
      for (const form of demoView.forms) {
        if (formOverdue(form)) {
          form.status = 'fechado' as FormStatus;
          form.closedAt = new Date().toISOString();
          changed = true;
        }
      }
      const demo = serializeState(demoView);
      if (changed) saveDemo(demo);
      setState(demo);
      setLoading(false);
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setLoadError('Conexão com o banco indisponível nesta tela.');
      setLoading(false);
      return;
    }
    let sweepWarning: string | null = null;
    if (sweptForRef.current !== userId) {
      sweptForRef.current = userId;
      const sweep = await supabase.rpc('form_sweep_deadlines');
      if (sweep.error && isMissingFormularios(sweep.error)) {
        sweepWarning = MISSING_FORMULARIOS;
      }
    }
    const [templates, forms, audience, responses, marks, drafts] =
      await Promise.all([
        supabase.from('form_templates').select('*')
          .order('created_at', { ascending: false }).limit(500),
        supabase.from('form_surveys').select('*')
          .order('created_at', { ascending: false }).limit(500),
        supabase.from('form_audience').select('*').limit(10000),
        supabase.from('form_responses').select('*')
          .order('submitted_at', { ascending: true }).limit(5000),
        supabase.from('form_response_marks').select('*').limit(10000),
        supabase.from('form_drafts').select('*').limit(500),
      ]);
    const firstError = templates.error ?? forms.error ?? audience.error
      ?? responses.error ?? marks.error ?? drafts.error;
    if (firstError) {
      setLoadError(isMissingFormularios(firstError)
        ? MISSING_FORMULARIOS
        : `Erro ao carregar formulários e pesquisas: ${firstError.message}`);
      setState(emptyFormulariosState());
      setLoading(false);
      return;
    }
    const rows = (res: { data: unknown }) =>
      (Array.isArray(res.data) ? res.data : []) as Record<string, unknown>[];
    setState({
      templates: rows(templates).map(normalizeTemplate),
      forms: rows(forms).map(normalizeForm),
      surveys: rows(forms).map(normalizeForm),
      audience: rows(audience).map(normalizeAudience),
      responses: rows(responses).map(normalizeResponse),
      marks: rows(marks).map(normalizeMark),
      drafts: rows(drafts).map(normalizeDraft),
    } as unknown as FormulariosState);
    if (sweepWarning) setLoadError(sweepWarning);
    setLoading(false);
  }, [mode, userId, loadDemo, saveDemo]);

  useEffect(() => {
    if (ownerRef.current !== userId) {
      ownerRef.current = userId;
      setState(emptyFormulariosState());
      setAnswerFormId(null);
      setSelectedFormId(null);
      setSelectedTemplateId(null);
      setFormEdit(null);
      setTemplateEdit(null);
      formEditForRef.current = null;
      templateEditForRef.current = null;
      setAnonByForm({});
      setAnonCountByForm({});
      anonFetchedRef.current = new Set();
      sweptForRef.current = null;
    }
    void load();
  }, [userId, load]);

  // ---- escrita: RPC ou espelho demo ----------------------------------------

  const rpc = useCallback(async (
    name: string, args: Record<string, unknown>, success?: string,
    options: { reload?: boolean } = {},
  ): Promise<{ ok: boolean; data?: unknown }> => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      toast('Conexão indisponível.', 'erro');
      return { ok: false };
    }
    setBusy(true);
    const { data: result, error } = await supabase.rpc(name, args);
    setBusy(false);
    if (error) {
      toast(isMissingFormularios(error)
        ? MISSING_FORMULARIOS : error.message, 'erro');
      return { ok: false };
    }
    if (success) toast(success);
    if (options.reload !== false) await load();
    return { ok: true, data: result };
  }, [load, toast]);

  const demoMutate = useCallback((
    mutate: (draft: StateView) => string | null, success?: string,
  ): boolean => {
    const draft = stateView(
      JSON.parse(JSON.stringify(loadDemo())) as FormulariosState);
    const error = mutate(draft);
    if (error) { toast(error, 'erro'); return false; }
    const next = serializeState(draft);
    saveDemo(next);
    setState(next);
    if (success) toast(success);
    return true;
  }, [loadDemo, saveDemo, toast]);

  const resultId = (data: unknown): string | null => {
    if (typeof data === 'string') return data;
    const row = asRow(Array.isArray(data) ? data[0] : data);
    return str(row, 'id', 'form_id', 'template_id') || null;
  };

  // ---- recortes --------------------------------------------------------------

  const formById = useMemo(
    () => new Map(view.forms.map((f) => [f.id, f])), [view.forms]);
  const myAudienceFormIds = useMemo(() => new Set(view.audience
    .filter((a) => a.memberId === userId).map((a) => a.formId)),
  [view.audience, userId]);
  const myMark = useCallback((formId: string) => view.marks
    .find((m) => m.formId === formId && m.memberId === userId),
  [view.marks, userId]);
  const myDraft = useCallback((formId: string) => view.drafts
    .find((d) => d.formId === formId && d.memberId === userId),
  [view.drafts, userId]);
  const myResponse = useCallback((formId: string) => view.responses
    .find((r) => r.formId === formId && r.memberId === userId),
  [view.responses, userId]);
  const responsesOf = useCallback((form: FormView): ResponseView[] => {
    const fetched = anonByForm[form.id];
    if (fetched && (form.anonymous
      || !view.responses.some((r) => r.formId === form.id
        && r.memberId && r.memberId !== userId))) return fetched;
    if (form.anonymous) {
      return view.responses
        .filter((r) => r.formId === form.id && !r.memberId)
        .map((r) => ({ ...r, createdAt: '', updatedAt: '' }));
    }
    return view.responses.filter((r) => r.formId === form.id);
  }, [view.responses, anonByForm, userId]);

  const fetchAnonymous = useCallback(async (form: FormView) => {
    if (mode === 'demo') return;
    if (anonFetchedRef.current.has(form.id)) return;
    anonFetchedRef.current.add(form.id);
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { data: result, error } = await supabase.rpc(
      form.anonymous ? 'form_get_anonymous_responses'
        : 'form_get_released_responses',
      { p_form_id: form.id });
    if (error) {
      // Abaixo do mínimo o servidor recusa e diz quantas são:
      // a tela declara a contagem sem abrir resumo nenhum.
      const countMatch = /agora sao (\d+)|agora são (\d+)/
        .exec(error.message ?? '');
      if (countMatch) {
        setAnonCountByForm((prev) => ({
          ...prev,
          [form.id]: Number(countMatch[1] ?? countMatch[2]),
        }));
        return;
      }
      anonFetchedRef.current.delete(form.id);
      if (!isMissingFormularios(error)) toast(error.message, 'erro');
      return;
    }
    // A RPC devolve só as respostas, sem pessoa e sem horário,
    // em ordem embaralhada.
    const rows = arr(result).map((row, index) => {
      const item = asRow(row);
      const answers = item.answers && typeof item.answers === 'object'
        ? item.answers : item;
      return responseView(normalizeResponse({
        id: `anonima-${index}`, form_id: form.id, member_id: null,
        answers, submitted_at: '', updated_at: '',
      }));
    });
    setAnonByForm((prev) => ({
      ...prev,
      [form.id]: rows.map((r) => ({
        ...r, memberId: null, createdAt: '', updatedAt: '',
      })),
    }));
  }, [mode, toast]);

  const managedForms = useMemo(() => view.forms.filter((form) =>
    canManageAll || form.createdBy === userId
    || form.responsibleId === userId),
  [view.forms, canManageAll, userId]);
  const canCommand = useCallback((form: FormView) =>
    canManageAll || form.responsibleId === userId,
  [canManageAll, userId]);

  const dueSoonIds = useMemo(() => {
    const local = new Set(view.forms
      .filter((form) => myAudienceFormIds.has(form.id)
        && isOpenStatus(form.status) && form.deadlineAt
        && new Date(form.deadlineAt).getTime() - Date.now()
          < 3 * 24 * 60 * 60 * 1000)
      .map((form) => form.id));
    try {
      const count = dueSoonForms(
        view.forms.map((f) => f.raw),
        view.audience.map((a) => ({
          id: a.id, form_id: a.formId, member_id: a.memberId,
        })) as unknown as FormAudienceRow[],
        view.marks.map((m) => ({
          form_id: m.formId, member_id: m.memberId,
          responded_at: m.at,
        })) as unknown as FormMark[],
        userId as string,
      );
      void count;
    } catch { /* recorte local */ }
    return local;
  }, [view, myAudienceFormIds, userId]);

  // ---- responder -------------------------------------------------------------

  const answerForm = answerFormId
    ? formById.get(answerFormId) ?? null : null;

  const openAnswer = (form: FormView) => {
    const draft = myDraft(form.id);
    const own = !form.anonymous ? myResponse(form.id) : undefined;
    setAnswers(draft?.answers ?? own?.answers ?? {});
    setDraftSavedAt(draft?.updatedAt ? new Date(draft.updatedAt) : null);
    setDraftSaveError(false);
    answersDirtyRef.current = false;
    setSubmittedFormId(null);
    setAnswerFormId(form.id);
  };

  const persistDraft = useCallback(async (
    formId: string, snapshot: FormAnswers,
  ): Promise<boolean> => {
    if (!userId) return false;
    if (mode === 'demo') {
      return demoMutate((draft) => {
        const existing = draft.drafts.find(
          (d) => d.formId === formId && d.memberId === userId);
        if (existing) {
          existing.answers = snapshot;
          existing.updatedAt = new Date().toISOString();
        } else {
          draft.drafts.push({
            formId, memberId: userId, answers: snapshot,
            updatedAt: new Date().toISOString(),
          });
        }
        return null;
      });
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return false;
    const { error } = await supabase.rpc('form_save_draft', {
      p_form_id: formId, p_answers: snapshot,
    });
    if (error) {
      if (isMissingFormularios(error)) toast(MISSING_FORMULARIOS, 'erro');
      return false;
    }
    return true;
  }, [mode, userId, demoMutate, toast]);

  // Rascunho salvo sozinho: preencher grava sem botão e sem enviar.
  // Falha é declarada na tela, nunca fingida como salvo.
  useEffect(() => {
    if (!answerFormId || !answersDirtyRef.current) return;
    const snapshot = answers;
    const timer = window.setTimeout(() => {
      void persistDraft(answerFormId, snapshot).then((ok) => {
        answersDirtyRef.current = false;
        setDraftSaveError(!ok);
        if (ok) setDraftSavedAt(new Date());
      });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [answers, answerFormId, persistDraft]);

  const submitAnswers = async () => {
    if (!answerForm || !userId) return;
    const errors = answerErrors(answerForm.questions, answers);
    if (errors.length) { toast(errors[0], 'erro'); return; }
    setConfirmSubmit(false);
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const form = draft.forms.find((f) => f.id === answerForm.id);
        if (!form || !formAnswerable(form)) {
          return 'Este formulário não está aberto para resposta.';
        }
        if (form.anonymous) {
          draft.responses.push({
            id: uid('resposta'), formId: form.id, memberId: null,
            answers, createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        } else {
          const existing = draft.responses.find(
            (r) => r.formId === form.id && r.memberId === userId);
          if (existing && !form.allowEdit) {
            return 'Você já respondeu e este formulário não permite '
              + 'editar a resposta.';
          }
          if (existing) {
            existing.answers = answers;
            existing.updatedAt = new Date().toISOString();
          } else {
            draft.responses.push({
              id: uid('resposta'), formId: form.id, memberId: userId,
              answers, createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            });
          }
        }
        if (!draft.marks.some(
          (m) => m.formId === form.id && m.memberId === userId)) {
          draft.marks.push({
            formId: form.id, memberId: userId,
            at: new Date().toISOString(),
          });
        }
        draft.drafts = draft.drafts.filter(
          (d) => !(d.formId === form.id && d.memberId === userId));
        return null;
      }, 'Resposta enviada.');
      if (ok) setSubmittedFormId(answerForm.id);
      return;
    }
    const result = await rpc('form_submit', {
      p_form_id: answerForm.id, p_answers: answers,
    }, 'Resposta enviada.');
    if (result.ok) setSubmittedFormId(answerForm.id);
  };

  // ---- formulários: criar, salvar, abrir, comandar --------------------------

  const openFormDetail = (form: FormView) => {
    setSelectedFormId(form.id);
    setFormEdit(editOfForm(form));
    formEditForRef.current = form.id;
    setFormViewTab('perguntas');
    setResponsesTab('resumo');
    setPreview(false);
    setIndividualIndex(0);
    setAudiencePick({ kind: 'pessoas', ref: '', namedIds: [] });
    setAddPick({ kind: 'pessoas', ref: '', namedIds: [] });
  };

  const selectedForm = selectedFormId
    ? formById.get(selectedFormId) ?? null : null;

  useEffect(() => {
    if (selectedForm && formEditForRef.current !== selectedForm.id) {
      setFormEdit(editOfForm(selectedForm));
      formEditForRef.current = selectedForm.id;
    }
  }, [selectedForm]);

  useEffect(() => {
    if (selectedForm?.anonymous && formViewTab === 'respostas') {
      void fetchAnonymous(selectedForm);
    }
  }, [selectedForm, formViewTab, fetchAnonymous]);

  const createForm = async (fromTemplate?: TemplateView) => {
    if (!userId) return;
    const title = fromTemplate?.title ?? 'Novo formulário';
    const questions = fromTemplate?.questions.length
      ? fromTemplate.questions : [makeQuestion(defaultQuestionType())];
    const settings = {
      anonymous: fromTemplate?.anonymous ?? false,
      allowEdit: fromTemplate?.allowEdit ?? false,
      releaseSummary: fromTemplate?.releaseSummary ?? false,
      retentionDays: fromTemplate?.retentionDays ?? 1095,
    };
    if (mode === 'demo') {
      const id = uid('formulario');
      const ok = demoMutate((draft) => {
        draft.forms.unshift({
          id, templateId: fromTemplate?.id ?? null, title,
          description: fromTemplate?.description ?? '',
          questions: questions.map((q) => ({
            ...q, id: uid('pergunta'), key: newQuestionKey(),
            archived: false,
            addedAfterOpen: false,
          })),
          status: 'rascunho' as FormStatus,
          ...settings, responsibleId: userId, deadlineAt: null,
          createdBy: userId, createdAt: new Date().toISOString(),
          closedAt: null, lastRemindedAt: null,
          audienceDescription: '', isDemo: true,
          raw: {} as FormSurvey,
        });
        return null;
      }, fromTemplate
        ? 'Formulário rascunho criado a partir do modelo.'
        : 'Formulário rascunho criado.');
      if (ok) {
        const created = stateView(
          JSON.parse(JSON.stringify(loadDemo())) as FormulariosState)
          .forms.find((f) => f.id === id);
        if (created) openFormDetail(created);
      }
      return;
    }
    const result = await rpc('form_create', {
      p_title: title,
      p_description: fromTemplate?.description ?? '',
      p_questions: qRaws(questions),
      p_anonymous: settings.anonymous,
      p_allow_edit: settings.allowEdit,
      p_release_summary: settings.releaseSummary,
      p_retention_days: settings.retentionDays,
      p_responsible_id: userId,
      p_deadline_at: null,
      p_template_id: fromTemplate?.id ?? null,
    }, fromTemplate
      ? 'Formulário rascunho criado a partir do modelo.'
      : 'Formulário rascunho criado.');
    const id = resultId(result.data);
    if (result.ok && id) setSelectedFormId(id);
  };

  const saveForm = async (
    form: FormView, edit: FormEdit, quiet = false,
  ): Promise<boolean> => {
    const errors = questionErrors(edit.questions);
    if (!edit.title.trim()) errors.unshift('Dê um título ao formulário.');
    if (errors.length) { toast(errors[0], 'erro'); return false; }
    if (mode === 'demo') {
      return demoMutate((draft) => {
        const target = draft.forms.find((f) => f.id === form.id);
        if (!target) return 'Formulário não encontrado no demo.';
        target.title = edit.title.trim();
        target.description = edit.description;
        target.questions = edit.questions;
        target.anonymous = edit.anonymous;
        target.allowEdit = edit.allowEdit;
        target.releaseSummary = edit.releaseSummary;
        target.retentionDays = edit.retentionDays;
        target.responsibleId = edit.responsibleId || target.responsibleId;
        target.deadlineAt = edit.deadline
          ? deadlineFromInput(edit.deadline) : null;
        return null;
      }, quiet ? undefined : 'Rascunho salvo.');
    }
    if (isArchivedStatus(form.status)) {
      toast('Formulário arquivado não edita.', 'erro');
      return false;
    }
    const updateArgs = {
      p_form_id: form.id,
      p_title: edit.title.trim(),
      p_description: edit.description,
      p_questions: qRaws(edit.questions),
      p_anonymous: edit.anonymous,
      p_allow_edit: edit.allowEdit,
      p_release_summary: edit.releaseSummary,
      p_retention_days: edit.retentionDays,
      p_responsible_id: edit.responsibleId || form.responsibleId,
      p_deadline_at: edit.deadline
        ? deadlineFromInput(edit.deadline) : null,
    };
    if (isDraftStatus(form.status)) {
      const updated = await rpc('form_update', updateArgs,
        quiet ? undefined : 'Rascunho salvo.');
      return updated.ok;
    }
    // Aberto ou fechado: pergunta salva pela RPC própria, que
    // arquiva respondida em vez de apagar e declara acréscimo.
    // Configuração só muda com o formulário aberto, e só prazo,
    // editar resposta e liberar resumo.
    const saved = await rpc('form_save_questions', {
      p_form_id: form.id, p_questions: qRaws(edit.questions),
    }, undefined, { reload: !isOpenStatus(form.status) });
    if (!saved.ok) return false;
    if (!isOpenStatus(form.status)) {
      // Fechado: o servidor só aceita liberar ou recolher o
      // resumo, sem reabrir para ajustar.
      const updated = await rpc('form_update', updateArgs,
        quiet ? undefined
          : 'Perguntas salvas. No fechado, só a liberação do '
            + 'resumo muda.');
      return updated.ok;
    }
    const updated = await rpc('form_update', updateArgs,
      quiet ? undefined : 'Formulário salvo.');
    return updated.ok;
  };

  const openForm = async (form: FormView, edit: FormEdit) => {
    const ids = resolvePick(audiencePick);
    if (!ids.length) {
      toast('Escolha o público antes de abrir.', 'erro');
      return;
    }
    if (audiencePick.kind === 'equipe_toda' && !canManageAll) {
      toast('Formulário para a equipe toda é só do comando '
        + '(Capitania e Vice-capitania).', 'erro');
      return;
    }
    const outside = outsideScope(ids);
    if (outside.length) {
      toast('Público fora do seu escopo: '
        + outside.map((id) => memberName(id)).join(', ')
        + '. Sem forms.manage_all, o formulário só alcança quem tem '
        + 'o mesmo subsistema principal que você ou participa do '
        + 'núcleo que você lidera.', 'erro');
      return;
    }
    if (edit.deadline
      && deadlineFromInput(edit.deadline) <= new Date().toISOString()) {
      toast('O prazo precisa ser futuro para abrir.', 'erro');
      return;
    }
    if (!(await saveForm(form, edit, true))) return;
    const description = audiencePick.kind === 'equipe_toda'
      ? 'Equipe toda ativa'
      : audiencePick.kind === 'pessoas' ? 'Pessoas nomeadas'
        : refOptions(audiencePick.kind)
          .find((o) => o.id === audiencePick.ref)?.label
          ?? 'Público definido na abertura';
    if (mode === 'demo') {
      demoMutate((draft) => {
        const target = draft.forms.find((f) => f.id === form.id);
        if (!target) return 'Formulário não encontrado no demo.';
        target.status = 'aberto' as FormStatus;
        target.audienceDescription = description;
        target.closedAt = null;
        draft.audience = draft.audience
          .filter((a) => a.formId !== form.id);
        ids.forEach((memberId) => draft.audience.push({
          id: uid('publico'), formId: form.id, memberId,
          lastRemindedOn: null,
        }));
        return null;
      }, `Formulário aberto para ${ids.length} pessoa(s).`);
      return;
    }
    await rpc('form_open', {
      p_form_id: form.id, p_audience: ids,
    }, `Formulário aberto para ${ids.length} pessoa(s).`);
  };

  const addAudience = async (form: FormView) => {
    const existing = new Set(view.audience
      .filter((a) => a.formId === form.id).map((a) => a.memberId));
    const ids = resolvePick(addPick).filter((id) => !existing.has(id));
    if (!ids.length) {
      toast('Ninguém novo neste recorte: quem já está no público '
        + 'não entra de novo.', 'erro');
      return;
    }
    if (addPick.kind === 'equipe_toda' && !canManageAll) {
      toast('Formulário para a equipe toda é só do comando.', 'erro');
      return;
    }
    const outside = outsideScope(ids);
    if (outside.length) {
      toast('Público fora do seu escopo: '
        + outside.map((id) => memberName(id)).join(', ') + '.', 'erro');
      return;
    }
    if (mode === 'demo') {
      demoMutate((draft) => {
        ids.forEach((memberId) => draft.audience.push({
          id: uid('publico'), formId: form.id, memberId,
          lastRemindedOn: null,
        }));
        return null;
      }, `${ids.length} pessoa(s) adicionada(s) ao público.`);
      return;
    }
    await rpc('form_add_audience', {
      p_form_id: form.id, p_audience: ids,
      p_reason: 'Adicionado depois da abertura pelo responsável.',
    }, `${ids.length} pessoa(s) adicionada(s) ao público.`);
  };

  const formAction = async (
    form: FormView,
    action: 'fechar' | 'reabrir' | 'arquivar' | 'duplicar',
  ) => {
    if (mode === 'demo') {
      const copyId = uid('formulario');
      const ok = demoMutate((draft) => {
        const target = draft.forms.find((f) => f.id === form.id);
        if (!target) return 'Formulário não encontrado no demo.';
        if (action === 'fechar') {
          target.status = 'fechado' as FormStatus;
          target.closedAt = new Date().toISOString();
        } else if (action === 'reabrir') {
          target.status = 'aberto' as FormStatus;
          target.closedAt = null;
          if (target.deadlineAt
            && new Date(target.deadlineAt).getTime() <= Date.now()) {
            target.deadlineAt = null;
          }
        } else if (action === 'arquivar') {
          target.status = 'arquivado' as FormStatus;
        } else {
          draft.forms.unshift({
            ...target, id: copyId,
            title: `${target.title} (cópia)`,
            status: 'rascunho' as FormStatus,
            questions: target.questions.map((q) => ({
              ...q, id: uid('pergunta'), key: newQuestionKey(),
              archived: false,
              addedAfterOpen: false,
            })),
            deadlineAt: null, closedAt: null, lastRemindedAt: null,
            audienceDescription: '', createdBy: userId,
            responsibleId: userId ?? target.responsibleId,
            createdAt: new Date().toISOString(),
            raw: {} as FormSurvey,
          });
        }
        return null;
      }, action === 'fechar' ? 'Formulário fechado.'
        : action === 'reabrir' ? 'Formulário reaberto.'
          : action === 'arquivar'
            ? 'Formulário arquivado, sem apagar resposta.'
            : 'Formulário duplicado como rascunho.');
      if (ok && action === 'duplicar') setSelectedFormId(copyId);
      return;
    }
    const rpcName = action === 'fechar' ? 'form_close'
      : action === 'reabrir' ? 'form_reopen'
        : action === 'arquivar' ? 'form_archive' : 'form_duplicate';
    const args: Record<string, unknown> = { p_form_id: form.id };
    if (action === 'reabrir') {
      args.p_deadline_at = formEdit?.deadline
        ? deadlineFromInput(formEdit.deadline) : null;
    }
    const result = await rpc(rpcName, args,
      action === 'fechar' ? 'Formulário fechado.'
        : action === 'reabrir' ? 'Formulário reaberto.'
          : action === 'arquivar'
            ? 'Formulário arquivado, sem apagar resposta.'
            : 'Formulário duplicado como rascunho.');
    if (result.ok && action === 'duplicar') {
      const id = resultId(result.data);
      if (id) setSelectedFormId(id);
      else setSelectedFormId(null);
    }
  };

  const remind = async (form: FormView) => {
    const missing = missingIdsOf(form, view.audience, view.marks);
    if (!missing.length) {
      toast('Ninguém faltando: todo o público já respondeu.');
      return;
    }
    if (mode === 'demo') {
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Bahia',
      }).format(new Date());
      const last = form.lastRemindedAt
        ? new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Bahia',
        }).format(new Date(form.lastRemindedAt)) : null;
      if (last === today) {
        toast('Lembrete já enviado hoje. O lembrete trava uma vez '
          + 'por dia.', 'erro');
        return;
      }
      demoMutate((draft) => {
        const target = draft.forms.find((f) => f.id === form.id);
        if (target) target.lastRemindedAt = new Date().toISOString();
        return null;
      }, `Lembrete registrado para ${missing.length} faltante(s) `
        + 'no demo.');
      return;
    }
    await rpc('form_remind', { p_form_id: form.id },
      `Lembrete enviado para ${missing.length} faltante(s).`);
  };

  const exportResponses = async (
    form: FormView, kind: 'csv' | 'planilha',
  ) => {
    const responses = responsesOf(form);
    const questions = form.questions.filter(isAnswerableQ);
    if (form.anonymous && responses.length < ANON_MIN_RESPONSES) {
      toast(`Resumo anônimo só abre com ${ANON_MIN_RESPONSES} `
        + 'respostas. Exportação também espera o mínimo.', 'erro');
      return;
    }
    if (mode !== 'demo') {
      const logged = await rpc('form_log_export', {
        p_form_id: form.id, p_kind: kind,
      }, undefined, { reload: false });
      if (!logged.ok) return;
    }
    const headers = form.anonymous
      ? questions.map((q) => q.label)
      : ['Pessoa', 'Enviado em', ...questions.map((q) => q.label)];
    const rows = responses.map((response) => {
      const cells = questions.map(
        (q) => valueText(q, response.answers[q.key]));
      return form.anonymous ? cells : [
        memberName(response.memberId),
        response.createdAt ? fmtDateTime(response.createdAt) : '',
        ...cells,
      ];
    });
    const slug = normalizeSearchText(form.title)
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'formulario';
    if (kind === 'csv') {
      downloadCsv(`calangoverso-${slug}-respostas.csv`, headers, rows);
    } else {
      const bytes = buildXlsx([{
        name: 'Respostas',
        widths: headers.map((_, i) => (i === 0 ? 28 : 24)),
        freezeRows: 1,
        rows: [
          { cells: headers.map((h) => ({ text: h, style: 'cabecalho' as const })) },
          ...rows.map((row) => ({
            cells: row.map((cell) => ({ text: cell })),
          })),
        ],
      }]);
      downloadBlob(new Blob([bytes as BlobPart], {
        type: 'application/vnd.openxmlformats-officedocument'
          + '.spreadsheetml.sheet',
      }), `calangoverso-${slug}-respostas.xlsx`);
    }
    toast(mode === 'demo'
      ? 'Exportado no demo, sem registro real.'
      : 'Exportação registrada e arquivo baixado.');
  };

  // ---- modelos ----------------------------------------------------------------

  const selectedTemplate = selectedTemplateId
    ? view.templates.find((t) => t.id === selectedTemplateId) ?? null
    : null;

  useEffect(() => {
    if (selectedTemplate
      && templateEditForRef.current !== selectedTemplate.id) {
      setTemplateEdit(editOfTemplate(selectedTemplate));
      templateEditForRef.current = selectedTemplate.id;
    }
  }, [selectedTemplate]);

  const openTemplateDetail = (template: TemplateView) => {
    setSelectedTemplateId(template.id);
    setTemplateEdit(editOfTemplate(template));
    templateEditForRef.current = template.id;
    setTemplatePreview(false);
  };

  const createTemplate = async (starter?: TemplateView) => {
    if (!userId) return;
    const title = starter?.title ?? 'Novo modelo';
    const questions = starter?.questions.length
      ? starter.questions : [makeQuestion(defaultQuestionType())];
    if (mode === 'demo') {
      const id = uid('modelo');
      const ok = demoMutate((draft) => {
        draft.templates.unshift({
          id, title, description: starter?.description ?? '',
          questions: questions.map((q) => ({
            ...q, id: uid('pergunta'), key: newQuestionKey(),
            archived: false,
            addedAfterOpen: false,
          })),
          status: 'rascunho' as FormTemplateStatus,
          anonymous: starter?.anonymous ?? false,
          allowEdit: starter?.allowEdit ?? false,
          releaseSummary: starter?.releaseSummary ?? false,
          retentionDays: starter?.retentionDays ?? 1095,
          isStarter: Boolean(starter?.isStarter),
          createdBy: userId, createdAt: new Date().toISOString(),
          raw: {} as FormTemplate,
        });
        return null;
      }, 'Modelo rascunho criado. Revise antes de ativar.');
      if (ok) {
        const created = stateView(
          JSON.parse(JSON.stringify(loadDemo())) as FormulariosState)
          .templates.find((t) => t.id === id);
        if (created) openTemplateDetail(created);
      }
      return;
    }
    const result = await rpc('form_create_template', {
      p_title: title,
      p_description: starter?.description ?? '',
      p_questions: qRaws(questions),
      p_anonymous: starter?.anonymous ?? false,
      p_allow_edit: starter?.allowEdit ?? false,
      p_release_summary: starter?.releaseSummary ?? false,
      p_retention_days: starter?.retentionDays ?? 1095,
    }, 'Modelo rascunho criado. Revise antes de ativar.');
    const id = resultId(result.data);
    if (result.ok && id) setSelectedTemplateId(id);
  };

  const saveTemplate = async (
    template: TemplateView, edit: TemplateEdit,
  ): Promise<boolean> => {
    const errors = questionErrors(edit.questions);
    if (!edit.title.trim()) errors.unshift('Dê um título ao modelo.');
    if (errors.length) { toast(errors[0], 'erro'); return false; }
    if (mode === 'demo') {
      return demoMutate((draft) => {
        const target = draft.templates.find((t) => t.id === template.id);
        if (!target) return 'Modelo não encontrado no demo.';
        target.title = edit.title.trim();
        target.description = edit.description;
        target.questions = edit.questions;
        target.anonymous = edit.anonymous;
        target.allowEdit = edit.allowEdit;
        target.releaseSummary = edit.releaseSummary;
        target.retentionDays = edit.retentionDays;
        return null;
      }, 'Modelo salvo.');
    }
    const result = await rpc('form_update_template', {
      p_template_id: template.id,
      p_title: edit.title.trim(),
      p_description: edit.description,
      p_questions: qRaws(edit.questions),
      p_anonymous: edit.anonymous,
      p_allow_edit: edit.allowEdit,
      p_release_summary: edit.releaseSummary,
      p_retention_days: edit.retentionDays,
    }, 'Modelo salvo.');
    return result.ok;
  };

  const setTemplateStatus = async (
    template: TemplateView, status: FormTemplateStatus,
  ) => {
    if (mode === 'demo') {
      demoMutate((draft) => {
        const target = draft.templates.find((t) => t.id === template.id);
        if (!target) return 'Modelo não encontrado no demo.';
        target.status = status;
        return null;
      }, status === 'ativo' ? 'Modelo ativado.'
        : status === 'arquivado' ? 'Modelo arquivado.'
          : 'Modelo voltou para rascunho.');
      return;
    }
    await rpc('form_set_template_status', {
      p_template_id: template.id, p_status: status,
    }, status === 'ativo' ? 'Modelo ativado.'
      : status === 'arquivado' ? 'Modelo arquivado.'
        : 'Modelo voltou para rascunho.');
  };

  const starterTemplates = useMemo<TemplateView[]>(() => {
    try {
      return arr(starterFormTemplates()).map((item, i) => {
        const template = templateView(item as FormTemplate);
        return {
          ...template,
          id: template.id || `partida-${i}`,
          status: 'rascunho' as FormTemplateStatus,
          isStarter: true,
        };
      }).filter((starter) => !view.templates
        .some((t) => normalizeSearchText(t.title)
          === normalizeSearchText(starter.title)));
    } catch {
      return [];
    }
  }, [view.templates]);

  // ---- aba Para responder ------------------------------------------------------

  const myForms = useMemo(() => view.forms
    .filter((form) => myAudienceFormIds.has(form.id)
      && !isDraftStatus(form.status) && !isArchivedStatus(form.status)),
  [view.forms, myAudienceFormIds]);
  const pendingForms = myForms
    .filter((form) => isOpenStatus(form.status) && !myMark(form.id))
    .filter((form) => matches(form.title, answerQuery))
    .sort((a, b) => (a.deadlineAt ?? '9999')
      .localeCompare(b.deadlineAt ?? '9999'));
  const answeredForms = myForms
    .filter((form) => Boolean(myMark(form.id)))
    .filter((form) => matches(form.title, answerQuery))
    .sort((a, b) => (myMark(b.id)?.at ?? '')
      .localeCompare(myMark(a.id)?.at ?? ''));
  const closedUnanswered = myForms
    .filter((form) => isClosedStatus(form.status) && !myMark(form.id))
    .filter((form) => matches(form.title, answerQuery));

  const releasedForm = releasedSummaryId
    ? formById.get(releasedSummaryId) ?? null : null;

  useEffect(() => {
    if (releasedForm) void fetchAnonymous(releasedForm);
  }, [releasedForm, fetchAnonymous]);

  const renderReleasedSummary = (form: FormView) => {
    const responses = responsesOf(form);
    const count = Math.max(responses.length, view.marks
      .filter((m) => m.formId === form.id).length,
      anonCountByForm[form.id] ?? 0);
    return (
      <div className="grid gap-3">
        <button type="button" className={`${btnGhost} justify-self-start`}
          onClick={() => setReleasedSummaryId(null)}>
          <ArrowLeft size={16} aria-hidden /> Voltar
        </button>
        <div className={`${cardCls} overflow-hidden`}>
          <div className="h-2 bg-calango" aria-hidden />
          <div className="grid gap-1 p-4">
            <h2 className="font-title text-xl leading-tight">
              {form.title}
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Resumo liberado depois do fechamento, com {count}{' '}
              resposta(s). Resposta individual de outra pessoa nunca
              aparece aqui.
            </p>
          </div>
        </div>
        {form.anonymous && count < ANON_MIN_RESPONSES ? (
          <div className={warnCls} role="status">
            Resumo anônimo só abre com {ANON_MIN_RESPONSES} respostas
            para não expor grupo pequeno. Hoje são {count}.
          </div>
        ) : (
          <SummaryList form={form} responses={responses} />
        )}
      </div>
    );
  };

  const renderAnswerView = (form: FormView) => {
    const mark = myMark(form.id);
    const draft = myDraft(form.id);
    const canEdit = Boolean(mark) && form.allowEdit && !form.anonymous
      && formAnswerable(form);
    const locked = Boolean(mark) && !canEdit;
    if (submittedFormId === form.id) {
      return (
        <div className="mx-auto grid w-full max-w-3xl gap-3">
          <div className={`${cardCls} overflow-hidden`}>
            <div className="h-2 bg-calango" aria-hidden />
            <div className="grid gap-2 p-5">
              <p className="flex items-center gap-2 font-title text-2xl">
                <Check size={24} aria-hidden /> Resposta enviada
              </p>
              <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                {form.title} foi respondido.
                {form.anonymous
                  ? ' A resposta gravou sem vínculo com você; só a '
                    + 'marca de já respondeu fica registrada, em '
                    + 'registro separado.'
                  : form.allowEdit && form.deadlineAt
                    ? ` Você pode editar a resposta até ${fmtDateTime(form.deadlineAt)}.`
                    : form.allowEdit
                      ? ' Você pode editar a resposta enquanto o '
                        + 'formulário estiver aberto.'
                      : ' Este formulário não permite editar depois '
                        + 'de enviar.'}
                {form.releaseSummary
                  ? ' O resumo abre para quem respondeu depois do '
                    + 'fechamento.'
                  : ''}
              </p>
              <div className="grid gap-1.5">
                {activeQViews(form.questions).filter(isAnswerableQ)
                  .map((q) => (
                    <p key={q.key} className="text-sm">
                      <span className="font-semibold">{q.label}:</span>{' '}
                      {valueText(q, answers[q.key]) || 'sem resposta'}
                    </p>
                  ))}
              </div>
              <button type="button"
                className={`${btnPrimary} justify-self-start`}
                onClick={() => {
                  setAnswerFormId(null);
                  setSubmittedFormId(null);
                }}>
                Voltar para a lista
              </button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="grid gap-3">
        <button type="button" className={`${btnGhost} justify-self-start`}
          onClick={() => setAnswerFormId(null)}>
          <ArrowLeft size={16} aria-hidden /> Voltar
        </button>
        <AnswerForm
          title={form.title}
          description={form.description}
          questions={form.questions}
          answers={answers}
          disabled={locked || !formAnswerable(form)}
          onChange={(next) => {
            answersDirtyRef.current = true;
            setAnswers(next);
          }}
          headerExtra={(
            <div className="grid gap-2">
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Responsável {memberName(form.responsibleId)}
                {form.deadlineAt
                  ? ` · prazo ${fmtDateTime(form.deadlineAt)}`
                  : ' · sem prazo, fechamento manual'}
                {form.anonymous ? ' · resposta anônima' : ''}
              </p>
              {form.anonymous && (
                <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                  {ANON_NOTICE}
                </p>
              )}
              {mark && (
                <p className="text-sm font-semibold">
                  Você já respondeu
                  {mark.at ? ` em ${fmtDateTime(mark.at)}` : ''}.
                  {canEdit
                    ? ' Editar está ligado neste formulário.'
                    : form.anonymous
                      ? ' Resposta anônima não tem como ser editada, '
                        + 'porque não guarda vínculo com você.'
                      : ' Editar depois de enviar está desligado '
                        + 'neste formulário.'}
                </p>
              )}
              {!formAnswerable(form) && !mark && (
                <p className="text-sm font-semibold">
                  {formOverdue(form)
                    ? 'Prazo vencido: este formulário não aceita '
                      + 'mais resposta.'
                    : 'Este formulário está fechado para resposta.'}
                </p>
              )}
              {draftSaveError ? (
                <p className="text-sm font-semibold text-red-700 dark:text-red-300">
                  O rascunho não salvou. Confira a conexão e continue
                  digitando para tentar de novo.
                </p>
              ) : draftSavedAt ? (
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Rascunho salvo sozinho às{' '}
                  {draftSavedAt.toLocaleTimeString('pt-BR', {
                    timeZone: 'America/Bahia',
                    hour: '2-digit', minute: '2-digit',
                  })}. Enviar é só no botão abaixo.
                </p>
              ) : draft ? (
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Rascunho retomado de {fmtDateTime(draft.updatedAt)}.
                </p>
              ) : null}
            </div>
          )} />
        {!locked && formAnswerable(form) && (
          <div className="mx-auto flex w-full max-w-3xl flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={busy}
              onClick={() => {
                const errors = answerErrors(form.questions, answers);
                if (errors.length) { toast(errors[0], 'erro'); return; }
                setConfirmSubmit(true);
              }}>
              <Send size={16} aria-hidden />
              {mark ? 'Enviar resposta editada' : 'Enviar resposta'}
            </button>
            <button type="button" className={btnGhost}
              onClick={() => setAnswerFormId(null)}>
              Continuar depois
            </button>
          </div>
        )}
        <Modal open={confirmSubmit} title="Confirmar envio"
          onClose={() => setConfirmSubmit(false)}>
          <div className="grid gap-3">
            <p className="text-sm leading-relaxed">
              {form.anonymous
                ? 'A resposta grava sem vínculo com você e não pode '
                  + 'ser editada depois.'
                : form.allowEdit
                  ? 'Depois de enviar, você pode editar a resposta '
                    + (form.deadlineAt
                      ? `até ${fmtDateTime(form.deadlineAt)}.`
                      : 'enquanto o formulário estiver aberto.')
                  : 'Depois de enviar, não dá para editar a resposta '
                    + 'neste formulário.'}
            </p>
            <div className="grid max-h-64 gap-1.5 overflow-y-auto">
              {activeQViews(form.questions).filter(isAnswerableQ)
                .map((q) => (
                  <p key={q.key} className="text-sm">
                    <span className="font-semibold">{q.label}:</span>{' '}
                    {valueText(q, answers[q.key]) || 'sem resposta'}
                  </p>
                ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrimary}
                disabled={busy} onClick={() => void submitAnswers()}>
                <Send size={16} aria-hidden /> Enviar agora
              </button>
              <button type="button" className={btnGhost}
                onClick={() => setConfirmSubmit(false)}>
                Voltar e conferir
              </button>
            </div>
          </div>
        </Modal>
      </div>
    );
  };

  const renderParaResponder = () => {
    if (answerForm) return renderAnswerView(answerForm);
    if (releasedForm) return renderReleasedSummary(releasedForm);
    return (
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox value={answerQuery} onChange={setAnswerQuery}
            label="Buscar formulário pelo título" />
          <Pill tone={pendingForms.length ? 'yellow' : 'green'}>
            {pendingForms.length} para responder
          </Pill>
        </div>
        {pendingForms.length === 0 ? (
          <CompactEmpty title="Nada para responder agora"
            hint="Formulário aberto para você aparece aqui, por prazo. Respondido fica recolhido no fim desta aba." />
        ) : (
          <div className="grid gap-3">
            {pendingForms.map((form) => {
              const draft = myDraft(form.id);
              const overdue = formOverdue(form);
              return (
                <article key={form.id}
                  className={`${cardCls} flex flex-wrap items-start gap-3 p-4`}>
                  <div className="min-w-0 flex-1 basis-64">
                    <h3 className="font-title text-lg leading-tight">
                      {form.title}
                      {form.isDemo && mode === 'demo' ? ' [DEMO]' : ''}
                    </h3>
                    {form.description && (
                      <p className="mt-0.5 line-clamp-2 text-sm text-neutral-600 dark:text-neutral-400">
                        {form.description}
                      </p>
                    )}
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-neutral-600 dark:text-neutral-400">
                      <Clock size={14} aria-hidden />
                      {form.deadlineAt
                        ? `Prazo ${fmtDateTime(form.deadlineAt)}`
                        : 'Sem prazo'}
                      {' · '}responsável {memberName(form.responsibleId)}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {overdue ? (
                        <Pill tone="red">vencido</Pill>
                      ) : dueSoonIds.has(form.id) ? (
                        <Pill tone="yellow">vence em breve</Pill>
                      ) : (
                        <Pill tone="yellow">para responder</Pill>
                      )}
                      {draft && (
                        <Pill tone="neutral">
                          rascunho salvo{' '}
                          {fmtDateTime(draft.updatedAt)}
                        </Pill>
                      )}
                      {form.anonymous && (
                        <Pill tone="neutral">anônima</Pill>
                      )}
                    </div>
                  </div>
                  <button type="button" className={btnPrimary}
                    disabled={overdue}
                    onClick={() => openAnswer(form)}>
                    {draft ? 'Continuar resposta' : 'Responder'}
                  </button>
                </article>
              );
            })}
          </div>
        )}
        {(answeredForms.length > 0 || closedUnanswered.length > 0) && (
          <details className={`${cardCls} p-4`}>
            <summary className="cursor-pointer text-sm font-semibold">
              Respondidos e encerrados ({answeredForms.length
                + closedUnanswered.length})
            </summary>
            <div className="mt-3 grid gap-2">
              {answeredForms.map((form) => {
                const mark = myMark(form.id);
                const canEdit = form.allowEdit && !form.anonymous
                  && formAnswerable(form);
                const canSeeSummary = form.releaseSummary
                  && isClosedStatus(form.status);
                return (
                  <div key={form.id}
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                    <div className="min-w-0 flex-1 basis-56">
                      <p className="text-sm font-semibold">{form.title}</p>
                      <p className="text-xs text-neutral-600 dark:text-neutral-400">
                        Respondido
                        {mark?.at ? ` em ${fmtDateTime(mark.at)}` : ''}
                        {form.anonymous ? ' · anônima' : ''}
                        {isClosedStatus(form.status) ? ' · fechado' : ''}
                      </p>
                    </div>
                    <Pill tone="green">respondido</Pill>
                    {canEdit && (
                      <button type="button" className={btnGhost}
                        onClick={() => openAnswer(form)}>
                        Editar resposta
                      </button>
                    )}
                    {canSeeSummary && (
                      <button type="button" className={btnGhost}
                        onClick={() => setReleasedSummaryId(form.id)}>
                        <BarChart3 size={16} aria-hidden /> Ver resumo
                      </button>
                    )}
                  </div>
                );
              })}
              {closedUnanswered.map((form) => (
                <div key={form.id}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="text-sm font-semibold">{form.title}</p>
                    <p className="text-xs text-neutral-600 dark:text-neutral-400">
                      Fechou sem a sua resposta
                      {form.deadlineAt
                        ? ` · prazo era ${fmtDateTime(form.deadlineAt)}`
                        : ''}
                    </p>
                  </div>
                  <Pill tone="red">vencido</Pill>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    );
  };

  // ---- aba Meus formulários -----------------------------------------------------

  const visibleManaged = managedForms
    .filter((form) => myFilter === 'todos' || form.status === myFilter
      || (myFilter === 'aberto' && isOpenStatus(form.status))
      || (myFilter === 'fechado' && isClosedStatus(form.status)))
    .filter((form) => matches(form.title, myQuery))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const renderResponses = (form: FormView) => {
    const responses = responsesOf(form);
    const progress = progressOf(form, view.audience, view.marks,
      view.responses);
    const missing = missingIdsOf(form, view.audience, view.marks)
      .filter((id) => activeMembers.some((m) => m.id === id)
        || membersById.has(id));
    const anonCount = Math.max(responses.length, progress.responded,
      anonCountByForm[form.id] ?? 0);
    const anonLocked = form.anonymous && anonCount < ANON_MIN_RESPONSES;
    const questions = form.questions.filter(isAnswerableQ);
    const individual = responses[
      Math.min(individualIndex, Math.max(0, responses.length - 1))];
    return (
      <div className="grid gap-3">
        <div className={`${cardCls} grid gap-2 p-4`}>
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <Users size={16} aria-hidden />
            {progress.responded} de {progress.total} responderam
            ({progress.percent}%)
            {form.anonymous && <Pill tone="neutral">anônima</Pill>}
          </p>
          <ProgressBar percent={progress.percent} />
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Pessoa contada uma vez. Público nominal congelado na
            abertura
            {form.audienceDescription
              ? `: ${form.audienceDescription}` : ''}.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group"
          aria-label="Visões das respostas">
          {([
            ['resumo', 'Resumo'],
            ['individuais', 'Individuais'],
            ['tabela', 'Tabela'],
            ['faltantes', `Faltantes (${missing.length})`],
          ] as const).map(([value, label]) => (
            <button key={value} type="button"
              className={chipCls(responsesTab === value)}
              aria-pressed={responsesTab === value}
              disabled={anonLocked && value !== 'faltantes'}
              onClick={() => setResponsesTab(value)}>
              {label}
            </button>
          ))}
          <span className="ml-auto flex flex-wrap gap-1.5">
            <button type="button" className={btnGhost}
              disabled={busy || !canExport || anonLocked}
              title={canExport ? undefined
                : 'Exportar pede a permissão forms.export.'}
              onClick={() => void exportResponses(form, 'csv')}>
              <Download size={16} aria-hidden /> Exportar CSV
            </button>
            <button type="button" className={btnGhost}
              disabled={busy || !canExport || anonLocked}
              title={canExport ? undefined
                : 'Exportar pede a permissão forms.export.'}
              onClick={() => void exportResponses(form, 'planilha')}>
              <Download size={16} aria-hidden /> Planilha
            </button>
          </span>
        </div>
        {!canExport && (
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Exportar pede a permissão forms.export e fica registrado
            com quem exportou.
          </p>
        )}
        {anonLocked && responsesTab !== 'faltantes' ? (
          <div className={warnCls} role="status">
            Pesquisa anônima com {anonCount} resposta(s). O resumo só
            abre com {ANON_MIN_RESPONSES} respostas, para não expor
            grupo pequeno. Sem individuais nem tabela até o mínimo.
            Faltantes continua visível pela marca separada, sem
            ligação com a resposta.
          </div>
        ) : responsesTab === 'resumo' ? (
          <SummaryList form={form} responses={responses} />
        ) : responsesTab === 'individuais' ? (
          form.anonymous ? (
            <CompactEmpty title="Sem respostas individuais na anônima"
              hint="Mesmo acima do mínimo, a anônima mostra só resumo e tabela sem nome nem horário." />
          ) : responses.length === 0 ? (
            <CompactEmpty title="Nenhuma resposta ainda"
              hint="Quando alguém responder, a resposta individual aparece aqui, uma pessoa por vez." />
          ) : individual ? (
            <div className={`${cardCls} grid gap-3 p-4`}>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={btnGhost}
                  aria-label="Resposta anterior"
                  disabled={individualIndex <= 0}
                  onClick={() => setIndividualIndex(
                    Math.max(0, individualIndex - 1))}>
                  <ChevronLeft size={16} aria-hidden />
                </button>
                <p className="min-w-0 flex-1 text-sm font-semibold">
                  {memberName(individual.memberId)}
                  <span className="block text-xs font-normal text-neutral-600 dark:text-neutral-400">
                    {Math.min(individualIndex + 1, responses.length)} de{' '}
                    {responses.length}
                    {individual.createdAt
                      ? ` · enviado em ${fmtDateTime(individual.createdAt)}`
                      : ''}
                  </span>
                </p>
                <button type="button" className={btnGhost}
                  aria-label="Próxima resposta"
                  disabled={individualIndex >= responses.length - 1}
                  onClick={() => setIndividualIndex(
                    Math.min(responses.length - 1, individualIndex + 1))}>
                  <ChevronRight size={16} aria-hidden />
                </button>
              </div>
              <div className="grid gap-2">
                {questions.map((q) => (
                  <div key={q.key}
                    className="rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                    <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                      {q.label}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap text-sm">
                      {valueText(q, individual.answers[q.key])
                        || 'sem resposta'}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null
        ) : responsesTab === 'tabela' ? (
          responses.length === 0 ? (
            <CompactEmpty title="Nenhuma resposta ainda"
              hint="A tabela aparece aqui conforme as respostas chegam." />
          ) : (
            <div className={`${cardCls} overflow-x-auto p-0`}>
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-carbon-700">
                    {!form.anonymous && (
                      <th className="px-3 py-2 font-semibold">Pessoa</th>
                    )}
                    {!form.anonymous && (
                      <th className="px-3 py-2 font-semibold">
                        Enviado em
                      </th>
                    )}
                    {questions.map((q) => (
                      <th key={q.key} className="px-3 py-2 font-semibold">
                        {q.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {responses.map((response) => (
                    <tr key={response.id}
                      className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
                      {!form.anonymous && (
                        <td className="px-3 py-2">
                          {memberName(response.memberId)}
                        </td>
                      )}
                      {!form.anonymous && (
                        <td className="whitespace-nowrap px-3 py-2">
                          {response.createdAt
                            ? fmtDateTime(response.createdAt) : ''}
                        </td>
                      )}
                      {questions.map((q) => (
                        <td key={q.key} className="px-3 py-2">
                          {valueText(q, response.answers[q.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {form.anonymous && (
                <p className="px-3 py-2 text-xs text-neutral-600 dark:text-neutral-400">
                  Tabela anônima sem nome nem horário, mesmo acima do
                  mínimo de {ANON_MIN_RESPONSES} respostas.
                </p>
              )}
            </div>
          )
        ) : (
          <div className="grid gap-3">
            <div className={`${cardCls} grid gap-2 p-4`}>
              <p className="text-sm font-semibold">
                {missing.length} faltante(s)
              </p>
              {missing.length === 0 ? (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Todo o público já respondeu.
                </p>
              ) : (
                <ul className="grid gap-1">
                  {missing.map((id) => (
                    <li key={id}
                      className="rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
                      {memberName(id)}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={btnPrimary}
                  disabled={busy || !missing.length
                    || !isOpenStatus(form.status)
                    || !canCommand(form)}
                  onClick={() => void remind(form)}>
                  <Bell size={16} aria-hidden />
                  Lembrar faltantes ({missing.length})
                </button>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Lembrete interno, travado uma vez por dia.
                  {form.lastRemindedAt
                    ? ` Último em ${fmtDateTime(form.lastRemindedAt)}.`
                    : ''}
                </p>
              </div>
            </div>
            {isOpenStatus(form.status) && canCommand(form) && (
              <div className={`${cardCls} grid gap-3 p-4`}>
                <h3 className="flex items-center gap-2 font-title text-lg">
                  <UserPlus size={18} aria-hidden />
                  Adicionar pessoas ao público
                </h3>
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Quem entra depois da abertura entra declarado, sem
                  mexer em quem já respondeu.
                </p>
                <AudienceBuilder
                  pick={addPick} onChange={setAddPick}
                  canManageAll={canManageAll} refOptions={refOptions}
                  namedMembers={activeMembers}
                  resolvedNames={resolvePick(addPick)
                    .map((id) => memberName(id))}
                  outsideScopeNames={outsideScope(resolvePick(addPick))
                    .map((id) => memberName(id))} />
                <button type="button"
                  className={`${btnPrimary} justify-self-start`}
                  disabled={busy}
                  onClick={() => void addAudience(form)}>
                  Adicionar ao público
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderFormDetail = (form: FormView) => {
    if (!formEdit) return null;
    const edit = formEdit;
    const command = canCommand(form);
    const canEditForm = command
      || (isDraftStatus(form.status) && form.createdBy === userId)
      || (isClosedStatus(form.status)
        && form.createdBy === userId);
    const progress = progressOf(form, view.audience, view.marks,
      view.responses);
    const answeredKeys = new Set<string>();
    responsesOf(form).forEach((response) => {
      Object.entries(response.answers).forEach(([key, value]) => {
        if (!isEmptyValue(value)) answeredKeys.add(key);
      });
    });
    const audienceIds = resolvePick(audiencePick);
    return (
      <div className="grid gap-3">
        <button type="button" className={`${btnGhost} justify-self-start`}
          onClick={() => setSelectedFormId(null)}>
          <ArrowLeft size={16} aria-hidden /> Meus formulários
        </button>
        <div className={`${cardCls} overflow-hidden`}>
          <div className="h-2 bg-calango" aria-hidden />
          <div className="grid gap-2 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={STATUS_TONE[form.status] ?? 'neutral'}>
                {statusLabel(form.status)}
              </Pill>
              {form.anonymous && <Pill tone="neutral">anônima</Pill>}
              <span className="text-sm text-neutral-600 dark:text-neutral-400">
                {progress.responded}/{progress.total} responderam
                {form.deadlineAt
                  ? ` · prazo ${fmtDateTime(form.deadlineAt)}`
                  : ' · sem prazo'}
                {' · '}responsável {memberName(form.responsibleId)}
              </span>
            </div>
            {!command && (
              <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                Você criou este formulário e indicou outro
                responsável: acompanha e exporta as respostas, sem
                comandar o formulário.
              </p>
            )}
            <div className="flex flex-wrap gap-1.5" role="group"
              aria-label="Visões do formulário">
              {([
                ['perguntas', 'Perguntas'],
                ['respostas', `Respostas (${progress.responded})`],
                ['configuracoes', 'Configurações'],
              ] as const).map(([value, label]) => (
                <button key={value} type="button"
                  className={chipCls(formViewTab === value)}
                  aria-pressed={formViewTab === value}
                  onClick={() => setFormViewTab(value)}>
                  {value === 'perguntas'
                    ? <ListChecks size={16} aria-hidden />
                    : value === 'respostas'
                      ? <BarChart3 size={16} aria-hidden />
                      : <Settings size={16} aria-hidden />}
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {formViewTab === 'perguntas' && (
          preview ? (
            <div className="grid gap-3">
              <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                Pré-visualização da tela de quem responde. Nada aqui
                grava resposta.
              </p>
              <AnswerForm title={edit.title || form.title}
                description={edit.description}
                questions={edit.questions} answers={previewAnswers}
                onChange={setPreviewAnswers} />
              <button type="button"
                className={`${btnGhost} justify-self-start`}
                onClick={() => setPreview(false)}>
                <ArrowLeft size={16} aria-hidden /> Voltar ao editor
              </button>
            </div>
          ) : (
            <div className="mx-auto grid w-full max-w-3xl gap-3">
              <div className={`${cardCls} overflow-hidden`}>
                <div className="h-2 bg-calango" aria-hidden />
                <div className="grid gap-2 p-4">
                  <input className={`${inputCls} font-title text-xl`}
                    value={edit.title} aria-label="Título do formulário"
                    placeholder="Título do formulário"
                    disabled={!canEditForm}
                    onChange={(e) => setFormEdit(
                      { ...edit, title: e.target.value })} />
                  <textarea className={inputCls} rows={2}
                    value={edit.description}
                    aria-label="Descrição do formulário"
                    placeholder="Descrição curta (opcional)"
                    disabled={!canEditForm}
                    onChange={(e) => setFormEdit(
                      { ...edit, description: e.target.value })} />
                </div>
              </div>
              <fieldset disabled={!canEditForm} className="grid gap-3">
                <QuestionEditor questions={edit.questions}
                  locked={!isDraftStatus(form.status)}
                  answeredKeys={answeredKeys}
                  markAdditions={!isDraftStatus(form.status)}
                  onChange={(questions) => setFormEdit(
                    { ...edit, questions })} />
              </fieldset>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnGhost}
                  onClick={() => {
                    setPreviewAnswers({});
                    setPreview(true);
                  }}>
                  <Eye size={16} aria-hidden /> Pré-visualizar
                </button>
                <button type="button" className={btnGhost}
                  disabled={busy || !canEditForm}
                  onClick={() => void saveForm(form, edit)}>
                  <Save size={16} aria-hidden />
                  {isDraftStatus(form.status)
                    ? 'Salvar rascunho' : 'Salvar perguntas'}
                </button>
              </div>
              {isDraftStatus(form.status) && command && (
                <div className={`${cardCls} grid gap-3 p-4`}>
                  <h3 className="font-title text-lg">
                    Abrir formulário
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Prazo (opcional)">
                      <input className={inputCls} type="datetime-local"
                      disabled={isClosedStatus(form.status)}
                        value={edit.deadline}
                        onChange={(e) => setFormEdit(
                          { ...edit, deadline: e.target.value })} />
                    </Field>
                    <Field label="Responsável">
                      <select className={inputCls}
                        value={edit.responsibleId}
                        onChange={(e) => setFormEdit(
                          { ...edit, responsibleId: e.target.value })}>
                        {activeMembers.map((member) => (
                          <option key={member.id} value={member.id}>
                            {memberDisplay(member)}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <AudienceBuilder
                    pick={audiencePick} onChange={setAudiencePick}
                    canManageAll={canManageAll} refOptions={refOptions}
                    namedMembers={activeMembers}
                    resolvedNames={audienceIds
                      .map((id) => memberName(id))}
                    outsideScopeNames={outsideScope(audienceIds)
                      .map((id) => memberName(id))} />
                  {edit.anonymous && (
                    <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                      {ANON_NOTICE} Resumo só com{' '}
                      {ANON_MIN_RESPONSES} respostas.
                    </p>
                  )}
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    Aviso interno para o público ao abrir. Sem prazo,
                    o fechamento é manual. Com prazo, fecha sozinho
                    no prazo.
                  </p>
                  <button type="button"
                    className={`${btnPrimary} justify-self-start`}
                    disabled={busy || !audienceIds.length
                      || outsideScope(audienceIds).length > 0}
                    onClick={() => void openForm(form, edit)}>
                    Abrir para {audienceIds.length} pessoa(s)
                  </button>
                </div>
              )}
            </div>
          )
        )}

        {formViewTab === 'respostas' && renderResponses(form)}

        {formViewTab === 'configuracoes' && (
          <div className="mx-auto grid w-full max-w-3xl gap-3">
            <div className={`${cardCls} grid gap-3 p-4`}>
              <h3 className="font-title text-lg">Configurações</h3>
              {(isClosedStatus(form.status)
                || isArchivedStatus(form.status)) && (
                <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                  Formulário fechado só muda a liberação do resumo,
                  sem reabrir. Prazo, editar resposta e o resto se
                  ajustam reabrindo.
                </p>
              )}
              <fieldset disabled={!canEditForm
                || isArchivedStatus(form.status)} className="grid gap-3">
                <Switch label="Resposta anônima"
                  hint={isDraftStatus(form.status)
                    ? 'A resposta grava sem vínculo com a pessoa. '
                      + `Resumo só com ${ANON_MIN_RESPONSES} respostas.`
                    : 'Anonimato não muda depois da abertura.'}
                  checked={edit.anonymous}
                  disabled={!isDraftStatus(form.status)}
                  onChange={(checked) => setFormEdit(
                    { ...edit, anonymous: checked })} />
                {edit.anonymous && (
                  <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                    {ANON_NOTICE}
                  </p>
                )}
                <Switch label="Editar a própria resposta"
                  hint="Desligado por padrão. Ligado, quem respondeu edita até o prazo. Na anônima não há edição, porque não há vínculo."
                  checked={edit.allowEdit}
                  disabled={isClosedStatus(form.status)}
                  onChange={(checked) => setFormEdit(
                    { ...edit, allowEdit: checked })} />
                <Switch label="Liberar resumo para quem respondeu"
                  hint="Desligado por padrão. Ligado, o resumo abre só depois do fechamento, nunca com resposta individual alheia."
                  checked={edit.releaseSummary}
                  onChange={(checked) => setFormEdit(
                    { ...edit, releaseSummary: checked })} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Prazo (opcional)">
                    <input className={inputCls} type="datetime-local"
                      value={edit.deadline}
                      onChange={(e) => setFormEdit(
                        { ...edit, deadline: e.target.value })} />
                  </Field>
                  <Field label="Responsável">
                    <select className={inputCls}
                      value={edit.responsibleId}
                      disabled={isClosedStatus(form.status)}
                      onChange={(e) => setFormEdit(
                        { ...edit, responsibleId: e.target.value })}>
                      {activeMembers.map((member) => (
                        <option key={member.id} value={member.id}>
                          {memberDisplay(member)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={`Retenção (${retentionText(edit.retentionDays)})`}>
                    <select className={inputCls}
                      value={edit.retentionDays}
                      disabled={isClosedStatus(form.status)}
                      onChange={(e) => setFormEdit({
                        ...edit,
                        retentionDays: Number(e.target.value),
                      })}>
                      <option value={365}>Guarda de 1 ano</option>
                      <option value={730}>Guarda de 2 anos</option>
                      <option value={1095}>Guarda de 3 anos</option>
                      <option value={1825}>Guarda de 5 anos</option>
                      <option value={3650}>Guarda de 10 anos</option>
                    </select>
                  </Field>
                </div>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Arquivar não apaga resposta. Exclusão só por decisão
                  registrada, fora desta tela.
                </p>
                <button type="button"
                  className={`${btnPrimary} justify-self-start`}
                  disabled={busy}
                  onClick={() => void saveForm(form, edit)}>
                  <Save size={16} aria-hidden /> Salvar configurações
                </button>
              </fieldset>
            </div>
            {command && (
              <div className={`${cardCls} flex flex-wrap gap-2 p-4`}>
                {isOpenStatus(form.status) && (
                  <button type="button" className={btnGhost}
                    disabled={busy}
                    onClick={() => void formAction(form, 'fechar')}>
                    <Lock size={16} aria-hidden /> Fechar agora
                  </button>
                )}
                {isClosedStatus(form.status) && (
                  <button type="button" className={btnGhost}
                    disabled={busy}
                    onClick={() => void formAction(form, 'reabrir')}>
                    <RotateCcw size={16} aria-hidden />
                    Reabrir (vale o prazo acima)
                  </button>
                )}
                <button type="button" className={btnGhost}
                  disabled={busy}
                  onClick={() => void formAction(form, 'duplicar')}>
                  <Copy size={16} aria-hidden /> Duplicar
                </button>
                {!isArchivedStatus(form.status) && (
                  <button type="button" className={btnGhost}
                    disabled={busy}
                    onClick={() => void formAction(form, 'arquivar')}>
                    <Archive size={16} aria-hidden /> Arquivar
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderMeusFormularios = () => {
    if (selectedForm) return renderFormDetail(selectedForm);
    if (!canCreate && !canManageAll && managedForms.length === 0) {
      return (
        <CompactEmpty title="Criar formulário é do comando, gerente e líder"
          hint="Quem cria alcança só o próprio escopo: mesmo subsistema principal ou núcleo que lidera. Membro que precisa levantar algo pede ao líder do subsistema. Responder não pede permissão de cargo." />
      );
    }
    const counts = {
      todos: managedForms.length,
      rascunho: managedForms
        .filter((f) => isDraftStatus(f.status)).length,
      aberto: managedForms
        .filter((f) => isOpenStatus(f.status)).length,
      fechado: managedForms
        .filter((f) => isClosedStatus(f.status)).length,
      arquivado: managedForms
        .filter((f) => isArchivedStatus(f.status)).length,
    };
    return (
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(canCreate || canManageAll) && (
            <button type="button" className={btnPrimary}
              disabled={busy} onClick={() => void createForm()}>
              <Plus size={16} aria-hidden /> Novo formulário
            </button>
          )}
          <SearchBox value={myQuery} onChange={setMyQuery}
            label="Buscar formulário pelo título" />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group"
          aria-label="Filtro de formulários">
          {([
            ['todos', `Todos (${counts.todos})`],
            ['rascunho', `Rascunhos (${counts.rascunho})`],
            ['aberto', `Abertos (${counts.aberto})`],
            ['fechado', `Fechados (${counts.fechado})`],
            ['arquivado', `Arquivados (${counts.arquivado})`],
          ] as const).map(([value, label]) => (
            <button key={value} type="button"
              className={chipCls(myFilter === value)}
              aria-pressed={myFilter === value}
              onClick={() => setMyFilter(value)}>
              {label}
            </button>
          ))}
        </div>
        {visibleManaged.length === 0 ? (
          <CompactEmpty title="Nenhum formulário neste recorte"
            hint="Crie um formulário novo ou use um modelo ativo na aba Modelos. Rascunho só você vê." />
        ) : (
          <div className="grid gap-3">
            {visibleManaged.map((form) => {
              const progress = progressOf(form, view.audience,
                view.marks, view.responses);
              return (
                <article key={form.id}
                  className={`${cardCls} flex flex-wrap items-start gap-3 p-4`}>
                  <div className="min-w-0 flex-1 basis-64">
                    <h3 className="font-title text-lg leading-tight">
                      {form.title}
                      {form.isDemo && mode === 'demo' ? ' [DEMO]' : ''}
                    </h3>
                    <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                      Responsável {memberName(form.responsibleId)}
                      {form.deadlineAt
                        ? ` · prazo ${fmtDateTime(form.deadlineAt)}`
                        : ' · sem prazo'}
                      {form.audienceDescription
                        ? ` · ${form.audienceDescription}` : ''}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Pill tone={STATUS_TONE[form.status] ?? 'neutral'}>
                        {statusLabel(form.status)}
                      </Pill>
                      {form.anonymous && (
                        <Pill tone="neutral">anônima</Pill>
                      )}
                      {formOverdue(form) && (
                        <Pill tone="red">vencido</Pill>
                      )}
                    </div>
                    {!isDraftStatus(form.status) && (
                      <div className="mt-2 grid max-w-md gap-1">
                        <ProgressBar percent={progress.percent} />
                        <p className="text-xs text-neutral-600 dark:text-neutral-400">
                          {progress.responded} de {progress.total}{' '}
                          responderam ({progress.percent}%)
                        </p>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={btnPrimary}
                      onClick={() => openFormDetail(form)}>
                      Abrir
                    </button>
                    <button type="button" className={btnGhost}
                      disabled={busy}
                      onClick={() => void formAction(form, 'duplicar')}>
                      <Copy size={16} aria-hidden /> Duplicar
                    </button>
                    {!isArchivedStatus(form.status)
                      && canCommand(form) && (
                      <button type="button" className={btnGhost}
                        disabled={busy}
                        onClick={() => void formAction(form, 'arquivar')}>
                        <Archive size={16} aria-hidden /> Arquivar
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // ---- aba Modelos --------------------------------------------------------------

  const visibleTemplates = view.templates
    .filter((t) => templateFilter === 'todos'
      || t.status === templateFilter)
    .filter((t) => matches(t.title, templateQuery))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const renderTemplateDetail = (template: TemplateView) => {
    if (!templateEdit) return null;
    const edit = templateEdit;
    return (
      <div className="grid gap-3">
        <button type="button" className={`${btnGhost} justify-self-start`}
          onClick={() => setSelectedTemplateId(null)}>
          <ArrowLeft size={16} aria-hidden /> Modelos
        </button>
        {templatePreview ? (
          <div className="grid gap-3">
            <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
              Pré-visualização do modelo. Nada aqui grava resposta.
            </p>
            <AnswerForm title={edit.title || template.title}
              description={edit.description} questions={edit.questions}
              answers={previewAnswers} onChange={setPreviewAnswers} />
            <button type="button"
              className={`${btnGhost} justify-self-start`}
              onClick={() => setTemplatePreview(false)}>
              <ArrowLeft size={16} aria-hidden /> Voltar ao editor
            </button>
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-3xl gap-3">
            <div className={`${cardCls} overflow-hidden`}>
              <div className="h-2 bg-calango" aria-hidden />
              <div className="grid gap-2 p-4">
                <div className="flex flex-wrap gap-1.5">
                  <Pill tone={STATUS_TONE[template.status] ?? 'neutral'}>
                    {templateStatusLabel(template.status)}
                  </Pill>
                  {template.isStarter && (
                    <Pill tone="yellow">
                      modelo de partida, revisar antes de ativar
                    </Pill>
                  )}
                </div>
                <input className={`${inputCls} font-title text-xl`}
                  value={edit.title} aria-label="Título do modelo"
                  placeholder="Título do modelo"
                  onChange={(e) => setTemplateEdit(
                    { ...edit, title: e.target.value })} />
                <textarea className={inputCls} rows={2}
                  value={edit.description}
                  aria-label="Descrição do modelo"
                  placeholder="Descrição curta (opcional)"
                  onChange={(e) => setTemplateEdit(
                    { ...edit, description: e.target.value })} />
              </div>
            </div>
            <QuestionEditor questions={edit.questions} locked={false}
              answeredKeys={new Set()} markAdditions={false}
              onChange={(questions) => setTemplateEdit(
                { ...edit, questions })} />
            <div className={`${cardCls} grid gap-3 p-4`}>
              <h3 className="font-title text-lg">
                Padrões do formulário criado
              </h3>
              <Switch label="Resposta anônima"
                hint={`Resumo só com ${ANON_MIN_RESPONSES} respostas.`}
                checked={edit.anonymous}
                onChange={(checked) => setTemplateEdit(
                  { ...edit, anonymous: checked })} />
              <Switch label="Editar a própria resposta"
                hint="Desligado por padrão."
                checked={edit.allowEdit}
                onChange={(checked) => setTemplateEdit(
                  { ...edit, allowEdit: checked })} />
              <Switch label="Liberar resumo para quem respondeu"
                hint="Só depois do fechamento."
                checked={edit.releaseSummary}
                onChange={(checked) => setTemplateEdit(
                  { ...edit, releaseSummary: checked })} />
              <Field label={`Retenção (${retentionText(edit.retentionDays)})`}>
                <select className={inputCls} value={edit.retentionDays}
                  onChange={(e) => setTemplateEdit({
                    ...edit, retentionDays: Number(e.target.value),
                  })}>
                  <option value={365}>Guarda de 1 ano</option>
                  <option value={730}>Guarda de 2 anos</option>
                  <option value={1095}>Guarda de 3 anos</option>
                  <option value={1825}>Guarda de 5 anos</option>
                  <option value={3650}>Guarda de 10 anos</option>
                </select>
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrimary}
                disabled={busy}
                onClick={() => void saveTemplate(template, edit)}>
                <Save size={16} aria-hidden /> Salvar modelo
              </button>
              <button type="button" className={btnGhost}
                onClick={() => {
                  setPreviewAnswers({});
                  setTemplatePreview(true);
                }}>
                <Eye size={16} aria-hidden /> Pré-visualizar
              </button>
              {template.status !== 'ativo' && (
                <button type="button" className={btnGhost}
                  disabled={busy}
                  onClick={() => void setTemplateStatus(
                    template, 'ativo' as FormTemplateStatus)}>
                  Ativar
                </button>
              )}
              {template.status === 'ativo' && (
                <button type="button" className={btnPrimary}
                  disabled={busy}
                  onClick={() => void createForm(template)}>
                  Usar modelo
                </button>
              )}
              <button type="button" className={btnGhost}
                disabled={busy}
                onClick={() => void createTemplate({
                  ...template, title: `${template.title} (cópia)`,
                })}>
                <Copy size={16} aria-hidden /> Duplicar
              </button>
              {template.status !== 'arquivado' && (
                <button type="button" className={btnGhost}
                  disabled={busy}
                  onClick={() => void setTemplateStatus(
                    template, 'arquivado' as FormTemplateStatus)}>
                  <Archive size={16} aria-hidden /> Arquivar
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderModelos = () => {
    if (selectedTemplate) return renderTemplateDetail(selectedTemplate);
    if (!canCreate && !canManageAll) {
      return (
        <CompactEmpty title="Modelos são de quem cria formulário"
          hint="Comando, gerente e líder no próprio escopo criam e usam modelos. Responder fica na aba Para responder." />
      );
    }
    const counts = {
      todos: view.templates.length,
      rascunho: view.templates
        .filter((t) => t.status === 'rascunho').length,
      ativo: view.templates.filter((t) => t.status === 'ativo').length,
      arquivado: view.templates
        .filter((t) => t.status === 'arquivado').length,
    };
    return (
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnPrimary} disabled={busy}
            onClick={() => void createTemplate()}>
            <Plus size={16} aria-hidden /> Novo modelo
          </button>
          <SearchBox value={templateQuery} onChange={setTemplateQuery}
            label="Buscar modelo pelo título" />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group"
          aria-label="Filtro de modelos">
          {([
            ['todos', `Todos (${counts.todos})`],
            ['rascunho', `Rascunhos (${counts.rascunho})`],
            ['ativo', `Ativos (${counts.ativo})`],
            ['arquivado', `Arquivados (${counts.arquivado})`],
          ] as const).map(([value, label]) => (
            <button key={value} type="button"
              className={chipCls(templateFilter === value)}
              aria-pressed={templateFilter === value}
              onClick={() => setTemplateFilter(value)}>
              {label}
            </button>
          ))}
        </div>
        {visibleTemplates.length === 0 ? (
          <CompactEmpty title="Nenhum modelo neste recorte"
            hint="Modelo em rascunho não cria formulário: revise as perguntas e ative antes de usar." />
        ) : (
          <div className="grid gap-3">
            {visibleTemplates.map((template) => (
              <article key={template.id}
                className={`${cardCls} flex flex-wrap items-start gap-3 p-4`}>
                <div className="min-w-0 flex-1 basis-64">
                  <h3 className="font-title text-lg leading-tight">
                    {template.title}
                  </h3>
                  {template.description && (
                    <p className="mt-0.5 line-clamp-2 text-sm text-neutral-600 dark:text-neutral-400">
                      {template.description}
                    </p>
                  )}
                  <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                    {template.questions.filter(isAnswerableQ).length}{' '}
                    pergunta(s) · {retentionText(template.retentionDays)}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Pill tone={STATUS_TONE[template.status] ?? 'neutral'}>
                      {templateStatusLabel(template.status)}
                    </Pill>
                    {template.isStarter && (
                      <Pill tone="yellow">modelo de partida</Pill>
                    )}
                    {template.anonymous && (
                      <Pill tone="neutral">anônima</Pill>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={btnPrimary}
                    disabled={busy || template.status !== 'ativo'}
                    title={template.status === 'ativo' ? undefined
                      : 'Ative o modelo antes de usar.'}
                    onClick={() => void createForm(template)}>
                    Usar modelo
                  </button>
                  <button type="button" className={btnGhost}
                    onClick={() => openTemplateDetail(template)}>
                    Editar
                  </button>
                  {template.status !== 'ativo' && (
                    <button type="button" className={btnGhost}
                      disabled={busy}
                      onClick={() => void setTemplateStatus(
                        template, 'ativo' as FormTemplateStatus)}>
                      Ativar
                    </button>
                  )}
                  <button type="button" className={btnGhost}
                    disabled={busy}
                    onClick={() => void createTemplate({
                      ...template, title: `${template.title} (cópia)`,
                    })}>
                    <Copy size={16} aria-hidden /> Duplicar
                  </button>
                  {template.status !== 'arquivado' && (
                    <button type="button" className={btnGhost}
                      disabled={busy}
                      onClick={() => void setTemplateStatus(
                        template, 'arquivado' as FormTemplateStatus)}>
                      <Archive size={16} aria-hidden /> Arquivar
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
        {starterTemplates.length > 0 && (
          <div className="grid gap-3">
            <h3 className="font-title text-lg">
              Modelos de partida para revisar
            </h3>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Nascem em rascunho, sem dado inventado. Crie o rascunho,
              revise as perguntas e ative antes de usar.
            </p>
            {starterTemplates.map((starter) => (
              <article key={starter.id}
                className={`${cardCls} flex flex-wrap items-start gap-3 p-4`}>
                <div className="min-w-0 flex-1 basis-64">
                  <h4 className="font-title text-lg leading-tight">
                    {starter.title}
                  </h4>
                  {starter.description && (
                    <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">
                      {starter.description}
                    </p>
                  )}
                  <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                    {starter.questions.filter(isAnswerableQ).length}{' '}
                    pergunta(s)
                  </p>
                </div>
                <button type="button" className={btnGhost}
                  disabled={busy}
                  onClick={() => void createTemplate(starter)}>
                  Criar rascunho a partir dele
                </button>
              </article>
            ))}
          </div>
        )}
      </div>
    );
  };

  // ---- raiz ---------------------------------------------------------------------

  const fallbackHeader: Record<FormulariosTab, {
    title: string; description: string;
  }> = {
    'para-responder': {
      title: 'Para responder',
      description: 'Formulários abertos para você, por prazo.',
    },
    'meus-formularios': {
      title: 'Meus formulários',
      description: 'Criar, abrir, acompanhar respostas e exportar.',
    },
    modelos: {
      title: 'Modelos',
      description: 'Modelos reutilizáveis em rascunho, ativo e arquivado.',
    },
  };
  const navHeader = tabHeader('formularios-pesquisas', tab);
  const header = navHeader.title === tab
    ? fallbackHeader[tab] : navHeader;

  return (
    <div>
      <PageHeader {...header} />
      {mode === 'demo' && (
        <p className="mb-4 text-sm text-neutral-600 dark:text-neutral-400">
          Modo demonstração: dados sintéticos marcados, guardados só
          neste navegador. Nada de dado real no demo.
        </p>
      )}
      {loadError && (
        <div className={`${warnCls} mb-4`} role="alert">{loadError}</div>
      )}
      {loading ? (
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Carregando formulários e pesquisas...
        </p>
      ) : tab === 'para-responder' ? renderParaResponder()
        : tab === 'meus-formularios' ? renderMeusFormularios()
          : renderModelos()}
    </div>
  );
}
