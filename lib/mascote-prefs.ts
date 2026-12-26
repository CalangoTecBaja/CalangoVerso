// Visão das preferências do mascote companheiro e do widget do
// CalangoGPT (ondas A+B) para os painéis flutuantes. A fonte única é
// AssistentePrefs em lib/preferences.ts (chave
// calangoverso-assistente-v1:<userId>, com migração das chaves antigas
// sem ressuscitar presença ocultada, incluindo as dicas do mapa);
// components/mascote-prefs.tsx adapta uma na outra. Este módulo guarda
// só o vocabulário dos painéis, a coordenação entre eles e as dispensas
// de dica, sem arrastar a lógica de dicas (lib/mascote.ts).
//
// As preferências são só do navegador, por usuário, em localStorage:
// nenhum dado da equipe entra nelas e nada é gravado no servidor.

export type MascotFrequency = 'sempre' | 'importantes' | 'desligado';

export interface MascotPrefs {
  /** Launcher único visível: pelo menos um modo não foi ocultado. */
  visible: boolean;
  /** Modo Dicas disponível no painel único. */
  dicasVisible: boolean;
  /** Modo Perguntar disponível no painel único. */
  perguntarVisible: boolean;
  /** Último modo usado: abrir o painel lembra a escolha. */
  ultimoModo: 'dicas' | 'perguntar';
  /**
   * Quais dicas mostrar, já com o silêncio aplicado (frequenciaEfetiva
   * de lib/preferences.ts): 'desligado' cala dicas e selo.
   */
  frequency: MascotFrequency;
  /**
   * Silêncio compartilhado: além das dicas, some com as sugestões do
   * widget do CalangoGPT. A pergunta manual continua disponível.
   */
  silenced: boolean;
  /** Movimento reduzido das duas presenças. */
  reducedMotion: boolean;
}

export const DEFAULT_MASCOT_PREFS: MascotPrefs = {
  visible: true,
  dicasVisible: true,
  perguntarVisible: true,
  ultimoModo: 'dicas',
  frequency: 'importantes',
  silenced: false,
  reducedMotion: false,
};

export const MASCOT_FREQUENCY_LABELS: Record<MascotFrequency, string> = {
  sempre: 'Todas as dicas',
  importantes: 'Só importantes',
  desligado: 'Desligado (silêncio)',
};

/** Explicação de cada escolha, inclusive desligar contra ocultar. */
export const MASCOT_FREQUENCY_HINTS: Record<MascotFrequency, string> = {
  sempre: 'Dicas acionáveis e informativas da tela. O selo conta só as acionáveis.',
  importantes: 'Só atraso, bloqueio, aprovação e vencimento próximo.',
  desligado: 'Sem dicas, sem selo e sem sugestões no CalangoGPT. Ocultar some com o botão; desligar mantém o botão e cala as dicas.',
};

/** Chave antiga do companheiro, por usuário. Hoje é só espelho
 *  transitório de AssistentePrefs (lib/preferences.ts). */
export function mascotePrefsKey(userId: string): string {
  return `calangoverso-mascote-v1:${userId}`;
}

/** Evento antigo do painel, disparado no espelho transitório. */
export const MASCOTE_PREFS_EVENT = 'calangoverso:mascote-prefs';

function parseFrequency(value: unknown): MascotFrequency {
  if (value === 'sempre' || value === 'desligado') return value;
  return 'importantes';
}

/** Parse tolerante da visão dos painéis (e do espelho antigo). */
export function parseMascotPrefs(json: string | null): MascotPrefs {
  try {
    const raw = JSON.parse(json ?? '{}') as Partial<MascotPrefs>;
    return {
      visible: raw.visible !== false,
      dicasVisible: raw.dicasVisible !== false,
      perguntarVisible: raw.perguntarVisible !== false,
      ultimoModo: raw.ultimoModo === 'perguntar' ? 'perguntar' : 'dicas',
      frequency: parseFrequency(raw.frequency),
      silenced: raw.silenced === true,
      reducedMotion: raw.reducedMotion === true,
    };
  } catch {
    return DEFAULT_MASCOT_PREFS;
  }
}

// ---------------------------------------------------------------------------
// Coordenação dos painéis flutuantes (exclusão mútua) e contrato da
// pergunta sobre uma dica. Constantes leves para os dois componentes
// compartilharem sem importar a lógica de dicas um no outro.
// ---------------------------------------------------------------------------

export type AssistenteModo = 'dicas' | 'perguntar';

