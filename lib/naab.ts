// NAAB, Núcleo de Apoio e Acolhimento ao Bajeiro (0055).
//
// Registro para a liderança de Recursos Humanos: ocorrência que a
// pessoa viveu ou viu, mediação de conflitos e proposta de melhoria
// no âmbito pessoal. A liderança vê quem mandou. O conteúdo é
// visível só para quem enviou e para a liderança atual de RH, com
// privacidade imposta no servidor (RLS e RPC na migration 0055):
// nem Capitania, nem Vice, nem Gerente, nem selo de administrador
// leem por cargo ou selo. Por isso o NAAB não entra nas coleções
// globais do store, na exportação geral nem no CalangoGPT: a aba
// busca o próprio recorte direto do banco e guarda em estado
// local, que morre ao trocar de conta ou sair da tela.
//
// Este módulo é a lógica pura: tipos, rótulos, validação igual à
// do banco, recorte da demonstração e indicador agregado sem
// conteúdo. Sem linguagem clínica e sem promessa que o sistema não
// cumpre: o NAAB acolhe e organiza a conversa com o RH da equipe,
// não substitui atendimento profissional nem canal de emergência.

export type NaabCategory =
  | 'ocorrencia_comigo' | 'ocorrencia_que_vi' | 'mediacao_conflito'
  | 'proposta_melhoria' | 'outro';
export type NaabUrgency = 'sem_pressa' | 'preciso_resposta' | 'urgente';
export type NaabStatus =
  | 'recebido' | 'em_acolhimento' | 'aguardando_voce' | 'em_andamento'
  | 'concluido' | 'encerrado_pela_pessoa';
export type NaabSlotMode = 'presencial' | 'virtual' | 'ambos';
export type NaabBookedMode = 'presencial' | 'virtual';

