// Repositório de Ideias (RIC) da CalangoTec: configuração e lógica pura.
//
// Desde a 0058 (R1+R2 da revisão de automação) o Calangoverso é a fonte
// única do processo: submissão e adoção internas com autor e adotante
// vinculados ao membro, categorias em dois eixos, custo estimado,
// importação conferida da planilha, campos do template, checklist dos
// avaliadores, pauta no Calendário, decisão e feedbacks na ideia e
// materiais anexados no bucket privado. As URLs externas abaixo são os
// destinos históricos do site antigo, preservados só como arquivo: para
// apontar para novos documentos, altere só esta constante.

import type {
  Idea, IdeaAttachment, IdeaStatus, RicChangeType, RicImpact, RicRole,
} from './types';

export const RIC_URLS = {
  /** Botão "Template de apresentação" (Google Apresentações). */
  templateApresentacao:
    'https://docs.google.com/presentation/d/1W7qlaq6e1NzWfyH3Atkqgl5aBq-tAE03-EUe-w4WvS0/edit?usp=sharing',
  /** Botão "RIC atual" (planilha do repositório). */
  ricAtual:
    'https://docs.google.com/spreadsheets/d/1-abAHYaPErN4qozu951Q9OV1LftkReKZcZPCLG1KxK8/edit?usp=sharing',
  /** Botão "Materiais RIC" (pasta do Google Drive). */
  materiais:
    'https://drive.google.com/drive/folders/1NNovgWxB7PLdoWn7ZlHnxzn-zIwhd5P5?usp=drive_link',
  /** Botão "Agenda e ata" (planilha). */
  agendaAta:
    'https://docs.google.com/spreadsheets/d/1Bsq5rmPK15sb90b5r_uCJfpv3X4Dgd6A0HdYcQi9bzU/edit?usp=sharing',
  /** Formulário incorporado "Submeter RIC" (exige login institucional). */
  formularioSubmeter:
    'https://docs.google.com/forms/d/e/1FAIpQLSfCJmQwB35Krv5_J5c3nZTOAy2T5kgsmJ1Bt-8jRzs4T1vX-w/viewform',
  /** Formulário incorporado "Adote uma ideia" (aberto). */
  formularioAdotar:
    'https://docs.google.com/forms/d/e/1FAIpQLSehyScbC5pVOzf6fCe5huMADCNkoQsi9LtimYb6w-sWbiWpUw/viewform',
} as const;

/** Os 4 botões amarelos do site atual, nesta ordem e com estes rótulos. */
export const RIC_BUTTONS = [
  { label: 'Template de apresentação', href: RIC_URLS.templateApresentacao },
  { label: 'RIC atual', href: RIC_URLS.ricAtual },
  { label: 'Materiais RIC', href: RIC_URLS.materiais },
  { label: 'Agenda e ata', href: RIC_URLS.agendaAta },
] as const;


/** Acordeão "Fluxo de uso do RIC": processo dentro do sistema (R1/R2). */
export const RIC_FLOW_STEPS = [
  {
    title: 'Submissão ou adoção',
    body: 'Submeta aqui: autor, cargo e subsistema vêm do seu perfil e a ideia nasce numerada, em espera. Para adotar, use Adotar ideia na lista: o status muda na hora.',
  },
  {
    title: 'Avaliação inicial',
    body: 'A ideia fica em espera, visível para a equipe, com o relógio de envelhecimento correndo. Aos 25 dias o aviso aparece; aos 30, vira Velha.',
  },
  {
    title: 'Desenvolvimento e apresentação',
    body: 'Adotada, a ideia entra em Desenvolvimento. Preencha os campos do template, anexe os materiais e reserve a apresentação: a pauta da reunião sai daqui para o Calendário.',
  },
  {
    title: 'Decisão em reunião',
    body: 'A decisão é registrada na ideia: aprovada para Execução, rejeitada com motivo ou de volta para Desenvolvimento com os ajustes pedidos. Os feedbacks ficam no histórico.',
  },
  {
    title: 'Implementação ou encerramento',
    body: 'Concluída, a ideia sai para Implementadas com materiais e história completos. Os links antigos do Google ficam só como arquivo histórico.',
  },
] as const;

