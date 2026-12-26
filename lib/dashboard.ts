import { birthdaysOfMonth, type BirthdayOccurrence } from './birthdays';
import { civilTimeOf, civilToday, fmtMonthYear } from './format';
import { isOwnReminder, ownReminders } from './lembretes';
import {
  currentSeasonResolution, type CurrentSeasonResolution,
} from './seasons';
import { dashboardStorageKey } from './preferences';
import {
  isTaskBlocked, isTaskOverdue, subsystemProgress, taskBlockReason,
} from './schedule';
import type {
  HubData, Member, Permission, Prototype, RoleSlug, Season, Task,
} from './types';
import { singleRoleOf } from './hierarquia';
import { TASK_STATUS_LABELS } from './types';

// ---------------------------------------------------------------------------
// Dashboard inteligente do Início (spec §§13–14): lógica pura, sem React.
//
// Regras que este arquivo carrega:
// * Tudo é derivado de registros existentes — nenhum número, percentual ou
//   data é inventado. Percentual só aparece como razão explícita entre duas
//   contagens exibidas (ex.: "3/7 tarefas concluídas").
// * Widget nunca concede acesso: cada widget e cada seção interna só existe
//   quando a pessoa tem a permissão do módulo dono do dado. Sem permissão,
//   o widget some (não aparece vazio anunciando o que não pode abrir).
// * Pessoal × institucional são grupos rotulados e separados; nenhuma
//   métrica se repete entre indicadores, marco, radar e agenda (o detalhe
//   em lista não repete a contagem do indicador).
// * Atividade recente nunca lê coleção sensível (dados pessoais/saúde/
//   emergência/logs de acesso), financeiro detalhado, candidatos ou
//   pilotos — mesmo para quem tem a permissão dessas telas, o resumo do
//   dashboard não é o lugar desse dado.
// * Preferências de personalização são só ordem/visibilidade de widgets,
//   salvas por usuário no navegador (localStorage) — nenhum dado da equipe
//   entra nelas.
// ---------------------------------------------------------------------------

export type DashboardWidgetId =
  | 'indicadores' | 'marco' | 'radar' | 'agenda' | 'atividade' | 'financeiro'
  | 'aniversarios';

export const DASHBOARD_WIDGETS: DashboardWidgetId[] = [
  'indicadores', 'marco', 'radar', 'agenda', 'aniversarios', 'atividade',
  'financeiro',
];

export const WIDGET_LABELS: Record<DashboardWidgetId, string> = {
  indicadores: 'Indicadores',
  marco: 'Próximo marco / competição',
  radar: 'Radar da equipe',
  agenda: 'Agenda',
  atividade: 'Atividade recente',
  financeiro: 'Financeiro autorizado',
  aniversarios: 'Aniversariantes do mês',
};

export const WIDGET_DESCRIPTIONS: Record<DashboardWidgetId, string> = {
  indicadores: 'Suas atividades e os números da equipe.',
  marco: 'Contagem regressiva do próximo marco ou competição cadastrado.',
  radar: 'Subsistemas, o que está travando, estoque, aprovações e pendências.',
  agenda: 'Próximas datas do Calendário, sem repetir a aba inteira.',
  atividade: 'Resumo do que mudou nos registros que você pode ver.',
  financeiro: 'Saldo realizado e previstos (só com permissão financeira).',
  aniversarios: 'Quem faz aniversário neste mês, na ordem dos dias (só dia e mês).',
};

export type HasPermission = (permission: Permission) => boolean;

export interface DashboardInput {
  data: HubData;
  user: Member;
  has: HasPermission;
  now?: number;
  /** Fila de cadastros sem perfil (modo Supabase); só entra no radar de
   *  quem tem members.approve (Capitania e Vice-capitania), que é quem
   *  pode abrir a fila. Selo técnico não vê a fila pelo selo. */
  pendingRegistrationsCount?: number;
  selectedSeasonId?: string | null;
  selectedPrototypeId?: string | null;
}

const DAY = 24 * 60 * 60 * 1000;

function time(iso?: string | null): number {
  if (!iso) return Number.NaN;
  return new Date(iso).getTime();
}