export interface NaabCase {
  id: string;
  author_id: string;
  category: NaabCategory;
  title: string;
  body: string;
  urgency: NaabUrgency;
  status: NaabStatus;
  consent_forward: boolean;
  forwarded_to?: string | null;
  forwarded_at?: string | null;
  forwarded_by?: string | null;
  first_response_at?: string | null;
  last_message_at?: string | null;
  concluded_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface NaabMessage {
  id: string;
  case_id: string;
  author_id: string;
  body: string;
  created_at: string;
}

export interface NaabSlot {
  id: string;
  leader_id: string;
  leader_name?: string | null;
  starts_at: string;
  ends_at: string;
  mode: NaabSlotMode;
  status: 'ativo' | 'cancelado';
  is_booked: boolean;
  booked_by_me: boolean;
  booked_by?: string | null;
  booked_mode?: NaabBookedMode | null;
  booked_case_id?: string | null;
  /** Local ou link: só chega para a liderança e quem reservou. */
  meeting_detail?: string | null;
}

export interface NaabLeaderSummary {
  by_status: Partial<Record<NaabStatus, number>>;
  by_category: Partial<Record<NaabCategory, number>>;
  by_urgency_open: Partial<Record<NaabUrgency, number>>;
  avg_first_response_hours: number | null;
  slots_upcoming: number;
  slots_booked_upcoming: number;
}

export const NAAB_CATEGORY_LABEL: Record<NaabCategory, string> = {
  ocorrencia_comigo: 'Aconteceu comigo',
  ocorrencia_que_vi: 'Vi acontecer',
  mediacao_conflito: 'Mediação de conflito',
  proposta_melhoria: 'Proposta de melhoria',
  outro: 'Outro assunto com o RH',
};

export const NAAB_CATEGORY_HINT: Record<NaabCategory, string> = {
  ocorrencia_comigo: 'Algo na equipe que afetou você diretamente.',
  ocorrencia_que_vi: 'Algo que você presenciou e quer que o RH saiba.',
  mediacao_conflito: 'Você quer ajuda para conversar e resolver um conflito.',
  proposta_melhoria: 'Ideia para melhorar o convívio e o cuidado com as pessoas.',
  outro: 'Qualquer outro assunto pessoal com Recursos Humanos.',
};

export const NAAB_URGENCY_LABEL: Record<NaabUrgency, string> = {
  sem_pressa: 'Sem pressa',
  preciso_resposta: 'Preciso de resposta',
  urgente: 'Urgente para mim',
};

export const NAAB_STATUS_LABEL: Record<NaabStatus, string> = {
  recebido: 'Recebido',
  em_acolhimento: 'Em acolhimento',
  aguardando_voce: 'Aguardando você',
  em_andamento: 'Em andamento',
  concluido: 'Concluído',
  encerrado_pela_pessoa: 'Encerrado por você',
};

export const NAAB_SLOT_MODE_LABEL: Record<NaabSlotMode, string> = {
  presencial: 'Presencial',
  virtual: 'Virtual',
  ambos: 'Presencial ou virtual',
};

export const NAAB_OPEN_STATUSES: NaabStatus[] = [
  'recebido', 'em_acolhimento', 'aguardando_voce', 'em_andamento',
];

export function isNaabOpen(status: NaabStatus): boolean {
  return NAAB_OPEN_STATUSES.includes(status);
}

/** Regras declaradas na tela, sem promessa além do que o sistema faz. */
export const NAAB_RULES: string[] = [
  'Só você e a liderança atual de Recursos Humanos veem o seu registro e a conversa dele. Capitania, Vice, Gerente e administrador do sistema não leem por cargo ou selo.',
  'A liderança de RH vê quem mandou: o NAAB não é anônimo.',
  'Se a liderança de RH mudar, quem assumir a função passa a ver a caixa do NAAB. O registro fica com o núcleo, não com a pessoa.',
  'Nada daqui entra em relatório geral, exportação ou CalangoGPT.',
  'Encaminhar para outra instância da equipe só acontece com o seu consentimento marcado no registro, e não libera leitura de ninguém aqui dentro.',
  'O NAAB acolhe e organiza a conversa com o RH da equipe. Ele não substitui atendimento profissional nem canal de emergência.',
];

export interface NaabCaseInput {
  category: NaabCategory;
  title: string;
  body: string;
  urgency: NaabUrgency;
  consent_forward: boolean;
}

/** Mesma validação das constraints da 0055, para recusar na tela
 *  com a mesma regra do banco. Null é válido. */
export function validateNaabCaseInput(
  input: NaabCaseInput,
): string | null {
  if (!NAAB_CATEGORY_LABEL[input.category]) {
    return 'Escolha o tipo do registro.';
  }
  const title = input.title.trim();
  if (title.length < 3 || title.length > 160) {
    return 'Título com 3 a 160 caracteres, do seu jeito.';
  }
  const body = input.body.trim();
  if (body.length < 10 || body.length > 8000) {
    return 'Conte com pelo menos 10 caracteres, até 8000.';
  }
  if (!NAAB_URGENCY_LABEL[input.urgency]) {
    return 'Escolha como está a pressa para você.';
  }
  return null;
}

export function validateNaabMessage(body: string): string | null {
  const text = body.trim();
  if (text.length < 1 || text.length > 4000) {
    return 'Mensagem com 1 a 4000 caracteres.';
  }
  return null;
}

export function validateNaabSlot(input: {
  starts_at: string; ends_at: string; mode: NaabSlotMode;
  meeting_detail?: string;
}, now: Date = new Date()): string | null {
  const starts = new Date(input.starts_at).getTime();
  const ends = new Date(input.ends_at).getTime();
  if (!Number.isFinite(starts) || !Number.isFinite(ends)) {
    return 'Informe início e fim do horário.';
  }
  if (starts <= now.getTime()) return 'Horário precisa ser futuro.';
  if (ends <= starts || ends - starts > 4 * 60 * 60 * 1000) {
    return 'Duração inválida para a conversa: até 4 horas.';
  }
  if (!NAAB_SLOT_MODE_LABEL[input.mode]) {
    return 'Escolha presencial, virtual ou os dois.';
  }
  if ((input.meeting_detail ?? '').length > 500) {
    return 'Local ou link com até 500 caracteres.';
  }
  return null;
}

/** Quem lê um registro: autoria ou liderança atual de RH. Espelho
 *  da RLS para a demonstração e para a tela nunca mostrarem o que
 *  o banco não entregaria. */
export function canReadNaabCase(
  record: Pick<NaabCase, 'author_id'>,
  userId: string | null | undefined,
  isRhLeader: boolean,
): boolean {
  return Boolean(userId)
    && (record.author_id === userId || isRhLeader);
}

export function visibleNaabCases<T extends NaabCase>(
  cases: T[], userId: string | null | undefined, isRhLeader: boolean,
): T[] {
  if (!userId) return [];
  return cases.filter((c) => canReadNaabCase(c, userId, isRhLeader));
}

/** Ordem da caixa: aberto primeiro, urgente na frente, atividade
 *  mais recente primeiro. Encerrado desce sem sumir. */
export function sortNaabCases<T extends NaabCase>(cases: T[]): T[] {
  const urgencyRank: Record<NaabUrgency, number> = {
    urgente: 0, preciso_resposta: 1, sem_pressa: 2,
  };
  return [...cases].sort((a, b) => {
    const open = Number(isNaabOpen(b.status)) - Number(isNaabOpen(a.status));
    if (open) return open;
    const urgency = urgencyRank[a.urgency] - urgencyRank[b.urgency];
    if (urgency) return urgency;
    const activityA = a.last_message_at ?? a.created_at;
    const activityB = b.last_message_at ?? b.created_at;
    return activityB.localeCompare(activityA)
      || a.title.localeCompare(b.title, 'pt-BR');
  });
}

/** Indicador agregado sem conteúdo, espelho da RPC da liderança
 *  para a demonstração. Nenhum título, texto ou nome sai daqui. */
export function naabLeaderSummary(
  cases: NaabCase[], slots: NaabSlot[], now: Date = new Date(),
): NaabLeaderSummary {
  const count = <K extends string>(
    rows: NaabCase[], key: (row: NaabCase) => K,
  ): Partial<Record<K, number>> => {
    const out: Partial<Record<K, number>> = {};
    for (const row of rows) out[key(row)] = (out[key(row)] ?? 0) + 1;
    return out;
  };
  const responded = cases.filter((c) => c.first_response_at);
  const avg = responded.length
    ? Math.round((responded.reduce((sum, c) => sum
      + (new Date(c.first_response_at!).getTime()
        - new Date(c.created_at).getTime()) / 3600000, 0)
      / responded.length) * 10) / 10
    : null;
  const upcoming = slots.filter((s) => s.status === 'ativo'
    && new Date(s.starts_at).getTime() > now.getTime());
  return {
    by_status: count(cases, (c) => c.status),
    by_category: count(cases, (c) => c.category),
    by_urgency_open: count(
      cases.filter((c) => isNaabOpen(c.status)), (c) => c.urgency),
    avg_first_response_hours: avg,
    slots_upcoming: upcoming.length,
    slots_booked_upcoming: upcoming.filter((s) => s.is_booked).length,
  };
}

// ---------------------------------------------------------------------
// Demonstração: seed fictício marcado, guardado fora das coleções
// globais. A seleção de perfil demo não é login real; o recorte por
// autoria e liderança vale igual para a tela não ensinar errado.
// ---------------------------------------------------------------------

export const NAAB_DEMO_KEY = 'calangoverso-naab-demo-v1';

export interface NaabDemoState {
  cases: NaabCase[];
  messages: NaabMessage[];
  slots: NaabSlot[];
}

export function naabDemoSeed(now: Date = new Date()): NaabDemoState {
  const iso = (hours: number) => new Date(
    now.getTime() + hours * 3600000).toISOString();
  return {
    cases: [{
      id: 'naab-demo-1',
      author_id: 'm-membro',
      category: 'proposta_melhoria',
      title: 'Pausa combinada em dia de oficina longa [DEMO]',
      body: 'Registro fictício da demonstração: em dias longos de '
        + 'oficina, combinar pausas ajuda quem está começando. [DEMO]',
      urgency: 'sem_pressa',
      status: 'em_acolhimento',
      consent_forward: false,
      first_response_at: iso(-20),
      last_message_at: iso(-20),
      created_at: iso(-26),
      updated_at: iso(-20),
    }],
    messages: [{
      id: 'naab-demo-msg-1',
      case_id: 'naab-demo-1',
      author_id: 'm-vice',
      body: 'Recebido, obrigado por trazer. Vamos conversar sobre '
        + 'como combinar isso com as lideranças de subsistema. [DEMO]',
      created_at: iso(-20),
    }],
    slots: [{
      id: 'naab-demo-slot-1',
      leader_id: 'm-vice',
      leader_name: 'Vice-capitania Demo',
      starts_at: iso(50),
      ends_at: iso(51),
      mode: 'ambos',
      status: 'ativo',
      is_booked: false,
      booked_by_me: false,
      meeting_detail: 'Sala da equipe ou chamada combinada [DEMO]',
    }],
  };
}
