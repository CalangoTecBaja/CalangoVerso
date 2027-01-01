import { observedBirthday } from './birthdays';
import { subsystemSectionHref } from './subsistema-secoes';
import { screenContext } from './contexto-tela';
import { calendarDaysUntil, nextMilestone, ownProfilePending } from './dashboard';
import { fmtDate } from './format';
import { ownReminders } from './lembretes';
import {
  isTipSilenced, type MascotFrequency, type TipDismissal,
} from './mascote-prefs';
import { effectiveRicStatus, ricAging } from './ric';
import { regulationSource } from './regulamento';
import { currentSeasonResolution, seasonLabel } from './seasons';
import { isGenericCadPartName, CAD_UNNAMED_PART_LABEL } from './cad';
import { blockedTaskIds, isTaskOverdue, subsystemProgress } from './schedule';
import { subsystemLeadersOf } from './hierarquia';
import { visibleMembers } from './conta-oculta';
import type { Collection, HubData, Member, Permission, Task } from './types';

// ---------------------------------------------------------------------------
// Mascote companheiro (P3, Fase 9 do spec): lógica pura das dicas
// contextuais, sem React. O painel (components/mascote-companheiro.tsx)
// só apresenta o que sai daqui.
//
// Regras que este arquivo carrega:
// * Toda dica é derivada de registro real do store — nenhum número,
//   percentual ou data é inventado. Sem registro, a lista volta vazia e
//   a tela diz "nada pendente por aqui" (emptyText), sem fingir dica.
// * Permissão manda: cada dica só existe se a pessoa tem a permissão do
//   módulo dono do dado (mesma regra do dashboard/CalangoGPT). Aba
//   restrita/oculta não gera dica daquele módulo — cai nas dicas
//   pessoais genéricas, sem anunciar o que a pessoa não pode abrir.
// * Sensível nunca aparece: nenhuma coleção de dado pessoal/saúde/
//   emergência é lida aqui (nem para contar). Financeiro, mesmo com
//   finance.view, entra só como contagem de previstos vencidos — valor
//   detalhado não é assunto de painel flutuante. Pilotos idem: só
//   contagem de habilitações a vencer, sem nome nem aptidão médica.
// * Coleção preguiçosa (lib/lazy-collections.ts) só é lida quando já
//   foi carregada nesta sessão (loadedCollections): coleção ainda não
//   buscada nunca vira "nenhum registro". É por isso que ferramentas,
//   patrocínios, pilotos e coleções ai_* só geram dica nas abas que as
//   carregam.
// * Preferências (mostrar/ocultar, frequência) são só do navegador,
//   por usuário, em localStorage — nenhum dado da equipe entra nelas.
// ---------------------------------------------------------------------------

export type { MascotFrequency, MascotPrefs } from './mascote-prefs';
export {
  DEFAULT_MASCOT_PREFS, MASCOT_FREQUENCY_LABELS, MASCOTE_PREFS_EVENT,
  mascotePrefsKey, parseMascotPrefs,
} from './mascote-prefs';
export type MascotImportance = 'importante' | 'normal';

export interface MascotTip {
  id: string;
  importance: MascotImportance;
  /**
   * Pede ação ou decisão da pessoa (atraso, bloqueio, aprovação,
   * vencimento). Dica só informativa (existência/recência de registro)
   * aparece no painel, mas nunca acende o selo.
   */
  actionable: boolean;
  /**
   * Impressão de contagem para dispensar/adiar: quanto maior, pior.
   * Só o número é guardado localmente, nunca título ou detalhe.
   */
  count: number;
  /** Mesmo fato por dois construtores: só o primeiro entra. */
  dedupeKey?: string;
  title: string;
  detail: string;
  href: string;
  actionLabel: string;
}

/** Frequência aplicada à lista: 'importantes' filtra, 'desligado'
 *  esvazia (o painel explica e oferece reativar; selo some). */
export function filterTipsByFrequency(
  tips: MascotTip[],
  frequency: MascotFrequency,
): MascotTip[] {
  if (frequency === 'desligado') return [];
  if (frequency === 'importantes') {
    return tips.filter((t) => t.importance === 'importante');
  }
  return tips;
}

/** Número do selo no botão: só dica acionável que a frequência deixa
 *  passar. Informativa nunca acende o selo. Quem chama passa a lista já
 *  sem as dispensadas/adiadas, então o selo é sinal de novidade. */
export function mascotBadgeCount(
  tips: MascotTip[],
  frequency: MascotFrequency,
): number {
  return filterTipsByFrequency(tips, frequency)
    .filter((t) => t.actionable).length;
}

/** Teto de dicas exibidas no painel; o total real vai à parte. */
export const MASCOT_MAX_TIPS = 3;

/** Remove dispensadas/adiadas vigentes (lib/mascote-prefs.ts). */
export function applyTipDismissals(
  tips: MascotTip[],
  dismissals: readonly TipDismissal[],
  now: number,
): MascotTip[] {
  return tips.filter((tip) => !isTipSilenced(tip, dismissals, now));
}

export interface MascotInput {
  data: HubData;
  user: Member;
  has: (permission: Permission) => boolean;
  pathname: string;
  aba?: string | null;
  now?: number;
  /** Fila de cadastros sem perfil (modo Supabase) ou membros pendentes
   *  (demo), contada por quem chama — mesma convenção do dashboard.
   *  Só entra em dica de quem tem members.approve (comando). */
  pendingRegistrationsCount?: number;
  /** Coleções preguiçosas já carregadas (store.loadedCollections). */
  loadedCollections?: readonly Collection[];
  /** Store ainda carregando (store.loading): vazio não afirma nada. */
  loading?: boolean;
  /** Erro de leitura no store (store.loadError): idem. */
  loadError?: boolean;
}

export type MascotDataState = 'pronto' | 'carregando' | 'erro' | 'parcial';

export interface MascotScreenTips {
  /** Rótulo da tela atual (hub › aba), p/ o cabeçalho do painel. */
  screenLabel: string;
  /** Todas as dicas reais da tela, importantes primeiro. O painel
   *  mostra até MASCOT_MAX_TIPS depois de frequência e dispensas. */
  tips: MascotTip[];
  /** Total real de dicas da tela, antes de qualquer corte. */
  totalTips: number;
  /** Estado de leitura: fora de 'pronto', vazio nunca afirma pendência. */
  dataState: MascotDataState;
  /** Fallback honesto quando não há dica: nada inventado. */
  emptyText: string;
}

const DAY = 24 * 60 * 60 * 1000;

interface Ctx {
  data: HubData;
  user: Member;
  has: (permission: Permission) => boolean;
  now: number;
  pendingCount: number;
  loaded: ReadonlySet<Collection>;
  /** Bloqueadas pré-calculadas uma vez por recálculo (preguiçoso). */
  blockedIds?: ReadonlySet<string>;
}

/**
 * Conjunto de tarefas bloqueadas, pré-calculado uma vez por recálculo.
 * A definição é a única de lib/schedule.ts (C1): dependência pendente
 * ou removida ou status manual 'bloqueado', só tarefa não concluída.
 * A mesma conta do dashboard e de Minhas atividades.
 */
function blockedIdsOf(ctx: Ctx): ReadonlySet<string> {
  if (!ctx.blockedIds) ctx.blockedIds = blockedTaskIds(ctx.data.tasks);
  return ctx.blockedIds;
}
function startOfDay(now: number): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function time(iso?: string | null): number {
  if (!iso) return Number.NaN;
  return new Date(iso).getTime();
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

function isOpen(task: Task): boolean {
  return task.status !== 'concluido';
}

function myOpenTasks(ctx: Ctx): Task[] {
  return ctx.data.tasks.filter(
    (t) => isOpen(t) && t.assignee_ids.includes(ctx.user.id),
  );
}

function subsystemName(ctx: Ctx, id?: string | null): string | undefined {
  return ctx.data.subsystems.find((s) => s.id === id)?.name;
}

/** Destino das minhas tarefas conforme o que a pessoa pode abrir. */
function myTasksHref(ctx: Ctx): string {
  return ctx.has('dashboard.view')
    ? '/inicio?aba=minhas-atividades'
    : '/projetos';
}

// ---------------------------------------------------------------------------
// Construtores de dica. Cada um devolve null sem permissão ou sem
// registro — nunca dica vazia, nunca número inventado.
// ---------------------------------------------------------------------------

function tipMyOverdue(ctx: Ctx): MascotTip | null {
  if (!ctx.has('projects.view')) return null;
  const overdue = myOpenTasks(ctx)
    .filter((t) => isTaskOverdue(t, ctx.now))
    .sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? ''));
  if (!overdue.length) return null;
  const first = overdue[0];
  return {
    id: 'minhas-atrasadas',
    actionable: true,
    count: overdue.length,
    importance: 'importante',
    title: `${overdue.length} ${plural(overdue.length, 'atividade sua em atraso', 'atividades suas em atraso')}`,
    detail: `A mais antiga: “${first.title}” (prazo ${fmtDate(first.due_at)}).`,
    href: myTasksHref(ctx),
    actionLabel: 'Ver minhas atividades',
  };
}

