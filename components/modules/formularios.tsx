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
// respondeu só depois do fechamento; sem envio de arquivo. Onda
// M1: Outro com texto, validações simples, hora e data com hora,
// grade de dias e turnos configurável, matriz de escala, ordenação
// de prioridades e opções dinâmicas do cadastro vivo congeladas
// no texto ao responder. Onda M2: caminho condicional por seção,
// vaga por opção com lista de espera e promoção declarada,
// abertura agendada, lembrete programado 3 e 1 dia no teto de um
// por dia, repetir do modelo com título e datas novos, mensagem
// de confirmação própria e cópia da própria resposta. Vaga em
// pesquisa anônima é recusada, porque a promoção ligaria a
// resposta à pessoa. Onda M4: leitura profunda com cruzamento por
// subsistema principal, núcleo, cargo e temporada (anônima só
// célula mínima de 5, agregada no servidor), evolução dos envios,
// funil por seção a partir de evento mínimo sem conteúdo, tabela
// com busca, filtro, ordenação e exportação registrada do recorte
// ou do todo declarado, relatório imprimível do resumo e palavra
// frequente do texto livre declarada como contagem. Onda M3:
// resposta virando ação sempre como proposta confirmada por
// pessoa, nunca automática: disponibilidade com mapa de calor e
// recorte por subsistema virando evento no calendário com
// respondentes convidados, contagem de tamanhos com quem falta
// virando lista de compra em rascunho para revisão antes do
// pedido, ponto mais fraco do feedback virando tarefa proposta
// com título editável, responsável e prazo, presença com vaga
// alimentando o evento sem segunda lista e comparação entre
// edições do mesmo modelo com média, distribuição, variação e
// amostra declaradas. Permissão do módulo destino é conferida
// no servidor; pesquisa anônima só gera ação agregada, sem
// convite nominal nem nome de quem falta.
// Onda 0092: imagem anexada a pergunta, seção e texto de apoio e
// bloco de imagem solto, no bucket privado formularios com
// leitura só de quem já lê o formulário ou o modelo; público com
// vários recortes do mesmo tipo em união, pessoa contada uma vez,
// lista nominal congelada e cerca pessoa a pessoa como antes.
// Ondas P1 a P4: visão Público com grupos de acesso e janela
// por grupo dentro do prazo teto, adicionar, mover, retirar e
// readicionar depois de publicado só por quem comanda,
// faltantes e progresso pela janela da pessoa, anúncio antes
// opcional sem perguntas, prorrogar só faltantes, fechar e
// reabrir grupo, modelo com divisão em dias relativos e
// leitura por grupo com célula mínima na anônima. Antes da
// janela a pessoa não vê o formulário, salvo o anúncio.
// Formulário vencendo fecha pela varredura do servidor ao abrir o
// hub. Pesquisa anônima não substitui o NAAB e formulário não gera
// documento nem aceite com valor de assinatura.

