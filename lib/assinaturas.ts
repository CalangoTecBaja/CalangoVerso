// Documentos e assinaturas (migrations 0073, 0074, 0080 e 0082): lógica
// pura do hub. A 0074 traz os interruptores do modelo, os seis
// modelos de partida em rascunho, a retenção padrão por categoria
// e o fechamento automático da regra por prazo. A 0080 muda o ato:
// não há assinatura direto no site. A pessoa preenche, baixa uma
// cópia, assina na Assinatura Eletrônica gov.br por fora e sobe a
// versão assinada.
//
// Modelo, coleta e participação são três coisas separadas. O modelo
// é reutilizável e versionado; a coleta congela texto, campos,
// público, prazo e regra de conclusão; a participação é a parte de
// cada pessoa, com respostas, estado e assinatura próprios. Nada
// aqui entra nas coleções globais do store: a tela lê por demanda,
// com RLS, e guarda em estado local por conta (padrão NAAB).
// CalangoGPT não lê documento, resposta nem assinatura, e a busca
// global não indexa conteúdo de documento.
//
// Assinatura nova é a do Gov.br, feita fora e subido o arquivo
// final. Assinatura interna desenhada ou digitada de coleta antiga
// continua como registro histórico, sem apagar nem converter.

import {
  isNucleoLeader, primarySubsystemIdOf, singleRoleOf,
  type GestaoNucleo, type NucleoMember, type SubsystemLike,
} from './hierarquia';

export const ASSINATURAS_DEMO_KEY = 'calangoverso-assinaturas-demo-v1';
export const ASSINATURAS_BUCKET = 'assinaturas';

export const DECLARACAO_LIMITE =
  'A assinatura é feita fora do Calangoverso, na Assinatura '
  + 'Eletrônica gov.br. Aqui ficam a cópia baixada, o arquivo '
  + 'assinado subido pela própria pessoa, o resumo dele, o estado '
  + 'e a trilha de quem baixou, quem subiu e quem falta. '
  + 'Assinatura interna desenhada ou digitada de coleta antiga '
  + 'continua guardada como registro histórico, sem apagar nem '
  + 'converter.';

export const ACEITE_TEXTO =
  'Confirmo que este arquivo é a versão deste documento assinada '
  + 'por mim na Assinatura Eletrônica gov.br.';

/** Declaração curta do fluxo. A completa fica uma vez na aba
 *  Para assinar e inteira no PDF de conferência. */
export const DECLARACAO_CURTA =
  'Baixe a cópia, assine na Assinatura Eletrônica gov.br, em '
  + 'assinador.iti.br, e suba a versão assinada. Não há '
  + 'assinatura direto neste site.';

export const GOV_BR_ASSINADOR_URL = 'https://assinador.iti.br/';

export type SignatureMode = 'individual' | 'coletivo';
export type SignatureTemplateMode = SignatureMode | 'ambos';
export type SignaturePrivacyClass = 'interno' | 'pessoal' | 'restrito';
export type SignatureTemplateStatus = 'rascunho' | 'ativo' | 'arquivado';
export type SignatureCampaignStatus = 'aberta' | 'encerrada' | 'cancelada';
export type SignatureCompletionRule = 'todos' | 'minimo' | 'manual' | 'prazo';
export type SignatureParticipantStatus =
  | 'aguardando' | 'lido' | 'preenchendo' | 'assinado'
  | 'recusado' | 'dispensado' | 'anulado' | 'expirado' | 'cancelado';
export type SignatureMethod = 'gov_br' | 'desenhada' | 'digitada';
export type SignatureFieldType =
  | 'texto_curto' | 'texto_longo' | 'numero' | 'data' | 'escolha'
  | 'sim_nao' | 'aceite' | 'calculado';
export type SignatureFieldSource =
  | 'nome' | 'curso' | 'cargo' | 'subsistema' | 'nucleo' | 'data_assinatura';

export interface SignatureField {
  key: string;
  label: string;
  type: SignatureFieldType;
  required: boolean;
  options?: string[];
  /** Sugestão vinda da ficha da própria pessoa, sempre editável. */
  source?: SignatureFieldSource | null;
  /** Dado pessoal: leitura de terceiro é restrita e auditada. */
  personal?: boolean;
  /** Responsável pode ver a resposta, ou só o estado de preenchido. */
  visible_to_responsible?: boolean;
}

export type SignatureAnswers = Record<string, string | number | boolean | null>;

/** Traço da assinatura desenhada: pontos normalizados de 0 a 1. */
export type SignatureStroke = { x: number; y: number }[];
export type SignatureStrokes = SignatureStroke[];