function tipMyBlocked(ctx: Ctx): MascotTip | null {
  if (!ctx.has('projects.view')) return null;
  const blockedIds = blockedIdsOf(ctx);
  const blocked = myOpenTasks(ctx).filter(
    (t) => !isTaskOverdue(t, ctx.now) && blockedIds.has(t.id),
  );
  if (!blocked.length) return null;
  return {
    id: 'minhas-bloqueadas',
    actionable: true,
    count: blocked.length,
    importance: 'importante',
    title: `${blocked.length} ${plural(blocked.length, 'atividade sua está bloqueada', 'atividades suas estão bloqueadas')}`,
    detail: `Ex.: “${blocked[0].title}” aguarda dependência ou está marcada como bloqueada.`,
    href: myTasksHref(ctx),
    actionLabel: 'Ver minhas atividades',
  };
}

function tipMyDueSoon(ctx: Ctx): MascotTip | null {
  if (!ctx.has('projects.view')) return null;
  const soon = myOpenTasks(ctx)
    .filter((t) => {
      const due = time(t.due_at);
      return !Number.isNaN(due) && due >= ctx.now && due <= ctx.now + 7 * DAY;
    })
    .sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? ''));
  if (!soon.length) return null;
  const first = soon[0];
  const days = calendarDaysUntil(first.due_at as string, ctx.now);
  return {
    id: 'meus-prazos-semana',
    actionable: true,
    count: soon.length,
    importance: days <= 2 ? 'importante' : 'normal',
    title: `${soon.length} ${plural(soon.length, 'prazo seu', 'prazos seus')} nos próximos 7 dias`,
    detail: `O mais próximo: “${first.title}”, ${days === 0 ? 'hoje' : `em ${days} ${plural(days, 'dia', 'dias')}`} (${fmtDate(first.due_at)}).`,
    href: myTasksHref(ctx),
    actionLabel: 'Ver minhas atividades',
  };
}

function tipNextMilestone(ctx: Ctx): MascotTip | null {
  const milestone = nextMilestone({
    data: ctx.data, user: ctx.user, has: ctx.has, now: ctx.now,
  });
  if (!milestone) return null;
  const kind = milestone.kind === 'marco' ? 'Próximo marco' : 'Próxima competição';
  const progress = milestone.progress
    ? ` · ${milestone.progress.done}/${milestone.progress.total} ${milestone.progress.label}`
    : '';
  return {
    id: 'proximo-marco',
    dedupeKey: milestone.kind === 'competicao' ? 'competicao' : undefined,
    actionable: milestone.days <= 7,
    count: 100 - milestone.days,
    importance: milestone.days <= 7 ? 'importante' : 'normal',
    title: `${kind}: ${milestone.title}`,
    detail: `${milestone.days === 0 ? 'É hoje' : `Em ${milestone.days} ${plural(milestone.days, 'dia', 'dias')}`} (${fmtDate(milestone.at)})${milestone.detail ? ` · ${milestone.detail}` : ''}${progress}.`,
    href: milestone.href,
    actionLabel: milestone.kind === 'marco' ? 'Abrir marco' : 'Ver competições',
  };
}

function tipLowStock(ctx: Ctx): MascotTip | null {
  if (!ctx.has('inventory.view')) return null;
  const low = ctx.data.inventory_items
    .filter((i) => i.is_active && i.quantity <= i.min_quantity)
    .sort((a, b) => a.quantity - b.quantity
      || (a.quantity - a.min_quantity) - (b.quantity - b.min_quantity));
  if (!low.length) return null;
  const zeroed = low.filter((i) => i.quantity === 0).length;
  const first = low[0];
  return {
    id: 'estoque-minimo',
    actionable: true,
    count: low.length,
    importance: zeroed > 0 ? 'importante' : 'normal',
    title: `${low.length} ${plural(low.length, 'item', 'itens')} no/abaixo do mínimo${zeroed ? ` (${zeroed} zerado${zeroed === 1 ? '' : 's'})` : ''}`,
    detail: `Ex.: ${first.name}: ${first.quantity}/${first.min_quantity} ${first.unit} em ${first.location}.`,
    href: '/oficina-e-estoque?aba=estoque',
    actionLabel: 'Abrir estoque',
  };
}

function tipPendingRegistrations(ctx: Ctx): MascotTip | null {
  if (!ctx.has('members.approve' as Permission) || ctx.pendingCount <= 0) return null;
  return {
    id: 'cadastros-pendentes',
    actionable: true,
    count: ctx.pendingCount,
    importance: 'importante',
    title: `${ctx.pendingCount} ${plural(ctx.pendingCount, 'cadastro aguardando', 'cadastros aguardando')} aprovação`,
    detail: 'O perfil de membro só nasce após a aprovação, já com cargo e subsistema.',
    href: '/administracao?aba=administracao',
    actionLabel: 'Abrir Administração',
  };
}

/**
 * Onboarding pós-aprovação: a própria ficha essencial incompleta
 * (curso, documentos, saúde, telefone, emergência, cargo, subsistema,
 * ingresso). Documentos, saúde, telefone e emergência são sensíveis e
 * nunca são lidos aqui: só o percentual, o status e as categorias
 * genéricas da completude (member_completeness) e os campos
 * institucionais do próprio membro (curso, cargo, subsistema,
 * ingresso). Sem linha de completude, só pendência institucional
 * conhecida gera dica; nada é afirmado sobre categoria sensível sem
 * a conta, e nenhum valor sensível aparece no texto.
 */
function tipMyProfileIncomplete(ctx: Ctx): MascotTip | null {
  if (!ctx.has('members.view_directory')) return null;
  // Mesma fonte do chip do Início (lib/dashboard.ts): percentual e
  // categorias genéricas da completude mais pendência institucional
  // conhecida, sem ler categoria sensível e sem afirmar o que a conta
  // não prova.
  const profile = ownProfilePending(ctx.data, ctx.user);
  if (!profile) return null;
  const { count: missingCount, percent, missingInstitutional } = profile;
  const pending = missingInstitutional.length
    ? `Pendente: ${missingInstitutional.join(', ')}. `
    : '';
  const detail = percent !== null
    ? `Ficha essencial em ${percent}%. ${pending}Curso, documentos e saúde são obrigatórios; confira as pendências no seu perfil.`
    : `${pending}Confira curso, documentos, saúde, telefone, contato de emergência, cargo, subsistema e ingresso no seu perfil.`;
  return {
    id: 'minha-ficha-incompleta',
    actionable: true,
    count: missingCount,
    importance: 'importante',
    title: 'Complete sua ficha de membro',
    detail,
    href: `/equipe/membros/${ctx.user.id}`,
    actionLabel: 'Abrir meu perfil',
  };
}
function tipUnreadNotifications(ctx: Ctx): MascotTip | null {
  if (!ctx.has('dashboard.view')) return null;
  // Só as minhas ou avisos gerais: no demo a coleção traz as de todo
  // mundo e contar sem destinatário inflava o número (o sino tem o
  // mesmo defeito, fora desta frente).
  const unread = ctx.data.notifications.filter(
    (n) => !n.is_read && (!n.user_id || n.user_id === ctx.user.id),
  ).length;
  if (!unread) return null;
  return {
    id: 'notificacoes-nao-lidas',
    actionable: true,
    count: unread,
    importance: 'normal',
    title: `${unread} ${plural(unread, 'notificação não lida', 'notificações não lidas')}`,
    detail: 'No sino do cabeçalho.',
    href: '/inicio?aba=dashboard',
    actionLabel: 'Ir ao Dashboard',
  };
}

function tipMyReminders(ctx: Ctx): MascotTip | null {
  if (!ctx.has('dashboard.view')) return null;
  // Lembrete é individual (0054): dica só dos próprios.
  const mine = ownReminders(ctx.data.reminders, ctx.user.id)
    .filter((r) => !r.is_done);
  const overdue = mine
    .filter((r) => time(r.due_at) < ctx.now)
    .sort((a, b) => a.due_at.localeCompare(b.due_at));
  if (overdue.length) {
    return {
      id: 'meus-lembretes-vencidos',
      actionable: true,
      count: overdue.length,
      importance: 'importante',
      title: `${overdue.length} ${plural(overdue.length, 'lembrete seu vencido', 'lembretes seus vencidos')}`,
      detail: `O mais antigo: “${overdue[0].title}” (${fmtDate(overdue[0].due_at)}).`,
      href: '/inicio?aba=lembretes',
      actionLabel: 'Abrir lembretes',
    };
  }
  const soon = mine
    .filter((r) => {
      const due = time(r.due_at);
      return !Number.isNaN(due) && due <= ctx.now + 7 * DAY;
    })
    .sort((a, b) => a.due_at.localeCompare(b.due_at));
  if (!soon.length) return null;
  return {
    id: 'meus-lembretes-semana',
    actionable: true,
    count: soon.length,
    importance: 'normal',
    title: `${soon.length} ${plural(soon.length, 'lembrete seu', 'lembretes seus')} nos próximos 7 dias`,
    detail: `O próximo: “${soon[0].title}” (${fmtDate(soon[0].due_at)}).`,
    href: '/inicio?aba=lembretes',
    actionLabel: 'Abrir lembretes',
  };
}

