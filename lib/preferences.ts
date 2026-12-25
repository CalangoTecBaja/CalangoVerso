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
// * Dashboard (ordem/ocultos/visões nomeadas) e sidebar (recolhido,
//   favoritos, recentes, grupos) são POR USUÁRIO: trocar de perfil no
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
  compacta: 'Mais registros por tela; alvos de toque de 40px.',
  confortavel: 'Mais respiro entre cartões e linhas; alvos de toque de 44px.',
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
