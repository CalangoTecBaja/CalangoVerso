import { birthdayOccurrencesInYear, type BirthdayOccurrence } from './birthdays';
import { visibleMembers } from './conta-oculta';
import { subsystemSectionHref } from './subsistema-secoes';
import { civilTimeOf, civilToday, fmtMonthYear } from './format';
import { isOwnReminder, ownReminders } from './lembretes';
import {
  currentSeasonResolution, type CurrentSeasonResolution,
} from './seasons';
import { dashboardStorageKey } from './preferences';
import {
  blockedTaskIds, isTaskBlocked, isTaskOverdue, subsystemProgress, taskBlockReason,
} from './schedule';
import type {
  HubData, Member, Permission, Prototype, RoleSlug, Season, Task,
} from './types';
import { singleRoleOf } from './hierarquia';
import { TASK_STATUS_LABELS } from './types';

// ---------------------------------------------------------------------------
// Dashboard do Início em três faixas (revisão I1 a I4, 2026-12-30):
// lógica pura, sem React.
//
// Regras que este arquivo carrega:
// * Tudo é derivado de registros existentes — nenhum número, percentual ou
//   data é inventado. Percentual só aparece como razão explícita entre duas
//   contagens exibidas (ex.: "3/7 tarefas concluídas").
// * Bloco nunca concede acesso: cada bloco e cada seção interna só existe
//   quando a pessoa tem a permissão do módulo dono do dado. Sem permissão,
//   o bloco some (não aparece vazio anunciando o que não pode abrir).
// * Cada contagem aparece uma vez, num destino só: pendência pessoal mora
//   na faixa Precisa de você, prazo do carro no cartão do carro, número da
//   equipe como linha de apoio do Radar. Nada de segunda cópia.
// * Atividade recente nunca lê coleção sensível (dados pessoais/saúde/
//   emergência/logs de acesso), financeiro detalhado, candidatos ou
//   pilotos — mesmo para quem tem a permissão dessas telas, o resumo do
//   dashboard não é o lugar desse dado. Ela mora em Administração.
// * Personalização é só ordem e visibilidade dos blocos, salva por
//   usuário no navegador (localStorage), sem dado da equipe. Visões
//   nomeadas foram aposentadas na I4: a preferência antiga migra, com a
//   visão padrão virando a configuração atual (parsePrefs).
// ---------------------------------------------------------------------------

export type DashboardWidgetId =
  | 'precisa' | 'carro' | 'radar' | 'agenda' | 'financeiro'
  | 'aniversarios';

export const DASHBOARD_WIDGETS: DashboardWidgetId[] = [
  'precisa', 'carro', 'radar', 'agenda', 'aniversarios', 'financeiro',
];

export const WIDGET_LABELS: Record<DashboardWidgetId, string> = {
  precisa: 'Precisa de você',
  carro: 'O carro e o prazo',
  radar: 'Radar da equipe',
  agenda: 'Agenda',
  financeiro: 'Financeiro autorizado',
  aniversarios: 'Aniversários',
};

export const WIDGET_DESCRIPTIONS: Record<DashboardWidgetId, string> = {
  precisa: 'Suas pendências por urgência, com estado calmo declarado.',
  carro: 'Próximo marco ou competição, folga e frentes atrasadas num cartão só.',
  radar: 'Subsistemas em linha compacta e o que está travando a equipe.',
  agenda: 'Hoje e os próximos sete dias, agrupados.',
  financeiro: 'Linha de saldo realizado e próxima despesa (só com permissão financeira).',
  aniversarios: 'Hoje e os próximos sete dias nomeados; resto do mês como contagem (só dia e mês).',
};

/** Ids antigos da preferência salva: indicadores vira a faixa Precisa de
 *  você e marco vira o cartão do carro, para ordem e ocultos migrarem
 *  sem a pessoa remontar a tela. */
const LEGACY_WIDGET_IDS: Record<string, DashboardWidgetId> = {
  indicadores: 'precisa',
  marco: 'carro',
};

function mapWidgetId(raw: unknown): DashboardWidgetId | null {
  if (typeof raw !== 'string') return null;
  if ((DASHBOARD_WIDGETS as string[]).includes(raw)) {
    return raw as DashboardWidgetId;
  }
  return LEGACY_WIDGET_IDS[raw] ?? null;
}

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
// Presets por cargo (I4). O preset define a ordem inicial dos blocos e o
// recorte da faixa da equipe (Radar); a disponibilidade continua sendo
// decidida pelas permissões reais — preset de Capitania não entrega
// Financeiro a quem não tem finance.view.
// ---------------------------------------------------------------------------

export type RadarScope = 'completo' | 'proprio-primeiro' | 'proprio-recolhido';

