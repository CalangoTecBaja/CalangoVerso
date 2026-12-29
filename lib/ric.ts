// Repositório de Ideias (RIC) da CalangoTec: configuração e lógica pura.
//
// Desde a 0058 (R1+R2 da revisão de automação) o Calangoverso é a fonte
// única do processo: submissão e adoção internas com autor e adotante
// vinculados ao membro, categorias em dois eixos (tipo pelo que a ideia entrega e
// benefício esperado com teto de 2, desde a 0071), custo estimado,
// importação conferida da planilha, campos do template, checklist dos
// avaliadores, pauta no Calendário, decisão e feedbacks na ideia e
// materiais anexados no bucket privado. Do arquivo antigo restou um
// único link visível, a pasta de materiais no Drive, só como arquivo
// histórico: formulários e planilhas externas saíram do fluxo, e a
// planilha do RIC agora é exportada pelo sistema, atualizada, no
// mesmo molde (lib/ric-exportacao.ts).

import type {
  Idea, IdeaAttachment, IdeaStatus, RicBenefit, RicChangeType, RicImpact,
  RicRole,
} from './types';

export const RIC_URLS = {
  /** Botão "Materiais RIC" (pasta do Google Drive, arquivo histórico). */
  materiais:
    'https://drive.google.com/drive/folders/1NNovgWxB7PLdoWn7ZlHnxzn-zIwhd5P5?usp=drive_link',
} as const;

/** Único botão do arquivo histórico: a pasta de materiais no Drive. */
export const RIC_BUTTONS = [
  { label: 'Materiais RIC', href: RIC_URLS.materiais },
] as const;


/** Bloco "Como funciona o RIC" no topo da aba: o processo inteiro
 *  vive no Calangoverso (fonte única desde a 0058). */