function tipNextEvent(ctx: Ctx): MascotTip | null {
  if (!ctx.has('calendar.view')) return null;
  const upcoming = ctx.data.events
    .filter((e) => time(e.starts_at) >= startOfDay(ctx.now))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  if (!upcoming.length) return null;
  const next = upcoming[0];
  const inWeek = upcoming.filter(
    (e) => time(e.starts_at) <= ctx.now + 7 * DAY,
  ).length;
  const days = calendarDaysUntil(next.starts_at, ctx.now);
  return {
    id: 'proximo-evento',
    actionable: days <= 1,
    count: 100 - days,
    importance: days <= 1 ? 'importante' : 'normal',
    title: `Próximo evento: ${next.title}`,
    detail: `${days === 0 ? 'Hoje' : days === 1 ? 'Amanhã' : `Em ${days} dias`} (${fmtDate(next.starts_at)})${next.location ? ` · ${next.location}` : ''}${inWeek > 1 ? ` · ${inWeek} eventos nos próximos 7 dias` : ''}.`,
    href: '/inicio?aba=calendario',
    actionLabel: 'Abrir calendário',
  };
}

function tipLatestAnnouncement(ctx: Ctx): MascotTip | null {
  if (!ctx.has('announcements.view')) return null;
  const recent = ctx.data.announcements
    .filter((a) => a.is_pinned || time(a.created_at) >= ctx.now - 14 * DAY)
    .sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned)
      || b.created_at.localeCompare(a.created_at));
  if (!recent.length) return null;
  const first = recent[0];
  return {
    id: 'comunicado-recente',
    actionable: false,
    count: recent.length,
    importance: 'normal',
    title: first.is_pinned ? `Comunicado fixado: ${first.title}` : `Comunicado recente: ${first.title}`,
    detail: `${first.category} · ${fmtDate(first.created_at)}${recent.length > 1 ? ` · ${recent.length} comunicados fixados/recentes` : ''}.`,
    href: '/inicio?aba=comunicados',
    actionLabel: 'Abrir comunicados',
  };
}

function tipTeamBlocked(ctx: Ctx): MascotTip | null {
  if (!ctx.has('projects.view')) return null;
  const blockedIds = blockedIdsOf(ctx);
  const blocked = ctx.data.tasks.filter((t) => blockedIds.has(t.id));
  if (!blocked.length) return null;
  const overdue = blocked.filter((t) => isTaskOverdue(t, ctx.now)).length;
  return {
    id: 'gargalos-equipe',
    actionable: true,
    count: blocked.length,
    importance: overdue > 0 ? 'importante' : 'normal',
    title: `${blocked.length} ${plural(blocked.length, 'atividade bloqueada', 'atividades bloqueadas')} na equipe`,
    detail: overdue
      ? `${overdue} também em atraso. Ex.: “${blocked[0].title}”.`
      : `Ex.: “${blocked[0].title}” aguarda dependência.`,
    href: '/projetos',
    actionLabel: 'Abrir Projetos',
  };
}

function tipIdeasWaiting(ctx: Ctx): MascotTip | null {
  if (!ctx.has('dashboard.view')) return null;
  const waiting = ctx.data.ideas.filter(
    (i) => effectiveRicStatus(i, new Date(ctx.now)) === 'em_espera',
  );
  const old = ctx.data.ideas.filter(
    (i) => effectiveRicStatus(i, new Date(ctx.now)) === 'velha',
  );
  const warning = ctx.data.ideas.filter(
    (i) => ricAging(i, new Date(ctx.now)) === 'aviso',
  );
  if (!waiting.length && !old.length) return null;
  const parts: string[] = [];
  if (waiting.length) {
    parts.push(`${waiting.length} em espera aguardando adoção`);
  }
  if (warning.length) {
    parts.push(`${warning.length} perto de virar velha (25 dias ou mais)`);
  }
  if (old.length) parts.push(`${old.length} há 30 dias ou mais (velha)`);
  return {
    id: 'ric-espera',
    actionable: true,
    count: waiting.length + old.length,
    importance: old.length > 0 || warning.length > 0 ? 'importante' : 'normal',
    title: 'Ideias do RIC aguardando adoção',
    detail: `${parts.join(' · ')}. Adotar move a ideia para Desenvolvimento.`,
    href: '/ideias',
    actionLabel: 'Abrir RIC',
  };
}

function tipMyIdeas(ctx: Ctx): MascotTip | null {
  if (!ctx.has('dashboard.view')) return null;
  const mine = ctx.data.ideas.filter(
    (i) => i.author_id === ctx.user.id
      && ['desenvolvimento', 'execucao'].includes(effectiveRicStatus(i, new Date(ctx.now))),
  );
  if (!mine.length) return null;
  return {
    id: 'ric-minhas',
    actionable: false,
    count: mine.length,
    importance: 'normal',
    title: `${mine.length} ${plural(mine.length, 'ideia sua', 'ideias suas')} em andamento no RIC`,
    detail: `Ex.: “${mine[0].title}”.`,
    href: '/ideias',
    actionLabel: 'Abrir RIC',
  };
}

function tipPrototype(ctx: Ctx): MascotTip | null {
  if (!ctx.has('prototypes.view') || !ctx.data.prototypes.length) return null;
  const sorted = [...ctx.data.prototypes]
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const latest = sorted[0];
  const season = ctx.data.seasons.find((s) => s.id === latest.season_id);
  let detail = `Mais recente: ${latest.name}, ${latest.status}`;
  if (season) detail += ` · temporada ${season.name}`;
  if (ctx.has('projects.view')) {
    const projectIds = new Set(
      ctx.data.projects
        .filter((p) => p.prototype_id === latest.id && !p.archived_at)
        .map((p) => p.id),
    );
    const open = ctx.data.tasks.filter(
      (t) => isOpen(t) && t.project_id && projectIds.has(t.project_id),
    ).length;
    if (projectIds.size) {
      detail += ` · ${open} ${plural(open, 'atividade aberta', 'atividades abertas')} nos projetos dele`;
    }
  }
  return {
    id: 'prototipo-recente',
    actionable: false,
    count: ctx.data.prototypes.length,
    importance: 'normal',
    title: `${ctx.data.prototypes.length} ${plural(ctx.data.prototypes.length, 'protótipo cadastrado', 'protótipos cadastrados')}`,
    detail: `${detail}.`,
    href: '/prototipos',
    actionLabel: 'Abrir Protótipos',
  };
}

function tipMySubsystem(ctx: Ctx): MascotTip | null {
  if (!ctx.has('subsystems.view') || !ctx.has('projects.view')) return null;
  const mine = ctx.data.subsystems.filter(
    (s) => s.is_active && ctx.user.subsystem_ids.includes(s.id),
  );
  if (!mine.length) return null;
  const progress = subsystemProgress(mine, ctx.data.tasks, ctx.now);
  const attention = progress
    .filter((p) => p.overdue > 0 || p.blocked > 0)
    .sort((a, b) => b.overdue - a.overdue || b.blocked - a.blocked);
  if (!attention.length) return null;
  const first = attention[0];
  const parts: string[] = [];
  if (first.overdue) parts.push(`${first.overdue} em atraso`);
  if (first.blocked) parts.push(`${first.blocked} ${plural(first.blocked, 'bloqueada', 'bloqueadas')}`);
  return {
    id: 'meu-subsistema',
    actionable: true,
    count: first.overdue + first.blocked,
    importance: first.overdue > 0 ? 'importante' : 'normal',
    title: `${first.subsystem.name} pede atenção`,
    detail: `${parts.join(' · ')} de ${first.total} ${plural(first.total, 'atividade', 'atividades')} do subsistema.`,
    href: subsystemSectionHref(first.subsystem.id, 'trabalho'),
    actionLabel: 'Abrir subsistema',
  };
}

function tipSubsystemsWithoutLeader(ctx: Ctx): MascotTip | null {
  if (!ctx.has('subsystems.view')) return null;
  const without = ctx.data.subsystems.filter(
    (s) => s.is_active && !subsystemLeadersOf(
      s, visibleMembers(ctx.data.members, ctx.user.id)).length,
  );
  if (!without.length) return null;
  return {
    id: 'subsistemas-sem-lider',
    actionable: true,
    count: without.length,
    importance: 'normal',
    title: `${without.length} ${plural(without.length, 'subsistema sem líder', 'subsistemas sem líder')}`,
    detail: `Ex.: ${without[0].name}.`,
    href: '/subsistemas',
    actionLabel: 'Abrir Subsistemas',
  };
}

