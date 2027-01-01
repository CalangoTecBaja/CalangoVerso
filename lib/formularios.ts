// Formulários e pesquisas (revisão de 31/12/2026, ondas 1 a 3,
// onda M1 de perguntar melhor, onda M2 de caminho, vaga e ritmo,
// onda M4 de ler com profundidade, onda M3 de resposta virando
// ação, onda M5 de conferência e trabalho a duas mãos e onda
// 0092 de imagem em pergunta e bloco, público com vários
// recortes do mesmo tipo em união e ondas P1 a P4 de público
// editável com grupos de acesso e janela por grupo, 0094):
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
  deadlineState, retentionLabel, resolveAudience, resolveAudienceRefs,
  signatureSharesScope, type DeadlineState,
} from './assinaturas';

export { resolveAudience, resolveAudienceRefs, signatureSharesScope };

export const FORMULARIOS_DEMO_KEY = 'calangoverso-formularios-demo-v1';

/** Resumo de pesquisa anônima só abre com este mínimo de respostas,
 *  para não expor grupo de duas ou três pessoas (decisão 2 da
 *  revisão). */
export const ANON_MIN_RESPONSES = 5;

/** M4: célula mínima do cruzamento anônimo, a mesma regra do
 *  resumo anônimo. Recorte com menos respostas que isto não é
 *  detalhado, para o cruzamento não identificar ninguém. A trava
 *  de verdade é do servidor; aqui a mesma regra vale para o demo. */
export const ANON_MIN_CELL = ANON_MIN_RESPONSES;

export type FormQuestionType =
  | 'texto_curto' | 'texto_longo' | 'escolha_unica' | 'lista_suspensa'
  | 'caixas_selecao' | 'sim_nao' | 'escala' | 'numero' | 'data'
  | 'hora' | 'data_hora' | 'grade' | 'matriz_escala' | 'ordenacao'
  | 'aceite' | 'secao' | 'texto_apoio' | 'imagem';

/** Opções vindas do cadastro vivo. A resposta guarda o texto do
 *  rótulo no momento de responder, congelado: renomear o cadastro
 *  depois não muda resposta antiga. */
export type FormDynamicSource =
  | 'subsistema' | 'nucleo' | 'prototipo' | 'pessoa';
export type FormNumberKind = 'inteiro' | 'decimal';

/** M2: destino da resposta de escolha única ou lista ao fim da
 *  seção atual. Ir para uma seção à frente, pular a próxima seção
 *  ou encerrar o formulário. Sem regra, o caminho segue a ordem. */
export type FormBranchAction = 'secao' | 'pular' | 'encerrar';
export interface FormBranchRule {
  option: string;
  action: FormBranchAction;
  /** Chave da seção de destino, só na ação secao. */
  target?: string | null;
}

export const DYNAMIC_SOURCE_LABEL: Record<FormDynamicSource, string> = {
  subsistema: 'Subsistemas do cadastro',
  nucleo: 'Núcleos de Gestão do cadastro',
  prototipo: 'Protótipos do cadastro',
  pessoa: 'Pessoas ativas da equipe',
};

/** Outro com texto livre grava como "Outro: texto" na própria
 *  resposta, para o resumo agrupar e a exportação mostrar sem
 *  chave companheira. */
export const OTHER_PREFIX = 'Outro: ';
export const OTHER_MAX_CHARS = 200;
export const isOtherValue = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith(OTHER_PREFIX);
export const otherTextOf = (value: string): string =>
  value.slice(OTHER_PREFIX.length).trim();
export type FormStatus = 'rascunho' | 'aberto' | 'fechado' | 'arquivado';
export type FormTemplateStatus = 'rascunho' | 'ativo' | 'arquivado';

/** M5: quando o resultado da conferência abre para quem
 *  respondeu. Padrão é depois do fechamento; imediato é para
 *  treinamento de estudo e manual é liberado pelo responsável
 *  no ato que ele escolher. */
export type FormQuizRelease =
  | 'imediato' | 'apos_fechamento' | 'manual';

export const FORM_QUIZ_RELEASE_LABEL: Record<FormQuizRelease, string> = {
  imediato: 'Imediato, logo depois de enviar',
  apos_fechamento: 'Depois do fechamento (padrão)',
  manual: 'Liberado pelo responsável',
};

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
  /** M1: Outro com texto livre, só escolha única e caixas. */
  allow_other?: boolean;
  /** M1: mínimo e máximo de seleções nas caixas e de células
   *  marcadas na grade. Nulo é sem limite daquele lado. */
  min_selections?: number | null;
  max_selections?: number | null;
  /** M1: limite de caracteres do texto. Nulo é sem limite. */
  max_chars?: number | null;
  /** M1: número inteiro ou decimal. Ausente vale decimal, como
   *  era antes da M1. */
  number_kind?: FormNumberKind;
  /** M1: linhas da grade (dias) e da matriz de escala (itens). */
  rows?: string[];
  /** M1: colunas da grade (turnos). Grade genérica configurável,
   *  não tipo preso a disponibilidade. */
  columns?: string[];
  /** M1: opções do cadastro vivo em vez de opções digitadas. */
  dynamic_source?: FormDynamicSource | null;
  /** M2: regras de caminho por opção, só escolha única e lista
   *  com opções digitadas. Vale ao fim da seção da pergunta; se
   *  duas perguntas da mesma seção têm regra que casa, vale a
   *  primeira na ordem do formulário. */
  branch_rules?: FormBranchRule[];
  /** M2: vaga por opção em escolha única e caixas com opções
   *  digitadas. Opção fora do mapa não tem limite. Limite zero
   *  fecha a opção: quem marca entra direto na lista de espera. */
  slot_limits?: Record<string, number>;
  /** 0092: imagem anexada à pergunta ou ao bloco. Caminho no
   *  bucket privado formularios, no prefixo de quem enviou. No
   *  demo marcado guarda a data URL otimizada, sem sair do
   *  aparelho. Vale para pergunta respondível, seção e texto de
   *  apoio; no bloco do tipo imagem é o próprio conteúdo. */
  image_path?: string | null;
  /** 0092: texto alternativo da imagem, para quem não vê a
   *  imagem. Sem ele a tela usa o rótulo da pergunta ou do
   *  bloco. */
  image_alt?: string | null;
}

/** 0092: bucket privado das imagens de pergunta e de bloco.
 *  Leitura só de quem já lê o formulário ou o modelo que mostra
 *  a imagem, de quem enviou e do banco de perguntas do escopo,
 *  por policy no servidor. Envio otimizado no navegador, lado
 *  maior até 1600 px e teto gravado abaixo do limite do
 *  bucket. */
export const FORM_IMAGE_BUCKET = 'formularios';
export const FORM_IMAGE_MAX_STORED_BYTES = 800 * 1024;
export const FORM_IMAGE_ALT_MAX_CHARS = 300;
const FORM_IMAGE_PATH_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|png|jpg)$/i;
const FORM_IMAGE_DATA_RE =
  /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;

/** Caminho de imagem válido: arquivo do bucket privado ou, só
 *  no demo marcado, data URL otimizada com teto de tamanho. O
 *  servidor aceita só o caminho do bucket e recusa data URL,
 *  para a imagem não inchar o jsonb das perguntas. */
export function isFormImagePath(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  if (FORM_IMAGE_PATH_RE.test(value)) return true;
  return value.length <= 1_400_000 && FORM_IMAGE_DATA_RE.test(value);
}

export type FormAnswerValue =
  | string | number | boolean | string[]
  | Record<string, string[]> | Record<string, number> | null;
export type FormAnswers = Record<string, FormAnswerValue>;

/** P1 a P4: origem estruturada de um recorte de público, no
 *  mesmo desenho do construtor: tipo, recortes em união e
 *  pessoas nomeadas. É o que permite repetir a divisão sem
 *  depender só do texto do rótulo. */
export interface FormAudienceOrigin {
  kind?: string;
  refs?: string[];
  member_ids?: string[];
}

/** P4: divisão guardada no modelo em dias relativos ao início
 *  da nova edição. Deslocamento nulo herda o ritmo geral:
 *  abertura no início e fechamento no prazo teto. */
export interface FormTemplateAudienceGroup {
  name: string;
  origin_label: string;
  origin: FormAudienceOrigin | null;
  open_offset_days: number | null;
  close_offset_days: number | null;
  announce_before: boolean;
}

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
  /** M2: mensagem própria mostrada na tela de confirmação. */
  confirmation_message: string;
  /** M2: lembrete programado 3 dias e 1 dia antes do prazo,
   *  somado ao manual no teto de um por dia por pessoa. */
  remind_3d: boolean;
  remind_1d: boolean;
  /** M5: modo conferência do modelo. O gabarito mora fora das
   *  perguntas, em registro próprio que quem responde não lê. */
  quiz_mode: boolean;
  quiz_release: FormQuizRelease;
  /** M5: embaralhar opções só existe dentro da conferência. */
  quiz_shuffle_options: boolean;
  /** P4: divisão de público em dias relativos, repetida com a
   *  data de início da nova edição. Vazia é sem divisão. */
  audience_groups: FormTemplateAudienceGroup[];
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
  /** M2: abertura agendada. Rascunho com opens_at e público já
   *  definido abre sozinho na varredura do servidor. */
  opens_at: string | null;
  opened_at: string | null;
  confirmation_message: string;
  remind_3d: boolean;
  remind_1d: boolean;
  /** M5: modo conferência. Gabarito fora das perguntas, em
   *  registro próprio; aqui só a configuração pública. */
  quiz_mode: boolean;
  quiz_release: FormQuizRelease;
  quiz_shuffle_options: boolean;
  /** M5: quando o responsável liberou o resultado no modo
   *  manual. Nulo é ainda não liberado. */
  quiz_released_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

/** P1 a P4: grupo de acesso do público, com janela própria
 *  dentro do prazo teto do formulário. Sem janela própria,
 *  herda abertura e prazo gerais: é o grupo Público geral de
 *  todo formulário sem divisão. Retirar grupo marca, não
 *  apaga, e o rastro fica para quem comanda. */
export interface FormAudienceGroup {
  id: string;
  form_id: string;
  name: string;
  origin_label: string;
  origin: FormAudienceOrigin | null;
  opens_at: string | null;
  closes_at: string | null;
  /** P4: anunciar antes da janela, cartão mínimo sem
   *  perguntas em Para responder. Desligado por padrão. */
  announce_before: boolean;
  is_default: boolean;
  opened_notified_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  removed_at: string | null;
  removed_by: string | null;
  removed_reason: string | null;
}

export interface FormAudienceRow {
  form_id: string;
  member_id: string;
  added_reason: string | null;
  last_reminded_on: string | null;
  created_at: string;
  /** P1: uma pessoa em um grupo. Nulo só em linha anterior à
   *  0094 ou sem grupo lido: vale o Público geral. */
  group_id?: string | null;
  /** P1: retirar marca, não apaga. Resposta, marca e rascunho
   *  ficam guardados e selados; readicionar restaura. */
  removed_at?: string | null;
  removed_by?: string | null;
  removed_reason?: string | null;
  /** P4: prorrogação só de quem falta, teto no prazo geral. */
  extension_closes_at?: string | null;
  origin_label?: string | null;
  origin?: FormAudienceOrigin | null;
}

export interface FormResponseRow {
  id: string;
  form_id: string;
  /** Nulo na pesquisa anônima: resposta sem vínculo com a pessoa. */
  member_id: string | null;
  answers: FormAnswers;
  submitted_at: string;
  updated_at: string;
  /** M4: recorte congelado no envio para o cruzamento. É rótulo
   *  de grupo, nunca a pessoa: subsistema principal, núcleo de
   *  Gestão, cargo e temporada de ingresso no momento do envio.
   *  Na anônima é o que permite cruzar sem vínculo com a pessoa,
   *  e só sai do servidor agregado com célula mínima. Nulo em
   *  resposta anterior à M4. */
  cross_subsystem?: string | null;
  cross_nucleo?: string | null;
  cross_role?: string | null;
  cross_season?: string | null;
  /** P4: grupo de acesso congelado no envio, rótulo do grupo
   *  e nunca a pessoa. Na anônima só sai agregado com célula
   *  mínima, como as outras dimensões. */
  cross_group?: string | null;
}

/** M4 e P4: dimensões do cruzamento de respostas. */
export type FormCrossDimension =
  | 'subsistema' | 'nucleo' | 'cargo' | 'temporada' | 'grupo';

export const FORM_CROSS_DIMENSIONS: FormCrossDimension[] = [
  'subsistema', 'nucleo', 'cargo', 'temporada', 'grupo',
];

export const FORM_CROSS_DIMENSION_LABEL:
  Record<FormCrossDimension, string> = {
    subsistema: 'Subsistema principal',
    nucleo: 'Núcleo de Gestão',
    cargo: 'Cargo',
    temporada: 'Temporada de ingresso',
    grupo: 'Grupo de acesso',
  };

/** M4: evento mínimo de funil, sem conteúdo de resposta. A chave
 *  vazia é a abertura do formulário; a chave de uma seção é a
 *  primeira resposta dada naquele trecho. Nunca guarda o que foi
 *  respondido, só que a pessoa chegou ali. */
export interface FormProgressEvent {
  form_id: string;
  member_id: string;
  section_key: string;
  created_at: string;
}

export interface FormMark {
  form_id: string;
  member_id: string;
  responded_at: string;
}

/** M2: vaga ocupada ou em espera. Só existe em formulário
 *  identificado: vaga em pesquisa anônima ligaria a resposta à
 *  pessoa na promoção, então a combinação é recusada. */
export interface FormSlotClaim {
  form_id: string;
  question_key: string;
  option_value: string;
  member_id: string;
  status: 'confirmada' | 'espera';
  created_at: string;
  promoted_at: string | null;
}

export interface FormDraft {
  form_id: string;
  member_id: string;
  answers: FormAnswers;
  updated_at: string;
}

/** M3: ação gerada a partir de resposta, sempre depois de
 *  confirmação de pessoa. O vínculo guarda onde a ação nasceu
 *  (evento do calendário, lista de compra em rascunho ou tarefa)
 *  para a tela declarar o que já virou ação e para a presença com
 *  vaga alimentar o evento sem segunda lista. Não guarda
 *  resposta nem nome de respondente. */
export type FormActionKind =
  | 'evento_disponibilidade' | 'evento_presenca'
  | 'lista_compra' | 'tarefa_feedback';

export interface FormActionLink {
  id: string;
  form_id: string;
  kind: FormActionKind;
  question_key: string;
  /** Célula da grade (linha e coluna), opção da vaga ou item do
   *  ponto fraco, conforme o tipo de ação. */
  option_value: string | null;
  event_id: string | null;
  purchase_request_id: string | null;
  task_id: string | null;
  created_by: string | null;
  created_at: string;
}

/** M5: gabarito de uma pergunta da conferência. Mora fora do
 *  jsonb das perguntas de propósito: quem responde lê o
 *  formulário, e gabarito dentro dele vazaria antes da
 *  liberação. No servidor é tabela própria sem leitura direta
 *  de quem responde; aqui o tipo serve ao editor, ao demo
 *  marcado e à regra pura. answer é a opção certa em escolha
 *  única e lista, o conjunto certo em caixas e as respostas
 *  aceitas em texto curto. */
export interface FormQuizKey {
  form_id: string | null;
  template_id: string | null;
  question_key: string;
  answer: string | string[];
  points: number;
  explanation: string;
}

/** M5: trabalho a duas mãos. Coeditor edita perguntas e
 *  configuração e lê respostas; leitor só lê respostas. Os dois
 *  entram convidados dentro do escopo de quem criou e com a
 *  mesma cerca de criação. Leitura e edição ficam em evento. */
export type FormCollaboratorRole = 'coeditor' | 'leitor';

export const FORM_COLLABORATOR_LABEL:
  Record<FormCollaboratorRole, string> = {
    coeditor: 'Coeditor',
    leitor: 'Leitor',
  };

export interface FormCollaborator {
  form_id: string;
  member_id: string;
  role: FormCollaboratorRole;
  invited_by: string | null;
  created_at: string;
}

/** M5: pergunta reutilizável do banco, com gabarito quando é de
 *  conferência. Visível para quem cria dentro do escopo de quem
 *  guardou; usar importa cópia editável, sem vínculo com o
 *  banco. */