export interface SignatureTemplate {
  id: string;
  title: string;
  category: string;
  mode: SignatureTemplateMode;
  privacy_class: SignaturePrivacyClass;
  status: SignatureTemplateStatus;
  require_password: boolean;
  refuse_reason_required: boolean;
  show_signers: boolean;
  instruction?: string | null;
  default_deadline_days?: number | null;
  retention_category?: string | null;
  retention_days?: number | null;
  /** Modelo de partida semeado pela 0074: revisar antes de ativar. */
  is_starter?: boolean;
  created_by?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface SignatureTemplateVersion {
  id: string;
  template_id: string;
  version_number: number;
  body: string;
  fields: SignatureField[];
  instruction?: string | null;
  content_hash?: string | null;
  created_by?: string | null;
  created_at: string;
}

export interface SignatureCampaign {
  id: string;
  template_id?: string | null;
  template_version_id?: string | null;
  title: string;
  category: string;
  mode: SignatureMode;
  privacy_class: SignaturePrivacyClass;
  status: SignatureCampaignStatus;
  responsible_id: string;
  substitute_id?: string | null;
  deadline_at: string;
  completion_rule: SignatureCompletionRule;
  minimum_signatures?: number | null;
  require_password: boolean;
  refuse_reason_required: boolean;
  show_signers: boolean;
  body_snapshot: string;
  fields_snapshot: SignatureField[];
  content_hash?: string | null;
  verification_code?: string | null;
  source_kind: 'modelo' | 'pdf_externo';
  external_file_path?: string | null;
  /** Origem do público gravada na abertura (0095): tipo e
   *  recortes em união. Coleta antiga lê null e lista vazia,
   *  com a mesma lista nominal congelada de sempre. */
  audience_kind?: AudienceKind | null;
  audience_refs?: string[];
  audience_description?: string | null;
  /** Instrução curta congelada do modelo, exibida ao assinar. */
  instruction?: string | null;
  /** Guarda declarada da coleta, herdada da retenção do modelo. */
  retention_until?: string | null;
  cancel_reason?: string | null;
  closed_at?: string | null;
  last_reminded_at?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface SignatureParticipant {
  id: string;
  campaign_id: string;
  member_id: string;
  status: SignatureParticipantStatus;
  deadline_at?: string | null;
  opened_at?: string | null;
  draft_updated_at?: string | null;
  /** Cópia baixada para assinar no Gov. Editar campo limpa. */
  downloaded_at?: string | null;
  /** Versão assinada no Gov subida de volta. */
  uploaded_at?: string | null;
  download_hash?: string | null;
  signed_at?: string | null;
  refused_at?: string | null;
  refusal_reason?: string | null;
  dispensed_at?: string | null;
  dispense_reason?: string | null;
  annulled_at?: string | null;
  annul_reason?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface SignatureResponseRow {
  id: string;
  participant_id: string;
  campaign_id?: string | null;
  member_id?: string | null;
  answers: SignatureAnswers;
  is_draft: boolean;
  created_at: string;
  updated_at?: string;
}

export interface SignatureRecord {
  id: string;
  participant_id: string;
  campaign_id: string;
  member_id: string;
  method: SignatureMethod;
  typed_name?: string | null;
  strokes?: SignatureStrokes | null;
  acceptance_text: string;
  file_id?: string | null;
  signed_at: string;
  content_hash?: string | null;
  verification_code?: string | null;
  annulled_at?: string | null;
}

export interface SignatureFile {
  id: string;
  campaign_id: string;
  participant_id?: string | null;
  kind: 'pdf_final' | 'pdf_parcial' | 'externo_assinado' | 'pdf_externo_base'
    | 'copia_para_assinar' | 'assinado_gov' | 'pdf_individual'
    | 'pdf_coletivo' | 'externo';
  storage_path: string;
  content_hash?: string | null;
  verification_code?: string | null;
  created_by?: string | null;
  created_at: string;
}

export interface SignatureEvent {
  id: string;
  campaign_id?: string | null;
  participant_id?: string | null;
  actor_id?: string | null;
  event_type: string;
  detail?: string | null;
  created_at: string;
}

export interface AssinaturasState {
  templates: SignatureTemplate[];
  versions: SignatureTemplateVersion[];
  campaigns: SignatureCampaign[];
  participants: SignatureParticipant[];
  responses: SignatureResponseRow[];
  signatures: SignatureRecord[];
  files: SignatureFile[];
  events: SignatureEvent[];
}

export const emptyAssinaturasState = (): AssinaturasState => ({
  templates: [], versions: [], campaigns: [], participants: [],
  responses: [], signatures: [], files: [], events: [],
});

export const CATEGORIAS = [
  'Termo', 'Autorização', 'Ciência', 'Presença', 'Ata', 'Declaração', 'Outro',
] as const;

/**
 * Retenção padrão por categoria, em dias, gravada no modelo e
 * herdada pela coleta como data de guarda. É o padrão aprovado
 * para a primeira coleta real: o modelo pode ajustar o número,
 * mas nenhum modelo nasce sem regra de guarda. A mesma tabela
 * vive na migration 0074 (signature_retention_default_days).
 */
export const RETENCAO_PADRAO_DIAS: Record<string, number> = {
  Termo: 1825,
  Autorização: 1825,
  Ciência: 1825,
  Presença: 730,
  Ata: 3650,
  Declaração: 1825,
  Outro: 1095,
};

export function retentionDefaultDays(category: string): number {
  const wanted = normalizeSearchText(category);
  for (const [name, days] of Object.entries(RETENCAO_PADRAO_DIAS)) {
    if (normalizeSearchText(name) === wanted) return days;
  }
  return RETENCAO_PADRAO_DIAS.Outro;
}

/** Retenção em linguagem curta: 730 dias vira 2 anos. */
export function retentionLabel(days?: number | null): string {
  if (!days || days <= 0) return 'sem retenção declarada';
  if (days % 365 === 0) {
    const years = days / 365;
    return years === 1 ? 'guarda de 1 ano' : `guarda de ${years} anos`;
  }
  if (days % 30 === 0) return `guarda de ${days / 30} meses`;
  return `guarda de ${days} dias`;
}

/** Busca insensível a acento e caixa, como no resto do sistema. */
export function normalizeSearchText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim();
}

export function matchesSearch(haystack: string, query: string): boolean {
  const wanted = normalizeSearchText(query);
  if (!wanted) return true;
  return normalizeSearchText(haystack).includes(wanted);
}

export const MODE_LABEL: Record<SignatureMode, string> = {
  individual: 'Individual', coletivo: 'Lista coletiva',
};
export const PRIVACY_LABEL: Record<SignaturePrivacyClass, string> = {
  interno: 'Interno sem dado pessoal',
  pessoal: 'Com dado pessoal',
  restrito: 'Restrito',
};
export const TEMPLATE_STATUS_LABEL: Record<SignatureTemplateStatus, string> = {
  rascunho: 'Rascunho', ativo: 'Ativo', arquivado: 'Arquivado',
};
export const CAMPAIGN_STATUS_LABEL: Record<SignatureCampaignStatus, string> = {
  aberta: 'Aberta', encerrada: 'Encerrada', cancelada: 'Cancelada',
};
export const PARTICIPANT_STATUS_LABEL: Record<SignatureParticipantStatus, string> = {
  aguardando: 'Aguardando',
  lido: 'Lido',
  preenchendo: 'Em preenchimento',
  assinado: 'Assinado',
  recusado: 'Recusado',
  dispensado: 'Dispensado',
  anulado: 'Anulado',
  expirado: 'Expirado',
  cancelado: 'Cancelado',
};
export const FIELD_TYPE_LABEL: Record<SignatureFieldType, string> = {
  texto_curto: 'Texto curto',
  texto_longo: 'Texto longo',
  numero: 'Número',
  data: 'Data',
  escolha: 'Escolha única',
  sim_nao: 'Sim ou não',
  aceite: 'Aceite obrigatório',
  calculado: 'Calculado da ficha',
};
export const FIELD_SOURCE_LABEL: Record<SignatureFieldSource, string> = {
  nome: 'Nome da ficha',
  curso: 'Curso da ficha',
  cargo: 'Cargo atual',
  subsistema: 'Subsistema principal',
  nucleo: 'Núcleo de Gestão',
  data_assinatura: 'Data da assinatura',
};
export const COMPLETION_RULE_LABEL: Record<SignatureCompletionRule, string> = {
  todos: 'Todos assinam',
  minimo: 'Número mínimo de assinaturas',
  manual: 'Encerramento manual do responsável',
  prazo: 'Prazo encerra automaticamente',
};

export const PENDING_STATUSES: SignatureParticipantStatus[] = [
  'aguardando', 'lido', 'preenchendo',
];

export function isPending(participant: SignatureParticipant): boolean {
  return PENDING_STATUSES.includes(participant.status);
}

/**
 * Estado do fluxo Gov em linguagem direta: quem falta baixar,
 * quem baixou e falta subir, quem já subiu o assinado. Assinatura
 * interna antiga aparece declarada como histórico.
 */
export function participantFlowLabel(
  participant: SignatureParticipant,
  signature?: SignatureRecord | null,
): string {
  if (participant.status === 'assinado') {
    if (signature && signature.method !== 'gov_br') {
      return 'Assinado no site antes da mudança, registro histórico';
    }
    return participant.uploaded_at
      ? 'Subiu a versão assinada no Gov'
      : 'Assinado registrado';
  }
  if (isPending(participant)) {
    return participant.downloaded_at
      ? 'Baixou a cópia, falta subir o assinado'
      : 'Falta baixar a cópia';
  }
  return PARTICIPANT_STATUS_LABEL[participant.status];
}

export const METHOD_LABEL: Record<SignatureMethod, string> = {
  gov_br: 'Assinado no Gov.br e subido aqui',
  desenhada: 'Assinatura interna desenhada, registro histórico',
  digitada: 'Assinatura interna digitada, registro histórico',
};

/** Prazo que vale para a pessoa: o próprio, se houver, senão o da coleta. */
export function participantDeadline(
  participant: SignatureParticipant, campaign: SignatureCampaign,
): string {
  return participant.deadline_at ?? campaign.deadline_at;
}

export type DeadlineState = 'no_prazo' | 'vence_hoje' | 'atrasado' | 'encerrado';

export function deadlineState(
  deadlineAt: string, campaignStatus: SignatureCampaignStatus,
  now: Date = new Date(),
): DeadlineState {
  if (campaignStatus !== 'aberta') return 'encerrado';
  const deadline = new Date(deadlineAt).getTime();
  if (Number.isNaN(deadline)) return 'no_prazo';
  if (deadline < now.getTime()) return 'atrasado';
  const day = (d: Date) => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bahia', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
  return day(new Date(deadline)) === day(now) ? 'vence_hoje' : 'no_prazo';
}

export const DEADLINE_LABEL: Record<DeadlineState, string> = {
  no_prazo: 'No prazo',
  vence_hoje: 'Vence hoje',
  atrasado: 'Atrasado',
  encerrado: 'Encerrado',
};

/** Pendências próprias ordenadas por prazo, atrasadas primeiro. */
export function sortPending<T extends {
  participant: SignatureParticipant; campaign: SignatureCampaign;
}>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const da = participantDeadline(a.participant, a.campaign);
    const db = participantDeadline(b.participant, b.campaign);
    return da.localeCompare(db)
      || a.campaign.title.localeCompare(b.campaign.title, 'pt-BR');
  });
}