export interface DashboardPreset {
  key: string;
  label: string;
  order: DashboardWidgetId[];
  /** Recorte do Radar: comando e Orientador veem completo; Gerência vê
   *  o próprio subsistema primeiro com os demais à vista; Líder, Membro
   *  e Trainee veem o próprio primeiro e os demais recolhidos. */
  radarScope: RadarScope;
}

const PRESETS: Record<string, DashboardPreset> = {
  capitania: {
    key: 'capitania', label: 'Capitania', radarScope: 'completo',
    order: ['precisa', 'carro', 'radar', 'agenda', 'financeiro', 'aniversarios'],
  },
  'vice-capitania': {
    key: 'vice-capitania', label: 'Vice-capitania', radarScope: 'completo',
    order: ['precisa', 'carro', 'radar', 'agenda', 'aniversarios', 'financeiro'],
  },
  gerente: {
    key: 'gerente', label: 'Gerência', radarScope: 'proprio-primeiro',
    order: ['precisa', 'carro', 'radar', 'agenda', 'aniversarios', 'financeiro'],
  },
  lider_subsistema: {
    key: 'lider_subsistema', label: 'Líder', radarScope: 'proprio-recolhido',
    order: ['precisa', 'carro', 'radar', 'agenda', 'aniversarios', 'financeiro'],
  },
  membro: {
    key: 'membro', label: 'Membro', radarScope: 'proprio-recolhido',
    order: ['precisa', 'carro', 'agenda', 'radar', 'aniversarios', 'financeiro'],
  },
  trainee: {
    key: 'trainee', label: 'Trainee', radarScope: 'proprio-recolhido',
    order: ['precisa', 'carro', 'agenda', 'radar', 'aniversarios', 'financeiro'],
  },
  orientador: {
    // Decisão 5 da revisão: carro e agenda primeiro, sem faixa pessoal
    // de tarefa. A faixa nem é oferecida neste preset.
    key: 'orientador', label: 'Orientador', radarScope: 'completo',
    order: ['carro', 'agenda', 'radar', 'aniversarios', 'financeiro', 'precisa'],
  },
};

// Preset pelo cargo único. Com cargos acumulados legados, vale o maior
// cargo pelo rank. Selo técnico e função piloto não são cargo e não têm
// preset próprio (H1+H2).
export function presetForRoles(roles: RoleSlug[]): DashboardPreset {
  const role = singleRoleOf(roles);
  return role ? PRESETS[role] : PRESETS.membro;
}

/** Blocos que a pessoa pode ver, já na ordem do preset. Sem permissão =
 *  bloco ausente (nem a personalização o oferece). */