// ---------------------------------------------------------------------------
// Status e cargos do RIC
// ---------------------------------------------------------------------------

export const RIC_STATUS_LABELS: Record<IdeaStatus, string> = {
  em_espera: 'Em espera',
  desenvolvimento: 'Desenvolvimento',
  execucao: 'Execução',
  velha: 'Velha',
  implementada: 'Implementada',
  rejeitada: 'Rejeitada',
};

export const RIC_CHANGE_TYPE_LABELS: Record<RicChangeType, string> = {
  design_projeto: 'Alteração/criação de design/projeto',
  processo: 'Alteração/criação de processo',
  ferramenta_dispositivo: 'Alteração/criação de ferramenta/dispositivo',
  politica_estatuto: 'Alteração/criação de política/estatuto',
};

export const RIC_CHANGE_TYPES = Object.keys(
  RIC_CHANGE_TYPE_LABELS) as RicChangeType[];

export const RIC_IMPACT_LABELS: Record<RicImpact, string> = {
  custo: 'Custo',
  performance: 'Performance',
  marketing: 'Marketing',
  qualidade: 'Qualidade',
  manufatura: 'Manufatura',
  organizacional: 'Organizacional',
};

export const RIC_IMPACTS = Object.keys(RIC_IMPACT_LABELS) as RicImpact[];

/** Transições guardadas do processo (0058): o banco repete a regra.
 *  Velha gravada e rejeitada podem ser reativadas para Em espera. */
export const RIC_TRANSITIONS: Record<IdeaStatus, IdeaStatus[]> = {
  em_espera: ['desenvolvimento', 'velha', 'rejeitada'],
  desenvolvimento: ['execucao', 'em_espera', 'rejeitada'],
  execucao: ['implementada', 'desenvolvimento'],
  velha: ['em_espera', 'desenvolvimento', 'rejeitada'],
  implementada: [],
  rejeitada: ['em_espera'],
};

export function canTransitionRic(from: IdeaStatus, to: IdeaStatus): boolean {
  return from === to || RIC_TRANSITIONS[from].includes(to);
}

/** Cargos dos formulários do RIC (autor e adotante). */
export const RIC_ROLE_LABELS: Record<RicRole, string> = {
  trainee: 'Trainee',
  membro: 'Membro',
  lider: 'Líder',
  gerente: 'Gerente',
  capitao: 'Capitão',
};

export const RIC_ROLES = Object.keys(RIC_ROLE_LABELS) as RicRole[];

/** Regra do fluxo: 30 dias em “Em espera” sem evoluir → “Velha”. */
export const RIC_WAITING_DAYS_LIMIT = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Dias inteiros desde que a ideia entrou em “Em espera”. */
export function ricWaitingDays(
  idea: Pick<Idea, 'waiting_since' | 'created_at'>,
  now: Date = new Date(),
): number {
  const since = new Date(idea.waiting_since ?? idea.created_at).getTime();
  if (!Number.isFinite(since)) return 0;
  return Math.max(0, Math.floor((now.getTime() - since) / DAY_MS));
}

/**
 * Status EFETIVO exibido: “Velha” é derivada — ideia gravada como
 * “Em espera” há 30 dias ou mais aparece como “Velha” sem precisar de
 * rotina manual. Os demais status são os gravados.
 */
export function effectiveRicStatus(
  idea: Pick<Idea, 'status' | 'waiting_since' | 'created_at'>,
  now: Date = new Date(),
): IdeaStatus {
  if (idea.status === 'em_espera' && ricWaitingDays(idea, now) >= RIC_WAITING_DAYS_LIMIT) {
    return 'velha';
  }
  return idea.status;
}

export function isRicImplemented(
  idea: Pick<Idea, 'status' | 'waiting_since' | 'created_at'>,
  now: Date = new Date(),
): boolean {
  return effectiveRicStatus(idea, now) === 'implementada';
}

/** Separa a lista ativa da aba “Implementadas” (como no fluxo do RIC). */
export function splitRicIdeas<T extends Pick<Idea, 'status' | 'waiting_since' | 'created_at'>>(
  ideas: T[],
  now: Date = new Date(),
): { active: T[]; implemented: T[] } {
  const active: T[] = [];
  const implemented: T[] = [];
  for (const idea of ideas) {
    (isRicImplemented(idea, now) ? implemented : active).push(idea);
  }
  return { active, implemented };
}