export interface FormQuestionBankItem {
  id: string;
  owner_id: string | null;
  question: FormQuestion;
  answer: string | string[] | null;
  points: number;
  explanation: string;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

/** M5: pontuação gravada pelo servidor no envio. Quem responde
 *  não lê esta linha direto: o resultado sai pela regra de
 *  liberação, com explicação, só na hora certa. Sem nota
 *  oficial e sem ranking público: média e mais erradas são do
 *  resumo de quem lê respostas. */
export interface FormQuizScore {
  form_id: string;
  response_id: string;
  member_id: string;
  score: number;
  max_score: number;
  detail: Record<string, { correct: boolean; points: number }>;
  updated_at: string;
}

export interface FormulariosState {
  templates: FormTemplate[];
  forms: FormSurvey[];
  audience: FormAudienceRow[];
  /** P1 a P4: grupos de acesso com janela. Quem só responde
   *  recebe no máximo o próprio grupo; público alheio é de
   *  quem comanda ou lê o formulário. Estado demo antigo sem
   *  o campo é lido como lista vazia pela tela. */
  audience_groups: FormAudienceGroup[];
  responses: FormResponseRow[];
  marks: FormMark[];
  drafts: FormDraft[];
  slot_claims: FormSlotClaim[];
  /** M4: funil sem conteúdo. Estado demo antigo sem o campo é
   *  lido como lista vazia pela tela. */
  progress_events: FormProgressEvent[];
  /** M3: ações já geradas a partir das respostas. Estado demo
   *  antigo sem o campo é lido como lista vazia pela tela. */
  action_links: FormActionLink[];
  /** M5: gabaritos que esta pessoa pode editar. Quem só
   *  responde nunca recebe gabarito neste estado: a leitura é
   *  por RPC de quem edita, e o demo guarda só o sintético. */
  quiz_keys: FormQuizKey[];
  /** M5: coeditores e leitores convidados. */
  collaborators: FormCollaborator[];
  /** M5: banco de perguntas reutilizáveis do escopo. */
  question_bank: FormQuestionBankItem[];
  /** M5: pontuações visíveis para quem lê respostas. A própria
   *  pontuação de quem respondeu não entra aqui antes da
   *  liberação: ela sai pelo resultado liberado. */
  quiz_scores: FormQuizScore[];
}

export const emptyFormulariosState = (): FormulariosState => ({
  templates: [], forms: [], audience: [], audience_groups: [],
  responses: [], marks: [],
  drafts: [], slot_claims: [], progress_events: [], action_links: [],
  quiz_keys: [], collaborators: [], question_bank: [],
  quiz_scores: [],
});

export const FORM_QUESTION_TYPES: FormQuestionType[] = [
  'texto_curto', 'texto_longo', 'escolha_unica', 'lista_suspensa',
  'caixas_selecao', 'sim_nao', 'escala', 'numero', 'data', 'hora',
  'data_hora', 'grade', 'matriz_escala', 'ordenacao', 'aceite',
  'secao', 'texto_apoio', 'imagem',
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
  hora: 'Hora',
  data_hora: 'Data e hora',
  grade: 'Grade de dias e turnos',
  matriz_escala: 'Matriz de escala',
  ordenacao: 'Ordenação de prioridades',
  aceite: 'Aceite',
  secao: 'Seção',
  texto_apoio: 'Texto de apoio',
  imagem: 'Imagem',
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
    && question.type !== 'secao' && question.type !== 'texto_apoio'
    && question.type !== 'imagem';
}

/** Bloco que organiza a leitura e não coleta resposta: seção,
 *  texto de apoio e imagem solta. */
export const isFormBlock = (question: FormQuestion): boolean =>
  question.type === 'secao' || question.type === 'texto_apoio'
  || question.type === 'imagem';

export function activeQuestions(questions: FormQuestion[]): FormQuestion[] {
  return questions.filter((q) => !q.archived);
}

const CHOICE_TYPES: FormQuestionType[] = [
  'escolha_unica', 'lista_suspensa', 'caixas_selecao',
];
/** Tipos que aceitam opção dinâmica do cadastro vivo. */
export const DYNAMIC_TYPES: FormQuestionType[] = [
  'escolha_unica', 'lista_suspensa', 'caixas_selecao', 'ordenacao',
];
const DYNAMIC_SOURCES: FormDynamicSource[] = [
  'subsistema', 'nucleo', 'prototipo', 'pessoa',
];
const cleanList = (items?: string[]): string[] =>
  (items ?? []).map((item) => item.trim()).filter(Boolean);
const hasDuplicate = (items: string[]): boolean =>
  new Set(items).size !== items.length;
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
 * sem repetição nos tipos de escolha (ou fonte dinâmica do
 * cadastro), escala inteira crescente, mínimo menor que o máximo
 * no número, linhas e colunas da grade e da matriz sem repetição,
 * limites de seleção e de caracteres coerentes. Precisa de pelo
 * menos uma pergunta respondível ativa.
 */
export const BRANCH_TYPES: FormQuestionType[] = [
  'escolha_unica', 'lista_suspensa',
];
export const SLOT_TYPES: FormQuestionType[] = [
  'escolha_unica', 'caixas_selecao',
];
export const hasSlotLimits = (question: FormQuestion): boolean =>
  Boolean(question.slot_limits
    && Object.keys(question.slot_limits).length);
export const hasBranchRules = (question: FormQuestion): boolean =>
  Boolean(question.branch_rules?.length);

/** M5: tipos que aceitam gabarito na conferência. */
export const QUIZ_TYPES: FormQuestionType[] = [
  'escolha_unica', 'lista_suspensa', 'caixas_selecao', 'texto_curto',
];
export const isQuizType = (question: FormQuestion): boolean =>
  QUIZ_TYPES.includes(question.type);

/**
 * Combinações que o servidor recusa, declaradas aqui com a
 * mesma regra. Vaga em pesquisa anônima: a lista de espera e a
 * promoção precisam saber quem é a pessoa, e isso ligaria a
 * resposta anônima a ela. Conferência em anônima também não
 * combina: resultado por pessoa, média de quem fez e liberação
 * depois do fechamento pedem vínculo com quem respondeu, e a
 * resposta anônima não tem vínculo nenhum. Conferência com
 * vaga não combina: conferência confere entendimento, não
 * reserva lugar. Embaralhar opções só dentro da conferência:
 * em pesquisa, ordem estável ajuda a comparar edições.
 */
export function formComboError(
  anonymous: boolean, questions: FormQuestion[],
  quiz?: { quizMode: boolean; shuffleOptions: boolean },
): string | null {
  if (anonymous && questions.some(
    (question) => !question.archived && hasSlotLimits(question))) {
    return 'Vaga por opção não combina com resposta anônima: a '
      + 'lista de espera e a promoção precisam saber quem é a '
      + 'pessoa, e a resposta anônima não tem vínculo. Tire o '
      + 'limite de vagas ou desligue o anonimato.';
  }
  if (quiz?.quizMode && anonymous) {
    return 'Conferência não combina com resposta anônima: o '
      + 'resultado de cada pessoa e a liberação depois do '
      + 'fechamento pedem vínculo com quem respondeu, e a '
      + 'resposta anônima não tem vínculo. Desligue o anonimato '
      + 'ou desligue a conferência.';
  }
  if (quiz?.quizMode && questions.some(
    (question) => !question.archived && hasSlotLimits(question))) {
    return 'Conferência não combina com vaga por opção: a '
      + 'conferência confere entendimento, não reserva lugar. '
      + 'Tire o limite de vagas ou desligue a conferência.';
  }
  if (quiz?.shuffleOptions && !quiz.quizMode) {
    return 'Embaralhar opções só existe no modo conferência. '
      + 'Em pesquisa, a ordem estável ajuda a comparar edições.';
  }
  return null;
}

/** M5: texto curto da conferência compara sem caixa, sem
 *  acento e com espaço aparado, para "Freio a disco" aceitar
 *  "freio a disco". O servidor aplica a mesma normalização. */
export function normalizeQuizText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim().replace(/\s+/g, ' ');
}

/**
 * M5: gabarito válido para as perguntas. Pergunta sem gabarito
 * não pontua e pode existir na conferência como apoio. Com
 * gabarito, a pergunta precisa ser de escolha, caixas, lista ou
 * texto curto, com opções digitadas e sem Outro: opção do
 * cadastro vivo muda e Outro livre não tem resposta certa
 * conferível. Caixas pontuam pelo conjunto exato, sem ponto
 * parcial, declarado na tela.
 */
export function validateQuizKeys(
  questions: FormQuestion[], keys: FormQuizKey[],
): string | null {
  const byKey = new Map(questions.map((q) => [q.key, q]));
  const seen = new Set<string>();
  for (const key of keys) {
    const question = byKey.get(key.question_key);
    if (!question || question.archived) {
      return 'Gabarito aponta para pergunta que não está ativa '
        + 'neste formulário.';
    }
    if (seen.has(key.question_key)) {
      return `A pergunta "${question.label}" tem gabarito `
        + 'repetido.';
    }
    seen.add(key.question_key);
    if (!isQuizType(question)) {
      return `A pergunta "${question.label}" não aceita `
        + 'gabarito: conferência pontua escolha única, lista '
        + 'suspensa, caixas de seleção e texto curto.';
    }
    if (question.dynamic_source) {
      return `A pergunta "${question.label}" usa opções do `
        + 'cadastro vivo, que muda com o cadastro. Gabarito '
        + 'pede opções digitadas e estáveis.';
    }
    if (question.allow_other) {
      return `A pergunta "${question.label}" tem Outro com `
        + 'texto livre, que não tem resposta certa conferível. '
        + 'Desligue o Outro ou tire o gabarito dela.';
    }
    if (!Number.isFinite(key.points) || key.points <= 0
      || key.points > 1000) {
      return `O ponto da pergunta "${question.label}" precisa `
        + 'ser maior que zero.';
    }
    if ((key.explanation ?? '').length > 2000) {
      return `A explicação da pergunta "${question.label}" `
        + 'passou de 2000 caracteres.';
    }
    const options = cleanList(question.options);
    if (question.type === 'texto_curto') {
      const accepted = (Array.isArray(key.answer)
        ? key.answer : [key.answer])
        .map((item) => String(item).trim()).filter(Boolean);
      if (!accepted.length) {
        return `A pergunta "${question.label}" precisa de pelo `
          + 'menos uma resposta aceita no gabarito.';
      }
    } else if (question.type === 'caixas_selecao') {
      const correct = Array.isArray(key.answer)
        ? key.answer : [key.answer];
      if (!correct.length
        || correct.some((item) => !options.includes(item))
        || hasDuplicate(correct)) {
        return `O gabarito da pergunta "${question.label}" `
          + 'precisa marcar pelo menos uma opção existente, '
          + 'sem repetir.';
      }
    } else if (typeof key.answer !== 'string'
      || !options.includes(key.answer)) {
      return `O gabarito da pergunta "${question.label}" `
        + 'precisa ser uma das opções dela.';
    }
  }
  return null;
}

/** M5: a resposta acerta o gabarito? Caixas pelo conjunto
 *  exato; texto curto por qualquer resposta aceita normalizada. */
export function quizAnswerCorrect(
  question: FormQuestion, key: FormQuizKey,
  value: FormAnswerValue | undefined,
): boolean {
  if (question.type === 'texto_curto') {
    if (typeof value !== 'string' || !value.trim()) return false;
    const accepted = (Array.isArray(key.answer)
      ? key.answer : [key.answer])
      .map((item) => normalizeQuizText(String(item)));
    return accepted.includes(normalizeQuizText(value));
  }
  if (question.type === 'caixas_selecao') {
    if (!Array.isArray(value)) return false;
    const correct = new Set(Array.isArray(key.answer)
      ? key.answer : [key.answer]);
    const picked = new Set(value.filter(
      (item): item is string => typeof item === 'string'));
    return picked.size === correct.size
      && [...correct].every((item) => picked.has(item));
  }
  return typeof value === 'string' && value === key.answer;
}

export interface FormQuizQuestionResult {
  question_key: string;
  label: string;
  correct: boolean;
  points: number;
  max_points: number;
  explanation: string;
  /** Resposta certa em texto, só para quem já pode ver o
   *  resultado liberado ou para quem lê respostas. */
  correct_answer: string;
  own_answer: string;
}

export interface FormQuizResult {
  score: number;
  max_score: number;
  percent: number | null;
  questions: FormQuizQuestionResult[];
}

const quizAnswerText = (answer: string | string[]): string =>
  Array.isArray(answer) ? answer.join(', ') : answer;

/**
 * M5: pontuação de uma resposta. Só pergunta com gabarito no
 * caminho percorrido conta, no ponto e no máximo: caminho
 * condicional não pune quem não passou pela pergunta. A trava
 * de verdade é do servidor, que grava a pontuação no envio;
 * aqui a mesma regra serve ao demo e à conferência da tela.
 */
export function scoreQuizResponse(
  questions: FormQuestion[], keys: FormQuizKey[],
  answers: FormAnswers,
): FormQuizResult {
  const onPath = new Set(pathQuestions(questions, answers)
    .map((question) => question.key));
  const byKey = new Map(questions.map((q) => [q.key, q]));
  const results: FormQuizQuestionResult[] = [];
  let score = 0;
  let maxScore = 0;
  for (const key of keys) {
    const question = byKey.get(key.question_key);
    if (!question || question.archived || !onPath.has(question.key)) {
      continue;
    }
    const correct = quizAnswerCorrect(
      question, key, answers[question.key]);
    const points = correct ? key.points : 0;
    score += points;
    maxScore += key.points;
    results.push({
      question_key: question.key,
      label: question.label,
      correct,
      points,
      max_points: key.points,
      explanation: key.explanation ?? '',
      correct_answer: quizAnswerText(key.answer),
      own_answer: answerText(question, answers[question.key]),
    });
  }
  return {
    score,
    max_score: maxScore,
    percent: maxScore > 0
      ? Math.round((score / maxScore) * 1000) / 10 : null,
    questions: results,
  };
}

export interface FormQuizSummaryQuestion {
  question_key: string;
  label: string;
  answered: number;
  correct: number;
  wrong: number;
  percent_correct: number | null;
  points: number;
}

export interface FormQuizSummary {
  respondents: number;
  /** Média de ponto e de percentual de quem respondeu. Sem
   *  ranking: o resumo não ordena pessoa nenhuma. */
  average_score: number | null;
  average_percent: number | null;
  max_score: number;
  questions: FormQuizSummaryQuestion[];
  /** Perguntas mais erradas primeiro, para o próximo
   *  treinamento atacar onde a turma tropeçou. */
  most_missed: FormQuizSummaryQuestion[];
}

/** M5: resumo da conferência para quem lê respostas: média e
 *  perguntas mais erradas, sem nota oficial nem ranking. */
export function quizSummary(
  questions: FormQuestion[], keys: FormQuizKey[],
  responses: { answers: FormAnswers }[],
): FormQuizSummary {
  const byKey = new Map(questions.map((q) => [q.key, q]));
  const perQuestion = new Map<string, FormQuizSummaryQuestion>();
  for (const key of keys) {
    const question = byKey.get(key.question_key);
    if (!question || question.archived) continue;
    perQuestion.set(key.question_key, {
      question_key: key.question_key,
      label: question.label,
      answered: 0, correct: 0, wrong: 0,
      percent_correct: null, points: key.points,
    });
  }
  let scoreTotal = 0;
  let percentTotal = 0;
  let percentCount = 0;
  for (const response of responses) {
    const result = scoreQuizResponse(
      questions, keys, response.answers);
    scoreTotal += result.score;
    if (result.percent !== null) {
      percentTotal += result.percent;
      percentCount += 1;
    }
    for (const item of result.questions) {
      const row = perQuestion.get(item.question_key);
      if (!row) continue;
      row.answered += 1;
      if (item.correct) row.correct += 1;
      else row.wrong += 1;
    }
  }
  const rows = [...perQuestion.values()].map((row) => ({
    ...row,
    percent_correct: row.answered
      ? Math.round((row.correct / row.answered) * 1000) / 10
      : null,
  }));
  const round1 = (value: number) => Math.round(value * 10) / 10;
  return {
    respondents: responses.length,
    average_score: responses.length
      ? round1(scoreTotal / responses.length) : null,
    average_percent: percentCount
      ? round1(percentTotal / percentCount) : null,
    max_score: keys.reduce((sum, key) => {
      const question = byKey.get(key.question_key);
      return question && !question.archived
        ? sum + key.points : sum;
    }, 0),
    questions: rows,
    most_missed: [...rows]
      .filter((row) => row.answered > 0)
      .sort((a, b) => b.wrong - a.wrong
        || (a.percent_correct ?? 100) - (b.percent_correct ?? 100)
        || a.label.localeCompare(b.label, 'pt-BR')),
  };
}

/** M5: resultado liberado para quem respondeu, pela regra do
 *  formulário. O servidor confere a mesma regra antes de
 *  entregar gabarito e explicação; aqui é só a declaração da
 *  tela sobre quando o botão de resultado aparece. */
export function quizResultReleased(
  form: Pick<FormSurvey,
    'quiz_mode' | 'quiz_release' | 'quiz_released_at' | 'status'>,
): boolean {
  if (!form.quiz_mode) return false;
  if (form.quiz_release === 'imediato') return true;
  if (form.quiz_release === 'manual') {
    return Boolean(form.quiz_released_at);
  }
  return form.status === 'fechado' || form.status === 'arquivado';
}

/** M5: embaralhar opções da conferência, estável por pessoa,
 *  formulário e pergunta: a mesma pessoa vê a mesma ordem ao
 *  voltar ao rascunho, e pessoas diferentes veem ordens
 *  diferentes. Só a exibição muda; o valor respondido é o
 *  texto da opção, como sempre. */