import {
  Archive, ArrowLeft, BarChart3, Bell, Check, ChevronDown,
  ChevronLeft, ChevronRight, ChevronUp, Clock, Copy, Download,
  Eye, GripVertical, ImagePlus, ListChecks, Lock, Plus, Printer,
  RotateCcw,
  Save, Search, Send, Settings, Trash2, UserPlus, Users, X,
} from 'lucide-react';
import {
  useCallback, useEffect, useMemo, useRef, useState,
  type ReactNode,
} from 'react';
import {
  resolveAudienceRefs, signatureSharesScope, type AudienceKind,
} from '@/lib/assinaturas';
import {
  COVER_PHOTO_ACCEPT, optimizeCoverPhoto, storedPhotoUrl,
  uploadStoredPhoto,
} from '@/lib/cover-photo';
import { downloadCsv } from '@/lib/csv';
import { downloadBlob } from '@/lib/download';
import {
  ANON_MIN_CELL, ANON_MIN_RESPONSES, DYNAMIC_SOURCE_LABEL,
  FORM_COLLABORATOR_LABEL, FORM_CROSS_DIMENSIONS,
  FORM_CROSS_DIMENSION_LABEL, FORM_PERSON_STATE_LABEL,
  FORM_QUIZ_RELEASE_LABEL, FORM_WINDOW_LABEL,
  FORM_IMAGE_BUCKET, FORM_IMAGE_MAX_STORED_BYTES,
  FORMULARIOS_DEMO_KEY, FORM_STATUS_LABEL,
  FORM_TEMPLATE_STATUS_LABEL, OTHER_PREFIX, QUESTION_TYPE_LABEL,
  activeQuestions, answerText, audienceConference,
  audienceGroupsOf, audiencePersonState, availabilityHeatmap,
  choiceCounts, compareEditions, copyQuestionForImport,
  crossLabelOf, crossTabQuestion, defaultAudienceGroup,
  dueSoonFormIds, emptyFormulariosState, filterTableRows,
  formComboError, formFunnel, formProgress,
  formulariosDemoSeed, frequentWords, gridCellRespondents,
  groupOfAudienceRow, groupProgress, groupWindow,
  hasSlotLimits, isAnswerable, isQuizType, isCrossable,
  isOtherValue, isVirtualAudienceGroup, missingByGroup,
  missingMembers, newQuestion, nextFormMilestone,
  normalizeActionLink, normalizeAudience, normalizeAudienceGroup,
  normalizeCollaborator, normalizeDraft, normalizeForm,
  normalizeMark, normalizeProgressEvent,
  normalizeQuestionBankItem, normalizeQuizKey,
  normalizeQuizScore, normalizeResponse, normalizeSlotClaim,
  normalizeTemplate, normalizeTemplateAudienceGroups,
  otherTextOf, parsePastedOptions, pathQuestions,
  personWindow, planTemplateAudienceGroups, presenceList,
  quizResultReleased, quizSummary, responseEvolution,
  scoreQuizResponse, sectionsReached, shuffledQuizOptions,
  sortTableRows, starterQuizKeys, templateGroupsFromForm,
  validateQuizKeys, weakestPoint, windowForMember,
  pruneAnswersToPath, reconcileSlotClaims, retentionLabelForm,
  slotCounts, starterFormTemplates, summarizeQuestion,
  validateAnswers, validateQuestions,
  type DynamicOptions, type FormAnswers, type FormAnswerValue,
  type FormAudienceGroup, type FormAudienceOrigin,
  type FormAudienceRow, type FormBranchAction, type FormBranchRule,
  type FormCrossDimension, type FormCrossResult, type FormDraft,
  type FormDynamicSource, type FormFunnel, type FormMark,
  type FormActionLink, type FormCollaborator,
  type FormCollaboratorRole, type FormProgressEvent,
  type FormQuestion, type FormQuestionBankItem,
  type FormQuestionType, type FormQuizKey, type FormQuizRelease,
  type FormQuizResult, type FormQuizScore, type FormQuizSummary,
  type FormResponseRow, type FormTableRow,
  type GridHeatmap,
  type FormSlotClaim, type FormStatus, type FormSurvey,
  type FormTemplate, type FormTemplateAudienceGroup,
  type FormTemplateStatus, type FormWindow, type FormulariosState,
  type PlannedAudienceGroup, type SlotCount,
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
import { printSponsorDocument } from './documento-patrocinador';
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
  + 'aplicar as migrations de formulários e pesquisas (0085, '
  + '0087, 0088, 0089, 0090, 0091, 0092 e 0094) no Supabase '
  + 'antes do '
  + 'deploy deste '
  + 'código. '
  + 'Nada foi gravado nem fingido como lista vazia.';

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
const qRaws = (views: QView[]): FormQuestion[] => views.map(qRaw);

/** M5: gabarito em edição, por chave de pergunta. Vive fora da
 *  pergunta: quem responde lê a pergunta, nunca isto. */
interface QuizKeyEdit {
  answer: string | string[];
  points: number;
  explanation: string;
}
type QuizKeysEdit = Record<string, QuizKeyEdit>;

const quizKeysEditOf = (keys: FormQuizKey[]): QuizKeysEdit =>
  Object.fromEntries(keys.map((key) => [key.question_key, {
    answer: Array.isArray(key.answer) ? [...key.answer] : key.answer,
    points: key.points,
    explanation: key.explanation,
  }]));

const QUIZ_RELEASES: FormQuizRelease[] = [
  'apos_fechamento', 'imediato', 'manual',
];

const quizAcceptedText = (key: QuizKeyEdit): string =>
  (Array.isArray(key.answer) ? key.answer : [key.answer]).join('\n');

const quizKeysPayload = (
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

const isSection = (q: QView) => /secao|section/.test(q.type);
const isSupport = (q: QView) =>
  /apoio|support|informativo/.test(q.type);
const isImageBlock = (q: QView) => q.type === 'imagem';
const isAnswerableQ = (q: QView) =>
  !isSection(q) && !isSupport(q) && !isImageBlock(q);
const hasOptions = (q: QView) =>
  q.type === 'escolha_unica' || q.type === 'lista_suspensa'
  || q.type === 'caixas_selecao' || q.type === 'ordenacao';
const isMulti = (q: QView) => q.type === 'caixas_selecao';
const isScale = (q: QView) => q.type === 'escala';
const isMatrix = (q: QView) => q.type === 'matriz_escala';
const isGrade = (q: QView) => q.type === 'grade';
const isRanking = (q: QView) => q.type === 'ordenacao';
const isYesNo = (q: QView) => q.type === 'sim_nao';
const isAccept = (q: QView) => q.type === 'aceite';
const isLongText = (q: QView) => q.type === 'texto_longo';
const isNumber = (q: QView) => q.type === 'numero';
const isDate = (q: QView) => q.type === 'data';
const isTime = (q: QView) => q.type === 'hora';
const isDateTime = (q: QView) => q.type === 'data_hora';
const isDropdown = (q: QView) => q.type === 'lista_suspensa';
const allowsOther = (q: QView) =>
  q.type === 'escolha_unica' || q.type === 'caixas_selecao';
const allowsDynamic = (q: QView) => hasOptions(q);

/** Opções que quem responde vê: cadastro vivo quando a fonte é
 *  dinâmica, opções digitadas quando é manual. */
function resolvedOptions(
  q: QView, dynamicOptions?: DynamicOptions,
): string[] {
  if (q.dynamicSource) {
    return [...new Set(
      (dynamicOptions?.[q.dynamicSource] ?? [])
        .map((item) => item.trim()).filter(Boolean))];
  }
  return q.options.filter((option) => option.trim());
}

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
  if (isImageBlock(view)) view.required = false;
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
const imageType = (): FormQuestionType | null =>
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

function questionErrors(views: QView[]): string[] {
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

const isEmptyValue = (value: FormAnswerValue | undefined): boolean =>
  value === null || value === undefined || value === ''
  || (Array.isArray(value) && value.length === 0)
  || (typeof value === 'object'
    && (Object.keys(value).length === 0
      || Object.values(value).every(
        (entry) => Array.isArray(entry) && entry.length === 0)));

function answerErrors(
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

interface AudienceView {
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
interface ResponseView {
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
const claimView = (row: FormSlotClaim): ClaimView => ({
  formId: row.form_id, questionKey: row.question_key,
  optionValue: row.option_value, memberId: row.member_id,
  status: row.status, createdAt: row.created_at,
  promotedAt: row.promoted_at,
});
const claimRaw = (claim: ClaimView): FormSlotClaim => ({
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
const audienceRaw = (row: AudienceView): FormAudienceRow => ({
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
const surveyRaw = (form: FormView): FormSurvey => ({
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
const responseView = (row: FormResponseRow): ResponseView => {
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

interface StateView {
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

function stateView(state: FormulariosState): StateView {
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

function progressOf(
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

function missingIdsOf(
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

/** M5: configuração da conferência, igual no formulário e no
 *  modelo. Gabarito fica em cada pergunta, no editor. */
function QuizSettings({ quizMode, quizRelease, quizShuffleOptions,
  anonymous, disabled, onChange }: {
  quizMode: boolean;
  quizRelease: FormQuizRelease;
  quizShuffleOptions: boolean;
  anonymous: boolean;
  disabled?: boolean;
  onChange: (changes: {
    quizMode?: boolean;
    quizRelease?: FormQuizRelease;
    quizShuffleOptions?: boolean;
  }) => void;
}) {
  return (
    <div className="grid gap-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
      <Switch label="Modo conferência"
        hint="Confere entendimento com gabarito, ponto e explicação por pergunta de escolha, caixas, lista e texto curto. Sem nota oficial e sem ranking. Não combina com resposta anônima nem com vaga por opção."
        checked={quizMode} disabled={disabled}
        onChange={(checked) => onChange({ quizMode: checked })} />
      {quizMode && anonymous && (
        <p className="text-sm font-semibold text-red-700 dark:text-red-300">
          Conferência não combina com resposta anônima: o
          resultado de cada pessoa pede vínculo com quem
          respondeu. Desligue o anonimato ou a conferência. O
          servidor recusa a combinação.
        </p>
      )}
      {quizMode && (
        <>
          <Field label="Resultado para quem respondeu">
            <select className={inputCls} value={quizRelease}
              disabled={disabled}
              onChange={(e) => onChange({
                quizRelease: e.target.value as FormQuizRelease,
              })}>
              {QUIZ_RELEASES.map((release) => (
                <option key={release} value={release}>
                  {FORM_QUIZ_RELEASE_LABEL[release]}
                </option>
              ))}
            </select>
          </Field>
          <p className="-mt-2 text-xs text-neutral-600 dark:text-neutral-400">
            Antes da liberação, quem responde não vê ponto,
            gabarito nem explicação. Depois que o resultado
            libera, a resposta não edita nem desiste.
          </p>
          <Switch label="Embaralhar opções"
            hint="Só na conferência: cada pessoa vê as opções em uma ordem, estável para ela ao voltar ao rascunho."
            checked={quizShuffleOptions} disabled={disabled}
            onChange={(checked) => onChange({
              quizShuffleOptions: checked,
            })} />
        </>
      )}
    </div>
  );
}

// ---- responder: um cartão por pergunta ------------------------------------

/** Contagem de vaga declarada ao lado da opção: limite,
 *  confirmadas, espera e a própria situação, sem nome alheio. */
function slotLabel(
  counts: SlotCount[] | undefined, questionKey: string,
  option: string,
): string | null {
  const count = counts?.find((item) =>
    item.question_key === questionKey
    && item.option_value === option);
  if (!count) return null;
  const base = count.confirmed >= count.limit
    ? `lotado, ${count.confirmed} de ${count.limit} vaga(s)`
      + (count.waiting
        ? `, ${count.waiting} na lista de espera` : '')
    : `${count.confirmed} de ${count.limit} vaga(s) ocupada(s)`
      + (count.waiting
        ? `, ${count.waiting} na lista de espera` : '');
  if (count.own_status === 'confirmada') {
    return `${base}. Sua vaga está confirmada.`;
  }
  if (count.own_status === 'espera') {
    return `${base}. Você está na lista de espera, `
      + `posição ${count.own_position ?? ''}. Se abrir vaga, `
      + 'você sobe e recebe aviso interno.';
  }
  return base;
}

function AnswerField({ question, value, disabled, onChange,
  dynamicOptions, counts, shuffleSeed }: {
  question: QView;
  value: FormAnswerValue | undefined;
  disabled?: boolean;
  onChange: (value: FormAnswerValue) => void;
  dynamicOptions?: DynamicOptions;
  counts?: SlotCount[];
  /** M5: semente do embaralhar da conferência. Sem semente, a
   *  ordem é a digitada, como em qualquer pesquisa. */
  shuffleSeed?: string;
}) {
  const q = question;
  const baseOptions = resolvedOptions(q, dynamicOptions);
  const options = shuffleSeed && !q.dynamicSource
    && (q.type === 'escolha_unica' || q.type === 'lista_suspensa'
      || q.type === 'caixas_selecao')
    ? shuffledQuizOptions(baseOptions, shuffleSeed)
    : baseOptions;
  const dynamicHint = q.dynamicSource ? (
    <p className="text-xs text-neutral-600 dark:text-neutral-400">
      Opções de {DYNAMIC_SOURCE_LABEL[q.dynamicSource]
        .toLowerCase()}, do cadastro atual. A resposta guarda o
      texto escolhido, mesmo se o cadastro mudar depois.
      {options.length === 0
        ? ' O cadastro está vazio agora: avise o responsável.'
        : ''}
    </p>
  ) : null;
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
  if (isGrade(q)) {
    const grid = (value && typeof value === 'object'
      && !Array.isArray(value)
      ? value : {}) as Record<string, string[]>;
    const rows = q.rows.filter((row) => row.trim());
    const columns = q.columns.filter((column) => column.trim());
    const toggle = (row: string, column: string, checked: boolean) => {
      const picked = grid[row] ?? [];
      onChange({
        ...grid,
        [row]: checked ? [...picked, column]
          : picked.filter((item) => item !== column),
      });
    };
    const cell = (row: string, column: string) => (
      <input type="checkbox" className="h-4 w-4"
        aria-label={`${row}, ${column}`}
        checked={(grid[row] ?? []).includes(column)}
        disabled={disabled}
        onChange={(e) => toggle(row, column, e.target.checked)} />
    );
    return (
      <div className="grid gap-2">
        {(q.minSelections !== null || q.maxSelections !== null) && (
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            {q.minSelections !== null
              ? `Marque pelo menos ${q.minSelections} células. `
              : ''}
            {q.maxSelections !== null
              ? `Marque no máximo ${q.maxSelections} células.`
              : ''}
          </p>
        )}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th className="px-2 py-1.5 font-semibold">
                  <span className="sr-only">Linha</span>
                </th>
                {columns.map((column) => (
                  <th key={column}
                    className="px-2 py-1.5 text-center font-semibold">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row}
                  className="border-t border-neutral-200 dark:border-carbon-700">
                  <th className="px-2 py-2 font-semibold">{row}</th>
                  {columns.map((column) => (
                    <td key={column} className="px-2 py-2 text-center">
                      {cell(row, column)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid gap-2 md:hidden">
          {rows.map((row) => (
            <fieldset key={row}
              className="grid gap-1.5 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
              <legend className="px-1 text-sm font-semibold">
                {row}
              </legend>
              {columns.map((column) => (
                <label key={column}
                  className="flex min-h-10 items-center gap-2 text-sm">
                  {cell(row, column)}
                  <span>{column}</span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      </div>
    );
  }
  if (isMatrix(q)) {
    const matrix = (value && typeof value === 'object'
      && !Array.isArray(value)
      ? value : {}) as Record<string, number>;
    const scores: number[] = [];
    for (let v = q.scaleMin; v <= q.scaleMax; v += 1) scores.push(v);
    return (
      <div className="grid gap-2">
        {q.rows.filter((row) => row.trim()).map((row) => (
          <div key={row}
            className="grid gap-1.5 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
            <p className="text-sm font-semibold">{row}</p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup"
              aria-label={`${q.label}: ${row}`}>
              {scores.map((score) => (
                <button key={score} type="button" disabled={disabled}
                  aria-pressed={matrix[row] === score}
                  className={chipCls(matrix[row] === score)}
                  onClick={() => onChange(
                    { ...matrix, [row]: score })}>
                  {score}
                </button>
              ))}
            </div>
          </div>
        ))}
        {(q.scaleMinLabel || q.scaleMaxLabel) && (
          <p className="flex justify-between gap-3 text-xs text-neutral-600 dark:text-neutral-400">
            <span>{q.scaleMin}: {q.scaleMinLabel}</span>
            <span>{q.scaleMax}: {q.scaleMaxLabel}</span>
          </p>
        )}
      </div>
    );
  }
  if (isRanking(q)) {
    const order = Array.isArray(value) ? value : [];
    const move = (from: number, to: number) => {
      if (to < 0 || to >= order.length) return;
      const next = [...order];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      onChange(next);
    };
    if (order.length === 0) {
      return (
        <div className="grid gap-2">
          {dynamicHint}
          <ul className="grid gap-1.5">
            {options.map((option) => (
              <li key={option}
                className="rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
                {option}
              </li>
            ))}
          </ul>
          <button type="button" className={`${btnGhost} justify-self-start`}
            disabled={disabled || options.length < 2}
            onClick={() => onChange([...options])}>
            Começar ordenação
          </button>
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Depois de começar, use as setas para pôr a mais
            importante no topo.
          </p>
        </div>
      );
    }
    return (
      <div className="grid gap-2">
        {dynamicHint}
        {order.length !== options.length && (
          <p className="text-sm font-semibold text-red-700 dark:text-red-300">
            As opções mudaram desde o rascunho. Recomece a
            ordenação para ordenar a lista atual.
          </p>
        )}
        <ol className="grid gap-1.5">
          {order.map((option, index) => (
            <li key={option}
              className="flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-sm dark:border-carbon-700">
              <span className="font-semibold">{index + 1}.</span>
              <span className="min-w-0 flex-1">{option}</span>
              <button type="button" className={btnGhost}
                aria-label={`Subir ${option}`}
                disabled={disabled || index === 0}
                onClick={() => move(index, index - 1)}>
                <ChevronUp size={16} aria-hidden />
              </button>
              <button type="button" className={btnGhost}
                aria-label={`Descer ${option}`}
                disabled={disabled || index === order.length - 1}
                onClick={() => move(index, index + 1)}>
                <ChevronDown size={16} aria-hidden />
              </button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnGhost}
            disabled={disabled}
            onClick={() => onChange([...options])}>
            Recomeçar ordenação
          </button>
          {!q.required && (
            <button type="button" className={btnGhost}
              disabled={disabled} onClick={() => onChange([])}>
              Limpar ordem
            </button>
          )}
        </div>
      </div>
    );
  }
  if (isMulti(q)) {
    const selected = Array.isArray(value) ? value : [];
    const other = selected.find((item) => isOtherValue(item));
    return (
      <div className="grid gap-1.5">
        {dynamicHint}
        {(q.minSelections !== null || q.maxSelections !== null) && (
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            {q.minSelections !== null
              ? `Marque pelo menos ${q.minSelections}. ` : ''}
            {q.maxSelections !== null
              ? `Marque no máximo ${q.maxSelections}.` : ''}
          </p>
        )}
        {options.map((option) => (
          <label key={option}
            className="flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-sm dark:border-carbon-700">
            <input type="checkbox" className="h-4 w-4"
              checked={selected.includes(option)} disabled={disabled}
              onChange={(e) => onChange(e.target.checked
                ? [...selected, option]
                : selected.filter((o) => o !== option))} />
            <span>
              {option}
              {slotLabel(counts, q.key, option) && (
                <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                  {slotLabel(counts, q.key, option)}
                </span>
              )}
            </span>
          </label>
        ))}
        {q.allowOther && (
          <div className="grid gap-1.5 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4"
                checked={Boolean(other)} disabled={disabled}
                onChange={(e) => onChange(e.target.checked
                  ? [...selected, OTHER_PREFIX]
                  : selected.filter((o) => !isOtherValue(o)))} />
              <span>Outro</span>
            </label>
            {other !== undefined && (
              <input className={inputCls} disabled={disabled}
                value={otherTextOf(other)} maxLength={200}
                aria-label={`Outro em ${q.label}`}
                placeholder="Escreva o Outro"
                onChange={(e) => onChange(selected.map((item) =>
                  (isOtherValue(item)
                    ? `${OTHER_PREFIX}${e.target.value}` : item)))} />
            )}
          </div>
        )}
      </div>
    );
  }
  if (hasOptions(q) && isDropdown(q)) {
    const current = String(value ?? '');
    return (
      <div className="grid gap-1.5">
        {dynamicHint}
        <select className={inputCls} value={current}
          disabled={disabled} aria-label={q.label}
          onChange={(e) => onChange(e.target.value || null)}>
          <option value="">Escolha</option>
          {current && !options.includes(current) && (
            <option value={current}>
              {current} (resposta atual, fora do cadastro)
            </option>
          )}
          {options.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </div>
    );
  }
  if (hasOptions(q)) {
    const other = isOtherValue(value) ? value : undefined;
    const current = typeof value === 'string' && !other ? value : '';
    return (
      <div className="grid gap-1.5">
        {dynamicHint}
        <div className="grid gap-1.5" role="radiogroup"
          aria-label={q.label}>
          {current && !options.includes(current) && (
            <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
              Resposta atual: {current}. Ela saiu do cadastro:
              escolha uma opção atual para salvar de novo.
            </p>
          )}
          {options.map((option) => (
            <label key={option}
              className="flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-sm dark:border-carbon-700">
              <input type="radio" name={q.key} className="h-4 w-4"
                checked={value === option} disabled={disabled}
                onChange={() => onChange(option)} />
              <span>
                {option}
                {slotLabel(counts, q.key, option) && (
                  <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                    {slotLabel(counts, q.key, option)}
                  </span>
                )}
              </span>
            </label>
          ))}
          {q.allowOther && (
            <div className="grid gap-1.5 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
              <label className="flex min-h-10 items-center gap-2 text-sm">
                <input type="radio" name={q.key} className="h-4 w-4"
                  checked={Boolean(other)} disabled={disabled}
                  onChange={() => onChange(OTHER_PREFIX)} />
                <span>Outro</span>
              </label>
              {other !== undefined && (
                <input className={inputCls} disabled={disabled}
                  value={otherTextOf(other)} maxLength={200}
                  aria-label={`Outro em ${q.label}`}
                  placeholder="Escreva o Outro"
                  onChange={(e) => onChange(
                    `${OTHER_PREFIX}${e.target.value}`)} />
              )}
            </div>
          )}
        </div>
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
    const text = String(value ?? '');
    return (
      <div className="grid gap-1">
        <textarea className={inputCls} rows={4} disabled={disabled}
          value={text} aria-label={q.label}
          maxLength={q.maxChars ?? undefined}
          placeholder="Sua resposta"
          onChange={(e) => onChange(e.target.value)} />
        {q.maxChars !== null && (
          <p className="text-right text-xs text-neutral-600 dark:text-neutral-400">
            {[...text].length} de {q.maxChars} caracteres
          </p>
        )}
      </div>
    );
  }
  const textValue = value === null || value === undefined
    ? '' : String(value);
  return (
    <div className="grid gap-1">
      <input className={inputCls} disabled={disabled}
        type={isNumber(q) ? 'number' : isDate(q) ? 'date'
          : isTime(q) ? 'time' : isDateTime(q) ? 'datetime-local'
            : 'text'}
        step={isNumber(q)
          ? (q.numberKind === 'inteiro' ? 1 : 'any') : undefined}
        inputMode={isNumber(q)
          ? (q.numberKind === 'inteiro' ? 'numeric' : 'decimal')
          : undefined}
        min={isNumber(q) && q.minValue !== null ? q.minValue : undefined}
        max={isNumber(q) && q.maxValue !== null ? q.maxValue : undefined}
        maxLength={!isNumber(q) && !isDate(q) && !isTime(q)
          && !isDateTime(q) ? q.maxChars ?? undefined : undefined}
        value={textValue}
        aria-label={q.label} placeholder="Sua resposta"
        onChange={(e) => onChange(isNumber(q)
          ? (e.target.value === '' ? null : Number(e.target.value))
          : e.target.value)} />
      {isNumber(q) && (
        <p className="text-xs text-neutral-600 dark:text-neutral-400">
          {q.numberKind === 'inteiro'
            ? 'Número inteiro, sem casas decimais.'
            : 'Número decimal aceito.'}
          {q.minValue !== null ? ` Mínimo ${q.minValue}.` : ''}
          {q.maxValue !== null ? ` Máximo ${q.maxValue}.` : ''}
        </p>
      )}
      {!isNumber(q) && !isDate(q) && !isTime(q) && !isDateTime(q)
        && q.maxChars !== null && (
        <p className="text-right text-xs text-neutral-600 dark:text-neutral-400">
          {[...textValue].length} de {q.maxChars} caracteres
        </p>
      )}
    </div>
  );
}

/** Imagem de pergunta ou bloco (0092). No real é arquivo do
 *  bucket privado formularios e a exibição usa URL assinada
 *  curta; a policy só libera para quem já lê o formulário ou o
 *  modelo que mostra a imagem, quem enviou e o banco do escopo.
 *  No demo marcado o caminho é a data URL otimizada. Falha de
 *  leitura declara na tela, sem fingir imagem vazia. */
function FormImage({ question, className }: {
  question: QView;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(
    question.imagePath.startsWith('data:')
      ? question.imagePath : null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    setError('');
    if (!question.imagePath) {
      setUrl(null);
      return undefined;
    }
    if (question.imagePath.startsWith('data:')) {
      setUrl(question.imagePath);
      return undefined;
    }
    setUrl(null);
    storedPhotoUrl(FORM_IMAGE_BUCKET, question.imagePath)
      .then((signed) => { if (alive) setUrl(signed); })
      .catch(() => {
        if (alive) {
          setError('Não foi possível carregar esta imagem. '
            + 'Confira a conexão e recarregue a página.');
        }
      });
    return () => { alive = false; };
  }, [question.imagePath]);
  if (!question.imagePath) return null;
  if (error) {
    return (
      <p role="alert"
        className="rounded-lg border border-red-300 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:text-red-300">
        {error}
      </p>
    );
  }
  if (!url) {
    return (
      <p className="rounded-lg border border-neutral-200 px-3 py-6 text-center text-sm text-neutral-600 dark:border-carbon-700 dark:text-neutral-400">
        Carregando imagem...
      </p>
    );
  }
  return (
    // URL assinada curta do bucket privado, sem otimizador de
    // imagem do Next no caminho.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url}
      alt={question.imageAlt.trim() || question.label
        || 'Imagem do formulário'}
      loading="lazy"
      className={className
        ?? 'max-h-[32rem] w-full rounded-lg object-contain'} />
  );
}

/** Coluna central de quem responde, com progresso por seção. A
 *  mesma peça serve para pré-visualizar sem gravar. */
function AnswerForm({ title, description, questions, answers,
  disabled, onChange, headerExtra, dynamicOptions, counts,
  shuffleSeedBase }: {
  title: string;
  description: string;
  questions: QView[];
  answers: FormAnswers;
  disabled?: boolean;
  onChange: (answers: FormAnswers) => void;
  headerExtra?: ReactNode;
  dynamicOptions?: DynamicOptions;
  counts?: SlotCount[];
  /** M5: base da semente de embaralhar, só na conferência. */
  shuffleSeedBase?: string;
}) {
  // Caminho condicional: só o trecho percorrido aparece, e o
  // progresso conta só ele. Trocar a resposta que comanda o
  // caminho poda o que ficou fora, como o servidor recusa.
  const onPath = new Set(pathQuestions(qRaws(questions), answers)
    .map((item) => item.key));
  const active = activeQViews(questions)
    .filter((q) => onPath.has(q.key));
  const hasPath = questions.some((q) => q.branchRules.length);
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
              {hasPath
                ? '. Este formulário tem caminho por seção: as '
                  + 'perguntas mudam conforme a resposta.'
                : ''}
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
                {q.imagePath && (
                  <div className="mt-2">
                    <FormImage question={q} />
                  </div>
                )}
              </div>
            </div>
          );
        }
        if (isImageBlock(q)) {
          return (
            <div key={q.key} className={`${cardCls} grid gap-2 p-4`}>
              <FormImage question={q} />
              {q.label && (
                <p className="text-center text-sm text-neutral-600 dark:text-neutral-400">
                  {q.label}
                </p>
              )}
              {q.description && (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {q.description}
                </p>
              )}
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
              {q.imagePath && <FormImage question={q} />}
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
            {q.imagePath && <FormImage question={q} />}
            <AnswerField question={q} value={answers[q.key]}
              disabled={disabled} dynamicOptions={dynamicOptions}
              counts={counts}
              shuffleSeed={shuffleSeedBase
                ? `${shuffleSeedBase}:${q.key}` : undefined}
              onChange={(value) => onChange(pruneAnswersToPath(
                qRaws(questions),
                { ...answers, [q.key]: value }))} />
          </div>
        );
      })}
    </div>
  );
}

// ---- editor em cartões ------------------------------------------------------

/** Lista editável de opções, linhas ou colunas, com colar uma
 *  por linha substituindo a lista. */
function ListEditor({ label, items, onChange, disabled, addLabel,
  marker }: {
  label: string;
  items: string[];
  onChange: (items: string[]) => void;
  disabled?: boolean;
  addLabel: string;
  marker: string;
}) {
  const [pasting, setPasting] = useState(false);
  const [pasteText, setPasteText] = useState('');
  return (
    <div className="grid gap-1.5">
      <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
        {label}
      </p>
      {items.map((item, itemIndex) => (
        <div key={itemIndex} className="flex items-center gap-2">
          <span aria-hidden
            className="text-neutral-600 dark:text-neutral-400">
            {marker}
          </span>
          <input className={inputCls} value={item}
            aria-label={`${label} ${itemIndex + 1}`}
            disabled={disabled}
            onChange={(e) => onChange(items.map((o, i) =>
              (i === itemIndex ? e.target.value : o)))} />
          <button type="button" className={btnGhost}
            aria-label={`Excluir ${label} ${itemIndex + 1}`}
            disabled={disabled}
            onClick={() => onChange(
              items.filter((_, i) => i !== itemIndex))}>
            <X size={16} aria-hidden />
          </button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="button"
          className={`${btnGhost} justify-self-start`}
          disabled={disabled}
          onClick={() => onChange(
            [...items, `${addLabel} ${items.length + 1}`])}>
          <Plus size={16} aria-hidden /> Adicionar
        </button>
        <button type="button" className={btnGhost}
          disabled={disabled}
          aria-expanded={pasting}
          onClick={() => setPasting(!pasting)}>
          Colar uma por linha
        </button>
      </div>
      {pasting && (
        <div className="grid gap-2 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
          <textarea className={inputCls} rows={5} value={pasteText}
            aria-label={`Colar ${label.toLowerCase()} uma por linha`}
            placeholder={'Uma por linha\nSegunda\nTerça'}
            onChange={(e) => setPasteText(e.target.value)} />
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Aplicar substitui a lista atual pelas linhas coladas,
            sem repetidas.
          </p>
          <button type="button"
            className={`${btnPrimary} justify-self-start`}
            disabled={disabled
              || parsePastedOptions(pasteText).length === 0}
            onClick={() => {
              onChange(parsePastedOptions(pasteText));
              setPasteText('');
              setPasting(false);
            }}>
            Aplicar colagem ({parsePastedOptions(pasteText).length})
          </button>
        </div>
      )}
    </div>
  );
}

export interface ImportSource {
  title: string;
  questions: QView[];
}

function QuestionEditor({ questions, onChange, locked,
  answeredKeys, markAdditions, dynamicOptions, importSources,
  anonymous, quizMode, quizKeys, onQuizKeysChange, bankItems,
  onImportBank, onSaveToBank, onUploadImage }: {
  questions: QView[];
  onChange: (questions: QView[]) => void;
  /** Vaga não combina com anônima: o editor declara e o
   *  servidor recusa a combinação. */
  anonymous?: boolean;
  /** M5: modo conferência ligado neste formulário ou modelo. */
  quizMode?: boolean;
  quizKeys?: QuizKeysEdit;
  onQuizKeysChange?: (keys: QuizKeysEdit) => void;
  /** M5: banco de perguntas do escopo para importar cópia. */
  bankItems?: FormQuestionBankItem[];
  onImportBank?: (item: FormQuestionBankItem) => void;
  onSaveToBank?: (question: QView, key: QuizKeyEdit | null) => void;
  /** Formulário já aberto: pergunta respondida não apaga, arquiva. */
  locked: boolean;
  answeredKeys: Set<string>;
  markAdditions: boolean;
  dynamicOptions?: DynamicOptions;
  /** Modelos e formulários meus para importar pergunta. */
  importSources?: ImportSource[];
  /** 0092: envia a imagem otimizada e devolve o caminho no
   *  bucket privado, ou a data URL no demo marcado. Sem isto o
   *  anexo não é oferecido. */
  onUploadImage?: (file: File) => Promise<string>;
}) {
  const [editingKey, setEditingKey] = useState<string | null>(
    questions[0]?.key ?? null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  const [importQuery, setImportQuery] = useState('');
  const [uploadingKey, setUploadingKey] = useState<string | null>(
    null);
  const [imageError, setImageError] = useState('');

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
      rows: [...questions[index].rows],
      columns: [...questions[index].columns],
      branchRules: questions[index].branchRules
        .map((rule) => ({ ...rule })),
      slotLimits: { ...questions[index].slotLimits },
      addedAfterOpen: markAdditions,
      raw: {} as FormQuestion,
    };
    const next = [...questions];
    next.splice(index + 1, 0, copy);
    onChange(next);
    if (quizKeys?.[questions[index].key] && onQuizKeysChange) {
      onQuizKeysChange({
        ...quizKeys,
        [copy.key]: { ...quizKeys[questions[index].key] },
      });
    }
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
                        : isSupport(q) ? 'Texto de apoio'
                          : isImageBlock(q)
                            ? 'Legenda da imagem (opcional)'
                            : 'Pergunta'}
                      placeholder={isSection(q) ? 'Título da seção'
                        : isSupport(q) ? 'Texto de apoio'
                          : isImageBlock(q)
                            ? 'Legenda da imagem (opcional)'
                            : 'Pergunta'}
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
                          rows: fresh.rows.length && q.rows.length < 2
                            ? fresh.rows : q.rows,
                          columns: fresh.columns.length
                            && q.columns.length < 2
                            ? fresh.columns : q.columns,
                          scaleMin: fresh.scaleMin,
                          scaleMax: fresh.scaleMax,
                          allowOther: allowsOther(fresh)
                            ? q.allowOther : false,
                          dynamicSource: allowsDynamic(fresh)
                            ? q.dynamicSource : null,
                          branchRules: type === 'escolha_unica'
                            || type === 'lista_suspensa'
                            ? q.branchRules : [],
                          slotLimits: type === 'escolha_unica'
                            || type === 'caixas_selecao'
                            ? q.slotLimits : {},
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
                    <div className="grid gap-2 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                      <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                        {isImageBlock(q) ? 'Imagem do bloco'
                          : 'Imagem anexada'}
                      </p>
                      {q.imagePath ? (
                        <FormImage question={q}
                          className="max-h-64 w-full rounded-lg object-contain" />
                      ) : (
                        <p className="text-sm text-neutral-600 dark:text-neutral-400">
                          {isImageBlock(q)
                            ? 'Anexe a imagem deste bloco. Ela aparece entre as perguntas, sem coletar resposta.'
                            : 'Opcional. A imagem aparece junto desta pergunta para quem responde.'}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <label className={`${btnGhost} cursor-pointer`}>
                          <ImagePlus size={16} aria-hidden />
                          {uploadingKey === q.key
                            ? 'Enviando imagem...'
                            : q.imagePath
                              ? 'Trocar imagem' : 'Anexar imagem'}
                          <input type="file" className="sr-only"
                            accept={COVER_PHOTO_ACCEPT}
                            aria-label={`Anexar imagem em ${q.label || 'bloco de imagem'}`}
                            disabled={!onUploadImage
                              || uploadingKey !== null}
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file || !onUploadImage) return;
                              setUploadingKey(q.key);
                              setImageError('');
                              try {
                                const path = await onUploadImage(file);
                                patch(index, { imagePath: path });
                              } catch (error) {
                                setImageError(error instanceof Error
                                  ? error.message
                                  : 'Não foi possível enviar a imagem.');
                              } finally {
                                setUploadingKey(null);
                              }
                            }} />
                        </label>
                        {q.imagePath && (
                          <button type="button" className={btnGhost}
                            onClick={() => patch(index,
                              { imagePath: '', imageAlt: '' })}>
                            <Trash2 size={16} aria-hidden />
                            Remover imagem
                          </button>
                        )}
                      </div>
                      {q.imagePath && (
                        <Field label="Texto alternativo da imagem">
                          <input className={inputCls}
                            value={q.imageAlt} maxLength={300}
                            placeholder="Descreva a imagem para quem não a vê"
                            onChange={(e) => patch(index,
                              { imageAlt: e.target.value })} />
                        </Field>
                      )}
                      {imageError && uploadingKey === null && (
                        <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-300">
                          {imageError}
                        </p>
                      )}
                      <p className="text-xs text-neutral-600 dark:text-neutral-400">
                        JPG, PNG ou WebP de até 10 MB. A imagem é
                        otimizada no navegador e fica em arquivo
                        privado, visível só para quem já lê este
                        formulário ou modelo.
                      </p>
                    </div>
                    {hasOptions(q) && (
                      <div className="grid gap-2">
                        <Field label="Fonte das opções">
                          <select className={inputCls}
                            value={q.dynamicSource ?? ''}
                            disabled={locked && answered}
                            onChange={(e) => patch(index, {
                              dynamicSource: (e.target.value || null) as
                                FormDynamicSource | null,
                            })}>
                            <option value="">
                              Opções digitadas aqui
                            </option>
                            {(Object.keys(DYNAMIC_SOURCE_LABEL) as
                              FormDynamicSource[]).map((source) => (
                              <option key={source} value={source}>
                                {DYNAMIC_SOURCE_LABEL[source]}
                              </option>
                            ))}
                          </select>
                        </Field>
                        {q.dynamicSource ? (
                          <p className="text-sm text-neutral-600 dark:text-neutral-400">
                            {resolvedOptions(q, dynamicOptions)
                              .length} opção(ões) no cadastro agora:{' '}
                            {resolvedOptions(q, dynamicOptions)
                              .slice(0, 8).join(', ')}
                            {resolvedOptions(q, dynamicOptions)
                              .length > 8 ? ' e mais' : ''}. Quem
                            responde vê o cadastro atual e a
                            resposta guarda o texto escolhido,
                            congelado.
                          </p>
                        ) : (
                          <ListEditor
                            key={`${q.key}-opcoes`}
                            label="Opções" items={q.options}
                            addLabel="Opção"
                            marker={isMulti(q) ? '▢'
                              : isRanking(q) ? '≡' : '○'}
                            disabled={locked && answered}
                            onChange={(options) => patch(index,
                              { options })} />
                        )}
                        {allowsOther(q) && (
                          <Switch label="Outro com texto livre"
                            hint="Quem não se encaixa escreve o Outro. No resumo, os Outros agrupam com os textos."
                            checked={q.allowOther}
                            disabled={locked && answered}
                            onChange={(checked) => patch(index,
                              { allowOther: checked })} />
                        )}
                      </div>
                    )}
                    {!q.dynamicSource
                      && (q.type === 'escolha_unica'
                        || q.type === 'lista_suspensa') && (
                      <div className="grid gap-1.5 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                          Caminho por resposta
                        </p>
                        <p className="text-xs text-neutral-600 dark:text-neutral-400">
                          Vale ao fim desta seção. Sem regra, segue
                          a ordem. O servidor recusa resposta de
                          pergunta fora do caminho percorrido.
                        </p>
                        {q.options.filter((o) => o.trim())
                          .map((option) => {
                            const rule = q.branchRules.find(
                              (item) => item.option === option);
                            const value = !rule ? ''
                              : rule.action === 'secao'
                                ? `secao:${rule.target ?? ''}`
                                : rule.action;
                            const sections = questions
                              .slice(index + 1)
                              .filter((item) => isSection(item)
                                && !item.archived);
                            return (
                              <div key={option}
                                className="flex flex-wrap items-center gap-2">
                                <span className="min-w-0 flex-1 basis-32 text-sm">
                                  Se responder {option}
                                </span>
                                <select className={`${inputCls} w-full sm:w-64`}
                                  aria-label={`Caminho se responder ${option} em ${q.label}`}
                                  value={value}
                                  disabled={locked && answered}
                                  onChange={(e) => {
                                    const chosen = e.target.value;
                                    const rest = q.branchRules
                                      .filter((item) =>
                                        item.option !== option);
                                    const next: FormBranchRule[] =
                                      !chosen ? rest
                                        : chosen === 'pular'
                                          || chosen === 'encerrar'
                                          ? [...rest, {
                                            option,
                                            action: chosen,
                                            target: null,
                                          }]
                                          : [...rest, {
                                            option,
                                            action: 'secao',
                                            target: chosen.slice(6),
                                          }];
                                    patch(index,
                                      { branchRules: next });
                                  }}>
                                  <option value="">
                                    Continuar na ordem
                                  </option>
                                  {sections.map((section) => (
                                    <option key={section.key}
                                      value={`secao:${section.key}`}>
                                      Ir para a seção {section.label}
                                    </option>
                                  ))}
                                  {sections.length > 0 && (
                                    <option value="pular">
                                      Pular a próxima seção
                                    </option>
                                  )}
                                  <option value="encerrar">
                                    Encerrar o formulário
                                  </option>
                                </select>
                              </div>
                            );
                          })}
                      </div>
                    )}
                    {!q.dynamicSource
                      && (q.type === 'escolha_unica'
                        || q.type === 'caixas_selecao') && (
                      <div className="grid gap-1.5 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                          Vaga por opção
                        </p>
                        <p className="text-xs text-neutral-600 dark:text-neutral-400">
                          Vazio é sem limite. Lotado entra na lista
                          de espera em ordem de chegada e sobe com
                          aviso interno quando alguém desiste ou
                          edita para fora. Outro com texto livre
                          não tem vaga.
                          {anonymous
                            ? ' Atenção: este formulário está '
                              + 'anônimo e vaga não combina com '
                              + 'anônima, porque a promoção '
                              + 'precisa da pessoa. O servidor '
                              + 'recusa a combinação.'
                            : ''}
                        </p>
                        {q.options.filter((o) => o.trim())
                          .map((option) => (
                            <div key={option}
                              className="flex flex-wrap items-center gap-2">
                              <span className="min-w-0 flex-1 basis-32 text-sm">
                                {option}
                              </span>
                              <input className={`${inputCls} w-32`}
                                type="number" min={0} max={10000}
                                step={1}
                                aria-label={`Limite de vagas de ${option} em ${q.label}`}
                                placeholder="Sem limite"
                                value={q.slotLimits[option] ?? ''}
                                onChange={(e) => {
                                  const next = { ...q.slotLimits };
                                  if (e.target.value === '') {
                                    delete next[option];
                                  } else {
                                    next[option] =
                                      Number(e.target.value);
                                  }
                                  patch(index,
                                    { slotLimits: next });
                                }} />
                            </div>
                          ))}
                      </div>
                    )}
                    {isGrade(q) && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <ListEditor key={`${q.key}-linhas`}
                          label="Linhas (dias)" items={q.rows}
                          addLabel="Linha" marker="▸"
                          disabled={locked && answered}
                          onChange={(rows) => patch(index,
                            { rows })} />
                        <ListEditor key={`${q.key}-colunas`}
                          label="Colunas (turnos)" items={q.columns}
                          addLabel="Coluna" marker="▸"
                          disabled={locked && answered}
                          onChange={(columns) => patch(index,
                            { columns })} />
                      </div>
                    )}
                    {isMatrix(q) && (
                      <ListEditor key={`${q.key}-itens`}
                        label="Itens da matriz" items={q.rows}
                        addLabel="Item" marker="▸"
                        disabled={locked && answered}
                        onChange={(rows) => patch(index, { rows })} />
                    )}
                    {(isMulti(q) || isGrade(q)) && (
                      <div className="grid grid-cols-2 gap-2">
                        <Field label={isGrade(q)
                          ? 'Mínimo de células (opcional)'
                          : 'Mínimo de seleções (opcional)'}>
                          <input className={inputCls} type="number"
                            min={0} step={1}
                            value={q.minSelections ?? ''}
                            disabled={locked && answered}
                            onChange={(e) => patch(index, {
                              minSelections: e.target.value === ''
                                ? null : Number(e.target.value),
                            })} />
                        </Field>
                        <Field label={isGrade(q)
                          ? 'Máximo de células (opcional)'
                          : 'Máximo de seleções (opcional)'}>
                          <input className={inputCls} type="number"
                            min={0} step={1}
                            value={q.maxSelections ?? ''}
                            disabled={locked && answered}
                            onChange={(e) => patch(index, {
                              maxSelections: e.target.value === ''
                                ? null : Number(e.target.value),
                            })} />
                        </Field>
                      </div>
                    )}
                    {(q.type === 'texto_curto'
                      || q.type === 'texto_longo') && (
                      <Field label="Limite de caracteres (opcional)">
                        <input className={inputCls} type="number"
                          min={1} max={10000} step={1}
                          value={q.maxChars ?? ''}
                          disabled={locked && answered}
                          onChange={(e) => patch(index, {
                            maxChars: e.target.value === ''
                              ? null : Number(e.target.value),
                          })} />
                      </Field>
                    )}
                    {(isScale(q) || isMatrix(q)) && (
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
                      <div className="grid gap-2 sm:grid-cols-3">
                        <Field label="Tipo de número">
                          <select className={inputCls}
                            value={q.numberKind}
                            disabled={locked && answered}
                            onChange={(e) => patch(index, {
                              numberKind: e.target.value as
                                'inteiro' | 'decimal',
                            })}>
                            <option value="inteiro">
                              Inteiro, sem casas
                            </option>
                            <option value="decimal">
                              Decimal aceito
                            </option>
                          </select>
                        </Field>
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
                    {quizMode && isQuizType(qRaw(q)) && (
                      <div className="grid gap-2 rounded-lg border border-yellow-300 bg-yellow-50 p-3 dark:border-yellow-700 dark:bg-carbon-700">
                        <p className="text-xs font-semibold uppercase tracking-wide">
                          Gabarito da conferência
                        </p>
                        {q.dynamicSource || q.allowOther ? (
                          <p className="text-sm">
                            Pergunta com opção do cadastro vivo ou
                            Outro livre não tem gabarito: a opção
                            muda ou a resposta é livre. Tire a
                            fonte dinâmica e o Outro para pontuar
                            esta pergunta.
                          </p>
                        ) : (
                          <>
                            <Switch
                              label="Esta pergunta pontua"
                              hint="Sem gabarito, a pergunta entra como apoio e não conta ponto nem máximo."
                              checked={Boolean(quizKeys?.[q.key])}
                              onChange={(checked) => {
                                if (!onQuizKeysChange) return;
                                const next = { ...(quizKeys ?? {}) };
                                if (checked) {
                                  next[q.key] = {
                                    answer: q.type === 'caixas_selecao'
                                      ? []
                                      : q.type === 'texto_curto'
                                        ? [''] : '',
                                    points: 1,
                                    explanation: '',
                                  };
                                } else {
                                  delete next[q.key];
                                }
                                onQuizKeysChange(next);
                              }} />
                            {quizKeys?.[q.key] && (
                              <div className="grid gap-2">
                                {q.type === 'texto_curto' ? (
                                  <Field label="Respostas aceitas, uma por linha">
                                    <textarea className={inputCls}
                                      rows={3}
                                      value={quizAcceptedText(quizKeys[q.key])}
                                      placeholder="Ex.: parar e pedir ajuda"
                                      onChange={(e) => onQuizKeysChange?.({
                                        ...quizKeys,
                                        [q.key]: {
                                          ...quizKeys[q.key],
                                          answer: e.target.value
                                            .split('\n'),
                                        },
                                      })} />
                                  </Field>
                                ) : q.type === 'caixas_selecao' ? (
                                  <div className="grid gap-1.5">
                                    <p className="text-xs text-neutral-600 dark:text-neutral-400">
                                      Marque o conjunto certo.
                                      Ponto só com o conjunto
                                      exato, sem ponto parcial.
                                    </p>
                                    {q.options.filter((o) => o.trim())
                                      .map((option) => {
                                        const correct: string[] =
                                          Array.isArray(
                                            quizKeys[q.key].answer)
                                            ? quizKeys[q.key]
                                              .answer as string[]
                                            : [];
                                        return (
                                          <label key={option}
                                            className="flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 text-sm dark:border-carbon-600 dark:bg-carbon-800">
                                            <input type="checkbox"
                                              className="h-4 w-4"
                                              checked={correct
                                                .includes(option)}
                                              onChange={(e) =>
                                                onQuizKeysChange?.({
                                                  ...quizKeys,
                                                  [q.key]: {
                                                    ...quizKeys[q.key],
                                                    answer: e.target.checked
                                                      ? [...correct, option]
                                                      : correct.filter(
                                                        (o) => o !== option),
                                                  },
                                                })} />
                                            <span>{option}</span>
                                          </label>
                                        );
                                      })}
                                  </div>
                                ) : (
                                  <div className="grid gap-1.5"
                                    role="radiogroup"
                                    aria-label={`Gabarito de ${q.label}`}>
                                    {q.options.filter((o) => o.trim())
                                      .map((option) => (
                                        <label key={option}
                                          className="flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 bg-white px-3 text-sm dark:border-carbon-600 dark:bg-carbon-800">
                                          <input type="radio"
                                            className="h-4 w-4"
                                            name={`gabarito-${q.key}`}
                                            checked={quizKeys[q.key]
                                              .answer === option}
                                            onChange={() =>
                                              onQuizKeysChange?.({
                                                ...quizKeys,
                                                [q.key]: {
                                                  ...quizKeys[q.key],
                                                  answer: option,
                                                },
                                              })} />
                                          <span>{option}</span>
                                        </label>
                                      ))}
                                  </div>
                                )}
                                <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
                                  <Field label="Ponto">
                                    <input className={inputCls}
                                      type="number" min={0.5}
                                      step={0.5}
                                      value={quizKeys[q.key].points}
                                      onChange={(e) =>
                                        onQuizKeysChange?.({
                                          ...quizKeys,
                                          [q.key]: {
                                            ...quizKeys[q.key],
                                            points: Number(
                                              e.target.value),
                                          },
                                        })} />
                                  </Field>
                                  <Field label="Explicação (opcional)">
                                    <input className={inputCls}
                                      maxLength={2000}
                                      value={quizKeys[q.key]
                                        .explanation}
                                      placeholder="Mostrada com o resultado liberado"
                                      onChange={(e) =>
                                        onQuizKeysChange?.({
                                          ...quizKeys,
                                          [q.key]: {
                                            ...quizKeys[q.key],
                                            explanation:
                                              e.target.value,
                                          },
                                        })} />
                                  </Field>
                                </div>
                                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                                  Gabarito e explicação ficam
                                  fora da pergunta: quem responde
                                  só vê depois da liberação do
                                  resultado.
                                </p>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                    {onSaveToBank && isAnswerableQ(q)
                      && !isSection(q) && !isSupport(q) && (
                      <button type="button"
                        className={`${btnGhost} justify-self-start`}
                        onClick={() => onSaveToBank(
                          q, quizKeys?.[q.key] ?? null)}>
                        <Save size={16} aria-hidden />
                        Guardar no banco de perguntas
                      </button>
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
        {imageType() && (
          <button type="button" className={btnGhost}
            onClick={() => add(imageType() as FormQuestionType)}>
            <ImagePlus size={16} aria-hidden />
            Adicionar imagem
          </button>
        )}
        {((importSources?.length ?? 0) > 0
          || (bankItems?.length ?? 0) > 0) && (
          <button type="button" className={btnGhost}
            aria-expanded={importing}
            onClick={() => setImporting(!importing)}>
            Importar pergunta
          </button>
        )}
        {importing && (
          <div className="grid w-full gap-2 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
            <SearchBox value={importQuery} onChange={setImportQuery}
              label="Buscar pergunta em modelo ou formulário meu" />
            <div className="grid max-h-72 gap-2 overflow-y-auto">
              {(importSources ?? []).map((source, sourceIndex) => {
                const items = source.questions
                  .filter((item) => !item.archived)
                  .filter((item) => matches(
                    `${source.title} ${item.label}`, importQuery));
                if (!items.length) return null;
                return (
                  <div key={`${sourceIndex}-${source.title}`}
                    className="grid gap-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                      {source.title}
                    </p>
                    {items.map((item) => (
                      <div key={`${sourceIndex}-${item.key}`}
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
                        <span className="min-w-0 flex-1">
                          {item.label}
                          <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                            {typeLabel(item.type)}
                          </span>
                        </span>
                        <button type="button" className={btnGhost}
                          onClick={() => {
                            const copy = qView(
                              copyQuestionForImport(qRaw(item)), 0);
                            copy.addedAfterOpen = markAdditions;
                            onChange([...questions, copy]);
                            setEditingKey(copy.key);
                            setImporting(false);
                          }}>
                          Importar
                        </button>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
            {(bankItems?.length ?? 0) > 0 && (
              <div className="grid gap-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                  Banco de perguntas do escopo
                </p>
                {(bankItems ?? [])
                  .filter((item) => !item.archived)
                  .filter((item) => matches(
                    item.question.label, importQuery))
                  .map((item) => (
                    <div key={item.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
                      <span className="min-w-0 flex-1">
                        {item.question.label}
                        <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                          {typeLabel(item.question.type)}
                          {item.answer !== null
                            ? ' · com gabarito' : ''}
                        </span>
                      </span>
                      <button type="button" className={btnGhost}
                        onClick={() => {
                          onImportBank?.(item);
                          setImporting(false);
                        }}>
                        Importar
                      </button>
                    </div>
                  ))}
              </div>
            )}
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              A pergunta importada entra como cópia editável, com
              chave nova. A origem não muda. Do banco, o gabarito
              vem junto quando a pergunta tem um.
            </p>
          </div>
        )}
        <p className="w-full text-xs text-neutral-600 dark:text-neutral-400">
          Sem envio de arquivo nesta entrega. Pergunta importada
          vem sem o caminho da origem, porque ele aponta para
          seção de lá. Pergunta de saúde, documento pessoal e
          contato de emergência é ficha, não pesquisa.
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
  otherTexts: string[];
  grid: {
    rows: string[]; columns: string[];
    cells: { row: string; column: string; count: number;
      percent: number }[];
  } | null;
  matrixRows: { label: string; total: number;
    average: number | null }[];
  ranking: { label: string; total: number;
    averagePosition: number | null; firstCount: number }[];
}

function summaryOf(q: QView, responses: ResponseView[],
  dynamicOptions?: DynamicOptions): SummaryView {
  const values = responses
    .map((r) => r.answers[q.key])
    .filter((v) => !isEmptyValue(v));
  const local: SummaryView = {
    total: values.length, options: [], average: null, min: null,
    max: null, distribution: [], texts: [], otherTexts: [],
    grid: null, matrixRows: [], ranking: [],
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
    && !isScale(q) && !isNumber(q) && !isGrade(q) && !isMatrix(q)) {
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
    if (libOptions.length) {
      const merged = libOptions.map((o) => ({
        ...o,
        percent: o.percent || (values.length
          ? Math.round((o.count / values.length) * 100) : 0),
      }));
      if (q.dynamicSource) {
        // Cadastro atual entra com zero; rótulo antigo congelado
        // continua na lista pelo resumo da biblioteca.
        const known = new Set(merged.map((o) => o.label));
        const seeded = resolvedOptions(q, dynamicOptions)
          .filter((label) => !known.has(label))
          .map((label) => ({ label, count: 0, percent: 0 }));
        const outro = merged.filter((o) => o.label === 'Outro');
        local.options = [
          ...merged.filter((o) => o.label !== 'Outro'),
          ...seeded, ...outro,
        ];
      } else if (local.options.length) {
        local.options = merged;
      }
    }
    const average = numOrNull(result, 'average', 'mean', 'media');
    if (average !== null) local.average = average;
    const min = numOrNull(result, 'min', 'minimum', 'menor');
    if (min !== null) local.min = min;
    const max = numOrNull(result, 'max', 'maximum', 'maior');
    if (max !== null) local.max = max;
    local.otherTexts = arr(result.other_texts).map(String);
    const grid = asRow(result.grid);
    if (Array.isArray(grid.rows) && Array.isArray(grid.columns)) {
      local.grid = {
        rows: grid.rows.map(String),
        columns: grid.columns.map(String),
        cells: arr(grid.cells).map((item) => {
          const cell = asRow(item);
          return {
            row: str(cell, 'row'), column: str(cell, 'column'),
            count: numOrNull(cell, 'count') ?? 0,
            percent: numOrNull(cell, 'percent') ?? 0,
          };
        }),
      };
    }
    local.matrixRows = arr(result.matrix_rows).map((item) => {
      const row = asRow(item);
      return {
        label: str(row, 'label'),
        total: numOrNull(row, 'total') ?? 0,
        average: numOrNull(row, 'average'),
      };
    });
    local.ranking = arr(result.ranking).map((item) => {
      const row = asRow(item);
      return {
        label: str(row, 'label'),
        total: numOrNull(row, 'total') ?? 0,
        averagePosition: numOrNull(row, 'average_position'),
        firstCount: numOrNull(row, 'first_count') ?? 0,
      };
    });
    if (isGrade(q) || isMatrix(q) || isRanking(q)) {
      local.total = numOrNull(result, 'total') ?? local.total;
    }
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

/** Cruzamento e funil voltam agregados do servidor; a tela só
 *  lê o formato declarado, sem recalcular recorte anônimo. */
function parseCrossResult(value: unknown): FormCrossResult {
  const row = asRow(value);
  return {
    anonymous: row.anonymous === true,
    min_cell: numOrNull(row, 'min_cell') ?? ANON_MIN_CELL,
    total: numOrNull(row, 'total') ?? 0,
    suppressed_groups: numOrNull(row, 'suppressed_groups') ?? 0,
    suppressed_responses:
      numOrNull(row, 'suppressed_responses') ?? 0,
    groups: arr(row.groups).map((item) => {
      const group = asRow(item);
      return {
        label: str(group, 'label'),
        total: numOrNull(group, 'total') ?? 0,
        options: arr(group.options).map((option) => {
          const opt = asRow(option);
          return {
            label: str(opt, 'label'),
            count: numOrNull(opt, 'count') ?? 0,
            percent: numOrNull(opt, 'percent') ?? 0,
          };
        }),
        average: numOrNull(group, 'average'),
        min: numOrNull(group, 'min'),
        max: numOrNull(group, 'max'),
      };
    }),
  };
}

function parseFunnel(value: unknown): FormFunnel {
  const row = asRow(value);
  return {
    audience: numOrNull(row, 'audience') ?? 0,
    opened: numOrNull(row, 'opened') ?? 0,
    submitted: numOrNull(row, 'submitted') ?? 0,
    sections: arr(row.sections).map((item) => {
      const section = asRow(item);
      return {
        key: str(section, 'key'),
        label: str(section, 'label'),
        reached: numOrNull(section, 'reached') ?? 0,
        stopped: numOrNull(section, 'stopped') ?? 0,
      };
    }),
  };
}

function SummaryList({ form, responses, dynamicOptions }: {
  form: FormView; responses: ResponseView[];
  dynamicOptions?: DynamicOptions;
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
        const summary = summaryOf(q, responses, dynamicOptions);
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
            {summary.otherTexts.length > 0 && (
              <div className="grid gap-1.5">
                <p className="text-sm font-semibold">
                  Textos do Outro ({summary.otherTexts.length})
                </p>
                <ul className="grid max-h-48 gap-1.5 overflow-y-auto">
                  {summary.otherTexts.map((text, i) => (
                    <li key={i}
                      className="rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
                      {text}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {summary.grid && (
              <div className="grid gap-2">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[28rem] text-left text-sm">
                    <thead>
                      <tr>
                        <th className="px-2 py-1.5 font-semibold">
                          <span className="sr-only">Linha</span>
                        </th>
                        {summary.grid.columns.map((column) => (
                          <th key={column}
                            className="px-2 py-1.5 text-center font-semibold">
                            {column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {summary.grid.rows.map((row) => (
                        <tr key={row}
                          className="border-t border-neutral-200 dark:border-carbon-700">
                          <th className="px-2 py-1.5 font-semibold">
                            {row}
                          </th>
                          {(summary.grid?.columns ?? []).map((column) => {
                            const cell = summary.grid?.cells.find(
                              (item) => item.row === row
                                && item.column === column);
                            const count = cell?.count ?? 0;
                            const percent = cell?.percent ?? 0;
                            return (
                              <td key={column}
                                className="px-2 py-1.5 text-center"
                                style={{
                                  backgroundColor: count
                                    ? `rgba(255, 204, 0, ${0.15
                                      + (percent / 100) * 0.75})`
                                    : undefined,
                                  color: count ? '#0a0a0a' : undefined,
                                }}>
                                <span className="font-semibold">
                                  {count}
                                </span>
                                <span className="block text-xs">
                                  {percent}%
                                </span>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {(() => {
                  const best = [...summary.grid.cells]
                    .sort((a, b) => b.count - a.count)[0];
                  return best && best.count > 0 ? (
                    <p className="text-sm">
                      Maior concentração: {best.row}, {best.column},
                      com {best.count} de {summary.total} (
                      {best.percent}%).
                    </p>
                  ) : null;
                })()}
              </div>
            )}
            {summary.matrixRows.length > 0 && (
              <div className="grid gap-2">
                {summary.matrixRows.map((row) => (
                  <div key={row.label} className="grid gap-1">
                    <p className="flex flex-wrap justify-between gap-2 text-sm">
                      <span>{row.label}</span>
                      <span className="text-neutral-600 dark:text-neutral-400">
                        média {row.average === null ? 'sem resposta'
                          : row.average.toFixed(2).replace('.', ',')}
                        {' '}de {q.scaleMax} · {row.total} resposta(s)
                      </span>
                    </p>
                    <ProgressBar percent={row.average === null ? 0
                      : Math.round((row.average / q.scaleMax) * 100)} />
                  </div>
                ))}
              </div>
            )}
            {summary.ranking.length > 0 && (
              <div className="grid gap-2">
                {summary.ranking.map((row, index) => (
                  <div key={row.label} className="grid gap-1">
                    <p className="flex flex-wrap justify-between gap-2 text-sm">
                      <span>
                        {index + 1}. {row.label}
                      </span>
                      <span className="text-neutral-600 dark:text-neutral-400">
                        posição média {row.averagePosition === null
                          ? 'sem resposta'
                          : row.averagePosition.toFixed(2)
                            .replace('.', ',')}
                        {' '}· {row.firstCount} vez(es) em primeiro
                      </span>
                    </p>
                    <ProgressBar percent={row.total
                      ? Math.round((row.firstCount / row.total) * 100)
                      : 0} />
                  </div>
                ))}
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Posição média menor é prioridade maior. A barra
                  mostra quantas vezes ficou em primeiro.
                </p>
              </div>
            )}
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
                {(q.type === 'texto_curto'
                  || q.type === 'texto_longo')
                  && frequentWords(summary.texts).length > 0 && (
                  <div className="grid gap-1">
                    <p className="text-sm font-semibold">
                      Palavras mais frequentes
                    </p>
                    <p className="flex flex-wrap gap-1.5">
                      {frequentWords(summary.texts).map((item) => (
                        <Pill key={item.word} tone="neutral">
                          {item.word} · {item.count}
                        </Pill>
                      ))}
                    </p>
                    <p className="text-xs text-neutral-600 dark:text-neutral-400">
                      Contagem de palavra repetida como apoio de
                      leitura, sem interpretação do que foi dito.
                      Palavra de ligação comum fica fora.
                    </p>
                  </div>
                )}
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
  /** 0092: um ou mais recortes do mesmo tipo, em união. Quem
   *  estiver em qualquer recorte marcado entra, pessoa contada
   *  uma vez. */
  refs: string[];
  namedIds: string[];
}

const emptyAudiencePick = (): AudiencePick => ({
  kind: 'pessoas', refs: [], namedIds: [],
});

const pickOrigin = (
  pick: AudiencePick, resolvedIds?: string[],
): FormAudienceOrigin => ({
  kind: pick.kind, refs: [...pick.refs],
  // Lista nominal resolvida: é ela que distribui a divisão ao
  // repetir o modelo, mesmo quando o grupo nasceu de recorte.
  member_ids: [...new Set(resolvedIds ?? pick.namedIds)],
});
const originPick = (
  origin: FormAudienceOrigin | null | undefined,
): AudiencePick => ({
  kind: (['pessoas', 'subsistema', 'nucleo', 'cargo',
    'temporada_ingresso', 'competicao', 'equipe_toda']
    .includes(origin?.kind ?? '')
    ? origin?.kind : 'pessoas') as AudienceKind,
  refs: [...(origin?.refs ?? [])],
  namedIds: [...(origin?.member_ids ?? [])],
});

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
  const [refQuery, setRefQuery] = useState('');
  const visibleNamed = namedMembers
    .filter((m) => matches(memberDisplay(m), query));
  const options = pick.kind === 'pessoas'
    || pick.kind === 'equipe_toda' ? [] : refOptions(pick.kind);
  const visibleOptions = options
    .filter((option) => matches(option.label, refQuery));
  return (
    <div className="grid gap-3">
      <Field label="Público do formulário">
        <select className={inputCls} value={pick.kind}
          onChange={(e) => onChange({
            kind: e.target.value as AudienceKind,
            refs: [], namedIds: [],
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
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Recortes do público, um ou mais
          </p>
          <p className="mb-2 text-xs text-neutral-600 dark:text-neutral-400">
            Marque quantos precisar: quem estiver em qualquer
            recorte marcado entra no público, com a pessoa
            contada uma vez. Por exemplo, Líder e Gerente juntos.
          </p>
          {options.length > 8 && (
            <SearchBox value={refQuery} onChange={setRefQuery}
              label="Buscar recorte do público" />
          )}
          <div className="mt-2 grid max-h-48 gap-1 overflow-y-auto">
            {visibleOptions.map((option) => (
              <label key={option.id}
                className="flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-sm dark:border-carbon-700">
                <input type="checkbox" className="h-4 w-4"
                  checked={pick.refs.includes(option.id)}
                  onChange={(e) => onChange({
                    ...pick,
                    refs: e.target.checked
                      ? [...pick.refs, option.id]
                      : pick.refs.filter((id) => id !== option.id),
                  })} />
                <span>{option.label}</span>
              </label>
            ))}
            {visibleOptions.length === 0 && (
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Nenhum recorte com essa busca.
              </p>
            )}
          </div>
          <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
            {pick.refs.length} recorte(s) marcado(s).
          </p>
        </div>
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
  confirmationMessage: string;
  remind3d: boolean;
  remind1d: boolean;
  opensAt: string;
  quizMode: boolean;
  quizRelease: FormQuizRelease;
  quizShuffleOptions: boolean;
  quizKeys: QuizKeysEdit;
}

const editOfForm = (
  form: FormView, keys: FormQuizKey[] = [],
): FormEdit => ({
  title: form.title,
  description: form.description,
  questions: form.questions,
  anonymous: form.anonymous,
  allowEdit: form.allowEdit,
  releaseSummary: form.releaseSummary,
  retentionDays: form.retentionDays ?? 1095,
  responsibleId: form.responsibleId,
  deadline: deadlineInputValue(form.deadlineAt),
  confirmationMessage: form.confirmationMessage,
  remind3d: form.remind3d,
  remind1d: form.remind1d,
  opensAt: deadlineInputValue(form.opensAt),
  quizMode: form.quizMode,
  quizRelease: form.quizRelease,
  quizShuffleOptions: form.quizShuffleOptions,
  quizKeys: quizKeysEditOf(keys),
});

interface TemplateEdit {
  title: string;
  description: string;
  questions: QView[];
  anonymous: boolean;
  allowEdit: boolean;
  releaseSummary: boolean;
  retentionDays: number;
  confirmationMessage: string;
  remind3d: boolean;
  remind1d: boolean;
  quizMode: boolean;
  quizRelease: FormQuizRelease;
  quizShuffleOptions: boolean;
  audienceGroups: FormTemplateAudienceGroup[];
  quizKeys: QuizKeysEdit;
}

const editOfTemplate = (
  template: TemplateView, keys: FormQuizKey[] = [],
): TemplateEdit => ({
  title: template.title,
  description: template.description,
  questions: template.questions,
  anonymous: template.anonymous,
  allowEdit: template.allowEdit,
  releaseSummary: template.releaseSummary,
  retentionDays: template.retentionDays ?? 1095,
  confirmationMessage: template.confirmationMessage,
  remind3d: template.remind3d,
  remind1d: template.remind1d,
  quizMode: template.quizMode,
  quizRelease: template.quizRelease,
  quizShuffleOptions: template.quizShuffleOptions,
  audienceGroups: template.audienceGroups.map((group) => ({
    ...group,
    origin: group.origin ? {
      ...group.origin,
      refs: [...(group.origin.refs ?? [])],
      member_ids: [...(group.origin.member_ids ?? [])],
    } : null,
  })),
  quizKeys: quizKeysEditOf(keys),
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

export function FormulariosModule({ tab }: { tab: FormulariosTab }) {
  const {
    mode, data, currentUser, gestaoNucleos, nucleoMembers, toast,
    addRecordReturning, refreshCollections,
  } = useHub();
  const userId = currentUser?.id ?? null;
  const canCreate = can(currentUser, 'forms.create');
  const canManageAll = can(currentUser, 'forms.manage_all');
  const canExport = can(currentUser, 'forms.export');
  // M3: permissão do módulo destino, espelho da conferência do
  // servidor nas RPCs form_action_*.
  const canCalendarManage = can(currentUser, 'calendar.manage');
  const canPurchaseRequest = can(currentUser, 'purchases.request');
  const canTasksManage = can(currentUser, 'tasks.manage');

  /** 0092: imagem de pergunta ou bloco. Otimiza no navegador
   *  mantendo a proporção e a transparência que já existir, sem
   *  remover fundo. No demo marcado devolve a data URL; no real
   *  sobe para o bucket privado no prefixo de quem enviou e
   *  devolve o caminho, que só quem já lê o formulário ou o
   *  modelo consegue abrir pela policy. */
  const uploadFormImage = useCallback(async (
    file: File,
  ): Promise<string> => {
    const photo = await optimizeCoverPhoto(file, {
      aspect: 'livre',
      removeBackground: false,
      maxStoredBytes: FORM_IMAGE_MAX_STORED_BYTES,
    });
    if (mode === 'demo') return photo.dataUrl;
    if (!userId) {
      throw new Error('Sessão indisponível para enviar a imagem.');
    }
    const extension = photo.mime === 'image/png' ? 'png'
      : photo.mime === 'image/jpeg' ? 'jpg' : 'webp';
    const path = `${userId}/${crypto.randomUUID()}.${extension}`;
    try {
      await uploadStoredPhoto(FORM_IMAGE_BUCKET, path, photo);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (/bucket|migration 0039|migration 0041/i.test(message)) {
        throw new Error('Imagem indisponível neste ambiente: '
          + 'falta aplicar a migration 0092 no Supabase. '
          + 'Nada foi gravado.');
      }
      throw error;
    }
    return path;
  }, [mode, userId]);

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
  const [liveCounts, setLiveCounts] = useState<SlotCount[]>([]);
  const answersDirtyRef = useRef(false);

  const [selectedFormId, setSelectedFormId] = useState<string | null>(
    null);
  const [formViewTab, setFormViewTab] = useState<
    'perguntas' | 'publico' | 'respostas' | 'configuracoes'>(
    'perguntas');
  // P1 a P4: visão Público.
  const [publicoQuery, setPublicoQuery] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<
    Record<string, boolean>>({});
  const [groupMode, setGroupMode] = useState<
    'novo' | 'existente'>('novo');
  const [groupTargetId, setGroupTargetId] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupOpensAt, setGroupOpensAt] = useState('');
  const [groupClosesAt, setGroupClosesAt] = useState('');
  const [groupAnnounce, setGroupAnnounce] = useState(false);
  const [groupMoveExisting, setGroupMoveExisting] = useState(false);
  const [windowEditId, setWindowEditId] = useState<string | null>(
    null);
  const [windowEditName, setWindowEditName] = useState('');
  const [windowEditOpensAt, setWindowEditOpensAt] = useState('');
  const [windowEditClosesAt, setWindowEditClosesAt] = useState('');
  const [windowEditAnnounce, setWindowEditAnnounce] =
    useState(false);
  const [extendDays, setExtendDays] = useState<
    Record<string, string>>({});
  const [reopenClosesAt, setReopenClosesAt] = useState<
    Record<string, string>>({});
  const [moveTargetByMember, setMoveTargetByMember] = useState<
    Record<string, string>>({});
  const [readmitTargetId, setReadmitTargetId] = useState('');
  const [removeTarget, setRemoveTarget] = useState<{
    formId: string; memberIds: string[]; groupId: string | null;
    label: string;
  } | null>(null);
  const [removeReason, setRemoveReason] = useState('');
  const [removeNotify, setRemoveNotify] = useState(false);
  const [summaryGroupId, setSummaryGroupId] = useState('');
  // Anúncio antes da janela no servidor: metadados mínimos por
  // RPC, porque a linha do formulário carrega as perguntas e
  // quem aguarda não lê o formulário.
  const [announcedRpc, setAnnouncedRpc] = useState<{
    formId: string; title: string; groupName: string;
    opensAt: string | null; closesAt: string | null;
  }[]>([]);
  const [responsesTab, setResponsesTab] = useState<
    'resumo' | 'leitura' | 'acoes' | 'comparar' | 'individuais'
    | 'tabela' | 'faltantes'>('resumo');
  // M3: proposta de ação em edição. Nada grava até a confirmação.
  const [actionGridKey, setActionGridKey] = useState('');
  const [actionSubsystem, setActionSubsystem] = useState('');
  const [actionCell, setActionCell] = useState<
    { row: string; column: string } | null>(null);
  const [heatmapRpc, setHeatmapRpc] = useState<
    { formId: string; questionKey: string; subsystem: string;
      result: GridHeatmap } | null>(null);
  const [eventTitle, setEventTitle] = useState('');
  const [eventWhen, setEventWhen] = useState('');
  const [eventLocation, setEventLocation] = useState('');
  const [eventSubsystemId, setEventSubsystemId] = useState('');
  const [eventInvite, setEventInvite] = useState(true);
  const [sizeKey, setSizeKey] = useState('');
  const [sizeQty, setSizeQty] = useState<Record<string, string>>({});
  const [purchaseTitle, setPurchaseTitle] = useState('');
  const [purchaseSubsystemId, setPurchaseSubsystemId] = useState('');
  const [purchaseValue, setPurchaseValue] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssignee, setTaskAssignee] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [taskSubsystemId, setTaskSubsystemId] = useState('');
  const [taskProjectId, setTaskProjectId] = useState('');
  const [presenceKey, setPresenceKey] = useState('');
  const [presenceTitle, setPresenceTitle] = useState('');
  const [presenceWhen, setPresenceWhen] = useState('');
  const [presenceLocation, setPresenceLocation] = useState('');
  const [presenceSubsystemId, setPresenceSubsystemId] = useState('');
  const [compareFormId, setCompareFormId] = useState('');
  const [crossDimension, setCrossDimension] =
    useState<FormCrossDimension>('subsistema');
  const [crossQuestionKey, setCrossQuestionKey] = useState('');
  const [crossResult, setCrossResult] = useState<
    { formId: string; dimension: FormCrossDimension;
      questionKey: string; result: FormCrossResult } | null>(null);
  const [funnelResult, setFunnelResult] = useState<
    { formId: string; result: FormFunnel } | null>(null);
  const [readingError, setReadingError] = useState<string | null>(
    null);
  const readingFetchedRef = useRef<Set<string>>(new Set());
  const progressSentRef = useRef<Set<string>>(new Set());
  const [tableQuery, setTableQuery] = useState('');
  const [tableFilterKey, setTableFilterKey] = useState('');
  const [tableFilterValue, setTableFilterValue] = useState('');
  const [tableSortKey, setTableSortKey] = useState('pessoa');
  const [tableSortDir, setTableSortDir] = useState<'asc' | 'desc'>(
    'asc');
  const [printOpen, setPrintOpen] = useState(false);
  const [formEdit, setFormEdit] = useState<FormEdit | null>(null);
  const formEditForRef = useRef<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [previewAnswers, setPreviewAnswers] = useState<FormAnswers>({});
  const [myQuery, setMyQuery] = useState('');
  const [myFilter, setMyFilter] = useState<string>('todos');
  const [audiencePick, setAudiencePick] = useState<AudiencePick>(
    emptyAudiencePick);
  const [addPick, setAddPick] = useState<AudiencePick>(
    emptyAudiencePick);
  const [individualIndex, setIndividualIndex] = useState(0);
  const [quizSummaryByForm, setQuizSummaryByForm] = useState<
    Record<string, FormQuizSummary>>({});
  const [myQuizResult, setMyQuizResult] = useState<{
    formId: string;
    released: boolean;
    release: FormQuizRelease;
    result: FormQuizResult | null;
  } | null>(null);
  const [quizResultFormId, setQuizResultFormId] = useState<
    string | null>(null);
  const [inviteMemberId, setInviteMemberId] = useState('');
  const [inviteRole, setInviteRole] = useState<
    FormCollaboratorRole>('leitor');
  const collabFetchedRef = useRef<Set<string>>(new Set());
  const quizSummaryFetchedRef = useRef<Set<string>>(new Set());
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
  const [repeatTemplateId, setRepeatTemplateId] = useState<
    string | null>(null);
  const [repeatTitle, setRepeatTitle] = useState('');
  const [repeatOpensAt, setRepeatOpensAt] = useState('');
  const [repeatDeadline, setRepeatDeadline] = useState('');
  const [repeatPick, setRepeatPick] = useState<AudiencePick>(
    emptyAudiencePick);
  const [repeatWithAudience, setRepeatWithAudience] =
    useState(false);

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
    resolveAudienceRefs(pick.kind, pick.refs, audienceMembers,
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

  /** Opções dinâmicas do cadastro vivo. Pessoa é só ativa e
   *  visível: activeMembers já filtra conta oculta. O texto
   *  escolhido congela na resposta. */
  const dynamicOptions = useMemo<DynamicOptions>(() => ({
    subsistema: data.subsystems
      .filter((item) => item.is_active).map((item) => item.name),
    nucleo: gestaoNucleos
      .filter((item) => item.is_active).map((item) => item.name),
    prototipo: data.prototypes.map((item) => item.name),
    pessoa: [...new Set(activeMembers.map(
      (member) => memberDisplay(member)))]
      .sort((a, b) => a.localeCompare(b, 'pt-BR')),
  }), [data.subsystems, data.prototypes, gestaoNucleos,
    activeMembers]);

  /** Rótulo do recorte de uma pessoa pelo cadastro vivo, para o
   *  cruzamento identificado de resposta antiga sem carimbo e
   *  para o carimbo do demo. No servidor quem carimba é a RPC. */
  const memberCrossLabel = useCallback((
    memberId: string | null, dimension: FormCrossDimension,
  ): string | null => {
    if (!memberId) return null;
    const member = membersById.get(memberId);
    if (!member) return null;
    if (dimension === 'subsistema') {
      const primary = member.primary_subsystem_id
        ?? member.subsystem_ids[0];
      return data.subsystems.find((item) => item.id === primary)
        ?.name ?? null;
    }
    if (dimension === 'nucleo') {
      const link = singleNucleoLink(nucleoMembers, memberId);
      return link
        ? gestaoNucleos.find((item) => item.id === link.nucleo_id)
          ?.name ?? null
        : null;
    }
    if (dimension === 'cargo') {
      return member.roles[0] ? roleLabel(member.roles[0]) : null;
    }
    const season = data.seasons.find(
      (item) => item.id === member.entry_season_id);
    if (season) return `${season.name} (${season.year})`;
    return member.entry_year ? String(member.entry_year) : null;
  }, [membersById, data.subsystems, data.seasons, nucleoMembers,
    gestaoNucleos]);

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
        if (isDraftStatus(form.status) && form.opensAt
          && new Date(form.opensAt).getTime() <= Date.now()) {
          form.status = 'aberto' as FormStatus;
          form.openedAt = new Date().toISOString();
          form.opensAt = null;
          changed = true;
        }
        if (formOverdue(form)) {
          form.status = 'fechado' as FormStatus;
          form.closedAt = new Date().toISOString();
          changed = true;
        }
      }
      const demo = serializeState(demoView);
      if (changed) saveDemo(demo);
      setAnnouncedRpc([]);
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
    const [templates, forms, audience, audienceGroups, responses,
      marks, drafts, claims, actionLinks, collaborators,
      questionBank, quizScores] = await Promise.all([
        supabase.from('form_templates').select('*')
          .order('created_at', { ascending: false }).limit(500),
        supabase.from('form_surveys').select('*')
          .order('created_at', { ascending: false }).limit(500),
        supabase.from('form_audience').select('*').limit(10000),
        supabase.from('form_audience_groups').select('*')
          .limit(5000),
        supabase.from('form_responses').select('*')
          .order('submitted_at', { ascending: true }).limit(5000),
        supabase.from('form_response_marks').select('*').limit(10000),
        supabase.from('form_drafts').select('*').limit(500),
        supabase.from('form_slot_claims').select('*')
          .order('id', { ascending: true }).limit(10000),
        supabase.from('form_action_links').select('*')
          .order('created_at', { ascending: false }).limit(1000),
        supabase.from('form_collaborators').select('*')
          .limit(2000),
        supabase.from('form_question_bank').select('*')
          .order('created_at', { ascending: false }).limit(500),
        // Pontuação direta só de quem já lia respostas sem ser
        // colaborador. A própria pontuação de quem respondeu
        // não vem daqui: sai pelo resultado liberado.
        supabase.from('form_quiz_scores').select('*')
          .limit(5000),
      ]);
    const firstError = templates.error ?? forms.error ?? audience.error
      ?? audienceGroups.error ?? responses.error ?? marks.error ?? drafts.error
      ?? claims.error ?? actionLinks.error
      ?? collaborators.error ?? questionBank.error
      ?? quizScores.error;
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
    const loadedForms = rows(forms).map(normalizeForm);
    const loadedCollaborators = rows(collaborators)
      .map(normalizeCollaborator);
    // Cerca na tela, além da RLS: público alheio só de quem
    // comanda, criou ou coedita o formulário. Quem só responde
    // fica com a própria linha e o próprio grupo, o necessário
    // para a janela dela. Leitor não recebe público alheio.
    const audienceVisibleForms = new Set(loadedForms
      .filter((form) => canManageAll
        || form.responsible_id === userId
        || form.created_by === userId
        || loadedCollaborators.some((item) =>
          item.form_id === form.id && item.member_id === userId
          && item.role === 'coeditor'))
      .map((form) => form.id));
    const loadedAudience = rows(audience).map(normalizeAudience)
      .filter((row) => row.member_id === userId
        || audienceVisibleForms.has(row.form_id));
    const ownGroupIds = new Set(loadedAudience
      .filter((row) => row.member_id === userId && row.group_id)
      .map((row) => row.group_id as string));
    const loadedGroups = rows(audienceGroups)
      .map(normalizeAudienceGroup)
      .filter((group) => audienceVisibleForms.has(group.form_id)
        || ownGroupIds.has(group.id));
    setState({
      templates: rows(templates).map(normalizeTemplate),
      forms: loadedForms,
      surveys: loadedForms,
      audience: loadedAudience,
      audience_groups: loadedGroups,
      responses: rows(responses).map(normalizeResponse),
      marks: rows(marks).map(normalizeMark),
      drafts: rows(drafts).map(normalizeDraft),
      slot_claims: rows(claims).map(normalizeSlotClaim),
      action_links: rows(actionLinks).map(normalizeActionLink),
      // Gabarito nunca entra na carga geral: quem edita busca
      // pela RPC form_quiz_get_keys ao abrir o editor.
      quiz_keys: [],
      collaborators: loadedCollaborators,
      question_bank: rows(questionBank)
        .map(normalizeQuestionBankItem),
      quiz_scores: rows(quizScores).map(normalizeQuizScore),
      // Funil de verdade vem agregado da RPC form_funnel; evento
      // de outra pessoa nunca é lido direto nesta tela.
      progress_events: [],
    } as unknown as FormulariosState);
    const announced = await supabase.rpc('form_announced_for_me');
    setAnnouncedRpc(announced.error ? [] : arr(announced.data)
      .map((item) => {
        const row = asRow(item);
        return {
          formId: str(row, 'form_id'),
          title: str(row, 'title') || 'Formulário',
          groupName: str(row, 'group_name'),
          opensAt: strOrNull(row, 'opens_at'),
          closesAt: strOrNull(row, 'closes_at'),
        };
      }).filter((item) => item.formId));
    if (sweepWarning) setLoadError(sweepWarning);
    setLoading(false);
  }, [mode, userId, loadDemo, saveDemo, canManageAll]);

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
      setQuizSummaryByForm({});
      setMyQuizResult(null);
      collabFetchedRef.current = new Set();
      quizSummaryFetchedRef.current = new Set();
      setCrossResult(null);
      setFunnelResult(null);
      setHeatmapRpc(null);
      setActionCell(null);
      setCompareFormId('');
      setReadingError(null);
      readingFetchedRef.current = new Set();
      progressSentRef.current = new Set();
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
    .filter((a) => a.memberId === userId && !a.removedAt)
    .map((a) => a.formId)),
  [view.audience, userId]);
  const myAudienceRow = useCallback((formId: string) =>
    view.audience.find((a) => a.formId === formId
      && a.memberId === userId) ?? null,
  [view.audience, userId]);
  const groupsOfForm = useCallback((form: FormView) =>
    audienceGroupsOf(surveyRaw(form), view.groups,
      view.audience.filter((a) => a.formId === form.id)
        .map(audienceRaw)),
  [view.groups, view.audience]);
  /** Janela da própria pessoa neste formulário. */
  const myWindow = useCallback((form: FormView): FormWindow =>
    userId
      ? windowForMember(surveyRaw(form),
        view.audience.filter((a) => a.formId === form.id)
          .map(audienceRaw),
        view.groups, userId)
      : { state: 'retirado', opens_at: null, closes_at: null,
        announce_before: false },
  [view.audience, view.groups, userId]);
  const formAnswerableForMe = useCallback((form: FormView) =>
    myWindow(form).state === 'aberto', [myWindow]);
  /** Nome do grupo de acesso de uma pessoa, para leitura por
   *  grupo de resposta identificada sem carimbo. */
  const groupNameOfMember = useCallback((
    form: FormView, memberId: string | null,
  ): string | null => {
    if (!memberId) return null;
    const row = view.audience.find((a) => a.formId === form.id
      && a.memberId === memberId);
    if (!row) return null;
    return groupOfAudienceRow(audienceRaw(row), groupsOfForm(form))
      ?.name ?? null;
  }, [view.audience, groupsOfForm]);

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
    // Anônima e leitura registrada do colaborador chegam por
    // RPC e substituem o recorte direto, que para o
    // colaborador só traz a própria resposta.
    if (fetched && (form.anonymous
      || fetched.length >= view.responses
        .filter((r) => r.formId === form.id).length)) {
      return fetched;
    }
    if (form.anonymous) {
      return view.responses
        .filter((r) => r.formId === form.id && !r.memberId)
        .map((r) => ({ ...r, createdAt: '', updatedAt: '' }));
    }
    return view.responses.filter((r) => r.formId === form.id);
  }, [view.responses, anonByForm]);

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

  /** M5: papel de colaborador desta pessoa no formulário. */
  const collaboratorRoleOf = useCallback((
    form: FormView,
  ): FormCollaboratorRole | null => view.collaborators
    .find((c) => c.form_id === form.id && c.member_id === userId)
    ?.role ?? null,
  [view.collaborators, userId]);
  const isDirectReader = useCallback((form: FormView) =>
    canManageAll || form.createdBy === userId
    || form.responsibleId === userId,
  [canManageAll, userId]);
  const managedForms = useMemo(() => view.forms.filter((form) =>
    canManageAll || form.createdBy === userId
    || form.responsibleId === userId
    || view.collaborators.some((c) => c.form_id === form.id
      && c.member_id === userId)),
  [view.forms, view.collaborators, canManageAll, userId]);
  const canCommand = useCallback((form: FormView) =>
    canManageAll || form.responsibleId === userId,
  [canManageAll, userId]);
  /** P1: quem mexe no público é responsável ou forms.manage_all.
   *  Criador com outro responsável e coeditor leem sem comandar
   *  o público; leitor e quem só responde não veem a visão. */
  const canSeePublico = useCallback((form: FormView) =>
    canCommand(form) || form.createdBy === userId
    || collaboratorRoleOf(form) === 'coeditor',
  [canCommand, collaboratorRoleOf, userId]);
  /** M5: coeditor edita; leitor só lê. Comandar continua do
   *  responsável ou do comando. */
  const canEditFormOf = useCallback((form: FormView) =>
    isDirectReader(form)
    || collaboratorRoleOf(form) === 'coeditor',
  [isDirectReader, collaboratorRoleOf]);

  /** M5: gabarito do editor, buscado só por quem edita. No
   *  demo vem do estado sintético marcado. */
  const fetchQuizKeys = useCallback(async (
    form: FormView,
  ): Promise<FormQuizKey[]> => {
    if (!form.quizMode || !canEditFormOf(form)) return [];
    if (mode === 'demo') {
      return view.quizKeys.filter((k) => k.form_id === form.id);
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return [];
    const { data: result, error } = await supabase.rpc(
      'form_quiz_get_keys',
      { p_form_id: form.id, p_template_id: null });
    if (error) {
      if (!isMissingFormularios(error)) toast(error.message, 'erro');
      return [];
    }
    return arr(result).map(normalizeQuizKey);
  }, [mode, view.quizKeys, canEditFormOf, toast]);

  const fetchTemplateQuizKeys = useCallback(async (
    template: TemplateView,
  ): Promise<FormQuizKey[]> => {
    if (!template.quizMode) return [];
    if (mode === 'demo') {
      const own = view.quizKeys
        .filter((k) => k.template_id === template.id);
      if (own.length) return own;
      // Modelo de partida local: gabarito da semente da lib.
      return starterQuizKeys().filter((k) => template.questions
        .some((q) => q.key === k.question_key));
    }
    if (template.createdBy !== userId && !canManageAll) return [];
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return [];
    const { data: result, error } = await supabase.rpc(
      'form_quiz_get_keys',
      { p_form_id: null, p_template_id: template.id });
    if (error) {
      if (!isMissingFormularios(error)) toast(error.message, 'erro');
      return [];
    }
    return arr(result).map(normalizeQuizKey);
  }, [mode, view.quizKeys, userId, canManageAll, toast]);

  /** M5: leitura do colaborador pela porta registrada. Sem
   *  select direto alheio, as respostas e a pontuação chegam
   *  por aqui e a leitura fica em evento no servidor. */
  const fetchCollaboratorResponses = useCallback(async (
    form: FormView,
  ) => {
    if (mode === 'demo' || isDirectReader(form)
      || !collaboratorRoleOf(form)) return;
    if (collabFetchedRef.current.has(form.id)) return;
    collabFetchedRef.current.add(form.id);
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { data: result, error } = await supabase.rpc(
      'form_get_form_responses', { p_form_id: form.id });
    if (error) {
      collabFetchedRef.current.delete(form.id);
      if (!isMissingFormularios(error)) toast(error.message, 'erro');
      return;
    }
    const payload = asRow(result);
    const fetched = arr(payload.responses).map((row) =>
      responseView(normalizeResponse(row)));
    setAnonByForm((prev) => ({ ...prev, [form.id]: fetched }));
    const scores = arr(payload.scores).map(normalizeQuizScore);
    if (scores.length) {
      setState((prev) => ({
        ...prev,
        quiz_scores: [
          ...(prev.quiz_scores ?? [])
            .filter((score) => score.form_id !== form.id),
          ...scores,
        ],
      }));
    }
  }, [mode, isDirectReader, collaboratorRoleOf, toast]);

  /** M5: resumo da conferência do servidor, média e mais
   *  erradas sem gabarito. No demo, a mesma regra pura sobre
   *  o estado sintético. */
  const fetchQuizSummary = useCallback(async (form: FormView) => {
    if (!form.quizMode) return;
    if (mode === 'demo') {
      const keys = view.quizKeys
        .filter((k) => k.form_id === form.id);
      const summary = quizSummary(
        qRaws(form.questions), keys,
        view.responses.filter((r) => r.formId === form.id));
      setQuizSummaryByForm((prev) => ({
        ...prev, [form.id]: summary,
      }));
      return;
    }
    if (quizSummaryFetchedRef.current.has(form.id)) return;
    quizSummaryFetchedRef.current.add(form.id);
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { data: result, error } = await supabase.rpc(
      'form_quiz_summary', { p_form_id: form.id });
    if (error) {
      quizSummaryFetchedRef.current.delete(form.id);
      if (!isMissingFormularios(error)) toast(error.message, 'erro');
      return;
    }
    const row = asRow(result);
    const questions = arr(row.questions).map((item) => {
      const q = asRow(item);
      return {
        question_key: str(q, 'question_key'),
        label: str(q, 'label'),
        answered: numOrNull(q, 'answered') ?? 0,
        correct: numOrNull(q, 'correct') ?? 0,
        wrong: numOrNull(q, 'wrong') ?? 0,
        percent_correct: numOrNull(q, 'percent_correct'),
        points: numOrNull(q, 'points') ?? 0,
      };
    });
    setQuizSummaryByForm((prev) => ({
      ...prev,
      [form.id]: {
        respondents: numOrNull(row, 'respondents') ?? 0,
        average_score: numOrNull(row, 'average_score'),
        average_percent: numOrNull(row, 'average_percent'),
        max_score: numOrNull(row, 'max_score') ?? 0,
        questions,
        most_missed: questions.filter((q) => q.answered > 0),
      },
    }));
  }, [mode, view.quizKeys, view.responses, toast]);

  /** M5: meu resultado. Antes da liberação o servidor devolve
   *  só a regra; gabarito e explicação só depois. */
  const fetchMyQuizResult = useCallback(async (form: FormView) => {
    if (!form.quizMode || !userId) return;
    if (mode === 'demo') {
      const released = quizResultReleased({
        quiz_mode: form.quizMode,
        quiz_release: form.quizRelease,
        quiz_released_at: form.quizReleasedAt,
        status: form.status,
      });
      const own = view.responses.find(
        (r) => r.formId === form.id && r.memberId === userId);
      setMyQuizResult({
        formId: form.id,
        released,
        release: form.quizRelease,
        result: released && own ? scoreQuizResponse(
          qRaws(form.questions),
          view.quizKeys.filter((k) => k.form_id === form.id),
          own.answers) : null,
      });
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { data: result, error } = await supabase.rpc(
      'form_quiz_my_result', { p_form_id: form.id });
    if (error) {
      if (!isMissingFormularios(error)) toast(error.message, 'erro');
      return;
    }
    const row = asRow(result);
    const released = row.released === true;
    setMyQuizResult({
      formId: form.id,
      released,
      release: form.quizRelease,
      result: released ? {
        score: numOrNull(row, 'score') ?? 0,
        max_score: numOrNull(row, 'max_score') ?? 0,
        percent: numOrNull(row, 'percent'),
        questions: arr(row.questions).map((item) => {
          const q = asRow(item);
          return {
            question_key: str(q, 'question_key'),
            label: str(q, 'label'),
            correct: q.correct === true,
            points: numOrNull(q, 'points') ?? 0,
            max_points: numOrNull(q, 'max_points') ?? 0,
            explanation: str(q, 'explanation'),
            correct_answer: str(q, 'correct_answer'),
            own_answer: str(q, 'own_answer'),
          };
        }),
      } : null,
    });
  }, [mode, userId, view.responses, view.quizKeys, toast]);
  /** Importar pergunta: modelos visíveis e formulários meus. */
  const importSources = useMemo<ImportSource[]>(() => [
    ...view.templates.map((template) => ({
      title: `Modelo: ${template.title}`,
      questions: template.questions,
    })),
    ...managedForms.map((form) => ({
      title: `Formulário: ${form.title}`,
      questions: form.questions,
    })),
  ], [view.templates, managedForms]);

  const dueSoonIds = useMemo(() => new Set(userId
    ? dueSoonFormIds(
      view.forms.map(surveyRaw),
      view.audience.map(audienceRaw),
      view.marks.map((m) => ({ form_id: m.formId,
        member_id: m.memberId, responded_at: m.at })),
      userId, new Date(), view.groups)
    : []),
  [view, userId]);

  // ---- responder -------------------------------------------------------------

  const answerForm = answerFormId
    ? formById.get(answerFormId) ?? null : null;

  // Contagem de vaga ao vivo: do servidor enquanto responde,
  // recarregada em intervalo curto e ao abrir. No demo, da
  // mesma regra pura sobre as vagas locais.
  const countsOf = useCallback((form: FormView): SlotCount[] => {
    if (mode !== 'demo' && answerFormId === form.id
      && liveCounts.length) return liveCounts;
    return slotCounts(qRaws(form.questions),
      view.claims.filter((c) => c.formId === form.id)
        .map(claimRaw), userId);
  }, [mode, answerFormId, liveCounts, view.claims, userId]);

  useEffect(() => {
    if (mode === 'demo' || !answerForm) return;
    if (!answerForm.questions.some(
      (q) => hasSlotLimits(qRaw(q)))) return;
    let alive = true;
    const fetchCounts = async () => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return;
      const { data: result, error } = await supabase.rpc(
        'form_slot_counts', { p_form_id: answerForm.id });
      if (alive && !error && Array.isArray(result)) {
        setLiveCounts(result as SlotCount[]);
      }
    };
    void fetchCounts();
    const timer = window.setInterval(
      () => { void fetchCounts(); }, 15000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [mode, answerForm]);

  /** M4: evento mínimo de funil, sem conteúdo. Abertura e
   *  primeira resposta em cada seção, uma vez por sessão aqui e
   *  uma vez por pessoa no servidor. Falha aqui não trava
   *  responder: funil é leitura, não regra de envio. */
  const recordProgress = useCallback((
    form: FormView, sectionKeys: string[],
  ) => {
    if (!userId || !formAnswerableForMe(form)) return;
    const fresh = sectionKeys.filter((key) => {
      const id = `${form.id}:${key}`;
      if (progressSentRef.current.has(id)) return false;
      progressSentRef.current.add(id);
      return true;
    });
    if (!fresh.length) return;
    if (mode === 'demo') {
      demoMutate((draft) => {
        for (const key of ['', ...fresh]) {
          if (!draft.progressEvents.some((event) =>
            event.form_id === form.id
            && event.member_id === userId
            && event.section_key === key)) {
            draft.progressEvents.push({
              form_id: form.id, member_id: userId,
              section_key: key,
              created_at: new Date().toISOString(),
            });
          }
        }
        return null;
      });
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    for (const key of fresh) {
      void supabase.rpc('form_record_progress', {
        p_form_id: form.id, p_section_key: key,
      });
    }
  }, [userId, mode, demoMutate, formAnswerableForMe]);

  const openAnswer = (form: FormView) => {
    if (!formAnswerableForMe(form) && !myMark(form.id)) {
      const window = myWindow(form);
      toast(window.state === 'aguardando' && window.opens_at
        ? `Este formulário abre para você em ${fmtDateTime(window.opens_at)}.`
        : 'Este formulário não está aberto para você agora.',
      'erro');
      return;
    }
    const draft = myDraft(form.id);
    const own = !form.anonymous ? myResponse(form.id) : undefined;
    setAnswers(draft?.answers ?? own?.answers ?? {});
    setDraftSavedAt(draft?.updatedAt ? new Date(draft.updatedAt) : null);
    setDraftSaveError(false);
    answersDirtyRef.current = false;
    setSubmittedFormId(null);
    setLiveCounts([]);
    setAnswerFormId(form.id);
    recordProgress(form, ['']);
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

  // Funil por seção: chegou a responder algo no trecho. Só a
  // chave da seção viaja, nunca o conteúdo.
  useEffect(() => {
    if (!answerForm) return;
    const reached = sectionsReached(
      qRaws(answerForm.questions), answers)
      .filter((key) => key !== '');
    if (reached.length) recordProgress(answerForm, reached);
  }, [answers, answerForm, recordProgress]);

  const submitAnswers = async () => {
    if (!answerForm || !userId) return;
    const errors = answerErrors(answerForm.questions, answers, dynamicOptions);
    if (errors.length) { toast(errors[0], 'erro'); return; }
    setConfirmSubmit(false);
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const form = draft.forms.find((f) => f.id === answerForm.id);
        if (!form) return 'Formulário não encontrado no demo.';
        const ownRow = draft.audience.find(
          (a) => a.formId === form.id && a.memberId === userId);
        const ownGroup = ownRow
          ? groupOfAudienceRow(audienceRaw(ownRow), draft.groups)
          : null;
        if (!ownRow || personWindow(
          surveyRaw(form), audienceRaw(ownRow), ownGroup,
        ).state !== 'aberto') {
          return 'Este formulário não está aberto para você '
            + 'agora: confira a janela do seu grupo.';
        }
        if (form.anonymous && draft.marks.some(
          (m) => m.formId === form.id && m.memberId === userId)) {
          return 'Você já respondeu esta pesquisa anônima. '
            + 'A marca impede responder de novo, mesmo depois '
            + 'de readicionado ao público.';
        }
        const crossGroup = ownGroup?.name ?? null;
        if (form.anonymous) {
          draft.responses.push({
            id: uid('resposta'), formId: form.id, memberId: null,
            answers, createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            crossSubsystem: memberCrossLabel(userId, 'subsistema'),
            crossNucleo: memberCrossLabel(userId, 'nucleo'),
            crossRole: memberCrossLabel(userId, 'cargo'),
            crossSeason: memberCrossLabel(userId, 'temporada'),
            crossGroup,
          });
        } else {
          const existing = draft.responses.find(
            (r) => r.formId === form.id && r.memberId === userId);
          if (existing && !form.allowEdit) {
            return 'Você já respondeu e este formulário não permite '
              + 'editar a resposta.';
          }
          const stamp = {
            crossSubsystem: memberCrossLabel(userId, 'subsistema'),
            crossNucleo: memberCrossLabel(userId, 'nucleo'),
            crossRole: memberCrossLabel(userId, 'cargo'),
            crossSeason: memberCrossLabel(userId, 'temporada'),
            crossGroup,
          };
          if (existing) {
            existing.answers = answers;
            existing.updatedAt = new Date().toISOString();
            Object.assign(existing, stamp);
          } else {
            draft.responses.push({
              id: uid('resposta'), formId: form.id, memberId: userId,
              answers, createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(), ...stamp,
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
        if (form.quizMode && quizResultReleased({
          quiz_mode: form.quizMode,
          quiz_release: form.quizRelease,
          quiz_released_at: form.quizReleasedAt,
          status: form.status,
        }) && draft.marks.some(
          (m) => m.formId === form.id && m.memberId === userId)) {
          return 'O resultado desta conferência já foi liberado, '
            + 'então a resposta não edita: o gabarito já foi '
            + 'mostrado.';
        }
        if (form.quizMode) {
          const own = draft.responses.find(
            (r) => r.formId === form.id && r.memberId === userId);
          if (own) {
            const result = scoreQuizResponse(
              qRaws(form.questions),
              draft.quizKeys.filter((k) => k.form_id === form.id),
              own.answers);
            draft.quizScores = [
              ...draft.quizScores
                .filter((score) => score.response_id !== own.id),
              {
                form_id: form.id, response_id: own.id,
                member_id: userId, score: result.score,
                max_score: result.max_score,
                detail: Object.fromEntries(result.questions.map(
                  (item) => [item.question_key, {
                    correct: item.correct, points: item.points,
                  }])),
                updated_at: new Date().toISOString(),
              },
            ];
          }
        }
        if (!form.anonymous) {
          const reconciled = reconcileSlotClaims(
            form.id, qRaws(form.questions),
            draft.claims.filter((c) => c.formId === form.id)
              .map(claimRaw),
            userId, answers, new Date().toISOString());
          draft.claims = [
            ...draft.claims.filter((c) => c.formId !== form.id),
            ...reconciled.claims.map((c) => claimView(c)),
          ];
        }
        return null;
      }, 'Resposta enviada.');
      if (ok) {
        setSubmittedFormId(answerForm.id);
        if (answerForm.quizMode) {
          const released = quizResultReleased({
            quiz_mode: answerForm.quizMode,
            quiz_release: answerForm.quizRelease,
            quiz_released_at: answerForm.quizReleasedAt,
            status: answerForm.status,
          });
          setMyQuizResult({
            formId: answerForm.id,
            released,
            release: answerForm.quizRelease,
            result: released ? scoreQuizResponse(
              qRaws(answerForm.questions),
              view.quizKeys
                .filter((k) => k.form_id === answerForm.id),
              answers) : null,
          });
        }
      }
      return;
    }
    const result = await rpc('form_submit', {
      p_form_id: answerForm.id, p_answers: answers,
    }, 'Resposta enviada.');
    if (result.ok) {
      setLiveCounts([]);
      setSubmittedFormId(answerForm.id);
      if (answerForm.quizMode) {
        void fetchMyQuizResult(answerForm);
      }
    }
  };

  const withdrawAnswer = async (form: FormView) => {
    if (!userId) return;
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const target = draft.forms.find((f) => f.id === form.id);
        if (!target || target.anonymous) {
          return 'Resposta anônima não tem vínculo, então não '
            + 'há como desistir dela.';
        }
        if (target.quizMode && quizResultReleased({
          quiz_mode: target.quizMode,
          quiz_release: target.quizRelease,
          quiz_released_at: target.quizReleasedAt,
          status: target.status,
        })) {
          return 'O resultado desta conferência já foi '
            + 'liberado, então a resposta não desiste: o '
            + 'gabarito já foi mostrado.';
        }
        draft.quizScores = draft.quizScores.filter(
          (score) => !(score.form_id === form.id
            && score.member_id === userId));
        draft.responses = draft.responses.filter(
          (r) => !(r.formId === form.id && r.memberId === userId));
        draft.marks = draft.marks.filter(
          (m) => !(m.formId === form.id && m.memberId === userId));
        draft.drafts = draft.drafts.filter(
          (d) => !(d.formId === form.id && d.memberId === userId));
        const reconciled = reconcileSlotClaims(
          form.id, qRaws(target.questions),
          draft.claims.filter((c) => c.formId === form.id)
            .map(claimRaw),
          userId, null, new Date().toISOString());
        draft.claims = [
          ...draft.claims.filter((c) => c.formId !== form.id),
          ...reconciled.claims.map((c) => claimView(c)),
        ];
        return null;
      }, 'Resposta retirada. Vaga liberada para a lista de espera.');
      if (ok) {
        setAnswerFormId(null);
        setSubmittedFormId(null);
      }
      return;
    }
    const result = await rpc('form_withdraw', { p_form_id: form.id },
      'Resposta retirada. Vaga liberada para a lista de espera.');
    if (result.ok) {
      setAnswerFormId(null);
      setSubmittedFormId(null);
    }
  };

  // ---- formulários: criar, salvar, abrir, comandar --------------------------

  const openFormDetail = (form: FormView) => {
    setSelectedFormId(form.id);
    setFormEdit(editOfForm(form,
      mode === 'demo'
        ? view.quizKeys.filter((k) => k.form_id === form.id)
        : []));
    formEditForRef.current = form.id;
    if (mode !== 'demo' && form.quizMode) {
      void fetchQuizKeys(form).then((keys) => {
        if (keys.length) {
          setFormEdit((prev) => prev && formEditForRef.current
            === form.id
            ? { ...prev, quizKeys: quizKeysEditOf(keys) }
            : prev);
        }
      });
    }
    void fetchCollaboratorResponses(form);
    setInviteMemberId('');
    setFormViewTab('perguntas');
    setResponsesTab('resumo');
    setPreview(false);
    setIndividualIndex(0);
    setTableQuery('');
    setTableFilterKey('');
    setTableFilterValue('');
    setTableSortKey('pessoa');
    setTableSortDir('asc');
    setCrossQuestionKey('');
    setReadingError(null);
    setActionGridKey('');
    setActionSubsystem('');
    setActionCell(null);
    setEventTitle('');
    setEventWhen('');
    setSizeKey('');
    setSizeQty({});
    setPurchaseTitle('');
    setTaskTitle('');
    setTaskAssignee('');
    setTaskDue('');
    setPresenceKey('');
    setPresenceTitle('');
    setPresenceWhen('');
    setCompareFormId('');
    setAudiencePick(emptyAudiencePick());
    setAddPick(emptyAudiencePick());
    setPublicoQuery('');
    setExpandedGroups({});
    setGroupMode('novo');
    setGroupTargetId('');
    setGroupName('');
    setGroupOpensAt('');
    setGroupClosesAt('');
    setGroupAnnounce(false);
    setGroupMoveExisting(false);
    setWindowEditId(null);
    setRemoveTarget(null);
    setSummaryGroupId('');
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
    if (selectedForm && formViewTab === 'respostas') {
      void fetchCollaboratorResponses(selectedForm);
      if (selectedForm.quizMode) {
        void fetchQuizSummary(selectedForm);
      }
    }
  }, [selectedForm, formViewTab, fetchAnonymous,
    fetchCollaboratorResponses, fetchQuizSummary]);

  // M4: leitura profunda. No servidor, cruzamento e funil voltam
  // agregados das RPCs, com célula mínima na anônima; no demo, a
  // mesma regra pura sobre o estado local marcado.
  const crossQuestionsOf = useCallback((form: FormView) =>
    form.questions.filter((q) => isAnswerableQ(q)
      && isCrossable(qRaw(q))), []);
  const effectiveCrossKey = selectedForm
    ? (crossQuestionsOf(selectedForm)
      .some((q) => q.key === crossQuestionKey)
      ? crossQuestionKey
      : crossQuestionsOf(selectedForm)[0]?.key ?? '')
    : '';

  useEffect(() => {
    if (mode === 'demo' || !selectedForm
      || formViewTab !== 'respostas' || responsesTab !== 'leitura') {
      return;
    }
    const form = selectedForm;
    const fetchKey = `${form.id}:${crossDimension}:`
      + `${effectiveCrossKey}`;
    if (readingFetchedRef.current.has(fetchKey)) return;
    readingFetchedRef.current.add(fetchKey);
    void (async () => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return;
      const funnel = await supabase.rpc('form_funnel', {
        p_form_id: form.id,
      });
      if (funnel.error) {
        setReadingError(isMissingFormularios(funnel.error)
          ? MISSING_FORMULARIOS : funnel.error.message);
        readingFetchedRef.current.delete(fetchKey);
        return;
      }
      setFunnelResult({
        formId: form.id, result: parseFunnel(funnel.data),
      });
      if (!effectiveCrossKey) return;
      const cross = await supabase.rpc('form_cross_tab', {
        p_form_id: form.id, p_dimension: crossDimension,
        p_question_key: effectiveCrossKey,
      });
      if (cross.error) {
        setReadingError(isMissingFormularios(cross.error)
          ? MISSING_FORMULARIOS : cross.error.message);
        readingFetchedRef.current.delete(fetchKey);
        return;
      }
      setReadingError(null);
      setCrossResult({
        formId: form.id, dimension: crossDimension,
        questionKey: effectiveCrossKey,
        result: parseCrossResult(cross.data),
      });
    })();
  }, [mode, selectedForm, formViewTab, responsesTab,
    crossDimension, effectiveCrossKey]);

  const demoCross = (form: FormView): FormCrossResult | null => {
    const question = crossQuestionsOf(form)
      .find((q) => q.key === effectiveCrossKey);
    if (!question) return null;
    return crossTabQuestion(qRaw(question),
      responsesOf(form).map((response) => ({
        group: crossLabelOf({
          cross_subsystem: response.crossSubsystem,
          cross_nucleo: response.crossNucleo,
          cross_role: response.crossRole,
          cross_season: response.crossSeason,
          cross_group: response.crossGroup,
        } as FormResponseRow, crossDimension,
        crossDimension === 'grupo'
          ? groupNameOfMember(form, response.memberId)
          : memberCrossLabel(response.memberId, crossDimension)),
        answers: response.answers,
      })), form.anonymous);
  };

  const demoFunnel = (form: FormView): FormFunnel => formFunnel(
    qRaws(form.questions),
    view.audience.filter((a) => a.formId === form.id && !a.removedAt)
      .map((a) => a.memberId),
    view.progressEvents.filter((e) => e.form_id === form.id),
    view.marks.filter((m) => m.formId === form.id)
      .map((m) => m.memberId));


  // ---- M3: resposta virando ação, sempre proposta confirmada ----
  // A tela monta a proposta editável; gravar é o clique de
  // confirmação, que no servidor confere comando do formulário e
  // permissão do módulo destino. Anônima só ação agregada, sem
  // convite nominal. No demo, a ação nasce nos registros demo e o
  // vínculo fica no estado demo marcado, sem convite gravado.

  const rawResponsesOf = useCallback(
    (form: FormView): FormResponseRow[] => responsesOf(form)
      .map((response) => ({
        id: response.id, form_id: response.formId,
        member_id: response.memberId, answers: response.answers,
        submitted_at: response.createdAt,
        updated_at: response.updatedAt,
        cross_subsystem: response.crossSubsystem,
        cross_nucleo: response.crossNucleo,
        cross_role: response.crossRole,
        cross_season: response.crossSeason,
        cross_group: response.crossGroup,
      })),
    [responsesOf]);

  const actionLinksOf = useCallback((form: FormView) =>
    view.actionLinks.filter((link) => link.form_id === form.id),
  [view.actionLinks]);

  const demoActionLink = useCallback((
    link: Omit<FormActionLink, 'id' | 'created_at' | 'created_by'>,
  ) => {
    demoMutate((draft) => {
      draft.actionLinks = [{
        ...link, id: uid('acao-demo'), created_by: userId,
        created_at: new Date().toISOString(),
      }, ...draft.actionLinks];
      return null;
    });
  }, [demoMutate, userId]);

  const gridQuestionsOf = useCallback((form: FormView) =>
    form.questions.filter((q) => isGrade(q) && !q.archived), []);
  const effectiveGridKey = selectedForm
    ? (gridQuestionsOf(selectedForm)
      .some((q) => q.key === actionGridKey)
      ? actionGridKey
      : gridQuestionsOf(selectedForm)[0]?.key ?? '')
    : '';

  // Recorte anônimo do mapa de calor vem agregado do servidor,
  // com célula mínima; sem recorte e na identificada, a regra
  // pura local sobre o que a tela já pode ler.
  useEffect(() => {
    if (mode === 'demo' || !selectedForm?.anonymous
      || formViewTab !== 'respostas' || responsesTab !== 'acoes'
      || !effectiveGridKey || !actionSubsystem) return;
    const form = selectedForm;
    let cancelled = false;
    void (async () => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return;
      const { data: result, error } = await supabase.rpc(
        'form_grid_heatmap', {
          p_form_id: form.id,
          p_question_key: effectiveGridKey,
          p_subsystem: actionSubsystem,
        });
      if (cancelled) return;
      if (error) {
        toast(isMissingFormularios(error)
          ? MISSING_FORMULARIOS : error.message, 'erro');
        return;
      }
      const row = asRow(result);
      setHeatmapRpc({
        formId: form.id, questionKey: effectiveGridKey,
        subsystem: actionSubsystem,
        result: {
          total: numOrNull(row, 'total') ?? 0,
          suppressed: row.suppressed === true,
          rows: arr(row.rows).map(String),
          columns: arr(row.columns).map(String),
          cells: arr(row.cells).map((item) => {
            const cell = asRow(item);
            return {
              row: str(cell, 'row'), column: str(cell, 'column'),
              count: numOrNull(cell, 'count') ?? 0,
              percent: numOrNull(cell, 'percent') ?? 0,
            };
          }),
          best: row.best && typeof row.best === 'object'
            ? {
              row: str(asRow(row.best), 'row'),
              column: str(asRow(row.best), 'column'),
              count: numOrNull(asRow(row.best), 'count') ?? 0,
              percent: numOrNull(asRow(row.best), 'percent') ?? 0,
            }
            : null,
        },
      });
    })();
    return () => { cancelled = true; };
  }, [mode, selectedForm, formViewTab, responsesTab,
    effectiveGridKey, actionSubsystem, toast]);

  // Comparar edições: a edição anterior anônima busca o resumo
  // agregado pela mesma RPC do resumo, com o mesmo mínimo.
  useEffect(() => {
    if (!compareFormId) return;
    const previous = formById.get(compareFormId);
    if (previous?.anonymous) void fetchAnonymous(previous);
  }, [compareFormId, formById, fetchAnonymous]);

  const confirmAvailabilityEvent = async (
    form: FormView, question: QView,
    cell: { row: string; column: string },
  ) => {
    const title = eventTitle.trim()
      || `${form.title}: ${cell.row}, ${cell.column}`;
    if (!eventWhen) {
      toast('Escolha a data e a hora do evento.', 'erro');
      return;
    }
    const startsAt = deadlineFromInput(eventWhen);
    if (mode === 'demo') {
      const id = await addRecordReturning('events', {
        title, category: 'Reunião', starts_at: startsAt,
        location: eventLocation.trim() || undefined,
        subsystem_id: eventSubsystemId || undefined,
        description: `[DEMO] Evento da disponibilidade de `
          + `"${form.title}", ${cell.row}, ${cell.column}. `
          + 'Convite nominal não é gravado no demo.',
        created_by: userId ?? undefined,
      });
      if (!id) return;
      demoActionLink({
        form_id: form.id, kind: 'evento_disponibilidade',
        question_key: question.key,
        option_value: `${cell.row} · ${cell.column}`,
        event_id: id, purchase_request_id: null, task_id: null,
      });
      toast('Evento demo criado no calendário, sem convite gravado.');
      return;
    }
    const result = await rpc('form_action_create_event', {
      p_form_id: form.id, p_question_key: question.key,
      p_row: cell.row, p_column: cell.column, p_title: title,
      p_starts_at: startsAt, p_ends_at: null,
      p_location: eventLocation.trim() || null,
      p_subsystem_id: eventSubsystemId || null,
      p_invite_respondents: !form.anonymous && eventInvite,
      p_category: 'Reunião',
    });
    if (result.ok) {
      const invited = numOrNull(asRow(result.data), 'invited') ?? 0;
      toast(form.anonymous
        ? 'Evento criado no calendário, sem convidados por ser '
          + 'pesquisa anônima.'
        : `Evento criado no calendário com ${invited} `
          + 'convidado(s) que marcaram este horário.');
      await refreshCollections(['events', 'notifications']);
    }
  };

  const confirmPresenceEvent = async (
    form: FormView, question: QView, option: string,
  ) => {
    const title = presenceTitle.trim()
      || `${form.title}: ${option}`;
    if (!presenceWhen) {
      toast('Escolha a data e a hora do evento.', 'erro');
      return;
    }
    const startsAt = deadlineFromInput(presenceWhen);
    if (mode === 'demo') {
      const id = await addRecordReturning('events', {
        title, category: 'Oficina', starts_at: startsAt,
        location: presenceLocation.trim() || undefined,
        subsystem_id: presenceSubsystemId || undefined,
        description: `[DEMO] Evento da presença confirmada em `
          + `"${form.title}", opção ${option}. A lista vem das `
          + 'vagas do formulário, sem segunda lista.',
        created_by: userId ?? undefined,
      });
      if (!id) return;
      demoActionLink({
        form_id: form.id, kind: 'evento_presenca',
        question_key: question.key, option_value: option,
        event_id: id, purchase_request_id: null, task_id: null,
      });
      toast('Evento demo criado. Confirmados e espera seguem '
        + 'nas vagas do formulário.');
      return;
    }
    const result = await rpc('form_action_presence_event', {
      p_form_id: form.id, p_question_key: question.key,
      p_option_value: option, p_title: title,
      p_starts_at: startsAt, p_ends_at: null,
      p_location: presenceLocation.trim() || null,
      p_subsystem_id: presenceSubsystemId || null,
      p_category: 'Oficina',
    });
    if (result.ok) {
      const confirmed = numOrNull(asRow(result.data), 'confirmed')
        ?? 0;
      const waiting = numOrNull(asRow(result.data), 'waiting') ?? 0;
      toast(`Evento criado com ${confirmed} confirmado(s) e `
        + `${waiting} em espera, direto das vagas.`);
      await refreshCollections(['events', 'notifications']);
    }
  };

  const confirmPurchaseDraft = async (
    form: FormView, question: QView,
    items: { label: string; quantity: number }[],
  ) => {
    const title = purchaseTitle.trim()
      || `Lista de compra: ${question.label}`;
    if (!items.length) {
      toast('Revise a lista: pelo menos um item com quantidade.',
        'erro');
      return;
    }
    const estimated = purchaseValue === ''
      ? 0 : Number(purchaseValue);
    if (Number.isNaN(estimated) || estimated < 0) {
      toast('Valor estimado precisa ser zero ou mais.', 'erro');
      return;
    }
    if (mode === 'demo') {
      const id = await addRecordReturning('purchase_requests', {
        title, status: 'rascunho', estimated_value: estimated,
        subsystem_id: purchaseSubsystemId || undefined,
        requested_by: userId ?? undefined,
        description: `[DEMO] Lista da contagem de "${form.title}": `
          + items.map((item) => `${item.label}: ${item.quantity}`)
            .join('; ')
          + '. Rascunho em revisão, ainda não é pedido.',
      });
      if (!id) return;
      demoActionLink({
        form_id: form.id, kind: 'lista_compra',
        question_key: question.key, option_value: null,
        event_id: null, purchase_request_id: id, task_id: null,
      });
      toast('Lista demo em rascunho criada em Compras, para '
        + 'revisão antes de virar pedido.');
      return;
    }
    const result = await rpc('form_action_purchase_draft', {
      p_form_id: form.id, p_question_key: question.key,
      p_title: title,
      p_subsystem_id: purchaseSubsystemId || null,
      p_items: items, p_estimated_value: estimated,
    });
    if (result.ok) {
      toast('Lista de compra em rascunho criada em Compras, '
        + 'para revisão antes de virar pedido.');
      await refreshCollections(['purchase_requests']);
    }
  };

  const confirmFeedbackTask = async (
    form: FormView,
    point: { question_key: string; question_label: string;
      item_label: string | null; average: number; total: number },
  ) => {
    const title = taskTitle.trim()
      || `Melhorar ${point.item_label ?? point.question_label}`;
    if (!taskAssignee) {
      toast('Escolha a pessoa responsável pela tarefa.', 'erro');
      return;
    }
    if (!taskDue) {
      toast('Escolha o prazo da tarefa proposta.', 'erro');
      return;
    }
    const dueAt = deadlineFromInput(`${taskDue}T23:59`);
    if (mode === 'demo') {
      const id = await addRecordReturning('tasks', {
        title, status: 'a_fazer', priority: 'media',
        assignee_ids: [taskAssignee], due_at: dueAt,
        subsystem_id: taskSubsystemId || undefined,
        project_id: taskProjectId || undefined,
        is_milestone: false, depends_on_ids: [],
        description: `[DEMO] Tarefa do ponto mais fraco de `
          + `"${form.title}": média `
          + `${point.average.toFixed(2).replace('.', ',')} em `
          + `${point.total} resposta(s).`,
        created_by: userId ?? undefined,
      });
      if (!id) return;
      demoActionLink({
        form_id: form.id, kind: 'tarefa_feedback',
        question_key: point.question_key,
        option_value: point.item_label,
        event_id: null, purchase_request_id: null, task_id: id,
      });
      toast('Tarefa demo criada em Projetos.');
      return;
    }
    const result = await rpc('form_action_create_task', {
      p_form_id: form.id, p_question_key: point.question_key,
      p_item_label: point.item_label, p_title: title,
      p_assignee_id: taskAssignee, p_due_at: dueAt,
      p_subsystem_id: taskSubsystemId || null,
      p_project_id: taskProjectId || null,
    });
    if (result.ok) {
      toast('Tarefa criada em Projetos a partir do ponto mais '
        + 'fraco, depois da sua confirmação.');
      await refreshCollections(['tasks', 'notifications']);
    }
  };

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
      confirmationMessage: fromTemplate?.confirmationMessage ?? '',
      remind3d: fromTemplate?.remind3d ?? false,
      remind1d: fromTemplate?.remind1d ?? false,
      quizMode: fromTemplate?.quizMode ?? false,
      quizRelease: fromTemplate?.quizRelease
        ?? 'apos_fechamento' as FormQuizRelease,
      quizShuffleOptions: fromTemplate?.quizShuffleOptions ?? false,
      quizReleasedAt: null,
    };
    if (mode === 'demo') {
      const id = uid('formulario');
      const ok = demoMutate((draft) => {
        draft.forms.unshift({
          id, templateId: fromTemplate?.id ?? null, title,
          description: fromTemplate?.description ?? '',
          questions: (() => {
            const keyMap = new Map(questions.map(
              (q) => [q.key, newQuestionKey()]));
            return questions.map((q) => ({
              ...q, id: uid('pergunta'),
              key: keyMap.get(q.key) ?? newQuestionKey(),
              archived: false,
              addedAfterOpen: false,
              branchRules: q.branchRules.map((rule) => ({
                ...rule,
                target: rule.target
                  ? keyMap.get(rule.target) ?? rule.target
                  : rule.target,
              })),
            }));
          })(),
          status: 'rascunho' as FormStatus,
          ...settings, responsibleId: userId, deadlineAt: null,
          opensAt: null, openedAt: null,
          createdBy: userId, createdAt: new Date().toISOString(),
          closedAt: null, lastRemindedAt: null,
          audienceDescription: '', isDemo: true,
          raw: {} as FormSurvey,
        });
        if (fromTemplate?.quizMode) {
          const created = draft.forms[0];
          const sourceKeys = draft.quizKeys.filter(
            (k) => k.template_id === fromTemplate.id);
          const fallback = sourceKeys.length ? sourceKeys
            : starterQuizKeys();
          for (const key of fallback) {
            const index = fromTemplate.questions
              .findIndex((q) => q.key === key.question_key);
            if (index < 0 || !created.questions[index]) continue;
            draft.quizKeys.push({
              ...key,
              form_id: id,
              template_id: null,
              question_key: created.questions[index].key,
            });
          }
          if (!draft.quizKeys.some((k) => k.form_id === id)) {
            created.quizMode = false;
            created.quizShuffleOptions = false;
          }
        }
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
      p_confirmation_message: settings.confirmationMessage,
      p_remind_3d: settings.remind3d,
      p_remind_1d: settings.remind1d,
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
    const combo = formComboError(edit.anonymous, qRaws(edit.questions), {
      quizMode: edit.quizMode,
      shuffleOptions: edit.quizShuffleOptions,
    });
    if (combo) errors.unshift(combo);
    if (edit.quizMode && edit.quizRelease === 'manual'
      && edit.releaseSummary) {
      errors.unshift('Resumo liberado para quem respondeu não '
        + 'combina com resultado liberado pelo responsável: a '
        + 'distribuição abriria antes da liberação. Desligue o '
        + 'resumo ou troque a regra do resultado.');
    }
    const keysPayload = quizKeysPayload(edit.questions, edit.quizKeys)
      .map((key) => ({
        ...key,
        answer: Array.isArray(key.answer)
          ? key.answer.map((item) => item.trim()).filter(Boolean)
          : key.answer,
      }));
    if (edit.quizMode) {
      if (!keysPayload.length) {
        errors.unshift('Conferência pede gabarito em pelo menos '
          + 'uma pergunta. Marque "Esta pergunta pontua" e o '
          + 'gabarito dela.');
      } else {
        const keyError = validateQuizKeys(
          qRaws(edit.questions), keysPayload);
        if (keyError) errors.unshift(keyError);
      }
    }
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
        target.confirmationMessage = edit.confirmationMessage;
        target.remind3d = edit.remind3d;
        target.remind1d = edit.remind1d;
        target.quizMode = edit.quizMode;
        target.quizRelease = edit.quizRelease;
        target.quizShuffleOptions = edit.quizMode
          && edit.quizShuffleOptions;
        if (edit.quizMode) {
          draft.quizKeys = [
            ...draft.quizKeys.filter((k) => k.form_id !== form.id),
            ...keysPayload.map((key) => ({
              ...key, form_id: form.id, template_id: null,
            })),
          ];
          // Repontua quem já respondeu, como o servidor.
          for (const response of draft.responses
            .filter((r) => r.formId === form.id && r.memberId)) {
            const result = scoreQuizResponse(
              qRaws(target.questions),
              draft.quizKeys.filter((k) => k.form_id === form.id),
              response.answers);
            draft.quizScores = [
              ...draft.quizScores
                .filter((score) => score.response_id !== response.id),
              {
                form_id: form.id, response_id: response.id,
                member_id: response.memberId as string,
                score: result.score, max_score: result.max_score,
                detail: Object.fromEntries(result.questions.map(
                  (item) => [item.question_key, {
                    correct: item.correct, points: item.points,
                  }])),
                updated_at: new Date().toISOString(),
              },
            ];
          }
        }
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
      p_confirmation_message: edit.confirmationMessage,
      p_remind_3d: edit.remind3d,
      p_remind_1d: edit.remind1d,
    };
    const configureQuiz = async (): Promise<boolean> => {
      if (!edit.quizMode && !form.quizMode) return true;
      const configured = await rpc('form_quiz_configure', {
        p_form_id: form.id,
        p_quiz_mode: edit.quizMode,
        p_quiz_release: edit.quizRelease,
        p_quiz_shuffle_options: edit.quizShuffleOptions,
        p_keys: keysPayload,
      }, undefined, { reload: false });
      if (configured.ok) {
        quizSummaryFetchedRef.current.delete(form.id);
      }
      return configured.ok;
    };
    // Desligar a conferência vem antes de salvar o resto, para
    // ligar anonimato no mesmo ato não bater na trava do
    // servidor. Ligar ou manter vem depois das perguntas, para
    // o gabarito validar contra a pergunta já gravada.
    if (!edit.quizMode && form.quizMode) {
      if (!(await configureQuiz())) return false;
    }
    if (isDraftStatus(form.status)) {
      const updated = await rpc('form_update', updateArgs,
        undefined, { reload: false });
      if (!updated.ok) return false;
      if (edit.quizMode && !(await configureQuiz())) return false;
      if (!quiet) toast('Rascunho salvo.');
      await load();
      return true;
    }
    // Aberto ou fechado: pergunta salva pela RPC própria, que
    // arquiva respondida em vez de apagar e declara acréscimo.
    // Configuração só muda com o formulário aberto, e só prazo,
    // editar resposta e liberar resumo.
    const saved = await rpc('form_save_questions', {
      p_form_id: form.id, p_questions: qRaws(edit.questions),
    }, undefined, { reload: false });
    if (!saved.ok) return false;
    if (edit.quizMode && !(await configureQuiz())) return false;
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

  const pickDescription = useCallback((pick: AudiencePick): string =>
    pick.kind === 'equipe_toda' ? 'Equipe toda ativa'
      : pick.kind === 'pessoas' ? 'Pessoas nomeadas'
        : refOptions(pick.kind)
          .filter((o) => pick.refs.includes(o.id))
          .map((o) => o.label).join(' + ')
          || 'Público definido na abertura',
  [refOptions]);

  const newAudienceView = (
    formId: string, memberId: string, groupId: string | null,
    originLabel: string, origin: FormAudienceOrigin | null,
  ): AudienceView => ({
    id: uid('publico'), formId, memberId, lastRemindedOn: null,
    groupId, removedAt: null, removedBy: null, removedReason: null,
    extensionClosesAt: null, originLabel, origin,
    addedReason: originLabel, createdAt: new Date().toISOString(),
  });

  const openForm = async (
    form: FormView, edit: FormEdit, schedule = false,
  ) => {
    // Público já montado na visão Público, com grupos e
    // janelas: abrir publica esse público, sem remontar.
    const existingRows = view.audience.filter(
      (a) => a.formId === form.id && !a.removedAt);
    const existingGroups = groupsOfForm(form)
      .filter((group) => !group.removed_at);
    const hasExisting = existingRows.length > 0;
    const ids = hasExisting
      ? existingRows.map((a) => a.memberId)
      : resolvePick(audiencePick);
    if (!ids.length) {
      toast('Escolha o público antes de abrir, aqui ou na '
        + 'visão Público.', 'erro');
      return;
    }
    if (!hasExisting && audiencePick.kind === 'equipe_toda'
      && !canManageAll) {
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
    if (schedule && (!edit.opensAt
      || deadlineFromInput(edit.opensAt)
        <= new Date().toISOString())) {
      toast('A abertura agendada precisa ser futura.', 'erro');
      return;
    }
    if (schedule && edit.deadline
      && deadlineFromInput(edit.deadline)
        <= deadlineFromInput(edit.opensAt)) {
      toast('O prazo precisa ser depois da abertura agendada.',
        'erro');
      return;
    }
    if (!(await saveForm(form, edit, true))) return;
    const description = hasExisting
      ? existingGroups.map((group) => group.name).join(' + ')
        || 'Público definido na visão Público'
      : pickDescription(audiencePick);
    if (mode === 'demo') {
      demoMutate((draft) => {
        const target = draft.forms.find((f) => f.id === form.id);
        if (!target) return 'Formulário não encontrado no demo.';
        target.audienceDescription = description;
        if (!hasExisting) {
          draft.audience = draft.audience
            .filter((a) => a.formId !== form.id);
          draft.groups = draft.groups
            .filter((g) => g.form_id !== form.id);
          const groupId = uid('grupo');
          draft.groups.push({
            id: groupId, form_id: form.id, name: 'Público geral',
            origin_label: description,
            origin: pickOrigin(audiencePick, ids),
            opens_at: null, closes_at: null,
            announce_before: false, is_default: true,
            opened_notified_at: schedule
              ? null : new Date().toISOString(),
            created_by: userId,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            removed_at: null, removed_by: null,
            removed_reason: null,
          });
          ids.forEach((memberId) => draft.audience.push(
            newAudienceView(form.id, memberId, groupId,
              description, pickOrigin(audiencePick, ids))));
        }
        if (schedule) {
          target.opensAt = deadlineFromInput(edit.opensAt);
        } else {
          target.status = 'aberto' as FormStatus;
          target.openedAt = new Date().toISOString();
          target.opensAt = null;
          target.closedAt = null;
        }
        return null;
      }, schedule
        ? `Abertura agendada para ${ids.length} pessoa(s) no demo.`
        : `Formulário aberto para ${ids.length} pessoa(s).`);
      return;
    }
    if (schedule) {
      await rpc('form_schedule_open', {
        p_form_id: form.id,
        p_opens_at: deadlineFromInput(edit.opensAt),
        p_audience: ids,
      }, `Abertura agendada para ${ids.length} pessoa(s).`);
      return;
    }
    await rpc('form_open', {
      p_form_id: form.id, p_audience: ids,
    }, `Formulário aberto para ${ids.length} pessoa(s).`);
  };

  const cancelSchedule = async (form: FormView) => {
    if (mode === 'demo') {
      demoMutate((draft) => {
        const target = draft.forms.find((f) => f.id === form.id);
        if (!target) return 'Formulário não encontrado no demo.';
        target.opensAt = null;
        draft.audience = draft.audience
          .filter((a) => a.formId !== form.id);
        draft.groups = draft.groups
          .filter((g) => g.form_id !== form.id);
        return null;
      }, 'Agendamento cancelado no demo.');
      return;
    }
    await rpc('form_cancel_schedule', { p_form_id: form.id },
      'Agendamento cancelado.');
  };

  // ---- P1 a P4: público, grupos e janelas -------------------------------
  // Quem mexe é responsável ou forms.manage_all, conferido de
  // novo no servidor. No demo marcado, a mesma regra roda sobre
  // o estado local, sem fingir servidor nem aviso real.

  const windowError = (
    form: FormView, opensAt: string | null,
    closesAt: string | null,
  ): string | null => {
    if (opensAt && closesAt && closesAt <= opensAt) {
      return 'O fechamento do grupo precisa ser depois da '
        + 'abertura dele.';
    }
    if (closesAt && form.deadlineAt && closesAt > form.deadlineAt) {
      return 'O grupo fecha no máximo no prazo geral, que é o '
        + `teto: ${fmtDateTime(form.deadlineAt)}.`;
    }
    return null;
  };

  const conferenceOf = (
    form: FormView, pick: AudiencePick, targetGroupId: string | null,
  ) => {
    const ids = resolvePick(pick);
    return {
      ids,
      conference: audienceConference(
        { id: form.id }, ids,
        view.audience.filter((a) => a.formId === form.id)
          .map(audienceRaw),
        targetGroupId, outsideScope(ids)),
    };
  };

  /** Libera vaga de quem sai do público no demo, promovendo a
   *  espera como desistir já faz. Resposta e marca ficam. */
  const releaseClaimsDemo = (
    draft: StateView, form: FormView, memberIds: string[],
  ) => {
    for (const memberId of memberIds) {
      const reconciled = reconcileSlotClaims(
        form.id, qRaws(form.questions),
        draft.claims.filter((c) => c.formId === form.id)
          .map(claimRaw),
        memberId, null, new Date().toISOString());
      draft.claims = [
        ...draft.claims.filter((c) => c.formId !== form.id),
        ...reconciled.claims.map((c) => claimView(c)),
      ];
    }
  };

  const submitGroupAudience = async (form: FormView) => {
    if (!canCommand(form)) {
      toast('Mexer no público é de quem comanda: responsável '
        + 'ou forms.manage_all.', 'erro');
      return;
    }
    const groups = groupsOfForm(form)
      .filter((group) => !group.removed_at);
    const target = groupMode === 'existente'
      ? groups.find((group) => group.id === groupTargetId)
        ?? groups[0] ?? null
      : null;
    if (groupMode === 'existente' && !target) {
      toast('Escolha o grupo de destino.', 'erro');
      return;
    }
    if (groupMode === 'novo' && !groupName.trim()) {
      toast('Dê um nome ao grupo, como Liderança ou Restante '
        + 'da equipe.', 'erro');
      return;
    }
    if (addPick.kind === 'equipe_toda' && !canManageAll) {
      toast('Público para a equipe toda é só do comando.', 'erro');
      return;
    }
    const opensAt = groupMode === 'novo' && groupOpensAt
      ? deadlineFromInput(groupOpensAt) : null;
    const closesAt = groupMode === 'novo' && groupClosesAt
      ? deadlineFromInput(groupClosesAt) : null;
    const badWindow = windowError(form, opensAt, closesAt);
    if (badWindow) { toast(badWindow, 'erro'); return; }
    const { ids, conference } = conferenceOf(
      form, addPick, target?.id ?? null);
    if (!ids.length) {
      toast('Escolha o recorte do grupo antes de gravar.', 'erro');
      return;
    }
    if (conference.outside_ids.length) {
      toast('Fora do seu escopo: '
        + conference.outside_ids.map((id) => memberName(id))
          .join(', ')
        + '. A conferência recusa o todo, sem gravar parte.',
      'erro');
      return;
    }
    const moving = groupMoveExisting
      ? conference.already_elsewhere_ids : [];
    const entering = [...conference.new_ids, ...moving];
    if (!entering.length && !conference.removed_ids.length) {
      toast('Ninguém novo neste recorte: quem já está em outro '
        + 'grupo fica onde está, salvo marcar mover.', 'erro');
      return;
    }
    const originLabel = pickDescription(addPick);
    const origin = pickOrigin(addPick, resolvePick(addPick));
    const summary = `${conference.new_ids.length} novo(s)`
      + (moving.length ? `, ${moving.length} movido(s)` : '')
      + (conference.removed_ids.length
        ? `, ${conference.removed_ids.length} readicionado(s)` : '')
      + (conference.already_elsewhere_ids.length && !moving.length
        ? `, ${conference.already_elsewhere_ids.length} já em `
          + 'outro grupo e ficam onde estão' : '');
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        let groupId = target?.id ?? null;
        if (groupMode === 'novo') {
          groupId = uid('grupo');
          draft.groups.push({
            id: groupId, form_id: form.id,
            name: groupName.trim(), origin_label: originLabel,
            origin, opens_at: opensAt, closes_at: closesAt,
            announce_before: groupAnnounce, is_default: false,
            opened_notified_at: null, created_by: userId,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            removed_at: null, removed_by: null,
            removed_reason: null,
          });
        }
        for (const memberId of conference.new_ids) {
          draft.audience.push(newAudienceView(
            form.id, memberId, groupId, originLabel, origin));
        }
        for (const memberId of [...moving,
          ...conference.removed_ids]) {
          const row = draft.audience.find((a) =>
            a.formId === form.id && a.memberId === memberId);
          if (!row) continue;
          row.groupId = groupId;
          row.removedAt = null;
          row.removedBy = null;
          row.removedReason = null;
          row.extensionClosesAt = null;
          row.originLabel = originLabel;
          row.origin = origin;
        }
        return null;
      }, groupMode === 'novo'
        ? `Grupo ${groupName.trim()} criado no demo: ${summary}.`
        : `Público atualizado no demo: ${summary}.`);
      if (ok) {
        setGroupName('');
        setGroupOpensAt('');
        setGroupClosesAt('');
        setGroupAnnounce(false);
        setGroupMoveExisting(false);
        setAddPick(emptyAudiencePick());
      }
      return;
    }
    // Grupo padrão virtual ainda não materializado no servidor:
    // adicionar gente nova usa a RPC compatível de sempre.
    if (target && isVirtualAudienceGroup(target)) {
      if (moving.length) {
        toast('O grupo padrão ainda não existe no servidor '
          + 'neste ambiente. Confira a migration 0094 antes de '
          + 'mover pessoas.', 'erro');
        return;
      }
      if (conference.new_ids.length) {
        const added = await rpc('form_add_audience', {
          p_form_id: form.id, p_audience: conference.new_ids,
          p_reason: `Adicionado depois da abertura: ${originLabel}.`,
        }, undefined, { reload: false });
        if (!added.ok) return;
      }
      if (conference.removed_ids.length) {
        const readmitted = await rpc('form_readmit_audience', {
          p_form_id: form.id,
          p_members: conference.removed_ids, p_group_id: null,
        }, undefined, { reload: false });
        if (!readmitted.ok) return;
      }
      toast(`Público atualizado: ${summary}.`);
      await load();
      return;
    }
    let groupId = target?.id ?? null;
    if (groupMode === 'novo') {
      const created = await rpc('form_group_create', {
        p_form_id: form.id, p_name: groupName.trim(),
        p_members: entering, p_origin_label: originLabel,
        p_origin: origin, p_opens_at: opensAt,
        p_closes_at: closesAt, p_announce_before: groupAnnounce,
        p_move_existing: groupMoveExisting,
      }, undefined, { reload: false });
      if (!created.ok) return;
      const row = asRow(Array.isArray(created.data)
        ? created.data[0] : created.data);
      groupId = str(row, 'group_id', 'id') || null;
      if (conference.removed_ids.length && groupId) {
        const readmitted = await rpc('form_readmit_audience', {
          p_form_id: form.id,
          p_members: conference.removed_ids, p_group_id: groupId,
        }, undefined, { reload: false });
        if (!readmitted.ok) return;
      }
      toast(`Grupo ${groupName.trim()} criado: ${summary}.`);
    } else if (target) {
      if (entering.length) {
        const added = await rpc('form_group_add_people', {
          p_group_id: target.id, p_members: entering,
          p_origin_label: originLabel, p_origin: origin,
          p_move_existing: groupMoveExisting,
        }, undefined, { reload: false });
        if (!added.ok) return;
      }
      if (conference.removed_ids.length) {
        const readmitted = await rpc('form_readmit_audience', {
          p_form_id: form.id,
          p_members: conference.removed_ids,
          p_group_id: target.id,
        }, undefined, { reload: false });
        if (!readmitted.ok) return;
      }
      toast(`Público de ${target.name} atualizado: ${summary}.`);
    }
    setGroupName('');
    setGroupOpensAt('');
    setGroupClosesAt('');
    setGroupAnnounce(false);
    setGroupMoveExisting(false);
    setAddPick(emptyAudiencePick());
    await load();
  };

  const movePeople = async (
    form: FormView, memberIds: string[], targetGroupId: string,
  ) => {
    const target = groupsOfForm(form)
      .find((group) => group.id === targetGroupId);
    if (!target || target.removed_at) {
      toast('Escolha o grupo de destino.', 'erro');
      return;
    }
    if (mode === 'demo') {
      demoMutate((draft) => {
        for (const memberId of memberIds) {
          const row = draft.audience.find((a) =>
            a.formId === form.id && a.memberId === memberId);
          if (row && !row.removedAt) {
            row.groupId = target.id;
            row.extensionClosesAt = null;
          }
        }
        return null;
      }, `${memberIds.length} pessoa(s) movida(s) para `
        + `${target.name} no demo. A janela passa a ser a do `
        + 'novo grupo.');
      return;
    }
    await rpc('form_group_move_people', {
      p_form_id: form.id, p_members: memberIds,
      p_target_group_id: target.id,
    }, `${memberIds.length} pessoa(s) movida(s) para `
      + `${target.name}. A janela passa a ser a do novo grupo.`);
  };

  const confirmRemove = async (form: FormView) => {
    if (!removeTarget || removeTarget.formId !== form.id) return;
    const { memberIds, groupId, label } = removeTarget;
    const reason = removeReason.trim() || null;
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const nowIso = new Date().toISOString();
        if (groupId) {
          const group = draft.groups.find((g) => g.id === groupId);
          if (group) {
            group.removed_at = nowIso;
            group.removed_by = userId;
            group.removed_reason = reason;
            group.updated_at = nowIso;
          }
        }
        for (const row of draft.audience.filter((a) =>
          a.formId === form.id
          && (groupId ? a.groupId === groupId
            : memberIds.includes(a.memberId))
          && !a.removedAt)) {
          row.removedAt = nowIso;
          row.removedBy = userId;
          row.removedReason = reason;
        }
        releaseClaimsDemo(draft, form, memberIds);
        return null;
      }, `${label} retirado do público no demo. Resposta, `
        + 'marca e rascunho ficam guardados e selados'
        + (removeNotify
          ? '. No demo nenhum aviso real é enviado.' : '.'));
      if (ok) {
        setRemoveTarget(null);
        setRemoveReason('');
        setRemoveNotify(false);
      }
      return;
    }
    const result = groupId
      ? await rpc('form_remove_group', {
        p_group_id: groupId, p_reason: reason,
        p_notify: removeNotify,
      }, `${label} retirado do público. Resposta, marca e `
        + 'rascunho ficam guardados e selados.')
      : await rpc('form_remove_audience', {
        p_form_id: form.id, p_members: memberIds,
        p_reason: reason, p_notify: removeNotify,
      }, `${label} retirado do público. Resposta, marca e `
        + 'rascunho ficam guardados e selados.');
    if (result.ok) {
      setRemoveTarget(null);
      setRemoveReason('');
      setRemoveNotify(false);
    }
  };

  const readmitPeople = async (
    form: FormView, memberIds: string[], groupId: string | null,
  ) => {
    const target = groupId
      ? groupsOfForm(form).find((group) => group.id === groupId)
      : null;
    if (groupId && (!target || target.removed_at)) {
      toast('Escolha um grupo ativo para readicionar.', 'erro');
      return;
    }
    if (mode === 'demo') {
      demoMutate((draft) => {
        for (const memberId of memberIds) {
          const row = draft.audience.find((a) =>
            a.formId === form.id && a.memberId === memberId);
          if (!row) continue;
          row.removedAt = null;
          row.removedBy = null;
          row.removedReason = null;
          if (target) row.groupId = target.id;
        }
        return null;
      }, `${memberIds.length} pessoa(s) readicionada(s) no `
        + 'demo, com o rascunho guardado de volta.');
      return;
    }
    await rpc('form_readmit_audience', {
      p_form_id: form.id, p_members: memberIds,
      p_group_id: target && !isVirtualAudienceGroup(target)
        ? target.id : null,
    }, `${memberIds.length} pessoa(s) readicionada(s), com o `
      + 'rascunho guardado de volta.');
  };

  const saveGroupWindow = async (
    form: FormView, group: FormAudienceGroup,
  ) => {
    const opensAt = windowEditOpensAt
      ? deadlineFromInput(windowEditOpensAt) : null;
    const closesAt = windowEditClosesAt
      ? deadlineFromInput(windowEditClosesAt) : null;
    const badWindow = windowError(form, opensAt, closesAt);
    if (badWindow) { toast(badWindow, 'erro'); return; }
    if (!windowEditName.trim()) {
      toast('O grupo precisa de nome.', 'erro');
      return;
    }
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const target = draft.groups.find((g) => g.id === group.id);
        if (!target) return 'Grupo não encontrado no demo.';
        target.name = windowEditName.trim();
        target.opens_at = opensAt;
        target.closes_at = closesAt;
        target.announce_before = windowEditAnnounce;
        target.updated_at = new Date().toISOString();
        return null;
      }, `Janela de ${windowEditName.trim()} atualizada no demo.`);
      if (ok) setWindowEditId(null);
      return;
    }
    if (isVirtualAudienceGroup(group)) {
      toast('O grupo padrão ainda não existe no servidor neste '
        + 'ambiente. Confira a migration 0094.', 'erro');
      return;
    }
    const result = await rpc('form_group_update_window', {
      p_group_id: group.id, p_name: windowEditName.trim(),
      p_opens_at: opensAt, p_closes_at: closesAt,
      p_announce_before: windowEditAnnounce,
    }, `Janela de ${windowEditName.trim()} atualizada.`);
    if (result.ok) setWindowEditId(null);
  };

  const closeGroupNow = async (
    form: FormView, group: FormAudienceGroup,
  ) => {
    if (mode === 'demo') {
      demoMutate((draft) => {
        const target = draft.groups.find((g) => g.id === group.id);
        if (!target) return 'Grupo não encontrado no demo.';
        target.closes_at = new Date().toISOString();
        target.updated_at = new Date().toISOString();
        return null;
      }, `${group.name} fechado agora no demo. Os outros `
        + 'grupos seguem na janela deles.');
      return;
    }
    await rpc('form_group_close_now', { p_group_id: group.id },
      `${group.name} fechado agora. Os outros grupos seguem `
      + 'na janela deles.');
  };

  const reopenGroup = async (
    form: FormView, group: FormAudienceGroup,
  ) => {
    const value = reopenClosesAt[group.id] ?? '';
    if (!value) {
      toast('Escolha o novo fechamento para reabrir o grupo.',
        'erro');
      return;
    }
    const closesAt = deadlineFromInput(value);
    if (closesAt <= new Date().toISOString()) {
      toast('O novo fechamento precisa ser futuro.', 'erro');
      return;
    }
    const badWindow = windowError(form, group.opens_at, closesAt);
    if (badWindow) { toast(badWindow, 'erro'); return; }
    if (mode === 'demo') {
      demoMutate((draft) => {
        const target = draft.groups.find((g) => g.id === group.id);
        if (!target) return 'Grupo não encontrado no demo.';
        target.closes_at = closesAt;
        if (target.opens_at
          && target.opens_at > new Date().toISOString()) {
          target.opens_at = new Date().toISOString();
        }
        target.updated_at = new Date().toISOString();
        return null;
      }, `${group.name} reaberto no demo até `
        + `${fmtDateTime(closesAt)}.`);
      return;
    }
    await rpc('form_group_reopen', {
      p_group_id: group.id, p_closes_at: closesAt,
    }, `${group.name} reaberto até ${fmtDateTime(closesAt)}.`);
  };

  const extendMissing = async (
    form: FormView, group: FormAudienceGroup,
  ) => {
    const days = Number(extendDays[group.id] ?? '2');
    if (!Number.isInteger(days) || days < 1 || days > 60) {
      toast('Prorrogação em dias inteiros, de 1 a 60.', 'erro');
      return;
    }
    const missing = missingByGroup(
      surveyRaw(form),
      view.audience.filter((a) => a.formId === form.id)
        .map(audienceRaw),
      view.marks.filter((m) => m.formId === form.id)
        .map((m) => ({ form_id: m.formId, member_id: m.memberId,
          responded_at: m.at })),
      view.groups,
    ).find((item) => item.group.id === group.id)?.member_ids ?? [];
    // Grupo encerrado com faltante também prorroga: a janela
    // estendida reabre só para quem falta.
    const responded = new Set(view.marks
      .filter((m) => m.formId === form.id).map((m) => m.memberId));
    const candidates = missing.length ? missing
      : view.audience
        .filter((a) => a.formId === form.id
          && a.groupId === group.id && !a.removedAt
          && !responded.has(a.memberId))
        .map((a) => a.memberId);
    if (!candidates.length) {
      toast('Ninguém faltando neste grupo para prorrogar.');
      return;
    }
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const window = groupWindow(surveyRaw(form), group);
        const base = Math.max(Date.now(),
          window.closes_at
            ? new Date(window.closes_at).getTime() : Date.now());
        let extended = new Date(
          base + days * 24 * 60 * 60 * 1000).toISOString();
        if (form.deadlineAt && extended > form.deadlineAt) {
          extended = form.deadlineAt;
        }
        if (extended <= new Date().toISOString()) {
          return 'O prazo geral já é o teto e venceu: não há '
            + 'como prorrogar sem mover o teto em '
            + 'Configurações.';
        }
        for (const memberId of candidates) {
          const row = draft.audience.find((a) =>
            a.formId === form.id && a.memberId === memberId);
          if (row) row.extensionClosesAt = extended;
        }
        return null;
      }, `Prorrogado só para ${candidates.length} faltante(s) `
        + `de ${group.name} no demo, mais ${days} dia(s) dentro `
        + 'do prazo teto. Quem já respondeu não reabre.');
      void ok;
      return;
    }
    await rpc('form_group_extend_missing', {
      p_group_id: group.id, p_days: days,
    }, `Prorrogado só para quem falta em ${group.name}, mais `
      + `${days} dia(s) dentro do prazo teto. Quem já `
      + 'respondeu não reabre.');
  };

  /** P4: guardar a divisão atual no modelo de origem, em dias
   *  relativos ao início deste formulário. */
  const saveDivisionToTemplate = async (form: FormView) => {
    const template = view.templates.find(
      (item) => item.id === form.templateId);
    if (!template) {
      toast('Este formulário não tem modelo de origem para '
        + 'guardar a divisão.', 'erro');
      return;
    }
    const division = templateGroupsFromForm(
      surveyRaw(form), groupsOfForm(form), null,
      view.audience.filter((row) => row.formId === form.id)
        .map(audienceRaw));
    if (!division.length) {
      toast('Nenhum grupo ativo para guardar no modelo.', 'erro');
      return;
    }
    if (mode === 'demo') {
      demoMutate((draft) => {
        const target = draft.templates.find(
          (item) => item.id === template.id);
        if (!target) return 'Modelo não encontrado no demo.';
        target.audienceGroups = division;
        return null;
      }, `Divisão guardada no modelo ${template.title} no `
        + 'demo, em dias relativos ao início.');
      return;
    }
    const fromForm = await rpc('form_template_groups_from_form', {
      p_form_id: form.id,
    }, undefined, { reload: false });
    if (!fromForm.ok) return;
    await rpc('form_template_set_audience_groups', {
      p_template_id: template.id,
      p_audience_groups: fromForm.data ?? division,
    }, `Divisão guardada no modelo ${template.title}, em dias `
      + 'relativos ao início.');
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
          const keyMap = new Map<string, string>();
          for (const q of target.questions) {
            keyMap.set(q.key, newQuestionKey());
          }
          const copiedQuestions = target.questions.map((q) => ({
            ...q, id: uid('pergunta'),
            key: keyMap.get(q.key) ?? q.key,
            archived: false,
            addedAfterOpen: false,
            branchRules: (q.branchRules ?? []).map((rule) => ({
              ...rule,
              target: rule.target
                ? keyMap.get(rule.target) ?? rule.target
                : rule.target,
            })),
          }));
          draft.forms.unshift({
            ...target, id: copyId,
            title: `${target.title} (cópia)`,
            status: 'rascunho' as FormStatus,
            questions: copiedQuestions,
            quizReleasedAt: null,
            deadlineAt: null, opensAt: null, openedAt: null,
            closedAt: null, lastRemindedAt: null,
            audienceDescription: '', createdBy: userId,
            responsibleId: userId ?? target.responsibleId,
            createdAt: new Date().toISOString(),
            raw: {} as FormSurvey,
          });
          for (const key of draft.quizKeys.filter(
            (item) => item.form_id === target.id)) {
            const mapped = keyMap.get(key.question_key);
            if (mapped) {
              draft.quizKeys.push({
                ...key, form_id: copyId, template_id: null,
                question_key: mapped,
              });
            }
          }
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
    const missing = missingIdsOf(form, view.audience, view.marks, view.groups);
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

  /** Exportação registrada do todo ou do recorte da tabela,
   *  declarado no registro e no nome do arquivo. Recorte anônimo
   *  abaixo da célula mínima não exporta, para o filtro não
   *  identificar ninguém; o servidor confere o declarado. */
  const exportResponses = async (
    form: FormView, kind: 'csv' | 'planilha',
    subset?: ResponseView[],
  ) => {
    const all = responsesOf(form);
    const responses = subset ?? all;
    const scope = subset ? 'recorte' : 'todo';
    const questions = form.questions.filter(isAnswerableQ);
    if (form.anonymous && all.length < ANON_MIN_RESPONSES) {
      toast(`Resumo anônimo só abre com ${ANON_MIN_RESPONSES} `
        + 'respostas. Exportação também espera o mínimo.', 'erro');
      return;
    }
    if (form.anonymous && subset
      && responses.length < ANON_MIN_CELL) {
      toast(`Recorte anônimo só exporta com ${ANON_MIN_CELL} `
        + 'linhas ou mais, para o filtro não identificar '
        + 'ninguém.', 'erro');
      return;
    }
    if (!responses.length) {
      toast('Nada para exportar neste recorte.', 'erro');
      return;
    }
    if (mode !== 'demo') {
      const logged = await rpc('form_log_export_scoped', {
        p_form_id: form.id, p_kind: kind, p_scope: scope,
        p_rows: responses.length, p_total: all.length,
      }, undefined, { reload: false });
      if (!logged.ok) return;
    }
    const hasSlots = questions.some(
      (q) => Object.keys(q.slotLimits).length);
    const headers = form.anonymous
      ? questions.map((q) => q.label)
      : ['Pessoa', 'Enviado em', ...questions.map((q) => q.label),
        ...(hasSlots ? ['Vagas'] : []),
        ...(form.quizMode ? ['Ponto da conferência'] : [])];
    const rows = responses.map((response) => {
      const cells = questions.map(
        (q) => valueText(q, response.answers[q.key]));
      if (form.anonymous) return cells;
      const vagas = view.claims
        .filter((c) => c.formId === form.id
          && c.memberId === response.memberId)
        .map((c) => `${c.optionValue}: ${c.status}`)
        .join('; ');
      const score = view.quizScores.find(
        (item) => item.response_id === response.id);
      return [
        memberName(response.memberId),
        response.createdAt ? fmtDateTime(response.createdAt) : '',
        ...cells,
        ...(hasSlots ? [vagas] : []),
        ...(form.quizMode
          ? [score ? `${score.score} de ${score.max_score}` : '']
          : []),
      ];
    });
    const slug = normalizeSearchText(form.title)
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'formulario';
    const suffix = subset ? '-recorte' : '';
    if (kind === 'csv') {
      downloadCsv(
        `calangoverso-${slug}-respostas${suffix}.csv`,
        headers, rows);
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
      }), `calangoverso-${slug}-respostas${suffix}.xlsx`);
    }
    const declared = subset
      ? `recorte de ${responses.length} de ${all.length} `
        + 'resposta(s)'
      : `todo, ${all.length} resposta(s)`;
    toast(mode === 'demo'
      ? `Exportado no demo (${declared}), sem registro real.`
      : `Exportação registrada (${declared}) e arquivo baixado.`);
  };

  // ---- M5: colaboradores, banco e liberação -------------------------------

  const inviteCollaborator = async (form: FormView) => {
    if (!inviteMemberId) {
      toast('Escolha a pessoa para convidar.', 'erro');
      return;
    }
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const existing = draft.collaborators.find(
          (c) => c.form_id === form.id
            && c.member_id === inviteMemberId);
        if (existing) existing.role = inviteRole;
        else draft.collaborators.push({
          form_id: form.id, member_id: inviteMemberId,
          role: inviteRole, invited_by: userId,
          created_at: new Date().toISOString(),
        });
        return null;
      }, `${memberName(inviteMemberId)} entrou como `
        + `${FORM_COLLABORATOR_LABEL[inviteRole].toLowerCase()} `
        + 'no demo.');
      if (ok) setInviteMemberId('');
      return;
    }
    const result = await rpc('form_collaborator_invite', {
      p_form_id: form.id,
      p_member_id: inviteMemberId,
      p_role: inviteRole,
    }, `${memberName(inviteMemberId)} entrou como `
      + `${FORM_COLLABORATOR_LABEL[inviteRole].toLowerCase()}.`);
    if (result.ok) setInviteMemberId('');
  };

  const removeCollaborator = async (
    form: FormView, memberId: string,
  ) => {
    if (mode === 'demo') {
      demoMutate((draft) => {
        draft.collaborators = draft.collaborators.filter(
          (c) => !(c.form_id === form.id
            && c.member_id === memberId));
        return null;
      }, 'Colaboração encerrada no demo.');
      return;
    }
    collabFetchedRef.current.delete(form.id);
    await rpc('form_collaborator_remove', {
      p_form_id: form.id, p_member_id: memberId,
    }, 'Colaboração encerrada.');
  };

  const releaseQuizResult = async (form: FormView) => {
    if (mode === 'demo') {
      demoMutate((draft) => {
        const target = draft.forms.find((f) => f.id === form.id);
        if (!target) return 'Formulário não encontrado no demo.';
        target.quizReleasedAt = new Date().toISOString();
        return null;
      }, 'Resultado da conferência liberado no demo.');
      return;
    }
    const result = await rpc('form_quiz_release_result', {
      p_form_id: form.id,
    }, 'Resultado da conferência liberado. Quem respondeu '
      + 'recebeu aviso interno.');
    if (result.ok) quizSummaryFetchedRef.current.delete(form.id);
  };

  /** M5: guardar pergunta no banco do escopo, com gabarito
   *  quando ela pontua. */
  const saveToBank = async (
    question: QView, key: QuizKeyEdit | null,
  ) => {
    const raw = qRaw(question);
    const answer = key ? (Array.isArray(key.answer)
      ? key.answer.map((item) => item.trim()).filter(Boolean)
      : key.answer) : null;
    if (mode === 'demo') {
      demoMutate((draft) => {
        draft.questionBank.unshift({
          id: uid('banco'),
          owner_id: userId,
          question: raw,
          answer,
          points: key?.points ?? 1,
          explanation: key?.explanation ?? '',
          archived: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        return null;
      }, 'Pergunta guardada no banco do escopo, no demo.');
      return;
    }
    await rpc('form_question_bank_save', {
      p_id: null,
      p_question: raw,
      p_answer: answer,
      p_points: key?.points ?? 1,
      p_explanation: key?.explanation ?? '',
    }, 'Pergunta guardada no banco do escopo.');
  };

  const archiveBankItem = async (item: FormQuestionBankItem) => {
    if (mode === 'demo') {
      demoMutate((draft) => {
        const target = draft.questionBank
          .find((entry) => entry.id === item.id);
        if (target) target.archived = true;
        return null;
      }, 'Pergunta do banco arquivada no demo.');
      return;
    }
    await rpc('form_question_bank_archive', {
      p_id: item.id, p_archived: true,
    }, 'Pergunta do banco arquivada.');
  };

  /** M5: importar do banco entra como cópia editável com chave
   *  nova e gabarito junto, sem vínculo com o banco. */
  const importBankInto = (
    item: FormQuestionBankItem,
    questions: QView[],
    keys: QuizKeysEdit,
    apply: (questions: QView[], keys: QuizKeysEdit) => void,
  ) => {
    const copy = qView(copyQuestionForImport(item.question), 0);
    copy.slotLimits = {};
    const nextKeys = { ...keys };
    if (item.answer !== null) {
      nextKeys[copy.key] = {
        answer: Array.isArray(item.answer)
          ? [...item.answer] : item.answer,
        points: item.points,
        explanation: item.explanation,
      };
    }
    apply([...questions, copy], nextKeys);
    toast(item.answer !== null
      ? 'Pergunta do banco importada com gabarito, como cópia '
        + 'editável.'
      : 'Pergunta do banco importada como cópia editável.');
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
    setTemplateEdit(editOfTemplate(template,
      mode === 'demo'
        ? view.quizKeys
          .filter((k) => k.template_id === template.id)
        : []));
    templateEditForRef.current = template.id;
    setTemplatePreview(false);
    if (mode !== 'demo' && template.quizMode) {
      void fetchTemplateQuizKeys(template).then((keys) => {
        if (keys.length) {
          setTemplateEdit((prev) => prev
            && templateEditForRef.current === template.id
            ? { ...prev, quizKeys: quizKeysEditOf(keys) }
            : prev);
        }
      });
    }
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
          confirmationMessage: starter?.confirmationMessage ?? '',
          remind3d: starter?.remind3d ?? false,
          remind1d: starter?.remind1d ?? false,
          quizMode: starter?.quizMode ?? false,
          quizRelease: starter?.quizRelease
            ?? 'apos_fechamento' as FormQuizRelease,
          quizShuffleOptions: starter?.quizShuffleOptions ?? false,
          audienceGroups: starter?.audienceGroups ?? [],
          isStarter: Boolean(starter?.isStarter),
          createdBy: userId, createdAt: new Date().toISOString(),
          raw: {} as FormTemplate,
        });
        if (starter?.quizMode) {
          const created = draft.templates[0];
          const sourceKeys = draft.quizKeys.filter(
            (k) => k.template_id === starter.id);
          const fallback = sourceKeys.length ? sourceKeys
            : starterQuizKeys();
          for (const key of fallback) {
            const index = starter.questions
              .findIndex((q) => q.key === key.question_key);
            if (index < 0 || !created.questions[index]) continue;
            draft.quizKeys.push({
              ...key,
              form_id: null,
              template_id: id,
              question_key: created.questions[index].key,
            });
          }
        }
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
      p_confirmation_message: starter?.confirmationMessage ?? '',
      p_remind_3d: starter?.remind3d ?? false,
      p_remind_1d: starter?.remind1d ?? false,
      p_audience_groups: starter?.audienceGroups ?? [],
    }, 'Modelo rascunho criado. Revise antes de ativar.');
    const id = resultId(result.data);
    if (result.ok && id && starter?.quizMode) {
      const sourceKeys = view.quizKeys
        .filter((k) => k.template_id === starter.id);
      const keys = (sourceKeys.length ? sourceKeys
        : starterQuizKeys())
        .filter((k) => questions.some(
          (q) => q.key === k.question_key));
      if (keys.length) {
        await rpc('form_template_quiz_configure', {
          p_template_id: id,
          p_quiz_mode: true,
          p_quiz_release: starter.quizRelease,
          p_quiz_shuffle_options: starter.quizShuffleOptions,
          p_keys: keys,
        });
      }
    }
    if (result.ok && id) setSelectedTemplateId(id);
  };

  const saveTemplate = async (
    template: TemplateView, edit: TemplateEdit,
  ): Promise<boolean> => {
    const errors = questionErrors(edit.questions);
    const combo = formComboError(edit.anonymous, qRaws(edit.questions), {
      quizMode: edit.quizMode,
      shuffleOptions: edit.quizShuffleOptions,
    });
    if (combo) errors.unshift(combo);
    if (edit.quizMode && edit.quizRelease === 'manual'
      && edit.releaseSummary) {
      errors.unshift('Resumo liberado para quem respondeu não '
        + 'combina com resultado liberado pelo responsável.');
    }
    const keysPayload = quizKeysPayload(edit.questions, edit.quizKeys)
      .map((key) => ({
        ...key,
        answer: Array.isArray(key.answer)
          ? key.answer.map((item) => item.trim()).filter(Boolean)
          : key.answer,
      }));
    if (edit.quizMode) {
      if (!keysPayload.length) {
        errors.unshift('Conferência pede gabarito em pelo menos '
          + 'uma pergunta.');
      } else {
        const keyError = validateQuizKeys(
          qRaws(edit.questions), keysPayload);
        if (keyError) errors.unshift(keyError);
      }
    }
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
        target.confirmationMessage = edit.confirmationMessage;
        target.remind3d = edit.remind3d;
        target.remind1d = edit.remind1d;
        target.quizMode = edit.quizMode;
        target.quizRelease = edit.quizRelease;
        target.quizShuffleOptions = edit.quizMode
          && edit.quizShuffleOptions;
        target.audienceGroups = edit.audienceGroups;
        if (edit.quizMode) {
          draft.quizKeys = [
            ...draft.quizKeys
              .filter((k) => k.template_id !== template.id),
            ...keysPayload.map((key) => ({
              ...key, form_id: null, template_id: template.id,
            })),
          ];
        }
        return null;
      }, 'Modelo salvo.');
    }
    const configureQuiz = async (): Promise<boolean> => {
      if (!edit.quizMode && !template.quizMode) return true;
      const configured = await rpc('form_template_quiz_configure', {
        p_template_id: template.id,
        p_quiz_mode: edit.quizMode,
        p_quiz_release: edit.quizRelease,
        p_quiz_shuffle_options: edit.quizShuffleOptions,
        p_keys: keysPayload,
      }, undefined, { reload: false });
      return configured.ok;
    };
    if (!edit.quizMode && template.quizMode) {
      if (!(await configureQuiz())) return false;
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
      p_confirmation_message: edit.confirmationMessage,
      p_remind_3d: edit.remind3d,
      p_remind_1d: edit.remind1d,
      p_audience_groups: edit.audienceGroups,
    }, undefined, { reload: false });
    if (!result.ok) return false;
    if (edit.quizMode && !(await configureQuiz())) return false;
    toast('Modelo salvo.');
    await load();
    return true;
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

  const openRepeat = (template: TemplateView) => {
    setRepeatTemplateId(template.id);
    setRepeatTitle(template.title);
    setRepeatOpensAt('');
    setRepeatDeadline('');
    setRepeatPick(emptyAudiencePick());
    // Modelo com divisão: repetir já pede a data de início e
    // usa a divisão guardada, sem remontar o público.
    setRepeatWithAudience(template.audienceGroups.length > 0);
  };

  const repeatTemplate = async (template: TemplateView) => {
    if (!userId) return;
    if (!repeatTitle.trim()) {
      toast('Dê um título novo para a repetição.', 'erro');
      return;
    }
    const hasDivision = template.audienceGroups.length > 0;
    const useDivision = hasDivision && repeatWithAudience;
    if (useDivision && !repeatOpensAt) {
      toast('A divisão do modelo pede a data de início da '
        + 'nova edição.', 'erro');
      return;
    }
    const startIso = repeatOpensAt
      ? deadlineFromInput(repeatOpensAt) : null;
    const planned = useDivision && startIso
      ? planTemplateAudienceGroups(
        template.audienceGroups, startIso)
      : [];
    const resolved = planned.map((group) => ({
      group, ids: resolvePick(originPick(group.origin)),
    }));
    const ids = useDivision
      ? [...new Set(resolved.flatMap((item) => item.ids))]
      : repeatWithAudience ? resolvePick(repeatPick) : [];
    if (repeatWithAudience && !ids.length) {
      toast(useDivision
        ? 'A divisão do modelo não resolveu ninguém neste '
          + 'cadastro. Confira os recortes guardados no modelo.'
        : 'Escolha o público da repetição.', 'erro');
      return;
    }
    if (repeatOpensAt && !repeatWithAudience) {
      toast('Agendar a repetição pede o público no mesmo ato.',
        'erro');
      return;
    }
    const outside = outsideScope(ids);
    if (outside.length) {
      toast('Público fora do seu escopo: '
        + outside.map((id) => memberName(id)).join(', ') + '.',
        'erro');
      return;
    }
    const plannedCloses = planned.map((g) => g.closes_at)
      .filter((item): item is string => Boolean(item)).sort();
    const deadlineIso = repeatDeadline
      ? deadlineFromInput(repeatDeadline)
      : plannedCloses.length
        ? plannedCloses[plannedCloses.length - 1] : null;
    if (mode === 'demo') {
      const id = uid('formulario');
      const keyMap = new Map(template.questions.map(
        (q) => [q.key, newQuestionKey()]));
      const opensNow = ids.length > 0 && (!startIso
        || startIso <= new Date().toISOString());
      const ok = demoMutate((draft) => {
        draft.forms.unshift({
          id, templateId: template.id, title: repeatTitle.trim(),
          description: template.description,
          questions: template.questions.map((q) => ({
            ...q, id: uid('pergunta'),
            key: keyMap.get(q.key) ?? newQuestionKey(),
            archived: false, addedAfterOpen: false,
            branchRules: q.branchRules.map((rule) => ({
              ...rule,
              target: rule.target
                ? keyMap.get(rule.target) ?? rule.target
                : rule.target,
            })),
          })),
          status: (opensNow ? 'aberto' : 'rascunho') as FormStatus,
          anonymous: template.anonymous,
          allowEdit: template.allowEdit,
          releaseSummary: template.releaseSummary,
          retentionDays: template.retentionDays,
          confirmationMessage: template.confirmationMessage,
          remind3d: template.remind3d,
          remind1d: template.remind1d,
          quizMode: template.quizMode,
          quizRelease: template.quizRelease,
          quizShuffleOptions: template.quizShuffleOptions,
          quizReleasedAt: null,
          responsibleId: userId,
          deadlineAt: deadlineIso,
          opensAt: opensNow ? null : startIso,
          openedAt: opensNow ? new Date().toISOString() : null,
          createdBy: userId, createdAt: new Date().toISOString(),
          closedAt: null, lastRemindedAt: null,
          audienceDescription: useDivision
            ? planned.map((g) => g.name).join(' + ') : '',
          isDemo: true,
          raw: {} as FormSurvey,
        });
        if (useDivision) {
          const placed = new Set<string>();
          for (const { group, ids: groupIds } of resolved) {
            const groupId = uid('grupo');
            draft.groups.push({
              id: groupId, form_id: id, name: group.name,
              origin_label: group.origin_label,
              origin: group.origin, opens_at: group.opens_at,
              closes_at: group.closes_at,
              announce_before: group.announce_before,
              is_default: false, opened_notified_at: null,
              created_by: userId,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              removed_at: null, removed_by: null,
              removed_reason: null,
            });
            for (const memberId of groupIds) {
              if (placed.has(memberId)) continue;
              placed.add(memberId);
              draft.audience.push(newAudienceView(
                id, memberId, groupId,
                group.origin_label, group.origin));
            }
          }
        } else if (ids.length) {
          const groupId = uid('grupo');
          draft.groups.push({
            id: groupId, form_id: id, name: 'Público geral',
            origin_label: pickDescription(repeatPick),
            origin: pickOrigin(repeatPick, ids),
            opens_at: null, closes_at: null,
            announce_before: false, is_default: true,
            opened_notified_at: opensNow
              ? new Date().toISOString() : null,
            created_by: userId,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            removed_at: null, removed_by: null,
            removed_reason: null,
          });
          ids.forEach((memberId) => draft.audience.push(
            newAudienceView(id, memberId, groupId,
              pickDescription(repeatPick),
              pickOrigin(repeatPick, ids))));
        }
        if (template.quizMode) {
          const sourceKeys = draft.quizKeys.filter(
            (k) => k.template_id === template.id);
          const fallback = sourceKeys.length ? sourceKeys
            : starterQuizKeys();
          for (const key of fallback) {
            const newKey = keyMap.get(key.question_key);
            if (!newKey) continue;
            draft.quizKeys.push({
              ...key, form_id: id, template_id: null,
              question_key: newKey,
            });
          }
        }
        return null;
      }, useDivision
        ? 'Repetição criada no demo com a divisão do modelo e '
          + 'a data de início virando a janela de cada grupo.'
        : 'Repetição criada com vínculo com o modelo. Ela está '
          + 'em Meus formulários.');
      if (ok) {
        setRepeatTemplateId(null);
        setSelectedFormId(id);
      }
      return;
    }
    const result = await rpc('form_repeat_template', {
      p_template_id: template.id,
      p_title: repeatTitle.trim(),
      p_opens_at: startIso,
      p_deadline_at: deadlineIso,
      p_audience: ids.length ? ids : null,
    }, useDivision
      ? 'Repetição criada com a divisão do modelo e a data de '
        + 'início virando a janela de cada grupo.'
      : 'Repetição criada com vínculo com o modelo. Ela está '
        + 'em Meus formulários.');
    if (result.ok) {
      setRepeatTemplateId(null);
      const id = resultId(result.data);
      if (id) setSelectedFormId(id);
    }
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
  // P2: Para responder lê a janela da pessoa. Antes da janela
  // não aparece, salvo anúncio opcional com cartão mínimo sem
  // perguntas. Fechado para o grupo sem resposta é encerrado.
  const pendingForms = myForms
    .filter((form) => myWindow(form).state === 'aberto'
      && !myMark(form.id))
    .filter((form) => matches(form.title, answerQuery))
    .sort((a, b) => (myWindow(a).closes_at ?? '9999')
      .localeCompare(myWindow(b).closes_at ?? '9999'));
  const announcedForms = myForms
    .filter((form) => {
      const window = myWindow(form);
      return window.state === 'aguardando'
        && window.announce_before && !myMark(form.id);
    })
    .filter((form) => matches(form.title, answerQuery))
    .sort((a, b) => (myWindow(a).opens_at ?? '9999')
      .localeCompare(myWindow(b).opens_at ?? '9999'));
  const announcedCards = mode === 'demo'
    ? announcedForms.map((form) => ({
      formId: form.id, title: form.title,
      groupName: groupNameOfMember(form, userId) ?? '',
      opensAt: myWindow(form).opens_at,
      closesAt: myWindow(form).closes_at,
      responsibleId: form.responsibleId as string | null,
    }))
    : announcedRpc.map((item) => ({
      ...item, responsibleId: null as string | null,
    }));
  const answeredForms = myForms
    .filter((form) => Boolean(myMark(form.id)))
    .filter((form) => matches(form.title, answerQuery))
    .sort((a, b) => (myMark(b.id)?.at ?? '')
      .localeCompare(myMark(a.id)?.at ?? ''));
  const closedUnanswered = myForms
    .filter((form) => myWindow(form).state === 'encerrado'
      && !myMark(form.id))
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
          <SummaryList form={form} responses={responses}
            dynamicOptions={dynamicOptions} />
        )}
      </div>
    );
  };

  /** M5: resultado da conferência para quem respondeu. Antes
   *  da liberação, só a regra declarada, sem ponto nem
   *  gabarito. */
  const renderQuizResultPanel = (form: FormView) => {
    if (!form.quizMode) return null;
    const mine = myQuizResult?.formId === form.id
      ? myQuizResult : null;
    const released = quizResultReleased({
      quiz_mode: form.quizMode,
      quiz_release: form.quizRelease,
      quiz_released_at: form.quizReleasedAt,
      status: form.status,
    });
    if (!released || !mine?.released || !mine.result) {
      return (
        <div className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
          <p className="font-semibold">Conferência de entendimento</p>
          <p className="mt-0.5">
            {form.quizRelease === 'imediato'
              ? 'O resultado abre logo depois de enviar.'
              : form.quizRelease === 'manual'
                ? 'O resultado abre quando o responsável liberar. '
                  + 'Até lá, ponto, gabarito e explicação ficam '
                  + 'guardados no servidor.'
                : 'O resultado abre depois do fechamento. Até lá, '
                  + 'ponto, gabarito e explicação ficam guardados '
                  + 'no servidor.'}
            {' '}Sem nota oficial e sem ranking.
          </p>
          {released && (
            <button type="button" className={`${btnGhost} mt-2`}
              onClick={() => void fetchMyQuizResult(form)}>
              Ver meu resultado
            </button>
          )}
        </div>
      );
    }
    const result = mine.result;
    return (
      <div className="grid gap-2 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
        <p className="text-sm font-semibold">
          Seu resultado: {result.score} de {result.max_score}{' '}
          ponto(s)
          {result.percent !== null
            ? ` (${String(result.percent).replace('.', ',')}%)`
            : ''}
        </p>
        <p className="text-xs text-neutral-600 dark:text-neutral-400">
          Conferência de entendimento, sem nota oficial e sem
          ranking. A resposta não edita depois que o resultado
          libera.
        </p>
        {result.questions.map((item) => (
          <div key={item.question_key}
            className="rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
            <p className="font-semibold">
              {item.correct ? 'Acertou' : 'Não acertou'} ·{' '}
              {item.points} de {item.max_points} ponto(s)
            </p>
            <p className="mt-0.5">{item.label}</p>
            <p className="mt-0.5 text-neutral-600 dark:text-neutral-400">
              Sua resposta: {item.own_answer || 'sem resposta'}
            </p>
            <p className="text-neutral-600 dark:text-neutral-400">
              Resposta certa: {item.correct_answer}
            </p>
            {item.explanation && (
              <p className="mt-0.5">{item.explanation}</p>
            )}
          </div>
        ))}
      </div>
    );
  };

  const renderAnswerView = (form: FormView) => {
    const mark = myMark(form.id);
    const draft = myDraft(form.id);
    const quizReleased = form.quizMode && quizResultReleased({
      quiz_mode: form.quizMode,
      quiz_release: form.quizRelease,
      quiz_released_at: form.quizReleasedAt,
      status: form.status,
    });
    const canEdit = Boolean(mark) && form.allowEdit && !form.anonymous
      && formAnswerableForMe(form) && !quizReleased;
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
                  : form.allowEdit && myWindow(form).closes_at
                    ? ` Você pode editar a resposta até ${fmtDateTime(myWindow(form).closes_at as string)}, fechamento do seu grupo.`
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
              {form.confirmationMessage && (
                <p className="whitespace-pre-wrap rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm leading-relaxed dark:border-yellow-700 dark:bg-carbon-700">
                  {form.confirmationMessage}
                </p>
              )}
              {renderQuizResultPanel(form)}
              {countsOf(form).filter((c) => c.own_status)
                .map((count) => (
                  <p key={`${count.question_key}-${count.option_value}`}
                    className="text-sm font-semibold">
                    {count.option_value}:{' '}
                    {count.own_status === 'confirmada'
                      ? 'vaga confirmada.'
                      : `lista de espera, posição ${count.own_position ?? ''}. Se abrir vaga, você sobe e recebe aviso interno.`}
                  </p>
                ))}
              <div className="grid gap-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                  Cópia da sua resposta
                  {form.anonymous
                    ? ' (só nesta tela: a resposta gravou sem vínculo)'
                    : ''}
                </p>
                {activeQViews(form.questions).filter(isAnswerableQ)
                  .filter((q) => pathQuestions(
                    qRaws(form.questions), answers)
                    .some((item) => item.key === q.key))
                  .map((q) => (
                    <p key={q.key} className="text-sm">
                      <span className="font-semibold">{q.label}:</span>{' '}
                      {valueText(q, answers[q.key]) || 'sem resposta'}
                    </p>
                  ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnPrimary}
                  onClick={() => {
                    setAnswerFormId(null);
                    setSubmittedFormId(null);
                  }}>
                  Voltar para a lista
                </button>
                {!form.anonymous && formAnswerableForMe(form)
                  && !(form.quizMode && quizResultReleased({
                    quiz_mode: form.quizMode,
                    quiz_release: form.quizRelease,
                    quiz_released_at: form.quizReleasedAt,
                    status: form.status,
                  })) && (
                  <button type="button" className={btnGhost}
                    disabled={busy}
                    onClick={() => void withdrawAnswer(form)}>
                    Desistir e liberar vaga
                  </button>
                )}
              </div>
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
          dynamicOptions={dynamicOptions}
          counts={countsOf(form)}
          shuffleSeedBase={form.quizMode
            && form.quizShuffleOptions && userId
            ? `${userId}:${form.id}` : undefined}
          title={form.title}
          description={form.description}
          questions={form.questions}
          answers={answers}
          disabled={locked || !formAnswerableForMe(form)}
          onChange={(next) => {
            answersDirtyRef.current = true;
            setAnswers(next);
          }}
          headerExtra={(
            <div className="grid gap-2">
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Responsável {memberName(form.responsibleId)}
                {myWindow(form).closes_at
                  ? ` · fecha para você em ${fmtDateTime(myWindow(form).closes_at as string)}`
                  : ' · sem fechamento para o seu grupo'}
                {form.anonymous ? ' · resposta anônima' : ''}
              </p>
              {form.anonymous && (
                <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                  {ANON_NOTICE}
                </p>
              )}
              {form.quizMode && (
                <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                  Conferência de entendimento, identificada.
                  {form.quizShuffleOptions
                    ? ' As opções aparecem embaralhadas para você.'
                    : ''}
                  {' '}Resultado{' '}
                  {form.quizRelease === 'imediato'
                    ? 'logo depois de enviar'
                    : form.quizRelease === 'manual'
                      ? 'quando o responsável liberar'
                      : 'depois do fechamento'}
                  , com explicação por pergunta. Sem nota oficial
                  e sem ranking.
                </p>
              )}
              {mark && form.quizMode
                && renderQuizResultPanel(form)}
              {form.questions.some(
                (q) => Object.keys(q.slotLimits).length) && (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Opção com vaga mostra a contagem ao vivo. Lotado
                  entra na lista de espera em ordem de chegada e
                  sobe com aviso interno quando alguém desiste ou
                  edita para fora.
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
              {!formAnswerableForMe(form) && !mark && (
                <p className="text-sm font-semibold">
                  {myWindow(form).state === 'aguardando'
                    && myWindow(form).opens_at
                    ? 'Este formulário abre para você em '
                      + `${fmtDateTime(myWindow(form).opens_at as string)}.`
                    : 'Este formulário está fechado para o seu '
                      + 'grupo e não aceita mais resposta.'}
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
        {!locked && formAnswerableForMe(form) && (
          <div className="mx-auto flex w-full max-w-3xl flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={busy}
              onClick={() => {
                const errors = answerErrors(form.questions, answers, dynamicOptions);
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
            {mark && !form.anonymous && (
              <button type="button" className={btnGhost}
                disabled={busy}
                onClick={() => void withdrawAnswer(form)}>
                Desistir e liberar vaga
              </button>
            )}
          </div>
        )}
        {locked && mark && !form.anonymous
          && formAnswerableForMe(form) && (
          <div className="mx-auto flex w-full max-w-3xl flex-wrap gap-2">
            <button type="button" className={btnGhost}
              disabled={busy}
              onClick={() => void withdrawAnswer(form)}>
              Desistir e liberar vaga
            </button>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Desistir apaga a sua resposta e libera a vaga para
              a lista de espera. Depois dá para responder de novo
              enquanto estiver aberto.
            </p>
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
                    + (myWindow(form).closes_at
                      ? `até ${fmtDateTime(myWindow(form).closes_at as string)}, fechamento do seu grupo.`
                      : 'enquanto o formulário estiver aberto.')
                  : 'Depois de enviar, não dá para editar a resposta '
                    + 'neste formulário.'}
            </p>
            <div className="grid max-h-64 gap-1.5 overflow-y-auto">
              {activeQViews(form.questions).filter(isAnswerableQ)
                .filter((q) => pathQuestions(
                  qRaws(form.questions), answers)
                  .some((item) => item.key === q.key))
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
            hint="Formulário com a janela aberta para você aparece aqui, pelo fechamento do seu grupo. Respondido fica recolhido no fim desta aba." />
        ) : (
          <div className="grid gap-3">
            {pendingForms.map((form) => {
              const draft = myDraft(form.id);
              const window = myWindow(form);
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
                      {window.closes_at
                        ? `Fecha para você em ${fmtDateTime(window.closes_at)}`
                        : 'Sem fechamento para o seu grupo'}
                      {' · '}responsável {memberName(form.responsibleId)}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {dueSoonIds.has(form.id) ? (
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
                      {form.quizMode && (
                        <Pill tone="yellow">conferência</Pill>
                      )}
                    </div>
                  </div>
                  <button type="button" className={btnPrimary}
                    onClick={() => openAnswer(form)}>
                    {draft ? 'Continuar resposta' : 'Responder'}
                  </button>
                </article>
              );
            })}
          </div>
        )}
        {announcedCards.length > 0 && (
          <div className="grid gap-3">
            <h3 className="font-title text-lg">Abre em breve para você</h3>
            {announcedCards.map((card) => (
              <article key={card.formId}
                className={`${cardCls} flex flex-wrap items-start gap-3 p-4`}>
                <div className="min-w-0 flex-1 basis-64">
                  <h4 className="font-title text-lg leading-tight">
                    {card.title}
                  </h4>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-neutral-600 dark:text-neutral-400">
                    <Clock size={14} aria-hidden />
                    {card.opensAt
                      ? `Abre para você em ${fmtDateTime(card.opensAt)}`
                      : 'Abertura do seu grupo a definir'}
                    {card.groupName ? ` · ${card.groupName}` : ''}
                    {card.responsibleId
                      ? ` · responsável ${memberName(card.responsibleId)}`
                      : ''}
                  </p>
                  <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                    Anúncio antecipado do seu grupo: as perguntas
                    só aparecem quando a janela abrir.
                  </p>
                </div>
                <Pill tone="neutral">aguardando abertura</Pill>
              </article>
            ))}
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
                const quizReleased = form.quizMode
                  && quizResultReleased({
                    quiz_mode: form.quizMode,
                    quiz_release: form.quizRelease,
                    quiz_released_at: form.quizReleasedAt,
                    status: form.status,
                  });
                const canEdit = form.allowEdit && !form.anonymous
                  && formAnswerableForMe(form) && !quizReleased;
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
                    {form.quizMode && (
                      <Pill tone="yellow">conferência</Pill>
                    )}
                    {form.quizMode && (
                      <button type="button" className={btnGhost}
                        onClick={() => {
                          setQuizResultFormId(form.id);
                          void fetchMyQuizResult(form);
                        }}>
                        {quizReleased
                          ? 'Ver meu resultado'
                          : 'Resultado da conferência'}
                      </button>
                    )}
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
                      Fechou para o seu grupo sem a sua resposta
                      {myWindow(form).closes_at
                        ? ` · fechou em ${fmtDateTime(myWindow(form).closes_at as string)}`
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

  const renderReading = (form: FormView) => {
    const crossQuestions = crossQuestionsOf(form);
    const question = crossQuestions
      .find((q) => q.key === effectiveCrossKey);
    const cross = mode === 'demo' ? demoCross(form)
      : crossResult && crossResult.formId === form.id
        && crossResult.dimension === crossDimension
        && crossResult.questionKey === effectiveCrossKey
        ? crossResult.result : null;
    const funnel = mode === 'demo' ? demoFunnel(form)
      : funnelResult && funnelResult.formId === form.id
        ? funnelResult.result : null;
    const evolution = responseEvolution(view.marks
      .filter((m) => m.formId === form.id).map((m) => m.at));
    const maxDay = Math.max(1, ...evolution.map((d) => d.count));
    const dayLabel = (day: string) => {
      const [year, month, date] = day.split('-');
      return `${date}/${month}/${year}`;
    };
    return (
      <div className="grid gap-3">
        {readingError && mode !== 'demo' && (
          <div className={warnCls} role="alert">{readingError}</div>
        )}
        <div className={`${cardCls} grid gap-3 p-4`}>
          <h3 className="font-title text-lg">Cruzamento</h3>
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Recorte congelado no momento do envio: subsistema
            principal, núcleo de Gestão, cargo, temporada de
            ingresso e grupo de acesso de quem respondeu.
            Resposta identificada anterior a esta leitura usa o
            cadastro atual.
            {form.anonymous
              ? ` Na anônima, só recorte com ${ANON_MIN_CELL} `
                + 'respostas ou mais na pergunta é detalhado, '
                + 'agregado no servidor e sem vínculo com a '
                + 'pessoa. Recorte abaixo do mínimo fica omitido '
                + 'e declarado.'
              : ''}
            {' '}Grade, matriz, ordenação e texto têm leitura
            própria no resumo e não entram no cruzamento.
          </p>
          {crossQuestions.length === 0 ? (
            <CompactEmpty title="Nenhuma pergunta cruzável"
              hint="Escolha única, lista, caixas, sim ou não, aceite, escala e número entram no cruzamento." />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <Field label="Recorte">
                  <select className={inputCls} value={crossDimension}
                    onChange={(e) => setCrossDimension(
                      e.target.value as FormCrossDimension)}>
                    {FORM_CROSS_DIMENSIONS.map((dimension) => (
                      <option key={dimension} value={dimension}>
                        {FORM_CROSS_DIMENSION_LABEL[dimension]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Pergunta">
                  <select className={inputCls}
                    value={effectiveCrossKey}
                    onChange={(e) => setCrossQuestionKey(
                      e.target.value)}>
                    {crossQuestions.map((q) => (
                      <option key={q.key} value={q.key}>
                        {q.label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              {!cross ? (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Carregando cruzamento agregado do servidor.
                </p>
              ) : cross.total === 0 ? (
                <CompactEmpty title="Nenhuma resposta nesta pergunta"
                  hint="O cruzamento aparece conforme as respostas chegam." />
              ) : (
                <div className="grid gap-3">
                  <p className="text-sm">
                    {question?.label} por{' '}
                    {FORM_CROSS_DIMENSION_LABEL[crossDimension]
                      .toLowerCase()}: {cross.total} resposta(s)
                    na pergunta.
                    {cross.suppressed_groups > 0
                      ? ` ${cross.suppressed_groups} recorte(s) `
                        + `com ${cross.suppressed_responses} `
                        + 'resposta(s) omitido(s) pela célula '
                        + `mínima de ${cross.min_cell}, sem detalhe.`
                      : ''}
                  </p>
                  {cross.groups.map((group) => (
                    <div key={group.label}
                      className="grid gap-1.5 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                      <p className="flex flex-wrap justify-between gap-2 text-sm font-semibold">
                        <span>{group.label}</span>
                        <span className="font-normal text-neutral-600 dark:text-neutral-400">
                          {group.total} resposta(s)
                        </span>
                      </p>
                      {group.options.map((option) => (
                        <BarRow key={option.label}
                          label={option.label}
                          count={option.count}
                          percent={option.percent}
                          total={group.total} />
                      ))}
                      {group.average !== null && (
                        <p className="text-sm">
                          Média {group.average.toFixed(2)
                            .replace('.', ',')}
                          {group.min !== null
                            ? ` · menor ${group.min}` : ''}
                          {group.max !== null
                            ? ` · maior ${group.max}` : ''}
                        </p>
                      )}
                    </div>
                  ))}
                  {cross.groups.length === 0 && (
                    <p className="text-sm font-semibold">
                      Nenhum recorte atingiu a célula mínima de{' '}
                      {cross.min_cell} respostas nesta pergunta.
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <div className={`${cardCls} grid gap-3 p-4`}>
          <h3 className="font-title text-lg">
            Evolução dos envios
          </h3>
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Envios por dia na marca de já respondeu, que vale para
            identificada e anônima sem ligar conteúdo a pessoa.
            Editar a resposta move a marca para o último envio.
          </p>
          {evolution.length === 0 ? (
            <CompactEmpty title="Nenhum envio ainda"
              hint="A evolução aparece conforme as respostas chegam." />
          ) : (
            <div className="grid gap-1.5">
              {evolution.map((day) => (
                <div key={day.day} className="grid gap-1">
                  <p className="flex flex-wrap justify-between gap-2 text-sm">
                    <span>{dayLabel(day.day)}</span>
                    <span className="text-neutral-600 dark:text-neutral-400">
                      {day.count} envio(s) · acumulado{' '}
                      {day.cumulative}
                    </span>
                  </p>
                  <ProgressBar percent={Math.round(
                    (day.count / maxDay) * 100)} />
                </div>
              ))}
            </div>
          )}
        </div>
        <div className={`${cardCls} grid gap-3 p-4`}>
          <h3 className="font-title text-lg">Funil por seção</h3>
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Quantos abriram, onde pararam e quantos enviaram, só
            em contagem de pessoas. O registro é um evento mínimo
            sem conteúdo: abertura e primeira resposta em cada
            seção, sem expor resposta de quem não enviou. Envio
            anterior a esta leitura não tem evento de abertura e
            aparece só em enviaram.
          </p>
          {!funnel ? (
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Carregando funil agregado do servidor.
            </p>
          ) : (
            <div className="grid gap-1.5">
              <p className="text-sm">
                Público {funnel.audience} · abriram{' '}
                {funnel.opened} · enviaram {funnel.submitted}
              </p>
              {funnel.sections.map((section) => (
                <div key={section.key || 'inicio'}
                  className="grid gap-1">
                  <p className="flex flex-wrap justify-between gap-2 text-sm">
                    <span>
                      {section.key === ''
                        ? 'Início (abertura)' : section.label}
                    </span>
                    <span className="text-neutral-600 dark:text-neutral-400">
                      chegaram {section.reached} · pararam aqui{' '}
                      {section.stopped}
                    </span>
                  </p>
                  <ProgressBar percent={funnel.audience
                    ? Math.round(
                      (section.reached / funnel.audience) * 100)
                    : 0} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderActions = (form: FormView, missing: string[]) => {
    const responses = rawResponsesOf(form);
    const links = actionLinksOf(form);
    const command = canCommand(form);
    const gridQuestions = gridQuestionsOf(form);
    const gridQuestion = gridQuestions
      .find((q) => q.key === effectiveGridKey);
    const subsystemNames = [...new Set([
      ...data.subsystems.filter((item) => item.is_active)
        .map((item) => item.name),
      ...responses.map((response) => response.cross_subsystem)
        .filter((name): name is string => Boolean(name)),
    ])].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const localHeatmap = gridQuestion
      ? availabilityHeatmap(qRaw(gridQuestion),
        responses.map((response) => ({
          answers: response.answers,
          subsystem: response.cross_subsystem
            ?? memberCrossLabel(response.member_id, 'subsistema'),
        })), {
          subsystem: actionSubsystem || null,
          anonymous: form.anonymous,
        })
      : null;
    const heatmap = form.anonymous && actionSubsystem
      && mode !== 'demo'
      ? (heatmapRpc && heatmapRpc.formId === form.id
        && heatmapRpc.questionKey === effectiveGridKey
        && heatmapRpc.subsystem === actionSubsystem
        ? heatmapRpc.result : null)
      : localHeatmap;
    const cell = actionCell
      ?? (heatmap?.best
        ? { row: heatmap.best.row, column: heatmap.best.column }
        : null);
    const cellRespondents = gridQuestion && cell
      && !form.anonymous
      ? gridCellRespondents(qRaw(gridQuestion), responses,
        cell.row, cell.column)
      : [];
    const choiceQuestions = form.questions.filter((q) =>
      !q.archived && (q.type === 'escolha_unica'
        || q.type === 'lista_suspensa'
        || q.type === 'caixas_selecao'));
    const sizeQuestion = choiceQuestions
      .find((q) => q.key === sizeKey)
      ?? choiceQuestions.find((q) =>
        /tamanho|uniforme|camisa/i.test(q.label))
      ?? choiceQuestions[0];
    const counts = sizeQuestion
      ? choiceCounts(qRaw(sizeQuestion), responses) : [];
    const purchaseItems = counts.flatMap((item) => {
      const raw = sizeQty[`${sizeQuestion?.key}:${item.label}`];
      const quantity = raw === undefined
        ? item.count : Number(raw);
      return Number.isInteger(quantity) && quantity > 0
        ? [{ label: item.label, quantity }] : [];
    });
    const point = weakestPoint(qRaws(form.questions), responses);
    const presenceOptions = form.questions
      .filter((q) => !q.archived
        && Object.keys(q.slotLimits).length)
      .flatMap((q) => Object.keys(q.slotLimits)
        .map((option) => ({ question: q, option })));
    const presenceChoice = presenceOptions.find((item) =>
      `${item.question.key}\u0000${item.option}` === presenceKey)
      ?? presenceOptions[0];
    const presence = presenceChoice
      ? presenceList(view.claims
        .filter((claim) => claim.formId === form.id)
        .map(claimRaw), form.id, presenceChoice.question.key,
        presenceChoice.option)
      : { confirmed: [], waiting: [] };
    const presenceLink = presenceChoice
      ? links.find((link) => link.kind === 'evento_presenca'
        && link.question_key === presenceChoice.question.key
        && link.option_value === presenceChoice.option)
      : undefined;
    const actionReason = (allowed: boolean, permission: string) =>
      !command
        ? 'Só quem comanda o formulário confirma ação. Quem só '
          + 'lê respostas vê a proposta sem gravar.'
        : !allowed
          ? `Confirmar pede a permissão ${permission} do módulo `
            + 'destino, conferida também no servidor.'
          : null;
    const fmtAverage = (value: number) =>
      value.toFixed(2).replace('.', ',');
    return (
      <div className="grid gap-3">
        <div className={`${cardCls} grid gap-2 p-4`}>
          <h3 className="font-title text-lg">Resposta virando ação</h3>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Tudo aqui é proposta editável. Nada é criado sozinho:
            evento, lista de compra e tarefa só nascem no clique
            de confirmação de quem comanda o formulário, com a
            permissão do módulo destino conferida no servidor.
            {form.anonymous
              ? ' Pesquisa anônima só gera ação agregada, sem '
                + 'convite nominal e sem nome de quem falta.'
              : ''}
            {mode === 'demo'
              ? ' No demo, a ação nasce marcada nos registros de '
                + 'demonstração e convite nominal não é gravado.'
              : ''}
          </p>
          {links.length > 0 && (
            <div className="grid gap-1">
              <p className="text-sm font-semibold">
                Já virou ação a partir deste formulário
              </p>
              <ul className="grid gap-1 text-sm">
                {links.map((link) => (
                  <li key={link.id}>
                    {link.kind === 'evento_disponibilidade'
                      && `Evento de disponibilidade (${link.option_value ?? ''}) no calendário.`}
                    {link.kind === 'evento_presenca'
                      && `Evento de presença (${link.option_value ?? ''}) no calendário, alimentado pelas vagas.`}
                    {link.kind === 'lista_compra'
                      && 'Lista de compra em rascunho em Compras, para revisão antes do pedido.'}
                    {link.kind === 'tarefa_feedback'
                      && `Tarefa de feedback${link.option_value ? ` (${link.option_value})` : ''} em Projetos.`}
                    {' '}
                    <span className="text-neutral-600 dark:text-neutral-400">
                      {fmtDateTime(link.created_at)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className={`${cardCls} grid gap-3 p-4`}>
          <h3 className="font-title text-lg">
            Disponibilidade e evento no calendário
          </h3>
          {gridQuestions.length === 0 ? (
            <CompactEmpty title="Sem grade de disponibilidade"
              hint="Pergunta de grade de dias e turnos gera mapa de calor e proposta de evento aqui." />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <Field label="Grade">
                  <select className={inputCls}
                    value={effectiveGridKey}
                    onChange={(e) => {
                      setActionGridKey(e.target.value);
                      setActionCell(null);
                    }}>
                    {gridQuestions.map((q) => (
                      <option key={q.key} value={q.key}>
                        {q.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Recorte por subsistema">
                  <select className={inputCls}
                    value={actionSubsystem}
                    onChange={(e) => {
                      setActionSubsystem(e.target.value);
                      setActionCell(null);
                    }}>
                    <option value="">Toda a equipe que respondeu</option>
                    {subsystemNames.map((name) => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </select>
                </Field>
              </div>
              {!heatmap ? (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Carregando mapa de calor agregado do servidor.
                </p>
              ) : heatmap.suppressed ? (
                <div className={warnCls} role="status">
                  Recorte de {actionSubsystem} com {heatmap.total}
                  {' '}resposta(s) na grade. Na anônima, recorte
                  abaixo de {ANON_MIN_CELL} respostas não detalha
                  célula, para não identificar ninguém.
                </div>
              ) : heatmap.total === 0 ? (
                <CompactEmpty title="Nenhuma resposta na grade"
                  hint="O mapa de calor aparece conforme as respostas chegam." />
              ) : (
                <>
                  <p className="text-sm">
                    {heatmap.total} resposta(s) na grade
                    {actionSubsystem
                      ? ` no recorte de ${actionSubsystem}` : ''}.
                    {heatmap.best
                      ? ` Maior concentração: ${heatmap.best.row}, `
                        + `${heatmap.best.column}, com `
                        + `${heatmap.best.count} de ${heatmap.total} `
                        + `(${heatmap.best.percent}%).`
                      : ''}
                    {' '}Clique numa célula para escolher o horário
                    proposto.
                  </p>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[28rem] text-left text-sm">
                      <thead>
                        <tr>
                          <th className="px-2 py-1.5 font-semibold">
                            <span className="sr-only">Dia</span>
                          </th>
                          {heatmap.columns.map((column) => (
                            <th key={column}
                              className="px-2 py-1.5 text-center font-semibold">
                              {column}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {heatmap.rows.map((row) => (
                          <tr key={row}
                            className="border-t border-neutral-200 dark:border-carbon-700">
                            <th className="px-2 py-1.5 font-semibold">
                              {row}
                            </th>
                            {heatmap.columns.map((column) => {
                              const item = heatmap.cells.find(
                                (entry) => entry.row === row
                                  && entry.column === column);
                              const count = item?.count ?? 0;
                              const percent = item?.percent ?? 0;
                              const chosen = cell?.row === row
                                && cell?.column === column;
                              return (
                                <td key={column} className="p-1">
                                  <button type="button"
                                    aria-pressed={chosen}
                                    aria-label={`${row}, ${column}: ${count} de ${heatmap.total}`}
                                    className={`w-full rounded-lg px-2 py-1.5 text-center ${chosen ? 'ring-2 ring-neutral-900 dark:ring-calango' : ''}`}
                                    style={{
                                      backgroundColor: count
                                        ? `rgba(255, 204, 0, ${0.15 + (percent / 100) * 0.75})`
                                        : undefined,
                                      color: count
                                        ? '#0a0a0a' : undefined,
                                    }}
                                    onClick={() => setActionCell(
                                      { row, column })}>
                                    <span className="font-semibold">
                                      {count}
                                    </span>
                                    <span className="block text-xs">
                                      {percent}%
                                    </span>
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {cell && gridQuestion && (
                    <div className="grid gap-2 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                      <p className="text-sm font-semibold">
                        Proposta de evento: {cell.row}, {cell.column}
                      </p>
                      {form.anonymous ? (
                        <p className="text-sm text-neutral-600 dark:text-neutral-400">
                          Pesquisa anônima: o evento sai sem
                          convidados, porque convite nominal
                          ligaria a resposta à pessoa.
                        </p>
                      ) : (
                        <p className="text-sm text-neutral-600 dark:text-neutral-400">
                          {cellRespondents.length} respondente(s)
                          marcaram este horário
                          {cellRespondents.length
                            ? `: ${cellRespondents.map((id) => memberName(id)).join(', ')}`
                            : ''}.
                        </p>
                      )}
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Field label="Título do evento">
                          <input className={inputCls}
                            value={eventTitle}
                            placeholder={`${form.title}: ${cell.row}, ${cell.column}`}
                            onChange={(e) => setEventTitle(
                              e.target.value)} />
                        </Field>
                        <Field label="Data e hora escolhidas">
                          <input type="datetime-local"
                            className={inputCls} value={eventWhen}
                            onChange={(e) => setEventWhen(
                              e.target.value)} />
                        </Field>
                        <Field label="Local">
                          <input className={inputCls}
                            value={eventLocation}
                            onChange={(e) => setEventLocation(
                              e.target.value)} />
                        </Field>
                        <Field label="Subsistema do evento">
                          <select className={inputCls}
                            value={eventSubsystemId}
                            onChange={(e) => setEventSubsystemId(
                              e.target.value)}>
                            <option value="">Geral</option>
                            {data.subsystems.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name}
                              </option>
                            ))}
                          </select>
                        </Field>
                      </div>
                      {!form.anonymous && (
                        <Switch
                          label="Convidar quem marcou este horário"
                          hint="Convite nominal só em formulário identificado, com aviso interno."
                          checked={eventInvite}
                          onChange={setEventInvite} />
                      )}
                      {actionReason(canCalendarManage,
                        'calendar.manage') && (
                        <p className="text-sm text-neutral-600 dark:text-neutral-400">
                          {actionReason(canCalendarManage,
                            'calendar.manage')}
                        </p>
                      )}
                      <div>
                        <button type="button" className={btnPrimary}
                          disabled={busy || !command
                            || !canCalendarManage}
                          onClick={() => void confirmAvailabilityEvent(
                            form, gridQuestion, cell)}>
                          Confirmar e criar evento
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        <div className={`${cardCls} grid gap-3 p-4`}>
          <h3 className="font-title text-lg">
            Tamanhos e lista de compra em rascunho
          </h3>
          {choiceQuestions.length === 0 || !sizeQuestion ? (
            <CompactEmpty title="Sem pergunta de escolha"
              hint="Tamanho de camisa e uniforme em escolha única, lista ou caixas gera a contagem aqui." />
          ) : (
            <>
              <Field label="Pergunta da contagem">
                <select className={inputCls}
                  value={sizeQuestion.key}
                  onChange={(e) => setSizeKey(e.target.value)}>
                  {choiceQuestions.map((q) => (
                    <option key={q.key} value={q.key}>{q.label}</option>
                  ))}
                </select>
              </Field>
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Contagem por tamanho com quantidade editável para
                revisão. Quem falta:{' '}
                {form.anonymous
                  ? `${missing.length} pessoa(s), sem nome por ser `
                    + 'pesquisa anônima.'
                  : missing.length
                    ? missing.map((id) => memberName(id)).join(', ')
                    : 'ninguém, todo o público respondeu.'}
              </p>
              <div className="grid gap-1.5">
                {counts.map((item) => (
                  <div key={item.label}
                    className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="min-w-24 flex-1 font-semibold">
                      {item.label}
                    </span>
                    <span className="text-neutral-600 dark:text-neutral-400">
                      {item.count} resposta(s) ({item.percent}%)
                    </span>
                    <label className="flex items-center gap-1.5">
                      Quantidade
                      <input type="number" min="0" step="1"
                        className={`${inputCls} w-24`}
                        aria-label={`Quantidade de ${item.label}`}
                        value={sizeQty[`${sizeQuestion.key}:${item.label}`]
                          ?? String(item.count)}
                        onChange={(e) => setSizeQty((prev) => ({
                          ...prev,
                          [`${sizeQuestion.key}:${item.label}`]:
                            e.target.value,
                        }))} />
                    </label>
                  </div>
                ))}
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <Field label="Título da lista">
                  <input className={inputCls} value={purchaseTitle}
                    placeholder={`Lista de compra: ${sizeQuestion.label}`}
                    onChange={(e) => setPurchaseTitle(
                      e.target.value)} />
                </Field>
                <Field label="Subsistema">
                  <select className={inputCls}
                    value={purchaseSubsystemId}
                    onChange={(e) => setPurchaseSubsystemId(
                      e.target.value)}>
                    <option value="">Geral</option>
                    {data.subsystems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Valor estimado (R$)">
                  <input type="number" min="0" step="0.01"
                    className={inputCls} value={purchaseValue}
                    onChange={(e) => setPurchaseValue(
                      e.target.value)} />
                </Field>
              </div>
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                A lista nasce em Compras como rascunho em revisão,
                fora do total estimado. Só vira pedido quando quem
                pediu enviar em Compras.
              </p>
              {actionReason(canPurchaseRequest,
                'purchases.request') && (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  {actionReason(canPurchaseRequest,
                    'purchases.request')}
                </p>
              )}
              <div>
                <button type="button" className={btnPrimary}
                  disabled={busy || !command || !canPurchaseRequest
                    || purchaseItems.length === 0}
                  onClick={() => void confirmPurchaseDraft(
                    form, sizeQuestion, purchaseItems)}>
                  Confirmar e gerar rascunho em Compras
                </button>
              </div>
            </>
          )}
        </div>

        <div className={`${cardCls} grid gap-3 p-4`}>
          <h3 className="font-title text-lg">
            Ponto mais fraco e tarefa proposta
          </h3>
          {!point ? (
            <CompactEmpty title="Sem escala respondida"
              hint="Pergunta de escala ou matriz de escala com resposta aponta o ponto mais fraco aqui." />
          ) : (
            <>
              <p className="text-sm">
                Ponto mais fraco: <strong>
                  {point.item_label ?? point.question_label}
                </strong>
                {point.item_label
                  ? `, em ${point.question_label}` : ''}
                , média {fmtAverage(point.average)} de{' '}
                {point.scale_max} em {point.total} resposta(s).
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="Título da tarefa">
                  <input className={inputCls} value={taskTitle}
                    placeholder={`Melhorar ${point.item_label ?? point.question_label}`}
                    onChange={(e) => setTaskTitle(e.target.value)} />
                </Field>
                <Field label="Responsável">
                  <select className={inputCls} value={taskAssignee}
                    onChange={(e) => setTaskAssignee(
                      e.target.value)}>
                    <option value="">Escolher pessoa</option>
                    {activeMembers.map((member) => (
                      <option key={member.id} value={member.id}>
                        {memberDisplay(member)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Prazo">
                  <input type="date" className={inputCls}
                    value={taskDue}
                    onChange={(e) => setTaskDue(e.target.value)} />
                </Field>
                <Field label="Projeto ligado">
                  <select className={inputCls} value={taskProjectId}
                    onChange={(e) => {
                      setTaskProjectId(e.target.value);
                      const project = data.projects.find(
                        (item) => item.id === e.target.value);
                      if (project?.subsystem_id) {
                        setTaskSubsystemId(project.subsystem_id);
                      }
                    }}>
                    <option value="">Sem projeto</option>
                    {data.projects
                      .filter((item) => item.status !== 'Arquivado')
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="Subsistema">
                  <select className={inputCls}
                    value={taskSubsystemId}
                    onChange={(e) => setTaskSubsystemId(
                      e.target.value)}>
                    <option value="">Geral</option>
                    {data.subsystems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              {actionReason(canTasksManage, 'tasks.manage') && (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  {actionReason(canTasksManage, 'tasks.manage')}
                </p>
              )}
              <div>
                <button type="button" className={btnPrimary}
                  disabled={busy || !command || !canTasksManage}
                  onClick={() => void confirmFeedbackTask(
                    form, point)}>
                  Confirmar e criar tarefa em Projetos
                </button>
              </div>
            </>
          )}
        </div>

        <div className={`${cardCls} grid gap-3 p-4`}>
          <h3 className="font-title text-lg">
            Presença com vaga e evento no calendário
          </h3>
          {presenceOptions.length === 0 || !presenceChoice ? (
            <CompactEmpty title="Sem vaga neste formulário"
              hint="Opção com vaga confirmada alimenta o evento do calendário aqui, sem segunda lista." />
          ) : (
            <>
              <Field label="Opção com vaga">
                <select className={inputCls}
                  value={`${presenceChoice.question.key}\u0000${presenceChoice.option}`}
                  onChange={(e) => setPresenceKey(e.target.value)}>
                  {presenceOptions.map((item) => (
                    <option key={`${item.question.key}:${item.option}`}
                      value={`${item.question.key}\u0000${item.option}`}>
                      {item.question.label}: {item.option}
                    </option>
                  ))}
                </select>
              </Field>
              <p className="text-sm">
                Confirmadas ({presence.confirmed.length}):{' '}
                {presence.confirmed.length
                  ? presence.confirmed.map((id) => memberName(id))
                    .join(', ')
                  : 'ninguém ainda'}.
                {' '}Espera ({presence.waiting.length}):{' '}
                {presence.waiting.length
                  ? presence.waiting.map((id, index) =>
                    `${index + 1}. ${memberName(id)}`).join(', ')
                  : 'sem lista de espera'}.
              </p>
              {presenceLink ? (
                <p className="text-sm font-semibold">
                  Esta presença já tem evento no calendário,
                  alimentado pelas vagas: promoção, desistência e
                  edição para fora refletem no evento, sem segunda
                  lista nem segundo evento.
                </p>
              ) : (
                <>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Field label="Título do evento">
                      <input className={inputCls}
                        value={presenceTitle}
                        placeholder={`${form.title}: ${presenceChoice.option}`}
                        onChange={(e) => setPresenceTitle(
                          e.target.value)} />
                    </Field>
                    <Field label="Data e hora do evento">
                      <input type="datetime-local"
                        className={inputCls} value={presenceWhen}
                        onChange={(e) => setPresenceWhen(
                          e.target.value)} />
                    </Field>
                    <Field label="Local">
                      <input className={inputCls}
                        value={presenceLocation}
                        onChange={(e) => setPresenceLocation(
                          e.target.value)} />
                    </Field>
                    <Field label="Subsistema do evento">
                      <select className={inputCls}
                        value={presenceSubsystemId}
                        onChange={(e) => setPresenceSubsystemId(
                          e.target.value)}>
                        <option value="">Geral</option>
                        {data.subsystems.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  {actionReason(canCalendarManage,
                    'calendar.manage') && (
                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                      {actionReason(canCalendarManage,
                        'calendar.manage')}
                    </p>
                  )}
                  <div>
                    <button type="button" className={btnPrimary}
                      disabled={busy || !command
                        || !canCalendarManage}
                      onClick={() => void confirmPresenceEvent(
                        form, presenceChoice.question,
                        presenceChoice.option)}>
                      Confirmar e criar evento da presença
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  const renderCompare = (form: FormView) => {
    const editions = form.templateId
      ? view.forms.filter((item) => item.id !== form.id
        && item.templateId === form.templateId
        && (canManageAll || item.createdBy === userId
          || item.responsibleId === userId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : [];
    const previous = editions.find((item) => item.id === compareFormId)
      ?? editions[0];
    const currentResponses = rawResponsesOf(form);
    const previousResponses = previous
      ? rawResponsesOf(previous) : [];
    const anonBlocked = (form.anonymous
      && currentResponses.length < ANON_MIN_RESPONSES)
      || (previous?.anonymous
        && previousResponses.length < ANON_MIN_RESPONSES);
    const rows = previous && !anonBlocked
      ? compareEditions(qRaws(form.questions), currentResponses,
        qRaws(previous.questions), previousResponses)
      : [];
    const fmtAverage = (value: number | null) => value === null
      ? 'sem média' : value.toFixed(2).replace('.', ',');
    const fmtDelta = (value: number | null) => value === null
      ? 'sem variação'
      : `${value > 0 ? '+' : ''}${value.toFixed(2).replace('.', ',')}`;
    return (
      <div className="grid gap-3">
        <div className={`${cardCls} grid gap-3 p-4`}>
          <h3 className="font-title text-lg">
            Comparar edições do mesmo modelo
          </h3>
          {!form.templateId ? (
            <CompactEmpty title="Formulário sem modelo"
              hint="Comparação pede vínculo com modelo, como na repetição a partir do modelo." />
          ) : editions.length === 0 ? (
            <CompactEmpty title="Sem outra edição deste modelo"
              hint="Repita o modelo com título e datas novos para comparar média, distribuição e amostra entre edições." />
          ) : (
            <>
              <Field label="Edição anterior">
                <select className={inputCls}
                  value={previous?.id ?? ''}
                  onChange={(e) => setCompareFormId(e.target.value)}>
                  {editions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title} ({FORM_STATUS_LABEL[item.status]})
                    </option>
                  ))}
                </select>
              </Field>
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Edição atual: {form.title}, {currentResponses.length}
                {' '}resposta(s). Edição anterior:{' '}
                {previous?.title}, {previousResponses.length}
                {' '}resposta(s). Amostra de cada pergunta declarada
                na linha, variação é atual menos anterior.
              </p>
              {anonBlocked ? (
                <div className={warnCls} role="status">
                  Comparação anônima só com {ANON_MIN_RESPONSES}
                  {' '}respostas ou mais nas duas edições, como o
                  resumo anônimo.
                </div>
              ) : rows.length === 0 ? (
                <CompactEmpty title="Sem pergunta comparável"
                  hint="Pergunta respondível nas edições aparece aqui." />
              ) : rows.map((row) => (
                <div key={row.key}
                  className="grid gap-1.5 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                  <p className="flex flex-wrap justify-between gap-2 text-sm font-semibold">
                    <span>{row.label}</span>
                    <span className="font-normal text-neutral-600 dark:text-neutral-400">
                      amostra atual {row.current_total} · anterior{' '}
                      {row.previous_total}
                    </span>
                  </p>
                  {(row.current_average !== null
                    || row.previous_average !== null) && (
                    <p className="text-sm">
                      Média atual {fmtAverage(row.current_average)}
                      {' '}· anterior {fmtAverage(row.previous_average)}
                      {' '}· variação {fmtDelta(row.average_delta)}
                    </p>
                  )}
                  {row.options.map((option) => (
                    <p key={option.label}
                      className="flex flex-wrap justify-between gap-2 text-sm">
                      <span>{option.label}</span>
                      <span className="text-neutral-600 dark:text-neutral-400">
                        {option.current_average !== null
                          || option.previous_average !== null
                          ? `média atual ${fmtAverage(option.current_average)} · anterior ${fmtAverage(option.previous_average)} · variação ${fmtDelta(option.average_delta)} · amostra ${option.current_count} e ${option.previous_count}`
                          : `atual ${option.current_count} (${option.current_percent}%) · anterior ${option.previous_count} (${option.previous_percent}%) · variação ${option.delta_pp > 0 ? '+' : ''}${option.delta_pp} pontos percentuais`}
                      </span>
                    </p>
                  ))}
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    );
  };

  // ---- P1 a P4: visão Público ------------------------------------------
  const windowText = (window: FormWindow): string => {
    const opens = window.opens_at
      ? `abre ${fmtDateTime(window.opens_at)}` : 'abertura geral';
    const closes = window.closes_at
      ? `fecha ${fmtDateTime(window.closes_at)}`
      : 'sem fechamento próprio';
    return `${opens} · ${closes}`;
  };
  const windowTone = (state: FormWindow['state']) =>
    state === 'aberto' ? 'yellow' as const
      : state === 'aguardando' ? 'neutral' as const
        : state === 'retirado' ? 'red' as const : 'green' as const;

  const renderPublico = (form: FormView) => {
    const command = canCommand(form);
    // Fechado só reabre grupo, edita janela para reabrir e
    // prorroga faltantes. Arquivado não mexe em nada.
    const canChangeAudience = command
      && (isDraftStatus(form.status) || isOpenStatus(form.status));
    const canAdjustWindow = command
      && !isArchivedStatus(form.status);
    const groups = groupsOfForm(form);
    const activeGroups = groups.filter((group) => !group.removed_at);
    const removedGroups = groups.filter((group) => group.removed_at);
    const rows = view.audience.filter((a) => a.formId === form.id);
    const responded = new Set(view.marks
      .filter((m) => m.formId === form.id).map((m) => m.memberId));
    const progress = progressOf(form, view.audience, view.marks,
      view.responses, view.groups);
    const removedRows = rows.filter((row) => row.removedAt);
    const target = groupMode === 'existente'
      ? activeGroups.find((group) => group.id === groupTargetId)
        ?? activeGroups[0] ?? null
      : null;
    const { conference } = conferenceOf(
      form, addPick, target?.id ?? null);
    const template = view.templates.find(
      (item) => item.id === form.templateId);
    // Linha do tempo: domínio do primeiro marco ao teto.
    const stamps = [
      form.openedAt, form.opensAt, form.createdAt,
      form.deadlineAt, new Date().toISOString(),
      ...activeGroups.flatMap((group) => {
        const window = groupWindow(surveyRaw(form), group);
        return [window.opens_at, window.closes_at];
      }),
    ].filter((item): item is string => Boolean(item))
      .map((item) => new Date(item).getTime())
      .filter((item) => !Number.isNaN(item));
    const domainStart = Math.min(...stamps);
    const domainEnd = Math.max(...stamps, domainStart + 86400000);
    const pct = (iso: string | null, fallback: number) => {
      if (!iso) return fallback;
      const time = new Date(iso).getTime();
      if (Number.isNaN(time)) return fallback;
      return Math.min(100, Math.max(0,
        ((time - domainStart) / (domainEnd - domainStart)) * 100));
    };
    const todayPct = pct(new Date().toISOString(), 0);
    const milestones = activeGroups.flatMap((group) => {
      const window = groupWindow(surveyRaw(form), group);
      return [
        ...(window.opens_at ? [{
          at: window.opens_at, label: `Abre ${group.name}`,
        }] : []),
        ...(window.closes_at ? [{
          at: window.closes_at, label: `Fecha ${group.name}`,
        }] : []),
      ];
    }).sort((a, b) => a.at.localeCompare(b.at));
    const personRow = (row: AudienceView) => {
      const group = groupOfAudienceRow(audienceRaw(row), groups);
      const state = audiencePersonState(
        surveyRaw(form), audienceRaw(row), group,
        responded.has(row.memberId));
      const moveTarget = moveTargetByMember[row.memberId]
        ?? activeGroups.find((item) => item.id !== row.groupId)?.id
        ?? '';
      return (
        <li key={row.memberId}
          className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
          <span className="min-w-0 flex-1 basis-48">
            <span className="font-semibold">
              {memberName(row.memberId)}
            </span>
            <span className="block text-xs text-neutral-600 dark:text-neutral-400">
              {row.originLabel || row.addedReason
                || 'Origem não registrada'}
              {row.extensionClosesAt && !row.removedAt
                ? ` · prorrogado até ${fmtDateTime(row.extensionClosesAt)}`
                : ''}
              {row.removedAt
                ? ` · retirado em ${fmtDateTime(row.removedAt)}`
                  + (row.removedBy
                    ? ` por ${memberName(row.removedBy)}` : '')
                  + (row.removedReason
                    ? `: ${row.removedReason}` : '')
                : ''}
            </span>
          </span>
          <Pill tone={state === 'respondeu' ? 'green'
            : state === 'falta' ? 'yellow'
              : state === 'retirado' ? 'red' : 'neutral'}>
            {state === 'retirado' && responded.has(row.memberId)
              ? 'retirado depois de responder'
              : FORM_PERSON_STATE_LABEL[state].toLowerCase()}
          </Pill>
          {canChangeAudience && !row.removedAt && (
            <span className="flex flex-wrap items-center gap-1.5">
              {activeGroups.length > 1 && (
                <>
                  <select className={inputCls} value={moveTarget}
                    aria-label={`Mover ${memberName(row.memberId)} para o grupo`}
                    onChange={(e) => setMoveTargetByMember({
                      ...moveTargetByMember,
                      [row.memberId]: e.target.value,
                    })}>
                    {activeGroups
                      .filter((item) => item.id !== row.groupId)
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                  </select>
                  <button type="button" className={btnGhost}
                    disabled={busy || !moveTarget}
                    onClick={() => void movePeople(
                      form, [row.memberId], moveTarget)}>
                    Mover
                  </button>
                </>
              )}
              <button type="button" className={btnGhost}
                disabled={busy}
                onClick={() => {
                  setRemoveTarget({
                    formId: form.id, memberIds: [row.memberId],
                    groupId: null, label: memberName(row.memberId),
                  });
                  setRemoveReason('');
                  setRemoveNotify(false);
                }}>
                Retirar
              </button>
            </span>
          )}
          {canChangeAudience && row.removedAt && (
            <button type="button" className={btnGhost}
              disabled={busy}
              onClick={() => void readmitPeople(
                form, [row.memberId],
                readmitTargetId || (group && !group.removed_at
                  ? group.id : null))}>
              <RotateCcw size={16} aria-hidden /> Readicionar
            </button>
          )}
        </li>
      );
    };
    return (
      <div className="grid gap-3">
        <div className={`${cardCls} grid gap-2 p-4`}>
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <Users size={16} aria-hidden />
            {progress.responded} de {progress.released} liberado(s)
            responderam · {progress.total} no público
            {progress.waiting
              ? ` · ${progress.waiting} aguardando abertura` : ''}
            {progress.removed
              ? ` · ${progress.removed} retirado(s)` : ''}
          </p>
          <ProgressBar percent={progress.percent} />
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Uma pessoa em um grupo. O prazo geral é o teto
            {form.deadlineAt
              ? `: ${fmtDateTime(form.deadlineAt)}` : ' e este '
                + 'formulário não tem teto declarado'}.
            Aguardando não é faltante e retirado sai do
            denominador, mantendo resposta, marca e rascunho
            selados.
            {!command
              ? ' Você lê o público sem comandar: mexer é do '
                + 'responsável ou de forms.manage_all.'
              : ''}
          </p>
          <SearchBox value={publicoQuery}
            onChange={setPublicoQuery}
            label="Buscar pessoa no público" />
        </div>

        {activeGroups.length > 0 && (
          <div className={`${cardCls} grid gap-3 p-4`}>
            <h3 className="font-title text-lg">
              Janelas dos grupos
            </h3>
            <div className="hidden gap-2 sm:grid">
              {activeGroups.map((group) => {
                const window = groupWindow(surveyRaw(form), group);
                const left = pct(window.opens_at, 0);
                const right = pct(window.closes_at, 100);
                return (
                  <div key={group.id}
                    className="grid grid-cols-[10rem_1fr] items-center gap-3">
                    <span className="truncate text-sm font-semibold">
                      {group.name}
                    </span>
                    <span className="relative block h-5 rounded-full bg-neutral-100 dark:bg-carbon-700">
                      <span aria-hidden
                        className={window.state === 'aberto'
                          ? 'absolute top-0 h-5 rounded-full bg-calango'
                          : window.state === 'aguardando'
                            ? 'absolute top-0 h-5 rounded-full border-2 border-yellow-500 bg-transparent'
                            : 'absolute top-0 h-5 rounded-full bg-neutral-300 dark:bg-carbon-600'}
                        style={{
                          left: `${left}%`,
                          width: `${Math.max(2, right - left)}%`,
                        }} />
                      <span aria-hidden
                        className="absolute top-[-2px] h-6 w-0.5 bg-black dark:bg-white"
                        style={{ left: `${todayPct}%` }} />
                    </span>
                    <span className="col-start-2 text-xs text-neutral-600 dark:text-neutral-400">
                      {FORM_WINDOW_LABEL[window.state]} ·{' '}
                      {windowText(window)}
                    </span>
                  </div>
                );
              })}
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Faixa amarela é janela aberta, contorno é
                aguardando e cinza é encerrado. O traço marca
                hoje.
              </p>
            </div>
            <ol className="grid gap-1.5 sm:hidden">
              {milestones.map((milestone, index) => (
                <li key={`${milestone.at}-${index}`}
                  className="flex flex-wrap justify-between gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
                  <span className="font-semibold">
                    {milestone.label}
                  </span>
                  <span className="text-neutral-600 dark:text-neutral-400">
                    {fmtDateTime(milestone.at)}
                  </span>
                </li>
              ))}
              {milestones.length === 0 && (
                <li className="text-sm text-neutral-600 dark:text-neutral-400">
                  Sem marco de janela: vale o ritmo geral.
                </li>
              )}
            </ol>
          </div>
        )}

        {activeGroups.length === 0 && (
          <CompactEmpty title="Público ainda não montado"
            hint={command
              ? 'Monte os grupos aqui antes de abrir, ou escolha o público no cartão de abertura em Perguntas. Abrir publica o público montado.'
              : 'Quem comanda ainda não montou o público deste formulário.'} />
        )}

        {activeGroups.map((group) => {
          const window = groupWindow(surveyRaw(form), group);
          const groupRows = rows.filter(
            (row) => row.groupId === group.id && !row.removedAt);
          const visibleRows = groupRows.filter((row) =>
            matches(memberName(row.memberId), publicoQuery));
          const groupProg = groupProgress(
            surveyRaw(form), group,
            rows.map(audienceRaw),
            view.marks.filter((m) => m.formId === form.id)
              .map((m) => ({ form_id: m.formId,
                member_id: m.memberId, responded_at: m.at })),
            view.groups);
          const expanded = expandedGroups[group.id]
            ?? Boolean(publicoQuery);
          const editingWindow = windowEditId === group.id;
          return (
            <section key={group.id}
              className={`${cardCls} grid gap-3 p-4`}>
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1 basis-64">
                  <h3 className="font-title text-lg leading-tight">
                    {group.name}
                    {group.is_default ? ' · padrão' : ''}
                  </h3>
                  <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">
                    {group.origin_label || 'Origem não registrada'}
                    {' · '}{groupRows.length} pessoa(s)
                    {' · '}{windowText(window)}
                    {group.announce_before
                      ? ' · anuncia antes da janela' : ''}
                  </p>
                  <div className="mt-2 grid max-w-md gap-1">
                    <ProgressBar percent={groupProg.percent} />
                    <p className="text-xs text-neutral-600 dark:text-neutral-400">
                      {groupProg.responded} de {groupProg.released}{' '}
                      liberado(s) responderam
                      {groupProg.waiting
                        ? ` · ${groupProg.waiting} aguardando` : ''}
                      {groupProg.missing
                        ? ` · ${groupProg.missing} faltante(s)` : ''}
                    </p>
                  </div>
                </div>
                <Pill tone={windowTone(window.state)}>
                  {FORM_WINDOW_LABEL[window.state].toLowerCase()}
                </Pill>
                <button type="button" className={btnGhost}
                  aria-expanded={expanded}
                  onClick={() => setExpandedGroups({
                    ...expandedGroups, [group.id]: !expanded,
                  })}>
                  {expanded
                    ? <ChevronUp size={16} aria-hidden />
                    : <ChevronDown size={16} aria-hidden />}
                  Pessoas ({groupRows.length})
                </button>
              </div>
              {canAdjustWindow && (
                <div className="flex flex-wrap items-end gap-2">
                  {canChangeAudience && (
                  <button type="button" className={btnGhost}
                    disabled={busy}
                    onClick={() => {
                      setGroupMode('existente');
                      setGroupTargetId(group.id);
                    }}>
                    <UserPlus size={16} aria-hidden />
                    Adicionar pessoas
                  </button>
                  )}
                  <button type="button" className={btnGhost}
                    disabled={busy}
                    onClick={() => {
                      setWindowEditId(editingWindow
                        ? null : group.id);
                      setWindowEditName(group.name);
                      setWindowEditOpensAt(
                        deadlineInputValue(group.opens_at));
                      setWindowEditClosesAt(
                        deadlineInputValue(group.closes_at));
                      setWindowEditAnnounce(group.announce_before);
                    }}>
                    <Clock size={16} aria-hidden /> Editar janela
                  </button>
                  {window.state === 'aberto' && (
                    <button type="button" className={btnGhost}
                      disabled={busy}
                      onClick={() => void closeGroupNow(form, group)}>
                      <Lock size={16} aria-hidden /> Fechar agora
                    </button>
                  )}
                  {window.state === 'encerrado'
                    && (isOpenStatus(form.status)
                      || isClosedStatus(form.status)) && (
                    <span className="flex flex-wrap items-end gap-1.5">
                      <Field label="Reabrir até">
                        <input className={inputCls}
                          type="datetime-local"
                          value={reopenClosesAt[group.id] ?? ''}
                          onChange={(e) => setReopenClosesAt({
                            ...reopenClosesAt,
                            [group.id]: e.target.value,
                          })} />
                      </Field>
                      <button type="button" className={btnGhost}
                        disabled={busy}
                        onClick={() => void reopenGroup(form, group)}>
                        <RotateCcw size={16} aria-hidden /> Reabrir
                      </button>
                    </span>
                  )}
                  {(window.state === 'aberto'
                    || window.state === 'encerrado')
                    && (isOpenStatus(form.status)
                      || isClosedStatus(form.status)) && (
                    <span className="flex flex-wrap items-end gap-1.5">
                      <Field label="Prorrogar faltantes (dias)">
                        <input className={inputCls} type="number"
                          min={1} max={60}
                          value={extendDays[group.id] ?? '2'}
                          onChange={(e) => setExtendDays({
                            ...extendDays,
                            [group.id]: e.target.value,
                          })} />
                      </Field>
                      <button type="button" className={btnGhost}
                        disabled={busy}
                        onClick={() => void extendMissing(
                          form, group)}>
                        Prorrogar só faltantes
                      </button>
                    </span>
                  )}
                  {canChangeAudience && (
                  <button type="button" className={btnGhost}
                    disabled={busy}
                    onClick={() => {
                      setRemoveTarget({
                        formId: form.id,
                        memberIds: groupRows.map(
                          (row) => row.memberId),
                        groupId: group.id, label: group.name,
                      });
                      setRemoveReason('');
                      setRemoveNotify(false);
                    }}>
                    <Trash2 size={16} aria-hidden /> Retirar grupo
                  </button>
                  )}
                </div>
              )}
              {canAdjustWindow && editingWindow && (
                <div className="grid gap-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Nome do grupo">
                      <input className={inputCls}
                        value={windowEditName}
                        onChange={(e) => setWindowEditName(
                          e.target.value)} />
                    </Field>
                    <Field label="Abre em (vazio herda o geral)">
                      <input className={inputCls}
                        type="datetime-local"
                        value={windowEditOpensAt}
                        onChange={(e) => setWindowEditOpensAt(
                          e.target.value)} />
                    </Field>
                    <Field label="Fecha em (vazio herda o teto)">
                      <input className={inputCls}
                        type="datetime-local"
                        value={windowEditClosesAt}
                        onChange={(e) => setWindowEditClosesAt(
                          e.target.value)} />
                    </Field>
                  </div>
                  <Switch label="Anunciar antes da janela"
                    hint="Cartão mínimo em Para responder com título e data de abertura, sem perguntas. Desligado por padrão."
                    checked={windowEditAnnounce}
                    onChange={setWindowEditAnnounce} />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={btnPrimary}
                      disabled={busy}
                      onClick={() => void saveGroupWindow(
                        form, group)}>
                      <Save size={16} aria-hidden /> Salvar janela
                    </button>
                    <button type="button" className={btnGhost}
                      onClick={() => setWindowEditId(null)}>
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
              {expanded && (
                visibleRows.length === 0 ? (
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    {groupRows.length === 0
                      ? 'Ninguém neste grupo ainda.'
                      : 'Ninguém neste grupo com essa busca.'}
                  </p>
                ) : (
                  <ul className="grid gap-1.5">
                    {visibleRows.map(personRow)}
                  </ul>
                )
              )}
            </section>
          );
        })}

        {canChangeAudience && (
          <div className={`${cardCls} grid gap-3 p-4`}>
            <h3 className="flex items-center gap-2 font-title text-lg">
              <UserPlus size={18} aria-hidden />
              Adicionar grupo ou pessoas
            </h3>
            <div className="flex flex-wrap gap-1.5" role="group"
              aria-label="Destino do público">
              <button type="button"
                className={chipCls(groupMode === 'novo')}
                aria-pressed={groupMode === 'novo'}
                onClick={() => setGroupMode('novo')}>
                Novo grupo
              </button>
              <button type="button"
                className={chipCls(groupMode === 'existente')}
                aria-pressed={groupMode === 'existente'}
                disabled={activeGroups.length === 0}
                onClick={() => setGroupMode('existente')}>
                Grupo existente
              </button>
            </div>
            {groupMode === 'novo' ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Nome do grupo">
                  <input className={inputCls} value={groupName}
                    placeholder="Ex.: Liderança"
                    onChange={(e) => setGroupName(e.target.value)} />
                </Field>
                <Field label="Abre em (opcional)">
                  <input className={inputCls} type="datetime-local"
                    value={groupOpensAt}
                    onChange={(e) => setGroupOpensAt(e.target.value)} />
                </Field>
                <Field label="Fecha em (opcional)">
                  <input className={inputCls} type="datetime-local"
                    value={groupClosesAt}
                    onChange={(e) => setGroupClosesAt(e.target.value)} />
                </Field>
              </div>
            ) : (
              <Field label="Grupo de destino">
                <select className={inputCls}
                  value={target?.id ?? ''}
                  onChange={(e) => setGroupTargetId(e.target.value)}>
                  {activeGroups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {groupMode === 'novo' && (
              <Switch label="Anunciar antes da janela"
                hint="Cartão mínimo em Para responder com título e data de abertura, sem perguntas. Desligado por padrão."
                checked={groupAnnounce}
                onChange={setGroupAnnounce} />
            )}
            <AudienceBuilder
              pick={addPick} onChange={setAddPick}
              canManageAll={canManageAll} refOptions={refOptions}
              namedMembers={activeMembers}
              resolvedNames={resolvePick(addPick)
                .map((id) => memberName(id))}
              outsideScopeNames={outsideScope(resolvePick(addPick))
                .map((id) => memberName(id))} />
            <div className="rounded-lg border border-neutral-200 p-3 text-sm dark:border-carbon-700">
              <h4 className="mb-1 font-semibold">
                Conferência antes de gravar
              </h4>
              <ul className="grid gap-0.5">
                <li>
                  {conference.new_ids.length} pessoa(s) nova(s)
                  entram
                  {groupMode === 'novo'
                    ? ` no grupo ${groupName.trim() || 'novo'}`
                    : ` em ${target?.name ?? 'grupo escolhido'}`}.
                </li>
                <li>
                  {conference.already_elsewhere_ids.length} já
                  estão em outro grupo
                  {groupMoveExisting
                    ? ' e serão movidas para cá, com a janela '
                      + 'nova.'
                    : ' e ficam onde estão.'}
                </li>
                <li>
                  {conference.already_target_ids.length} já estão
                  no destino e não duplicam.
                </li>
                <li>
                  {conference.removed_ids.length} retirada(s)
                  serão readicionadas, com o rascunho guardado.
                </li>
                <li className={conference.outside_ids.length
                  ? 'font-semibold text-red-700 dark:text-red-300'
                  : ''}>
                  {conference.outside_ids.length} fora do seu
                  escopo
                  {conference.outside_ids.length
                    ? `: ${conference.outside_ids.map(
                      (id) => memberName(id)).join(', ')}. `
                      + 'Fora do escopo recusa o todo, sem gravar '
                      + 'parte.'
                    : '.'}
                </li>
              </ul>
              <Switch label="Mover quem já está em outro grupo"
                hint="Desligado, quem já está em outro grupo fica onde está. Ligado, a pessoa troca de grupo e de janela, declarado."
                checked={groupMoveExisting}
                onChange={setGroupMoveExisting} />
            </div>
            <button type="button"
              className={`${btnPrimary} justify-self-start`}
              disabled={busy
                || conference.outside_ids.length > 0}
              onClick={() => void submitGroupAudience(form)}>
              {groupMode === 'novo'
                ? 'Criar grupo com este público'
                : 'Adicionar ao grupo'}
            </button>
          </div>
        )}

        {canAdjustWindow && template && activeGroups.length > 0 && (
          <div className={`${cardCls} flex flex-wrap items-center gap-2 p-4`}>
            <p className="min-w-0 flex-1 basis-64 text-sm text-neutral-600 dark:text-neutral-400">
              Guardar esta divisão no modelo {template.title} em
              dias relativos ao início, para a próxima edição só
              pedir a data de início.
            </p>
            <button type="button" className={btnGhost}
              disabled={busy}
              onClick={() => void saveDivisionToTemplate(form)}>
              <Save size={16} aria-hidden />
              Guardar divisão no modelo
            </button>
          </div>
        )}

        {(removedRows.length > 0 || removedGroups.length > 0) && (
          <details className={`${cardCls} p-4`}>
            <summary className="cursor-pointer text-sm font-semibold">
              Retirados ({removedRows.length})
              {removedGroups.length
                ? ` · ${removedGroups.length} grupo(s) retirado(s)`
                : ''}
            </summary>
            <div className="mt-3 grid gap-3">
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Nada some sem rastro para quem comanda. Quem já
                respondeu mantém resposta e marca contadas, com
                o selo declarado. Readicionar restaura o acesso
                e o rascunho guardado, sem duplicar resposta.
              </p>
              {removedGroups.map((group) => (
                <p key={group.id} className="text-sm">
                  <span className="font-semibold">{group.name}</span>
                  {' '}retirado
                  {group.removed_at
                    ? ` em ${fmtDateTime(group.removed_at)}` : ''}
                  {group.removed_by
                    ? ` por ${memberName(group.removed_by)}` : ''}
                  {group.removed_reason
                    ? `: ${group.removed_reason}` : ''}
                  . As pessoas voltam readicionando uma a uma
                  para um grupo ativo.
                </p>
              ))}
              {canChangeAudience && activeGroups.length > 0 && (
                <Field label="Readicionar para o grupo">
                  <select className={inputCls}
                    value={readmitTargetId}
                    onChange={(e) => setReadmitTargetId(
                      e.target.value)}>
                    <option value="">
                      Grupo de origem, quando ativo
                    </option>
                    {activeGroups.map((group) => (
                      <option key={group.id} value={group.id}>
                        {group.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <ul className="grid gap-1.5">
                {removedRows
                  .filter((row) => matches(
                    memberName(row.memberId), publicoQuery))
                  .map(personRow)}
              </ul>
            </div>
          </details>
        )}

        <Modal open={Boolean(removeTarget
          && removeTarget.formId === form.id)}
          title="Retirar do público"
          onClose={() => setRemoveTarget(null)}>
          <div className="grid gap-3">
            <p className="text-sm leading-relaxed">
              Retirar {removeTarget?.label} tira o acesso na
              hora e sai de faltantes e do denominador do
              progresso. Quem já respondeu mantém a resposta e
              a marca contadas. O rascunho fica guardado e
              selado e volta se a pessoa for readicionada. Vaga
              confirmada é liberada para a lista de espera.
            </p>
            <Field label="Motivo (opcional)">
              <input className={inputCls} value={removeReason}
                placeholder="Ex.: recorte corrigido"
                onChange={(e) => setRemoveReason(e.target.value)} />
            </Field>
            <Switch label="Avisar quem foi retirado"
              hint="Desligado por padrão, para correção de recorte não virar notificação. Ligue quando a pessoa merece saber."
              checked={removeNotify}
              onChange={setRemoveNotify} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrimary}
                disabled={busy}
                onClick={() => void confirmRemove(form)}>
                Retirar do público
              </button>
              <button type="button" className={btnGhost}
                onClick={() => setRemoveTarget(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </Modal>
      </div>
    );
  };

  const renderResponses = (form: FormView) => {
    const responses = responsesOf(form);
    const progress = progressOf(form, view.audience, view.marks,
      view.responses, view.groups);
    const missing = missingIdsOf(form, view.audience, view.marks, view.groups)
      .filter((id) => activeMembers.some((m) => m.id === id)
        || membersById.has(id));
    const anonCount = Math.max(responses.length, progress.responded,
      anonCountByForm[form.id] ?? 0);
    const anonLocked = form.anonymous && anonCount < ANON_MIN_RESPONSES;
    // P4: leitura do resumo por grupo de acesso. Na anônima o
    // recorte vem do carimbo do envio e só abre com a célula
    // mínima; na identificada, do grupo atual da pessoa ou do
    // carimbo, o que houver.
    const summaryGroups = groupsOfForm(form)
      .filter((group) => !group.removed_at);
    const summaryGroup = summaryGroups.find(
      (group) => group.id === summaryGroupId) ?? null;
    const summaryResponses = summaryGroup
      ? responses.filter((response) =>
        response.crossGroup === summaryGroup.name
        || (!form.anonymous
          && groupNameOfMember(form, response.memberId)
            === summaryGroup.name))
      : responses;
    const summaryGroupLocked = Boolean(summaryGroup)
      && form.anonymous
      && summaryResponses.length < ANON_MIN_CELL;
    const missingGrouped = missingByGroup(
      surveyRaw(form),
      view.audience.filter((a) => a.formId === form.id)
        .map(audienceRaw),
      view.marks.filter((m) => m.formId === form.id)
        .map((m) => ({ form_id: m.formId, member_id: m.memberId,
          responded_at: m.at })),
      view.groups,
    ).map((item) => ({
      ...item,
      member_ids: item.member_ids.filter((id) =>
        activeMembers.some((m) => m.id === id)
        || membersById.has(id)),
    })).filter((item) => item.member_ids.length > 0);
    const questions = form.questions.filter(isAnswerableQ);
    const individual = responses[
      Math.min(individualIndex, Math.max(0, responses.length - 1))];
    const tableRows: FormTableRow[] = responses.map((response) => ({
      id: response.id,
      name: form.anonymous ? '' : memberName(response.memberId),
      submittedAt: form.anonymous ? '' : response.createdAt,
      cells: Object.fromEntries(questions.map((q) => [
        q.key, valueText(q, response.answers[q.key]),
      ])),
    }));
    const tableFiltered = sortTableRows(
      filterTableRows(tableRows, tableQuery, tableFilterKey,
        tableFilterValue),
      form.anonymous && (tableSortKey === 'pessoa'
        || tableSortKey === 'enviado')
        ? questions[0]?.key ?? 'pessoa' : tableSortKey,
      tableSortDir);
    const tableSubset = tableFiltered
      .map((row) => responses.find((r) => r.id === row.id))
      .filter((r): r is ResponseView => Boolean(r));
    const filterValues = tableFilterKey
      ? [...new Set(tableRows
        .map((row) => row.cells[tableFilterKey] ?? '')
        .filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'pt-BR'))
      : [];
    const toggleSort = (key: string) => {
      if (tableSortKey === key) {
        setTableSortDir(tableSortDir === 'asc' ? 'desc' : 'asc');
      } else {
        setTableSortKey(key);
        setTableSortDir('asc');
      }
    };
    const sortMark = (key: string) => tableSortKey === key
      ? (tableSortDir === 'asc' ? ' ↑' : ' ↓') : '';
    return (
      <div className="grid gap-3">
        <div className={`${cardCls} grid gap-2 p-4`}>
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <Users size={16} aria-hidden />
            {progress.responded} de {progress.released} liberado(s)
            responderam ({progress.percent}%) · {progress.total} no
            público
            {form.anonymous && <Pill tone="neutral">anônima</Pill>}
          </p>
          <ProgressBar percent={progress.percent} />
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Pessoa contada uma vez, em um grupo só. Aguardando
            abertura não é faltante
            {progress.waiting
              ? `: ${progress.waiting} aguardando` : ''}
            {progress.removed
              ? `. ${progress.removed} retirado(s) fora do `
                + 'denominador, com resposta e marca mantidas'
              : ''}
            {form.audienceDescription
              ? `. Público: ${form.audienceDescription}` : ''}.
          </p>
        </div>
        {form.questions.some(
          (q) => Object.keys(q.slotLimits).length) && (
          <div className={`${cardCls} grid gap-2 p-4`}>
            <h3 className="font-title text-lg">Vagas e espera</h3>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Confirmadas até o limite e lista de espera em ordem
              de chegada. Quem desiste ou edita para fora libera
              a vaga e o primeiro da espera sobe com aviso
              interno, declarado no evento do formulário.
            </p>
            {form.questions
              .filter((q) => Object.keys(q.slotLimits).length)
              .map((q) => (
                <div key={q.key} className="grid gap-1">
                  <p className="text-sm font-semibold">{q.label}</p>
                  {Object.entries(q.slotLimits).map(
                    ([option, limit]) => {
                      const claims = view.claims
                        .filter((c) => c.formId === form.id
                          && c.questionKey === q.key
                          && c.optionValue === option)
                        .sort((a, b) =>
                          a.createdAt.localeCompare(b.createdAt));
                      const confirmed = claims.filter(
                        (c) => c.status === 'confirmada');
                      const waiting = claims.filter(
                        (c) => c.status === 'espera');
                      return (
                        <p key={option} className="text-sm">
                          <span className="font-semibold">
                            {option}
                          </span>{' '}
                          {confirmed.length} de {limit} vaga(s)
                          {confirmed.length
                            ? `: ${confirmed.map((c) =>
                              memberName(c.memberId)).join(', ')}`
                            : ''}
                          {waiting.length
                            ? `. Espera: ${waiting.map((c, i) =>
                              `${i + 1}. ${memberName(c.memberId)}`)
                              .join(', ')}`
                            : '. Sem lista de espera.'}
                        </p>
                      );
                    })}
                </div>
              ))}
          </div>
        )}
        <div className="flex flex-wrap gap-1.5" role="group"
          aria-label="Visões das respostas">
          {([
            ['resumo', 'Resumo'],
            ['leitura', 'Leitura profunda'],
            ['acoes', 'Virar ação'],
            ['comparar', 'Comparar edições'],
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
              disabled={anonLocked || responses.length === 0}
              onClick={() => setPrintOpen(true)}>
              <Printer size={16} aria-hidden /> Relatório
              imprimível
            </button>
            <button type="button" className={btnGhost}
              disabled={busy || !canExport || anonLocked}
              title={canExport ? undefined
                : 'Exportar pede a permissão forms.export.'}
              onClick={() => void exportResponses(form, 'csv')}>
              <Download size={16} aria-hidden /> Exportar CSV do
              todo
            </button>
            <button type="button" className={btnGhost}
              disabled={busy || !canExport || anonLocked}
              title={canExport ? undefined
                : 'Exportar pede a permissão forms.export.'}
              onClick={() => void exportResponses(form, 'planilha')}>
              <Download size={16} aria-hidden /> Planilha do todo
            </button>
          </span>
        </div>
        <p className="text-xs text-neutral-600 dark:text-neutral-400">
          Exportação registrada com quem exportou e com o escopo
          declarado: todo aqui, recorte na tabela.
          {!canExport
            ? ' Exportar pede a permissão forms.export.'
            : ''}
        </p>
        {anonLocked && responsesTab !== 'faltantes' ? (
          <div className={warnCls} role="status">
            Pesquisa anônima com {anonCount} resposta(s). O resumo só
            abre com {ANON_MIN_RESPONSES} respostas, para não expor
            grupo pequeno. Sem individuais nem tabela até o mínimo.
            Faltantes continua visível pela marca separada, sem
            ligação com a resposta.
          </div>
        ) : responsesTab === 'resumo' ? (
          <div className="grid gap-3">
            {form.quizMode && (() => {
              const summary = quizSummaryByForm[form.id];
              const released = quizResultReleased({
                quiz_mode: form.quizMode,
                quiz_release: form.quizRelease,
                quiz_released_at: form.quizReleasedAt,
                status: form.status,
              });
              return (
                <div className={`${cardCls} grid gap-2 p-4`}>
                  <h3 className="text-lg font-semibold">
                    Conferência de entendimento
                  </h3>
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    Média e perguntas mais erradas de quem
                    respondeu, para o próximo treinamento atacar
                    onde a turma tropeçou. Sem nota oficial e
                    sem ranking de pessoas. Resultado{' '}
                    {form.quizRelease === 'imediato'
                      ? 'imediato depois de enviar'
                      : form.quizRelease === 'manual'
                        ? released
                          ? 'liberado pelo responsável'
                          : 'aguardando liberação do responsável'
                        : released
                          ? 'liberado depois do fechamento'
                          : 'liberado depois do fechamento'}.
                  </p>
                  {summary ? (
                    <>
                      <p className="text-sm font-semibold">
                        {summary.respondents} pessoa(s)
                        responderam
                        {summary.average_score !== null
                          ? ` · média ${String(summary.average_score)
                            .replace('.', ',')} de `
                            + `${summary.max_score} ponto(s)`
                          : ''}
                        {summary.average_percent !== null
                          ? ` (${String(summary.average_percent)
                            .replace('.', ',')}%)`
                          : ''}
                      </p>
                      {summary.most_missed.length > 0 && (
                        <div className="grid gap-1.5">
                          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                            Perguntas mais erradas
                          </p>
                          {summary.most_missed.map((item) => (
                            <div key={item.question_key}
                              className="grid gap-1">
                              <p className="flex flex-wrap justify-between gap-2 text-sm">
                                <span>{item.label}</span>
                                <span className="font-semibold">
                                  {item.wrong} erro(s) de{' '}
                                  {item.answered}
                                  {item.percent_correct !== null
                                    ? ` · ${String(
                                      item.percent_correct)
                                      .replace('.', ',')}% de acerto`
                                    : ''}
                                </span>
                              </p>
                              <ProgressBar
                                percent={item.percent_correct ?? 0} />
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                      Carregando média e perguntas mais erradas
                      da conferência...
                    </p>
                  )}
                  {form.quizRelease === 'manual' && !released
                    && canCommand(form) && (
                    <button type="button"
                      className={`${btnPrimary} justify-self-start`}
                      disabled={busy}
                      onClick={() => void releaseQuizResult(form)}>
                      Liberar resultado para quem respondeu
                    </button>
                  )}
                </div>
              );
            })()}
            {summaryGroups.length > 1 && (
              <div className={`${cardCls} grid gap-2 p-4`}>
                <Field label="Resumo por grupo de acesso">
                  <select className={inputCls}
                    value={summaryGroup?.id ?? ''}
                    onChange={(e) => setSummaryGroupId(
                      e.target.value)}>
                    <option value="">Todos os grupos</option>
                    {summaryGroups.map((group) => (
                      <option key={group.id} value={group.id}>
                        {group.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  {summaryGroup
                    ? `Recorte de ${summaryGroup.name}: `
                      + `${summaryResponses.length} resposta(s) `
                      + 'neste grupo.'
                      + (form.anonymous
                        ? ` Na anônima o recorte só abre com `
                          + `${ANON_MIN_CELL} respostas ou mais.`
                        : '')
                    : 'Todos os grupos juntos. O cruzamento por '
                      + 'grupo fica em Leitura profunda.'}
                </p>
              </div>
            )}
            {summaryGroupLocked ? (
              <div className={warnCls} role="status">
                Recorte anônimo de {summaryGroup?.name} com{' '}
                {summaryResponses.length} resposta(s): abaixo da
                célula mínima de {ANON_MIN_CELL}, o resumo do
                grupo não abre, para não identificar ninguém.
              </div>
            ) : (
              <SummaryList form={form}
                responses={summaryResponses}
                dynamicOptions={dynamicOptions} />
            )}
          </div>
        ) : responsesTab === 'leitura' ? (
          renderReading(form)
        ) : responsesTab === 'acoes' ? (
          renderActions(form, missing)
        ) : responsesTab === 'comparar' ? (
          renderCompare(form)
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
                    {form.quizMode && (() => {
                      const score = view.quizScores.find(
                        (item) => item.response_id === individual.id);
                      return score
                        ? ` · conferência: ${score.score} de `
                          + `${score.max_score} ponto(s)`
                        : '';
                    })()}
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
            <div className="grid gap-3">
              <div className={`${cardCls} grid gap-3 p-4`}>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-52 flex-1">
                    <SearchBox value={tableQuery}
                      onChange={setTableQuery}
                      label={form.anonymous
                        ? 'Buscar nas respostas'
                        : 'Buscar por pessoa ou resposta'} />
                  </div>
                  <Field label="Filtrar por pergunta">
                    <select className={inputCls}
                      value={tableFilterKey}
                      onChange={(e) => {
                        setTableFilterKey(e.target.value);
                        setTableFilterValue('');
                      }}>
                      <option value="">Sem filtro</option>
                      {questions.map((q) => (
                        <option key={q.key} value={q.key}>
                          {q.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {tableFilterKey && (
                    <Field label="Resposta">
                      <select className={inputCls}
                        value={tableFilterValue}
                        onChange={(e) => setTableFilterValue(
                          e.target.value)}>
                        <option value="">Todas</option>
                        {filterValues.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold">
                    Recorte: {tableFiltered.length} de{' '}
                    {responses.length} resposta(s)
                  </p>
                  <span className="ml-auto flex flex-wrap gap-1.5">
                    <button type="button" className={btnGhost}
                      disabled={busy || !canExport
                        || tableSubset.length === 0}
                      title={canExport ? undefined
                        : 'Exportar pede a permissão forms.export.'}
                      onClick={() => void exportResponses(
                        form, 'csv', tableSubset)}>
                      <Download size={16} aria-hidden /> Exportar
                      recorte CSV
                    </button>
                    <button type="button" className={btnGhost}
                      disabled={busy || !canExport
                        || tableSubset.length === 0}
                      title={canExport ? undefined
                        : 'Exportar pede a permissão forms.export.'}
                      onClick={() => void exportResponses(
                        form, 'planilha', tableSubset)}>
                      <Download size={16} aria-hidden /> Planilha
                      do recorte
                    </button>
                  </span>
                </div>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Clique no cabeçalho para ordenar. A exportação do
                  recorte fica registrada como recorte, com quantas
                  linhas de quantas.
                  {form.anonymous
                    ? ` Recorte anônimo só exporta com `
                      + `${ANON_MIN_CELL} linhas ou mais.`
                    : ''}
                </p>
              </div>
              {tableFiltered.length === 0 ? (
                <CompactEmpty title="Nenhuma resposta no recorte"
                  hint="Ajuste a busca ou o filtro para ver linhas aqui." />
              ) : (
                <div className={`${cardCls} overflow-x-auto p-0`}>
                  <table className="w-full min-w-[40rem] text-left text-sm">
                    <thead>
                      <tr className="border-b border-neutral-200 dark:border-carbon-700">
                        {!form.anonymous && (
                          <th className="px-3 py-2 font-semibold">
                            <button type="button"
                              onClick={() => toggleSort('pessoa')}>
                              Pessoa{sortMark('pessoa')}
                            </button>
                          </th>
                        )}
                        {!form.anonymous && (
                          <th className="px-3 py-2 font-semibold">
                            <button type="button"
                              onClick={() => toggleSort('enviado')}>
                              Enviado em{sortMark('enviado')}
                            </button>
                          </th>
                        )}
                        {questions.map((q) => (
                          <th key={q.key}
                            className="px-3 py-2 font-semibold">
                            <button type="button"
                              onClick={() => toggleSort(q.key)}>
                              {q.label}{sortMark(q.key)}
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {tableFiltered.map((row) => (
                        <tr key={row.id}
                          className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
                          {!form.anonymous && (
                            <td className="px-3 py-2">{row.name}</td>
                          )}
                          {!form.anonymous && (
                            <td className="whitespace-nowrap px-3 py-2">
                              {row.submittedAt
                                ? fmtDateTime(row.submittedAt) : ''}
                            </td>
                          )}
                          {questions.map((q) => (
                            <td key={q.key} className="px-3 py-2">
                              {row.cells[q.key]}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {form.anonymous && (
                    <p className="px-3 py-2 text-xs text-neutral-600 dark:text-neutral-400">
                      Tabela anônima sem nome nem horário, mesmo
                      acima do mínimo de {ANON_MIN_RESPONSES}{' '}
                      respostas.
                    </p>
                  )}
                </div>
              )}
            </div>
          )
        ) : (
          <div className="grid gap-3">
            <div className={`${cardCls} grid gap-2 p-4`}>
              <p className="text-sm font-semibold">
                {missing.length} faltante(s) com a janela aberta
              </p>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Quem aguarda abertura não é faltante e não recebe
                lembrete. Retirado também fica fora.
                {progress.waiting
                  ? ` ${progress.waiting} pessoa(s) aguardando `
                    + 'a janela do grupo.'
                  : ''}
              </p>
              {missing.length === 0 ? (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Ninguém faltando com a janela aberta.
                </p>
              ) : (
                <div className="grid gap-3">
                  {missingGrouped.map((item) => {
                    const window = groupWindow(
                      surveyRaw(form), item.group);
                    return (
                      <div key={item.group.id} className="grid gap-1.5">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                          {item.group.name}
                          <span className="font-normal text-neutral-600 dark:text-neutral-400">
                            {item.member_ids.length} faltante(s)
                            {window.closes_at
                              ? ` · fecha ${fmtDateTime(window.closes_at)}`
                              : ''}
                          </span>
                        </p>
                        <ul className="grid gap-1">
                          {item.member_ids.map((id) => (
                            <li key={id}
                              className="rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
                              {memberName(id)}
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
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
                {canSeePublico(form) && (
                  <button type="button" className={btnGhost}
                    onClick={() => setFormViewTab('publico')}>
                    <Users size={16} aria-hidden />
                    Mexer no público
                  </button>
                )}
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Lembrete interno só para quem está com a janela
                  aberta, travado uma vez por dia.
                  {form.lastRemindedAt
                    ? ` Último em ${fmtDateTime(form.lastRemindedAt)}.`
                    : ''}
                </p>
              </div>
            </div>
          </div>
        )}
        <Modal open={printOpen} wide
          title="Relatório imprimível do resumo"
          onClose={() => setPrintOpen(false)}>
          <div className="grid gap-3">
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Folha do resumo no padrão de impressão da casa, sem
              nome de quem respondeu e sem texto bruto individual.
              Confira antes de imprimir para reunião ou para fora
              da equipe: dado interno só sai com liberação de quem
              comanda.
            </p>
            <div className="print-export mx-auto w-full max-w-[210mm] bg-white p-6 text-black shadow">
              <div className="h-2 bg-calango" aria-hidden />
              <p className="mt-4 text-xs font-semibold uppercase tracking-wide">
                CalangoTec Baja · Formulários e pesquisas
              </p>
              <h3 className="font-title text-xl leading-tight">
                {form.title}
              </h3>
              {form.description && (
                <p className="mt-1 whitespace-pre-wrap text-sm">
                  {form.description}
                </p>
              )}
              <p className="mt-2 text-sm">
                {progress.responded} de {progress.released}{' '}
                liberado(s) responderam ({progress.percent}%)
                {' · '}{progress.total} no público
                {form.anonymous ? ' · pesquisa anônima' : ''}
                {form.deadlineAt
                  ? ` · prazo ${fmtDateTime(form.deadlineAt)}`
                  : ''}
                {' · '}responsável {memberName(form.responsibleId)}
              </p>
              <div className="mt-4 grid gap-4">
                {questions.map((q) => {
                  const summary = summaryOf(
                    q, responses, dynamicOptions);
                  const words = (q.type === 'texto_curto'
                    || q.type === 'texto_longo')
                    ? frequentWords(summary.texts) : [];
                  return (
                    <section key={q.key} className="grid gap-1">
                      <h4 className="text-sm font-semibold">
                        {q.label}
                      </h4>
                      <p className="text-xs">
                        {summary.total} resposta(s) nesta pergunta
                      </p>
                      {summary.options.map((option) => (
                        <p key={option.label} className="text-sm">
                          {option.label}: {option.count} de{' '}
                          {summary.total} ({option.percent}%)
                        </p>
                      ))}
                      {summary.average !== null
                        && (isScale(q) || isNumber(q)) && (
                        <p className="text-sm">
                          Média {summary.average.toFixed(2)
                            .replace('.', ',')}
                          {isNumber(q) && summary.min !== null
                            ? ` · menor ${summary.min}` : ''}
                          {isNumber(q) && summary.max !== null
                            ? ` · maior ${summary.max}` : ''}
                        </p>
                      )}
                      {summary.grid && summary.grid.rows.map(
                        (row) => (
                          <p key={row} className="text-sm">
                            {row}: {(summary.grid?.columns ?? [])
                              .map((column) => {
                                const cell = summary.grid?.cells
                                  .find((item) => item.row === row
                                    && item.column === column);
                                return `${column} ${cell?.count ?? 0}`;
                              }).join(' · ')}
                          </p>
                        ))}
                      {summary.matrixRows.map((row) => (
                        <p key={row.label} className="text-sm">
                          {row.label}: média{' '}
                          {row.average === null ? 'sem resposta'
                            : row.average.toFixed(2)
                              .replace('.', ',')}
                          {' '}({row.total} resposta(s))
                        </p>
                      ))}
                      {summary.ranking.map((row, index) => (
                        <p key={row.label} className="text-sm">
                          {index + 1}. {row.label}: posição média{' '}
                          {row.averagePosition === null
                            ? 'sem resposta'
                            : row.averagePosition.toFixed(2)
                              .replace('.', ',')}
                        </p>
                      ))}
                      {words.length > 0 && (
                        <p className="text-sm">
                          Palavras mais frequentes, contagem de
                          palavra sem interpretação:{' '}
                          {words.map((item) =>
                            `${item.word} (${item.count})`)
                            .join(', ')}
                        </p>
                      )}
                      {summary.texts.length > 0
                        && words.length === 0 && (
                        <p className="text-sm">
                          {summary.texts.length} resposta(s) de
                          texto no resumo da tela, fora desta folha.
                        </p>
                      )}
                    </section>
                  );
                })}
              </div>
              <p className="mt-6 border-t border-neutral-300 pt-2 text-xs">
                Gerado em {fmtDateTime(new Date().toISOString())}{' '}
                pelo Calangoverso. Uso interno da CalangoTec;
                compartilhar fora da equipe só com liberação de
                quem comanda o formulário.
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2 print:hidden">
              <button type="button" className={btnGhost}
                onClick={() => setPrintOpen(false)}>
                Fechar
              </button>
              <button type="button" className={btnPrimary}
                onClick={() => printSponsorDocument(
                  `calangoverso-${normalizeSearchText(form.title)
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-|-$/g, '') || 'formulario'}`
                  + '-resumo')}>
                <Printer size={16} aria-hidden /> Imprimir ou
                salvar em PDF
              </button>
            </div>
          </div>
        </Modal>
      </div>
    );
  };

  const renderFormDetail = (form: FormView) => {
    if (!formEdit) return null;
    const edit = formEdit;
    const command = canCommand(form);
    const collabRole = collaboratorRoleOf(form);
    const canEditForm = !isArchivedStatus(form.status)
      && (command || form.createdBy === userId
        || collabRole === 'coeditor');
    const progress = progressOf(form, view.audience, view.marks,
      view.responses, view.groups);
    const answeredKeys = new Set<string>();
    responsesOf(form).forEach((response) => {
      Object.entries(response.answers).forEach(([key, value]) => {
        if (!isEmptyValue(value)) answeredKeys.add(key);
      });
    });
    const audienceIds = resolvePick(audiencePick);
    const milestone = nextFormMilestone(
      surveyRaw(form), groupsOfForm(form));
    const seePublico = canSeePublico(form);
    const existingAudienceCount = view.audience.filter(
      (a) => a.formId === form.id && !a.removedAt).length;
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
              {form.quizMode && (
                <Pill tone="yellow">conferência</Pill>
              )}
              {collabRole && (
                <Pill tone="neutral">
                  {FORM_COLLABORATOR_LABEL[collabRole].toLowerCase()}
                </Pill>
              )}
              {isDraftStatus(form.status) && form.opensAt && (
                <Pill tone="yellow">
                  abre em {fmtDateTime(form.opensAt)}
                </Pill>
              )}
              <span className="text-sm text-neutral-600 dark:text-neutral-400">
                {progress.responded}/{progress.released} liberado(s)
                responderam · {progress.total} no público
                {progress.waiting
                  ? ` · ${progress.waiting} aguardando` : ''}
                {milestone
                  ? ` · próximo marco: ${milestone.kind} `
                    + `${milestone.group_name} em `
                    + fmtDateTime(milestone.at)
                  : ''}
                {form.deadlineAt
                  ? ` · prazo teto ${fmtDateTime(form.deadlineAt)}`
                  : ' · sem prazo teto'}
                {' · '}responsável {memberName(form.responsibleId)}
              </span>
            </div>
            {!command && collabRole === 'coeditor' && (
              <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                Você é coeditor convidado: edita perguntas e
                configurações e lê respostas e público, com
                leitura e edição registradas. Abrir, fechar,
                lembrar, convidar e mexer no público continuam
                de quem comanda.
              </p>
            )}
            {!command && collabRole === 'leitor' && (
              <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                Você é leitor convidado: lê as respostas, com a
                leitura registrada, sem editar nem comandar.
                Gabarito da conferência não aparece para leitor.
              </p>
            )}
            {!command && !collabRole && (
              <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                Você criou este formulário e indicou outro
                responsável: acompanha, lê o público e exporta as
                respostas, sem comandar o formulário nem mexer
                no público.
              </p>
            )}
            <div className="flex flex-wrap gap-1.5" role="group"
              aria-label="Visões do formulário">
              {([
                ['perguntas', 'Perguntas'],
                ...(seePublico
                  ? [['publico', `Público (${progress.total})`]]
                  : []),
                ['respostas', `Respostas (${progress.responded})`],
                ['configuracoes', 'Configurações'],
              ] as const).map(([value, label]) => (
                <button key={value} type="button"
                  className={chipCls(formViewTab === value)}
                  aria-pressed={formViewTab === value}
                  onClick={() => setFormViewTab(
                    value as typeof formViewTab)}>
                  {value === 'perguntas'
                    ? <ListChecks size={16} aria-hidden />
                    : value === 'publico'
                      ? <Users size={16} aria-hidden />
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
                dynamicOptions={dynamicOptions}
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
                  onUploadImage={uploadFormImage}
                  anonymous={edit.anonymous}
                  quizMode={edit.quizMode}
                  quizKeys={edit.quizKeys}
                  onQuizKeysChange={(quizKeys) => setFormEdit(
                    { ...edit, quizKeys })}
                  bankItems={view.questionBank}
                  onImportBank={(item) => importBankInto(
                    item, edit.questions, edit.quizKeys,
                    (questions, quizKeys) => setFormEdit({
                      ...edit, questions, quizKeys,
                      quizMode: edit.quizMode
                        || item.answer !== null,
                    }))}
                  onSaveToBank={(question, key) =>
                    void saveToBank(question, key)}
                  locked={!isDraftStatus(form.status)}
                  answeredKeys={answeredKeys}
                  dynamicOptions={dynamicOptions}
                  importSources={importSources}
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
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    Prazo teto e responsável ficam em
                    Configurações, sem campo duplicado aqui.
                    {edit.deadline
                      ? ` Prazo teto atual: ${fmtDateTime(deadlineFromInput(edit.deadline))}.`
                      : ' Sem prazo teto, o fechamento é manual '
                        + 'ou pela última janela.'}
                  </p>
                  {existingAudienceCount > 0 ? (
                    <div className="grid gap-2 rounded-lg border border-neutral-200 p-3 text-sm dark:border-carbon-700">
                      <p>
                        Público já montado na visão Público:{' '}
                        {existingAudienceCount} pessoa(s) em{' '}
                        {groupsOfForm(form)
                          .filter((group) => !group.removed_at)
                          .map((group) => group.name)
                          .join(', ') || 'grupo único'}.
                        Abrir publica esse público, cada grupo na
                        sua janela.
                      </p>
                      <button type="button"
                        className={`${btnGhost} justify-self-start`}
                        onClick={() => setFormViewTab('publico')}>
                        <Users size={16} aria-hidden />
                        Conferir público e janelas
                      </button>
                    </div>
                  ) : (
                    <>
                      <AudienceBuilder
                        pick={audiencePick} onChange={setAudiencePick}
                        canManageAll={canManageAll}
                        refOptions={refOptions}
                        namedMembers={activeMembers}
                        resolvedNames={audienceIds
                          .map((id) => memberName(id))}
                        outsideScopeNames={outsideScope(audienceIds)
                          .map((id) => memberName(id))} />
                      <p className="text-xs text-neutral-600 dark:text-neutral-400">
                        Para dividir em grupos com janelas
                        diferentes, monte o público na visão
                        Público antes de abrir. Aqui nasce o grupo
                        Público geral, com o ritmo geral.
                      </p>
                    </>
                  )}
                  {edit.anonymous && (
                    <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                      {ANON_NOTICE} Resumo só com{' '}
                      {ANON_MIN_RESPONSES} respostas.
                    </p>
                  )}
                  <Field label="Abertura agendada (opcional)">
                    <input className={inputCls} type="datetime-local"
                      value={edit.opensAt}
                      onChange={(e) => setFormEdit(
                        { ...edit, opensAt: e.target.value })} />
                  </Field>
                  {form.opensAt && (
                    <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                      Abertura agendada para{' '}
                      {fmtDateTime(form.opensAt)} com o público já
                      definido. Abre sozinho na varredura ao abrir
                      o hub, com aviso interno. Conta que ficar
                      oculta ou inativa até lá sai do público na
                      abertura.
                    </p>
                  )}
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    Aviso interno para cada grupo quando a janela
                    dele abrir. Sem prazo teto, o fechamento é
                    manual ou pela última janela. Com teto, fecha
                    sozinho nele. Agendar guarda o público agora e
                    abre na data, sem precisar voltar aqui.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={btnPrimary}
                      disabled={busy
                        || !(existingAudienceCount
                          || audienceIds.length)
                        || (!existingAudienceCount
                          && outsideScope(audienceIds).length > 0)}
                      onClick={() => void openForm(form, edit)}>
                      Abrir agora para{' '}
                      {existingAudienceCount || audienceIds.length}{' '}
                      pessoa(s)
                    </button>
                    <button type="button" className={btnGhost}
                      disabled={busy
                        || !(existingAudienceCount
                          || audienceIds.length)
                        || !edit.opensAt
                        || (!existingAudienceCount
                          && outsideScope(audienceIds).length > 0)}
                      onClick={() => void openForm(form, edit, true)}>
                      Agendar abertura
                    </button>
                    {form.opensAt && (
                      <button type="button" className={btnGhost}
                        disabled={busy}
                        onClick={() => void cancelSchedule(form)}>
                        Cancelar agendamento
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        )}

        {formViewTab === 'publico' && seePublico
          && renderPublico(form)}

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
                <details open
                  className="rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                  <summary className="cursor-pointer text-base font-semibold">
                    Resposta
                  </summary>
                  <div className="mt-3 grid gap-3">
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
                <QuizSettings
                  quizMode={edit.quizMode}
                  quizRelease={edit.quizRelease}
                  quizShuffleOptions={edit.quizShuffleOptions}
                  anonymous={edit.anonymous}
                  disabled={isClosedStatus(form.status)}
                  onChange={(changes) => setFormEdit({
                    ...edit, ...changes,
                  })} />
                <Switch label="Editar a própria resposta"
                  hint="Desligado por padrão. Ligado, quem respondeu edita até o fechamento do grupo dela. Na anônima não há edição, porque não há vínculo. Na conferência, editar para quando o resultado libera."
                  checked={edit.allowEdit}
                  disabled={isClosedStatus(form.status)}
                  onChange={(checked) => setFormEdit(
                    { ...edit, allowEdit: checked })} />
                <Switch label="Liberar resumo para quem respondeu"
                  hint="Desligado por padrão. Ligado, o resumo abre só depois do fechamento, nunca com resposta individual alheia."
                  checked={edit.releaseSummary}
                  onChange={(checked) => setFormEdit(
                    { ...edit, releaseSummary: checked })} />
                <Field label="Mensagem de confirmação (opcional)">
                  <textarea className={inputCls} rows={3}
                    maxLength={1000}
                    value={edit.confirmationMessage}
                    placeholder="Ex.: Obrigado. A escala sai depois do fechamento."
                    onChange={(e) => setFormEdit({
                      ...edit,
                      confirmationMessage: e.target.value,
                    })} />
                </Field>
                <p className="-mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                  Aparece na tela de confirmação, ao lado da cópia
                  da própria resposta de quem enviou.
                </p>
                  </div>
                </details>
                <details open
                  className="rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                  <summary className="cursor-pointer text-base font-semibold">
                    Ritmo geral
                  </summary>
                  <div className="mt-3 grid gap-3">
                <Switch label="Lembrete programado 3 dias antes"
                  hint="Avisa quem falta 3 dias antes do fechamento do grupo da pessoa. Somado ao lembrete manual, trava um por dia por pessoa."
                  checked={edit.remind3d}
                  disabled={isClosedStatus(form.status)}
                  onChange={(checked) => setFormEdit(
                    { ...edit, remind3d: checked })} />
                <Switch label="Lembrete programado 1 dia antes"
                  hint="Avisa quem falta 1 dia antes do fechamento do grupo da pessoa, no mesmo teto de um por dia."
                  checked={edit.remind1d}
                  disabled={isClosedStatus(form.status)}
                  onChange={(checked) => setFormEdit(
                    { ...edit, remind1d: checked })} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Prazo teto (opcional)">
                    <input className={inputCls} type="datetime-local"
                      value={edit.deadline}
                      onChange={(e) => setFormEdit(
                        { ...edit, deadline: e.target.value })} />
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
                  O prazo geral é o teto de todos os grupos: grupo
                  abre depois e fecha antes, nunca depois do teto.
                  Janela de cada grupo fica na visão Público.
                  Arquivar não apaga resposta. Exclusão só por
                  decisão registrada, fora desta tela.
                </p>
                  </div>
                </details>
                <details open
                  className="rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                  <summary className="cursor-pointer text-base font-semibold">
                    Pessoas
                  </summary>
                  <div className="mt-3 grid gap-3">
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
                <p className="text-sm font-semibold">
                  Trabalho a duas mãos
                </p>
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Coeditor edita perguntas e configurações e lê as
                respostas. Leitor só lê as respostas. Os dois
                entram convidados dentro do escopo de quem criou,
                com a mesma cerca de quem cria formulário, e
                leitura e edição ficam registradas. Comandar
                continua de quem criou ou do responsável.
              </p>
              {view.collaborators
                .filter((c) => c.form_id === form.id).length === 0 ? (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Nenhum colaborador convidado ainda.
                </p>
              ) : (
                <ul className="grid gap-1.5">
                  {view.collaborators
                    .filter((c) => c.form_id === form.id)
                    .map((collaborator) => (
                      <li key={collaborator.member_id}
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
                        <span className="min-w-0 flex-1">
                          {memberName(collaborator.member_id)}
                          <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                            {FORM_COLLABORATOR_LABEL[
                              collaborator.role]}
                            {collaborator.invited_by
                              ? ` · convidado por ${memberName(
                                collaborator.invited_by)}`
                              : ''}
                          </span>
                        </span>
                        {(command || form.createdBy === userId
                          || collaborator.member_id === userId) && (
                          <button type="button" className={btnGhost}
                            disabled={busy}
                            onClick={() => void removeCollaborator(
                              form, collaborator.member_id)}>
                            {collaborator.member_id === userId
                              ? 'Sair' : 'Remover'}
                          </button>
                        )}
                      </li>
                    ))}
                </ul>
              )}
              {(command || form.createdBy === userId) && (
                <div className="grid gap-2 sm:grid-cols-[1fr_10rem_auto]">
                  <Field label="Convidar pessoa">
                    <select className={inputCls}
                      value={inviteMemberId}
                      onChange={(e) => setInviteMemberId(
                        e.target.value)}>
                      <option value="">Escolha</option>
                      {activeMembers
                        .filter((member) =>
                          member.id !== form.createdBy
                          && member.id !== form.responsibleId
                          && !view.collaborators.some(
                            (c) => c.form_id === form.id
                              && c.member_id === member.id))
                        .map((member) => (
                          <option key={member.id} value={member.id}>
                            {memberDisplay(member)}
                          </option>
                        ))}
                    </select>
                  </Field>
                  <Field label="Papel">
                    <select className={inputCls} value={inviteRole}
                      onChange={(e) => setInviteRole(
                        e.target.value as FormCollaboratorRole)}>
                      <option value="leitor">Leitor</option>
                      <option value="coeditor">Coeditor</option>
                    </select>
                  </Field>
                  <button type="button"
                    className={`${btnPrimary} self-end`}
                    disabled={busy || !inviteMemberId}
                    onClick={() => void inviteCollaborator(form)}>
                    <UserPlus size={16} aria-hidden /> Convidar
                  </button>
                </div>
              )}
                  </div>
                </details>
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
                view.marks, view.responses, view.groups);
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
                        ? ` · prazo teto ${fmtDateTime(form.deadlineAt)}`
                        : ' · sem prazo teto'}
                      {(() => {
                        const milestone = nextFormMilestone(
                          surveyRaw(form), groupsOfForm(form));
                        return milestone
                          ? ` · ${milestone.kind} `
                            + `${milestone.group_name} em `
                            + fmtDateTime(milestone.at)
                          : '';
                      })()}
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
                      {form.quizMode && (
                        <Pill tone="yellow">conferência</Pill>
                      )}
                      {collaboratorRoleOf(form) && (
                        <Pill tone="neutral">
                          {FORM_COLLABORATOR_LABEL[
                            collaboratorRoleOf(form) ?? 'leitor']
                            .toLowerCase()}
                        </Pill>
                      )}
                      {isDraftStatus(form.status) && form.opensAt && (
                        <Pill tone="yellow">
                          abre em {fmtDateTime(form.opensAt)}
                        </Pill>
                      )}
                      {formOverdue(form) && (
                        <Pill tone="red">vencido</Pill>
                      )}
                    </div>
                    {!isDraftStatus(form.status) && (
                      <div className="mt-2 grid max-w-md gap-1">
                        <ProgressBar percent={progress.percent} />
                        <p className="text-xs text-neutral-600 dark:text-neutral-400">
                          {progress.responded} de {progress.released}{' '}
                          liberado(s) responderam ({progress.percent}%)
                          {' · '}{progress.total} no público
                          {progress.waiting
                            ? ` · ${progress.waiting} aguardando`
                            : ''}
                        </p>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={btnPrimary}
                      onClick={() => openFormDetail(form)}>
                      Abrir
                    </button>
                    {collaboratorRoleOf(form) !== 'leitor' && (
                      <button type="button" className={btnGhost}
                        disabled={busy}
                        onClick={() => void formAction(
                          form, 'duplicar')}>
                        <Copy size={16} aria-hidden /> Duplicar
                      </button>
                    )}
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
              description={edit.description}
              dynamicOptions={dynamicOptions}
              questions={edit.questions}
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
              onUploadImage={uploadFormImage}
              anonymous={edit.anonymous}
              quizMode={edit.quizMode}
              quizKeys={edit.quizKeys}
              onQuizKeysChange={(quizKeys) => setTemplateEdit(
                { ...edit, quizKeys })}
              bankItems={view.questionBank}
              onImportBank={(item) => importBankInto(
                item, edit.questions, edit.quizKeys,
                (questions, quizKeys) => setTemplateEdit({
                  ...edit, questions, quizKeys,
                  quizMode: edit.quizMode || item.answer !== null,
                }))}
              onSaveToBank={(question, key) =>
                void saveToBank(question, key)}
              answeredKeys={new Set()} markAdditions={false}
              dynamicOptions={dynamicOptions}
              importSources={importSources}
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
              <QuizSettings
                quizMode={edit.quizMode}
                quizRelease={edit.quizRelease}
                quizShuffleOptions={edit.quizShuffleOptions}
                anonymous={edit.anonymous}
                onChange={(changes) => setTemplateEdit({
                  ...edit, ...changes,
                })} />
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
              <Switch label="Lembrete programado 3 dias antes"
                hint="Padrão do formulário criado, no teto de um lembrete por dia somado ao manual."
                checked={edit.remind3d}
                onChange={(checked) => setTemplateEdit(
                  { ...edit, remind3d: checked })} />
              <Switch label="Lembrete programado 1 dia antes"
                hint="Padrão do formulário criado."
                checked={edit.remind1d}
                onChange={(checked) => setTemplateEdit(
                  { ...edit, remind1d: checked })} />
              <Field label="Mensagem de confirmação (opcional)">
                <textarea className={inputCls} rows={3}
                  maxLength={1000}
                  value={edit.confirmationMessage}
                  placeholder="Ex.: Obrigado. O resultado sai depois do fechamento."
                  onChange={(e) => setTemplateEdit({
                    ...edit,
                    confirmationMessage: e.target.value,
                  })} />
              </Field>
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
            <div className={`${cardCls} grid gap-3 p-4`}>
              <h3 className="font-title text-lg">
                Divisão de público do modelo
              </h3>
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Grupos em dias relativos ao início da nova edição:
                liderança no dia zero, restante três dias depois,
                por exemplo. Repetir pede só a data de início e
                cria os grupos com essas janelas. Sem grupo aqui,
                o modelo repete sem divisão.
              </p>
              {edit.audienceGroups.map((group, index) => {
                const pick = originPick(group.origin);
                const update = (
                  patch: Partial<FormTemplateAudienceGroup>,
                ) => setTemplateEdit({
                  ...edit,
                  audienceGroups: edit.audienceGroups.map(
                    (item, itemIndex) => itemIndex === index
                      ? { ...item, ...patch } : item),
                });
                return (
                  <div key={index}
                    className="grid gap-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field label="Nome do grupo">
                        <input className={inputCls}
                          value={group.name}
                          onChange={(e) => update({
                            name: e.target.value,
                          })} />
                      </Field>
                      <Field label="Abre no dia">
                        <input className={inputCls} type="number"
                          min={0} max={3650}
                          value={group.open_offset_days ?? 0}
                          onChange={(e) => update({
                            open_offset_days: e.target.value === ''
                              ? null : Number(e.target.value),
                          })} />
                      </Field>
                      <Field label="Fecha no dia (vazio herda o teto)">
                        <input className={inputCls} type="number"
                          min={0} max={3650}
                          value={group.close_offset_days ?? ''}
                          onChange={(e) => update({
                            close_offset_days: e.target.value === ''
                              ? null : Number(e.target.value),
                          })} />
                      </Field>
                    </div>
                    <Field label="Rótulo da origem">
                      <input className={inputCls}
                        value={group.origin_label}
                        placeholder="Ex.: Gerente e Líder"
                        onChange={(e) => update({
                          origin_label: e.target.value,
                        })} />
                    </Field>
                    <details>
                      <summary className="cursor-pointer text-sm font-semibold">
                        Recorte que origina o grupo
                      </summary>
                      <div className="mt-2">
                        <AudienceBuilder
                          pick={pick}
                          onChange={(next) => update({
                            origin: pickOrigin(next, resolvePick(next)),
                            origin_label: group.origin_label
                              || pickDescription(next),
                          })}
                          canManageAll={canManageAll}
                          refOptions={refOptions}
                          namedMembers={activeMembers}
                          resolvedNames={resolvePick(pick)
                            .map((id) => memberName(id))}
                          outsideScopeNames={outsideScope(
                            resolvePick(pick))
                            .map((id) => memberName(id))} />
                      </div>
                    </details>
                    <Switch label="Anunciar antes da janela"
                      hint="Cartão mínimo em Para responder, sem perguntas. Desligado por padrão."
                      checked={group.announce_before}
                      onChange={(checked) => update({
                        announce_before: checked,
                      })} />
                    <button type="button"
                      className={`${btnGhost} justify-self-start`}
                      onClick={() => setTemplateEdit({
                        ...edit,
                        audienceGroups: edit.audienceGroups
                          .filter((_, itemIndex) =>
                            itemIndex !== index),
                      })}>
                      <Trash2 size={16} aria-hidden />
                      Remover grupo da divisão
                    </button>
                  </div>
                );
              })}
              <button type="button"
                className={`${btnGhost} justify-self-start`}
                onClick={() => setTemplateEdit({
                  ...edit,
                  audienceGroups: [...edit.audienceGroups, {
                    name: edit.audienceGroups.length === 0
                      ? 'Liderança' : 'Restante da equipe',
                    origin_label: '',
                    origin: null,
                    open_offset_days: edit.audienceGroups.length * 3,
                    close_offset_days: null,
                    announce_before: false,
                  }],
                })}>
                <Plus size={16} aria-hidden />
                Adicionar grupo à divisão
              </button>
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
              {template.status === 'ativo' && (
                <button type="button" className={btnGhost}
                  disabled={busy}
                  onClick={() => openRepeat(template)}>
                  <RotateCcw size={16} aria-hidden /> Repetir modelo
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
                    {template.quizMode && (
                      <Pill tone="yellow">conferência</Pill>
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
                    disabled={busy || template.status !== 'ativo'}
                    title={template.status === 'ativo' ? undefined
                      : 'Ative o modelo antes de repetir.'}
                    onClick={() => openRepeat(template)}>
                    <RotateCcw size={16} aria-hidden /> Repetir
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
        {view.questionBank.filter((item) => !item.archived)
          .length > 0 && (
          <div className="grid gap-3">
            <h3 className="font-title text-lg">
              Banco de perguntas do escopo
            </h3>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Perguntas reutilizáveis guardadas por quem cria
              dentro do seu escopo, com gabarito quando são de
              conferência. Importar pelo editor entra como cópia
              editável, sem vínculo com o banco.
            </p>
            {view.questionBank
              .filter((item) => !item.archived)
              .map((item) => (
                <article key={item.id}
                  className={`${cardCls} flex flex-wrap items-start gap-3 p-4`}>
                  <div className="min-w-0 flex-1 basis-64">
                    <h4 className="font-title text-lg leading-tight">
                      {item.question.label}
                    </h4>
                    <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                      {typeLabel(item.question.type)}
                      {item.answer !== null
                        ? ` · com gabarito de ${item.points} ponto(s)`
                        : ' · sem gabarito'}
                      {item.owner_id
                        ? ` · guardada por ${memberName(item.owner_id)}`
                        : ''}
                    </p>
                  </div>
                  {(item.owner_id === userId || canManageAll) && (
                    <button type="button" className={btnGhost}
                      disabled={busy}
                      onClick={() => void archiveBankItem(item)}>
                      <Archive size={16} aria-hidden /> Arquivar
                    </button>
                  )}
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
        {quizResultFormId && (() => {
          const form = formById.get(quizResultFormId);
          if (!form) return null;
          return (
            <Modal open title={form.title}
              onClose={() => setQuizResultFormId(null)}>
              <div className="grid gap-3">
                {renderQuizResultPanel(form)}
                <button type="button"
                  className={`${btnGhost} justify-self-start`}
                  onClick={() => setQuizResultFormId(null)}>
                  Fechar
                </button>
              </div>
            </Modal>
          );
        })()}
        {repeatTemplateId && (() => {
          const template = view.templates.find(
            (t) => t.id === repeatTemplateId);
          if (!template) return null;
          return (
            <Modal open title={`Repetir ${template.title}`}
              onClose={() => setRepeatTemplateId(null)}>
              <div className="grid gap-3">
                <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Título e datas novos em um ato, perguntas e
                  padrões do modelo, vínculo com o modelo mantido
                  para comparar as edições depois. Sem público,
                  nasce rascunho. Com público e data, agenda a
                  abertura. Com público sem data, abre agora.
                  {template.audienceGroups.length > 0
                    ? ' Este modelo guarda divisão de público em '
                      + 'dias relativos: '
                      + template.audienceGroups.map((group) =>
                        `${group.name} abre no dia `
                        + `${group.open_offset_days ?? 0}`
                        + (group.close_offset_days !== null
                          ? ` e fecha no dia `
                            + `${group.close_offset_days}`
                          : '')).join('; ')
                      + '. Com a divisão ligada, a data de início '
                      + 'vira a janela de cada grupo.'
                    : ''}
                </p>
                <Field label="Título novo">
                  <input className={inputCls} value={repeatTitle}
                    onChange={(e) => setRepeatTitle(e.target.value)} />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={template.audienceGroups.length
                    && repeatWithAudience
                    ? 'Data de início da divisão'
                    : 'Abertura agendada (opcional)'}>
                    <input className={inputCls} type="datetime-local"
                      value={repeatOpensAt}
                      onChange={(e) => setRepeatOpensAt(e.target.value)} />
                  </Field>
                  <Field label="Prazo teto (opcional)">
                    <input className={inputCls} type="datetime-local"
                      value={repeatDeadline}
                      onChange={(e) => setRepeatDeadline(e.target.value)} />
                  </Field>
                </div>
                <Switch label={template.audienceGroups.length
                  ? 'Usar a divisão de público do modelo'
                  : 'Definir público neste ato'}
                  hint={template.audienceGroups.length
                    ? 'Ligado, os grupos nascem dos recortes guardados com a data de início. Desligado, nasce rascunho sem público para montar depois.'
                    : 'Com público, a repetição agenda ou abre agora. Sem público, fica rascunho para abrir depois.'}
                  checked={repeatWithAudience}
                  onChange={setRepeatWithAudience} />
                {repeatWithAudience
                  && template.audienceGroups.length === 0 && (
                  <AudienceBuilder
                    pick={repeatPick} onChange={setRepeatPick}
                    canManageAll={canManageAll}
                    refOptions={refOptions}
                    namedMembers={activeMembers}
                    resolvedNames={resolvePick(repeatPick)
                      .map((id) => memberName(id))}
                    outsideScopeNames={outsideScope(
                      resolvePick(repeatPick))
                      .map((id) => memberName(id))} />
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={btnPrimary}
                    disabled={busy}
                    onClick={() => void repeatTemplate(template)}>
                    Criar repetição
                  </button>
                  <button type="button" className={btnGhost}
                    onClick={() => setRepeatTemplateId(null)}>
                    Cancelar
                  </button>
                </div>
              </div>
            </Modal>
          );
        })()}
    </div>
  );
}
