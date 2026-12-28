// ---------------------------------------------------------------------------
// Preferências de personalização (P3): fonte única das chaves e do formato.
//
// Padrão de armazenamento (o mesmo para sidebar, dashboard, densidade e
// tema): localStorage, chave `calangoverso-<área>-v1`, com `:<userId>` no
// fim quando a preferência é pessoal. Nenhuma preferência guarda dado da
// equipe nem dado sensível — só ids de widget/hub, nomes de visão criados
// pela própria pessoa e escolhas de aparência.
//
// * Tema e densidade são do DISPOSITIVO (sem userId): precisam valer antes
//   do login e antes da primeira pintura (script em app/layout.tsx), e a
//   tela de entrada também os respeita.
// * Dashboard (ordem/ocultos/visões nomeadas) e sidebar (recolhido
//   e grupos) são POR USUÁRIO: trocar de perfil no
//   mesmo navegador não herda a personalização de outra pessoa.
// * Chaves antigas sem versão/usuário (tema e sidebar pré-P3) são lidas
//   uma vez como migração e removidas; a escrita nova é sempre no padrão.
// ---------------------------------------------------------------------------

export type ThemePreference = 'dark' | 'light';
export type DensityPreference = 'compacta' | 'confortavel';

export const DEFAULT_THEME: ThemePreference = 'dark';
/** Compacta = espaçamento atual da plataforma (alvos de 40px); confortável
 *  amplia respiro e alvos para 44px. O padrão preserva o visual vigente. */
export const DEFAULT_DENSITY: DensityPreference = 'compacta';

export const DENSITY_LABELS: Record<DensityPreference, string> = {
  compacta: 'Compacta',
  confortavel: 'Confortável',
};

export const DENSITY_DESCRIPTIONS: Record<DensityPreference, string> = {
  compacta: 'Mais registros por tela; toque de 40px.',
  confortavel: 'Mais respiro; toque de 44px.',
};

/** Classe aplicada no <html> (layout.tsx antes da pintura + hook). */
export function densityClass(density: DensityPreference): string {
  return density === 'confortavel' ? 'density-confortavel' : 'density-compacta';
}

function prefKey(area: string, userId?: string | null): string {
  return userId ? `calangoverso-${area}-v1:${userId}` : `calangoverso-${area}-v1`;
}

export const themeStorageKey = (): string => prefKey('theme');
/** Pré-P3, sem versão: só leitura de migração, nunca escrita nova. */
export const legacyThemeStorageKey = (): string => 'calangoverso-theme';
export const densityStorageKey = (): string => prefKey('density');
export const shellStorageKey = (userId: string): string => prefKey('shell', userId);
/** Pré-P3, global (sem usuário): adotada pelo primeiro usuário e removida. */
export const legacyShellStorageKey = (): string => prefKey('shell');
export const dashboardStorageKey = (userId: string): string => prefKey('dashboard', userId);

export function parseTheme(raw: string | null | undefined): ThemePreference {
  return raw === 'light' ? 'light' : DEFAULT_THEME;
}

export function parseDensity(raw: string | null | undefined): DensityPreference {
  return raw === 'confortavel' || raw === 'compacta' ? raw : DEFAULT_DENSITY;
}

// --- Acesso seguro ao localStorage (modo privado pode lançar) -------------

export function readPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writePref(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch { /* preferência vale só nesta sessão */ }
}

export function removePref(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch { /* ignora */ }
}

/** Tema salvo: chave nova; se ausente, a antiga (migração transparente). */
export function readThemePreference(): ThemePreference {
  return parseTheme(readPref(themeStorageKey()) ?? readPref(legacyThemeStorageKey()));
}

export function writeThemePreference(theme: ThemePreference): void {
  writePref(themeStorageKey(), theme);
  removePref(legacyThemeStorageKey());
}

export function readDensityPreference(): DensityPreference {
  return parseDensity(readPref(densityStorageKey()));
}

export function writeDensityPreference(density: DensityPreference): void {
  writePref(densityStorageKey(), density);
}

// --- Sincronização entre instâncias (cabeçalho × Configurações × abas) ----

export const PREFERENCES_EVENT = 'calangoverso-preferences';

export function announcePreferenceChange(): void {
  try {
    window.dispatchEvent(new Event(PREFERENCES_EVENT));
  } catch { /* ambiente sem window */ }
}