/** Próximo Nº do RIC (modo demo; no Supabase quem atribui é a sequence). */
export function nextRicNumber(ideas: Pick<Idea, 'ric_number'>[]): number {
  return ideas.reduce((max, i) => Math.max(max, i.ric_number ?? 0), 0) + 1;
}

/** Ideia pode ser adotada? Em espera/Velha, ou em Desenvolvimento sem adotante. */
export function canAdoptRicIdea(
  idea: Pick<Idea, 'status' | 'waiting_since' | 'created_at' | 'adopter_name'>,
  now: Date = new Date(),
): boolean {
  const status = effectiveRicStatus(idea, now);
  return status === 'em_espera' || status === 'velha'
    || (status === 'desenvolvimento' && !idea.adopter_name);
}

/**
 * Patch da adoção (mesma regra da RPC `adopt_idea` da migration 0007):
 * registra adotante (nome + cargo + data) e move para “Desenvolvimento”.
 */
export function adoptRicIdeaPatch(
  adopterName: string,
  adopterRole: RicRole,
  now: Date = new Date(),
  adopterId?: string | null,
): Pick<Idea, 'status' | 'adopter_id' | 'adopter_name' | 'adopter_role' | 'adopted_at'> {
  const name = adopterName.trim();
  if (!name) throw new Error('Informe Nome e Sobrenome de quem adota.');
  if (!RIC_ROLES.includes(adopterRole)) throw new Error('Informe o Cargo de quem adota.');
  return {
    status: 'desenvolvimento',
    adopter_id: adopterId ?? null,
    adopter_name: name,
    adopter_role: adopterRole,
    adopted_at: now.toISOString(),
  };
}

/**
 * Migração dos status genéricos antigos (migration 0006) para os do RIC —
 * mesmo mapeamento aplicado pela migration 0007 no banco:
 *   nova       → em_espera       (recém-registrada, aguardando triagem)
 *   em_analise → desenvolvimento (já sendo trabalhada/avaliada)
 *   aprovada   → execucao        (aprovada em reunião entra em prática)
 *   arquivada  → velha           (saiu de circulação sem implementar)
 */
export const LEGACY_IDEA_STATUS_MAP: Record<string, IdeaStatus> = {
  nova: 'em_espera',
  em_analise: 'desenvolvimento',
  aprovada: 'execucao',
  arquivada: 'velha',
};

export function mapLegacyIdeaStatus(status: string): IdeaStatus {
  if (status in RIC_STATUS_LABELS) return status as IdeaStatus;
  return LEGACY_IDEA_STATUS_MAP[status] ?? 'em_espera';
}

// ---------------------------------------------------------------------------
// Envelhecimento com aviso (R1) e checklist dos avaliadores (R2)
// ---------------------------------------------------------------------------

/** Aviso antes de virar Velha: a partir de 25 dias em espera. */
export const RIC_AGING_WARNING_DAYS = 25;

export type RicAging = 'ok' | 'aviso' | 'velha';

export function ricAging(
  idea: Pick<Idea, 'status' | 'waiting_since' | 'created_at'>,
  now: Date = new Date(),
): RicAging {
  if (idea.status !== 'em_espera') return 'ok';
  const days = ricWaitingDays(idea, now);
  if (days >= RIC_WAITING_DAYS_LIMIT) return 'velha';
  if (days >= RIC_AGING_WARNING_DAYS) return 'aviso';
  return 'ok';
}

export interface RicChecklistItem {
  key: string; label: string; done: boolean;
}

/** Checklist dos avaliadores (ideia nº 16): conferência automática do
 *  que a apresentação precisa, a partir dos campos do template. */