/** Quantas pendências vencem em até N dias ou já venceram. */
export function dueSoonCount(
  rows: { participant: SignatureParticipant; campaign: SignatureCampaign }[],
  days = 3, now: Date = new Date(),
): number {
  const limit = now.getTime() + days * 24 * 60 * 60 * 1000;
  return rows.filter((row) => row.campaign.status === 'aberta'
    && isPending(row.participant)
    && new Date(participantDeadline(row.participant, row.campaign)).getTime()
      <= limit).length;
}

export interface CampaignProgress {
  total: number;
  assinados: number;
  /** Pendentes que já baixaram a cópia e faltam subir o assinado. */
  baixados: number;
  pendentes: number;
  recusados: number;
  dispensados: number;
  anulados: number;
  expirados: number;
  cancelados: number;
}

export function campaignProgress(
  participants: SignatureParticipant[],
): CampaignProgress {
  const count = (status: SignatureParticipantStatus) =>
    participants.filter((p) => p.status === status).length;
  return {
    total: participants.length,
    assinados: count('assinado'),
    baixados: participants.filter(
      (p) => isPending(p) && p.downloaded_at).length,
    pendentes: participants.filter(isPending).length,
    recusados: count('recusado'),
    dispensados: count('dispensado'),
    anulados: count('anulado'),
    expirados: count('expirado'),
    cancelados: count('cancelado'),
  };
}

/** Percentual assinado para a barra fina de progresso. */
export function progressPercent(progress: CampaignProgress): number {
  if (progress.total === 0) return 0;
  return Math.round((progress.assinados / progress.total) * 100);
}

/**
 * Pessoas da coleta na ordem de trabalho de quem conduz: faltantes
 * primeiro, depois assinados e os demais estados, nome como
 * desempate. Quem conduz procura quem falta, não quem já assinou.
 */
export function sortParticipantsForProgress(
  participants: SignatureParticipant[],
  nameOf: (memberId: string) => string,
): SignatureParticipant[] {
  const rank = (status: SignatureParticipantStatus) =>
    isPending({ status } as SignatureParticipant) ? 0
      : status === 'assinado' ? 1 : 2;
  return [...participants].sort((a, b) =>
    rank(a.status) - rank(b.status)
    || nameOf(a.member_id).localeCompare(nameOf(b.member_id), 'pt-BR'));
}

/** Estados que ficam em Meus documentos: concluídos e recusas. */
export const CONCLUDED_STATUSES: SignatureParticipantStatus[] = [
  'assinado', 'recusado', 'dispensado', 'anulado', 'expirado',
  'cancelado',
];

export function isConcluded(participant: SignatureParticipant): boolean {
  return CONCLUDED_STATUSES.includes(participant.status);
}

/** Regra de conclusão atingida, para a tela sugerir o encerramento. */
export function completionReached(
  campaign: SignatureCampaign, progress: CampaignProgress,
  now: Date = new Date(),
): boolean {
  if (campaign.status !== 'aberta' || progress.total === 0) return false;
  switch (campaign.completion_rule) {
    case 'todos':
      return progress.pendentes === 0;
    case 'minimo':
      return progress.assinados >= (campaign.minimum_signatures ?? progress.total);
    case 'prazo':
      return new Date(campaign.deadline_at).getTime() < now.getTime();
    default:
      return false;
  }
}