function tipDocuments(ctx: Ctx): MascotTip | null {
  if (!ctx.has('engineering.view') || !ctx.data.documents.length) return null;
  const latest = [...ctx.data.documents]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  return {
    id: 'documentacao-recente',
    actionable: false,
    count: ctx.data.documents.length,
    importance: 'normal',
    title: `${ctx.data.documents.length} ${plural(ctx.data.documents.length, 'documento técnico', 'documentos técnicos')} na Documentação`,
    detail: `Mais recente: ${latest.title} (${latest.doc_type}, versão ${latest.version}, ${fmtDate(latest.created_at)}).`,
    href: '/engenharia?aba=documentacao',
    actionLabel: 'Abrir Documentação',
  };
}

function tipCadDocuments(ctx: Ctx): MascotTip | null {
  if (!ctx.has('engineering.view')) return null;
  const cad = ctx.data.documents.filter((d) => /cad|modelo/i.test(d.doc_type));
  if (!cad.length) return null;
  const latest = [...cad].sort(
    (a, b) => b.created_at.localeCompare(a.created_at),
  )[0];
  return {
    id: 'cad-documentos',
    actionable: false,
    count: cad.length,
    importance: 'normal',
    title: `${cad.length} ${plural(cad.length, 'documento de modelo/CAD registrado', 'documentos de modelo/CAD registrados')}`,
    detail: `Mais recente: ${latest.title} (versão ${latest.version}, ${fmtDate(latest.created_at)}).`,
    href: '/engenharia?aba=modelo-cad',
    actionLabel: 'Abrir Modelo CAD',
  };
}


function tipRegulation(ctx: Ctx): MascotTip | null {
  if (!ctx.has('dashboard.view')) return null;
  const source = regulationSource(ctx.data.documents);
  return {
    id: 'regulamento-versao',
    actionable: false,
    count: 1,
    importance: 'normal',
    title: 'Regulamento da competição',
    detail: `${source.title}${source.version ? `, versão ${source.version}` : ''}. `
      + (source.hosted
        ? 'PDF hospedado no site.'
        : 'Falta hospedar o PDF no site; a aba mostra a emenda oficial conhecida declarada.'),
    href: '/regulamento',
    actionLabel: 'Abrir Regulamento',
  };
}

function tipSeason(ctx: Ctx): MascotTip | null {
  if (!ctx.has('dashboard.view') || !ctx.data.seasons.length) return null;
  const resolution = currentSeasonResolution(ctx.data.seasons);
  if (!resolution.pendingPeriod.length && !resolution.successorMissing
    && resolution.season) return null;
  const parts: string[] = [];
  if (resolution.season) {
    parts.push(`Atual: ${seasonLabel(resolution.season)}`);
  } else {
    parts.push('Sem temporada atual resolvida para hoje');
  }
  if (resolution.pendingPeriod.length) {
    parts.push(`${resolution.pendingPeriod.length} com datas a preencher`);
  }
  if (resolution.successorMissing) parts.push('atual sem sucessora planejada');
  return {
    id: 'temporada-pendente',
    actionable: true,
    count: resolution.pendingPeriod.length
      + (resolution.successorMissing ? 1 : 0)
      + (resolution.season ? 0 : 1),
    importance: 'normal',
    title: 'Temporada pede conferência',
    detail: `${parts.join(' · ')}. Período não é inventado: preencha na Administração.`,
    href: '/prototipos',
    actionLabel: 'Abrir Protótipos',
  };
}

function tipSchedule(ctx: Ctx): MascotTip | null {
  if (!ctx.has('projects.view')) return null;
  const lateMilestones = ctx.data.tasks.filter(
    (t) => t.is_milestone && isOpen(t) && isTaskOverdue(t, ctx.now));
  const unassigned = ctx.data.tasks.filter(
    (t) => isOpen(t) && t.assignee_ids.length === 0);
  if (!lateMilestones.length && !unassigned.length) return null;
  const parts: string[] = [];
  if (lateMilestones.length) {
    parts.push(`${lateMilestones.length} ${plural(lateMilestones.length, 'marco atrasado', 'marcos atrasados')}`);
  }
  if (unassigned.length) {
    parts.push(`${unassigned.length} ${plural(unassigned.length, 'atividade aberta sem responsável', 'atividades abertas sem responsável')}`);
  }
  return {
    id: 'cronograma-risco',
    actionable: true,
    count: lateMilestones.length + unassigned.length,
    importance: lateMilestones.length ? 'importante' : 'normal',
    title: 'Cronograma pede atenção',
    detail: `${parts.join(' · ')}. Linha de base, WIP e risco de compra ficam no cronograma.`,
    href: '/projetos?visao=macro',
    actionLabel: 'Abrir cronograma macro',
  };
}

function tipCadUnnamed(ctx: Ctx): MascotTip | null {
  if (!ctx.has('engineering.view')) return null;
  const links = ctx.data.cad_component_links ?? [];
  if (!links.length) return null;
  const unnamed = links.filter((link) =>
    !link.component_name.trim()
    || link.component_name.trim() === CAD_UNNAMED_PART_LABEL
    || isGenericCadPartName(link.component_name));
  if (!unnamed.length) return null;
  return {
    id: 'cad-sem-nome',
    actionable: true,
    count: unnamed.length,
    importance: 'normal',
    title: `${unnamed.length} ${plural(unnamed.length, 'peça associada do CAD sem nome útil', 'peças associadas do CAD sem nome útil')}`,
    detail: 'Genérica ou sem nome no arquivo: a contagem é das peças associadas, sem fingir identificação.',
    href: '/engenharia?aba=modelo-cad',
    actionLabel: 'Abrir Modelo CAD',
  };
}

function tipQuality(ctx: Ctx): MascotTip | null {
  if (!ctx.has('quality.view')) return null;
  const openNc = ctx.data.nonconformities.filter((n) => n.status !== 'fechada');
  const pending = ctx.data.validation_records.filter(
    (v) => v.result === 'pendente',
  );
  if (!openNc.length && !pending.length) return null;
  const severe = openNc.filter(
    (n) => n.severity === 'alta' || n.severity === 'critica',
  ).length;
  const parts: string[] = [];
  if (openNc.length) {
    parts.push(`${openNc.length} ${plural(openNc.length, 'não conformidade aberta', 'não conformidades abertas')}${severe ? `, ${severe} de severidade alta/crítica` : ''}`);
  }
  if (pending.length) parts.push(`${pending.length} ${plural(pending.length, 'validação pendente', 'validações pendentes')}`);
  return {
    id: 'qualidade-pendente',
    actionable: true,
    count: openNc.length + pending.length,
    importance: severe > 0 ? 'importante' : 'normal',
    title: 'Pendências de testes',
    detail: `${parts.join(' · ')}.`,
    href: '/engenharia?aba=testes',
    actionLabel: 'Abrir Testes',
  };
}

function tipKnowledge(ctx: Ctx): MascotTip | null {
  if (!ctx.has('knowledge.view')) return null;
  const myDrafts = ctx.data.knowledge_articles.filter(
    (a) => !a.is_published && a.author_id === ctx.user.id,
  );
  if (myDrafts.length) {
    return {
      id: 'conhecimento-meus-rascunhos',
      actionable: true,
      count: myDrafts.length,
      importance: 'normal',
      title: `${myDrafts.length} ${plural(myDrafts.length, 'artigo seu ainda não publicado', 'artigos seus ainda não publicados')}`,
      detail: `Ex.: “${myDrafts[0].title}” (${myDrafts[0].category}).`,
      href: '/engenharia?aba=conhecimento',
      actionLabel: 'Abrir Conhecimento',
    };
  }
  const published = ctx.data.knowledge_articles.filter((a) => a.is_published);
  if (!published.length) return null;
  const latest = [...published].sort(
    (a, b) => b.updated_at.localeCompare(a.updated_at),
  )[0];
  return {
    id: 'conhecimento-recente',
    actionable: false,
    count: published.length,
    importance: 'normal',
    title: `${published.length} ${plural(published.length, 'artigo publicado', 'artigos publicados')} em Conhecimento`,
    detail: `Atualizado por último: “${latest.title}” (${fmtDate(latest.updated_at)}).`,
    href: '/engenharia?aba=conhecimento',
    actionLabel: 'Abrir Conhecimento',
  };
}