export function ricChecklist(
  idea: Idea,
  attachments: Pick<IdeaAttachment, 'idea_id' | 'kind'>[],
): RicChecklistItem[] {
  const mine = attachments.filter((a) => a.idea_id === idea.id);
  const filled = (value?: string | null) => Boolean(value?.trim());
  return [
    { key: 'categoria', label: 'Tipo da alteração declarado', done: Boolean(idea.change_type) },
    { key: 'impacto', label: 'Categoria de impacto declarada', done: (idea.impact_categories ?? []).length > 0 },
    { key: 'objetivo', label: 'Objetivo preenchido', done: filled(idea.objective) },
    { key: 'passos', label: 'Mapeamento da ação em passos', done: filled(idea.action_steps) },
    { key: 'proximos', label: 'Próximos passos preenchidos', done: filled(idea.next_steps) },
    { key: 'assistencia', label: 'Assistência necessária declarada', done: filled(idea.assistance_needed) },
    { key: 'custo', label: 'Custo estimado declarado', done: idea.estimated_cost !== null && idea.estimated_cost !== undefined },
    { key: 'prazo', label: 'Data de implementação pretendida', done: filled(idea.implementation_date) },
    { key: 'material', label: 'Material anexado', done: mine.length > 0 },
    { key: 'apresentacao', label: 'Apresentação reservada', done: Boolean(idea.presentation_event_id) },
  ];
}

export function ricChecklistReady(items: RicChecklistItem[]): boolean {
  return items.every((item) => item.done);
}

// ---------------------------------------------------------------------------
// Importação conferida da planilha (R1): leitura pura com prévia humana.
// Aceita o CSV exportado das abas da planilha RIC (principal,
// Implementadas, Rejeitadas e respostas). Nada grava aqui: quem grava é
// a RPC import_ric_ideas depois da confirmação, idempotente pelo Nº.
// ---------------------------------------------------------------------------

export interface RicImportRow {
  ric_number: number | null;
  /** Identidade da linha sem número oficial, para reimportação
   *  idempotente. Linhas numeradas usam o próprio número. */
  import_key: string | null;
  title: string;
  description: string | null;
  created_at: string | null;
  author_name: string | null;
  author_role: RicRole | null;
  status: IdeaStatus;
  adopter_name: string | null;
  change_type: RicChangeType | null;
  impact_categories: RicImpact[];
  estimated_cost: number | null;
  error: string | null;
}

const normalizeHeader = (value: string) => value
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Chave determinística da linha sem número: título, autor, data e
 *  descrição normalizados. A mesma linha exportada de novo gera a
 *  mesma chave; mudar esses campos na planilha cria outra identidade,
 *  limite declarado da prévia humana. */
export function ricImportKey(row: {
  ric_number: number | null;
  title: string;
  description: string | null;
  created_at: string | null;
  author_name: string | null;
}): string | null {
  if (row.ric_number !== null) return null;
  const parts = [
    normalizeHeader(row.title),
    normalizeHeader(row.author_name ?? ''),
    (row.created_at ?? '').slice(0, 10),
    normalizeHeader(row.description ?? ''),
  ];
  return `ric-sem-numero:${parts.join('|')}`;
}

const HEADER_ALIASES: Record<string, string[]> = {
  ric_number: ['n', 'no', 'numero', 'n do ric', 'numero do ric', 'ric'],
  title: ['titulo', 'nome da ideia', 'ideia', 'nome'],
  description: ['descricao', 'descricao breve', 'descricao breve da ideia'],
  created_at: ['data de criacao', 'data', 'carimbo de data hora', 'criacao'],
  author_name: ['nome do criador', 'criador', 'autor', 'seu nome e sobrenome',
    'nome e sobrenome'],
  author_role: ['cargo', 'seu cargo'],
  status: ['status', 'estagio', 'situacao'],
  adopter_name: ['desenvolvedor', 'adotante', 'responsavel'],
  change_type: ['categoria', 'tipo', 'sua ideia se encaixa em qual alternativa',
    'tipo da alteracao'],
  impact_categories: ['impacto', 'categorias de impacto', 'categorias'],
  estimated_cost: ['custo', 'custo estimado', 'investimento'],
};

function parseImportStatus(value: string): IdeaStatus {
  const v = normalizeHeader(value);
  if (v.startsWith('desenvolvimento')) return 'desenvolvimento';
  if (v.startsWith('execucao')) return 'execucao';
  if (v.startsWith('velha')) return 'velha';
  if (v.startsWith('implementada')) return 'implementada';
  if (v.startsWith('rejeitada')) return 'rejeitada';
  return 'em_espera';
}

