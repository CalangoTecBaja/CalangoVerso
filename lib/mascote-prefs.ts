// Preferências do mascote companheiro (P3, Fase 9): mostrar/ocultar e
// frequência das dicas. Módulo leve de propósito — Configurações
// (components/modules/sistema.tsx) importa só isto, sem arrastar a
// lógica de dicas (lib/mascote.ts) nem o dashboard para o seu chunk.
//
// As preferências são só do navegador, por usuário, em localStorage:
// nenhum dado da equipe entra nelas e nada é gravado no servidor.

export type MascotFrequency = 'sempre' | 'importantes' | 'desligado';

export interface MascotPrefs {
  visible: boolean;
  frequency: MascotFrequency;
}

export const DEFAULT_MASCOT_PREFS: MascotPrefs = {
  visible: true,
  frequency: 'sempre',
};

export const MASCOT_FREQUENCY_LABELS: Record<MascotFrequency, string> = {
  sempre: 'Sempre',
  importantes: 'Só importantes',
  desligado: 'Desligado',
};

export const MASCOT_FREQUENCY_HINTS: Record<MascotFrequency, string> = {
  sempre: 'Selo com todas as dicas da tela e painel completo.',
  importantes: 'Selo e painel só com o que pede atenção (atraso, bloqueio, aprovação).',
  desligado: 'Sem selo e sem dicas, até você reativar aqui ou no painel.',
};

/** Chave por usuário: trocar de conta no mesmo navegador não mistura
 *  a preferência de uma pessoa com a de outra. */
export function mascotePrefsKey(userId: string): string {
  return `calangoverso-mascote-v1:${userId}`;
}

/** Evento da própria aba p/ painel e Configurações se sincronizarem
 *  sem recarregar (o evento `storage` só dispara nas outras abas). */
export const MASCOTE_PREFS_EVENT = 'calangoverso:mascote-prefs';

export function parseMascotPrefs(json: string | null): MascotPrefs {
  try {
    const raw = JSON.parse(json ?? '{}') as Partial<MascotPrefs>;
    return {
      visible: raw.visible !== false,
      frequency: raw.frequency === 'importantes' || raw.frequency === 'desligado'
        ? raw.frequency
        : 'sempre',
    };
  } catch {
    return DEFAULT_MASCOT_PREFS;
  }
}