function tipTools(ctx: Ctx): MascotTip | null {
  // `tools` é coleção preguiçosa: sem ter carregado, não afirma nada.
  if (!ctx.has('tools.view') || !ctx.loaded.has('tools')) return null;
  const maintenance = ctx.data.tools.filter(
    (t) => t.status === 'manutencao' || t.status === 'indisponivel',
  );
  const mine = ctx.data.tools.filter(
    (t) => t.status === 'em_uso' && t.responsible_id === ctx.user.id,
  );
  if (maintenance.length) {
    return {
      id: 'ferramentas-manutencao',
      actionable: true,
      count: maintenance.length,
      importance: 'normal',
      title: `${maintenance.length} ${plural(maintenance.length, 'ferramenta', 'ferramentas')} em manutenção/indisponível`,
      detail: `Ex.: ${maintenance[0].name} em ${maintenance[0].location}${mine.length ? ` · ${mine.length} em uso com você` : ''}.`,
      href: '/oficina-e-estoque?aba=oficina',
      actionLabel: 'Abrir Oficina e ferramentas',
    };
  }
  if (mine.length) {
    return {
      id: 'ferramentas-comigo',
      actionable: false,
      count: mine.length,
      importance: 'normal',
      title: `${mine.length} ${plural(mine.length, 'ferramenta em uso', 'ferramentas em uso')} sob sua responsabilidade`,
      detail: `Ex.: ${mine[0].name} (${mine[0].location}).`,
      href: '/oficina-e-estoque?aba=oficina',
      actionLabel: 'Abrir Oficina e ferramentas',
    };
  }
  return null;
}

function tipMyWithdrawals(ctx: Ctx): MascotTip | null {
  if (!ctx.has('inventory.view')) return null;
  // Saldo líquido da janela: retirada menos devolução da própria
  // pessoa, por item. Quem já devolveu tudo não recebe dica.
  const since = ctx.now - 7 * DAY;
  const netByItem = new Map<string, number>();
  let latestItemId: string | null = null;
  let latestAt = Number.NEGATIVE_INFINITY;
  for (const move of ctx.data.inventory_transactions) {
    if (move.performed_by !== ctx.user.id || time(move.created_at) < since) {
      continue;
    }
    if (move.type !== 'retirada' && move.type !== 'devolucao') continue;
    const delta = move.type === 'retirada' ? move.quantity : -move.quantity;
    netByItem.set(move.item_id, (netByItem.get(move.item_id) ?? 0) + delta);
    if (move.type === 'retirada' && time(move.created_at) > latestAt) {
      latestAt = time(move.created_at);
      latestItemId = move.item_id;
    }
  }
  const totalNet = [...netByItem.values()]
    .reduce((sum, net) => sum + Math.max(0, net), 0);
  if (totalNet <= 0) return null;
  const exampleId = latestItemId && (netByItem.get(latestItemId) ?? 0) > 0
    ? latestItemId
    : [...netByItem.entries()].find(([, net]) => net > 0)?.[0];
  const itemName = ctx.data.inventory_items.find(
    (i) => i.id === exampleId,
  )?.name;
  return {
    id: 'minhas-retiradas',
    actionable: true,
    count: totalNet,
    importance: 'normal',
    title: `${totalNet} ${plural(totalNet, 'unidade de estoque retirada', 'unidades de estoque retiradas')} por você nos últimos 7 dias`,
    detail: itemName
      ? `Já descontadas as devoluções. Ex.: ${itemName}. Devolução na mesma aba.`
      : 'Já descontadas as devoluções. Devolução na mesma aba.',
    href: '/oficina-e-estoque?aba=estoque',
    actionLabel: 'Abrir estoque',
  };
}

function tipPurchasesAwaiting(ctx: Ctx): MascotTip | null {
  if (!ctx.has('purchases.approve')) return null;
  const open = ctx.data.purchase_requests
    .filter((p) => p.status === 'solicitada' || p.status === 'em_cotacao')
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (!open.length) return null;
  const name = subsystemName(ctx, open[0].subsystem_id);
  return {
    id: 'compras-aprovacao',
    actionable: true,
    count: open.length,
    importance: 'importante',
    title: `${open.length} ${plural(open.length, 'compra aguardando', 'compras aguardando')} decisão`,
    detail: `A mais antiga: “${open[0].title}”${name ? ` (${name})` : ''}, desde ${fmtDate(open[0].created_at)}.`,
    href: '/financeiro?aba=compras',
    actionLabel: 'Abrir Compras',
  };
}

function tipMyPurchases(ctx: Ctx): MascotTip | null {
  if (!ctx.has('purchases.request') || ctx.has('purchases.approve')) return null;
  const mine = ctx.data.purchase_requests.filter(
    (p) => p.requested_by === ctx.user.id
      && (p.status === 'solicitada' || p.status === 'em_cotacao'),
  );
  if (!mine.length) return null;
  return {
    id: 'minhas-compras',
    actionable: false,
    count: mine.length,
    importance: 'normal',
    title: `${mine.length} ${plural(mine.length, 'solicitação sua', 'solicitações suas')} de compra em aberto`,
    detail: `Ex.: “${mine[0].title}” (${mine[0].status === 'solicitada' ? 'solicitada' : 'em cotação'}).`,
    href: '/financeiro?aba=compras',
    actionLabel: 'Abrir Compras',
  };
}

function tipFinanceOverdue(ctx: Ctx): MascotTip | null {
  // Mesmo com finance.view: só contagem, sem valor nem descrição.
  if (!ctx.has('finance.view')) return null;
  const overdue = ctx.data.financial_transactions.filter(
    (t) => t.status === 'previsto' && t.due_at && time(t.due_at) < ctx.now,
  );
  if (!overdue.length) return null;
  const despesas = overdue.filter((t) => t.type === 'despesa').length;
  return {
    id: 'financeiro-previstos-vencidos',
    actionable: true,
    count: overdue.length,
    importance: 'importante',
    title: `${overdue.length} ${plural(overdue.length, 'lançamento previsto vencido', 'lançamentos previstos vencidos')}`,
    detail: despesas
      ? `${despesas} de despesa. Valores só na aba Financeiro.`
      : 'Valores só na aba Financeiro.',
    href: '/financeiro?aba=financeiro',
    actionLabel: 'Abrir Financeiro',
  };
}

function tipSponsors(ctx: Ctx): MascotTip | null {
  if (!ctx.loaded.has('sponsors')) return null;
  const negotiating = ctx.data.sponsors.filter(
    (s) => (s.status ?? (s.stage === 'fechado' ? 'ativo' : 'negociacao')) === 'negociacao',
  );
  if (!negotiating.length) return null;
  return {
    id: 'patrocinios-funil',
    actionable: false,
    count: negotiating.length,
    importance: 'normal',
    title: `${negotiating.length} ${plural(negotiating.length, 'patrocinador', 'patrocinadores')} em negociação`,
    detail: `Ex.: ${negotiating[0].name}${negotiating[0].segment ? ` (${negotiating[0].segment})` : ''}.`,
    href: '/patrocinios',
    actionLabel: 'Abrir Patrocínios',
  };
}

function tipMembers(ctx: Ctx): MascotTip | null {
  if (!ctx.has('members.view_directory')) return null;
  const active = visibleMembers(ctx.data.members, ctx.user.id)
    .filter((m) => m.status === 'ativo');
  const withoutSubsystem = active.filter((m) => !m.subsystem_ids.length);
  if (withoutSubsystem.length && ctx.has('members.manage')) {
    return {
      id: 'membros-sem-subsistema',
      actionable: true,
      count: withoutSubsystem.length,
      importance: 'normal',
      title: `${withoutSubsystem.length} ${plural(withoutSubsystem.length, 'membro ativo', 'membros ativos')} sem subsistema`,
      detail: 'Atribua no diretório da equipe.',
      href: '/equipe?aba=membros',
      actionLabel: 'Abrir Membros',
    };
  }
  if (!active.length) return null;
  return {
    id: 'equipe-ativa',
    actionable: false,
    count: active.length,
    importance: 'normal',
    title: `${active.length} ${plural(active.length, 'membro ativo', 'membros ativos')} na equipe`,
    detail: 'Diretório, cargos e subsistemas.',
    href: '/equipe?aba=membros',
    actionLabel: 'Abrir Membros',
  };
}

function tipDataRequests(ctx: Ctx): MascotTip | null {
  if (!ctx.has('members.manage')) return null;
  const open = ctx.data.member_data_requests.filter(
    (r) => r.status === 'aberta' || r.status === 'em_analise',
  ).length;
  if (!open) return null;
  return {
    id: 'solicitacoes-dados',
    actionable: true,
    count: open,
    importance: 'importante',
    title: `${open} ${plural(open, 'solicitação', 'solicitações')} de dados de membro em aberto`,
    detail: 'Atualização/correção/exclusão pedida pelo próprio membro.',
    href: '/equipe?aba=membros',
    actionLabel: 'Abrir Membros',
  };
}