export const RIC_FLOW_STEPS = [
  {
    title: 'Submeta ou adote',
    body: 'Submeta aqui: autor, cargo e subsistema vêm do seu perfil e a ideia nasce numerada, em espera. Descreva a ideia, declare o tipo pelo que ela entrega, o benefício esperado (até 2) e o custo estimado, se houver. Para adotar, use Adotar ideia na lista: o status muda na hora para Desenvolvimento.',
  },
  {
    title: 'Acompanhe a espera',
    body: 'Em espera, a ideia fica visível para a equipe e pode receber apoios. Aos 25 dias aparece o aviso de envelhecimento; aos 30, ela vira Velha. Apoiar ou adotar recomeça o relógio.',
  },
  {
    title: 'Desenvolva e apresente',
    body: 'Nos detalhes, preencha os campos do template, acompanhe o checklist dos avaliadores, anexe os materiais da ideia e reserve a apresentação: a pauta da reunião sai daqui para o Calendário.',
  },
  {
    title: 'Decisão em reunião',
    body: 'A decisão fica registrada na própria ideia: aprovada segue para Execução, ajustes voltam para Desenvolvimento e rejeitada guarda o motivo. Os feedbacks da reunião ficam no histórico.',
  },
  {
    title: 'Implemente e feche',
    body: 'Concluída, a ideia sai para Implementadas com materiais e história completos. A planilha do RIC é exportada daqui, atualizada e no molde antigo, pelo menu Planilha. A pasta de materiais no Drive restou só como arquivo histórico.',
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

/** Tipo da ideia (0071): o que a ideia entrega, escolha única. O
 *  rótulo é curto de propósito: cabe no seletor, no botão e na pill. */
export const RIC_CHANGE_TYPE_LABELS: Record<RicChangeType, string> = {
  carro: 'Carro',
  oficina: 'Oficina',
  processo_gestao: 'Processo e gestão',
  conhecimento: 'Conhecimento',
  pessoas_regras: 'Pessoas e regras',
  comunidade: 'Comunidade',
};

export const RIC_CHANGE_TYPES = Object.keys(
  RIC_CHANGE_TYPE_LABELS) as RicChangeType[];

/** Rótulo curto para pill de card e detalhe: hoje é o mesmo do tipo,
 *  porque os seis nomes já são curtos. */
export const RIC_CHANGE_TYPE_SHORT_LABELS: Record<RicChangeType, string> = {
  ...RIC_CHANGE_TYPE_LABELS,
};

/** O que entra em cada tipo, para o formulário ensinar o critério. */
export const RIC_CHANGE_TYPE_EXAMPLES: Record<RicChangeType, string> = {
  carro: 'Peça, sistema ou material do veículo',
  oficina: 'Ferramenta, gabarito, bancada, compra e organização física',
  processo_gestao: 'Rotina, reunião, fluxo, cronograma, compras e o próprio RIC',
  conhecimento: 'Manual, treinamento, registro, dado e ferramenta de estudo',
  pessoas_regras: 'Seleção, avaliação, estatuto, auxílio e estrutura da equipe',
  comunidade: 'Torcida, escolas, divulgação e ação social',
};

/** Regra de desempate do tipo, em uma linha de ajuda no formulário. */
export const RIC_CHANGE_TYPE_HELP =
  'Na dúvida, escolha pelo que fica pronto quando a ideia termina, não pelo meio de fazer.';

/** Pergunta que guia a descrição obrigatória, por tipo. */
export const RIC_DESCRIPTION_PROMPTS: Record<RicChangeType, string> = {
  carro: 'O que muda no carro e em qual prova ajuda?',
  oficina: 'O que fica pronto e onde fica guardado?',
  processo_gestao: 'Qual rotina muda e quem passa a fazer o quê?',
  conhecimento: 'O que fica registrado e quem usa para aprender?',
  pessoas_regras: 'Qual regra muda e quem aprova?',
  comunidade: 'Quem é alcançado e o que acontece na ação?',
};

/** Benefício esperado (0071): por que vale fazer, opcional, até 2.
 *  Qualidade inclui segurança e confiabilidade. */
export const RIC_BENEFIT_LABELS: Record<RicBenefit, string> = {
  performance: 'Performance',
  custo: 'Custo',
  qualidade: 'Qualidade',
  tempo: 'Tempo',
  formacao: 'Formação',
  visibilidade: 'Visibilidade',
};

export const RIC_BENEFITS = Object.keys(RIC_BENEFIT_LABELS) as RicBenefit[];

/** Significado curto de cada benefício, para o formulário mostrar
 *  um de cada vez na linha do título, sem parágrafo permanente. */
export const RIC_BENEFIT_HINTS: Record<RicBenefit, string> = {
  performance: 'Carro mais rápido na prova',
  custo: 'Menos gasto para a equipe',
  qualidade: 'Segurança e confiabilidade',
  tempo: 'Equipe ganha horas de trabalho',
  formacao: 'Gente aprende fazendo',
  visibilidade: 'Equipe aparece para fora',
};

/** Teto de marcações do benefício: obriga a dizer o principal. */
export const RIC_BENEFIT_MAX = 2;

/**
 * Título que parece genérico (F1 do formulário enxuto): o aviso
 * contra ideia genérica só aparece nesses casos, em vez de ocupar
 * espaço permanente. Título vazio não avisa, porque o placeholder
 * já ensina e a obrigatoriedade cobra na hora de salvar. Aviso não
 * bloqueia nada: é só um empurrão para nomear a entrega concreta.
 * Parece genérico quando é curto demais (até duas palavras) ou
 * quando começa com verbo vago e continua curto (até quatro
 * palavras), como "melhorar capacitação". Verbo vago com entrega
 * nomeada depois não avisa.
 */
export function ricTitleLooksGeneric(title: string): boolean {
  const words = title
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    .split(' ').filter(Boolean);
  if (words.length === 0) return false;
  if (words.length <= 2) return true;
  const vagueStarts = new Set([
    'melhorar', 'melhoria', 'aprimorar', 'otimizar', 'aperfeicoar',
    'organizar', 'organizacao', 'arrumar', 'ajeitar',
  ]);
  return words.length <= 4 && vagueStarts.has(words[0]);
}

/** Nomes antigos do eixo, mantidos para quem ainda lê a coluna
 *  impact_categories com o vocabulário da 0058. */
export const RIC_IMPACT_LABELS: Record<RicImpact, string> = RIC_BENEFIT_LABELS;

export const RIC_IMPACTS = RIC_BENEFITS;

/** Tradução do vocabulário antigo para a taxonomia da 0071. Tipo
 *  antigo não tinha correspondência exata (ferramenta e processo eram
 *  baldes residuais): a conversão genérica abaixo é só para ideia fora
 *  das 53 reclassificadas pelo apêndice, e a triagem confere. */
export const RIC_LEGACY_CHANGE_TYPE_MAP: Record<string, RicChangeType> = {
  design_projeto: 'carro',
  processo: 'processo_gestao',
  ferramenta_dispositivo: 'oficina',
  politica_estatuto: 'pessoas_regras',
};

export function mapLegacyRicChangeType(
  value?: string | null,
): RicChangeType | null {
  if (!value) return null;
  if (value in RIC_CHANGE_TYPE_LABELS) return value as RicChangeType;
  return RIC_LEGACY_CHANGE_TYPE_MAP[value] ?? null;
}

/** Benefício antigo convertido: marketing vira visibilidade,
 *  organizacional vira tempo e manufatura sai do eixo (virou o tipo
 *  Oficina), por isso devolve null para ela. */
export const RIC_LEGACY_BENEFIT_MAP: Record<string, RicBenefit | null> = {
  performance: 'performance',
  custo: 'custo',
  qualidade: 'qualidade',
  marketing: 'visibilidade',
  organizacional: 'tempo',
  manufatura: null,
};

export function mapLegacyRicBenefit(
  value?: string | null,
): RicBenefit | null {
  if (!value) return null;
  if (value in RIC_BENEFIT_LABELS) return value as RicBenefit;
  return RIC_LEGACY_BENEFIT_MAP[value] ?? null;
}

/** Normaliza benefícios de qualquer vocabulário: traduz, tira
 *  repetido e corta no teto de 2, na ordem em que foram declarados. */
export function normalizeRicBenefits(
  values: readonly (string | null | undefined)[],
): RicBenefit[] {
  const out: RicBenefit[] = [];
  for (const value of values) {
    const benefit = mapLegacyRicBenefit(value);
    if (benefit && !out.includes(benefit)) out.push(benefit);
    if (out.length >= RIC_BENEFIT_MAX) break;
  }
  return out;
}

/**
 * Reclassificação das 53 ideias da planilha 2026.2 na taxonomia da
 * 0071, conferida pelo título e pela descrição (apêndice da revisão
 * de tipos). `old` é o tipo declarado na submissão original, quando
 * existia; ele continua no histórico da ideia depois da migration.
 * A importação usa esta tabela para planilha antiga não desfazer a
 * classificação conferida ao reimportar pelo número oficial.
 */
export const RIC_CLASSIFICATION_53: Record<
  number, { old: string | null; next: RicChangeType }
> = {
  1: { old: null, next: 'processo_gestao' },
  2: { old: null, next: 'pessoas_regras' },
  3: { old: null, next: 'oficina' },
  4: { old: null, next: 'carro' },
  5: { old: null, next: 'processo_gestao' },
  6: { old: null, next: 'processo_gestao' },
  7: { old: null, next: 'processo_gestao' },
  8: { old: null, next: 'pessoas_regras' },
  9: { old: null, next: 'pessoas_regras' },
  10: { old: null, next: 'carro' },
  11: { old: null, next: 'oficina' },
  12: { old: null, next: 'conhecimento' },
  13: { old: null, next: 'conhecimento' },
  14: { old: null, next: 'oficina' },
  15: { old: null, next: 'conhecimento' },
  16: { old: null, next: 'processo_gestao' },
  17: { old: null, next: 'carro' },
  18: { old: null, next: 'carro' },
  19: { old: null, next: 'processo_gestao' },
  20: { old: null, next: 'processo_gestao' },
  21: { old: null, next: 'pessoas_regras' },
  22: { old: null, next: 'conhecimento' },
  23: { old: null, next: 'processo_gestao' },
  24: { old: null, next: 'oficina' },
  25: { old: null, next: 'carro' },
  26: { old: null, next: 'conhecimento' },
  27: { old: null, next: 'oficina' },
  28: { old: null, next: 'oficina' },
  29: { old: null, next: 'processo_gestao' },
  30: { old: null, next: 'carro' },
  31: { old: null, next: 'oficina' },
  32: { old: null, next: 'conhecimento' },
  33: { old: null, next: 'oficina' },
  34: { old: null, next: 'oficina' },
  35: { old: null, next: 'carro' },
  36: { old: 'ferramenta_dispositivo', next: 'oficina' },
  37: { old: 'processo', next: 'comunidade' },
  38: { old: 'politica_estatuto', next: 'pessoas_regras' },
  39: { old: 'ferramenta_dispositivo', next: 'oficina' },
  40: { old: 'design_projeto', next: 'carro' },
  41: { old: 'ferramenta_dispositivo', next: 'oficina' },
  42: { old: 'ferramenta_dispositivo', next: 'processo_gestao' },
  43: { old: 'ferramenta_dispositivo', next: 'conhecimento' },
  44: { old: 'ferramenta_dispositivo', next: 'processo_gestao' },
  45: { old: 'processo', next: 'processo_gestao' },
  46: { old: 'processo', next: 'oficina' },
  47: { old: 'ferramenta_dispositivo', next: 'oficina' },
  48: { old: 'design_projeto', next: 'carro' },
  49: { old: 'design_projeto', next: 'carro' },
  50: { old: 'politica_estatuto', next: 'pessoas_regras' },
  51: { old: 'design_projeto', next: 'carro' },
  52: { old: 'ferramenta_dispositivo', next: 'oficina' },
  53: { old: 'processo', next: 'comunidade' },
};

/** Ideias relacionadas dos dois lados do vínculo: as que esta ideia
 *  aponta e as que apontam para ela, sem repetir e sem ela mesma. */
export function ricRelatedIdeas<T extends Pick<Idea, 'id' | 'related_idea_ids'>>(
  idea: T,
  ideas: readonly T[],
): T[] {
  const ids = new Set(idea.related_idea_ids ?? []);
  return ideas.filter((other) => other.id !== idea.id
    && (ids.has(other.id)
      || (other.related_idea_ids ?? []).includes(idea.id)));
}

export interface RicSuggestedOwner {
  kind: 'subsistema' | 'nucleo' | 'oficina';
  /** Quem tria, em texto pronto para mostrar. */
  label: string;
  /** Slug do núcleo de Gestão, quando o dono sugerido é um núcleo. */
  nucleoSlug?: string;
  /** Subsistema da ideia, quando o dono sugerido é a liderança dele. */
  subsystemId?: string | null;
  detail: string;
}

const QUALIDADE = {
  kind: 'nucleo' as const,
  label: 'Liderança de Qualidade, Processos e Gestão do Conhecimento',
  nucleoSlug: 'qualidade-processos-gestao-conhecimento',
};

/**
 * Responsável sugerido por tipo, declarado e sem atribuir sozinho:
 * quem modera e o CalangoGPT mostram a sugestão, a adoção continua
 * sendo de quem adota. Carro sugere a liderança do subsistema
 * escolhido, Oficina quem cuida da oficina, Processo e gestão e
 * Conhecimento a liderança de Qualidade, Pessoas e regras a de
 * Recursos Humanos e Comunidade a de Marketing. Sem tipo, a triagem
 * é do responsável do RIC, que também é Qualidade.
 */
export function ricSuggestedOwner(
  idea: Pick<Idea, 'change_type' | 'subsystem_id'>,
  subsystemName?: string | null,
): RicSuggestedOwner {
  switch (idea.change_type) {
    case 'carro':
      return {
        kind: 'subsistema',
        label: subsystemName
          ? `Liderança de ${subsystemName}`
          : 'Liderança do subsistema escolhido',
        subsystemId: idea.subsystem_id ?? null,
        detail: idea.subsystem_id
          ? 'Peça ou sistema do veículo: tria a liderança do subsistema da ideia.'
          : 'Peça ou sistema do veículo: falta declarar o subsistema para a liderança dele triar.',
      };
    case 'oficina':
      return {
        kind: 'oficina',
        label: 'Quem cuida da oficina',
        detail: 'Ferramenta, bancada ou organização física: tria quem cuida da oficina e da manufatura.',
      };
    case 'processo_gestao':
      return {
        ...QUALIDADE,
        detail: 'Rotina, fluxo ou cronograma: tria a liderança de Qualidade, que também responde pelo RIC.',
      };
    case 'conhecimento':
      return {
        ...QUALIDADE,
        detail: 'Manual, treinamento ou registro: tria a liderança de Qualidade, que cuida da gestão do conhecimento.',
      };
    case 'pessoas_regras':
      return {
        kind: 'nucleo',
        label: 'Liderança de Recursos Humanos',
        nucleoSlug: 'recursos-humanos',
        detail: 'Seleção, avaliação ou estatuto: tria a liderança de Recursos Humanos.',
      };
    case 'comunidade':
      return {
        kind: 'nucleo',
        label: 'Liderança de Marketing, Comunicação e Eventos',
        nucleoSlug: 'marketing-comunicacao-eventos',
        detail: 'Torcida, escolas ou divulgação: tria a liderança de Marketing, Comunicação e Eventos.',
      };
    default:
      return {
        ...QUALIDADE,
        detail: 'Sem tipo declarado: tria o responsável do RIC, a liderança de Qualidade.',
      };
  }
}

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

/** Itens específicos do checklist por tipo: o que a reunião pergunta
 *  de cada entrega. A conferência é automática sobre o texto do
 *  template (objetivo, passos, próximos passos, assistência e
 *  descrição): item pronto é assunto citado, não assunto aprovado. */
const RIC_CHECKLIST_BY_TYPE: Record<
  RicChangeType, { key: string; label: string; pattern: RegExp }[]
> = {
  carro: [
    { key: 'carro-peso', label: 'Peso citado no template',
      pattern: /peso|massa|\bkg\b|grama/ },
    { key: 'carro-regulamento', label: 'Item do regulamento citado no template',
      pattern: /regulamento|regra|item/ },
  ],
  oficina: [
    { key: 'oficina-seguranca', label: 'Segurança de uso citada no template',
      pattern: /seguranca|epi|risco|protecao/ },
    { key: 'oficina-guardado', label: 'Onde fica guardado citado no template',
      pattern: /guardad|armazen|prateleira|caixa|bancada|local/ },
  ],
  processo_gestao: [
    { key: 'processo-responsavel', label: 'Responsável pela rotina citado no template',
      pattern: /responsavel|lideranca|quem faz|dono/ },
    { key: 'processo-rotina', label: 'Rotina ou fluxo citado no template',
      pattern: /rotina|fluxo|reuniao|cronograma|processo|prazo/ },
  ],
  conhecimento: [
    { key: 'conhecimento-formato', label: 'Formato do registro citado no template',
      pattern: /manual|registro|documento|treinamento|guia|video|planilha/ },
    { key: 'conhecimento-publico', label: 'Quem usa para aprender citado no template',
      pattern: /novo membro|trainee|equipe|quem|publico|aprend/ },
  ],
  pessoas_regras: [
    { key: 'pessoas-aprova', label: 'Quem aprova citado no template',
      pattern: /aprova|capitania|assembleia|vota|lideranca/ },
    { key: 'pessoas-estatuto', label: 'Estatuto ou regimento citado no template',
      pattern: /estatuto|regimento|regra/ },
  ],
  comunidade: [
    { key: 'comunidade-custo', label: 'Custo por ação citado no template',
      pattern: /custo|orcamento|valor|preco|patrocin/ },
    { key: 'comunidade-imagem', label: 'Uso de imagem citado no template',
      pattern: /imagem|foto|autoriza|divulga|midia|rede social/ },
  ],
};

const normalizeRicText = (value?: string | null) => (value ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Checklist dos avaliadores (ideia nº 16): conferência automática do
 *  que a apresentação precisa, a partir dos campos do template. O
 *  benefício esperado é cobrado aqui, na adoção, não na submissão:
 *  ideia em espera sem benefício não some de filtro nenhum, mas não
 *  está pronta para apresentar. Os itens do tipo entram depois dos
 *  itens comuns, na ordem em que a reunião pergunta. */
export function ricChecklist(
  idea: Idea,
  attachments: Pick<IdeaAttachment, 'idea_id' | 'kind'>[],
): RicChecklistItem[] {
  const mine = attachments.filter((a) => a.idea_id === idea.id);
  const filled = (value?: string | null) => Boolean(value?.trim());
  const templateText = normalizeRicText([
    idea.description, idea.objective, idea.action_steps,
    idea.next_steps, idea.assistance_needed,
  ].filter(Boolean).join(' '));
  const typeItems = idea.change_type
    ? RIC_CHECKLIST_BY_TYPE[idea.change_type].map((item) => ({
      key: item.key,
      label: item.label,
      done: item.pattern.test(templateText),
    }))
    : [];
  return [
    { key: 'tipo', label: 'Tipo da ideia declarado', done: Boolean(idea.change_type) },
    { key: 'descricao', label: 'Descrição preenchida', done: filled(idea.description) },
    { key: 'beneficio', label: 'Benefício esperado declarado (até 2)', done: (idea.impact_categories ?? []).length > 0 },
    { key: 'objetivo', label: 'Objetivo preenchido', done: filled(idea.objective) },
    { key: 'passos', label: 'Mapeamento da ação em passos', done: filled(idea.action_steps) },
    { key: 'proximos', label: 'Próximos passos preenchidos', done: filled(idea.next_steps) },
    { key: 'assistencia', label: 'Assistência necessária declarada', done: filled(idea.assistance_needed) },
    { key: 'custo', label: 'Custo estimado declarado', done: idea.estimated_cost !== null && idea.estimated_cost !== undefined },
    { key: 'prazo', label: 'Data de implementação pretendida', done: filled(idea.implementation_date) },
    ...typeItems,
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
  impact_categories: RicBenefit[];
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
  change_type: ['categoria', 'tipo', 'tipo da ideia',
    'sua ideia se encaixa em qual alternativa', 'tipo da alteracao'],
  impact_categories: ['beneficio', 'beneficios', 'beneficio esperado',
    'impacto', 'categorias de impacto', 'categorias'],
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

/** Tipo declarado na planilha, no vocabulário novo ou no antigo
 *  (inclusive "politica" sem acento, como o formulário escrevia).
 *  Devolve o código novo e se a declaração veio do vocabulário
 *  antigo, para a tabela das 53 não ser desfeita numa reimportação. */
function parseImportChangeTypeDeclared(
  value: string,
): { next: RicChangeType | null; legacy: string | null } {
  const v = normalizeHeader(value);
  if (!v) return { next: null, legacy: null };
  // Vocabulário novo primeiro: "processo e gestao" contém "processo",
  // que sozinho é o tipo antigo.
  if (v.includes('processo e gestao') || v.includes('processo gestao')) {
    return { next: 'processo_gestao', legacy: null };
  }
  if (v.includes('pessoas e regras') || v.includes('pessoas regras')) {
    return { next: 'pessoas_regras', legacy: null };
  }
  if (v.includes('comunidade')) return { next: 'comunidade', legacy: null };
  if (v.includes('conhecimento')) return { next: 'conhecimento', legacy: null };
  if (v.includes('oficina')) return { next: 'oficina', legacy: null };
  if (/(^| )carro( |$)/.test(v)) return { next: 'carro', legacy: null };
  if (v.includes('design') || v.includes('projeto')) {
    return { next: 'carro', legacy: 'design_projeto' };
  }
  if (v.includes('politica') || v.includes('estatuto')) {
    return { next: 'pessoas_regras', legacy: 'politica_estatuto' };
  }
  if (v.includes('ferramenta') || v.includes('dispositivo')) {
    return { next: 'oficina', legacy: 'ferramenta_dispositivo' };
  }
  if (v.includes('processo')) {
    return { next: 'processo_gestao', legacy: 'processo' };
  }
  return { next: null, legacy: null };
}

function parseImportChangeType(
  value: string,
  ricNumber: number | null,
): RicChangeType | null {
  const declared = parseImportChangeTypeDeclared(value);
  const classified = ricNumber !== null
    ? RIC_CLASSIFICATION_53[ricNumber] : undefined;
  if (classified) {
    // Planilha antiga das 53: sem tipo declarado, ou com o tipo antigo
    // que o apêndice conferiu, vale a classificação conferida. Tipo
    // novo declarado na planilha é decisão de quem editou e fica.
    if (!declared.next) return classified.next;
    if (declared.legacy && declared.legacy === classified.old) {
      return classified.next;
    }
  }
  return declared.next;
}

/** Benefício declarado na planilha, no vocabulário novo ou no antigo
 *  (marketing, organizacional e manufatura incluídos), na ordem em
 *  que a célula declara e cortado no teto de 2. */
function parseImportImpacts(value: string): RicBenefit[] {
  const tokens = normalizeHeader(value).split(' ').filter(Boolean);
  const byToken: Record<string, RicBenefit | null> = {
    performance: 'performance',
    custo: 'custo',
    qualidade: 'qualidade',
    seguranca: 'qualidade',
    tempo: 'tempo',
    formacao: 'formacao',
    visibilidade: 'visibilidade',
    marketing: 'visibilidade',
    organizacional: 'tempo',
    manufatura: null,
  };
  const out: RicBenefit[] = [];
  for (const token of tokens) {
    const benefit = byToken[token];
    if (benefit && !out.includes(benefit)) out.push(benefit);
    if (out.length >= RIC_BENEFIT_MAX) break;
  }
  return out;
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
        change_type: parseImportChangeType(cell(row, 'change_type'), ricNumber),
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