export function shuffledQuizOptions(
  options: string[], seed: string,
): string[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const next = () => {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    return (hash >>> 0) / 4294967296;
  };
  const out = [...options];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function validateQuestions(questions: FormQuestion[]): string | null {
  const keys = new Set<string>();
  const ids = new Set<string>();
  let answerable = 0;
  const sectionIndex = new Map<string, number>();
  questions.forEach((question, index) => {
    if (question.type === 'secao' && !question.archived) {
      sectionIndex.set(question.key, index);
    }
  });
  for (const [questionIndex, question] of questions.entries()) {
    if (!question.label.trim() && question.type !== 'imagem') {
      return question.type === 'secao'
        ? 'Toda seção precisa de título.'
        : 'Toda pergunta precisa de rótulo.';
    }
    if (question.image_path != null && question.image_path !== ''
      && !isFormImagePath(question.image_path)) {
      return `A imagem de ${question.label || 'bloco de imagem'} `
        + 'não é um arquivo válido do bucket de formulários. '
        + 'Envie a imagem de novo pelo editor.';
    }
    if (question.type === 'imagem' && !question.image_path) {
      return 'O bloco de imagem precisa de uma imagem enviada. '
        + 'Anexe a imagem ou tire o bloco.';
    }
    if ((question.image_alt ?? '').length
      > FORM_IMAGE_ALT_MAX_CHARS) {
      return `O texto alternativo da imagem de `
        + `${question.label || 'bloco de imagem'} passa de `
        + `${FORM_IMAGE_ALT_MAX_CHARS} caracteres.`;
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
    const dynamic = question.dynamic_source ?? null;
    if (dynamic !== null) {
      if (!DYNAMIC_SOURCES.includes(dynamic)
        || !DYNAMIC_TYPES.includes(question.type)) {
        return `A pergunta ${question.label} tem fonte de opções dinâmica inválida para o tipo dela.`;
      }
    }
    if (question.allow_other
      && question.type !== 'escolha_unica'
      && question.type !== 'caixas_selecao') {
      return `Outro com texto livre só existe em escolha única e caixas de seleção: ${question.label}.`;
    }
    if (CHOICE_TYPES.includes(question.type)
      || question.type === 'ordenacao') {
      const options = cleanList(question.options);
      if (!dynamic) {
        if (options.length < 2) {
          return `A pergunta ${question.label} precisa de pelo menos duas opções.`;
        }
        if (hasDuplicate(options)) {
          return `A pergunta ${question.label} tem opção repetida.`;
        }
        if (question.allow_other && options.some(
          (option) => option === 'Outro'
            || option.startsWith(OTHER_PREFIX))) {
          return `A pergunta ${question.label} já tem Outro com texto livre: tire a opção Outro digitada.`;
        }
      }
    }
    if (question.type === 'grade') {
      const rows = cleanList(question.rows);
      const columns = cleanList(question.columns);
      if (rows.length < 1 || columns.length < 2) {
        return `A grade ${question.label} precisa de pelo menos uma linha e duas colunas.`;
      }
      if (hasDuplicate(rows) || hasDuplicate(columns)) {
        return `A grade ${question.label} tem linha ou coluna repetida.`;
      }
    }
    if (question.type === 'matriz_escala') {
      const rows = cleanList(question.rows);
      if (rows.length < 2) {
        return `A matriz ${question.label} precisa de pelo menos dois itens.`;
      }
      if (hasDuplicate(rows)) {
        return `A matriz ${question.label} tem item repetido.`;
      }
    }
    if (question.type === 'escala'
      || question.type === 'matriz_escala') {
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
    if (question.type === 'numero' && question.number_kind
      && question.number_kind !== 'inteiro'
      && question.number_kind !== 'decimal') {
      return `Na pergunta ${question.label}, escolha número inteiro ou decimal.`;
    }
    const minSel = question.min_selections ?? null;
    const maxSel = question.max_selections ?? null;
    if (minSel !== null || maxSel !== null) {
      if (question.type !== 'caixas_selecao'
        && question.type !== 'grade') {
        return `Mínimo e máximo de seleções só existem em caixas de seleção e grade: ${question.label}.`;
      }
      for (const limit of [minSel, maxSel]) {
        if (limit !== null
          && (!Number.isInteger(limit) || limit < 0)) {
          return `Na pergunta ${question.label}, o limite de seleções precisa ser número inteiro a partir de zero.`;
        }
      }
      if (minSel !== null && maxSel !== null && minSel > maxSel) {
        return `Na pergunta ${question.label}, o mínimo de seleções não pode ser maior que o máximo.`;
      }
      const capacity = question.type === 'grade'
        ? cleanList(question.rows).length
          * cleanList(question.columns).length
        : dynamic ? null
          : cleanList(question.options).length
            + (question.allow_other ? 1 : 0);
      if (capacity !== null && minSel !== null && minSel > capacity) {
        return `Na pergunta ${question.label}, o mínimo de seleções passa do que dá para marcar.`;
      }
      if (capacity !== null && maxSel !== null && maxSel > capacity) {
        return `Na pergunta ${question.label}, o máximo de seleções passa do que dá para marcar.`;
      }
    }
    const branchRules = question.branch_rules ?? [];
    if (branchRules.length) {
      if (!BRANCH_TYPES.includes(question.type) || dynamic) {
        return `Caminho condicional só existe em escolha única e lista com opções digitadas: ${question.label}.`;
      }
      const options = cleanList(question.options);
      const seenOptions = new Set<string>();
      for (const rule of branchRules) {
        if (!options.includes(rule.option)
          || seenOptions.has(rule.option)) {
          return `A regra de caminho de ${question.label} aponta para opção que não existe ou repetida: ${rule.option}.`;
        }
        seenOptions.add(rule.option);
        if (rule.action === 'secao') {
          const targetIndex = rule.target
            ? sectionIndex.get(rule.target) : undefined;
          if (targetIndex === undefined
            || targetIndex <= questionIndex) {
            return `A regra de caminho de ${question.label} precisa ir para uma seção depois desta pergunta.`;
          }
        } else if (rule.action === 'pular') {
          const hasNextSection = [...sectionIndex.values()]
            .some((index) => index > questionIndex);
          if (!hasNextSection) {
            return `Pular seção em ${question.label} pede uma seção depois desta pergunta.`;
          }
        } else if (rule.action !== 'encerrar') {
          return `A regra de caminho de ${question.label} tem destino inválido.`;
        }
      }
    }
    if (hasSlotLimits(question)) {
      if (!SLOT_TYPES.includes(question.type) || dynamic) {
        return `Vaga por opção só existe em escolha única e caixas com opções digitadas: ${question.label}.`;
      }
      const options = cleanList(question.options);
      for (const [option, limit] of Object.entries(
        question.slot_limits ?? {})) {
        if (!options.includes(option)) {
          return `A vaga de ${question.label} aponta para opção que não existe: ${option}.`;
        }
        if (!Number.isInteger(limit) || limit < 0 || limit > 10000) {
          return `Na pergunta ${question.label}, o limite de vagas de ${option} precisa ser inteiro entre 0 e 10000.`;
        }
      }
    }
    if (question.max_chars != null) {
      if (question.type !== 'texto_curto'
        && question.type !== 'texto_longo') {
        return `Limite de caracteres só existe em texto curto e longo: ${question.label}.`;
      }
      if (!Number.isInteger(question.max_chars)
        || question.max_chars < 1 || question.max_chars > 10000) {
        return `Na pergunta ${question.label}, o limite de caracteres precisa ficar entre 1 e 10000.`;
      }
    }
  }
  if (answerable === 0) {
    return 'O formulário precisa de pelo menos uma pergunta para responder.';
  }
  return null;
}

function isEmptyAnswer(value: FormAnswerValue | undefined): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') {
    const entries = Object.values(value);
    return entries.length === 0
      || entries.every((entry) => Array.isArray(entry)
        && entry.length === 0);
  }
  return false;
}

/**
 * M2: caminho percorrido. O formulário é uma sequência de
 * trechos: o início antes da primeira seção e um trecho por
 * seção. Ao fim de cada trecho, a primeira regra de caminho que
 * casa com a resposta decide: ir para a seção de destino, pular
 * a próxima seção ou encerrar. Sem regra que case, segue a
 * ordem. Destino sempre à frente, então o caminho não gira.
 */
export interface FormSegment {
  /** Chave da seção que abre o trecho, nula no início. */
  sectionKey: string | null;
  questions: FormQuestion[];
}

export function formSegments(
  questions: FormQuestion[],
): FormSegment[] {
  const segments: FormSegment[] = [{ sectionKey: null, questions: [] }];
  for (const question of activeQuestions(questions)) {
    if (question.type === 'secao') {
      segments.push({ sectionKey: question.key, questions: [question] });
    } else {
      segments[segments.length - 1].questions.push(question);
    }
  }
  return segments;
}

export function visitedSegments(
  questions: FormQuestion[], answers: FormAnswers,
): FormSegment[] {
  const segments = formSegments(questions);
  const visited: FormSegment[] = [];
  let index = 0;
  while (index < segments.length) {
    const segment = segments[index];
    visited.push(segment);
    let next = index + 1;
    for (const question of segment.questions) {
      if (!BRANCH_TYPES.includes(question.type)
        || !question.branch_rules?.length) continue;
      const value = answers[question.key];
      if (typeof value !== 'string') continue;
      const rule = question.branch_rules.find(
        (item) => item.option === value);
      if (!rule) continue;
      if (rule.action === 'encerrar') return visited;
      if (rule.action === 'pular') next = index + 2;
      if (rule.action === 'secao') {
        const target = segments.findIndex(
          (item) => item.sectionKey === rule.target);
        if (target > index) next = target;
      }
      break;
    }
    index = next;
  }
  return visited;
}

/** Chaves das perguntas do caminho percorrido, seção e apoio
 *  incluídos. Pergunta fora daqui não entra na resposta. */
export function visitedQuestionKeys(
  questions: FormQuestion[], answers: FormAnswers,
): Set<string> {
  const keys = new Set<string>();
  for (const segment of visitedSegments(questions, answers)) {
    for (const question of segment.questions) keys.add(question.key);
  }
  return keys;
}

export function pathQuestions(
  questions: FormQuestion[], answers: FormAnswers,
): FormQuestion[] {
  const keys = visitedQuestionKeys(questions, answers);
  return activeQuestions(questions)
    .filter((question) => keys.has(question.key));
}

/** Tira da resposta o que ficou fora do caminho depois de trocar
 *  uma resposta que comanda o caminho. Pergunta arquivada fica,
 *  como histórico de edição. */
export function pruneAnswersToPath(
  questions: FormQuestion[], answers: FormAnswers,
): FormAnswers {
  const keys = visitedQuestionKeys(questions, answers);
  const archived = new Set(questions
    .filter((question) => question.archived)
    .map((question) => question.key));
  const out: FormAnswers = {};
  for (const [key, value] of Object.entries(answers)) {
    if (keys.has(key) || archived.has(key)) out[key] = value;
  }
  return out;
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

function isValidTimeText(text: string): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(text);
  if (!match) return false;
  return Number(match[1]) <= 23 && Number(match[2]) <= 59;
}

function isValidDateTimeText(text: string): boolean {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(text);
  return match !== null && isValidDateText(match[1])
    && isValidTimeText(match[2]);
}

const charCount = (text: string): number => [...text].length;

/** Opções dinâmicas resolvidas do cadastro vivo, por fonte. Quem
 *  chama passa a lista atual; sem lista, a biblioteca aceita o
 *  texto e o servidor confere no cadastro ao gravar. */
export type DynamicOptions = Partial<
  Record<FormDynamicSource, string[]>>;

function allowedOptions(
  question: FormQuestion, dynamicOptions?: DynamicOptions,
): string[] | null {
  if (question.dynamic_source) {
    const list = dynamicOptions?.[question.dynamic_source];
    return list ? cleanList(list) : null;
  }
  return cleanList(question.options);
}

function otherProblem(
  question: FormQuestion, value: string,
): string | null {
  if (!question.allow_other) {
    return `Escolha uma opção válida em ${question.label}.`;
  }
  const text = otherTextOf(value);
  if (!text) {
    return `Escreva o Outro em ${question.label}.`;
  }
  if (charCount(text) > OTHER_MAX_CHARS) {
    return `O Outro de ${question.label} passa de ${OTHER_MAX_CHARS} caracteres.`;
  }
  return null;
}

/**
 * Valida respostas contra as perguntas ativas: obrigatória
 * preenchida, opção só das declaradas ou do cadastro vivo, Outro
 * com texto, caixas e grade dentro do mínimo e do máximo de
 * seleções, texto dentro do limite de caracteres, número inteiro
 * ou decimal dentro da faixa, data, hora e data com hora válidas,
 * matriz dentro da escala, ordenação como permutação completa e
 * aceite marcado quando obrigatório. Aceite aqui é ciência
 * simples, sem valor de assinatura. O servidor repete tudo.
 */
export function validateAnswers(
  questions: FormQuestion[], answers: FormAnswers,
  dynamicOptions?: DynamicOptions,
): string | null {
  const known = new Map(questions.map((q) => [q.key, q]));
  for (const key of Object.keys(answers)) {
    if (!known.has(key)) {
      return 'Resposta para pergunta que não existe neste formulário.';
    }
  }
  const visited = visitedQuestionKeys(questions, answers);
  for (const question of activeQuestions(questions)) {
    if (!visited.has(question.key)) {
      if (isAnswerable(question)
        && !isEmptyAnswer(answers[question.key])
        && answers[question.key] !== false) {
        return `A pergunta ${question.label} ficou fora do caminho das suas respostas. Tire a resposta dela ou volte e confira o caminho.`;
      }
      continue;
    }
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
      const minSel = question.min_selections ?? null;
      if (minSel !== null && minSel > 0
        && (question.type === 'caixas_selecao'
          || question.type === 'grade')) {
        return `Marque pelo menos ${minSel} em ${question.label}.`;
      }
      continue;
    }
    switch (question.type) {
      case 'texto_curto':
      case 'texto_longo':
        if (typeof value !== 'string') {
          return `A pergunta ${question.label} precisa ser texto.`;
        }
        if (question.max_chars != null
          && charCount(value) > question.max_chars) {
          return `A pergunta ${question.label} aceita no máximo ${question.max_chars} caracteres.`;
        }
        break;
      case 'escolha_unica':
      case 'lista_suspensa': {
        if (typeof value !== 'string') {
          return `Escolha uma opção válida em ${question.label}.`;
        }
        if (isOtherValue(value)) {
          const problem = otherProblem(question, value);
          if (problem) return problem;
          break;
        }
        const allowed = allowedOptions(question, dynamicOptions);
        if (allowed && !allowed.includes(value)) {
          return `Escolha uma opção válida em ${question.label}.`;
        }
        break;
      }
      case 'caixas_selecao': {
        if (!Array.isArray(value)
          || value.some((item) => typeof item !== 'string')) {
          return `Marque só opções válidas em ${question.label}.`;
        }
        const allowed = allowedOptions(question, dynamicOptions);
        let others = 0;
        for (const item of value) {
          if (isOtherValue(item)) {
            others += 1;
            const problem = otherProblem(question, item);
            if (problem) return problem;
          } else if (allowed && !allowed.includes(item)) {
            return `Marque só opções válidas em ${question.label}.`;
          }
        }
        if (others > 1) {
          return `A pergunta ${question.label} tem mais de um Outro.`;
        }
        if (new Set(value).size !== value.length) {
          return `A pergunta ${question.label} tem opção marcada duas vezes.`;
        }
        const minSel = question.min_selections ?? null;
        const maxSel = question.max_selections ?? null;
        if (minSel !== null && value.length < minSel) {
          return `Marque pelo menos ${minSel} em ${question.label}.`;
        }
        if (maxSel !== null && value.length > maxSel) {
          return `Marque no máximo ${maxSel} em ${question.label}.`;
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
        if (question.number_kind === 'inteiro'
          && !Number.isInteger(value)) {
          return `A pergunta ${question.label} pede um número inteiro.`;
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
      case 'hora':
        if (typeof value !== 'string' || !isValidTimeText(value)) {
          return `A pergunta ${question.label} precisa ser uma hora válida.`;
        }
        break;
      case 'data_hora':
        if (typeof value !== 'string'
          || !isValidDateTimeText(value)) {
          return `A pergunta ${question.label} precisa ser uma data com hora válida.`;
        }
        break;
      case 'grade': {
        if (typeof value !== 'object' || Array.isArray(value)) {
          return `Marque a grade em ${question.label}.`;
        }
        const rows = cleanList(question.rows);
        const columns = cleanList(question.columns);
        const grid = value as Record<string, string[]>;
        let cells = 0;
        for (const [row, picked] of Object.entries(grid)) {
          if (!rows.includes(row) || !Array.isArray(picked)
            || picked.some((item) => typeof item !== 'string'
              || !columns.includes(item))) {
            return `Marque só linhas e colunas válidas em ${question.label}.`;
          }
          if (new Set(picked).size !== picked.length) {
            return `A grade ${question.label} tem célula marcada duas vezes.`;
          }
          cells += picked.length;
        }
        if (question.required && cells === 0) {
          return `Responda a pergunta obrigatória: ${question.label}.`;
        }
        const minSel = question.min_selections ?? null;
        const maxSel = question.max_selections ?? null;
        if (minSel !== null && cells < minSel) {
          return `Marque pelo menos ${minSel} células em ${question.label}.`;
        }
        if (maxSel !== null && cells > maxSel) {
          return `Marque no máximo ${maxSel} células em ${question.label}.`;
        }
        break;
      }
      case 'matriz_escala': {
        if (typeof value !== 'object' || Array.isArray(value)) {
          return `Avalie os itens em ${question.label}.`;
        }
        const rows = cleanList(question.rows);
        const min = scaleMin(question);
        const max = scaleMax(question);
        const matrix = value as Record<string, number>;
        for (const [row, score] of Object.entries(matrix)) {
          if (!rows.includes(row) || typeof score !== 'number'
            || !Number.isInteger(score) || score < min || score > max) {
            return `A matriz ${question.label} pede um número de ${min} a ${max} em cada item.`;
          }
        }
        if (question.required
          && rows.some((row) => !(row in matrix))) {
          return `Avalie todos os itens em ${question.label}.`;
        }
        break;
      }
      case 'ordenacao': {
        if (!Array.isArray(value)
          || value.some((item) => typeof item !== 'string')) {
          return `Ordene as opções em ${question.label}.`;
        }
        if (new Set(value).size !== value.length) {
          return `A ordenação ${question.label} tem opção repetida.`;
        }
        const allowed = allowedOptions(question, dynamicOptions);
        if (allowed) {
          if (value.length !== allowed.length
            || value.some((item) => !allowed.includes(item))) {
            return `Ordene todas as opções em ${question.label}, sem repetir nem deixar de fora.`;
          }
        } else if (value.length < 2) {
          return `Ordene todas as opções em ${question.label}.`;
        }
        break;
      }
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
  if (question.type === 'ordenacao' && Array.isArray(value)) {
    return value.map((item, index) => `${index + 1}. ${item}`)
      .join('; ');
  }
  if (Array.isArray(value)) return value.join(', ');
  if (question.type === 'grade'
    && value && typeof value === 'object') {
    const grid = value as Record<string, string[]>;
    const rows = cleanList(question.rows)
      .filter((row) => grid[row]?.length);
    const extra = Object.keys(grid)
      .filter((row) => !rows.includes(row) && grid[row]?.length);
    return [...rows, ...extra]
      .map((row) => `${row}: ${grid[row].join(', ')}`).join('; ');
  }
  if (question.type === 'matriz_escala'
    && value && typeof value === 'object') {
    const matrix = value as Record<string, number>;
    const rows = cleanList(question.rows)
      .filter((row) => row in matrix);
    const extra = Object.keys(matrix)
      .filter((row) => !rows.includes(row));
    return [...rows, ...extra]
      .map((row) => `${row}: ${matrix[row]}`).join('; ');
  }
  if (question.type === 'data') {
    const [y, m, d] = String(value).split('-');
    return d && m && y ? `${d}/${m}/${y}` : String(value);
  }
  if (question.type === 'data_hora') {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/
      .exec(String(value));
    return match
      ? `${match[3]}/${match[2]}/${match[1]} às ${match[4]}`
      : String(value);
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
    } else if (item && typeof item === 'object') {
      // Grade (linha para colunas) e matriz (item para nota).
      const entries = Object.entries(item as Row);
      if (entries.every(([, entry]) => Array.isArray(entry))) {
        out[key] = Object.fromEntries(entries.map(([row, entry]) => [
          row,
          (entry as unknown[]).filter(
            (cell): cell is string => typeof cell === 'string'),
        ]));
      } else if (entries.every(([, entry]) =>
        typeof entry === 'number' && Number.isFinite(entry))) {
        out[key] = Object.fromEntries(entries) as unknown as Record<
          string, number>;
      }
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
    allow_other: bool(row, 'allow_other'),
    min_selections: numOrNull(row.min_selections),
    max_selections: numOrNull(row.max_selections),
    max_chars: numOrNull(row.max_chars),
    number_kind: row.number_kind === 'inteiro' ? 'inteiro'
      : row.number_kind === 'decimal' ? 'decimal' : undefined,
    rows: Array.isArray(row.rows)
      ? row.rows.map(String).filter(Boolean) : undefined,
    columns: Array.isArray(row.columns)
      ? row.columns.map(String).filter(Boolean) : undefined,
    dynamic_source: DYNAMIC_SOURCES.includes(
      row.dynamic_source as FormDynamicSource)
      ? row.dynamic_source as FormDynamicSource : null,
    branch_rules: Array.isArray(row.branch_rules)
      ? row.branch_rules.flatMap((item) => {
        const rule = asRow(item);
        const option = str(rule, 'option');
        const action = rule.action;
        if (!option || (action !== 'secao' && action !== 'pular'
          && action !== 'encerrar')) return [];
        return [{
          option, action,
          target: str(rule, 'target') ?? null,
        } as FormBranchRule];
      })
      : [],
    slot_limits: row.slot_limits
      && typeof row.slot_limits === 'object'
      && !Array.isArray(row.slot_limits)
      ? Object.fromEntries(Object.entries(
        row.slot_limits as Row).flatMap(([option, limit]) => {
        const value = numOrNull(limit);
        return value === null ? [] : [[option, value]];
      }))
      : {},
    image_path: isFormImagePath(row.image_path)
      ? row.image_path : null,
    image_alt: str(row, 'image_alt') ?? null,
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
/** M5: padrão da conferência é resultado depois do fechamento. */
const quizRelease = (value: unknown): FormQuizRelease =>
  value === 'imediato' || value === 'manual'
    ? value : 'apos_fechamento';

/** Origem estruturada tolerante: só tipo, recortes e pessoas
 *  nomeadas em texto. Qualquer outra chave do jsonb fica fora,
 *  para origem estranha não virar dado da tela. */
export function normalizeAudienceOrigin(
  value: unknown,
): FormAudienceOrigin | null {
  const row = asRow(value);
  const kind = str(row, 'kind');
  const refs = Array.isArray(row.refs)
    ? row.refs.filter(
      (item): item is string => typeof item === 'string' && !!item)
    : [];
  const namedSource = [row.member_ids, row.members, row.audience,
    row.people, row.ids, row.named_ids]
    .find((item) => Array.isArray(item));
  const named = Array.isArray(namedSource)
    ? namedSource.filter(
      (item): item is string => typeof item === 'string' && !!item)
    : [];
  if (!kind && !refs.length && !named.length) return null;
  return {
    ...(kind ? { kind } : {}),
    refs: [...new Set(refs)],
    member_ids: [...new Set(named)],
  };
}

const offsetDays = (value: unknown): number | null => {
  const number = numOrNull(value);
  return number === null ? null
    : Math.min(3650, Math.max(0, Math.round(number)));
};

/** P4: divisão do modelo em dias relativos. Item sem nome
 *  ganha nome declarado pela posição; deslocamento estranho
 *  vira nulo, que herda o ritmo geral. */
export function normalizeTemplateAudienceGroups(
  value: unknown,
): FormTemplateAudienceGroup[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && typeof item === 'object')
    .map((item, index) => {
      const row = asRow(item);
      return {
        name: str(row, 'name') ?? `Grupo ${index + 1}`,
        origin_label: str(row, 'origin_label') ?? '',
        origin: normalizeAudienceOrigin(row.origin),
        open_offset_days: offsetDays(row.open_offset_days),
        close_offset_days: offsetDays(row.close_offset_days),
        announce_before: bool(row, 'announce_before'),
      };
    });
}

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
    confirmation_message: str(row, 'confirmation_message') ?? '',
    remind_3d: bool(row, 'remind_3d'),
    remind_1d: bool(row, 'remind_1d'),
    quiz_mode: bool(row, 'quiz_mode'),
    quiz_release: quizRelease(row.quiz_release),
    quiz_shuffle_options: bool(row, 'quiz_shuffle_options'),
    audience_groups: normalizeTemplateAudienceGroups(
      row.audience_groups),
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
    opens_at: str(row, 'opens_at') ?? null,
    opened_at: str(row, 'opened_at') ?? null,
    confirmation_message: str(row, 'confirmation_message') ?? '',
    remind_3d: bool(row, 'remind_3d'),
    remind_1d: bool(row, 'remind_1d'),
    quiz_mode: bool(row, 'quiz_mode'),
    quiz_release: quizRelease(row.quiz_release),
    quiz_shuffle_options: bool(row, 'quiz_shuffle_options'),
    quiz_released_at: str(row, 'quiz_released_at') ?? null,
    closed_at: str(row, 'closed_at') ?? null,
    created_at: createdAt,
    updated_at: str(row, 'updated_at') ?? createdAt,
  };
}

export function normalizeAudienceGroup(
  value: unknown,
): FormAudienceGroup {
  const row = asRow(value);
  const createdAt = str(row, 'created_at') ?? EPOCH;
  return {
    id: str(row, 'id') ?? String(row.id ?? ''),
    form_id: str(row, 'form_id') ?? '',
    name: str(row, 'name') ?? 'Público geral',
    origin_label: str(row, 'origin_label') ?? '',
    origin: normalizeAudienceOrigin(row.origin),
    opens_at: str(row, 'opens_at') ?? null,
    closes_at: str(row, 'closes_at') ?? null,
    announce_before: bool(row, 'announce_before'),
    is_default: bool(row, 'is_default'),
    opened_notified_at: str(row, 'opened_notified_at') ?? null,
    created_by: str(row, 'created_by') ?? null,
    created_at: createdAt,
    updated_at: str(row, 'updated_at') ?? createdAt,
    removed_at: str(row, 'removed_at') ?? null,
    removed_by: str(row, 'removed_by') ?? null,
    removed_reason: str(row, 'removed_reason') ?? null,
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
    group_id: str(row, 'group_id') ?? null,
    removed_at: str(row, 'removed_at') ?? null,
    removed_by: str(row, 'removed_by') ?? null,
    removed_reason: str(row, 'removed_reason') ?? null,
    extension_closes_at: str(row, 'extension_closes_at') ?? null,
    origin_label: str(row, 'origin_label') ?? null,
    origin: normalizeAudienceOrigin(row.origin),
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
    cross_subsystem: str(row, 'cross_subsystem') ?? null,
    cross_nucleo: str(row, 'cross_nucleo') ?? null,
    cross_role: str(row, 'cross_role') ?? null,
    cross_season: str(row, 'cross_season') ?? null,
    cross_group: str(row, 'cross_group') ?? null,
  };
}

export function normalizeProgressEvent(
  value: unknown,
): FormProgressEvent {
  const row = asRow(value);
  return {
    form_id: str(row, 'form_id') ?? '',
    member_id: str(row, 'member_id') ?? '',
    section_key: str(row, 'section_key') ?? '',
    created_at: str(row, 'created_at') ?? EPOCH,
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

const ACTION_KINDS: FormActionKind[] = [
  'evento_disponibilidade', 'evento_presenca', 'lista_compra',
  'tarefa_feedback',
];

export function normalizeActionLink(value: unknown): FormActionLink {
  const row = asRow(value);
  return {
    id: str(row, 'id') ?? '',
    form_id: str(row, 'form_id') ?? '',
    kind: ACTION_KINDS.includes(row.kind as FormActionKind)
      ? row.kind as FormActionKind : 'evento_disponibilidade',
    question_key: str(row, 'question_key') ?? '',
    option_value: str(row, 'option_value') ?? null,
    event_id: str(row, 'event_id') ?? null,
    purchase_request_id: str(row, 'purchase_request_id') ?? null,
    task_id: str(row, 'task_id') ?? null,
    created_by: str(row, 'created_by') ?? null,
    created_at: str(row, 'created_at') ?? EPOCH,
  };
}

export function normalizeSlotClaim(value: unknown): FormSlotClaim {
  const row = asRow(value);
  return {
    form_id: str(row, 'form_id') ?? '',
    question_key: str(row, 'question_key') ?? '',
    option_value: str(row, 'option_value') ?? '',
    member_id: str(row, 'member_id') ?? '',
    status: row.status === 'confirmada' ? 'confirmada' : 'espera',
    created_at: str(row, 'created_at') ?? EPOCH,
    promoted_at: str(row, 'promoted_at') ?? null,
  };
}

const quizAnswerOf = (value: unknown): string | string[] =>
  Array.isArray(value)
    ? value.map(String).filter(Boolean)
    : typeof value === 'string' ? value : '';

export function normalizeQuizKey(value: unknown): FormQuizKey {
  const row = asRow(value);
  return {
    form_id: str(row, 'form_id') ?? null,
    template_id: str(row, 'template_id') ?? null,
    question_key: str(row, 'question_key') ?? '',
    answer: quizAnswerOf(row.answer),
    points: numOrNull(row.points) ?? 1,
    explanation: str(row, 'explanation') ?? '',
  };
}

export function normalizeCollaborator(
  value: unknown,
): FormCollaborator {
  const row = asRow(value);
  return {
    form_id: str(row, 'form_id') ?? '',
    member_id: str(row, 'member_id') ?? '',
    role: row.role === 'coeditor' ? 'coeditor' : 'leitor',
    invited_by: str(row, 'invited_by') ?? null,
    created_at: str(row, 'created_at') ?? EPOCH,
  };
}

export function normalizeQuestionBankItem(
  value: unknown,
): FormQuestionBankItem {
  const row = asRow(value);
  const createdAt = str(row, 'created_at') ?? EPOCH;
  return {
    id: str(row, 'id') ?? '',
    owner_id: str(row, 'owner_id') ?? null,
    question: normalizeQuestion(row.question),
    answer: row.answer === null || row.answer === undefined
      ? null : quizAnswerOf(row.answer),
    points: numOrNull(row.points) ?? 1,
    explanation: str(row, 'explanation') ?? '',
    archived: bool(row, 'archived'),
    created_at: createdAt,
    updated_at: str(row, 'updated_at') ?? createdAt,
  };
}

export function normalizeQuizScore(value: unknown): FormQuizScore {
  const row = asRow(value);
  const detail: FormQuizScore['detail'] = {};
  if (row.detail && typeof row.detail === 'object'
    && !Array.isArray(row.detail)) {
    for (const [key, item] of Object.entries(
      row.detail as Row)) {
      const entry = asRow(item);
      detail[key] = {
        correct: entry.correct === true,
        points: numOrNull(entry.points) ?? 0,
      };
    }
  }
  return {
    form_id: str(row, 'form_id') ?? '',
    response_id: str(row, 'response_id') ?? '',
    member_id: str(row, 'member_id') ?? '',
    score: numOrNull(row.score) ?? 0,
    max_score: numOrNull(row.max_score) ?? 0,
    detail,
    updated_at: str(row, 'updated_at') ?? EPOCH,
  };
}

// ---------------------------------------------------------------------------
// M2: vaga por opção. A trava de verdade é do servidor, que
// serializa o envio na linha do formulário; aqui fica a mesma
// regra em função pura para o demo e para a tela declarar
// contagem, espera e promoção sem inventar número.
// ---------------------------------------------------------------------------

export interface SlotCount {
  question_key: string;
  option_value: string;
  limit: number;
  confirmed: number;
  waiting: number;
  own_status: 'confirmada' | 'espera' | null;
  /** Posição na lista de espera, a partir de 1. */
  own_position: number | null;
}

const claimOrder = (a: FormSlotClaim, b: FormSlotClaim): number =>
  a.created_at.localeCompare(b.created_at)
  || a.member_id.localeCompare(b.member_id);

export function slotCounts(
  questions: FormQuestion[], claims: readonly FormSlotClaim[],
  memberId?: string | null,
): SlotCount[] {
  const out: SlotCount[] = [];
  for (const question of activeQuestions(questions)) {
    if (!hasSlotLimits(question)) continue;
    for (const [option, limit] of Object.entries(
      question.slot_limits ?? {})) {
      const own = claims.filter((claim) =>
        claim.question_key === question.key
        && claim.option_value === option);
      const waiting = own.filter((c) => c.status === 'espera')
        .sort(claimOrder);
      const mine = memberId
        ? own.find((c) => c.member_id === memberId) : undefined;
      out.push({
        question_key: question.key,
        option_value: option,
        limit,
        confirmed: own.filter((c) => c.status === 'confirmada').length,
        waiting: waiting.length,
        own_status: mine?.status ?? null,
        own_position: mine?.status === 'espera'
          ? waiting.findIndex((c) => c.member_id === memberId) + 1
          : null,
      });
    }
  }
  return out;
}

/** Opções com vaga que a resposta pede, por pergunta. Outro com
 *  texto livre não tem vaga: cada texto é um caso próprio. */
export function desiredSlotClaims(
  questions: FormQuestion[], answers: FormAnswers,
): { question_key: string; option_value: string }[] {
  const out: { question_key: string; option_value: string }[] = [];
  for (const question of activeQuestions(questions)) {
    if (!hasSlotLimits(question)) continue;
    const limits = question.slot_limits ?? {};
    const value = answers[question.key];
    const picked = question.type === 'caixas_selecao'
      ? (Array.isArray(value) ? value : [])
      : (typeof value === 'string' ? [value] : []);
    for (const option of picked) {
      if (option in limits) {
        out.push({ question_key: question.key, option_value: option });
      }
    }
  }
  return out;
}

function promoteWaiting(
  questions: FormQuestion[], claims: FormSlotClaim[],
  now: string,
): FormSlotClaim[] {
  const promoted: FormSlotClaim[] = [];
  const limits = new Map<string, number>();
  for (const question of questions) {
    for (const [option, limit] of Object.entries(
      question.slot_limits ?? {})) {
      limits.set(`${question.key}\u0000${option}`, limit);
    }
  }
  const groups = new Map<string, FormSlotClaim[]>();
  for (const claim of claims) {
    const key = `${claim.question_key}\u0000${claim.option_value}`;
    groups.set(key, [...(groups.get(key) ?? []), claim]);
  }
  for (const [key, group] of groups) {
    const limit = limits.get(key);
    if (limit === undefined) continue;
    let confirmed = group
      .filter((c) => c.status === 'confirmada').length;
    const waiting = group.filter((c) => c.status === 'espera')
      .sort(claimOrder);
    for (const claim of waiting) {
      if (confirmed >= limit) break;
      claim.status = 'confirmada';
      claim.promoted_at = now;
      confirmed += 1;
      promoted.push(claim);
    }
  }
  return promoted;
}

/**
 * Reconcilia as vagas de uma pessoa com a resposta nova: quem
 * mantém a opção mantém o lugar na fila, quem sai libera e o
 * primeiro da espera sobe, quem entra pega vaga se houver ou
 * espera na ordem de chegada. Devolve as vagas do formulário e
 * quem foi promovido, para o aviso interno declarado.
 */
export function reconcileSlotClaims(
  formId: string, questions: FormQuestion[],
  claims: readonly FormSlotClaim[], memberId: string,
  answers: FormAnswers | null, now: string,
): { claims: FormSlotClaim[]; promoted: FormSlotClaim[] } {
  const desired = answers
    ? desiredSlotClaims(questions, answers) : [];
  const desiredKeys = new Set(desired.map(
    (d) => `${d.question_key}\u0000${d.option_value}`));
  const next = claims
    .filter((claim) => claim.form_id === formId)
    .filter((claim) => claim.member_id !== memberId
      || desiredKeys.has(
        `${claim.question_key}\u0000${claim.option_value}`))
    .map((claim) => ({ ...claim }));
  for (const want of desired) {
    if (!next.some((claim) => claim.member_id === memberId
      && claim.question_key === want.question_key
      && claim.option_value === want.option_value)) {
      next.push({
        form_id: formId,
        question_key: want.question_key,
        option_value: want.option_value,
        member_id: memberId,
        status: 'espera',
        created_at: now,
        promoted_at: null,
      });
    }
  }
  const promoted = promoteWaiting(questions, next, now)
    .filter((claim) => claim.member_id !== memberId);
  return { claims: next, promoted };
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
  /** Textos do Outro, agrupados fora das opções declaradas. */
  other_texts?: string[];
  /** Grade: contagem por célula, para o mapa de calor. A
   *  porcentagem é sobre quem respondeu a grade. */
  grid?: {
    rows: string[];
    columns: string[];
    cells: { row: string; column: string; count: number;
      percent: number }[];
  };
  /** Matriz de escala: média e contagem por item. */
  matrix_rows?: { label: string; total: number;
    average: number | null }[];
  /** Ordenação: posição média (1 é o topo) e vezes em primeiro,
   *  já ordenado da menor posição média para a maior. */
  ranking?: { label: string; total: number;
    average_position: number | null; first_count: number }[];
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
 * escolha, lista, caixas, sim ou não e aceite, com Outro agrupado
 * e rótulo dinâmico antigo preservado mesmo fora do cadastro
 * atual; média e distribuição em escala; média, menor e maior em
 * número; lista em texto, data, hora e data com hora; mapa de
 * calor na grade; média por item na matriz; posição média na
 * ordenação. Nas caixas a porcentagem é sobre quem respondeu a
 * pergunta, então a soma pode passar de 100.
 */
export function summarizeQuestion(
  question: FormQuestion,
  responses: readonly (FormResponseRow | FormAnswers)[],
): FormQuestionSummary {
  if (isFormBlock(question)) {
    return { total: 0 };
  }
  const values = answersOf(responses)
    .map((answers) => answers[question.key])
    .filter((value) => !isEmptyAnswer(value));
  const total = values.length;

  if (question.type === 'grade') {
    const rows = cleanList(question.rows);
    const columns = cleanList(question.columns);
    const counts = new Map<string, number>();
    for (const value of values) {
      if (!value || typeof value !== 'object'
        || Array.isArray(value)) continue;
      const grid = value as Record<string, string[]>;
      for (const row of rows) {
        for (const column of grid[row] ?? []) {
          if (!columns.includes(column)) continue;
          const cellKey = `${row}\u0000${column}`;
          counts.set(cellKey, (counts.get(cellKey) ?? 0) + 1);
        }
      }
    }
    return {
      total,
      grid: {
        rows, columns,
        cells: rows.flatMap((row) => columns.map((column) => {
          const count = counts.get(`${row}\u0000${column}`) ?? 0;
          return { row, column, count,
            percent: percentOf(count, total) };
        })),
      },
    };
  }

  if (question.type === 'matriz_escala') {
    const rows = cleanList(question.rows);
    return {
      total,
      matrix_rows: rows.map((label) => {
        const scores = values.flatMap((value) => {
          if (!value || typeof value !== 'object'
            || Array.isArray(value)) return [];
          const score = (value as Record<string, number>)[label];
          return typeof score === 'number' && Number.isFinite(score)
            ? [score] : [];
        });
        return {
          label,
          total: scores.length,
          average: scores.length
            ? round2(scores.reduce((sum, n) => sum + n, 0)
              / scores.length)
            : null,
        };
      }),
    };
  }

  if (question.type === 'ordenacao') {
    const labels = cleanList(question.options);
    const seen = new Map<string, { positions: number[];
      first: number }>();
    for (const label of labels) {
      seen.set(label, { positions: [], first: 0 });
    }
    for (const value of values) {
      if (!Array.isArray(value)) continue;
      value.forEach((label, index) => {
        if (typeof label !== 'string') return;
        const entry = seen.get(label)
          ?? { positions: [], first: 0 };
        entry.positions.push(index + 1);
        if (index === 0) entry.first += 1;
        seen.set(label, entry);
      });
    }
    const ranking = [...seen.entries()].map(([label, entry]) => ({
      label,
      total: entry.positions.length,
      average_position: entry.positions.length
        ? round2(entry.positions.reduce((sum, n) => sum + n, 0)
          / entry.positions.length)
        : null,
      first_count: entry.first,
    })).sort((a, b) => (a.average_position ?? Infinity)
      - (b.average_position ?? Infinity));
    return { total, ranking };
  }

  if (CHOICE_TYPES.includes(question.type)) {
    const counts = new Map<string, number>(
      cleanList(question.options).map((option) => [option, 0]));
    const otherTexts: string[] = [];
    let otherCount = 0;
    for (const value of values) {
      const picked = Array.isArray(value) ? value : [value];
      for (const item of picked) {
        if (typeof item !== 'string') continue;
        if (isOtherValue(item)) {
          otherCount += 1;
          const text = otherTextOf(item);
          if (text) otherTexts.push(text);
        } else {
          // Rótulo dinâmico congelado na resposta continua no
          // resumo mesmo se o cadastro mudou depois.
          counts.set(item, (counts.get(item) ?? 0) + 1);
        }
      }
    }
    const options = [...counts.entries()].map(([label, count]) => ({
      label, count, percent: percentOf(count, total),
    }));
    if (question.allow_other || otherCount > 0) {
      options.push({ label: 'Outro', count: otherCount,
        percent: percentOf(otherCount, total) });
    }
    return { total, options, other_texts: otherTexts };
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

// ---------------------------------------------------------------------------
// P1 a P4: grupo de acesso, janela da pessoa e próximo marco.
// O prazo geral é o teto: grupo abre depois e fecha antes,
// nunca depois do teto. Antes da janela a pessoa não vê o
// formulário, salvo anúncio opcional com cartão mínimo.
// Retirado sai de faltantes e do denominador, mantendo
// resposta, marca e rascunho selados. A cerca de verdade é do
// servidor; aqui a mesma regra sustenta tela e demo marcado.
// ---------------------------------------------------------------------------

export type FormWindowState =
  | 'aguardando' | 'aberto' | 'encerrado' | 'retirado';

export const FORM_WINDOW_LABEL: Record<FormWindowState, string> = {
  aguardando: 'Aguardando abertura',
  aberto: 'Aberto',
  encerrado: 'Encerrado',
  retirado: 'Retirado',
};

export interface FormWindow {
  state: FormWindowState;
  opens_at: string | null;
  closes_at: string | null;
  announce_before: boolean;
}

const timeOf = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const time = new Date(iso).getTime();
  return Number.isNaN(time) ? null : time;
};
const laterIso = (
  a: string | null, b: string | null,
): string | null => {
  const ta = timeOf(a);
  const tb = timeOf(b);
  if (ta === null) return b;
  if (tb === null) return a;
  return ta >= tb ? a : b;
};
const earlierIso = (
  a: string | null, b: string | null,
): string | null => {
  const ta = timeOf(a);
  const tb = timeOf(b);
  if (ta === null) return b;
  if (tb === null) return a;
  return ta <= tb ? a : b;
};

/** Grupo Público geral virtual, para formulário sem grupo
 *  lido: linha anterior à 0094, estado demo antigo ou só a
 *  própria linha de quem responde. Herda o ritmo geral. */
export function defaultAudienceGroup(
  form: Pick<FormSurvey, 'id' | 'created_at'>,
): FormAudienceGroup {
  return {
    id: `padrao:${form.id}`,
    form_id: form.id,
    name: 'Público geral',
    origin_label: 'Público definido na abertura',
    origin: null,
    opens_at: null,
    closes_at: null,
    announce_before: false,
    is_default: true,
    opened_notified_at: null,
    created_by: null,
    created_at: form.created_at,
    updated_at: form.created_at,
    removed_at: null,
    removed_by: null,
    removed_reason: null,
  };
}

export const isVirtualAudienceGroup = (
  group: Pick<FormAudienceGroup, 'id'>,
): boolean => group.id.startsWith('padrao:');

/** Grupos do formulário, com o Público geral virtual quando
 *  nenhum grupo foi lido e já há público. Sem público e sem
 *  grupo, lista vazia: rascunho ainda montando. */
export function audienceGroupsOf(
  form: FormSurvey,
  groups: readonly FormAudienceGroup[],
  audience: readonly FormAudienceRow[] = [],
): FormAudienceGroup[] {
  const own = groups.filter((group) => group.form_id === form.id);
  if (own.length) {
    const hasNamed = own.some(
      (group) => !group.is_default && !group.removed_at);
    const visible = hasNamed
      ? own.filter((group) => !group.is_default
        || group.removed_at
        || audience.some((row) => row.form_id === form.id
          && row.group_id === group.id && !row.removed_at))
      : own;
    return [...visible].sort((a, b) =>
      Number(b.is_default) - Number(a.is_default)
      || a.created_at.localeCompare(b.created_at)
      || a.name.localeCompare(b.name, 'pt-BR'));
  }
  return audience.some((row) => row.form_id === form.id)
    ? [defaultAudienceGroup(form)] : [];
}

/** Grupo de uma linha do público: o gravado, ou o padrão do
 *  formulário quando a linha é anterior à divisão. */
export function groupOfAudienceRow(
  row: FormAudienceRow,
  groups: readonly FormAudienceGroup[],
): FormAudienceGroup | null {
  const own = groups.filter((group) => group.form_id === row.form_id);
  return own.find((group) => group.id === row.group_id)
    ?? own.find((group) => group.is_default && !group.removed_at)
    ?? own[0]
    ?? null;
}

function windowState(
  form: FormSurvey, opensAt: string | null,
  closesAt: string | null, removed: boolean, now: Date,
): FormWindowState {
  if (removed) return 'retirado';
  if (form.status === 'fechado' || form.status === 'arquivado') {
    return 'encerrado';
  }
  const opens = timeOf(opensAt);
  const closes = timeOf(closesAt);
  if (closes !== null && now.getTime() >= closes) return 'encerrado';
  if (form.status !== 'aberto') return 'aguardando';
  if (opens !== null && now.getTime() < opens) return 'aguardando';
  return 'aberto';
}

/** Janela efetiva do grupo: abertura própria ou a geral,
 *  fechamento próprio ou o prazo teto, o que vier primeiro. */
export function groupWindow(
  form: FormSurvey, group: FormAudienceGroup | null,
  now: Date = new Date(),
): FormWindow {
  const opensAt = laterIso(
    group?.opens_at ?? null, form.opens_at ?? form.opened_at);
  const closesAt = earlierIso(
    group?.closes_at ?? null, form.deadline_at);
  return {
    state: windowState(
      form, opensAt, closesAt, Boolean(group?.removed_at), now),
    opens_at: opensAt,
    closes_at: closesAt,
    announce_before: Boolean(group?.announce_before),
  };
}

/** Janela da pessoa: a do grupo dela, com a prorrogação só de
 *  quem falta estendendo o fechamento até o teto geral.
 *  Retirada da pessoa ou do grupo fecha o acesso na hora. */
export function personWindow(
  form: FormSurvey, row: FormAudienceRow | null,
  group: FormAudienceGroup | null, now: Date = new Date(),
): FormWindow {
  if (!row) {
    return {
      state: 'retirado', opens_at: null, closes_at: null,
      announce_before: false,
    };
  }
  const base = groupWindow(form, group, now);
  const extended = row.extension_closes_at
    ? earlierIso(
      laterIso(base.closes_at, row.extension_closes_at),
      form.deadline_at)
    : base.closes_at;
  return {
    ...base,
    closes_at: extended,
    state: windowState(
      form, base.opens_at, extended,
      Boolean(row.removed_at || group?.removed_at), now),
  };
}

/** Janela de uma pessoa pelo id, resolvendo linha e grupo. */
export function windowForMember(
  form: FormSurvey, audience: readonly FormAudienceRow[],
  groups: readonly FormAudienceGroup[], memberId: string,
  now: Date = new Date(),
): FormWindow {
  const row = audience.find((item) =>
    item.form_id === form.id && item.member_id === memberId) ?? null;
  const group = row
    ? groupOfAudienceRow(row, audienceGroupsOf(form, groups, audience))
    : null;
  return personWindow(form, row, group, now);
}

export type FormPersonState =
  | 'respondeu' | 'falta' | 'aguardando' | 'encerrado' | 'retirado';

export const FORM_PERSON_STATE_LABEL:
  Record<FormPersonState, string> = {
    respondeu: 'Respondeu',
    falta: 'Falta responder',
    aguardando: 'Aguardando abertura',
    encerrado: 'Encerrado sem resposta',
    retirado: 'Retirado',
  };

/** Estado de uma pessoa na lista do público. Retirado depois
 *  de responder é retirado aqui e a tela declara a resposta
 *  mantida ao lado, sem apagar a marca. */
export function audiencePersonState(
  form: FormSurvey, row: FormAudienceRow,
  group: FormAudienceGroup | null, responded: boolean,
  now: Date = new Date(),
): FormPersonState {
  const window = personWindow(form, row, group, now);
  if (window.state === 'retirado') return 'retirado';
  if (responded) return 'respondeu';
  if (window.state === 'aberto') return 'falta';
  return window.state;
}

export interface FormNextMilestone {
  kind: 'abre' | 'fecha';
  group_id: string | null;
  group_name: string;
  at: string;
}

/** Próximo marco do cabeçalho: a abertura ou o fechamento de
 *  grupo mais perto no futuro, ou o prazo teto quando nenhum
 *  grupo tem marco próprio antes dele. */
export function nextFormMilestone(
  form: FormSurvey, groups: readonly FormAudienceGroup[],
  now: Date = new Date(),
): FormNextMilestone | null {
  if (form.status === 'fechado' || form.status === 'arquivado') {
    return null;
  }
  const milestones: FormNextMilestone[] = [];
  for (const group of groups) {
    if (group.form_id !== form.id || group.removed_at) continue;
    const window = groupWindow(form, group, now);
    if (window.state === 'aguardando' && window.opens_at
      && timeOf(window.opens_at) !== null
      && (timeOf(window.opens_at) as number) > now.getTime()) {
      milestones.push({
        kind: 'abre', group_id: group.id,
        group_name: group.name, at: window.opens_at,
      });
    }
    if (window.state !== 'encerrado' && window.closes_at
      && timeOf(window.closes_at) !== null
      && (timeOf(window.closes_at) as number) > now.getTime()) {
      milestones.push({
        kind: 'fecha', group_id: group.id,
        group_name: group.name, at: window.closes_at,
      });
    }
  }
  if (form.deadline_at && timeOf(form.deadline_at) !== null
    && (timeOf(form.deadline_at) as number) > now.getTime()
    && !milestones.some((item) => item.at === form.deadline_at)) {
    milestones.push({
      kind: 'fecha', group_id: null,
      group_name: 'Prazo geral', at: form.deadline_at,
    });
  }
  milestones.sort((a, b) => a.at.localeCompare(b.at)
    || a.kind.localeCompare(b.kind));
  return milestones[0] ?? null;
}

/** Conferência antes de adicionar ou mover: quem é novo, quem
 *  já está em outro grupo, quem já está no destino, quem está
 *  retirado e quem está fora do escopo, que recusa o todo. */
export interface AudienceConference {
  new_ids: string[];
  already_elsewhere_ids: string[];
  already_target_ids: string[];
  removed_ids: string[];
  outside_ids: string[];
}

export function audienceConference(
  form: Pick<FormSurvey, 'id'>,
  candidateIds: readonly string[],
  audience: readonly FormAudienceRow[],
  targetGroupId: string | null,
  outsideIds: readonly string[] = [],
): AudienceConference {
  const rows = new Map(audience
    .filter((row) => row.form_id === form.id)
    .map((row) => [row.member_id, row]));
  const outside = new Set(outsideIds);
  const conference: AudienceConference = {
    new_ids: [], already_elsewhere_ids: [],
    already_target_ids: [], removed_ids: [],
    outside_ids: [],
  };
  for (const id of [...new Set(candidateIds)]) {
    if (outside.has(id)) {
      conference.outside_ids.push(id);
      continue;
    }
    const row = rows.get(id);
    if (!row) conference.new_ids.push(id);
    else if (row.removed_at) conference.removed_ids.push(id);
    else if (targetGroupId && row.group_id === targetGroupId) {
      conference.already_target_ids.push(id);
    } else if (!targetGroupId && !row.group_id) {
      conference.already_target_ids.push(id);
    } else conference.already_elsewhere_ids.push(id);
  }
  return conference;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** P4: divisão de um formulário virando modelo, em dias
 *  relativos ao início. Abertura no início ou antes vira
 *  deslocamento zero; sem fechamento próprio, nulo herda o
 *  prazo teto da nova edição. */
export function templateGroupsFromForm(
  form: FormSurvey, groups: readonly FormAudienceGroup[],
  startIso?: string | null,
  audience: readonly FormAudienceRow[] = [],
): FormTemplateAudienceGroup[] {
  const start = timeOf(startIso ?? form.opens_at ?? form.opened_at
    ?? form.created_at) ?? Date.now();
  const offset = (iso: string | null): number | null => {
    const time = timeOf(iso);
    return time === null ? null
      : Math.max(0, Math.round((time - start) / DAY_MS));
  };
  return groups
    .filter((group) => group.form_id === form.id && !group.removed_at)
    .map((group) => ({
      name: group.name,
      origin_label: group.origin_label,
      origin: {
        ...(group.origin ?? {}),
        member_ids: audience
          .filter((row) => row.form_id === form.id
            && row.group_id === group.id && !row.removed_at)
          .map((row) => row.member_id),
      },
      open_offset_days: offset(group.opens_at) ?? 0,
      close_offset_days: offset(group.closes_at),
      announce_before: group.announce_before,
    }));
}

export interface PlannedAudienceGroup {
  name: string;
  origin_label: string;
  origin: FormAudienceOrigin | null;
  opens_at: string | null;
  closes_at: string | null;
  announce_before: boolean;
}

/** P4: divisão do modelo com a data de início da nova edição
 *  virando janela de cada grupo. Fechamento nunca antes da
 *  abertura do próprio grupo. */
export function planTemplateAudienceGroups(
  templateGroups: readonly FormTemplateAudienceGroup[],
  startIso: string,
): PlannedAudienceGroup[] {
  const start = timeOf(startIso) ?? Date.now();
  const at = (days: number | null): string | null =>
    days === null ? null
      : new Date(start + days * DAY_MS).toISOString();
  return templateGroups.map((group) => {
    const opensAt = at(group.open_offset_days ?? 0);
    let closesAt = at(group.close_offset_days);
    if (opensAt && closesAt && closesAt <= opensAt) {
      closesAt = new Date(
        (timeOf(opensAt) as number) + DAY_MS).toISOString();
    }
    return {
      name: group.name,
      origin_label: group.origin_label,
      origin: group.origin,
      opens_at: opensAt,
      closes_at: closesAt,
      announce_before: group.announce_before,
    };
  });
}

export interface FormProgress {
  /** Total do público sem retirado, pessoa contada uma vez. */
  audience: number;
  total: number;
  /** Já liberados para responder, aberto ou encerrado. */
  released: number;
  waiting: number;
  removed: number;
  responded: number;
  /** Faltantes só com a janela aberta. */
  missing: number;
  /** Respondidos sobre liberados. */
  percent: number;
  percent_total: number;
}

/** Linhas do público do formulário, pessoa uma vez. Linha
 *  repetida fica com a primeira, como a chave do servidor. */
function audienceRowsOf(
  form: Pick<FormSurvey, 'id'>, audience: readonly FormAudienceRow[],
): FormAudienceRow[] {
  const seen = new Set<string>();
  return audience.filter((row) => {
    if (row.form_id !== form.id || !row.member_id
      || seen.has(row.member_id)) return false;
    seen.add(row.member_id);
    return true;
  });
}

function audienceIds(
  form: Pick<FormSurvey, 'id'>, audience: readonly FormAudienceRow[],
): string[] {
  return audienceRowsOf(form, audience)
    .filter((row) => !row.removed_at)
    .map((row) => row.member_id);
}

function respondedIds(
  form: Pick<FormSurvey, 'id'>, marks: readonly FormMark[],
): Set<string> {
  return new Set(marks
    .filter((mark) => mark.form_id === form.id && mark.member_id)
    .map((mark) => mark.member_id));
}

/**
 * Progresso pela janela de cada pessoa: respondidos sobre
 * liberados e sobre o total sem retirado. Aguardando não é
 * faltante e retirado sai do denominador; quem respondeu e
 * depois foi retirado mantém a marca contada em responded,
 * com o percentual travado em 100. Faltante é só quem está
 * com a janela aberta e ainda não respondeu.
 */
export function formProgress(
  form: FormSurvey,
  audience: readonly FormAudienceRow[],
  marks: readonly FormMark[],
  groups: readonly FormAudienceGroup[] = [],
  now: Date = new Date(),
): FormProgress {
  const rows = audienceRowsOf(form, audience);
  const responded = respondedIds(form, marks);
  const resolvedGroups = audienceGroupsOf(form, groups, audience);
  let released = 0;
  let waiting = 0;
  let removed = 0;
  let done = 0;
  let missing = 0;
  for (const row of rows) {
    const group = groupOfAudienceRow(row, resolvedGroups);
    const window = personWindow(form, row, group, now);
    if (window.state === 'retirado') {
      removed += 1;
      if (responded.has(row.member_id)) done += 1;
      continue;
    }
    if (window.state === 'aguardando') {
      waiting += 1;
      continue;
    }
    released += 1;
    if (responded.has(row.member_id)) done += 1;
    else if (window.state === 'aberto') missing += 1;
  }
  const total = released + waiting;
  return {
    audience: total,
    total,
    released,
    waiting,
    removed,
    responded: done,
    missing,
    percent: Math.min(100, percentOf(done, released)),
    percent_total: Math.min(100, percentOf(done, total)),
  };
}

/** Progresso de um grupo só, na mesma regra do formulário. */
export function groupProgress(
  form: FormSurvey, group: FormAudienceGroup,
  audience: readonly FormAudienceRow[],
  marks: readonly FormMark[],
  groups: readonly FormAudienceGroup[] = [],
  now: Date = new Date(),
): FormProgress {
  const resolvedGroups = audienceGroupsOf(form, groups, audience);
  const own = audience.filter((row) =>
    row.form_id === form.id
    && groupOfAudienceRow(row, resolvedGroups)?.id === group.id);
  return formProgress(form, own, marks, resolvedGroups, now);
}

/** Faltantes: público sem retirado, com a janela da pessoa
 *  aberta e ainda sem resposta, na ordem do público. Quem
 *  aguarda abertura não é faltante e não recebe lembrete. */
export function missingMembers(
  form: FormSurvey,
  audience: readonly FormAudienceRow[],
  marks: readonly FormMark[],
  groups: readonly FormAudienceGroup[] = [],
  now: Date = new Date(),
): string[] {
  const responded = respondedIds(form, marks);
  const resolvedGroups = audienceGroupsOf(form, groups, audience);
  return audienceRowsOf(form, audience)
    .filter((row) => !responded.has(row.member_id)
      && personWindow(
        form, row, groupOfAudienceRow(row, resolvedGroups), now,
      ).state === 'aberto')
    .map((row) => row.member_id);
}

/** Faltantes agrupados por grupo de acesso, só grupo com
 *  faltante, na ordem dos grupos do formulário. */
export function missingByGroup(
  form: FormSurvey,
  audience: readonly FormAudienceRow[],
  marks: readonly FormMark[],
  groups: readonly FormAudienceGroup[] = [],
  now: Date = new Date(),
): { group: FormAudienceGroup; member_ids: string[] }[] {
  const missing = new Set(
    missingMembers(form, audience, marks, groups, now));
  const resolvedGroups = audienceGroupsOf(form, groups, audience);
  return resolvedGroups
    .filter((group) => !group.removed_at)
    .map((group) => ({
      group,
      member_ids: audienceRowsOf(form, audience)
        .filter((row) => missing.has(row.member_id)
          && groupOfAudienceRow(row, resolvedGroups)?.id === group.id)
        .map((row) => row.member_id),
    }))
    .filter((item) => item.member_ids.length > 0);
}

// ---------------------------------------------------------------------------
// M4: ler respostas com profundidade. Cruzamento por recorte,
// evolução no tempo, funil por seção, palavra frequente no texto
// livre e tabela com busca, filtro e ordenação. Tudo função pura
// sobre o que a tela já pode ler; na anônima, o cruzamento de
// verdade vem agregado do servidor com célula mínima, e aqui a
// mesma regra sustenta o demo sem fingir o servidor.
// ---------------------------------------------------------------------------

/** Tipos que entram no cruzamento. Grade já tem mapa de calor no
 *  resumo, matriz e ordenação têm leitura própria, texto tem
 *  palavra frequente e data e hora são lista no resumo. */
export const CROSSABLE_TYPES: FormQuestionType[] = [
  'escolha_unica', 'lista_suspensa', 'caixas_selecao', 'sim_nao',
  'aceite', 'escala', 'numero',
];

export const isCrossable = (question: FormQuestion): boolean =>
  CROSSABLE_TYPES.includes(question.type);

export interface FormCrossGroup {
  label: string;
  /** Pessoas do recorte que responderam esta pergunta. */
  total: number;
  options: { label: string; count: number; percent: number }[];
  average: number | null;
  min: number | null;
  max: number | null;
}

export interface FormCrossResult {
  anonymous: boolean;
  min_cell: number;
  /** Respostas consideradas na pergunta, antes da supressão. */
  total: number;
  groups: FormCrossGroup[];
  /** Recortes omitidos por célula mínima, só na anônima. A tela
   *  declara a omissão sem detalhar recorte pequeno. */
  suppressed_groups: number;
  suppressed_responses: number;
}

const CROSS_FIELD: Record<FormCrossDimension, keyof FormResponseRow> = {
  subsistema: 'cross_subsystem',
  nucleo: 'cross_nucleo',
  cargo: 'cross_role',
  temporada: 'cross_season',
  grupo: 'cross_group',
};

export const CROSS_MISSING_LABEL: Record<FormCrossDimension, string> = {
  subsistema: 'Sem subsistema principal registrado',
  nucleo: 'Sem núcleo de Gestão registrado',
  cargo: 'Sem cargo registrado',
  temporada: 'Sem temporada de ingresso registrada',
  grupo: 'Sem grupo de acesso registrado',
};

/** Rótulo do recorte de uma resposta: carimbo do envio quando
 *  existe, senão o rótulo que a tela resolveu do cadastro para
 *  resposta identificada antiga. Anônima antiga não tem nenhum
 *  dos dois e cai no recorte sem registro, declarado. */
export function crossLabelOf(
  response: FormResponseRow,
  dimension: FormCrossDimension,
  fallback?: string | null,
): string {
  const stamped = response[CROSS_FIELD[dimension]];
  if (typeof stamped === 'string' && stamped.trim()) return stamped;
  if (fallback && fallback.trim()) return fallback;
  return CROSS_MISSING_LABEL[dimension];
}

/**
 * Cruzamento de uma pergunta por recorte. Identificada mostra
 * todo recorte; anônima só recorte com célula mínima de
 * respostas na pergunta, e o omitido é contado sem detalhe.
 * Porcentagem é sobre quem respondeu a pergunta no recorte; nas
 * caixas a soma pode passar de 100, como no resumo.
 */
export function crossTabQuestion(
  question: FormQuestion,
  entries: readonly { group: string; answers: FormAnswers }[],
  anonymous: boolean,
): FormCrossResult {
  const byGroup = new Map<string, FormAnswers[]>();
  let total = 0;
  for (const entry of entries) {
    if (isEmptyAnswer(entry.answers[question.key])) continue;
    total += 1;
    const list = byGroup.get(entry.group) ?? [];
    list.push(entry.answers);
    byGroup.set(entry.group, list);
  }
  const groups: FormCrossGroup[] = [];
  let suppressedGroups = 0;
  let suppressedResponses = 0;
  for (const [label, answersList] of byGroup) {
    const summary = summarizeQuestion(question, answersList);
    if (anonymous && summary.total < ANON_MIN_CELL) {
      suppressedGroups += 1;
      suppressedResponses += summary.total;
      continue;
    }
    groups.push({
      label,
      total: summary.total,
      options: summary.options ?? [],
      average: summary.average ?? null,
      min: summary.min ?? null,
      max: summary.max ?? null,
    });
  }
  groups.sort((a, b) => b.total - a.total
    || a.label.localeCompare(b.label, 'pt-BR'));
  return {
    anonymous,
    min_cell: ANON_MIN_CELL,
    total,
    groups,
    suppressed_groups: suppressedGroups,
    suppressed_responses: suppressedResponses,
  };
}

export interface FormEvolutionDay {
  /** Dia em America/Bahia, AAAA-MM-DD. */
  day: string;
  count: number;
  cumulative: number;
}

const bahiaDay = (iso: string): string | null => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bahia', year: 'numeric', month: '2-digit',
    day: '2-digit',
  }).format(date);
};

/** Evolução dos envios por dia, com acumulado. A tela alimenta
 *  com a marca de já respondeu, que vale para identificada e
 *  anônima sem ligar conteúdo a pessoa; editar a resposta move a
 *  marca para o último envio, declarado na tela. */
export function responseEvolution(
  dates: readonly string[],
): FormEvolutionDay[] {
  const byDay = new Map<string, number>();
  for (const iso of dates) {
    const day = bahiaDay(iso);
    if (!day) continue;
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
  }
  let cumulative = 0;
  return [...byDay.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([day, count]) => {
      cumulative += count;
      return { day, count, cumulative };
    });
}

/** Seções em que a pessoa já deu alguma resposta, na ordem do
 *  formulário. A chave vazia é o trecho inicial, antes da
 *  primeira seção. É o gatilho do evento mínimo de funil: só a
 *  chave da seção viaja, nunca o conteúdo respondido. */
export function sectionsReached(
  questions: FormQuestion[], answers: FormAnswers,
): string[] {
  const reached: string[] = [];
  for (const segment of formSegments(questions)) {
    const answered = segment.questions.some((question) =>
      isAnswerable(question)
      && !isEmptyAnswer(answers[question.key]));
    if (answered) reached.push(segment.sectionKey ?? '');
  }
  return reached;
}

export interface FormFunnelSection {
  key: string;
  label: string;
  /** Pessoas que chegaram a responder algo na seção. */
  reached: number;
  /** Chegaram aqui, não avançaram e não enviaram. */
  stopped: number;
}

export interface FormFunnel {
  audience: number;
  opened: number;
  submitted: number;
  sections: FormFunnelSection[];
}

/**
 * Funil por seção a partir dos eventos mínimos, sem expor
 * resposta de quem não enviou: só contagem de pessoas por trecho.
 * Quem enviou conta como tendo atravessado os trechos do caminho
 * só quando há evento; envio anterior à M4, sem evento, aparece
 * em submitted e a tela declara que o funil conta da M4 em
 * diante. Parou é quem alcançou o trecho, não alcançou trecho
 * posterior e não enviou.
 */
export function formFunnel(
  questions: FormQuestion[],
  audienceIdsList: readonly string[],
  events: readonly FormProgressEvent[],
  submittedIds: readonly string[],
): FormFunnel {
  const segments = formSegments(questions);
  const sectionLabel = new Map(
    activeQuestions(questions)
      .filter((q) => q.type === 'secao')
      .map((q) => [q.key, q.label]));
  const keys = segments.map((s) => s.sectionKey ?? '');
  const reachedBy = new Map<string, Set<string>>(
    keys.map((key) => [key, new Set<string>()]));
  const opened = new Set<string>();
  for (const event of events) {
    if (event.section_key === '') opened.add(event.member_id);
    reachedBy.get(event.section_key)?.add(event.member_id);
  }
  const submitted = new Set(submittedIds);
  const sections = keys.map((key, index) => {
    const reached = reachedBy.get(key) ?? new Set<string>();
    const later = new Set<string>();
    for (const laterKey of keys.slice(index + 1)) {
      for (const memberId of reachedBy.get(laterKey) ?? []) {
        later.add(memberId);
      }
    }
    const stopped = [...reached].filter(
      (memberId) => !later.has(memberId)
        && !submitted.has(memberId)).length;
    return {
      key,
      label: key === '' ? 'Início' : sectionLabel.get(key) ?? key,
      reached: reached.size,
      stopped,
    };
  });
  return {
    audience: new Set(audienceIdsList).size,
    opened: opened.size,
    submitted: submitted.size,
    sections,
  };
}

const WORD_STOPWORDS = new Set([
  'a', 'ao', 'aos', 'as', 'com', 'como', 'da', 'das', 'de', 'do',
  'dos', 'e', 'ela', 'ele', 'em', 'era', 'essa', 'esse', 'esta',
  'este', 'eu', 'foi', 'foram', 'ha', 'isso', 'ja', 'lhe', 'mais',
  'mas', 'me', 'mesmo', 'meu', 'minha', 'muito', 'na', 'nao', 'nas',
  'no', 'nos', 'o', 'os', 'ou', 'para', 'pela', 'pelo', 'por',
  'pra', 'que', 'se', 'sem', 'ser', 'seu', 'sua', 'tambem', 'te',
  'tem', 'ter', 'um', 'uma', 'umas', 'uns', 'voce',
]);

const normalizeWord = (word: string): string => word
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Palavra frequente do texto livre como apoio de leitura:
 * contagem de palavra, declarada como contagem e não como
 * interpretação. Acento e caixa não separam a mesma palavra, e
 * palavra de ligação comum fica fora.
 */
export function frequentWords(
  texts: readonly string[], limit = 12,
): { word: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const text of texts) {
    for (const raw of text.split(/[^\p{L}\p{N}]+/u)) {
      if (!raw) continue;
      const word = normalizeWord(raw);
      if (word.length < 3 || WORD_STOPWORDS.has(word)) continue;
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([word, count]) => ({ word, count }))
    .filter((item) => item.count >= 2)
    .sort((a, b) => b.count - a.count
      || a.word.localeCompare(b.word, 'pt-BR'))
    .slice(0, limit);
}

export interface FormTableRow {
  id: string;
  /** Nome de quem respondeu; vazio na anônima. */
  name: string;
  submittedAt: string;
  /** Texto exibido por chave de pergunta. */
  cells: Record<string, string>;
}

const normalizeSearch = (value: string): string => value
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().trim();

/** Busca e filtro da tabela de respostas: busca em nome e em
 *  qualquer célula, filtro por valor exato de uma pergunta. O
 *  recorte é o que a exportação do recorte leva, declarado. */
export function filterTableRows(
  rows: readonly FormTableRow[],
  query: string,
  filterKey: string,
  filterValue: string,
): FormTableRow[] {
  const needle = normalizeSearch(query);
  return rows.filter((row) => {
    if (filterKey && filterValue
      && (row.cells[filterKey] ?? '') !== filterValue) return false;
    if (!needle) return true;
    const haystack = normalizeSearch(
      [row.name, ...Object.values(row.cells)].join(' '));
    return haystack.includes(needle);
  });
}

/** Ordenação da tabela por pessoa, envio ou pergunta. Número
 *  ordena como número quando as duas células são número. */
export function sortTableRows(
  rows: readonly FormTableRow[],
  sortKey: string,
  direction: 'asc' | 'desc',
): FormTableRow[] {
  const factor = direction === 'desc' ? -1 : 1;
  const valueOf = (row: FormTableRow): string =>
    sortKey === 'pessoa' ? row.name
      : sortKey === 'enviado' ? row.submittedAt
        : row.cells[sortKey] ?? '';
  return [...rows].sort((a, b) => {
    const left = valueOf(a);
    const right = valueOf(b);
    const leftNumber = Number(left.replace(',', '.'));
    const rightNumber = Number(right.replace(',', '.'));
    if (left !== '' && right !== ''
      && !Number.isNaN(leftNumber) && !Number.isNaN(rightNumber)) {
      return (leftNumber - rightNumber) * factor;
    }
    return left.localeCompare(right, 'pt-BR') * factor;
  });
}

// ---------------------------------------------------------------------------
// M3: resposta virando ação. Tudo aqui é proposta: função pura que
// monta o mapa de calor com recorte, a contagem de tamanhos, o
// ponto mais fraco, a lista de presença da vaga e a comparação
// entre edições. Nada cria evento, compra ou tarefa sozinho: a
// criação pede confirmação de pessoa na tela e permissão do
// módulo destino no servidor. Pesquisa anônima só gera ação
// agregada, com o mínimo de respostas do resumo anônimo, sem
// convite nominal e sem nome de quem falta.
// ---------------------------------------------------------------------------

export interface GridHeatmap {
  /** Respostas da grade no recorte, antes da supressão. */
  total: number;
  rows: string[];
  columns: string[];
  cells: { row: string; column: string; count: number;
    percent: number }[];
  /** Célula de maior concentração, ou nula sem resposta. */
  best: { row: string; column: string; count: number;
    percent: number } | null;
  /** Recorte anônimo abaixo da célula mínima: contagem da
   *  célula omitida, só o tamanho do recorte é declarado. */
  suppressed: boolean;
}

/**
 * Mapa de calor da grade de disponibilidade, com recorte por
 * subsistema principal quando pedido. A entrada traz o rótulo do
 * subsistema de cada resposta (carimbo do envio ou cadastro, na
 * identificada; só carimbo, na anônima). Recorte anônimo com
 * menos que a célula mínima não detalha célula, para o recorte
 * não identificar ninguém. Sem recorte, vale o mínimo do resumo
 * anônimo, que a tela já impõe antes de abrir a leitura.
 */
export function availabilityHeatmap(
  question: FormQuestion,
  entries: readonly { answers: FormAnswers;
    subsystem?: string | null }[],
  options: { subsystem?: string | null; anonymous?: boolean } = {},
): GridHeatmap {
  const subsystem = options.subsystem?.trim() || null;
  const scoped = subsystem
    ? entries.filter((entry) => entry.subsystem === subsystem)
    : entries;
  const summary = summarizeQuestion(question,
    scoped.map((entry) => entry.answers));
  const grid = summary.grid ?? { rows: [], columns: [], cells: [] };
  const suppressed = Boolean(options.anonymous && subsystem
    && summary.total < ANON_MIN_CELL);
  const cells = suppressed
    ? grid.cells.map((cell) => ({ ...cell, count: 0, percent: 0 }))
    : grid.cells;
  const best = suppressed ? null
    : [...cells].sort((a, b) => b.count - a.count)[0] ?? null;
  return {
    total: summary.total,
    rows: grid.rows,
    columns: grid.columns,
    cells,
    best: best && best.count > 0 ? best : null,
    suppressed,
  };
}

/** Quem marcou uma célula da grade, na ordem das respostas. Só
 *  formulário identificado tem nome aqui: resposta anônima não
 *  tem vínculo e nunca entra em convite nominal. */
export function gridCellRespondents(
  question: FormQuestion,
  responses: readonly FormResponseRow[],
  row: string,
  column: string,
): string[] {
  const ids: string[] = [];
  for (const response of responses) {
    if (!response.member_id) continue;
    const value = response.answers[question.key];
    if (!value || typeof value !== 'object'
      || Array.isArray(value)) continue;
    const picked = (value as Record<string, string[]>)[row] ?? [];
    if (picked.includes(column) && !ids.includes(response.member_id)) {
      ids.push(response.member_id);
    }
  }
  return ids;
}

/** Contagem por opção de uma pergunta de escolha, para a lista
 *  de compra em rascunho: tamanho, uniforme e afins. Outro entra
 *  agrupado, como no resumo. Quantidade proposta é a contagem;
 *  quem confirma revisa antes de gravar. */
export function choiceCounts(
  question: FormQuestion,
  responses: readonly (FormResponseRow | FormAnswers)[],
): { label: string; count: number; percent: number }[] {
  return summarizeQuestion(question, responses).options ?? [];
}

export interface WeakestPoint {
  question_key: string;
  question_label: string;
  /** Item da matriz de escala, quando o ponto fraco é um item. */
  item_label: string | null;
  average: number;
  total: number;
  scale_min: number;
  scale_max: number;
}

/**
 * Ponto mais fraco do resumo: menor média normalizada entre as
 * perguntas de escala e os itens das matrizes de escala, para
 * virar tarefa proposta. Empate fica com a maior amostra e,
 * depois, com a ordem do formulário. Sem escala respondida, não
 * há ponto fraco e nada é proposto.
 */
export function weakestPoint(
  questions: readonly FormQuestion[],
  responses: readonly (FormResponseRow | FormAnswers)[],
): WeakestPoint | null {
  let weakest: (WeakestPoint & { normalized: number }) | null = null;
  const consider = (candidate: WeakestPoint) => {
    const span = candidate.scale_max - candidate.scale_min;
    if (span <= 0 || candidate.total === 0) return;
    const normalized = (candidate.average - candidate.scale_min)
      / span;
    if (!weakest || normalized < weakest.normalized
      || (normalized === weakest.normalized
        && candidate.total > weakest.total)) {
      weakest = { ...candidate, normalized };
    }
  };
  for (const question of activeQuestions([...questions])) {
    if (question.type === 'escala') {
      const summary = summarizeQuestion(question, responses);
      if (summary.average !== null && summary.average !== undefined) {
        consider({
          question_key: question.key,
          question_label: question.label,
          item_label: null,
          average: summary.average,
          total: summary.total,
          scale_min: scaleMin(question),
          scale_max: scaleMax(question),
        });
      }
    } else if (question.type === 'matriz_escala') {
      const summary = summarizeQuestion(question, responses);
      for (const row of summary.matrix_rows ?? []) {
        if (row.average === null) continue;
        consider({
          question_key: question.key,
          question_label: question.label,
          item_label: row.label,
          average: row.average,
          total: row.total,
          scale_min: scaleMin(question),
          scale_max: scaleMax(question),
        });
      }
    }
  }
  if (!weakest) return null;
  const found: WeakestPoint & { normalized: number } = weakest;
  return {
    question_key: found.question_key,
    question_label: found.question_label,
    item_label: found.item_label,
    average: found.average,
    total: found.total,
    scale_min: found.scale_min,
    scale_max: found.scale_max,
  };
}

/** Presença de uma opção com vaga: confirmadas e espera na
 *  ordem de chegada, direto das vagas da M2. É a mesma lista que
 *  alimenta o evento do calendário, sem segunda lista. */
export function presenceList(
  claims: readonly FormSlotClaim[],
  formId: string,
  questionKey: string,
  optionValue: string,
): { confirmed: string[]; waiting: string[] } {
  const own = claims
    .filter((claim) => claim.form_id === formId
      && claim.question_key === questionKey
      && claim.option_value === optionValue)
    .sort(claimOrder);
  return {
    confirmed: own.filter((c) => c.status === 'confirmada')
      .map((c) => c.member_id),
    waiting: own.filter((c) => c.status === 'espera')
      .map((c) => c.member_id),
  };
}

export interface EditionComparisonRow {
  key: string;
  label: string;
  type: FormQuestionType;
  /** Amostra de cada edição nesta pergunta, declarada. */
  current_total: number;
  previous_total: number;
  current_average: number | null;
  previous_average: number | null;
  /** Variação da média, edição atual menos a anterior. */
  average_delta: number | null;
  /** Distribuição lado a lado: opção ou item da matriz, com
   *  contagem, porcentagem e variação em pontos percentuais. Na
   *  matriz, count é a amostra do item e percent não se aplica,
   *  então a variação vai em average_delta de cada item. */
  options: {
    label: string;
    current_count: number;
    previous_count: number;
    current_percent: number;
    previous_percent: number;
    delta_pp: number;
    current_average: number | null;
    previous_average: number | null;
    average_delta: number | null;
  }[];
}

/**
 * Compara duas edições do mesmo modelo, pergunta a pergunta pela
 * chave: média e distribuição lado a lado, variação declarada e
 * tamanho de cada amostra. Pergunta que só existe numa edição
 * aparece com a outra amostra zerada, sem inventar resposta.
 * Quem chama garante o mínimo da anônima nas duas edições.
 */
export function compareEditions(
  currentQuestions: readonly FormQuestion[],
  currentResponses: readonly (FormResponseRow | FormAnswers)[],
  previousQuestions: readonly FormQuestion[],
  previousResponses: readonly (FormResponseRow | FormAnswers)[],
): EditionComparisonRow[] {
  const previousByKey = new Map(previousQuestions
    .map((question) => [question.key, question]));
  const seen = new Set<string>();
  const rows: EditionComparisonRow[] = [];
  const ordered = [
    ...currentQuestions,
    ...previousQuestions.filter((q) => !currentQuestions
      .some((item) => item.key === q.key)),
  ];
  for (const question of ordered) {
    if (!isAnswerable(question) || seen.has(question.key)) continue;
    seen.add(question.key);
    const previousQuestion = previousByKey.get(question.key);
    const current = summarizeQuestion(question, currentResponses);
    const previous = previousQuestion
      ? summarizeQuestion(previousQuestion, previousResponses)
      : { total: 0 } as FormQuestionSummary;
    const delta = (a: number | null | undefined,
      b: number | null | undefined): number | null =>
      a === null || a === undefined || b === null || b === undefined
        ? null : round2(a - b);
    const labels = [...new Set([
      ...(current.options ?? []).map((option) => option.label),
      ...(previous.options ?? []).map((option) => option.label),
      ...(current.matrix_rows ?? []).map((row) => row.label),
      ...(previous.matrix_rows ?? []).map((row) => row.label),
    ])];
    rows.push({
      key: question.key,
      label: question.label,
      type: question.type,
      current_total: current.total,
      previous_total: previous.total,
      current_average: current.average ?? null,
      previous_average: previous.average ?? null,
      average_delta: delta(current.average, previous.average),
      options: labels.map((label) => {
        const cur = (current.options ?? [])
          .find((option) => option.label === label);
        const prev = (previous.options ?? [])
          .find((option) => option.label === label);
        const curRow = (current.matrix_rows ?? [])
          .find((row) => row.label === label);
        const prevRow = (previous.matrix_rows ?? [])
          .find((row) => row.label === label);
        return {
          label,
          current_count: cur?.count ?? curRow?.total ?? 0,
          previous_count: prev?.count ?? prevRow?.total ?? 0,
          current_percent: cur?.percent ?? 0,
          previous_percent: prev?.percent ?? 0,
          delta_pp: (cur?.percent ?? 0) - (prev?.percent ?? 0),
          current_average: curRow?.average ?? null,
          previous_average: prevRow?.average ?? null,
          average_delta: delta(curRow?.average, prevRow?.average),
        };
      }),
    });
  }
  return rows;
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
 * Formulários com a janela da pessoa aberta, ainda sem
 * resposta dela, fechando para ela em até 3 dias. Quem
 * aguarda abertura, foi retirado ou já encerrou para o grupo
 * não entra: Precisa de você lê a janela da pessoa, não o
 * prazo geral.
 */
export function dueSoonFormIds(
  forms: readonly FormSurvey[],
  audience: readonly FormAudienceRow[],
  marks: readonly FormMark[],
  userId: string,
  now: Date = new Date(),
  groups: readonly FormAudienceGroup[] = [],
): string[] {
  const limit = now.getTime() + 3 * DAY_MS;
  return forms.filter((form) => {
    if (respondedIds(form, marks).has(userId)) return false;
    const window = windowForMember(form, audience, groups, userId, now);
    if (window.state !== 'aberto' || !window.closes_at) return false;
    const closes = timeOf(window.closes_at);
    return closes !== null && closes <= limit;
  }).map((form) => form.id);
}

/** Contagem da faixa Precisa de você do Início. */
export function dueSoonForms(
  forms: readonly FormSurvey[],
  audience: readonly FormAudienceRow[],
  marks: readonly FormMark[],
  userId: string,
  now: Date = new Date(),
  groups: readonly FormAudienceGroup[] = [],
): number {
  return dueSoonFormIds(forms, audience, marks, userId, now, groups)
    .length;
}

/** Retenção declarada em linguagem curta, como nas assinaturas. */
export function retentionLabelForm(days?: number | null): string {
  return retentionLabel(days);
}

// ---------------------------------------------------------------------------
// Pergunta nova do editor, colar opções, importar pergunta e os
// modelos de partida.
// ---------------------------------------------------------------------------

let questionCounter = 0;

/** Pergunta nova com id e chave únicos, pronta para o editor. */
export function newQuestion(type: FormQuestionType): FormQuestion {
  questionCounter += 1;
  const unique = `${Date.now().toString(36)}${questionCounter.toString(36)}`
    + Math.random().toString(36).slice(2, 6);
  const label = type === 'secao' ? 'Nova seção'
    : type === 'texto_apoio' ? 'Texto de apoio'
      : type === 'imagem' ? '' : 'Nova pergunta';
  const question: FormQuestion = {
    id: `pergunta-${unique}`,
    key: `pergunta_${unique}`.slice(0, 40),
    label,
    type,
    required: false,
  };
  if (CHOICE_TYPES.includes(type) || type === 'ordenacao') {
    question.options = ['Opção 1', 'Opção 2'];
  }
  if (type === 'escala' || type === 'matriz_escala') {
    question.scale_min = 1;
    question.scale_max = 5;
  }
  if (type === 'numero') {
    question.min = null;
    question.max = null;
    question.number_kind = 'decimal';
  }
  if (type === 'grade') {
    question.rows = ['Segunda', 'Terça', 'Quarta', 'Quinta',
      'Sexta', 'Sábado', 'Domingo'];
    question.columns = ['Manhã', 'Tarde', 'Noite'];
  }
  if (type === 'matriz_escala') {
    question.rows = ['Item 1', 'Item 2'];
  }
  return question;
}

/** Colar opções uma por linha: apara espaço, tira marcador de
 *  lista simples e repetida, preservando a ordem colada. */
export function parsePastedOptions(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const item = line.trim().replace(/^[-*•]\s+/, '').trim();
    if (!item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

/** Cópia de pergunta importada de modelo ou formulário meu: id e
 *  chave novos, sem arquivamento nem acréscimo herdados. O editor
 *  marca acréscimo quando o formulário já está aberto. */
export function copyQuestionForImport(
  question: FormQuestion,
): FormQuestion {
  const fresh = newQuestion(question.type);
  return {
    ...question,
    id: fresh.id,
    key: fresh.key,
    options: question.options ? [...question.options] : undefined,
    rows: question.rows ? [...question.rows] : undefined,
    columns: question.columns ? [...question.columns] : undefined,
    archived: false,
    added_after_open: false,
    // Caminho aponta para seção da origem, que não vem junto:
    // a cópia nasce sem regra e quem edita refaz o caminho aqui.
    branch_rules: [],
    slot_limits: question.slot_limits
      ? { ...question.slot_limits } : {},
  };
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
 * Seis modelos de partida em rascunho, sem dado inventado:
 * disponibilidade em grade de dias e turnos, prioridade do
 * semestre em ordenação, tamanho de camisa e uniforme, avaliação
 * de treinamento, feedback de competição e conferência de
 * treinamento. Pesquisa de clima não
 * entra, porque encosta no NAAB e pede decisão própria. Resumo
 * liberado nasce desligado nos seis.
 */
export function starterFormTemplates(): FormTemplate[] {
  const now = new Date().toISOString();
  const base = {
    status: 'rascunho' as FormTemplateStatus,
    release_summary: false,
    confirmation_message: '',
    remind_3d: false,
    remind_1d: false,
    quiz_mode: false,
    quiz_release: 'apos_fechamento' as FormQuizRelease,
    quiz_shuffle_options: false,
    audience_groups: [] as FormTemplateAudienceGroup[],
    created_by: null,
    created_at: now,
    updated_at: now,
  };
  return [
    {
      ...base,
      id: 'modelo-partida-disponibilidade',
      title: 'Disponibilidade de horários',
      description: `${REVISAR} Grade de dias e turnos livres para `
        + 'montar escala de oficina, reunião e treinamento. Ajuste '
        + 'linhas e colunas da grade ao uso da temporada.',
      anonymous: false,
      allow_edit: true,
      retention_days: 180,
      questions: [
        starterQuestion('disponibilidade',
          'Em quais dias e turnos você costuma estar livre?',
          'grade', {
            rows: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta',
              'Sábado', 'Domingo'],
            columns: ['Manhã', 'Tarde', 'Noite'],
            help: 'Marque cada combinação de dia e turno em que '
              + 'você consegue participar.',
          }),
        starterQuestion('horas_semana',
          'Quantas horas por semana você consegue dedicar à equipe?',
          'numero', { min: 0, max: 80, number_kind: 'inteiro' }),
        starterQuestion('observacoes', 'Observações sobre a sua agenda',
          'texto_longo', { required: false, max_chars: 500 }),
      ],
    },
    {
      ...base,
      id: 'modelo-partida-prioridade-semestre',
      title: 'Prioridade do semestre',
      description: `${REVISAR} Ordenação das frentes do semestre `
        + 'para a gestão decidir com a posição média de cada uma. '
        + 'Troque as opções pelas frentes reais antes de ativar.',
      anonymous: false,
      allow_edit: true,
      retention_days: 365,
      questions: [
        starterQuestion('prioridades',
          'Ordene as frentes da mais importante para a menos '
            + 'importante neste semestre', 'ordenacao', {
            options: ['Protótipo e oficina', 'Treinamento da equipe',
              'Patrocínio e recursos', 'Competição e logística',
              'Gestão e processos'],
          }),
        starterQuestion('justificativa',
          'Por que a primeira colocada vem antes das outras?',
          'texto_longo', { required: false, max_chars: 500 }),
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
    {
      ...base,
      id: 'modelo-partida-conferencia-treinamento',
      title: 'Conferência de treinamento',
      description: `${REVISAR} Modo conferência identificado, `
        + 'para conferir entendimento depois de treinamento de '
        + 'oficina, regulamento ou segurança. Troque as perguntas '
        + 'pelas do treinamento real e confira o gabarito antes '
        + 'de ativar. Resultado depois do fechamento, sem nota '
        + 'oficial e sem ranking.',
      anonymous: false,
      allow_edit: false,
      retention_days: 730,
      quiz_mode: true,
      quiz_release: 'apos_fechamento',
      quiz_shuffle_options: true,
      questions: [
        starterQuestion('conferencia_seguranca',
          'Antes de ligar uma máquina da oficina, o que vem primeiro?',
          'escolha_unica', {
            options: [
              'Conferir proteção, área livre e EPI',
              'Ligar para aquecer enquanto se prepara',
              'Pedir para outra pessoa segurar a peça',
            ],
          }),
        starterQuestion('conferencia_registro',
          'Onde fica registrado o que foi feito na oficina?',
          'lista_suspensa', {
            options: [
              'No registro da atividade da equipe',
              'Na memória de quem fez',
              'Em conversa solta depois',
            ],
          }),
        starterQuestion('conferencia_duvida',
          'O que você faz ao encontrar uma situação que não sabe '
            + 'resolver na oficina?',
          'texto_curto', {
            help: 'Resposta curta, com as suas palavras.',
          }),
      ],
    },
  ];
}

/** M5: gabarito do modelo de partida de conferência, para o
 *  demo e para a semente do servidor nascerem iguais. A tela do
 *  servidor lê o gabarito pela RPC de quem edita, nunca daqui. */
export function starterQuizKeys(): FormQuizKey[] {
  return [
    {
      form_id: null,
      template_id: 'modelo-partida-conferencia-treinamento',
      question_key: 'conferencia_seguranca',
      answer: 'Conferir proteção, área livre e EPI',
      points: 1,
      explanation: 'Proteção, área livre e EPI vêm antes de '
        + 'ligar qualquer máquina.',
    },
    {
      form_id: null,
      template_id: 'modelo-partida-conferencia-treinamento',
      question_key: 'conferencia_registro',
      answer: 'No registro da atividade da equipe',
      points: 1,
      explanation: 'O registro da atividade é a memória da '
        + 'equipe sobre o que foi feito.',
    },
    {
      form_id: null,
      template_id: 'modelo-partida-conferencia-treinamento',
      question_key: 'conferencia_duvida',
      answer: ['parar e pedir ajuda', 'pedir ajuda',
        'chamar o responsável', 'parar e chamar ajuda'],
      points: 1,
      explanation: 'Na dúvida, pare e peça ajuda antes de '
        + 'continuar.',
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
      id: 'demo-aberto-grade', key: 'disponibilidade_oficina',
      label: 'Em quais dias e turnos você consegue ir à oficina?',
      type: 'grade', required: true,
      rows: ['Segunda', 'Quarta', 'Sexta', 'Sábado'],
      columns: ['Manhã', 'Tarde', 'Noite'],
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
    opens_at: null,
    opened_at: iso(-2),
    confirmation_message: '[DEMO] Obrigado por responder. '
      + 'A escala sai depois do fechamento.',
    remind_3d: true,
    remind_1d: true,
    quiz_mode: false,
    quiz_release: 'apos_fechamento',
    quiz_shuffle_options: false,
    quiz_released_at: null,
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
  // P1 a P4 no demo: meu formulário dividido em Liderança já
  // aberta e Restante da equipe aguardando janela futura com
  // anúncio, tudo sintético e marcado. Quem respondeu está só
  // na Liderança, para a janela futura ficar coerente.
  const leadershipIds = audienceIdsList.slice(
    0, Math.max(1, Math.ceil(audienceIdsList.length / 2)));
  const restIds = audienceIdsList.slice(leadershipIds.length);
  const mineForm: FormSurvey = {
    id: 'demo-formulario-meu',
    title: '[DEMO] Tamanhos de camisa da temporada',
    description: '[DEMO] Formulário sintético de demonstração com '
      + 'grupos de acesso, respostas, resumo e faltantes para '
      + 'acompanhar.',
    status: 'aberto',
    questions: mineQuestions,
    anonymous: false,
    allow_edit: true,
    release_summary: false,
    retention_days: 365,
    responsible_id: currentUserId,
    created_by: currentUserId,
    template_id: 'demo-modelo-camisa',
    deadline_at: iso(7),
    opens_at: null,
    opened_at: iso(-4),
    confirmation_message: '',
    remind_3d: false,
    remind_1d: true,
    quiz_mode: false,
    quiz_release: 'apos_fechamento',
    quiz_shuffle_options: false,
    quiz_released_at: null,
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
    confirmation_message: '',
    remind_3d: false,
    remind_1d: true,
    quiz_mode: false,
    quiz_release: 'apos_fechamento',
    quiz_shuffle_options: false,
    audience_groups: [
      {
        name: '[DEMO] Liderança',
        origin_label: '[DEMO] Liderança sintética',
        origin: { kind: 'pessoas', refs: [], member_ids: leadershipIds },
        open_offset_days: 0,
        close_offset_days: 6,
        announce_before: false,
      },
      {
        name: '[DEMO] Restante da equipe',
        origin_label: '[DEMO] Restante sintético',
        origin: { kind: 'pessoas', refs: [], member_ids: restIds },
        open_offset_days: 7,
        close_offset_days: 11,
        announce_before: true,
      },
    ],
    created_by: currentUserId,
    created_at: iso(-10),
    updated_at: iso(-10),
  };

  const demoGroup = (
    id: string, formId: string, name: string,
    extra: Partial<FormAudienceGroup> = {},
  ): FormAudienceGroup => ({
    id, form_id: formId, name,
    origin_label: '[DEMO] Público sintético de demonstração',
    origin: { kind: 'pessoas', refs: [], member_ids: [] },
    opens_at: null, closes_at: null, announce_before: false,
    is_default: false, opened_notified_at: null,
    created_by: currentUserId, created_at: iso(-4),
    updated_at: iso(-4), removed_at: null, removed_by: null,
    removed_reason: null, ...extra,
  });
  const audienceGroups: FormAudienceGroup[] = [
    demoGroup('demo-grupo-aberto-geral', openForm.id,
      '[DEMO] Público geral', { is_default: true }),
    demoGroup('demo-grupo-lideranca', mineForm.id,
      '[DEMO] Liderança', {
        origin_label: '[DEMO] Liderança sintética',
        origin: { kind: 'pessoas', refs: [], member_ids: leadershipIds },
        opens_at: iso(-4), closes_at: iso(2),
        opened_notified_at: iso(-4),
      }),
    demoGroup('demo-grupo-restante', mineForm.id,
      '[DEMO] Restante da equipe', {
        origin_label: '[DEMO] Restante sintético',
        origin: { kind: 'pessoas', refs: [], member_ids: restIds },
        opens_at: iso(3), closes_at: iso(7),
        announce_before: true,
      }),
  ];
  const removedDemoId = restIds.length >= 2
    ? restIds[restIds.length - 1] : null;
  const audience: FormAudienceRow[] = [
    ...audienceIdsList.map((memberId) => ({
      form_id: openForm.id,
      member_id: memberId,
      added_reason: '[DEMO] Público sintético de demonstração',
      last_reminded_on: null,
      created_at: openForm.created_at,
      group_id: 'demo-grupo-aberto-geral',
      origin_label: '[DEMO] Público sintético de demonstração',
    })),
    ...audienceIdsList.map((memberId) => {
      const leadership = leadershipIds.includes(memberId);
      const removed = memberId === removedDemoId;
      return {
        form_id: mineForm.id,
        member_id: memberId,
        added_reason: '[DEMO] Público sintético de demonstração',
        last_reminded_on: null,
        created_at: mineForm.created_at,
        group_id: leadership
          ? 'demo-grupo-lideranca' : 'demo-grupo-restante',
        origin_label: leadership
          ? '[DEMO] Liderança sintética'
          : '[DEMO] Restante sintético',
        removed_at: removed ? iso(-1) : null,
        removed_by: removed ? currentUserId : null,
        removed_reason: removed
          ? '[DEMO] Retirada sintética de demonstração' : null,
      };
    }),
  ];

  const demoAnswers: FormAnswers[] = [
    { tamanho_camisa: 'M', satisfacao_uniforme: 4 },
    { tamanho_camisa: 'G', satisfacao_uniforme: 5 },
    { tamanho_camisa: 'M', satisfacao_uniforme: 3 },
    { tamanho_camisa: 'P', satisfacao_uniforme: 4 },
    { tamanho_camisa: 'GG', satisfacao_uniforme: 2 },
    { tamanho_camisa: 'G', satisfacao_uniforme: 5 },
  ];
  const responders = leadershipIds.length > 1
    ? leadershipIds.slice(0, leadershipIds.length - 1)
    : leadershipIds;
  const responses: FormResponseRow[] = responders.map((memberId, index) => ({
    id: `demo-resposta-${index + 1}`,
    form_id: mineForm.id,
    member_id: memberId,
    answers: demoAnswers[index % demoAnswers.length],
    submitted_at: iso(-1),
    updated_at: iso(-1),
    cross_group: '[DEMO] Liderança',
  }));
  const marks: FormMark[] = responders.map((memberId) => ({
    form_id: mineForm.id,
    member_id: memberId,
    responded_at: iso(-1),
  }));
  const drafts: FormDraft[] = [{
    form_id: openForm.id,
    member_id: currentUserId,
    answers: {
      disponibilidade_oficina: { Quarta: ['Tarde'] },
      turno_preferido: 'Tarde',
    },
    updated_at: iso(0),
  }];

  // Funil sintético do demo: quem respondeu abriu e chegou ao
  // trecho inicial; uma pessoa do público abriu e parou, sem
  // conteúdo nenhum no evento.
  const progressEvents: FormProgressEvent[] = [
    ...responders.flatMap((memberId) => [
      {
        form_id: mineForm.id, member_id: memberId, section_key: '',
        created_at: iso(-1),
      },
    ]),
    ...(leadershipIds.length > responders.length
      ? [{
        form_id: mineForm.id,
        member_id: leadershipIds[leadershipIds.length - 1],
        section_key: '',
        created_at: iso(0),
      }]
      : []),
  ];

  // M3 no demo, tudo sintético e marcado: edição anterior do
  // mesmo modelo para comparar, respostas de grade para o mapa
  // de calor e presença com vaga para alimentar evento. Nada
  // disso é dado real nem vira ação sozinho.
  const previousForm: FormSurvey = {
    ...mineForm,
    id: 'demo-formulario-anterior',
    title: '[DEMO] Tamanhos de camisa da temporada anterior',
    description: '[DEMO] Edição anterior sintética do mesmo '
      + 'modelo, para comparar média, distribuição e amostra.',
    status: 'fechado',
    deadline_at: iso(-30),
    opened_at: iso(-40),
    closed_at: iso(-30),
    created_at: iso(-40),
    updated_at: iso(-30),
  };
  const previousAnswers: FormAnswers[] = [
    { tamanho_camisa: 'P', satisfacao_uniforme: 3 },
    { tamanho_camisa: 'M', satisfacao_uniforme: 3 },
    { tamanho_camisa: 'M', satisfacao_uniforme: 2 },
    { tamanho_camisa: 'G', satisfacao_uniforme: 4 },
    { tamanho_camisa: 'P', satisfacao_uniforme: 3 },
  ];
  const previousResponses: FormResponseRow[] = responders
    .slice(0, previousAnswers.length)
    .map((memberId, index) => ({
      id: `demo-resposta-anterior-${index + 1}`,
      form_id: previousForm.id,
      member_id: memberId,
      answers: previousAnswers[index],
      submitted_at: iso(-35),
      updated_at: iso(-35),
    }));
  const gradeAnswers: FormAnswers[] = [
    { disponibilidade_oficina: { Quarta: ['Noite'], Sexta: ['Tarde'] },
      turno_preferido: 'Noite' },
    { disponibilidade_oficina: { Quarta: ['Noite'], Sábado: ['Manhã'] },
      turno_preferido: 'Noite' },
    { disponibilidade_oficina: { Segunda: ['Tarde'], Quarta: ['Tarde', 'Noite'] },
      turno_preferido: 'Tarde' },
    { disponibilidade_oficina: { Sexta: ['Noite'] },
      turno_preferido: 'Noite' },
  ];
  const gradeResponders = audienceIdsList
    .filter((id) => id !== currentUserId)
    .slice(0, gradeAnswers.length);
  const gradeResponses: FormResponseRow[] = gradeResponders
    .map((memberId, index) => ({
      id: `demo-resposta-grade-${index + 1}`,
      form_id: openForm.id,
      member_id: memberId,
      answers: gradeAnswers[index],
      submitted_at: iso(-1),
      updated_at: iso(-1),
    }));
  const presenceQuestions: FormQuestion[] = [{
    id: 'demo-presenca-turno', key: 'turno_oficina',
    label: 'Em qual turno de oficina você confirma presença?',
    type: 'escolha_unica', required: true,
    options: ['Quarta à noite', 'Sábado de manhã'],
    slot_limits: { 'Quarta à noite': 2, 'Sábado de manhã': 2 },
  }];
  const presenceForm: FormSurvey = {
    ...mineForm,
    id: 'demo-formulario-presenca',
    title: '[DEMO] Presença no turno de oficina',
    description: '[DEMO] Confirmação de presença sintética com '
      + 'vaga e lista de espera, para alimentar o evento do '
      + 'calendário sem segunda lista.',
    questions: presenceQuestions,
    template_id: null,
    deadline_at: iso(3),
    opened_at: iso(-1),
    created_at: iso(-1),
    updated_at: iso(-1),
  };
  // Anúncio antes da janela no demo: a própria pessoa aguarda
  // o grupo futuro da presença e vê só o cartão mínimo, sem
  // perguntas, enquanto o Público geral já responde.
  audienceGroups.push(
    demoGroup('demo-grupo-presenca-geral', presenceForm.id,
      '[DEMO] Público geral', { is_default: true }),
    demoGroup('demo-grupo-presenca-futuro', presenceForm.id,
      '[DEMO] Entrada seguinte', {
        opens_at: iso(2), closes_at: iso(3),
        announce_before: true,
      }),
  );
  const presenceAudience: FormAudienceRow[] = audienceIdsList
    .map((memberId) => ({
      form_id: presenceForm.id,
      member_id: memberId,
      added_reason: '[DEMO] Público sintético de demonstração',
      last_reminded_on: null,
      created_at: presenceForm.created_at,
      group_id: memberId === currentUserId
        ? 'demo-grupo-presenca-futuro'
        : 'demo-grupo-presenca-geral',
      origin_label: '[DEMO] Público sintético de demonstração',
    }));
  const presenceClaims: FormSlotClaim[] = gradeResponders
    .slice(0, 3).map((memberId, index) => ({
      form_id: presenceForm.id,
      question_key: 'turno_oficina',
      option_value: 'Quarta à noite',
      member_id: memberId,
      status: index < 2 ? 'confirmada' as const : 'espera' as const,
      created_at: iso(-1),
      promoted_at: null,
    }));
  const presenceResponses: FormResponseRow[] = presenceClaims
    .map((claim, index) => ({
      id: `demo-resposta-presenca-${index + 1}`,
      form_id: presenceForm.id,
      member_id: claim.member_id,
      answers: { turno_oficina: 'Quarta à noite' },
      submitted_at: iso(-1),
      updated_at: iso(-1),
    }));

  // M5 no demo, sintético e marcado: conferência de treinamento
  // minha, com gabarito fora das perguntas, respostas de outras
  // pessoas pontuadas, banco de perguntas do escopo e um leitor
  // convidado de demonstração. Nada disso é dado real.
  const quizQuestions: FormQuestion[] = [
    {
      id: 'demo-quiz-seguranca', key: 'quiz_seguranca',
      label: '[DEMO] Antes de ligar uma máquina da oficina, '
        + 'o que vem primeiro?',
      type: 'escolha_unica', required: true,
      options: [
        'Conferir proteção, área livre e EPI',
        'Ligar para aquecer enquanto se prepara',
        'Pedir para outra pessoa segurar a peça',
      ],
    },
    {
      id: 'demo-quiz-epi', key: 'quiz_epi',
      label: '[DEMO] Quais itens fazem parte do EPI básico '
        + 'na oficina?',
      type: 'caixas_selecao', required: true,
      options: ['Óculos de proteção', 'Calçado fechado',
        'Chinelo', 'Cabelo solto'],
    },
    {
      id: 'demo-quiz-duvida', key: 'quiz_duvida',
      label: '[DEMO] O que você faz ao encontrar uma situação '
        + 'que não sabe resolver na oficina?',
      type: 'texto_curto', required: true,
    },
  ];
  const quizForm: FormSurvey = {
    ...mineForm,
    id: 'demo-formulario-conferencia',
    title: '[DEMO] Conferência do treinamento de oficina',
    description: '[DEMO] Conferência sintética de entendimento, '
      + 'identificada, com resultado depois do fechamento. Sem '
      + 'nota oficial e sem ranking.',
    questions: quizQuestions,
    template_id: null,
    allow_edit: false,
    deadline_at: iso(4),
    opened_at: iso(-1),
    created_at: iso(-1),
    updated_at: iso(-1),
    quiz_mode: true,
    quiz_release: 'apos_fechamento',
    quiz_shuffle_options: true,
    quiz_released_at: null,
  };
  const quizKeys: FormQuizKey[] = [
    {
      form_id: quizForm.id, template_id: null,
      question_key: 'quiz_seguranca',
      answer: 'Conferir proteção, área livre e EPI', points: 1,
      explanation: '[DEMO] Proteção, área livre e EPI vêm '
        + 'antes de ligar qualquer máquina.',
    },
    {
      form_id: quizForm.id, template_id: null,
      question_key: 'quiz_epi',
      answer: ['Óculos de proteção', 'Calçado fechado'],
      points: 2,
      explanation: '[DEMO] Óculos e calçado fechado são o '
        + 'básico; chinelo e cabelo solto ficam fora da oficina.',
    },
    {
      form_id: quizForm.id, template_id: null,
      question_key: 'quiz_duvida',
      answer: ['parar e pedir ajuda', 'pedir ajuda',
        'chamar o responsável'],
      points: 1,
      explanation: '[DEMO] Na dúvida, pare e peça ajuda.',
    },
  ];
  const quizAnswers: FormAnswers[] = [
    {
      quiz_seguranca: 'Conferir proteção, área livre e EPI',
      quiz_epi: ['Óculos de proteção', 'Calçado fechado'],
      quiz_duvida: 'Parar e pedir ajuda',
    },
    {
      quiz_seguranca: 'Ligar para aquecer enquanto se prepara',
      quiz_epi: ['Óculos de proteção'],
      quiz_duvida: 'pedir ajuda',
    },
    {
      quiz_seguranca: 'Conferir proteção, área livre e EPI',
      quiz_epi: ['Óculos de proteção', 'Calçado fechado',
        'Chinelo'],
      quiz_duvida: 'continuar sozinho',
    },
  ];
  const quizResponders = audienceIdsList
    .filter((id) => id !== currentUserId)
    .slice(0, quizAnswers.length);
  const quizResponses: FormResponseRow[] = quizResponders
    .map((memberId, index) => ({
      id: `demo-resposta-conferencia-${index + 1}`,
      form_id: quizForm.id,
      member_id: memberId,
      answers: quizAnswers[index],
      submitted_at: iso(-1),
      updated_at: iso(-1),
    }));
  const quizScores: FormQuizScore[] = quizResponses
    .map((response) => {
      const result = scoreQuizResponse(
        quizQuestions, quizKeys, response.answers);
      return {
        form_id: quizForm.id,
        response_id: response.id,
        member_id: response.member_id as string,
        score: result.score,
        max_score: result.max_score,
        detail: Object.fromEntries(result.questions.map(
          (item) => [item.question_key, {
            correct: item.correct, points: item.points,
          }])),
        updated_at: iso(-1),
      };
    });
  const questionBank: FormQuestionBankItem[] = [{
    id: 'demo-banco-seguranca',
    owner_id: currentUserId,
    question: {
      id: 'demo-banco-pergunta', key: 'banco_seguranca',
      label: '[DEMO] Antes de ligar uma máquina da oficina, '
        + 'o que vem primeiro?',
      type: 'escolha_unica', required: true,
      options: [
        'Conferir proteção, área livre e EPI',
        'Ligar para aquecer enquanto se prepara',
        'Pedir para outra pessoa segurar a peça',
      ],
    },
    answer: 'Conferir proteção, área livre e EPI',
    points: 1,
    explanation: '[DEMO] Proteção, área livre e EPI vêm antes.',
    archived: false,
    created_at: iso(-3),
    updated_at: iso(-3),
  }];
  const collaborators: FormCollaborator[] = other !== currentUserId
    ? [{
      form_id: quizForm.id, member_id: other, role: 'leitor',
      invited_by: currentUserId, created_at: iso(-1),
    }]
    : [];

  audienceGroups.push(
    demoGroup('demo-grupo-anterior-geral', previousForm.id,
      '[DEMO] Público geral', { is_default: true }),
    demoGroup('demo-grupo-conferencia-geral', quizForm.id,
      '[DEMO] Público geral', { is_default: true }),
  );
  return {
    templates: [template],
    forms: [openForm, mineForm, previousForm, presenceForm,
      quizForm],
    audience: [
      ...audience,
      ...audienceIdsList.map((memberId) => ({
        form_id: previousForm.id,
        member_id: memberId,
        added_reason: '[DEMO] Público sintético de demonstração',
        last_reminded_on: null,
        created_at: previousForm.created_at,
        group_id: 'demo-grupo-anterior-geral',
        origin_label: '[DEMO] Público sintético de demonstração',
      })),
      ...presenceAudience,
      ...audienceIdsList.map((memberId) => ({
        form_id: quizForm.id,
        member_id: memberId,
        added_reason: '[DEMO] Público sintético de demonstração',
        last_reminded_on: null,
        created_at: quizForm.created_at,
        group_id: 'demo-grupo-conferencia-geral',
        origin_label: '[DEMO] Público sintético de demonstração',
      })),
    ],
    audience_groups: audienceGroups,
    responses: [
      ...responses, ...previousResponses, ...gradeResponses,
      ...presenceResponses, ...quizResponses,
    ],
    marks: [
      ...marks,
      ...previousResponses.map((response) => ({
        form_id: previousForm.id,
        member_id: response.member_id as string,
        responded_at: iso(-35),
      })),
      ...gradeResponses.map((response) => ({
        form_id: openForm.id,
        member_id: response.member_id as string,
        responded_at: iso(-1),
      })),
      ...presenceResponses.map((response) => ({
        form_id: presenceForm.id,
        member_id: response.member_id as string,
        responded_at: iso(-1),
      })),
      ...quizResponses.map((response) => ({
        form_id: quizForm.id,
        member_id: response.member_id as string,
        responded_at: iso(-1),
      })),
    ],
    drafts,
    slot_claims: presenceClaims,
    progress_events: progressEvents,
    action_links: [],
    quiz_keys: quizKeys,
    collaborators,
    question_bank: questionBank,
    quiz_scores: quizScores,
  };
}