/** Lembrete manual com trava: no máximo um por dia por coleta. */
export function canRemind(
  campaign: SignatureCampaign, now: Date = new Date(),
): { ok: boolean; reason?: string } {
  if (campaign.status !== 'aberta') {
    return { ok: false, reason: 'Coleta não está aberta.' };
  }
  if (campaign.last_reminded_at) {
    const last = new Date(campaign.last_reminded_at).getTime();
    if (now.getTime() - last < 24 * 60 * 60 * 1000) {
      return {
        ok: false,
        reason: 'Já houve lembrete nas últimas 24 horas. A trava é de um por dia por coleta.',
      };
    }
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Campos do modelo: validação de definição e de respostas.
// ---------------------------------------------------------------------------

const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;

export function slugifyFieldKey(label: string, taken: string[] = []): string {
  const base = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'campo';
  const start = /^[a-z]/.test(base) ? base : `campo_${base}`.slice(0, 40);
  if (!taken.includes(start)) return start;
  for (let i = 2; i < 100; i += 1) {
    const candidate = `${start.slice(0, 37)}_${i}`;
    if (!taken.includes(candidate)) return candidate;
  }
  return `${start}_${Date.now().toString(36)}`;
}

export function validateFieldDefinitions(fields: SignatureField[]): string | null {
  const keys = new Set<string>();
  for (const field of fields) {
    if (!field.label.trim()) return 'Todo campo precisa de rótulo.';
    if (!KEY_RE.test(field.key)) {
      return `Chave de campo inválida: ${field.key}. Use letras minúsculas, números e sublinhado.`;
    }
    if (keys.has(field.key)) return `Campo repetido: ${field.label}.`;
    keys.add(field.key);
    if (field.type === 'escolha') {
      const options = (field.options ?? []).map((o) => o.trim()).filter(Boolean);
      if (options.length < 2) {
        return `O campo ${field.label} é de escolha e precisa de pelo menos duas opções.`;
      }
      if (new Set(options).size !== options.length) {
        return `O campo ${field.label} tem opção repetida.`;
      }
    }
    if (field.type === 'calculado' && !field.source) {
      return `O campo calculado ${field.label} precisa de origem da ficha.`;
    }
  }
  return null;
}

export interface TemplateInput {
  title: string;
  category: string;
  mode: SignatureTemplateMode;
  privacy_class: SignaturePrivacyClass;
  body: string;
  fields: SignatureField[];
  require_password: boolean;
  refuse_reason_required: boolean;
  show_signers: boolean;
  instruction?: string;
  default_deadline_days?: number | null;
}

export function validateTemplateInput(input: TemplateInput): string | null {
  if (input.title.trim().length < 3) return 'Dê um título curto ao modelo.';
  if (!input.category.trim()) return 'Escolha a categoria do modelo.';
  if (input.body.trim().length < 20) {
    return 'O texto do documento precisa estar completo antes de salvar.';
  }
  if (input.default_deadline_days != null
    && (!Number.isInteger(input.default_deadline_days)
      || input.default_deadline_days < 1 || input.default_deadline_days > 365)) {
    return 'Prazo padrão deve ser de 1 a 365 dias.';
  }
  return validateFieldDefinitions(input.fields);
}

function isEmptyAnswer(value: unknown): boolean {
  return value === null || value === undefined
    || (typeof value === 'string' && value.trim() === '');
}

/**
 * Valida respostas contra os campos congelados. Calculado não é
 * digitado; aceite obrigatório precisa estar marcado; escolha só
 * aceita opção declarada; número e data precisam ser válidos.
 */
export function validateAnswers(
  fields: SignatureField[], answers: SignatureAnswers,
): string | null {
  for (const field of fields) {
    const value = answers[field.key];
    if (field.type === 'calculado') continue;
    if (field.type === 'aceite') {
      if (field.required && value !== true) {
        return `Marque o aceite: ${field.label}.`;
      }
      continue;
    }
    if (isEmptyAnswer(value)) {
      if (field.required) return `Preencha o campo obrigatório: ${field.label}.`;
      continue;
    }
    if (field.type === 'numero'
      && (typeof value !== 'number' || !Number.isFinite(value))) {
      return `O campo ${field.label} precisa ser um número.`;
    }
    if (field.type === 'data') {
      const text = String(value);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text)
        || Number.isNaN(new Date(`${text}T12:00:00`).getTime())) {
        return `O campo ${field.label} precisa ser uma data válida.`;
      }
    }
    if (field.type === 'escolha'
      && !(field.options ?? []).includes(String(value))) {
      return `Escolha uma opção válida em ${field.label}.`;
    }
    if (field.type === 'sim_nao' && typeof value !== 'boolean') {
      return `Responda sim ou não em ${field.label}.`;
    }
    if ((field.type === 'texto_curto' || field.type === 'texto_longo')
      && typeof value !== 'string') {
      return `O campo ${field.label} precisa ser texto.`;
    }
  }
  return null;
}

/** Resposta exibível, sem inventar valor para campo vazio. */
export function answerText(
  field: SignatureField, answers: SignatureAnswers,
): string {
  const value = answers[field.key];
  if (isEmptyAnswer(value)) return 'Não preenchido';
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (field.type === 'data') {
    const [y, m, d] = String(value).split('-');
    return d && m && y ? `${d}/${m}/${y}` : String(value);
  }
  return String(value);
}

/**
 * Sugestão da ficha da própria pessoa. Nome, curso, cargo,
 * subsistema e núcleo entram editáveis; CPF, RG, saúde e emergência
 * nunca são sugeridos aqui.
 */