function tipDrivers(ctx: Ctx): MascotTip | null {
  // Lista completa só Capitania, Vice-capitania e Orientador
  // (drivers.view): contagem de habilitação a vencer, sem nome nem
  // aptidão. Quem tem a função Piloto recebe só a dica da própria
  // habilitação, da própria ficha.
  if (!ctx.loaded.has('driver_records')) return null;
  if (!ctx.has('drivers.view')) {
    if (!ctx.user.is_pilot) return null;
    const own = ctx.data.driver_records.find((d) => d.member_id === ctx.user.id);
    const at = time(own?.license_expires_at);
    if (!own || Number.isNaN(at) || at > ctx.now + 60 * DAY) return null;
    const expired = at < ctx.now;
    return {
      id: 'pilotos-habilitacao',
      actionable: true,
      count: 1,
      importance: expired ? 'importante' : 'normal',
      title: expired
        ? 'Sua habilitação de piloto está vencida'
        : 'Sua habilitação de piloto vence em até 60 dias',
      detail: 'Confira e atualize a sua ficha na aba Pilotos.',
      href: '/equipe?aba=pilotos',
      actionLabel: 'Abrir minha ficha de piloto',
    };
  }
  const expiring = ctx.data.driver_records.filter((d) => {
    const at = time(d.license_expires_at);
    return !Number.isNaN(at) && at <= ctx.now + 60 * DAY;
  });
  if (!expiring.length) return null;
  const expired = expiring.filter(
    (d) => time(d.license_expires_at) < ctx.now,
  ).length;
  const expiringSoon = expiring.length - expired;
  return {
    id: 'pilotos-habilitacao',
    actionable: true,
    count: expiring.length,
    importance: expired > 0 ? 'importante' : 'normal',
    title: expired
      ? `${expired} ${plural(expired, 'habilitação de piloto já vencida', 'habilitações de pilotos já vencidas')}`
      : `${expiring.length} ${plural(expiring.length, 'habilitação de piloto', 'habilitações de pilotos')} vencendo em até 60 dias`,
    detail: expired && expiringSoon
      ? `Outras ${expiringSoon} vencendo em até 60 dias. Detalhes só na aba Pilotos.`
      : 'Detalhes só na aba Pilotos.',
    href: '/equipe?aba=pilotos',
    actionLabel: 'Abrir Pilotos',
  };
}

function tipRecruitment(ctx: Ctx): MascotTip | null {
  if (!ctx.has('recruitment.view')) return null;
  const waiting = ctx.data.candidates.filter((c) => c.stage === 'inscrito').length;
  if (waiting) {
    return {
      id: 'candidatos-triagem',
      actionable: true,
      count: waiting,
      importance: 'normal',
      title: `${waiting} ${plural(waiting, 'candidato aguardando', 'candidatos aguardando')} triagem`,
      detail: 'Candidatos inscritos ainda na primeira etapa do seletivo.',
      href: '/equipe?aba=processos-seletivos',
      actionLabel: 'Abrir Seletivos',
    };
  }
  if (!ctx.loaded.has('recruitment_processes')) return null;
  const closing = ctx.data.recruitment_processes
    .filter((p) => {
      const at = time(p.closes_at);
      return !Number.isNaN(at) && at >= ctx.now && at <= ctx.now + 14 * DAY;
    })
    .sort((a, b) => (a.closes_at ?? '').localeCompare(b.closes_at ?? ''));
  if (!closing.length) return null;
  return {
    id: 'seletivo-fechando',
    actionable: true,
    count: closing.length,
    importance: 'normal',
    title: `Seletivo fechando: ${closing[0].name}`,
    detail: `Inscrições até ${fmtDate(closing[0].closes_at)}.`,
    href: '/equipe?aba=processos-seletivos',
    actionLabel: 'Abrir Seletivos',
  };
}

function tipCompetition(ctx: Ctx): MascotTip | null {
  if (!ctx.has('competitions.view')) return null;
  const today = startOfDay(ctx.now);
  const candidates = ctx.data.competitions
    .filter((c) => {
      const starts = time(c.starts_at);
      if (Number.isNaN(starts)) return false;
      // Começou antes de hoje e já terminou: não é próxima competição.
      return starts >= today || time(c.ends_at) >= today;
    })
    .sort((a, b) => (a.starts_at ?? '').localeCompare(b.starts_at ?? ''));
  if (!candidates.length) return null;
  const next = candidates[0];
  const ongoing = time(next.starts_at) < today;
  const days = ongoing ? 0 : calendarDaysUntil(next.starts_at as string, ctx.now);
  return {
    id: 'proxima-competicao',
    dedupeKey: 'competicao',
    actionable: ongoing || days <= 14,
    count: 100 - days,
    importance: ongoing || days <= 14 ? 'importante' : 'normal',
    title: ongoing
      ? `Competição em andamento: ${next.name}`
      : `Próxima competição: ${next.name}`,
    detail: ongoing
      ? `${next.ends_at ? `Termina em ${fmtDate(next.ends_at)}` : 'Em andamento'}${next.location ? ` · ${next.location}` : ''} · ${next.status}.`
      : `${days === 0 ? 'Começa hoje' : days === 1 ? 'Começa amanhã' : `Em ${days} dias`} (${fmtDate(next.starts_at)})${next.location ? ` · ${next.location}` : ''} · ${next.status}.`,
    href: '/competicoes',
    actionLabel: 'Abrir Competições',
  };
}

// Aniversários: só nome e dia/mês da view member_birthdays, com
// permissão de diretório. Ano de nascimento nunca é lido aqui.
interface BirthdayPerson {
  name: string;
  day: number;
  month: number;
  daysUntil: number;
}

function birthdayPeople(ctx: Ctx): BirthdayPerson[] {
  if (!ctx.has('members.view_directory')) return [];
  const today = new Date(ctx.now);
  const startToday = startOfDay(ctx.now);
  const membersById = new Map(
    visibleMembers(ctx.data.members, ctx.user.id).map((m) => [m.id, m]));
  const people: BirthdayPerson[] = [];
  for (const birthday of ctx.data.member_birthdays ?? []) {
    const member = membersById.get(birthday.member_id);
    if (!member || member.status !== 'ativo') continue;
    if (birthday.birth_month < 1 || birthday.birth_month > 12
      || birthday.birth_day < 1 || birthday.birth_day > 31) continue;
    let best: BirthdayPerson | null = null;
    for (const year of [today.getFullYear(), today.getFullYear() + 1]) {
      const observed = observedBirthday(
        birthday.birth_day, birthday.birth_month, year,
      );
      const at = new Date(year, observed.month - 1, observed.day).getTime();
      const daysUntil = Math.round((at - startToday) / DAY);
      if (daysUntil >= 0 && (!best || daysUntil < best.daysUntil)) {
        best = {
          name: member.display_name?.trim() || member.full_name,
          day: observed.day,
          month: observed.month,
          daysUntil,
        };
      }
    }
    if (best) people.push(best);
  }
  return people.sort((a, b) => a.daysUntil - b.daysUntil
    || a.name.localeCompare(b.name, 'pt-BR'));
}

function birthdayNames(people: BirthdayPerson[]): string {
  const shown = people.slice(0, 3).map((person) => {
    const day = String(person.day).padStart(2, '0');
    const month = String(person.month).padStart(2, '0');
    return `${person.name} (${day}/${month})`;
  });
  const rest = people.length - shown.length;
  return rest > 0 ? `${shown.join(', ')} e mais ${rest}` : shown.join(', ');
}

function tipBirthdayToday(ctx: Ctx): MascotTip | null {
  const people = birthdayPeople(ctx).filter((p) => p.daysUntil === 0);
  if (!people.length) return null;
  return {
    id: 'aniversario-hoje',
    actionable: true,
    count: people.length,
    importance: 'importante',
    title: people.length === 1
      ? `Aniversário hoje: ${people[0].name}`
      : `${people.length} aniversários hoje`,
    detail: `${birthdayNames(people)}. Só dia e mês, como no calendário.`,
    href: ctx.has('calendar.view')
      ? '/inicio?aba=calendario'
      : '/equipe?aba=membros',
    actionLabel: 'Abrir calendário',
  };
}

function tipBirthdayWeek(ctx: Ctx): MascotTip | null {
  const people = birthdayPeople(ctx)
    .filter((p) => p.daysUntil >= 1 && p.daysUntil <= 7);
  if (!people.length) return null;
  const next = people[0];
  return {
    id: 'aniversario-semana',
    actionable: false,
    count: people.length,
    importance: 'normal',
    title: `${people.length} ${plural(people.length, 'aniversário', 'aniversários')} nos próximos 7 dias`,
    detail: `O próximo: ${next.name}, ${next.daysUntil === 1 ? 'amanhã' : `em ${next.daysUntil} dias`}. ${birthdayNames(people)}.`,
    href: ctx.has('calendar.view')
      ? '/inicio?aba=calendario'
      : '/equipe?aba=membros',
    actionLabel: 'Abrir calendário',
  };
}

function tipAiMemories(ctx: Ctx): MascotTip | null {
  if (!ctx.has('ai.approve_memories') || !ctx.loaded.has('ai_memories')) {
    return null;
  }
  const pending = ctx.data.ai_memories.filter(
    (m) => m.status === 'pendente',
  ).length;
  if (!pending) return null;
  return {
    id: 'cali-memorias-pendentes',
    actionable: true,
    count: pending,
    importance: 'normal',
    title: `${pending} ${plural(pending, 'memória do CalangoGPT aguardando', 'memórias do CalangoGPT aguardando')} aprovação`,
    detail: 'Nada vira memória permanente sem revisão humana.',
    href: '/cali?aba=memoria',
    actionLabel: 'Abrir Memória',
  };
}