// --- Mascote e CalangoGPT: preferência unificada por usuário --------------
//
// Fonte única das presenças flutuantes (revisão mascote/CalangoGPT, ondas
// A+B). Antes eram três sistemas: companheiro por usuário
// (lib/mascote-prefs.ts), widget do CalangoGPT global por navegador e
// dicas do Mapa de Dependências globais por navegador. Trocar de conta
// no mesmo navegador misturava a escolha de outra pessoa nos dois
// últimos, e silenciar um não silenciava os outros.
//
// Contrato para quem consome (mascote, widget, mapa, painel):
// * Chave: `calangoverso-assistente-v1:<userId>`, JSON de AssistentePrefs.
// * Leitura: readAssistentePrefs(userId), sempre em efeito (nunca na
//   renderização: a primeira leitura migra as chaves antigas e grava a
//   unificada). Escrita: writeAssistentePrefs(userId, prefs).
// * Sincronia na mesma aba: evento ASSISTENTE_PREFS_EVENT com
//   detail { userId, prefs }; entre abas, o evento `storage` na chave
//   acima. PREFERENCES_EVENT também é disparado, como nas demais áreas.
// * silencio vale para os dois: sem selo e sem dicas do companheiro e
//   sem sugestões proativas do widget. Não oculta botão nenhum e não
//   bloqueia perguntar. frequenciaEfetiva() resume silencio + quaisDicas
//   no vocabulário antigo ('sempre' | 'importantes' | 'desligado').
// * Ocultar presença não desliga a função: a conversa completa em /cali
//   e as dicas em Configurações continuam acessíveis.
// * Migração sem ressuscitar: presença ocultada numa chave antiga nasce
//   oculta na unificada. Havendo unificada válida, ela vence e as
//   antigas são ignoradas na leitura.
// * Espelho transitório: enquanto alguma superfície ainda lê a chave
//   antiga, writeAssistentePrefs também grava nela (mesmos valores), para
//   Configurações valer na hora em todo lugar. Quando mascote, widget e
//   mapa lerem só daqui, apagar o espelho (mirrorLegacyAssistentePrefs)
//   e as chaves antigas. Até lá, mudar pelo painel antigo grava só a
//   chave antiga e a unificada continua vencendo na próxima leitura.

/** Quais dicas o companheiro mostra. Mesmos valores do vocabulário
 *  antigo (MascotFrequency em lib/mascote-prefs.ts), de propósito. */
export type DicasFrequency = 'sempre' | 'importantes' | 'desligado';

export type AssistenteModo = 'dicas' | 'perguntar';

export interface AssistentePrefs {
  /**
   * Modo Dicas do launcher único (onda C). O campo mantém o nome
   * histórico para a migração: quem ocultou as dicas não ganha o modo
   * de volta sem escolher em Configurações.
   */
  mascoteVisivel: boolean;
  /**
   * Modo Perguntar do launcher único (onda C), nome histórico idem.
   * A conversa em /cali não depende disto.
   */
  calangoGptVisivel: boolean;
  /** Último modo usado no painel único: abrir lembra a escolha. */
  ultimoModo: AssistenteModo;
  /**
   * Campo histórico, sem toggle próprio desde MP1: a dica do Mapa segue
   * a preferência geral (mascoteVisivel + quaisDicas + silencio). Quem
   * tinha desligado só o Mapa migra para quaisDicas desligado, para o
   * desligado explícito não voltar sozinho. O campo fica no formato
   * gravado só para leitura de versões antigas e nasce sempre true.
   */
  dicasMapaVisiveis: boolean;
  /** Quais dicas mostrar, quando não está em silêncio. */
  quaisDicas: DicasFrequency;
  /** Silêncio para os dois: sem selo, sem dicas e sem sugestões
   *  proativas. Os botões continuam onde a pessoa os deixou. */
  silencio: boolean;
  /** Movimento reduzido compartilhado pelas duas presenças. O ajuste do
   *  sistema operacional continua valendo por cima, em cada superfície. */
  movimentoReduzido: boolean;
}

export const DEFAULT_ASSISTENTE_PREFS: AssistentePrefs = {
  mascoteVisivel: true,
  calangoGptVisivel: true,
  ultimoModo: 'dicas',
  dicasMapaVisiveis: true,
  // OR6: padrão menos interruptivo, só dicas importantes. Quem já
  // escolheu "todas" mantém a escolha guardada.
  quaisDicas: 'importantes',
  silencio: false,
  movimentoReduzido: false,
};

export const DICAS_FREQUENCY_LABELS: Record<DicasFrequency, string> = {
  sempre: 'Todas as dicas',
  importantes: 'Só as importantes',
  desligado: 'Nenhuma dica',
};

export const DICAS_FREQUENCY_HINTS: Record<DicasFrequency, string> = {
  sempre: 'Inclui avisos informativos da tela, como estoque baixo e eventos próximos.',
  importantes: 'Só atraso, bloqueio e aprovação aguardando você.',
  desligado: 'O botão continua visível, sem selo e sem dicas. Silêncio faz o mesmo e também cala as sugestões do CalangoGPT.',
};

export const assistenteStorageKey = (userId: string): string =>
  prefKey('assistente', userId);

/** Chaves antigas, só para migração e espelho transitório. Nunca são a
 *  fonte depois que a unificada existe. */