export function suggestedAnswers(
  fields: SignatureField[],
  profile: {
    nome?: string; curso?: string; cargo?: string;
    subsistema?: string; nucleo?: string;
  },
  existing: SignatureAnswers = {},
): SignatureAnswers {
  const bySource: Record<string, string | undefined> = {
    nome: profile.nome, curso: profile.curso, cargo: profile.cargo,
    subsistema: profile.subsistema, nucleo: profile.nucleo,
    data_assinatura: new Date().toISOString().slice(0, 10),
  };
  const out: SignatureAnswers = { ...existing };
  for (const field of fields) {
    if (!field.source) continue;
    if (!isEmptyAnswer(out[field.key])) continue;
    const suggestion = bySource[field.source];
    if (suggestion) out[field.key] = suggestion;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Público da coleta: recorte vira lista nominal congelada na abertura.
// ---------------------------------------------------------------------------

export type AudienceKind =
  | 'pessoas' | 'subsistema' | 'nucleo' | 'cargo' | 'temporada_ingresso'
  | 'equipe_toda' | 'competicao';

export interface AudienceMemberRef {
  id: string;
  status: string;
  roles: string[];
  subsystem_ids: string[];
  primary_subsystem_id?: string | null;
  nucleo_ids?: string[];
  entry_season_id?: string | null;
  entry_year?: number | null;
}

export function resolveAudience(
  kind: AudienceKind, refId: string | null,
  members: AudienceMemberRef[],
  competitionParticipants: { competition_id: string; member_id: string }[] = [],
  namedIds: string[] = [],
): string[] {
  const active = members.filter((m) => m.status === 'ativo');
  const activeIds = new Set(active.map((m) => m.id));
  let ids: string[] = [];
  switch (kind) {
    case 'pessoas':
      ids = namedIds.filter((id) => activeIds.has(id));
      break;
    case 'subsistema':
      ids = active.filter((m) => m.subsystem_ids.includes(refId ?? ''))
        .map((m) => m.id);
      break;
    case 'nucleo':
      ids = active.filter((m) => (m.nucleo_ids ?? []).includes(refId ?? ''))
        .map((m) => m.id);
      break;
    case 'cargo':
      ids = active.filter((m) => m.roles.includes(refId ?? '')).map((m) => m.id);
      break;
    case 'temporada_ingresso':
      ids = active.filter((m) => m.entry_season_id === refId
        || String(m.entry_year ?? '') === refId).map((m) => m.id);
      break;
    case 'equipe_toda':
      ids = active.map((m) => m.id);
      break;
    case 'competicao':
      ids = competitionParticipants
        .filter((p) => p.competition_id === refId)
        .map((p) => p.member_id)
        .filter((id) => activeIds.has(id));
      break;
  }
  return [...new Set(ids)];
}

/** União de recortes do mesmo tipo (0092 em Formulários, 0095
 *  na coleta de Assinaturas): marcar
 *  dois cargos inclui quem estiver em qualquer um dos dois, com
 *  pessoa contada uma vez. Vale igual para subsistema, núcleo,
 *  temporada de ingresso e competição. Pessoas nomeadas e equipe
 *  toda ignoram os recortes e resolvem uma vez, como antes.
 *  Recorte vazio ou repetido não quebra nem duplica. A lista
 *  nominal congela na abertura e a cerca confere pessoa a
 *  pessoa no servidor, sem mudança de RPC. */
export function resolveAudienceRefs(
  kind: AudienceKind, refIds: readonly string[],
  members: AudienceMemberRef[],
  competitionParticipants: { competition_id: string; member_id: string }[] = [],
  namedIds: string[] = [],
): string[] {
  if (kind === 'pessoas' || kind === 'equipe_toda') {
    return resolveAudience(kind, null, members,
      competitionParticipants, namedIds);
  }
  const refs = [...new Set(refIds.map((ref) => ref.trim())
    .filter(Boolean))];
  return [...new Set(refs.flatMap((ref) =>
    resolveAudience(kind, ref, members, competitionParticipants,
      namedIds)))];
}

/** Cerca de criação sem manage_all, espelho de
 *  signature_shares_scope: Gerente e Líder coletam de quem tem o
 *  mesmo subsistema principal que eles; liderança válida de núcleo
 *  coleta de quem participa do núcleo. Vínculo secundário comum e
 *  participação em núcleo sem liderança não ampliam a coleta. */
export function signatureSharesScope(
  actor: {
    id: string; status?: string; roles?: readonly string[] | null;
    subsystem_ids?: readonly string[] | null;
    primary_subsystem_id?: string | null;
  } | null | undefined,
  member: AudienceMemberRef,
  ctx: {
    nucleos?: readonly GestaoNucleo[];
    nucleoMembers?: readonly NucleoMember[];
    subsystems?: readonly SubsystemLike[];
  } = {},
): boolean {
  if (!actor || actor.status !== 'ativo' || member.status !== 'ativo') {
    return false;
  }
  if (actor.id === member.id) return true;
  const role = singleRoleOf(actor);
  if ((role === 'gerente' || role === 'lider_subsistema')
    && primarySubsystemIdOf(actor)
    && primarySubsystemIdOf(actor) === primarySubsystemIdOf(member)) {
    return true;
  }
  return (ctx.nucleos ?? []).some((nucleo) =>
    isNucleoLeader(actor, nucleo.id,
      [...(ctx.nucleoMembers ?? [])], [...(ctx.subsystems ?? [])])
    && (member.nucleo_ids ?? []).includes(nucleo.id));
}

// ---------------------------------------------------------------------------
// Verificação, resumo curto e CSV de estados.
// ---------------------------------------------------------------------------

export function normalizeVerificationCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function shortHash(hash?: string | null): string {
  if (!hash) return 'sem resumo registrado';
  return hash.length > 16 ? `${hash.slice(0, 16)}...` : hash;
}

export interface VerificationResult {
  found: boolean;
  title?: string;
  campaign_status?: SignatureCampaignStatus;
  mode?: SignatureMode;
  version_number?: number | null;
  closed_at?: string | null;
  deadline_at?: string;
  content_hash?: string | null;
  hash_matches?: boolean | null;
  signed_count?: number;
  total_count?: number;
}

/** Normaliza o retorno da RPC signature_verify, sem expor conteúdo. */
export function normalizeVerification(data: unknown): VerificationResult {
  if (!data || typeof data !== 'object') return { found: false };
  const row = (Array.isArray(data) ? data[0] : data) as
    Record<string, unknown> | undefined;
  if (!row || row.found === false || (!row.title && !row.campaign_id)) {
    return { found: false };
  }
  return {
    found: true,
    title: typeof row.title === 'string' ? row.title : undefined,
    campaign_status: row.campaign_status as SignatureCampaignStatus | undefined
      ?? row.status as SignatureCampaignStatus | undefined,
    mode: row.mode as SignatureMode | undefined,
    version_number: typeof row.version_number === 'number'
      ? row.version_number : null,
    closed_at: typeof row.closed_at === 'string' ? row.closed_at : null,
    deadline_at: typeof row.deadline_at === 'string' ? row.deadline_at : undefined,
    content_hash: typeof row.content_hash === 'string' ? row.content_hash : null,
    hash_matches: typeof row.hash_matches === 'boolean' ? row.hash_matches : null,
    signed_count: typeof row.signed_count === 'number' ? row.signed_count : undefined,
    total_count: typeof row.total_count === 'number' ? row.total_count : undefined,
  };
}

// ---------------------------------------------------------------------------
// Normalização das linhas do banco. A tela lê tabelas com RLS; nomes
// alternativos são aceitos para a integração não quebrar por sinônimo,
// mas o contrato é o das interfaces acima.
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;
const str = (row: Row, ...keys: string[]): string | undefined => {
  for (const key of keys) {
    if (typeof row[key] === 'string' && row[key]) return row[key] as string;
  }
  return undefined;
};
const bool = (row: Row, key: string, fallback = false): boolean =>
  typeof row[key] === 'boolean' ? row[key] as boolean : fallback;

export function normalizeFields(value: unknown): SignatureField[] {
  if (!Array.isArray(value)) return [];
  return value.filter((f): f is Row => Boolean(f) && typeof f === 'object')
    .map((f) => ({
      key: String(f.key ?? ''),
      label: String(f.label ?? f.key ?? 'Campo'),
      type: (f.type as SignatureFieldType) ?? 'texto_curto',
      required: Boolean(f.required),
      options: Array.isArray(f.options) ? f.options.map(String) : undefined,
      source: (f.source as SignatureFieldSource | null) ?? null,
      personal: Boolean(f.personal),
      visible_to_responsible: f.visible_to_responsible !== false,
    })).filter((f) => f.key);
}

export function normalizeTemplate(row: Row): SignatureTemplate {
  return {
    id: String(row.id),
    title: str(row, 'title') ?? 'Modelo sem título',
    category: str(row, 'category') ?? 'Outro',
    mode: (row.allowed_mode as SignatureTemplateMode)
      ?? (row.mode as SignatureTemplateMode) ?? 'ambos',
    privacy_class: (row.privacy_class as SignaturePrivacyClass) ?? 'interno',
    status: (row.status as SignatureTemplateStatus) ?? 'rascunho',
    require_password: bool(row, 'require_password'),
    refuse_reason_required: bool(row, 'refuse_reason_required'),
    show_signers: bool(row, 'show_signers'),
    instruction: str(row, 'instruction') ?? null,
    default_deadline_days: typeof row.default_deadline_days === 'number'
      ? row.default_deadline_days : null,
    retention_category: str(row, 'retention_category') ?? null,
    retention_days: typeof row.retention_days === 'number'
      ? row.retention_days : null,
    is_starter: bool(row, 'is_starter'),
    created_by: str(row, 'created_by') ?? null,
    created_at: str(row, 'created_at') ?? new Date(0).toISOString(),
    updated_at: str(row, 'updated_at'),
  };
}

export function normalizeVersion(row: Row): SignatureTemplateVersion {
  return {
    id: String(row.id),
    template_id: String(row.template_id),
    version_number: typeof row.version === 'number' ? row.version
      : typeof row.version_number === 'number' ? row.version_number : 1,
    body: str(row, 'body_text', 'body', 'body_snapshot', 'text') ?? '',
    fields: normalizeFields(row.fields ?? row.fields_snapshot),
    instruction: str(row, 'instruction') ?? null,
    content_hash: str(row, 'content_hash') ?? null,
    created_by: str(row, 'created_by') ?? null,
    created_at: str(row, 'created_at') ?? new Date(0).toISOString(),
  };
}

export function normalizeCampaign(row: Row): SignatureCampaign {
  return {
    id: String(row.id),
    template_id: str(row, 'template_id') ?? null,
    template_version_id: str(row, 'version_id', 'template_version_id') ?? null,
    title: str(row, 'title') ?? 'Documento sem título',
    category: str(row, 'category') ?? 'Outro',
    mode: (row.mode as SignatureMode) ?? 'individual',
    privacy_class: (row.privacy_class as SignaturePrivacyClass) ?? 'interno',
    status: (row.status as SignatureCampaignStatus) ?? 'aberta',
    responsible_id: str(row, 'responsible_id', 'created_by') ?? '',
    substitute_id: str(row, 'substitute_id') ?? null,
    deadline_at: str(row, 'deadline_at', 'due_at') ?? new Date(0).toISOString(),
    completion_rule: (row.completion_rule as SignatureCompletionRule) ?? 'manual',
    minimum_signatures: typeof row.min_signatures === 'number'
      ? row.min_signatures
      : typeof row.minimum_signatures === 'number'
        ? row.minimum_signatures : null,
    require_password: bool(row, 'require_password'),
    refuse_reason_required: bool(row, 'refuse_reason_required'),
    show_signers: bool(row, 'show_signers'),
    body_snapshot: str(row, 'body_text', 'body_snapshot', 'body', 'text') ?? '',
    fields_snapshot: normalizeFields(row.fields ?? row.fields_snapshot),
    content_hash: str(row, 'content_hash') ?? null,
    verification_code: str(row, 'verification_code') ?? null,
    source_kind: row.source_kind === 'pdf_externo'
      || (!row.template_id && row.external_file_path)
      ? 'pdf_externo' : 'modelo',
    external_file_path: str(row, 'external_file_path') ?? null,
    audience_kind: (str(row, 'audience_kind') as AudienceKind)
      ?? null,
    audience_refs: Array.isArray(row.audience_refs)
      ? row.audience_refs.filter(
        (ref): ref is string => typeof ref === 'string')
      : [],
    audience_description: str(row, 'audience_description') ?? null,
    instruction: str(row, 'instruction') ?? null,
    retention_until: str(row, 'retention_until') ?? null,
    cancel_reason: str(row, 'cancel_reason') ?? null,
    closed_at: str(row, 'closed_at') ?? null,
    last_reminded_at: str(row, 'last_reminded_at') ?? null,
    created_by: str(row, 'created_by') ?? null,
    created_at: str(row, 'created_at') ?? new Date(0).toISOString(),
    updated_at: str(row, 'updated_at'),
  };
}

export function normalizeParticipant(row: Row): SignatureParticipant {
  return {
    id: String(row.id),
    campaign_id: String(row.campaign_id ?? ''),
    member_id: String(row.member_id ?? ''),
    status: (row.status as SignatureParticipantStatus) ?? 'aguardando',
    deadline_at: str(row, 'deadline_at', 'due_at') ?? null,
    opened_at: str(row, 'opened_at') ?? null,
    draft_updated_at: str(row, 'draft_updated_at') ?? null,
    downloaded_at: str(row, 'downloaded_at') ?? null,
    uploaded_at: str(row, 'uploaded_at') ?? null,
    download_hash: str(row, 'download_hash') ?? null,
    signed_at: str(row, 'signed_at') ?? null,
    refused_at: str(row, 'refused_at') ?? null,
    refusal_reason: str(row, 'refusal_reason') ?? null,
    dispensed_at: str(row, 'dispensed_at') ?? null,
    dispense_reason: str(row, 'dispense_reason') ?? null,
    annulled_at: str(row, 'annulled_at') ?? null,
    annul_reason: str(row, 'annul_reason') ?? null,
    created_at: str(row, 'created_at') ?? new Date(0).toISOString(),
    updated_at: str(row, 'updated_at'),
  };
}

export function normalizeResponse(row: Row): SignatureResponseRow {
  const rawAnswers = row.responses ?? row.answers;
  const answers = rawAnswers && typeof rawAnswers === 'object'
    && !Array.isArray(rawAnswers)
    ? rawAnswers as SignatureAnswers : {};
  return {
    id: String(row.id ?? row.participant_id),
    participant_id: String(row.participant_id),
    campaign_id: str(row, 'campaign_id') ?? null,
    member_id: str(row, 'member_id') ?? null,
    answers,
    is_draft: bool(row, 'is_draft', true),
    created_at: str(row, 'created_at') ?? new Date(0).toISOString(),
    updated_at: str(row, 'updated_at'),
  };
}

export function normalizeSignature(row: Row): SignatureRecord {
  return {
    id: String(row.id),
    participant_id: String(row.participant_id),
    campaign_id: String(row.campaign_id ?? ''),
    member_id: String(row.member_id ?? ''),
    method: row.method === 'gov_br' ? 'gov_br'
      : row.method === 'digitada' ? 'digitada' : 'desenhada',
    typed_name: str(row, 'typed_name') ?? null,
    strokes: Array.isArray(row.strokes)
      ? row.strokes as SignatureStrokes : null,
    acceptance_text: str(row, 'acceptance_text') ?? ACEITE_TEXTO,
    file_id: str(row, 'file_id') ?? null,
    signed_at: str(row, 'signed_at', 'created_at') ?? new Date(0).toISOString(),
    content_hash: str(row, 'content_hash') ?? null,
    verification_code: str(row, 'verification_code') ?? null,
    annulled_at: str(row, 'annulled_at') ?? null,
  };
}

export function normalizeFile(row: Row): SignatureFile {
  return {
    id: String(row.id),
    campaign_id: String(row.campaign_id),
    participant_id: str(row, 'participant_id') ?? null,
    kind: (row.kind as SignatureFile['kind']) ?? 'pdf_final',
    storage_path: str(row, 'storage_path') ?? '',
    content_hash: str(row, 'sha256', 'content_hash') ?? null,
    verification_code: str(row, 'verification_code') ?? null,
    created_by: str(row, 'created_by') ?? null,
    created_at: str(row, 'created_at') ?? new Date(0).toISOString(),
  };
}

/**
 * Migration 0073 ou 0074 ausente: declarado, nunca fingido.
 * Só tabela, função ou coluna nova da 0074 que não existe prova
 * ausência. Erro de permissão, de regra ou de coluna antiga com
 * nome errado na tela não vira aviso de migration faltando.
 */
export function isMissingAssinaturas(error: {
  code?: string; message?: string;
}): boolean {
  const message = error.message ?? '';
  if (error.code === '42P01' || error.code === '42883'
    || error.code === 'PGRST202' || error.code === 'PGRST205') {
    return true;
  }
  if (/(relation|function) .*signature_[a-z_]+.* does not exist/i
    .test(message)) return true;
  if (/could not find the (table|function) .*signature_[a-z_]+/i
    .test(message)) return true;
  return /(show_signers|refuse_reason_required|is_starter|downloaded_at|uploaded_at)/i
    .test(message)
    && /(does not exist|not found|schema cache)/i.test(message);
}

export const MISSING_ASSINATURAS =
  'Documentos e assinaturas indisponível neste ambiente: falta '
  + 'aplicar as migrations 0073, 0074, 0080, 0082 e 0095 (assinaturas) no Supabase, '
  + 'nesta ordem, antes do deploy deste código. Nada foi gravado '
  + 'nem fingido.';

/** Nome antigo mantido para quem já importava. */
export const MISSING_0073 = MISSING_ASSINATURAS;

// ---------------------------------------------------------------------------
// Seis modelos de partida (0074): nascem em rascunho, marcados como
// ponto de partida, e nenhum abre coleta sem revisão e ativação do
// comando. A migration semeia os mesmos títulos no banco; aqui eles
// alimentam o demo e a conferência dos testes. Mostrar signatários
// nasce desligado nos seis, como aprovado: ligar é escolha do
// modelo, feita no interruptor antes de ativar.
// ---------------------------------------------------------------------------

export interface StarterTemplate {
  title: string;
  category: string;
  mode: SignatureTemplateMode;
  privacy_class: SignaturePrivacyClass;
  instruction: string;
  default_deadline_days: number;
  refuse_reason_required: boolean;
  show_signers: boolean;
  body: string;
  fields: SignatureField[];
}

const starterField = (
  key: string, label: string, type: SignatureFieldType,
  extra: Partial<SignatureField> = {},
): SignatureField => ({
  key, label, type, required: true, personal: false,
  visible_to_responsible: true, ...extra,
});
const nomeField = () => starterField('nome_completo', 'Nome completo',
  'texto_curto', { source: 'nome', personal: true });
const cienciaField = (label: string) => starterField('ciencia', label, 'aceite');

const REVISAR = 'Modelo de partida: revise o texto, os campos e os '
  + 'trechos entre colchetes com o comando antes de ativar.';

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    title: 'Ciência do Regulamento da competição',
    category: 'Ciência', mode: 'coletivo', privacy_class: 'interno',
    instruction: `${REVISAR} Leia o Regulamento vigente na aba `
      + 'Regulamento antes de assinar a ciência.',
    default_deadline_days: 14,
    refuse_reason_required: false, show_signers: false,
    body: 'Declaro que li o Regulamento da competição vigente para '
      + 'a temporada [ano da temporada], na versão indicada pelo '
      + 'comando da equipe, e que conheço as regras que valem para '
      + 'o meu subsistema e para a equipe toda.\n\n'
      + 'Comprometo-me a cumprir o Regulamento nas atividades da '
      + 'equipe e a procurar o comando quando tiver dúvida sobre '
      + 'uma regra, em vez de decidir sozinho em prova ou em '
      + 'inspeção.',
    fields: [
      nomeField(),
      starterField('subsistema', 'Subsistema', 'texto_curto',
        { source: 'subsistema' }),
      cienciaField('Li o Regulamento vigente e declaro ciência das regras'),
    ],
  },
  {
    title: 'Termo de uso da oficina e EPI',
    category: 'Termo', mode: 'individual', privacy_class: 'pessoal',
    instruction: `${REVISAR} Confira a lista de EPI exigido por `
      + 'atividade antes de ativar.',
    default_deadline_days: 7,
    refuse_reason_required: true, show_signers: false,
    body: 'Declaro que conheço as regras de uso da oficina da '
      + 'equipe e que só uso máquina, ferramenta e equipamento '
      + 'para os quais fui orientado.\n\n'
      + 'Comprometo-me a usar o equipamento de proteção individual '
      + 'exigido para cada atividade [listar o EPI por atividade], '
      + 'a manter a bancada organizada, a registrar a retirada de '
      + 'ferramentas e peças e a comunicar ao responsável qualquer '
      + 'dano, defeito ou risco que eu perceber.',
    fields: [
      nomeField(),
      starterField('curso', 'Curso', 'texto_curto',
        { required: false, source: 'curso' }),
      cienciaField('Declaro ciência das regras da oficina e do uso de EPI'),
    ],
  },
  {
    title: 'Lista de presença de reunião',
    category: 'Presença', mode: 'coletivo', privacy_class: 'interno',
    instruction: `${REVISAR} Ajuste o título da coleta com a data `
      + 'e a pauta da reunião ao abrir.',
    default_deadline_days: 3,
    refuse_reason_required: false, show_signers: false,
    body: 'Registro a minha presença na reunião da equipe '
      + 'realizada em [data da reunião], com a pauta indicada no '
      + 'título desta coleta.\n\n'
      + 'As decisões e os encaminhamentos ficam registrados na ata '
      + 'ou no canal oficial da equipe.',
    fields: [
      nomeField(),
      starterField('subsistema', 'Subsistema ou núcleo', 'texto_curto',
        { source: 'subsistema' }),
      cienciaField('Confirmo a minha presença nesta reunião'),
    ],
  },
  {
    title: 'Autorização de uso de imagem',
    category: 'Autorização', mode: 'individual',
    privacy_class: 'pessoal',
    instruction: `${REVISAR} Confirme com o comando os canais e o `
      + 'prazo de uso antes de ativar.',
    default_deadline_days: 14,
    refuse_reason_required: false, show_signers: false,
    body: 'Autorizo a equipe CalangoTec a usar a minha imagem, '
      + 'captada em atividades da equipe, nos canais oficiais da '
      + 'equipe [listar os canais] e em material de divulgação do '
      + 'projeto, sem finalidade comercial.\n\n'
      + 'Esta autorização vale para a temporada [ano da temporada] '
      + 'e pode ser revogada por escrito ao comando, com efeito '
      + 'para usos futuros.',
    fields: [
      nomeField(),
      starterField('autoriza', 'Autorizo o uso da minha imagem nos termos acima',
        'sim_nao'),
      cienciaField('Li os termos e registro a minha decisão acima'),
    ],
  },
  {
    title: 'Termo de viagem para competição',
    category: 'Termo', mode: 'individual', privacy_class: 'pessoal',
    instruction: `${REVISAR} Preencha competição, cidade e datas `
      + 'antes de ativar e confira o contato de emergência na ficha.',
    default_deadline_days: 10,
    refuse_reason_required: true, show_signers: false,
    body: 'Declaro ciência da viagem da equipe para a competição '
      + '[nome da competição], em [cidade], de [data de ida] a '
      + '[data de volta], e das regras de conduta, horários e '
      + 'responsabilidades definidos pelo comando para o período.\n\n'
      + 'Comprometo-me a portar documento de identificação, a '
      + 'seguir as orientações do responsável pela delegação e a '
      + 'comunicar qualquer problema de saúde ou imprevisto assim '
      + 'que ele acontecer. Meu contato de emergência é o que '
      + 'está na minha ficha da equipe.',
    fields: [
      nomeField(),
      starterField('telefone_viagem', 'Telefone para contato na viagem',
        'texto_curto', { personal: true }),
      cienciaField('Declaro ciência das regras da viagem e da delegação'),
    ],
  },
  {
    title: 'Entrega e devolução de ferramenta ou peça',
    category: 'Declaração', mode: 'individual',
    privacy_class: 'interno',
    instruction: `${REVISAR} Use uma coleta por entrega, com o item `
      + 'nomeado no título.',
    default_deadline_days: 7,
    refuse_reason_required: false, show_signers: false,
    body: 'Registro a entrega ou a devolução do item indicado '
      + 'abaixo, no estado descrito neste documento, entre mim e a '
      + 'equipe.\n\n'
      + 'Quem recebe fica responsável pela guarda e pelo uso '
      + 'correto do item até a devolução registrada.',
    fields: [
      nomeField(),
      starterField('item', 'Ferramenta ou peça', 'texto_curto'),
      starterField('movimento', 'Entrega ou devolução', 'escolha',
        { options: ['Recebi da equipe', 'Devolvi para a equipe'] }),
      starterField('estado_item', 'Estado do item', 'texto_longo',
        { required: false }),
      cienciaField('Confirmo o registro acima'),
    ],
  },
];