/**
 * Abrir o launcher único num modo, por ato explícito de outra
 * superfície (Ctrl+K). Detail: { mode, question? }. A pergunta, quando
 * vem, é texto digitado pela pessoa na busca e só é enviada porque ela
 * escolheu a ação "Perguntar ao CalangoGPT" na lista. Se o modo foi
 * ocultado nas preferências, o launcher não ressuscita: quem chama
 * deve cair para a conversa completa em /cali.
 */
export const ABRIR_ASSISTENTE_EVENT = 'calangoverso:abrir-assistente';

export interface AbrirAssistenteDetail {
  mode: AssistenteModo;
  question?: string;
}

/**
 * "Perguntar sobre esta dica": a pergunta é sempre do catálogo fixo de
 * lib/mascote.ts (questionForTip), nunca título ou detalhe da dica.
 * Contrato de integração para a conversa completa (/cali):
 * - sessionStorage[PERGUNTA_DICA_STORAGE_KEY] = JSON
 *   { question: string, tipId: string, createdAt: number }
 * Quem consome em /cali deve ler, apagar a chave e preencher o campo
 * de pergunta; enviar continua sendo ato da pessoa na conversa completa.
 * Dentro do painel único (onda C), "Perguntar sobre esta dica" troca de
 * modo e responde ali, sem passar por esta chave.
 */
export const PERGUNTA_DICA_STORAGE_KEY = 'calango:pergunta-pronta';

export interface PerguntaDicaDetail {
  question: string;
  tipId: string;
  createdAt: number;
}

export function parsePerguntaDica(json: string | null): PerguntaDicaDetail | null {
  try {
    const raw = JSON.parse(json ?? 'null') as Partial<PerguntaDicaDetail> | null;
    if (!raw || typeof raw.question !== 'string' || !raw.question.trim()) {
      return null;
    }
    return {
      question: raw.question,
      tipId: typeof raw.tipId === 'string' ? raw.tipId : '',
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Dispensar e adiar dica: só id, datas e a contagem vista, por usuário.
// Nenhum título, detalhe ou nome de registro é guardado.
// ---------------------------------------------------------------------------

export interface TipDismissal {
  /** Id estável da dica (catálogo de lib/mascote.ts). */
  id: string;
  /** Quando foi dispensada/adiada (epoch ms). */
  dismissedAt: number;
  /** Adiar: volta nesta data. Ausente = dispensada. */
  snoozeUntil?: number;
  /**
   * Impressão de contagem vista ao dispensar (quanto maior, pior).
   * Dispensada volta antes do prazo se a contagem passar da vista.
   */
  count: number;
}

/** Dispensada volta sozinha depois deste prazo, mesmo sem piorar. */
export const TIP_DISMISS_DAYS = 30;
/** Adiar empurra a dica por este prazo. */
export const TIP_SNOOZE_DAYS = 3;

export function tipDismissalsKey(userId: string): string {
  return `calangoverso-dicas-dispensadas-v1:${userId}`;
}

export const TIP_DISMISSALS_EVENT = 'calangoverso:dicas-dispensadas';

export function parseTipDismissals(json: string | null): TipDismissal[] {
  try {
    const raw = JSON.parse(json ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((entry): entry is TipDismissal => {
      if (!entry || typeof entry !== 'object') return false;
      const item = entry as Partial<TipDismissal>;
      return typeof item.id === 'string' && item.id.length > 0
        && typeof item.dismissedAt === 'number'
        && typeof item.count === 'number';
    }).map((entry) => ({
      id: entry.id,
      dismissedAt: entry.dismissedAt,
      count: entry.count,
      ...(typeof entry.snoozeUntil === 'number'
        ? { snoozeUntil: entry.snoozeUntil }
        : {}),
    }));
  } catch {
    return [];
  }
}

/**
 * A dica está calada agora? Adiada: até a data, sem exceção. Dispensada:
 * até piorar (contagem maior que a vista) ou vencer o prazo de volta.
 */
export function isTipSilenced(
  tip: { id: string; count: number },
  dismissals: readonly TipDismissal[],
  now: number,
): boolean {
  const entry = dismissals.find((d) => d.id === tip.id);
  if (!entry) return false;
  if (entry.snoozeUntil != null) return now < entry.snoozeUntil;
  if (tip.count > entry.count) return false;
  return now < entry.dismissedAt + TIP_DISMISS_DAYS * 24 * 60 * 60 * 1000;
}

/** Registra dispensa/adiamento substituindo o anterior da mesma dica. */
export function withTipDismissal(
  dismissals: readonly TipDismissal[],
  next: TipDismissal,
): TipDismissal[] {
  return [...dismissals.filter((d) => d.id !== next.id), next];
}