function tipAiDrafts(ctx: Ctx): MascotTip | null {
  if (!ctx.has('ai.use') || !ctx.loaded.has('ai_drafts')) return null;
  const mine = ctx.data.ai_drafts.filter(
    (d) => d.owner_id === ctx.user.id && d.status !== 'descartado',
  );
  if (!mine.length) return null;
  return {
    id: 'cali-meus-rascunhos',
    actionable: true,
    count: mine.length,
    importance: 'normal',
    title: `${mine.length} ${plural(mine.length, 'rascunho seu', 'rascunhos seus')} do CalangoGPT para revisar`,
    detail: `Ex.: “${mine[0].title}”. Rascunho não é documento oficial.`,
    href: '/cali?aba=rascunhos',
    actionLabel: 'Abrir Rascunhos',
  };
}

function tipReports(ctx: Ctx): MascotTip | null {
  if (!ctx.has('reports.view') || !ctx.has('projects.view')) return null;
  const total = ctx.data.tasks.length;
  if (!total) return null;
  const done = ctx.data.tasks.filter((t) => t.status === 'concluido').length;
  const overdue = ctx.data.tasks.filter(
    (t) => isTaskOverdue(t, ctx.now),
  ).length;
  return {
    id: 'relatorios-tarefas',
    actionable: overdue > 0,
    count: overdue,
    importance: overdue > 0 ? 'importante' : 'normal',
    title: `${done}/${total} atividades concluídas na equipe`,
    detail: overdue
      ? `${overdue} ${plural(overdue, 'aberta', 'abertas')} em atraso.`
      : 'Nenhuma atividade aberta em atraso.',
    href: '/administracao?aba=relatorios',
    actionLabel: 'Abrir Relatórios',
  };
}

// ---------------------------------------------------------------------------
// Mapa tela -> dicas. Hub/aba fora do mapa (ou aba restrita) cai nas
// dicas pessoais genéricas; tela mapeada sem registro devolve vazio e
// o painel mostra o fallback honesto daquela tela.
// ---------------------------------------------------------------------------

type TipBuilder = (ctx: Ctx) => MascotTip | null;

const PERSONAL_TIPS: TipBuilder[] = [
  tipMyOverdue, tipMyBlocked, tipMyReminders, tipMyDueSoon,
  tipMyProfileIncomplete,
  tipNextMilestone, tipCompetition, tipBirthdayToday,
  tipUnreadNotifications,
];

const SCREEN_TIPS: Record<string, TipBuilder[]> = {
  'inicio/dashboard': [
    tipMyOverdue, tipPendingRegistrations, tipNextMilestone,
    tipMyProfileIncomplete,
    tipCompetition, tipBirthdayToday, tipBirthdayWeek,
    tipLowStock, tipMyReminders, tipUnreadNotifications,
  ],
  'inicio/minhas-atividades': [
    tipMyOverdue, tipMyBlocked, tipMyDueSoon, tipMyReminders,
    tipMyWithdrawals,
  ],
  'inicio/calendario': [
    tipNextEvent, tipBirthdayToday, tipBirthdayWeek, tipNextMilestone,
    tipCompetition, tipMyDueSoon,
  ],
  'inicio/comunicados': [tipLatestAnnouncement, tipUnreadNotifications],
  'inicio/lembretes': [tipMyReminders, tipNextMilestone],
  'projetos/projetos': [
    tipMyOverdue, tipMyBlocked, tipTeamBlocked, tipSchedule, tipNextMilestone,
  ],
  'cali/conversa': PERSONAL_TIPS,
  'cali/memoria': [tipAiMemories, tipMyOverdue],
  'cali/rascunhos': [tipAiDrafts, tipMyOverdue],
  'cali/base-indexada': [tipKnowledge, tipMyOverdue],
  'cali/controle': [tipAiMemories, tipPendingRegistrations],
  'ideias/ideias': [tipIdeasWaiting, tipMyIdeas],
  'prototipos/prototipos': [tipPrototype, tipSeason, tipNextMilestone],
  'subsistemas/subsistemas': [
    tipMySubsystem, tipSubsystemsWithoutLeader, tipTeamBlocked,
  ],
  'engenharia/modelo-cad': [tipCadUnnamed, tipCadDocuments, tipDocuments],
  'engenharia/documentacao': [tipDocuments, tipCadDocuments],
  'projetos/mapa-dependencias': [tipTeamBlocked, tipNextMilestone],
  'engenharia/testes': [tipQuality, tipNextMilestone],
  'engenharia/conhecimento': [tipKnowledge, tipDocuments],
  'oficina-estoque/oficina': [tipTools, tipLowStock, tipNextEvent],
  'oficina-estoque/ferramentas': [tipTools, tipLowStock],
  'oficina-estoque/estoque': [tipLowStock, tipMyWithdrawals, tipPurchasesAwaiting],
  'financeiro/financeiro': [
    tipFinanceOverdue, tipPurchasesAwaiting, tipMyPurchases, tipMyOverdue,
  ],
  'financeiro/compras': [
    tipPurchasesAwaiting, tipMyPurchases, tipLowStock,
  ],
  'financeiro/patrocinios': [tipFinanceOverdue],
  'patrocinios/patrocinios': [tipSponsors],
  'equipe/membros': [
    tipMyProfileIncomplete, tipDataRequests, tipBirthdayToday,
    tipBirthdayWeek, tipMembers, tipPendingRegistrations,
  ],
  'equipe/pilotos': [tipDrivers, tipCompetition],
  'equipe/processos-seletivos': [tipRecruitment, tipMembers],
  'competicoes/competicoes': [tipCompetition, tipNextMilestone, tipMyReminders],
  'administracao/relatorios': [tipReports, tipLowStock],
  'administracao/configuracoes': PERSONAL_TIPS,
  'administracao/administracao': [
    tipPendingRegistrations, tipDataRequests, tipMembers,
  ],
  'administracao/status': [tipPendingRegistrations, tipAiMemories],
  'regulamento/regulamento': [tipRegulation, tipCompetition],
  'naab/naab': PERSONAL_TIPS,
  // Documentos e assinaturas fora por desenho (0073): só dicas
  // pessoais genéricas, nenhuma dica nasce de documento ou pendência.
  'documentos-assinaturas/para-assinar': PERSONAL_TIPS,
  'documentos-assinaturas/meus-documentos': PERSONAL_TIPS,
  'documentos-assinaturas/coletas': PERSONAL_TIPS,
  'documentos-assinaturas/modelos': PERSONAL_TIPS,
  // Formulários e pesquisas fora por desenho (0085): só dicas
  // pessoais genéricas, nenhuma dica nasce de resposta ou pendência.
  'formularios-pesquisas/para-responder': PERSONAL_TIPS,
  'formularios-pesquisas/meus-formularios': PERSONAL_TIPS,
  'formularios-pesquisas/modelos': PERSONAL_TIPS,
};

/**
 * Coleções preguiçosas que alimentam dicas de cada tela. Sem carregar,
 * a tela não afirma vazio: dataState 'parcial'.
 */
const SCREEN_LAZY_COLLECTIONS: Record<string, Collection[]> = {
  'oficina-estoque/oficina': ['tools'],
  'oficina-estoque/ferramentas': ['tools'],
  'patrocinios/patrocinios': ['sponsors'],
  'equipe/pilotos': ['driver_records'],
  'equipe/processos-seletivos': ['recruitment_processes'],
  'cali/memoria': ['ai_memories'],
  'cali/rascunhos': ['ai_drafts'],
  'administracao/status': ['ai_memories'],
};

/** Telas com dica declarada (G6): conferido contra
 *  lib/cali-cobertura.ts na CI. Aba nova sem entrada aqui e sem
 *  declaração fora por desenho quebra a CI, em vez de cair calada
 *  nas dicas pessoais. */
export const SCREEN_TIP_SCREENS: string[] = Object.keys(SCREEN_TIPS);
export const PERSONAL_TIP_SCREENS: string[] = Object.entries(SCREEN_TIPS)
  .filter(([, builders]) => builders === PERSONAL_TIPS)
  .map(([screen]) => screen);