/** Dias de calendário até a data (hoje = 0), independente da hora. */
export function calendarDaysUntil(atIso: string, now: number): number {
  const startOfDay = (ms: number) => {
    const d = new Date(ms);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  return Math.max(0, Math.round((startOfDay(time(atIso)) - startOfDay(now)) / DAY));
}

function isOpen(task: Task): boolean {
  return task.status !== 'concluido';
}

// Bloqueada e atrasada têm definição única em lib/schedule.ts (C1),
// reusada aqui, no mascote e em Minhas atividades. Reexportadas para
// quem já importava daqui não quebrar; a conta mora num lugar só.
export { isTaskBlocked, taskBlockReason };

// ---------------------------------------------------------------------------
// Presets por cargo (§14). O preset só define ORDEM inicial dos widgets; a
// disponibilidade continua sendo decidida pelas permissões reais — preset
// de Capitania não entrega Financeiro a quem não tem finance.view.
// ---------------------------------------------------------------------------

export interface DashboardPreset {
  key: string;
  label: string;
  order: DashboardWidgetId[];
}

const PRESETS: Record<string, DashboardPreset> = {
  capitania: {
    key: 'capitania', label: 'Capitania',
    order: ['indicadores', 'marco', 'radar', 'financeiro', 'agenda', 'aniversarios', 'atividade'],
  },
  'vice-capitania': {
    key: 'vice-capitania', label: 'Vice-capitania',
    order: ['indicadores', 'radar', 'marco', 'agenda', 'aniversarios', 'financeiro', 'atividade'],
  },
  gerente: {
    key: 'gerente', label: 'Gerência',
    order: ['indicadores', 'radar', 'agenda', 'marco', 'aniversarios', 'financeiro', 'atividade'],
  },
  lider_subsistema: {
    key: 'lider_subsistema', label: 'Líder',
    order: ['indicadores', 'radar', 'agenda', 'marco', 'aniversarios', 'atividade', 'financeiro'],
  },
  membro: {
    key: 'membro', label: 'Membro',
    order: ['indicadores', 'agenda', 'marco', 'aniversarios', 'atividade', 'radar', 'financeiro'],
  },
  trainee: {
    key: 'trainee', label: 'Trainee',
    order: ['indicadores', 'agenda', 'marco', 'aniversarios', 'atividade', 'radar', 'financeiro'],
  },
  orientador: {
    key: 'orientador', label: 'Orientador',
    order: ['marco', 'agenda', 'radar', 'indicadores', 'aniversarios', 'financeiro', 'atividade'],
  },
};

// Preset pelo cargo único. Com cargos acumulados legados, vale o maior
// cargo pelo rank. Selo técnico e função piloto não são cargo e não têm
// preset próprio (H1+H2).
export function presetForRoles(roles: RoleSlug[]): DashboardPreset {
  const role = singleRoleOf(roles);
  return role ? PRESETS[role] : PRESETS.membro;
}

/** Widgets que a pessoa pode ver, já na ordem do preset. Sem permissão =
 *  widget ausente (nem a personalização o oferece). */
export function availableWidgets(has: HasPermission, preset: DashboardPreset): DashboardWidgetId[] {
  const available = (id: DashboardWidgetId): boolean => {
    switch (id) {
      case 'indicadores': return has('dashboard.view');
      case 'marco': return has('projects.view') || has('competitions.view');
      case 'radar':
        return has('subsystems.view') || has('projects.view') || has('inventory.view')
          || has('purchases.view') || has('purchases.approve') || has('purchases.request')
          || has('members.approve') || has('members.manage') || has('recruitment.view')
          || has('quality.view');
      case 'agenda':
        return has('calendar.view') || has('announcements.view')
          || has('competitions.view') || has('projects.view') || has('dashboard.view');
      case 'atividade':
        return has('projects.view') || has('inventory.view') || has('announcements.view')
          || has('knowledge.view') || has('engineering.view') || has('dashboard.view');
      case 'financeiro': return has('finance.view');
      case 'aniversarios': return has('members.view_directory');
      default: return false;
    }
  };
  return preset.order.filter(available);
}

// ---------------------------------------------------------------------------
// Personalização: ordem + ocultos, por usuário, sem dado sensível.
// ---------------------------------------------------------------------------

export interface DashboardPrefs {
  order: DashboardWidgetId[];
  hidden: DashboardWidgetId[];
}

export function defaultPrefs(available: DashboardWidgetId[]): DashboardPrefs {
  // OR6: Dashboard enxuto por padrão, sem repetir abas vizinhas.
  // Atividade recente e Financeiro têm casa própria (registros e
  // aba Financeiro) e nascem ocultos; continuam disponíveis em
  // Personalizar, nada é removido. Preferência já salva não muda.
  const hidden = (['atividade', 'financeiro'] as DashboardWidgetId[])
    .filter((id) => available.includes(id));
  return { order: [...available], hidden };
}

/** Normaliza preferências salvas contra os widgets disponíveis HOJE:
 *  desconhecido/duplicado sai, widget novo (ou recém-permitido) entra no
 *  fim na ordem do preset, oculto só vale para widget disponível. Assim,
 *  perder uma permissão nunca deixa widget fantasma na preferência. */
export function normalizePrefs(
  raw: unknown, available: DashboardWidgetId[],
): DashboardPrefs {
  const fallback = defaultPrefs(available);
  if (!raw || typeof raw !== 'object') return fallback;
  const record = raw as Record<string, unknown>;
  const clean = (value: unknown): DashboardWidgetId[] => {
    if (!Array.isArray(value)) return [];
    const seen = new Set<DashboardWidgetId>();
    const out: DashboardWidgetId[] = [];
    for (const item of value) {
      if (typeof item !== 'string') continue;
      const id = item as DashboardWidgetId;
      if (!available.includes(id) || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  };
  const order = clean(record.order);
  for (const id of available) if (!order.includes(id)) order.push(id);
  return { order, hidden: clean(record.hidden) };
}

export function parsePrefs(json: string | null, available: DashboardWidgetId[]): DashboardPrefs {
  if (!json) return defaultPrefs(available);
  try {
    return normalizePrefs(JSON.parse(json), available);
  } catch {
    return defaultPrefs(available);
  }
}

export function prefsStorageKey(userId: string): string {
  return dashboardStorageKey(userId);
}

export function visibleWidgets(prefs: DashboardPrefs): DashboardWidgetId[] {
  return prefs.order.filter((id) => !prefs.hidden.includes(id));
}

/** Move um widget uma posição entre os VISÍVEIS (ocultos não viram
 *  obstáculo invisível para os botões subir/descer). */
export function moveWidget(
  prefs: DashboardPrefs, id: DashboardWidgetId, direction: -1 | 1,
): DashboardPrefs {
  const visible = visibleWidgets(prefs);
  const index = visible.indexOf(id);
  const target = visible[index + direction];
  if (index < 0 || !target) return prefs;
  const order = [...prefs.order];
  const a = order.indexOf(id);
  const b = order.indexOf(target);
  [order[a], order[b]] = [order[b], order[a]];
  return { ...prefs, order };
}

export function toggleWidget(prefs: DashboardPrefs, id: DashboardWidgetId): DashboardPrefs {
  const hidden = prefs.hidden.includes(id)
    ? prefs.hidden.filter((h) => h !== id)
    : [...prefs.hidden, id];
  return { ...prefs, hidden };
}

export function prefsEqual(a: DashboardPrefs, b: DashboardPrefs): boolean {
  return a.order.length === b.order.length
    && a.order.every((id, index) => id === b.order[index])
    && a.hidden.length === b.hidden.length
    && a.hidden.every((id) => b.hidden.includes(id));
}

// ---------------------------------------------------------------------------
// Visões nomeadas (P3): configurações salvas pela própria pessoa, no mesmo
// registro localStorage por usuário (lib/preferences.ts). Só ids de widget
// e o nome que a pessoa deu à visão — nenhum dado da equipe.
//
// A visão guarda a configuração normalizada contra TODOS os widgets
// conhecidos; ao APLICAR (e ao abrir o dashboard com visão padrão), ela é
// normalizada contra as permissões de HOJE: widget sem permissão nunca
// aparece, mesmo numa visão salva quando a pessoa ainda tinha acesso. Se a
// permissão voltar, a visão volta a mostrá-lo — aplicar não apaga a visão.
// ---------------------------------------------------------------------------

export interface DashboardView {
  id: string;
  name: string;
  prefs: DashboardPrefs;
}

export interface DashboardState {
  /** Configuração em uso agora (já normalizada contra as permissões). */
  current: DashboardPrefs;
  views: DashboardView[];
  /** Visão aplicada automaticamente ao abrir o dashboard, se houver. */
  defaultViewId: string | null;
  /** Visão da qual a configuração atual partiu (pode estar "alterada"). */
  activeViewId: string | null;
}

export const MAX_DASHBOARD_VIEWS = 12;
export const MAX_VIEW_NAME_LENGTH = 40;

export function emptyDashboardState(available: DashboardWidgetId[]): DashboardState {
  return {
    current: defaultPrefs(available), views: [],
    defaultViewId: null, activeViewId: null,
  };
}

/** Nome válido: 1–40 caracteres, espaços colapsados. Null = inválido. */
export function normalizeViewName(raw: string): string | null {
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_VIEW_NAME_LENGTH).trim();
  return name ? name : null;
}

function nameTaken(views: DashboardView[], name: string, exceptId?: string): boolean {
  const folded = name.toLocaleLowerCase('pt-BR');
  return views.some(
    (view) => view.id !== exceptId && view.name.toLocaleLowerCase('pt-BR') === folded,
  );
}

/** Saneia a configuração de uma visão contra o universo de widgets SEM
 *  completar os que faltam: widget que a pessoa não tinha ao salvar não
 *  entra na visão se a permissão aparecer depois. */
function normalizeViewPrefs(raw: unknown): DashboardPrefs {
  const clean = (value: unknown): DashboardWidgetId[] => {
    if (!Array.isArray(value)) return [];
    const seen = new Set<DashboardWidgetId>();
    const out: DashboardWidgetId[] = [];
    for (const item of value) {
      if (typeof item !== 'string') continue;
      const id = item as DashboardWidgetId;
      if (!DASHBOARD_WIDGETS.includes(id) || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  };
  if (!raw || typeof raw !== 'object') return { order: [], hidden: [] };
  const record = raw as Record<string, unknown>;
  return { order: clean(record.order), hidden: clean(record.hidden) };
}

/** Visões vindas do armazenamento: ids/nomes saneados, duplicados fora,
 *  configuração saneada contra o universo de widgets (não contra as
 *  permissões do momento — ver comentário da seção). */
export function normalizeViews(raw: unknown): DashboardView[] {
  if (!Array.isArray(raw)) return [];
  const views: DashboardView[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === 'string' && record.id ? record.id : null;
    const name = typeof record.name === 'string' ? normalizeViewName(record.name) : null;
    if (!id || !name) continue;
    if (views.some((view) => view.id === id) || nameTaken(views, name)) continue;
    views.push({ id, name, prefs: normalizeViewPrefs(record.prefs) });
    if (views.length >= MAX_DASHBOARD_VIEWS) break;
  }
  return views;
}

/** Lê o registro salvo. Aceita o formato pré-P3 ({order, hidden}) e o
 *  atual ({current, views, defaultViewId, activeViewId}); qualquer coisa
 *  ilegível cai no preset, sem quebrar a tela. */
export function parseDashboardState(
  json: string | null, available: DashboardWidgetId[],
): DashboardState {
  const fallback = emptyDashboardState(available);
  if (!json) return fallback;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return fallback;
  }
  if (!raw || typeof raw !== 'object') return fallback;
  const record = raw as Record<string, unknown>;
  const views = normalizeViews(record.views);
  const knownId = (value: unknown): string | null =>
    typeof value === 'string' && views.some((view) => view.id === value) ? value : null;
  return {
    current: normalizePrefs(record.current ?? record, available),
    views,
    defaultViewId: knownId(record.defaultViewId),
    activeViewId: knownId(record.activeViewId),
  };
}

/** Estado ao abrir o dashboard: havendo visão padrão, ela é aplicada
 *  (normalizada contra as permissões atuais) — é o sentido de "padrão".
 *  Sem padrão, vale a última configuração usada. */
export function resolveInitialState(
  state: DashboardState, available: DashboardWidgetId[],
): DashboardState {
  const fallback = state.defaultViewId
    ? applyView(state, state.defaultViewId, available)
    : state;
  return {
    ...fallback,
    current: normalizePrefs(fallback.current, available),
    activeViewId: fallback.activeViewId
      && fallback.views.some((view) => view.id === fallback.activeViewId)
      ? fallback.activeViewId
      : null,
  };
}

export type ViewResult =
  | { ok: true; state: DashboardState }
  | { ok: false; error: string };

/** Salva a configuração atual como visão nomeada e a marca como ativa. */
export function createView(
  state: DashboardState, rawName: string, id: string,
): ViewResult {
  const name = normalizeViewName(rawName);
  if (!name) return { ok: false, error: 'Dê um nome à visão.' };
  if (nameTaken(state.views, name)) {
    return { ok: false, error: `Já existe uma visão chamada “${name}”.` };
  }
  if (state.views.length >= MAX_DASHBOARD_VIEWS) {
    return {
      ok: false,
      error: `Limite de ${MAX_DASHBOARD_VIEWS} visões atingido. Exclua uma para salvar outra.`,
    };
  }
  if (state.views.some((view) => view.id === id)) {
    return { ok: false, error: 'Não foi possível salvar a visão. Tente de novo.' };
  }
  const view: DashboardView = {
    id,
    name,
    prefs: normalizeViewPrefs(state.current),
  };
  return {
    ok: true,
    state: { ...state, views: [...state.views, view], activeViewId: id },
  };
}

/** Configuração resultante de aplicar uma visão com as permissões de hoje:
 *  widget sem permissão sai; widget disponível que a visão não conhecia
 *  (permissão nova ou widget novo) entra OCULTO no fim — a visão não muda
 *  de cara, mas ele continua alcançável em Personalizar para mostrar. */
export function appliedPrefs(
  view: DashboardView, available: DashboardWidgetId[],
): DashboardPrefs {
  const applied = normalizePrefs(view.prefs, available);
  const absent = available.filter((id) => !view.prefs.order.includes(id));
  return {
    order: applied.order,
    hidden: [...applied.hidden, ...absent.filter((id) => !applied.hidden.includes(id))],
  };
}

/** Aplica uma visão normalizando contra as permissões atuais: widget sem
 *  permissão nunca aparece (a visão salva não é alterada). */
export function applyView(
  state: DashboardState, viewId: string, available: DashboardWidgetId[],
): DashboardState {
  const view = state.views.find((item) => item.id === viewId);
  if (!view) return state;
  return {
    ...state,
    current: appliedPrefs(view, available),
    activeViewId: view.id,
  };
}

export function renameView(
  state: DashboardState, viewId: string, rawName: string,
): ViewResult {
  const name = normalizeViewName(rawName);
  if (!name) return { ok: false, error: 'Dê um nome à visão.' };
  if (!state.views.some((view) => view.id === viewId)) {
    return { ok: false, error: 'Visão não encontrada.' };
  }
  if (nameTaken(state.views, name, viewId)) {
    return { ok: false, error: `Já existe uma visão chamada “${name}”.` };
  }
  return {
    ok: true,
    state: {
      ...state,
      views: state.views.map((view) => (view.id === viewId ? { ...view, name } : view)),
    },
  };
}

export function deleteView(state: DashboardState, viewId: string): DashboardState {
  return {
    ...state,
    views: state.views.filter((view) => view.id !== viewId),
    defaultViewId: state.defaultViewId === viewId ? null : state.defaultViewId,
    activeViewId: state.activeViewId === viewId ? null : state.activeViewId,
  };
}

/** Define (ou limpa, com null) a visão padrão de abertura. */
export function setDefaultView(
  state: DashboardState, viewId: string | null,
): DashboardState {
  if (viewId !== null && !state.views.some((view) => view.id === viewId)) return state;
  return { ...state, defaultViewId: viewId };
}

/** Volta ao preset do cargo (ordem do preset, nada oculto), mantendo as
 *  visões salvas e a visão padrão escolhida. */
export function restorePreset(
  state: DashboardState, available: DashboardWidgetId[],
): DashboardState {
  return { ...state, current: defaultPrefs(available), activeViewId: null };
}

/** Resumo derivado de uma visão para a lista: quantos widgets aparecem com
 *  as permissões de hoje, quantos estão ocultos nela e quantos ela guarda
 *  mas a pessoa não pode ver agora (não aparecem ao aplicar). */
export function viewSummary(
  view: DashboardView, available: DashboardWidgetId[],
): { visible: number; hidden: number; unavailable: number } {
  const applied = appliedPrefs(view, available);
  const unavailable = view.prefs.order.filter((id) => !available.includes(id)).length;
  return {
    visible: visibleWidgets(applied).length,
    hidden: applied.hidden.length,
    unavailable,
  };
}

/** A configuração em uso ainda é exatamente a da visão ativa? */
export function isActiveViewModified(
  state: DashboardState, available: DashboardWidgetId[],
): boolean {
  const view = state.views.find((item) => item.id === state.activeViewId);
  if (!view) return false;
  return !prefsEqual(state.current, appliedPrefs(view, available));
}

// ---------------------------------------------------------------------------
// Bloco A — saudação, contexto e pendências pessoais.
// ---------------------------------------------------------------------------

export interface GreetingPending {
  id: string;
  /** O que a contagem conta, sem prometer além da fonte. */
  label: string;
  count: number;
  href: string;
  tone: 'red' | 'yellow' | 'neutral';
}

export interface GreetingShortcut {
  label: string;
  href: string;
  /** Número de estado: sem número maior que zero, o atalho não existe. */
  count: number;
  countLabel: string;
}

export interface GreetingContext {
  greeting: string;
  firstName: string;
  /** Atual derivada do período (legado declarado na resolução). */
  season: Season | null;
  seasonResolution: CurrentSeasonResolution;
  /** Recorte de visualização do cabeçalho, nunca chamado de atual. */
  selectedSeason: Season | null;
  prototype: Prototype | null;
  /** O protótipo exibido é o selecionado, não necessariamente o atual. */
  prototypeSelected: boolean;
  /**
   * Filas reais da pessoa e do cargo (C1): tarefas próprias em atraso
   * ou bloqueadas, cadastros aguardando aprovação, compras aguardando
   * aprovação ou decisão, ficha própria incompleta, lembretes vencidos
   * e notificações não lidas. Só contagem maior que zero vira chip;
   * zerado, nada aparece. Cargo e selo não entram: já estão no perfil.
   */
  pending: GreetingPending[];
  /**
   * Só destino que sidebar e abas não alcançam num clique (subsistema
   * específico da pessoa, Compras) e sempre com número de estado.
   * Sem número, nenhum atalho.
   */
  shortcuts: GreetingShortcut[];
}

export interface OwnProfilePending {
  /** Itens pendentes conhecidos, sem presumir peso no percentual. */
  count: number;
  /** Percentual da completude, quando a linha existe. */
  percent: number | null;
  /** Pendências institucionais nomeáveis (curso, cargo e afins). */
  missingInstitutional: string[];
}

/**
 * Ficha própria incompleta, fonte única do chip do Início e da dica do
 * mascote. Documentos, saúde, telefone e emergência são sensíveis e
 * nunca são lidos aqui: só o percentual, as categorias genéricas da
 * completude (member_completeness) e os campos institucionais do
 * próprio membro. Sem linha de completude e sem pendência
 * institucional conhecida, devolve null: nada é afirmado sobre
 * categoria sensível sem a conta.
 */
export function ownProfilePending(
  data: HubData, user: Member,
): OwnProfilePending | null {
  if (user.status !== 'ativo') return null;
  const me = data.members.find((m) => m.id === user.id) ?? user;
  const institutional = [
    { done: Boolean(me.course?.trim()), label: 'curso' },
    { done: me.roles.length > 0, label: 'cargo' },
    { done: me.subsystem_ids.length > 0, label: 'subsistema' },
    {
      done: Boolean(me.entry_date || me.entry_season_id || me.entry_year),
      label: 'ingresso na equipe',
    },
  ];
  const missingInstitutional = institutional
    .filter((item) => !item.done)
    .map((item) => item.label);
  const row = data.member_completeness
    .find((c) => c.member_id === user.id);
  const percent = row
    ? Math.max(0, Math.min(100, Math.round(row.percent)))
    : null;
  if (percent !== null && percent >= 100 && !missingInstitutional.length) {
    return null;
  }
  if (percent === null && !missingInstitutional.length) return null;
  const missingCategories = row?.missing_categories?.length ?? 0;
  const count = Math.max(
    missingInstitutional.length, missingCategories,
    percent !== null && percent < 100 ? 1 : 0,
  );
  if (count <= 0) return null;
  return { count, percent, missingInstitutional };
}

const INACTIVE_PROTOTYPE = /aposent|conclu|arquiv|encerr/i;

/** Atual derivada do período em America/Bahia. A selecionada no
 *  cabeçalho é recorte de visualização e nunca vence a atual aqui. */
export function currentSeason(
  data: HubData, today: string = civilToday(),
): Season | null {
  return currentSeasonResolution(data.seasons, today).season;
}

/** Protótipo exibido: o selecionado no shell, declarado como
 *  selecionado; senão o ativo da temporada atual derivada. Sem carro
 *  na atual, nenhum é eleito de outra temporada como atual. */
export function currentPrototype(
  data: HubData, season: Season | null, selectedPrototypeId?: string | null,
): Prototype | null {
  const selected = data.prototypes.find((p) => p.id === selectedPrototypeId);
  if (selected) return selected;
  if (!season) return null;
  return data.prototypes.find(
    (p) => p.season_id === season.id
      && !INACTIVE_PROTOTYPE.test(p.status)) ?? null;
}

export function relevantNotifications(data: HubData, userId: string) {
  return data.notifications
    .filter((n) => !n.user_id || n.user_id === userId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function safeInternalHref(href?: string): string | null {
  if (!href || !href.startsWith('/') || href.startsWith('//')) return null;
  return href;
}

export function greetingContext(input: DashboardInput): GreetingContext {
  const { data, user, has } = input;
  const now = input.now ?? Date.now();
  const hour = Number((civilTimeOf(new Date(now).toISOString()) ?? '12:00')
    .slice(0, 2));
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const display = user.display_name?.trim() || user.full_name;
  const canSeeSeason = has('prototypes.view') || has('dashboard.view');
  const seasonResolution = currentSeasonResolution(
    canSeeSeason ? data.seasons : [], civilToday(new Date(now)));
  const season = seasonResolution.season;
  const selectedSeason = canSeeSeason
    ? data.seasons.find((s) => s.id === input.selectedSeasonId) ?? null
    : null;
  const prototype = has('prototypes.view')
    ? currentPrototype(data, season, input.selectedPrototypeId) : null;
  const prototypeSelected = Boolean(
    prototype && input.selectedPrototypeId === prototype.id);

  const mine = data.tasks.filter((t) => isOpen(t) && t.assignee_ids.includes(user.id));
  const pending: GreetingPending[] = [];
  if (has('projects.view')) {
    const overdue = mine.filter((t) => isTaskOverdue(t, now)).length;
    const blocked = mine.filter((t) => isTaskBlocked(t, data.tasks)).length;
    if (overdue) {
      pending.push({
        id: 'tarefas-atrasadas',
        label: overdue === 1 ? 'tarefa sua em atraso' : 'tarefas suas em atraso',
        count: overdue, href: '/inicio?aba=minhas-atividades', tone: 'red',
      });
    }
    if (blocked) {
      pending.push({
        id: 'tarefas-bloqueadas',
        label: blocked === 1 ? 'tarefa sua bloqueada' : 'tarefas suas bloqueadas',
        count: blocked, href: '/inicio?aba=minhas-atividades', tone: 'yellow',
      });
    }
  }
  // Fila de cadastros sem perfil: só quem aprova (members.approve) vê a
  // contagem, que vem do chamador (pendingRegistrationsCount). Selo
  // técnico sozinho não vê a fila pelo selo.
  const registrations = input.pendingRegistrationsCount ?? 0;
  if (has('members.approve' as Permission) && registrations > 0) {
    pending.push({
      id: 'cadastros-aprovacao',
      label: registrations === 1
        ? 'cadastro aguardando aprovação' : 'cadastros aguardando aprovação',
      count: registrations,
      href: '/administracao?aba=administracao', tone: 'yellow',
    });
  }
  // Compras aguardando decisão (solicitada ou em cotação), no mesmo
  // recorte do radar: quem aprova vê a fila de aprovação, quem só vê
  // compras vê a fila de decisão, quem só solicita vê as próprias.
  const openPurchases = data.purchase_requests
    .filter((purchase) => purchase.status === 'solicitada'
      || purchase.status === 'em_cotacao');
  if (has('purchases.approve') && openPurchases.length) {
    pending.push({
      id: 'compras-aprovacao',
      label: openPurchases.length === 1
        ? 'compra aguardando aprovação' : 'compras aguardando aprovação',
      count: openPurchases.length,
      href: '/financeiro?aba=compras', tone: 'yellow',
    });
  } else if (has('purchases.view') && openPurchases.length) {
    pending.push({
      id: 'compras-decisao',
      label: openPurchases.length === 1
        ? 'compra aguardando decisão' : 'compras aguardando decisão',
      count: openPurchases.length,
      href: '/financeiro?aba=compras', tone: 'yellow',
    });
  } else if (has('purchases.request')) {
    const ownOpen = openPurchases.filter((purchase) => purchase.requested_by === user.id);
    if (ownOpen.length) {
      pending.push({
        id: 'minhas-compras-decisao',
        label: ownOpen.length === 1
          ? 'solicitação sua de compra aguardando decisão'
          : 'solicitações suas de compra aguardando decisão',
        count: ownOpen.length,
        href: '/financeiro?aba=compras', tone: 'neutral',
      });
    }
  }
  // Ficha própria incompleta: mesma fonte da dica do mascote
  // (ownProfilePending). Sem dado de completude e sem pendência
  // institucional conhecida, nenhum chip afirma pendência.
  if (has('members.view_directory')) {
    const profile = ownProfilePending(data, user);
    if (profile) {
      pending.push({
        id: 'minha-ficha',
        label: profile.count === 1
          ? 'item pendente na sua ficha' : 'itens pendentes na sua ficha',
        count: profile.count,
        href: `/equipe/membros/${user.id}`, tone: 'yellow',
      });
    }
  }
  // Lembrete é individual (0054): só os próprios contam, mesmo se a
  // coleção trouxer alheio no demo ou em carga antiga.
  const lateReminders = ownReminders(data.reminders, user.id).filter(
    (r) => !r.is_done && time(r.due_at) < now,
  ).length;
  if (lateReminders) {
    pending.push({
      id: 'lembretes-vencidos',
      label: lateReminders === 1 ? 'lembrete seu vencido' : 'lembretes seus vencidos',
      count: lateReminders, href: '/inicio?aba=lembretes', tone: 'red',
    });
  }
  const unread = relevantNotifications(data, user.id).filter((n) => !n.is_read);
  if (unread.length) {
    pending.push({
      id: 'notificacoes',
      label: unread.length === 1 ? 'notificação não lida' : 'notificações não lidas',
      count: unread.length,
      href: safeInternalHref(unread[0].href) ?? '/inicio?aba=comunicados',
      tone: 'neutral',
    });
  }

  // Atalhos (C1): só destino que sidebar e abas não alcançam num clique
  // e sempre com número de estado. Destino de aba vizinha (Minhas
  // atividades, Calendário, Kanban e afins) não é atalho, é repetição.
  const shortcuts: GreetingShortcut[] = [];
  const mySubsystemId = user.primary_subsystem_id ?? user.subsystem_ids[0];
  const mySubsystem = mySubsystemId
    ? data.subsystems.find((s) => s.id === mySubsystemId && s.is_active)
    : undefined;
  if (mySubsystem && has('subsystems.view') && has('projects.view')) {
    const attention = data.tasks.filter((t) => t.subsystem_id === mySubsystem.id
      && isOpen(t)
      && (isTaskOverdue(t, now) || isTaskBlocked(t, data.tasks))).length;
    if (attention > 0) {
      shortcuts.push({
        label: mySubsystem.name,
        href: `/subsistemas/${mySubsystem.id}`,
        count: attention,
        countLabel: attention === 1
          ? 'tarefa em atraso ou bloqueada' : 'tarefas em atraso ou bloqueadas',
      });
    }
  }
  // Compras aprovadas aguardando compra: estado distinto da fila de
  // decisão acima, para o atalho não repetir o chip. Mesmo recorte de
  // permissão da fila: aprova ou vê, todas; só solicita, as próprias.
  const approvedPurchases = data.purchase_requests
    .filter((purchase) => purchase.status === 'aprovada');
  const approvedCount = has('purchases.approve') || has('purchases.view')
    ? approvedPurchases.length
    : has('purchases.request')
      ? approvedPurchases.filter((purchase) => purchase.requested_by === user.id).length
      : 0;
  if (approvedCount > 0) {
    shortcuts.push({
      label: 'Compras',
      href: '/financeiro?aba=compras',
      count: approvedCount,
      countLabel: approvedCount === 1
        ? 'aprovada aguardando compra' : 'aprovadas aguardando compra',
    });
  }

  return {
    greeting,
    firstName: display.split(' ')[0],
    season,
    seasonResolution,
    selectedSeason,
    prototype,
    prototypeSelected,
    pending,
    shortcuts,
  };
}

// ---------------------------------------------------------------------------
// Bloco B — indicadores compactos clicáveis, pessoais × institucionais.
// ---------------------------------------------------------------------------

export interface Indicator {
  id: string;
  label: string;
  value: number;
  /** Só critério ou número novo; sem hint, o cartão mostra label e valor. */
  hint?: string;
  href: string;
  tone: 'neutral' | 'red' | 'yellow' | 'green';
}

export interface IndicatorGroups {
  personal: Indicator[];
  institutional: Indicator[];
}

export function indicators(input: DashboardInput): IndicatorGroups {
  const { data, user, has } = input;
  const now = input.now ?? Date.now();
  const personal: Indicator[] = [];
  const institutional: Indicator[] = [];

  if (has('projects.view')) {
    const mine = data.tasks.filter((t) => isOpen(t) && t.assignee_ids.includes(user.id));
    const inProgress = mine.filter((t) => t.status === 'em_andamento');
    const inReview = mine.filter((t) => t.status === 'em_revisao').length;
    const overdue = mine.filter((t) => isTaskOverdue(t, now));
    const blocked = mine.filter((t) => isTaskBlocked(t, data.tasks));
    const upcoming = mine
      .filter((t) => {
        const due = time(t.due_at);
        return !Number.isNaN(due) && due >= now && due <= now + 7 * DAY;
      })
      .sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? ''));
    personal.push(
      {
        id: 'minhas', label: 'Minhas atividades', value: mine.length,
        hint: 'abertas', href: '/inicio?aba=minhas-atividades', tone: 'neutral',
      },
      {
        id: 'andamento', label: 'Em andamento', value: inProgress.length,
        hint: inReview ? `${inReview} em revisão` : undefined,
        href: '/inicio?aba=minhas-atividades', tone: 'neutral',
      },
      {
        id: 'atrasadas', label: 'Atrasadas', value: overdue.length,
        href: '/inicio?aba=minhas-atividades',
        tone: overdue.length ? 'red' : 'neutral',
      },
      {
        id: 'bloqueadas', label: 'Bloqueadas', value: blocked.length,
        hint: 'por dependência ou status', href: '/inicio?aba=minhas-atividades',
        tone: blocked.length ? 'yellow' : 'neutral',
      },
      {
        id: 'prazos', label: 'Próximos prazos', value: upcoming.length,
        hint: upcoming.length
          ? `em 7 dias · próximo: ${upcoming[0].title}`
          : 'nos próximos 7 dias',
        href: '/inicio?aba=calendario', tone: upcoming.length ? 'yellow' : 'neutral',
      },
    );

    const open = data.tasks.filter(isOpen);
    const teamOverdue = open.filter((t) => isTaskOverdue(t, now)).length;
    const teamBlocked = open.filter((t) => isTaskBlocked(t, data.tasks)).length;
    const done = data.tasks.filter((t) => t.status === 'concluido').length;
    institutional.push(
      {
        id: 'equipe-abertas', label: 'Abertas da equipe', value: open.length,
        hint: `${done}/${data.tasks.length} ${done === 1 ? 'concluída' : 'concluídas'} no total`,
        href: '/projetos', tone: 'neutral',
      },
      {
        id: 'equipe-atrasadas', label: 'Atrasadas da equipe', value: teamOverdue,
        href: '/projetos',
        tone: teamOverdue ? 'red' : 'neutral',
      },
      {
        id: 'equipe-bloqueadas', label: 'Bloqueadas da equipe', value: teamBlocked,
        href: '/projetos',
        tone: teamBlocked ? 'yellow' : 'neutral',
      },
    );
  }

  const unread = relevantNotifications(data, user.id).filter((n) => !n.is_read);
  personal.push({
    id: 'notificacoes', label: 'Notificações', value: unread.length,
    hint: unread.length ? `última: ${unread[0].title}` : undefined,
    href: safeInternalHref(unread[0]?.href) ?? '/inicio?aba=comunicados',
    tone: unread.length ? 'yellow' : 'neutral',
  });

  if (has('members.view_directory')) {
    const active = data.members.filter((m) => m.status === 'ativo').length;
    institutional.push({
      id: 'membros', label: 'Membros ativos', value: active,
      href: '/equipe?aba=membros', tone: 'neutral',
    });
  }

  return { personal, institutional };
}

// ---------------------------------------------------------------------------
// Bloco C — próximo marco/competição com progresso relacionado calculável.
// ---------------------------------------------------------------------------

export interface NextMilestone {
  kind: 'marco' | 'competicao';
  id: string;
  title: string;
  at: string;
  days: number;
  href: string;
  detail: string;
  progress: { done: number; total: number; label: string } | null;
}

interface DeadlineCandidate {
  kind: 'marco' | 'competicao';
  id: string;
  title: string;
  at: string;
  task?: Task;
}

/** Marcos abertos com prazo e competições com início, do mais próximo ao
 *  mais distante. Fonte filtrada por permissão: sem projects.view o marco
 *  (tarefa) nem entra; sem competitions.view a competição não entra. */
export function upcomingDeadlines(input: DashboardInput): DeadlineCandidate[] {
  const { data, has } = input;
  const now = input.now ?? Date.now();
  const out: DeadlineCandidate[] = [];
  if (has('projects.view')) {
    for (const task of data.tasks) {
      if (!task.is_milestone || !isOpen(task)) continue;
      const at = time(task.due_at);
      if (Number.isNaN(at) || at < now - DAY) continue;
      out.push({ kind: 'marco', id: task.id, title: task.title, at: task.due_at as string, task });
    }
  }
  if (has('competitions.view')) {
    for (const competition of data.competitions) {
      const at = time(competition.starts_at);
      if (Number.isNaN(at) || at < now - DAY) continue;
      out.push({ kind: 'competicao', id: competition.id, title: competition.name, at: competition.starts_at as string });
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

function milestoneProgress(input: DashboardInput, candidate: DeadlineCandidate) {
  const { data, has } = input;
  if (candidate.kind === 'marco' && candidate.task) {
    const task = candidate.task;
    const deps = (task.depends_on_ids ?? [])
      .map((id) => data.tasks.find((t) => t.id === id))
      .filter((t): t is Task => Boolean(t));
    if (deps.length) {
      return {
        done: deps.filter((t) => t.status === 'concluido').length,
        total: deps.length,
        label: 'dependências do marco concluídas',
      };
    }
    const checklist = data.task_checklist_items.filter((i) => i.task_id === task.id);
    if (checklist.length) {
      return {
        done: checklist.filter((i) => i.is_done).length,
        total: checklist.length,
        label: 'itens do checklist do marco',
      };
    }
    if (task.project_id) {
      const projectTasks = data.tasks.filter((t) => t.project_id === task.project_id);
      if (projectTasks.length) {
        return {
          done: projectTasks.filter((t) => t.status === 'concluido').length,
          total: projectTasks.length,
          label: 'tarefas do projeto do marco concluídas',
        };
      }
    }
    return null;
  }
  // Competição: só há progresso relacionado se existir vínculo real —
  // protótipo associado no Mapa de Dependências ou lembretes ligados.
  // Sem vínculo, progresso é null (a tela diz isso, não inventa razão).
  const relation = data.entity_relationships.find(
    (r) => !r.deleted_at && r.source_type === 'competicao' && r.source_id === candidate.id
      && r.target_type === 'prototipo',
  );
  if (relation && has('projects.view')) {
    const projectIds = new Set(
      data.projects.filter((p) => p.prototype_id === relation.target_id).map((p) => p.id),
    );
    const tasks = data.tasks.filter((t) => t.project_id && projectIds.has(t.project_id));
    if (tasks.length) {
      return {
        done: tasks.filter((t) => t.status === 'concluido').length,
        total: tasks.length,
        label: 'tarefas dos projetos do protótipo associado',
      };
    }
  }
  // Progresso por lembrete só conta os próprios (0054): lembrete de
  // preparação alheio não existe para quem olha, nem como total.
  const reminders = ownReminders(data.reminders, input.user.id)
    .filter((r) => r.competition_id === candidate.id);
  if (reminders.length) {
    return {
      done: reminders.filter((r) => r.is_done).length,
      total: reminders.length,
      label: 'lembretes de preparação concluídos',
    };
  }
  return null;
}

export function nextMilestone(input: DashboardInput): NextMilestone | null {
  const now = input.now ?? Date.now();
  const candidate = upcomingDeadlines(input)[0];
  if (!candidate) return null;
  const { data } = input;
  let detail = '';
  if (candidate.kind === 'marco' && candidate.task) {
    const subsystem = data.subsystems.find((s) => s.id === candidate.task?.subsystem_id);
    detail = [subsystem?.name, TASK_STATUS_LABELS[candidate.task.status]]
      .filter(Boolean).join(' · ');
  } else {
    const competition = data.competitions.find((c) => c.id === candidate.id);
    const entry = (data.competition_entries ?? [])
      .find((e) => e.competition_id === candidate.id);
    const car = entry
      ? data.prototypes.find((proto) => proto.id === entry.prototype_id)
      : undefined;
    detail = [
      competition?.location, competition?.status,
      car ? `carro: ${car.name}` : null,
    ].filter(Boolean).join(' · ');
  }
  return {
    kind: candidate.kind,
    id: candidate.id,
    title: candidate.title,
    at: candidate.at,
    days: calendarDaysUntil(candidate.at, now),
    href: candidate.kind === 'marco' ? `/projetos?tarefa=${candidate.id}` : '/competicoes',
    detail,
    progress: milestoneProgress(input, candidate),
  };
}

// ---------------------------------------------------------------------------
// Bloco D — radar da equipe, seção a seção conforme permissão.
// ---------------------------------------------------------------------------

export interface RadarItem {
  id: string;
  title: string;
  detail: string;
  href: string;
  tone: 'neutral' | 'red' | 'yellow' | 'green';
  subsystemId?: string | null;
}

export interface RadarSection {
  id: string;
  label: string;
  href: string;
  items: RadarItem[];
  emptyText: string;
}

export interface Radar {
  subsystems: {
    id: string; name: string; href: string; mine: boolean;
    done: number; total: number; overdue: number; blocked: number;
    members: number; ratio: number;
  }[];
  sections: RadarSection[];
}

const PRIORITY_ORDER: Record<Task['priority'], number> = {
  critica: 0, alta: 1, media: 2, baixa: 3,
};

export function radar(input: DashboardInput): Radar {
  const { data, user, has } = input;
  const now = input.now ?? Date.now();
  const sections: RadarSection[] = [];
  const mySubsystemIds = new Set(user.subsystem_ids);
  const scopedToMine = singleRoleOf(user.roles) === 'lider_subsistema'
    && mySubsystemIds.size > 0;

  let subsystems: Radar['subsystems'] = [];
  if (has('subsystems.view')) {
    const active = data.subsystems.filter((s) => s.is_active);
    const progress = has('projects.view')
      ? subsystemProgress(active, data.tasks, now)
      : active.map((subsystem) => ({
        subsystem, total: 0, done: 0, overdue: 0, blocked: 0, ratio: 0,
      }));
    subsystems = progress.map((row) => ({
      id: row.subsystem.id,
      name: row.subsystem.name,
      href: `/subsistemas/${row.subsystem.id}`,
      mine: mySubsystemIds.has(row.subsystem.id),
      done: row.done,
      total: row.total,
      overdue: row.overdue,
      blocked: row.blocked,
      members: data.members.filter(
        (m) => m.status === 'ativo' && m.subsystem_ids.includes(row.subsystem.id),
      ).length,
      ratio: row.ratio,
    }));
    // Liderança/membro veem o próprio subsistema primeiro; a ordem dos
    // demais continua a cadastrada (sort_order).
    if (mySubsystemIds.size && !['capitania', 'vice-capitania', 'gerente', 'orientador']
      .includes(singleRoleOf(user.roles) ?? '')) {
      subsystems = [...subsystems].sort((a, b) => Number(b.mine) - Number(a.mine));
    }
  }

  if (has('projects.view')) {
    const blocked = data.tasks
      .filter((t) => isTaskBlocked(t, data.tasks))
      .filter((t) => !scopedToMine || (t.subsystem_id && mySubsystemIds.has(t.subsystem_id)))
      .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
        || (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999'));
    sections.push({
      id: 'gargalos',
      label: scopedToMine ? 'Travando no seu subsistema' : 'Travando agora',
      href: '/projetos',
      emptyText: 'Nenhuma tarefa bloqueada registrada.',
      items: blocked.slice(0, 5).map((t) => ({
        id: t.id,
        title: t.title,
        detail: [
          data.subsystems.find((s) => s.id === t.subsystem_id)?.name,
          taskBlockReason(t, data.tasks),
          isTaskOverdue(t, now) ? 'em atraso' : null,
        ].filter(Boolean).join(' · '),
        href: `/projetos?tarefa=${t.id}`,
        tone: isTaskOverdue(t, now) ? 'red' : 'yellow',
        subsystemId: t.subsystem_id,
      })),
    });
  }

  if (has('inventory.view')) {
    const low = data.inventory_items
      .filter((i) => i.is_active && i.quantity <= i.min_quantity)
      .sort((a, b) => (a.quantity - a.min_quantity) - (b.quantity - b.min_quantity));
    sections.push({
      id: 'estoque',
      label: 'Estoque no/abaixo do mínimo',
      href: '/oficina-e-estoque?aba=estoque',
      emptyText: 'Nenhum item ativo no/abaixo do mínimo.',
      items: low.slice(0, 5).map((i) => ({
        id: i.id,
        title: i.name,
        detail: `${i.quantity}/${i.min_quantity} ${i.unit} · ${i.location}`,
        href: '/oficina-e-estoque?aba=estoque',
        tone: i.quantity === 0 ? 'red' : 'yellow',
        subsystemId: i.subsystem_id,
      })),
    });
  }

  const openPurchases = data.purchase_requests
    .filter((p) => p.status === 'solicitada' || p.status === 'em_cotacao')
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (has('purchases.approve') || has('purchases.view')) {
    sections.push({
      id: 'aprovacoes',
      label: has('purchases.approve')
        ? 'Compras aguardando aprovação' : 'Compras aguardando decisão',
      href: '/financeiro?aba=compras',
      emptyText: 'Nenhuma compra aguardando decisão.',
      items: openPurchases.slice(0, 5).map((p) => ({
        id: p.id,
        title: p.title,
        detail: [
          data.subsystems.find((s) => s.id === p.subsystem_id)?.name,
          p.status === 'solicitada' ? 'solicitada' : 'em cotação',
        ].filter(Boolean).join(' · '),
        href: '/financeiro?aba=compras',
        tone: 'yellow',
        subsystemId: p.subsystem_id,
      })),
    });
  } else if (has('purchases.request')) {
    const mine = openPurchases.filter((p) => p.requested_by === user.id);
    if (mine.length) {
      sections.push({
        id: 'minhas-compras',
        label: 'Suas solicitações de compra abertas',
        href: '/financeiro?aba=compras',
        emptyText: '',
        items: mine.slice(0, 5).map((p) => ({
          id: p.id,
          title: p.title,
          detail: p.status === 'solicitada' ? 'solicitada' : 'em cotação',
          href: '/financeiro?aba=compras',
          tone: 'neutral',
          subsystemId: p.subsystem_id,
        })),
      });
    }
  }

  const adminItems: RadarItem[] = [];
  if (has('members.approve' as Permission) && (input.pendingRegistrationsCount ?? 0) > 0) {
    adminItems.push({
      id: 'cadastros-pendentes',
      title: `${input.pendingRegistrationsCount} ${input.pendingRegistrationsCount === 1 ? 'cadastro aguardando' : 'cadastros aguardando'} aprovação`,
      detail: 'perfil só nasce após aprovação na Administração',
      href: '/administracao?aba=administracao',
      tone: 'yellow',
    });
  }
  if (has('members.manage')) {
    const requests = data.member_data_requests.filter((r) => r.status === 'aberta' || r.status === 'em_analise').length;
    if (requests) {
      adminItems.push({
        id: 'solicitacoes-dados',
        title: `${requests} ${requests === 1 ? 'solicitação' : 'solicitações'} de dados de membro ${requests === 1 ? 'aberta' : 'abertas'}`,
        detail: 'atualização/correção/exclusão pedida pelo membro',
        href: '/equipe?aba=membros',
        tone: 'yellow',
      });
    }
  }
  if (has('recruitment.view')) {
    const waiting = data.candidates.filter((c) => c.stage === 'inscrito').length;
    if (waiting) {
      adminItems.push({
        id: 'candidatos-triagem',
        title: `${waiting} ${waiting === 1 ? 'candidato aguardando' : 'candidatos aguardando'} triagem`,
        detail: 'seletivos em andamento',
        href: '/equipe?aba=processos-seletivos',
        tone: 'neutral',
      });
    }
  }
  if (has('quality.view')) {
    const openNc = data.nonconformities.filter((n) => n.status !== 'fechada');
    if (openNc.length) {
      adminItems.push({
        id: 'nao-conformidades',
        title: `${openNc.length} ${openNc.length === 1 ? 'não conformidade aberta' : 'não conformidades abertas'}`,
        detail: openNc.slice(0, 2).map((n) => n.title).join('; '),
        href: '/engenharia?aba=testes',
        tone: openNc.some((n) => n.severity === 'critica' || n.severity === 'alta')
          ? 'red' : 'yellow',
      });
    }
    const pendingValidations = data.validation_records.filter((v) => v.result === 'pendente');
    if (pendingValidations.length) {
      adminItems.push({
        id: 'validacoes-pendentes',
        title: `${pendingValidations.length} ${pendingValidations.length === 1 ? 'validação pendente' : 'validações pendentes'}`,
        detail: pendingValidations.slice(0, 2).map((v) => v.title).join('; '),
        href: '/engenharia?aba=testes',
        tone: 'neutral',
      });
    }
  }
  if (adminItems.length) {
    sections.push({
      id: 'administrativas',
      label: 'Pendências administrativas e de qualidade',
      href: adminItems[0].href,
      emptyText: '',
      items: adminItems,
    });
  }

  // Marcos seguintes ao destacado no Bloco C (o próximo não se repete).
  const following = upcomingDeadlines(input).slice(1, 4);
  if (following.length) {
    sections.push({
      id: 'marcos-seguintes',
      label: 'Marcos e competições seguintes',
      href: following[0].kind === 'marco'
        ? `/projetos?tarefa=${following[0].id}` : '/competicoes',
      emptyText: '',
      items: following.map((d) => ({
        id: d.id,
        title: d.title,
        detail: `${d.kind === 'marco' ? 'Marco' : 'Competição'} · em ${calendarDaysUntil(d.at, now)} ${calendarDaysUntil(d.at, now) === 1 ? 'dia' : 'dias'}`,
        href: d.kind === 'marco' ? `/projetos?tarefa=${d.id}` : '/competicoes',
        tone: 'neutral',
        subsystemId: d.task?.subsystem_id,
      })),
    });
  }

  return { subsystems, sections };
}

// ---------------------------------------------------------------------------
// Bloco E — agenda e comunicação.
// ---------------------------------------------------------------------------

export interface AgendaItem {
  id: string;
  kind: 'evento' | 'reuniao' | 'prazo' | 'marco' | 'lembrete' | 'competicao';
  title: string;
  detail: string;
  at: string;
  href: string;
  overdue: boolean;
  mine: boolean;
  subsystemId?: string | null;
}

export interface Agenda {
  upcoming: AgendaItem[];
  announcements: {
    id: string; title: string; detail: string; at: string; pinned: boolean;
  }[];
}

export function agenda(input: DashboardInput): Agenda {
  const { data, user, has } = input;
  const now = input.now ?? Date.now();
  const featured = upcomingDeadlines(input)[0];
  const items: AgendaItem[] = [];

  if (has('calendar.view')) {
    for (const event of data.events) {
      const at = time(event.starts_at);
      if (Number.isNaN(at) || at < now - DAY) continue;
      items.push({
        id: `evento-${event.id}`,
        kind: /reuni/i.test(event.category) ? 'reuniao' : 'evento',
        title: event.title,
        detail: [event.category, event.location].filter(Boolean).join(' · '),
        at: event.starts_at,
        href: '/inicio?aba=calendario',
        overdue: false,
        mine: false,
        subsystemId: event.subsystem_id,
      });
    }
  }
  if (has('dashboard.view')) {
    for (const reminder of ownReminders(data.reminders, user.id)) {
      if (reminder.is_done) continue;
      const at = time(reminder.due_at);
      if (Number.isNaN(at)) continue;
      // Lembrete vencido continua na agenda (é pendência, não some);
      // futuro além de 30 dias fica para a aba Lembretes.
      if (at > now + 30 * DAY) continue;
      items.push({
        id: `lembrete-${reminder.id}`,
        kind: 'lembrete',
        title: reminder.title,
        detail: 'seu lembrete',
        at: reminder.due_at,
        href: '/inicio?aba=lembretes',
        overdue: at < now,
        mine: true,
      });
    }
  }
  if (has('projects.view')) {
    for (const task of data.tasks) {
      if (!isOpen(task)) continue;
      const at = time(task.due_at);
      if (Number.isNaN(at) || at < now - DAY || at > now + 14 * DAY) continue;
      const mine = task.assignee_ids.includes(user.id);
      // Agenda mostra marcos da equipe e prazos pessoais; prazo de
      // terceiro sem ser marco vive no Kanban/calendário, não aqui.
      if (!task.is_milestone && !mine) continue;
      if (featured?.kind === 'marco' && featured.id === task.id) continue;
      items.push({
        id: `tarefa-${task.id}`,
        kind: task.is_milestone ? 'marco' : 'prazo',
        title: task.title,
        detail: [
          task.is_milestone ? 'marco' : 'seu prazo',
          data.subsystems.find((s) => s.id === task.subsystem_id)?.name,
        ].filter(Boolean).join(' · '),
        at: task.due_at as string,
        href: `/projetos?tarefa=${task.id}`,
        overdue: isTaskOverdue(task, now),
        mine,
        subsystemId: task.subsystem_id,
      });
    }
  }
  if (has('competitions.view')) {
    for (const competition of data.competitions) {
      const at = time(competition.starts_at);
      if (Number.isNaN(at) || at < now - DAY) continue;
      if (featured?.kind === 'competicao' && featured.id === competition.id) continue;
      items.push({
        id: `competicao-${competition.id}`,
        kind: 'competicao',
        title: competition.name,
        detail: [
          competition.location, competition.status,
          (() => {
            const entry = (data.competition_entries ?? [])
              .find((e) => e.competition_id === competition.id);
            const car = entry
              ? data.prototypes.find((proto) => proto.id === entry.prototype_id)
              : undefined;
            return car ? `carro: ${car.name}` : null;
          })(),
        ].filter(Boolean).join(' · '),
        at: competition.starts_at as string,
        href: '/competicoes',
        overdue: false,
        mine: false,
      });
    }
  }

  items.sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.at.localeCompare(b.at));

  const announcements = has('announcements.view')
    ? [...data.announcements]
      .filter((a) => a.is_pinned || time(a.created_at) >= now - 14 * DAY)
      .sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned)
        || b.created_at.localeCompare(a.created_at))
      .slice(0, 3)
      .map((a) => ({
        id: a.id,
        title: a.title,
        detail: [
          a.category,
          data.members.find((m) => m.id === a.author_id)?.full_name,
        ].filter(Boolean).join(' · '),
        at: a.created_at,
        pinned: a.is_pinned,
      }))
    : [];

  return { upcoming: items.slice(0, 5), announcements };
}

// ---------------------------------------------------------------------------
// Financeiro autorizado: fonte única é o agregado da RPC
// finance_dashboard (OR3), o mesmo do módulo Financeiro, de
// Relatórios e do CalangoGPT. Saldo só de realizados; previstos
// separados, nunca somados ao saldo. Sem agregado e com erro
// declarado, o resumo é indisponível, nunca soma de subconjunto.
// Só o demo, sem agregado injetado, calcula sobre o seed fictício.
// ---------------------------------------------------------------------------

export interface FinanceSummary {
  receitasRealizadas: number;
  arrecadacoesRealizadas: number;
  despesasRealizadas: number;
  saldoRealizado: number;
  previstosCount: number;
  previstosNet: number;
  nextDue: { description: string; amount: number; dueAt: string } | null;
  hasRecords: boolean;
  /** Agregado indisponível: widget declara em vez de mostrar zero. */
  unavailable?: boolean;
}

export function financeSummary(input: DashboardInput): FinanceSummary | null {
  if (!input.has('finance.view')) return null;
  const aggregate = input.data.finance_dashboard;
  if (aggregate) {
    const totals = aggregate.totals;
    return {
      receitasRealizadas: totals?.receitas_realizadas ?? 0,
      arrecadacoesRealizadas: totals?.arrecadacoes_realizadas ?? 0,
      despesasRealizadas: totals?.despesas_realizadas ?? 0,
      saldoRealizado: aggregate.balance,
      previstosCount: totals?.previstos_count
        ?? aggregate.payables.count,
      previstosNet: totals?.previstos_net ?? 0,
      nextDue: aggregate.payables.next_due_at
        ? {
          description: 'contas do dia',
          amount: aggregate.payables.next_due_total,
          dueAt: aggregate.payables.next_due_at,
        }
        : null,
      hasRecords: (totals?.lancamentos_count ?? 0) > 0
        || aggregate.balance !== 0
        || aggregate.payables.count > 0,
      // RPC anterior à 0049 não traz totals: saldo é do agregado,
      // mas receitas e despesas separadas ficam indisponíveis.
      unavailable: !totals,
    };
  }
  if (input.data.finance_dashboard_error) {
    return {
      receitasRealizadas: 0, arrecadacoesRealizadas: 0,
      despesasRealizadas: 0, saldoRealizado: 0,
      previstosCount: 0, previstosNet: 0, nextDue: null,
      hasRecords: false, unavailable: true,
    };
  }
  const now = input.now ?? Date.now();
  const rows = input.data.financial_transactions;
  const realized = rows.filter((t) => t.status === 'realizado');
  const receitas = realized.filter((t) => t.type === 'receita')
    .reduce((sum, t) => sum + t.amount, 0);
  const arrecadacoes = realized.filter((t) => t.type === 'arrecadacao')
    .reduce((sum, t) => sum + t.amount, 0);
  const despesas = realized.filter((t) => t.type === 'despesa')
    .reduce((sum, t) => sum + t.amount, 0);
  const previstos = rows.filter((t) => t.status === 'previsto');
  const nextDue = previstos
    .filter((t) => t.type === 'despesa' && time(t.due_at) >= now)
    .sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? ''))[0];
  return {
    receitasRealizadas: receitas,
    arrecadacoesRealizadas: arrecadacoes,
    despesasRealizadas: despesas,
    saldoRealizado: receitas + arrecadacoes - despesas,
    previstosCount: previstos.length,
    previstosNet: previstos.reduce(
      (sum, t) => sum + (t.type === 'despesa' ? -t.amount : t.amount), 0,
    ),
    nextDue: nextDue
      ? { description: nextDue.description, amount: nextDue.amount, dueAt: nextDue.due_at as string }
      : null,
    hasRecords: rows.length > 0,
  };
}

// ---------------------------------------------------------------------------
// Bloco F — atividade recente resumida, por permissão e sem dado sensível.
// ---------------------------------------------------------------------------

export interface ActivityItem {
  id: string;
  kind: string;
  title: string;
  detail: string;
  at: string;
  href: string;
}

const INVENTORY_MOVE_LABELS: Record<string, string> = {
  entrada: 'Entrada de estoque', retirada: 'Retirada de estoque',
  devolucao: 'Devolução ao estoque', reserva: 'Reserva de estoque',
  ajuste: 'Ajuste de estoque',
};

export function recentActivity(input: DashboardInput, limit = 8): ActivityItem[] {
  const { data, user, has } = input;
  const items: ActivityItem[] = [];
  const memberName = (id?: string | null) =>
    data.members.find((m) => m.id === id)?.full_name;
  const push = (item: ActivityItem) => {
    if (!Number.isNaN(time(item.at))) items.push(item);
  };

  if (has('projects.view')) {
    const historyTaskIds = new Set<string>();
    for (const event of data.task_history) {
      const task = data.tasks.find((t) => t.id === event.task_id);
      if (!task) continue;
      historyTaskIds.add(`${event.task_id}:${event.event_type}`);
      push({
        id: `hist-${event.id}`,
        kind: 'Tarefa',
        title: task.title,
        detail: [event.detail, memberName(event.actor_id)].filter(Boolean).join(' · '),
        at: event.created_at,
        href: `/projetos?tarefa=${task.id}`,
      });
    }
    for (const task of data.tasks) {
      // Conclusão/criação derivadas dos campos só quando o histórico
      // auditável não tem o mesmo fato (nada duplicado, nada inventado).
      if (task.completed_at && !historyTaskIds.has(`${task.id}:concluida`)) {
        push({
          id: `done-${task.id}`,
          kind: 'Tarefa concluída',
          title: task.title,
          detail: memberName(task.completed_by) ?? '',
          at: task.completed_at,
          href: `/projetos?tarefa=${task.id}`,
        });
      }
      if (!historyTaskIds.has(`${task.id}:criada`)) {
        push({
          id: `created-${task.id}`,
          kind: task.is_milestone ? 'Marco criado' : 'Tarefa criada',
          title: task.title,
          detail: memberName(task.created_by) ?? '',
          at: task.created_at,
          href: `/projetos?tarefa=${task.id}`,
        });
      }
    }
  }

  if (has('inventory.view')) {
    for (const tx of data.inventory_transactions) {
      const item = data.inventory_items.find((i) => i.id === tx.item_id);
      push({
        id: `tx-${tx.id}`,
        kind: INVENTORY_MOVE_LABELS[tx.type] ?? 'Movimentação de estoque',
        title: item ? `${item.name}: ${tx.quantity} ${item.unit}` : 'Item de estoque',
        detail: memberName(tx.performed_by) ?? '',
        at: tx.created_at,
        href: '/oficina-e-estoque?aba=estoque',
      });
    }
  }

  if (has('announcements.view')) {
    for (const announcement of data.announcements) {
      push({
        id: `ann-${announcement.id}`,
        kind: 'Comunicado',
        title: announcement.title,
        detail: memberName(announcement.author_id) ?? announcement.category,
        at: announcement.created_at,
        href: '/inicio?aba=comunicados',
      });
    }
  }

  if (has('calendar.view')) {
    for (const event of data.events) {
      push({
        id: `event-${event.id}`,
        kind: 'Evento criado',
        title: event.title,
        detail: event.category,
        at: event.created_at,
        href: '/inicio?aba=calendario',
      });
    }
  }

  if (has('dashboard.view')) {
    for (const idea of data.ideas) {
      push({
        id: `idea-${idea.id}`,
        kind: 'RIC',
        title: idea.title,
        detail: idea.ric_number ? `ideia Nº ${idea.ric_number} submetida` : 'ideia submetida',
        at: idea.created_at,
        href: '/ideias',
      });
      if (idea.adopted_at) {
        push({
          id: `idea-adopted-${idea.id}`,
          kind: 'RIC',
          title: idea.title,
          detail: `adotada${idea.adopter_name ? ` por ${idea.adopter_name}` : ''}`,
          at: idea.adopted_at,
          href: '/ideias',
        });
      }
    }
    for (const reminder of data.reminders) {
      if (!reminder.is_done || !reminder.done_at) continue;
      if (!isOwnReminder(reminder, user.id)) continue;
      push({
        id: `reminder-done-${reminder.id}`,
        kind: 'Lembrete concluído',
        title: reminder.title,
        detail: 'seu lembrete',
        at: reminder.done_at,
        href: '/inicio?aba=lembretes',
      });
    }
  }

  if (has('purchases.view') || has('purchases.approve') || has('purchases.request')) {
    for (const purchase of data.purchase_requests) {
      const ownOnly = !has('purchases.view') && !has('purchases.approve');
      if (ownOnly && purchase.requested_by !== user.id) continue;
      push({
        id: `purchase-${purchase.id}`,
        kind: 'Compra solicitada',
        title: purchase.title,
        detail: memberName(purchase.requested_by) ?? '',
        at: purchase.created_at,
        href: '/financeiro?aba=compras',
      });
    }
  }

  if (has('knowledge.view')) {
    for (const article of data.knowledge_articles) {
      if (!article.is_published) continue;
      push({
        id: `kb-${article.id}`,
        kind: 'Conhecimento',
        title: article.title,
        detail: article.category,
        at: article.updated_at,
        href: '/engenharia?aba=conhecimento',
      });
    }
  }

  if (has('engineering.view')) {
    for (const doc of data.documents) {
      push({
        id: `doc-${doc.id}`,
        kind: 'Documento técnico',
        title: doc.title,
        detail: [doc.doc_type, doc.version].filter(Boolean).join(' · '),
        at: doc.created_at,
        href: '/engenharia?aba=documentacao',
      });
    }
  }

  if (has('prototypes.view')) {
    for (const prototype of data.prototypes) {
      push({
        id: `proto-${prototype.id}`,
        kind: 'Protótipo',
        title: prototype.name,
        detail: prototype.status,
        at: prototype.created_at,
        href: '/prototipos',
      });
    }
  }

  if (has('members.view_directory')) {
    for (const event of data.member_history) {
      // Só marcos institucionais do diretório; cadastro/situação ficam
      // fora do resumo (podem tocar dado pessoal).
      if (!['ingresso', 'cargo', 'subsistema', 'projeto', 'competicao', 'treinamento', 'contribuicao']
        .includes(event.event_type)) continue;
      const member = data.members.find((m) => m.id === event.member_id);
      if (!member || member.status !== 'ativo') continue;
      push({
        id: `member-hist-${event.id}`,
        kind: 'Equipe',
        title: member.display_name?.trim() || member.full_name,
        detail: event.detail,
        at: event.created_at,
        href: `/equipe/membros/${member.id}`,
      });
    }
  }

  return items
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}


// ---------------------------------------------------------------------------
// Aniversariantes do mês (0026): nomes e dias do mês atual, ordenados
// pela data. Só dia/mês da view member_birthdays; o ano nunca entra.
// ---------------------------------------------------------------------------

export interface MonthBirthdays {
  /** Rótulo do mês atual, ex.: "dezembro de 2026". */
  monthLabel: string;
  items: BirthdayOccurrence[];
}

export function monthBirthdays(input: DashboardInput): MonthBirthdays {
  const now = new Date(input.now ?? Date.now());
  return {
    monthLabel: fmtMonthYear(now),
    items: input.has('members.view_directory')
      ? birthdaysOfMonth(
        input.data.member_birthdays, input.data.members,
        now.getFullYear(), now.getMonth() + 1, now)
      : [],
  };
}