export const legacyMascotePrefsKey = (userId: string): string =>
  `calangoverso-mascote-v1:${userId}`;
export const legacyCaliWidgetPrefsKey = (): string =>
  'calangoverso-cali-widget-v1';
export const legacyMapaMascoteOffKey = (): string =>
  'calangoverso-mapa-mascote-off';

export const ASSISTENTE_PREFS_EVENT = 'calangoverso:assistente-prefs';

export interface AssistentePrefsEventDetail {
  userId: string;
  prefs: AssistentePrefs;
}

/** Evento antigo do painel do mascote, disparado no espelho transitório
 *  para o painel atual refletir a mudança sem recarregar. */
const LEGACY_MASCOTE_PREFS_EVENT = 'calangoverso:mascote-prefs';

function parseJsonObject(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function parseDicasFrequency(value: unknown): DicasFrequency {
  if (value === 'sempre' || value === 'desligado') return value;
  return 'importantes';
}

const ASSISTENTE_KEYS: (keyof AssistentePrefs)[] = [
  'mascoteVisivel', 'calangoGptVisivel', 'ultimoModo', 'dicasMapaVisiveis',
  'quaisDicas', 'silencio', 'movimentoReduzido',
];

export function parseAssistenteModo(value: unknown): AssistenteModo {
  return value === 'perguntar' ? 'perguntar' : 'dicas';
}

/**
 * Estado do launcher único a partir das preferências (onda C, função
 * pura). Um botão só: ele aparece se pelo menos um modo não foi
 * ocultado. Modo ocultado continua ocultado dentro do painel (aba
 * desabilitada com caminho para Configurações): migrar não ressuscita
 * presença. Quem ocultou os dois não tem launcher. O modo inicial é o
 * último usado, caindo para o modo visível quando o último foi
 * ocultado depois.
 */
export interface LauncherState {
  visible: boolean;
  dicas: boolean;
  perguntar: boolean;
  initialMode: AssistenteModo;
}

export function launcherState(prefs: AssistentePrefs): LauncherState {
  const dicas = prefs.mascoteVisivel;
  const perguntar = prefs.calangoGptVisivel;
  const initialMode = prefs.ultimoModo === 'perguntar' && perguntar
    ? 'perguntar'
    : dicas ? 'dicas' : 'perguntar';
  return { visible: dicas || perguntar, dicas, perguntar, initialMode };
}

/** Normaliza um objeto qualquer para AssistentePrefs. Campo ausente ou
 *  inválido cai no padrão; false explícito nunca vira true. */
export function parseAssistentePrefs(raw: string | null | undefined): AssistentePrefs {
  const obj = parseJsonObject(raw) ?? {};
  return {
    mascoteVisivel: obj.mascoteVisivel !== false,
    calangoGptVisivel: obj.calangoGptVisivel !== false,
    ultimoModo: parseAssistenteModo(obj.ultimoModo),
    dicasMapaVisiveis: true,
    quaisDicas: obj.dicasMapaVisiveis === false
      ? 'desligado'
      : parseDicasFrequency(obj.quaisDicas),
    silencio: obj.silencio === true,
    movimentoReduzido: obj.movimentoReduzido === true,
  };
}

export interface AssistenteLegacyRaw {
  /** Conteúdo bruto da chave unificada, se já existir. */
  unificado?: string | null;
  /** Chave antiga do companheiro: { visible, frequency }. */
  mascote?: string | null;
  /** Chave antiga global do widget: { hidden, reducedMotion }. */
  widget?: string | null;
  /** Chave antiga global do mapa: '1' quando as dicas foram desligadas. */
  mapaOff?: string | null;
}

/**
 * Resolve a preferência a partir dos conteúdos brutos (função pura).
 * Unificada válida com pelo menos um campo conhecido vence. Sem ela,
 * migra das antigas sem ressuscitar presença ocultada: hidden, visible
 * false e mapa desligado nascem ocultos. Unificada ilegível ou vazia
 * não apaga o que as antigas diziam.
 */
export function resolveAssistentePrefs(raw: AssistenteLegacyRaw): AssistentePrefs {
  const unificado = parseJsonObject(raw.unificado);
  if (unificado && ASSISTENTE_KEYS.some((key) => key in unificado)) {
    return parseAssistentePrefs(raw.unificado);
  }
  const mascote = parseJsonObject(raw.mascote);
  const widget = parseJsonObject(raw.widget);
  return {
    mascoteVisivel: mascote?.visible !== false,
    calangoGptVisivel: widget?.hidden !== true,
    ultimoModo: 'dicas',
    dicasMapaVisiveis: true,
    quaisDicas: raw.mapaOff === '1'
      ? 'desligado'
      : parseDicasFrequency(mascote?.frequency),
    silencio: false,
    movimentoReduzido: widget?.reducedMotion === true,
  };
}

/** Frequência que o companheiro deve aplicar: silêncio desliga as dicas
 *  sem apagar a escolha guardada em quaisDicas. */
export function frequenciaEfetiva(prefs: AssistentePrefs): DicasFrequency {
  return prefs.silencio ? 'desligado' : prefs.quaisDicas;
}

/** Há dica ou sugestão proativa para mostrar? Silêncio e "nenhuma dica"
 *  calam o companheiro; o widget usa só o silêncio para as sugestões. */
export function dicasAtivas(prefs: AssistentePrefs): boolean {
  return frequenciaEfetiva(prefs) !== 'desligado';
}

function mirrorLegacyAssistentePrefs(userId: string, prefs: AssistentePrefs): void {
  writePref(legacyMascotePrefsKey(userId), JSON.stringify({
    visible: prefs.mascoteVisivel,
    frequency: frequenciaEfetiva(prefs),
  }));
  writePref(legacyCaliWidgetPrefsKey(), JSON.stringify({
    hidden: !prefs.calangoGptVisivel,
    reducedMotion: prefs.movimentoReduzido,
  }));
  if (frequenciaEfetiva(prefs) === 'desligado' || !prefs.mascoteVisivel) {
    writePref(legacyMapaMascoteOffKey(), '1');
  } else {
    removePref(legacyMapaMascoteOffKey());
  }
}

/**
 * Lê a preferência do usuário, migrando das chaves antigas na primeira
 * vez (grava a unificada e o espelho). Chamar em efeito, nunca durante
 * a renderização.
 */
export function readAssistentePrefs(userId: string): AssistentePrefs {
  const unificado = readPref(assistenteStorageKey(userId));
  const prefs = resolveAssistentePrefs({
    unificado,
    mascote: readPref(legacyMascotePrefsKey(userId)),
    widget: readPref(legacyCaliWidgetPrefsKey()),
    mapaOff: readPref(legacyMapaMascoteOffKey()),
  });
  const obj = parseJsonObject(unificado);
  if (!obj || !ASSISTENTE_KEYS.some((key) => key in obj)) {
    writePref(assistenteStorageKey(userId), JSON.stringify(prefs));
    mirrorLegacyAssistentePrefs(userId, prefs);
  }
  return prefs;
}

/** Grava a unificada, o espelho transitório e avisa a própria aba. */
export function writeAssistentePrefs(userId: string, prefs: AssistentePrefs): void {
  writePref(assistenteStorageKey(userId), JSON.stringify(prefs));
  mirrorLegacyAssistentePrefs(userId, prefs);
  try {
    window.dispatchEvent(new CustomEvent<AssistentePrefsEventDetail>(
      ASSISTENTE_PREFS_EVENT, { detail: { userId, prefs } },
    ));
    window.dispatchEvent(new CustomEvent(LEGACY_MASCOTE_PREFS_EVENT, {
      detail: {
        userId,
        prefs: { visible: prefs.mascoteVisivel, frequency: frequenciaEfetiva(prefs) },
      },
    }));
  } catch { /* ambiente sem window */ }
  announcePreferenceChange();
}

// --- Sincronização por conta (0066, decisão 9) ---------------------------
//
// A linha em ai_assistant_preferences é a fonte entre aparelhos; a
// cópia do navegador é reserva declarada quando a conta não responde
// ou a migration ainda não chegou. Mapeamento puro para a suíte
// provar ida e volta sem banco.

export interface AssistentePrefsRow {
  user_id: string;
  mascote_visivel: boolean;
  calango_gpt_visivel: boolean;
  ultimo_modo: string;
  quais_dicas: string;
  silencio: boolean;
  movimento_reduzido: boolean;
}

export function assistentePrefsToRow(
  userId: string, prefs: AssistentePrefs,
): AssistentePrefsRow {
  return {
    user_id: userId,
    mascote_visivel: prefs.mascoteVisivel,
    calango_gpt_visivel: prefs.calangoGptVisivel,
    ultimo_modo: prefs.ultimoModo,
    quais_dicas: prefs.quaisDicas,
    silencio: prefs.silencio,
    movimento_reduzido: prefs.movimentoReduzido,
  };
}

export function assistentePrefsFromRow(
  row: Partial<AssistentePrefsRow> | Record<string, unknown> | null | undefined,
): AssistentePrefs | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Partial<AssistentePrefsRow>;
  return {
    mascoteVisivel: r.mascote_visivel !== false,
    calangoGptVisivel: r.calango_gpt_visivel !== false,
    ultimoModo: parseAssistenteModo(r.ultimo_modo),
    dicasMapaVisiveis: true,
    quaisDicas: parseDicasFrequency(r.quais_dicas),
    silencio: r.silencio === true,
    movimentoReduzido: r.movimento_reduzido === true,
  };
}