export function mascoteTips(input: MascotInput): MascotScreenTips {
  const ctx: Ctx = {
    data: input.data,
    user: input.user,
    has: input.has,
    now: input.now ?? Date.now(),
    pendingCount: input.pendingRegistrationsCount ?? 0,
    loaded: new Set(input.loadedCollections ?? []),
  };
  // Contexto de tela único (lib/contexto-tela.ts): aba restrita/oculta
  // cai nas dicas pessoais, sem ler nem anunciar dado do módulo que a
  // pessoa não pode abrir.
  const screen = screenContext({
    pathname: input.pathname, aba: input.aba, has: input.has,
  });
  const screenKey = screen.permitted && screen.hubSlug && screen.tabSlug
    ? `${screen.hubSlug}/${screen.tabSlug}`
    : null;
  const builders = (screenKey && SCREEN_TIPS[screenKey]) || PERSONAL_TIPS;
  const seen = new Set<string>();
  const tips: MascotTip[] = [];
  for (const build of builders) {
    const tip = build(ctx);
    if (!tip || seen.has(tip.id)) continue;
    if (tip.dedupeKey && seen.has(`dedupe:${tip.dedupeKey}`)) continue;
    seen.add(tip.id);
    if (tip.dedupeKey) seen.add(`dedupe:${tip.dedupeKey}`);
    tips.push(tip);
  }
  // Importantes primeiro, ordem dos construtores preservada no empate.
  // Sem corte aqui: o painel corta depois de frequência e dispensas e
  // declara o total real quando houver mais.
  const ordered = tips
    .map((tip, index) => ({ tip, index }))
    .sort((a, b) => Number(b.tip.importance === 'importante')
      - Number(a.tip.importance === 'importante') || a.index - b.index)
    .map(({ tip }) => tip);

  const lazyMissing = screenKey
    ? (SCREEN_LAZY_COLLECTIONS[screenKey] ?? [])
      .some((collection) => !ctx.loaded.has(collection))
    : false;
  const dataState: MascotDataState = input.loading
    ? 'carregando'
    : input.loadError
      ? 'erro'
      : lazyMissing
        ? 'parcial'
        : 'pronto';
  const emptyText = dataState === 'carregando'
    ? `Ainda carregando os registros de ${screen.screenLabel}. Sem afirmar o que há pendente.`
    : dataState === 'erro'
      ? `Não consegui ler todos os registros de ${screen.screenLabel} agora. Confira a própria tela antes de concluir que está tudo certo.`
      : dataState === 'parcial'
        ? `Parte dos registros de ${screen.screenLabel} ainda não foi carregada nesta sessão. Sem afirmar o que há pendente.`
        : `Nada pendente em ${screen.screenLabel} para o seu acesso.`;
  return {
    screenLabel: screen.screenLabel,
    tips: ordered,
    totalTips: ordered.length,
    dataState,
    emptyText,
  };
}

// ---------------------------------------------------------------------------
// Briefing nascendo das dicas (onda C): resumo do dia montado só das
// dicas acionáveis já filtradas por permissão, frequência e dispensas.
// Nenhum fato novo entra: contagem e títulos são os das próprias dicas,
// e estado de leitura parcial é declarado em vez de virar "tudo certo".
// ---------------------------------------------------------------------------

export interface TipsBriefing {
  /** Dicas acionáveis consideradas (informativas ficam fora). */
  actionableCount: number;
  importantCount: number;
  /** Frase curta para o topo do modo Dicas. */
  headline: string;
  /** Markdown para a resposta local "Resumo do dia" no Perguntar. */
  markdown: string;
}

export function briefingFromTips(
  tips: readonly MascotTip[],
  options: { screenLabel: string; dataState?: MascotDataState },
): TipsBriefing {
  const actionable = tips.filter((tip) => tip.actionable);
  const important = actionable.filter((tip) => tip.importance === 'importante');
  const partial = options.dataState && options.dataState !== 'pronto';
  if (actionable.length === 0) {
    const headline = partial
      ? 'Resumo do dia incompleto: parte dos registros ainda não foi lida.'
      : `Resumo do dia: nada acionável em ${options.screenLabel} para o seu acesso.`;
    return {
      actionableCount: 0,
      importantCount: 0,
      headline,
      markdown: `### Resumo do dia\n\n${headline}`,
    };
  }
  const headline = `Resumo do dia: ${actionable.length} ${actionable.length === 1 ? 'dica acionável' : 'dicas acionáveis'}`
    + (important.length > 0
      ? `, ${important.length} ${important.length === 1 ? 'importante' : 'importantes'}`
      : '')
    + ` em ${options.screenLabel}.`;
  const lines = actionable.map((tip) =>
    `- **${tip.title}** ${tip.detail}`);
  const markdown = [
    '### Resumo do dia',
    '',
    headline,
    '',
    ...lines,
    ...(partial
      ? ['', '> Parte dos registros ainda não foi lida nesta sessão: o resumo pode estar incompleto.']
      : []),
    '',
    '_Montado das dicas acionáveis desta tela, só dos registros que você pode abrir._',
  ].join('\n');
  return {
    actionableCount: actionable.length,
    importantCount: important.length,
    headline,
    markdown,
  };
}

// ---------------------------------------------------------------------------
// "Perguntar sobre esta dica": catálogo fixo por id de dica. A pergunta
// NUNCA usa título ou detalhe da dica, porque eles carregam nome de
// tarefa, item e pessoa e iriam para histórico, log e provedor.
// ---------------------------------------------------------------------------

export const TIP_QUESTIONS: Record<string, string> = {
  'minha-ficha-incompleta': 'Como completo a minha ficha de membro?',
  'minhas-atrasadas': 'Quais atividades minhas estão em atraso e qual é a mais antiga?',
  'minhas-bloqueadas': 'Quais atividades minhas estão bloqueadas e o que falta para destravar?',
  'meus-prazos-semana': 'Quais são os meus prazos nos próximos 7 dias?',
  'proximo-marco': 'Qual é o próximo marco ou competição e o que falta até lá?',
  'estoque-minimo': 'Quais itens estão no estoque mínimo ou abaixo dele?',
  'cadastros-pendentes': 'Quantos cadastros aguardam aprovação?',
  'notificacoes-nao-lidas': 'Quantas notificações não lidas eu tenho?',
  'meus-lembretes-vencidos': 'Quais lembretes meus estão vencidos?',
  'meus-lembretes-semana': 'Quais lembretes meus vencem nos próximos 7 dias?',
  'proximo-evento': 'Qual é o próximo evento do calendário?',
  'comunicado-recente': 'Qual é o comunicado mais recente?',
  'gargalos-equipe': 'Quais atividades da equipe estão bloqueadas?',
  'ric-espera': 'Quais ideias do RIC aguardam adoção?',
  'ric-minhas': 'Quais ideias minhas estão em andamento no RIC?',
  'prototipo-recente': 'Qual é o protótipo mais recente e como ele está?',
  'meu-subsistema': 'Como está o meu subsistema em prazos e bloqueios?',
  'subsistemas-sem-lider': 'Quais subsistemas estão sem líder?',
  'documentacao-recente': 'Qual é o documento técnico mais recente?',
  'cad-documentos': 'Quais documentos de modelo CAD existem?',
  'qualidade-pendente': 'Quais pendências de testes e validações existem?',
  'conhecimento-meus-rascunhos': 'Quais artigos meus ainda não foram publicados?',
  'conhecimento-recente': 'Qual é o artigo de conhecimento atualizado por último?',
  'ferramentas-manutencao': 'Quais ferramentas estão em manutenção ou indisponíveis?',
  'ferramentas-comigo': 'Quais ferramentas estão sob minha responsabilidade?',
  'minhas-retiradas': 'O que eu retirei do estoque recentemente e ainda não devolvi?',
  'compras-aprovacao': 'Quais compras aguardam decisão?',
  'minhas-compras': 'Como estão as minhas solicitações de compra em aberto?',
  'financeiro-previstos-vencidos': 'Quantos lançamentos previstos estão vencidos?',
  'patrocinios-funil': 'Quais patrocinadores estão em negociação?',
  'membros-sem-subsistema': 'Quais membros ativos estão sem subsistema?',
  'equipe-ativa': 'Quantos membros ativos a equipe tem?',
  'solicitacoes-dados': 'Quantas solicitações de dados de membro estão em aberto?',
  'pilotos-habilitacao': 'Quantas habilitações de pilotos vencem em até 60 dias?',
  'candidatos-triagem': 'Quantos candidatos aguardam triagem?',
  'seletivo-fechando': 'Qual processo seletivo está fechando?',
  'proxima-competicao': 'Qual é a próxima competição e o que falta até lá?',
  'aniversario-hoje': 'Quem faz aniversário hoje?',
  'aniversario-semana': 'Quem faz aniversário nos próximos 7 dias?',
  'cali-memorias-pendentes': 'Quantas memórias do CalangoGPT aguardam aprovação?',
  'cali-meus-rascunhos': 'Quais rascunhos meus do CalangoGPT posso revisar?',
  'relatorios-tarefas': 'Como está o andamento das atividades da equipe?',
  'regulamento-versao': 'Qual é a versão do regulamento e os tópicos por subsistema?',
  'temporada-pendente': 'Qual é a temporada atual, a próxima e as datas pendentes?',
  'cronograma-risco': 'Como está o cronograma C1 a C5, com marcos atrasados, linha de base e WIP?',
  'cad-sem-nome': 'Quantas peças associadas do CAD estão nomeadas, genéricas e sem nome?',
};

export function questionForTip(tipId: string): string {
  return TIP_QUESTIONS[tipId]
    ?? 'Quais são as minhas pendências mais importantes agora?';
}