function parseImportRole(value: string): RicRole | null {
  const v = normalizeHeader(value);
  if (v.startsWith('trainee')) return 'trainee';
  if (v.startsWith('lider')) return 'lider';
  if (v.startsWith('gerente')) return 'gerente';
  if (v.startsWith('capita')) return 'capitao';
  if (v.startsWith('membro')) return 'membro';
  return null;
}

function parseImportChangeType(value: string): RicChangeType | null {
  const v = normalizeHeader(value);
  if (!v) return null;
  if (v.includes('design') || v.includes('projeto')) return 'design_projeto';
  if (v.includes('processo')) return 'processo';
  if (v.includes('ferramenta') || v.includes('dispositivo')) {
    return 'ferramenta_dispositivo';
  }
  if (v.includes('politica') || v.includes('estatuto')) return 'politica_estatuto';
  return null;
}

function parseImportImpacts(value: string): RicImpact[] {
  const v = normalizeHeader(value);
  return RIC_IMPACTS.filter((impact) =>
    v.includes(normalizeHeader(RIC_IMPACT_LABELS[impact])));
}

function parseImportDate(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  const br = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (br) {
    const year = br[3].length === 2 ? `20${br[3]}` : br[3];
    const iso = `${year}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`;
    return Number.isNaN(Date.parse(iso)) ? null : `${iso}T12:00:00.000Z`;
  }
  const parsed = Date.parse(v);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

function parseImportCost(value: string): number | null {
  const v = value.replace(/[^\d.,-]/g, '').trim();
  if (!v) return null;
  const normalized = v.includes(',')
    ? v.replace(/\./g, '').replace(',', '.')
    : v;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** Lê as linhas do CSV já parseado (lib/csv.ts) e devolve a prévia. */
export function parseRicImport(rows: string[][]): RicImportRow[] {
  if (rows.length < 2) return [];
  const headers = rows[0].map(normalizeHeader);
  const column = (field: string) => {
    const aliases = HEADER_ALIASES[field];
    return headers.findIndex((h) => aliases.includes(h));
  };
  const idx = Object.fromEntries(
    Object.keys(HEADER_ALIASES).map((field) => [field, column(field)]));
  const cell = (row: string[], field: string) =>
    (idx[field] >= 0 ? (row[idx[field]] ?? '').trim() : '');
  return rows.slice(1)
    .filter((row) => row.some((c) => c.trim() !== ''))
    .map((row) => {
      const numberRaw = cell(row, 'ric_number').replace(/\D/g, '');
      const ricNumber = numberRaw ? Number(numberRaw) : null;
      const title = cell(row, 'title');
      const error = !title
        ? 'Sem título: linha não importável.'
        : ricNumber !== null && (!Number.isInteger(ricNumber) || ricNumber < 1)
          ? 'Nº do RIC inválido.'
          : null;
      const parsed = {
        ric_number: ricNumber,
        title,
        description: cell(row, 'description') || null,
        created_at: parseImportDate(cell(row, 'created_at')),
        author_name: cell(row, 'author_name') || null,
        author_role: parseImportRole(cell(row, 'author_role')),
        status: parseImportStatus(cell(row, 'status')),
        adopter_name: cell(row, 'adopter_name') || null,
        change_type: parseImportChangeType(cell(row, 'change_type')),
        impact_categories: parseImportImpacts(cell(row, 'impact_categories')),
        estimated_cost: parseImportCost(cell(row, 'estimated_cost')),
        error,
      };
      return { ...parsed, import_key: ricImportKey(parsed) };
    });
}

export type RicImportAction = 'criar' | 'atualizar' | 'erro';

/** Classifica a prévia contra números oficiais e chaves sem número
 *  que já existem. */
export function ricImportAction(
  row: RicImportRow,
  existingNumbers: ReadonlySet<number>,
  existingKeys: ReadonlySet<string> = new Set(),
): RicImportAction {
  if (row.error) return 'erro';
  if (row.ric_number !== null) {
    return existingNumbers.has(row.ric_number) ? 'atualizar' : 'criar';
  }
  return row.import_key && existingKeys.has(row.import_key)
    ? 'atualizar'
    : 'criar';
}