// ---------------------------------------------------------------------------
// Seed sintético do demo, marcado como demonstração. Fluxos funcionam
// localmente sobre este estado persistido no navegador.
// ---------------------------------------------------------------------------

export function assinaturasDemoSeed(
  memberIds: string[], now: Date = new Date(),
): AssinaturasState {
  const iso = (offsetDays: number) =>
    new Date(now.getTime() + offsetDays * 24 * 60 * 60 * 1000).toISOString();
  const responsible = memberIds[0] ?? 'demo-responsavel';
  const others = memberIds.slice(0, 6);
  const fields: SignatureField[] = [
    {
      key: 'nome_completo', label: 'Nome completo', type: 'texto_curto',
      required: true, source: 'nome', personal: true,
      visible_to_responsible: true,
    },
    {
      key: 'curso', label: 'Curso', type: 'texto_curto', required: false,
      source: 'curso', personal: false, visible_to_responsible: true,
    },
    {
      key: 'ciencia', label: 'Declaro ciência das regras da oficina',
      type: 'aceite', required: true, personal: false,
      visible_to_responsible: true,
    },
  ];
  const body = '[DEMO] Termo sintético de demonstração. A pessoa declara '
    + 'ciência das regras de uso da oficina, dos equipamentos de proteção '
    + 'e do registro de retirada de ferramentas. Este texto é fictício e '
    + 'serve só para exercitar o fluxo de assinatura no modo demonstração.';
  const template: SignatureTemplate = {
    id: 'demo-modelo-ciencia', title: '[DEMO] Ciência das regras da oficina',
    category: 'Ciência', mode: 'ambos', privacy_class: 'pessoal',
    status: 'ativo', require_password: false, refuse_reason_required: false,
    show_signers: false, instruction: 'Leia o texto e confirme os campos.',
    default_deadline_days: 7,
    retention_days: retentionDefaultDays('Ciência'),
    created_by: responsible,
    created_at: iso(-10), updated_at: iso(-10),
  };
  const version: SignatureTemplateVersion = {
    id: 'demo-modelo-ciencia-v1', template_id: template.id,
    version_number: 1, body, fields, content_hash: 'demo-hash-v1',
    created_by: responsible, created_at: iso(-10),
  };
  const campaign: SignatureCampaign = {
    id: 'demo-coleta-ciencia', template_id: template.id,
    template_version_id: version.id,
    title: '[DEMO] Ciência das regras da oficina', category: 'Ciência',
    mode: 'coletivo', privacy_class: 'pessoal', status: 'aberta',
    responsible_id: responsible, deadline_at: iso(2),
    completion_rule: 'todos', require_password: false,
    refuse_reason_required: false, show_signers: false,
    body_snapshot: body, fields_snapshot: fields,
    content_hash: 'demo-hash-coleta', verification_code: 'DEMO0001',
    source_kind: 'modelo', audience_description: 'Demonstração sintética',
    instruction: 'Leia o texto e confirme os campos.',
    retention_until: iso(1825),
    created_by: responsible, created_at: iso(-3), updated_at: iso(-3),
  };
  const participants: SignatureParticipant[] = others.map((memberId, index) => ({
    id: `demo-participacao-${index + 1}`,
    campaign_id: campaign.id, member_id: memberId,
    status: index === others.length - 1 && others.length > 2
      ? 'assinado' : 'aguardando',
    signed_at: index === others.length - 1 && others.length > 2
      ? iso(-1) : null,
    downloaded_at: index === others.length - 1 && others.length > 2
      ? iso(-2) : null,
    uploaded_at: index === others.length - 1 && others.length > 2
      ? iso(-1) : null,
    created_at: iso(-3), updated_at: iso(-3),
  }));
  const signed = participants.find((p) => p.status === 'assinado');
  const starters: SignatureTemplate[] = STARTER_TEMPLATES.map(
    (starter, index) => ({
      id: `demo-partida-${index + 1}`,
      title: starter.title, category: starter.category,
      mode: starter.mode, privacy_class: starter.privacy_class,
      status: 'rascunho' as const, require_password: false,
      refuse_reason_required: starter.refuse_reason_required,
      show_signers: starter.show_signers,
      instruction: starter.instruction,
      default_deadline_days: starter.default_deadline_days,
      retention_days: retentionDefaultDays(starter.category),
      is_starter: true, created_by: responsible,
      created_at: iso(-9), updated_at: iso(-9),
    }));
  const starterVersions: SignatureTemplateVersion[] =
    STARTER_TEMPLATES.map((starter, index) => ({
      id: `demo-partida-${index + 1}-v1`,
      template_id: `demo-partida-${index + 1}`,
      version_number: 1, body: starter.body, fields: starter.fields,
      instruction: starter.instruction,
      content_hash: `demo-hash-partida-${index + 1}`,
      created_by: responsible, created_at: iso(-9),
    }));
  return {
    templates: [template, ...starters],
    versions: [version, ...starterVersions],
    campaigns: [campaign],
    participants,
    responses: signed ? [{
      id: 'demo-resposta-1', participant_id: signed.id,
      campaign_id: campaign.id, member_id: signed.member_id,
      answers: { nome_completo: 'Pessoa de demonstração', ciencia: true },
      is_draft: false, created_at: iso(-1), updated_at: iso(-1),
    }] : [],
    signatures: signed ? [{
      id: 'demo-assinatura-1', participant_id: signed.id,
      campaign_id: campaign.id, member_id: signed.member_id,
      method: 'gov_br', typed_name: null,
      strokes: null, acceptance_text: ACEITE_TEXTO, signed_at: iso(-1),
      file_id: 'demo-arquivo-assinado',
      content_hash: 'demo-hash-arquivo-assinado',
      verification_code: 'DEMO0001',
    }] : [],
    files: signed ? [{
      id: 'demo-arquivo-assinado', campaign_id: campaign.id,
      participant_id: signed.id, kind: 'assinado_gov',
      storage_path: 'demo/assinado-gov.pdf',
      content_hash: 'demo-hash-arquivo-assinado',
      created_by: signed.member_id, created_at: iso(-1),
    }] : [],
    events: [{
      id: 'demo-evento-1', campaign_id: campaign.id, actor_id: responsible,
      event_type: 'coleta_aberta', detail: 'Coleta sintética de demonstração.',
      created_at: iso(-3),
    }],
  };
}