export function availableWidgets(has: HasPermission, preset: DashboardPreset): DashboardWidgetId[] {
  const available = (id: DashboardWidgetId): boolean => {
    switch (id) {
      case 'precisa':
        return has('dashboard.view') && preset.key !== 'orientador';
      case 'carro':
        return has('projects.view') || has('competitions.view')
          || has('prototypes.view');
      case 'radar':
        return has('subsystems.view') || has('projects.view') || has('inventory.view')
          || has('purchases.view') || has('purchases.approve') || has('purchases.request')
          || has('members.manage') || has('recruitment.view')
          || has('quality.view');
      case 'agenda':
        return has('calendar.view') || has('announcements.view')
          || has('projects.view') || has('dashboard.view');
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
  // Financeiro nasce oculto (decisão 3 da revisão): a aba tem o
  // agregado completo e a linha no Início é escolha da pessoa em
  // Personalizar. Preferência já salva não muda.
  const hidden = (['financeiro'] as DashboardWidgetId[])
    .filter((id) => available.includes(id));
  return { order: [...available], hidden };
}

function cleanWidgetIds(
  value: unknown, allowed: DashboardWidgetId[],
): DashboardWidgetId[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<DashboardWidgetId>();
  const out: DashboardWidgetId[] = [];
  for (const item of value) {
    const id = mapWidgetId(item);
    if (!id || !allowed.includes(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Normaliza preferências salvas contra os blocos disponíveis HOJE:
 *  desconhecido/duplicado sai, id antigo migra (indicadores vira
 *  precisa, marco vira carro), bloco novo (ou recém-permitido) entra no
 *  fim na ordem do preset, oculto só vale para bloco disponível. Assim,
 *  perder uma permissão nunca deixa bloco fantasma na preferência. */
export function normalizePrefs(
  raw: unknown, available: DashboardWidgetId[],
): DashboardPrefs {
  const fallback = defaultPrefs(available);
  if (!raw || typeof raw !== 'object') return fallback;
  const record = raw as Record<string, unknown>;
  const order = cleanWidgetIds(record.order, available);
  for (const id of available) if (!order.includes(id)) order.push(id);
  return { order, hidden: cleanWidgetIds(record.hidden, available) };
}

/** Lê o registro salvo em qualquer formato conhecido e devolve a
 *  configuração atual já migrada:
 *  * atual e pré-visões ({order, hidden}): ordem e ocultos migram;
 *  * com visões nomeadas ({current, views, defaultViewId}): a visão
 *    padrão, se houver, vira a configuração atual, normalizada contra
 *    as permissões de hoje e com bloco que ela não conhecia entrando
 *    oculto no fim; sem padrão, vale a última configuração usada.
 *  As visões em si são aposentadas (I4) e não voltam a ser gravadas.
 *  Qualquer coisa ilegível cai no preset, sem quebrar a tela. */
export function parsePrefs(json: string | null, available: DashboardWidgetId[]): DashboardPrefs {
  if (!json) return defaultPrefs(available);
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return defaultPrefs(available);
  }
  if (!raw || typeof raw !== 'object') return defaultPrefs(available);
  const record = raw as Record<string, unknown>;
  if (Array.isArray(record.views) && typeof record.defaultViewId === 'string') {
    const view = record.views.find(
      (item): item is Record<string, unknown> => Boolean(
        item && typeof item === 'object'
        && (item as Record<string, unknown>).id === record.defaultViewId,
      ),
    );
    if (view && view.prefs && typeof view.prefs === 'object') {
      const viewPrefs = view.prefs as Record<string, unknown>;
      const known = cleanWidgetIds(viewPrefs.order, DASHBOARD_WIDGETS);
      const applied = normalizePrefs(viewPrefs, available);
      const absent = available.filter((id) => !known.includes(id));
      return {
        order: applied.order,
        hidden: [...applied.hidden,
          ...absent.filter((id) => !applied.hidden.includes(id))],
      };
    }
  }
  return normalizePrefs(record.current ?? record, available);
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

// ---------------------------------------------------------------------------
// Saudação e contexto; pendências pessoais moram na faixa
// Precisa de você, mais abaixo.
// ---------------------------------------------------------------------------

export interface GreetingContext {
  greeting: string;
  firstName: string;
  /** Atual derivada do período. */
  season: Season | null;
  seasonResolution: CurrentSeasonResolution;
  prototype: Prototype | null;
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

/** Protótipo exibido: o ativo da temporada atual derivada. Sem carro
 *  na atual, nenhum é eleito de outra temporada como atual. */
export function currentPrototype(
  data: HubData, season: Season | null,
): Prototype | null {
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
  const prototype = has('prototypes.view')
    ? currentPrototype(data, season) : null;
  return {
    greeting,
    firstName: display.split(' ')[0],
    season,
    seasonResolution,
    prototype,
  };
}

// ---------------------------------------------------------------------------
// Faixa 1, Precisa de você (I2): chips de pendência, assinaturas vencendo
// e indicadores pessoais acionáveis numa faixa só, cada contagem uma vez
// e ordenada por urgência. Sem pendência, estado calmo declarado.
// ---------------------------------------------------------------------------

export interface PrecisaItem {
  id: string;
  /** O que a contagem conta, sem prometer além da fonte. */
  label: string;
  count: number;
  href: string;
  tone: 'red' | 'yellow' | 'neutral';
  /** 0 atrasado/vencido, 1 bloqueado/aguardando decisão, 2 prazo de
   *  sete dias, 3 ficha incompleta, 4 notificações não lidas. */
  urgency: 0 | 1 | 2 | 3 | 4;
}

export interface PrecisaDeVoce {
  /** Só contagem maior que zero, já ordenada por urgência. */
  items: PrecisaItem[];
  /** Minhas atividades abertas como contexto no fim da faixa, sem os
   *  cartões de recorte. Null sem projects.view. */
  openMine: number | null;
  openMineHref: string;
  /** Nada pendente, declarado. Só é true quando também já se sabe que
   *  não há assinatura nem formulário vencendo: contagem ainda não
   *  carregada (null) nunca vira calma falsa. */
  calm: boolean;
}

/**
 * assinaturasDueCount vem da leitura por demanda da tela (contagem das
 * próprias pendências de assinatura vencendo em até 3 dias ou
 * atrasadas, sem conteúdo de documento). Null = ainda não se sabe.
 */
export function precisaDeVoce(
  input: DashboardInput, assinaturasDueCount: number | null = null,
  formulariosDueCount: number | null = 0,
): PrecisaDeVoce {
  const { data, user, has } = input;
  const now = input.now ?? Date.now();
  const items: PrecisaItem[] = [];
  const mine = data.tasks.filter((t) => isOpen(t) && t.assignee_ids.includes(user.id));
  let openMine: number | null = null;

  if (has('projects.view')) {
    openMine = mine.length;
    const blockedIds = blockedTaskIds(data.tasks);
    const overdue = mine.filter((t) => isTaskOverdue(t, now)).length;
    const blocked = mine.filter((t) => blockedIds.has(t.id)).length;
    const upcoming = mine.filter((t) => {
      const due = time(t.due_at);
      return !Number.isNaN(due) && due >= now && due <= now + 7 * DAY
        && !isTaskOverdue(t, now);
    }).length;
    if (overdue) {
      items.push({
        id: 'tarefas-atrasadas', urgency: 0,
        label: overdue === 1 ? 'tarefa sua em atraso' : 'tarefas suas em atraso',
        count: overdue, href: '/inicio?aba=minhas-atividades&filtro=atraso', tone: 'red',
      });
    }
    if (blocked) {
      items.push({
        id: 'tarefas-bloqueadas', urgency: 1,
        label: blocked === 1 ? 'tarefa sua bloqueada' : 'tarefas suas bloqueadas',
        count: blocked, href: '/inicio?aba=minhas-atividades&filtro=bloqueadas', tone: 'yellow',
      });
    }
    if (upcoming) {
      items.push({
        id: 'prazos-semana', urgency: 2,
        label: upcoming === 1
          ? 'prazo seu nos próximos 7 dias' : 'prazos seus nos próximos 7 dias',
        count: upcoming, href: '/inicio?aba=minhas-atividades&filtro=semana', tone: 'yellow',
      });
    }
  }
  // Lembrete é individual (0054): só os próprios contam, mesmo se a
  // coleção trouxer alheio no demo ou em carga antiga.
  const lateReminders = ownReminders(data.reminders, user.id).filter(
    (r) => !r.is_done && time(r.due_at) < now,
  ).length;
  if (lateReminders) {
    items.push({
      id: 'lembretes-vencidos', urgency: 0,
      label: lateReminders === 1 ? 'lembrete seu vencido' : 'lembretes seus vencidos',
      count: lateReminders, href: '/inicio?aba=lembretes', tone: 'red',
    });
  }
  if (assinaturasDueCount) {
    items.push({
      id: 'assinaturas', urgency: 0,
      label: assinaturasDueCount === 1
        ? 'assinatura vencendo ou atrasada'
        : 'assinaturas vencendo ou atrasadas',
      count: assinaturasDueCount,
      href: '/documentos-e-assinaturas?aba=para-assinar', tone: 'yellow',
    });
  }
  // Formulário vencendo (0085): mesma faixa e mesma regra das
  // assinaturas, contagem própria sem conteúdo de resposta.
  if (formulariosDueCount) {
    items.push({
      id: 'formularios', urgency: 0,
      label: formulariosDueCount === 1
        ? 'formulário vencendo ou atrasado'
        : 'formulários vencendo ou atrasados',
      count: formulariosDueCount,
      href: '/formularios-e-pesquisas?aba=para-responder', tone: 'yellow',
    });
  }
  // Fila de cadastros sem perfil: só quem aprova (members.approve) vê a
  // contagem, que vem do chamador (pendingRegistrationsCount). Selo
  // técnico sozinho não vê a fila pelo selo. A contagem mora só aqui:
  // saiu das pendências administrativas do Radar (I1).
  const registrations = input.pendingRegistrationsCount ?? 0;
  if (has('members.approve' as Permission) && registrations > 0) {
    items.push({
      id: 'cadastros-aprovacao', urgency: 1,
      label: registrations === 1
        ? 'cadastro aguardando aprovação' : 'cadastros aguardando aprovação',
      count: registrations,
      href: '/administracao?aba=administracao', tone: 'yellow',
    });
  }
  // Compras aguardando decisão (solicitada ou em cotação): quem aprova
  // vê a fila de aprovação, quem só vê compras vê a fila de decisão,
  // quem só solicita vê as próprias. Aprovadas aguardando compra são
  // estado distinto e entram como item próprio da faixa, sem atalho
  // duplicado na saudação.
  const openPurchases = data.purchase_requests
    .filter((purchase) => purchase.status === 'solicitada'
      || purchase.status === 'em_cotacao');
  if (has('purchases.approve') && openPurchases.length) {
    items.push({
      id: 'compras-aprovacao', urgency: 1,
      label: openPurchases.length === 1
        ? 'compra aguardando aprovação' : 'compras aguardando aprovação',
      count: openPurchases.length,
      href: '/financeiro?aba=compras', tone: 'yellow',
    });
  } else if (has('purchases.view') && openPurchases.length) {
    items.push({
      id: 'compras-decisao', urgency: 1,
      label: openPurchases.length === 1
        ? 'compra aguardando decisão' : 'compras aguardando decisão',
      count: openPurchases.length,
      href: '/financeiro?aba=compras', tone: 'yellow',
    });
  } else if (has('purchases.request')) {
    const ownOpen = openPurchases.filter((purchase) => purchase.requested_by === user.id);
    if (ownOpen.length) {
      items.push({
        id: 'minhas-compras-decisao', urgency: 1,
        label: ownOpen.length === 1
          ? 'solicitação sua de compra aguardando decisão'
          : 'solicitações suas de compra aguardando decisão',
        count: ownOpen.length,
        href: '/financeiro?aba=compras', tone: 'neutral',
      });
    }
  }
  const approvedPurchases = data.purchase_requests
    .filter((purchase) => purchase.status === 'aprovada');
  const approvedCount = has('purchases.approve') || has('purchases.view')
    ? approvedPurchases.length
    : has('purchases.request')
      ? approvedPurchases.filter((purchase) => purchase.requested_by === user.id).length
      : 0;
  if (approvedCount > 0) {
    items.push({
      id: 'compras-aprovadas', urgency: 1,
      label: approvedCount === 1
        ? 'compra aprovada aguardando compra'
        : 'compras aprovadas aguardando compra',
      count: approvedCount,
      href: '/financeiro?aba=compras', tone: 'neutral',
    });
  }
  // Ficha própria incompleta: mesma fonte da dica do mascote
  // (ownProfilePending). Sem dado de completude e sem pendência
  // institucional conhecida, nenhum item afirma pendência.
  if (has('members.view_directory')) {
    const profile = ownProfilePending(data, user);
    if (profile) {
      items.push({
        id: 'minha-ficha', urgency: 3,
        label: profile.count === 1
          ? 'item pendente na sua ficha' : 'itens pendentes na sua ficha',
        count: profile.count,
        href: `/equipe/membros/${user.id}`, tone: 'yellow',
      });
    }
  }
  const unread = relevantNotifications(data, user.id).filter((n) => !n.is_read);
  if (unread.length) {
    items.push({
      id: 'notificacoes', urgency: 4,
      label: unread.length === 1 ? 'notificação não lida' : 'notificações não lidas',
      count: unread.length,
      href: safeInternalHref(unread[0].href) ?? '/inicio?aba=comunicados',
      tone: 'neutral',
    });
  }

  items.sort((a, b) => a.urgency - b.urgency);
  return {
    items,
    openMine,
    openMineHref: '/inicio?aba=minhas-atividades&filtro=abertas',
    calm: items.length === 0 && assinaturasDueCount === 0
      && formulariosDueCount === 0,
  };
}

// ---------------------------------------------------------------------------
// Linha de apoio da faixa da equipe (I2): os números institucionais que
// antes eram cartões de Indicadores, sem Membros ativos (número parado,
// sem ação nem prazo) e sem repetir contagem pessoal.
// ---------------------------------------------------------------------------

export interface Indicator {
  id: string;
  label: string;
  value: number;
  hint?: string;
  href: string;
  tone: 'neutral' | 'red' | 'yellow' | 'green';
}

/** Abertas, atrasadas e bloqueadas da equipe, cada uma ligando para a
 *  lista já filtrada em Projetos. Sem projects.view, linha nenhuma. */
export function teamSupportLine(input: DashboardInput): Indicator[] {
  const { data, has } = input;
  if (!has('projects.view')) return [];
  const now = input.now ?? Date.now();
  const blockedIds = blockedTaskIds(data.tasks);
  const open = data.tasks.filter(isOpen);
  const teamOverdue = open.filter((t) => isTaskOverdue(t, now)).length;
  const teamBlocked = open.filter((t) => blockedIds.has(t.id)).length;
  const done = data.tasks.filter((t) => t.status === 'concluido').length;
  return [
    {
      id: 'equipe-abertas', label: 'abertas da equipe', value: open.length,
      hint: `${done}/${data.tasks.length} ${done === 1 ? 'concluída' : 'concluídas'} no total`,
      href: '/projetos?status=abertas&visao=lista', tone: 'neutral',
    },
    {
      id: 'equipe-atrasadas', label: 'atrasadas da equipe', value: teamOverdue,
      href: '/projetos?atrasadas=1&visao=lista',
      tone: teamOverdue ? 'red' : 'neutral',
    },
    {
      id: 'equipe-bloqueadas', label: 'bloqueadas da equipe', value: teamBlocked,
      href: '/projetos?bloqueadas=1&visao=lista',
      tone: teamBlocked ? 'yellow' : 'neutral',
    },
  ];
}

// ---------------------------------------------------------------------------
// Faixa 2, o carro e o prazo (I3): próximo marco ou competição em
// destaque e marcos seguintes dentro do mesmo cartão. Folga e
// frentes atrasadas vêm do macro (lib/cronogramas.ts) na tela.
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

function deadlineView(
  input: DashboardInput, candidate: DeadlineCandidate, withProgress: boolean,
): NextMilestone {
  const now = input.now ?? Date.now();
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
    progress: withProgress ? milestoneProgress(input, candidate) : null,
  };
}

export function nextMilestone(input: DashboardInput): NextMilestone | null {
  const candidate = upcomingDeadlines(input)[0];
  if (!candidate) return null;
  return deadlineView(input, candidate, true);
}

/** Marcos e competições seguintes ao destacado, no máximo dois, para a
 *  linha curta dentro do cartão do carro. Saíram do Radar e da Agenda
 *  (I3): prazo do carro mora num lugar só. */
export function followingDeadlines(input: DashboardInput): NextMilestone[] {
  return upcomingDeadlines(input).slice(1, 3)
    .map((candidate) => deadlineView(input, candidate, false));
}

// ---------------------------------------------------------------------------
// Faixa 3, Equipe agora (I4): Radar enxuto, seção a seção conforme
// permissão. Subsistema em linha compacta sem número de membros (isso é
// o organograma), seção só existe com item e mostra até três, com o
// restante contando para a aba dona.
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
  /** Aba dona da seção, destino do título e do restante. */
  href: string;
  /** Até três itens; o resto é só contagem ligando para a aba dona. */
  items: RadarItem[];
  total: number;
  rest: number;
}

export interface RadarSubsystem {
  id: string; name: string; href: string; mine: boolean;
  done: number; total: number; overdue: number; blocked: number;
  ratio: number;
}

export interface Radar {
  subsystems: RadarSubsystem[];
  sections: RadarSection[];
  /** Recorte do cargo (preset): próprio subsistema primeiro para
   *  Gerência, Líder, Membro e Trainee; demais recolhidos para Líder,
   *  Membro e Trainee. Sem subsistema próprio, nada recolhe. */
  scope: RadarScope;
  collapseOthers: boolean;
}

const PRIORITY_ORDER: Record<Task['priority'], number> = {
  critica: 0, alta: 1, media: 2, baixa: 3,
};

function radarSection(
  id: string, label: string, href: string, all: RadarItem[],
): RadarSection | null {
  if (!all.length) return null;
  return {
    id, label, href,
    items: all.slice(0, 3), total: all.length, rest: Math.max(0, all.length - 3),
  };
}

export function radar(input: DashboardInput): Radar {
  const { data, user, has } = input;
  const now = input.now ?? Date.now();
  const sections: RadarSection[] = [];
  const mySubsystemIds = new Set(user.subsystem_ids);
  const role = singleRoleOf(user.roles);
  const scopedToMine = role === 'lider_subsistema' && mySubsystemIds.size > 0;
  const scope: RadarScope = role === 'gerente'
    ? 'proprio-primeiro'
    : role === 'lider_subsistema' || role === 'membro' || role === 'trainee'
      ? 'proprio-recolhido'
      : 'completo';

  let subsystems: RadarSubsystem[] = [];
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
      href: subsystemSectionHref(row.subsystem.id, 'trabalho'),
      mine: mySubsystemIds.has(row.subsystem.id),
      done: row.done,
      total: row.total,
      overdue: row.overdue,
      blocked: row.blocked,
      ratio: row.ratio,
    }));
    // Próprio subsistema abre a faixa fora do comando e do Orientador;
    // a ordem dos demais continua a cadastrada (sort_order).
    if (mySubsystemIds.size && scope !== 'completo') {
      subsystems = [...subsystems].sort((a, b) => Number(b.mine) - Number(a.mine));
    }
  }
  const collapseOthers = scope === 'proprio-recolhido'
    && subsystems.some((sub) => sub.mine)
    && subsystems.some((sub) => !sub.mine);

  if (has('projects.view')) {
    const blockedIds = blockedTaskIds(data.tasks);
    const blocked = data.tasks
      .filter((t) => blockedIds.has(t.id))
      .filter((t) => !scopedToMine || (t.subsystem_id && mySubsystemIds.has(t.subsystem_id)))
      .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
        || (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999'));
    const section = radarSection(
      'gargalos',
      scopedToMine ? 'Travando no seu subsistema' : 'Travando agora',
      '/projetos',
      blocked.map((t) => ({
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
    );
    if (section) sections.push(section);
  }

  if (has('inventory.view')) {
    const low = data.inventory_items
      .filter((i) => i.is_active && i.quantity <= i.min_quantity)
      .sort((a, b) => (a.quantity - a.min_quantity) - (b.quantity - b.min_quantity));
    const section = radarSection(
      'estoque', 'Estoque no/abaixo do mínimo', '/oficina-e-estoque?aba=estoque',
      low.map((i) => ({
        id: i.id,
        title: i.name,
        detail: `${i.quantity}/${i.min_quantity} ${i.unit} · ${i.location}`,
        href: '/oficina-e-estoque?aba=estoque',
        tone: i.quantity === 0 ? 'red' : 'yellow',
        subsystemId: i.subsystem_id,
      })),
    );
    if (section) sections.push(section);
  }

  const openPurchases = data.purchase_requests
    .filter((p) => p.status === 'solicitada' || p.status === 'em_cotacao')
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (has('purchases.approve') || has('purchases.view')) {
    const section = radarSection(
      'aprovacoes',
      has('purchases.approve')
        ? 'Compras aguardando aprovação' : 'Compras aguardando decisão',
      '/financeiro?aba=compras',
      openPurchases.map((p) => ({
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
    );
    if (section) sections.push(section);
  } else if (has('purchases.request')) {
    const mine = openPurchases.filter((p) => p.requested_by === user.id);
    const section = radarSection(
      'minhas-compras', 'Suas solicitações de compra abertas',
      '/financeiro?aba=compras',
      mine.map((p) => ({
        id: p.id,
        title: p.title,
        detail: p.status === 'solicitada' ? 'solicitada' : 'em cotação',
        href: '/financeiro?aba=compras',
        tone: 'neutral',
        subsystemId: p.subsystem_id,
      })),
    );
    if (section) sections.push(section);
  }

  // Pendências administrativas e de qualidade. Cadastro aguardando
  // aprovação não entra aqui: a contagem mora na faixa Precisa de você
  // de quem aprova, uma vez só (I1).
  const adminItems: RadarItem[] = [];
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
  const adminSection = radarSection(
    'administrativas', 'Pendências administrativas e de qualidade',
    adminItems[0]?.href ?? '/administracao', adminItems,
  );
  if (adminSection) sections.push(adminSection);

  return { subsystems, sections, scope, collapseOthers };
}

// ---------------------------------------------------------------------------
// Agenda curta (I4): só hoje e os próximos sete dias, agrupada em Hoje
// e Esta semana. Marco e competição moram no cartão do carro e não
// entram aqui; comunicado também não, salvo fixado novo de até 14 dias
// como linha única ligando para a aba Comunicados. Lembrete vencido e
// prazo atrasado são pendência da faixa Precisa de você, sem repetir.
// ---------------------------------------------------------------------------

export interface AgendaItem {
  id: string;
  kind: 'evento' | 'reuniao' | 'prazo' | 'lembrete';
  title: string;
  detail: string;
  at: string;
  href: string;
  mine: boolean;
  subsystemId?: string | null;
}

export interface Agenda {
  today: AgendaItem[];
  week: AgendaItem[];
  /** Itens dentro da janela que ficaram fora do teto da agenda curta. */
  rest: number;
  /** Comunicado fixado novo (até 14 dias), linha única. Null sem
   *  announcements.view ou sem fixado novo: fixado antigo não é
   *  novidade e não ocupa a Agenda. */
  pinnedNew: { count: number; title: string; at: string } | null;
}

const AGENDA_LIMIT = 8;

/** Dias de calendário com sinal: ontem = -1, hoje = 0, amanhã = 1. */
function signedCalendarDays(atIso: string, now: number): number {
  const startOfDay = (ms: number) => {
    const d = new Date(ms);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  return Math.round((startOfDay(time(atIso)) - startOfDay(now)) / DAY);
}

export function agenda(input: DashboardInput): Agenda {
  const { data, user, has } = input;
  const now = input.now ?? Date.now();
  const items: (AgendaItem & { days: number })[] = [];
  const inWindow = (atIso: string) => {
    const days = signedCalendarDays(atIso, now);
    return days >= 0 && days <= 7 ? days : null;
  };

  if (has('calendar.view')) {
    for (const event of data.events) {
      const days = inWindow(event.starts_at);
      if (days === null) continue;
      items.push({
        id: `evento-${event.id}`,
        kind: /reuni/i.test(event.category) ? 'reuniao' : 'evento',
        title: event.title,
        detail: [event.category, event.location].filter(Boolean).join(' · '),
        at: event.starts_at,
        href: '/inicio?aba=calendario',
        mine: false,
        subsystemId: event.subsystem_id,
        days,
      });
    }
  }
  if (has('dashboard.view')) {
    // Lembrete é individual (0054): só os próprios, e só os que ainda
    // vencem dentro da janela. Vencido já está na faixa Precisa de você.
    for (const reminder of ownReminders(data.reminders, user.id)) {
      if (reminder.is_done) continue;
      const days = inWindow(reminder.due_at);
      if (days === null) continue;
      items.push({
        id: `lembrete-${reminder.id}`,
        kind: 'lembrete',
        title: reminder.title,
        detail: 'seu lembrete',
        at: reminder.due_at,
        href: '/inicio?aba=lembretes',
        mine: true,
        days,
      });
    }
  }
  if (has('projects.view')) {
    // Prazo seu dentro da janela. Marco fica no cartão do carro e
    // prazo de terceiro vive no Kanban e no Calendário, não aqui.
    for (const task of data.tasks) {
      if (!isOpen(task) || task.is_milestone) continue;
      if (!task.assignee_ids.includes(user.id) || !task.due_at) continue;
      const days = inWindow(task.due_at);
      if (days === null) continue;
      items.push({
        id: `tarefa-${task.id}`,
        kind: 'prazo',
        title: task.title,
        detail: [
          'seu prazo',
          data.subsystems.find((s) => s.id === task.subsystem_id)?.name,
        ].filter(Boolean).join(' · '),
        at: task.due_at,
        href: `/projetos?tarefa=${task.id}`,
        mine: true,
        subsystemId: task.subsystem_id,
        days,
      });
    }
  }

  items.sort((a, b) => a.at.localeCompare(b.at));
  const shown = items.slice(0, AGENDA_LIMIT);
  const strip = ({ days: _days, ...item }: AgendaItem & { days: number }) => item;

  const pinned = has('announcements.view')
    ? [...data.announcements]
      .filter((a) => a.is_pinned && time(a.created_at) >= now - 14 * DAY)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
    : [];

  return {
    today: shown.filter((item) => item.days === 0).map(strip),
    week: shown.filter((item) => item.days > 0).map(strip),
    rest: Math.max(0, items.length - shown.length),
    pinnedNew: pinned.length
      ? { count: pinned.length, title: pinned[0].title, at: pinned[0].created_at }
      : null,
  };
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
// Atividade recente resumida, por permissão e sem dado sensível.
// Mora em Administração (pedido de Marcelo, 2026-12-30): a derivação
// continua aqui, pura e testada, e a tela de Administração a consome.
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
// Aniversários em faixa fina (I4): hoje e próximos sete dias nomeados,
// resto do mês como contagem ligando para o Calendário filtrado. Só
// dia e mês da view member_birthdays; o ano nunca entra.
// ---------------------------------------------------------------------------

export interface BirthdayStrip {
  /** Rótulo do mês atual, ex.: "dezembro de 2026". */
  monthLabel: string;
  today: BirthdayOccurrence[];
  next7: BirthdayOccurrence[];
  /** Aniversários ainda por vir neste mês, depois dos sete dias. */
  restOfMonth: number;
  calendarHref: string;
}

export function birthdayStrip(input: DashboardInput): BirthdayStrip {
  const now = new Date(input.now ?? Date.now());
  const base: BirthdayStrip = {
    monthLabel: fmtMonthYear(now),
    today: [], next7: [], restOfMonth: 0,
    calendarHref: '/inicio?aba=calendario&tipo=aniversario',
  };
  if (!input.has('members.view_directory')) return base;
  const { data } = input;
  // Janela de sete dias pode virar o mês e até o ano: ocorrências dos
  // dois anos, deduplicadas por pessoa e data.
  // Conta oculta (0084) fora da faixa de aniversários para os outros.
  const teamMembers = visibleMembers(data.members, input.user.id);
  const occurrences = [
    ...birthdayOccurrencesInYear(
      data.member_birthdays, teamMembers, now.getFullYear(), now),
    ...birthdayOccurrencesInYear(
      data.member_birthdays, teamMembers, now.getFullYear() + 1, now),
  ];
  const seen = new Set<string>();
  const unique = occurrences.filter((item) => {
    const key = `${item.member_id}:${item.year}-${item.month}-${item.day}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => a.daysUntil - b.daysUntil || a.name.localeCompare(b.name, 'pt-BR'));
  return {
    ...base,
    today: unique.filter((item) => item.daysUntil === 0),
    next7: unique.filter((item) => item.daysUntil > 0 && item.daysUntil <= 7),
    restOfMonth: unique.filter((item) => item.daysUntil > 7
      && item.year === now.getFullYear()
      && item.month === now.getMonth() + 1).length,
  };
}
