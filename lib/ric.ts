// Repositório de Ideias (RIC) da CalangoTec — configuração e lógica pura.
//
// Réplica das funções/redirecionamentos do site atual do RIC
// (Google Sites "2026.2", inventariado em 2026-12-23) dentro do módulo
// Ideias (/ideias), na identidade do Calangoverso. As 6 URLs externas abaixo
// são os destinos EXATOS do site atual, centralizados aqui para facilitar a
// troca futura: para apontar para novos documentos/formulários, altere só
// esta constante (nenhuma outra parte do código deve repetir essas URLs).
//
// Destinos 1–5 caem em login Google sem conta institucional; o conteúdo
// interno deles (planilhas, template, pasta e campos exatos do formulário
// "Submeter RIC") NÃO foi verificado por falta de login institucional.
// Nada é enviado aos formulários pelo Calangoverso: eles são incorporados
// (iframe) e/ou abertos em nova aba, preservando o fluxo de dados atual.

import type { Idea, IdeaStatus, RicRole } from './types';

export const RIC_SEASON_LABEL = '2026.2';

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

/** Os 2 formulários Google incorporados, lado a lado. */
export const RIC_FORMS = [
  {
    title: 'Submeter RIC',
    href: RIC_URLS.formularioSubmeter,
    requiresInstitutionalLogin: true,
    hint: 'Este formulário exige login institucional (conta SENAI CIMATEC). Se o quadro abaixo pedir login ou não carregar, use “abrir em nova janela” e entre com a conta institucional.',
  },
  {
    title: 'Adote uma ideia',
    href: RIC_URLS.formularioAdotar,
    requiresInstitutionalLogin: false,
    hint: 'Informe Nome e Sobrenome, Cargo e o Nº do RIC da ideia que você quer adotar. Na lista interna abaixo, o botão “Adotar ideia” faz o mesmo registro já com o número pré-preenchido.',
  },
] as const;

/** Acordeão "Fluxo de uso do RIC": as 5 etapas do site atual. */
export const RIC_FLOW_STEPS = [
  {
    title: 'Submissão da Ideia ou adoção de Ideia',
    body: 'Registre a ideia no formulário “Submeter RIC” (título, descrição, cargo e nome): uma ideia concreta de processo, ferramenta ou dispositivo, com anexos na pasta “Materiais RIC”. Para adotar uma ideia existente, use o formulário “Adote uma ideia” e avise o responsável do RIC para reservar agenda.',
  },
  {
    title: 'Avaliação Inicial',
    body: 'O responsável do RIC transfere a ideia para a planilha em até 1 dia útil. O status inicial é “Em espera”.',
  },
  {
    title: 'Classificação',
    body: 'Ideia adotada passa para “Desenvolvimento”; aprovada em reunião, passa para “Execução”; 30 dias em espera sem evoluir, vira “Velha”.',
  },
  {
    title: 'Execução',
    body: 'A ideia entra em prática, acompanhada pela Capitania, com prazo pré-determinado. Atraso rebaixa o status.',
  },
  {
    title: 'Implementação ou Encerramento',
    body: 'Concluída, a ideia sai do RIC para a aba “Implementadas”. Os materiais ficam salvos na pasta “Materiais RIC”.',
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
};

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
): Pick<Idea, 'status' | 'adopter_name' | 'adopter_role' | 'adopted_at'> {
  const name = adopterName.trim();
  if (!name) throw new Error('Informe Nome e Sobrenome de quem adota.');
  if (!RIC_ROLES.includes(adopterRole)) throw new Error('Informe o Cargo de quem adota.');
  return {
    status: 'desenvolvimento',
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
