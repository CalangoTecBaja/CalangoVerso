import { calendarDaysUntil, isTaskBlocked, nextMilestone } from './dashboard';
import type { MascotFrequency } from './mascote-prefs';
import { fmtDate } from './format';
import { findHubByPathname, resolveHubTab } from './nav';
import { effectiveRicStatus } from './ric';
import { isTaskOverdue, subsystemProgress } from './schedule';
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

/** Número do selo no botão: o que a frequência escolhida deixa passar. */
export function mascotBadgeCount(
  tips: MascotTip[],
  frequency: MascotFrequency,
): number {
  return filterTipsByFrequency(tips, frequency).length;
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
   *  Só entra em dica de quem tem admin.access. */
  pendingRegistrationsCount?: number;
  /** Coleções preguiçosas já carregadas (store.loadedCollections). */
  loadedCollections?: readonly Collection[];
}

export interface MascotScreenTips {
  /** Rótulo da tela atual (hub › aba), p/ o cabeçalho do painel. */
  screenLabel: string;
  /** 0–3 dicas reais, importantes primeiro. */
  tips: MascotTip[];
  /** Fallback honesto quando não há dica: nada inventado. */
  emptyText: string;
}

const DAY = 24 * 60 * 60 * 1000;
const MAX_TIPS = 3;

interface Ctx {
  data: HubData;
  user: Member;
  has: (permission: Permission) => boolean;
  now: number;
  pendingCount: number;
  loaded: ReadonlySet<Collection>;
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
    importance: 'importante',
    title: `Você tem ${overdue.length} ${plural(overdue.length, 'atividade atrasada', 'atividades atrasadas')}`,
    detail: `A mais antiga: “${first.title}” (prazo ${fmtDate(first.due_at)}).`,
    href: myTasksHref(ctx),
    actionLabel: 'Ver minhas atividades',
  };
}

function tipMyBlocked(ctx: Ctx): MascotTip | null {
  if (!ctx.has('projects.view')) return null;
  const blocked = myOpenTasks(ctx).filter(
    (t) => !isTaskOverdue(t, ctx.now) && isTaskBlocked(t, ctx.data.tasks),
  );
  if (!blocked.length) return null;
  return {
    id: 'minhas-bloqueadas',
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
    importance: days <= 2 ? 'importante' : 'normal',
    title: `${soon.length} ${plural(soon.length, 'prazo seu', 'prazos seus')} nos próximos 7 dias`,
    detail: `O mais próximo: “${first.title}” — ${days === 0 ? 'hoje' : `em ${days} ${plural(days, 'dia', 'dias')}`} (${fmtDate(first.due_at)}).`,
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
    importance: zeroed > 0 ? 'importante' : 'normal',
    title: `${low.length} ${plural(low.length, 'item', 'itens')} no/abaixo do mínimo${zeroed ? ` (${zeroed} zerado${zeroed === 1 ? '' : 's'})` : ''}`,
    detail: `Ex.: ${first.name} — ${first.quantity}/${first.min_quantity} ${first.unit} em ${first.location}.`,
    href: '/oficina-e-estoque?aba=estoque',
    actionLabel: 'Abrir estoque',
  };
}

function tipPendingRegistrations(ctx: Ctx): MascotTip | null {
  if (!ctx.has('admin.access') || ctx.pendingCount <= 0) return null;
  return {
    id: 'cadastros-pendentes',
    importance: 'importante',
    title: `${ctx.pendingCount} ${plural(ctx.pendingCount, 'cadastro aguardando', 'cadastros aguardando')} aprovação`,
    detail: 'O perfil de membro só nasce após a aprovação, já com cargo e subsistema.',
    href: '/administracao?aba=administracao',
    actionLabel: 'Abrir Administração',
  };
}

function tipUnreadNotifications(ctx: Ctx): MascotTip | null {
  if (!ctx.has('dashboard.view')) return null;
  const unread = ctx.data.notifications.filter((n) => !n.is_read).length;
  if (!unread) return null;
  return {
    id: 'notificacoes-nao-lidas',
    importance: 'normal',
    title: `${unread} ${plural(unread, 'notificação não lida', 'notificações não lidas')}`,
    detail: 'Estão no sino do cabeçalho, com atalho para a origem de cada uma.',
    href: '/inicio?aba=dashboard',
    actionLabel: 'Ir ao Dashboard',
  };
}

function tipMyReminders(ctx: Ctx): MascotTip | null {
  if (!ctx.has('dashboard.view')) return null;
  const mine = ctx.data.reminders.filter(
    (r) => !r.is_done && r.assignee_id === ctx.user.id,
  );
  const overdue = mine
    .filter((r) => time(r.due_at) < ctx.now)
    .sort((a, b) => a.due_at.localeCompare(b.due_at));
  if (overdue.length) {
    return {
      id: 'meus-lembretes-vencidos',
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
    .filter((e) => time(e.starts_at) >= ctx.now - DAY)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  if (!upcoming.length) return null;
  const next = upcoming[0];
  const inWeek = upcoming.filter(
    (e) => time(e.starts_at) <= ctx.now + 7 * DAY,
  ).length;
  const days = calendarDaysUntil(next.starts_at, ctx.now);
  return {
    id: 'proximo-evento',
    importance: days <= 1 ? 'importante' : 'normal',
    title: `Próximo evento: ${next.title}`,
    detail: `${days === 0 ? 'Hoje' : `Em ${days} ${plural(days, 'dia', 'dias')}`} (${fmtDate(next.starts_at)})${next.location ? ` · ${next.location}` : ''}${inWeek > 1 ? ` · ${inWeek} eventos nos próximos 7 dias` : ''}.`,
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
    importance: 'normal',
    title: first.is_pinned ? `Comunicado fixado: ${first.title}` : `Comunicado recente: ${first.title}`,
    detail: `${first.category} · ${fmtDate(first.created_at)}${recent.length > 1 ? ` · ${recent.length} comunicados fixados/recentes` : ''}.`,
    href: '/inicio?aba=comunicados',
    actionLabel: 'Abrir comunicados',
  };
}

function tipTeamBlocked(ctx: Ctx): MascotTip | null {
  if (!ctx.has('projects.view')) return null;
  const blocked = ctx.data.tasks.filter(
    (t) => isTaskBlocked(t, ctx.data.tasks),
  );
  if (!blocked.length) return null;
  const overdue = blocked.filter((t) => isTaskOverdue(t, ctx.now)).length;
  return {
    id: 'gargalos-equipe',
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
  if (!waiting.length && !old.length) return null;
  const parts: string[] = [];
  if (waiting.length) {
    parts.push(`${waiting.length} em espera aguardando adoção`);
  }
  if (old.length) parts.push(`${old.length} há 30 dias ou mais (velha)`);
  return {
    id: 'ric-espera',
    importance: old.length > 0 ? 'importante' : 'normal',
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
  let detail = `Mais recente: ${latest.name} — ${latest.status}`;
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
  if (first.blocked) parts.push(`${first.blocked} bloqueada(s)`);
  return {
    id: 'meu-subsistema',
    importance: first.overdue > 0 ? 'importante' : 'normal',
    title: `${first.subsystem.name} pede atenção`,
    detail: `${parts.join(' · ')} de ${first.total} ${plural(first.total, 'atividade', 'atividades')} do subsistema.`,
    href: `/subsistemas/${first.subsystem.id}`,
    actionLabel: 'Abrir subsistema',
  };
}

function tipSubsystemsWithoutLeader(ctx: Ctx): MascotTip | null {
  if (!ctx.has('subsystems.view')) return null;
  const without = ctx.data.subsystems.filter(
    (s) => s.is_active && !s.leader_id,
  );
  if (!without.length) return null;
  return {
    id: 'subsistemas-sem-lider',
    importance: 'normal',
    title: `${without.length} ${plural(without.length, 'subsistema ativo sem líder', 'subsistemas ativos sem líder')} registrado`,
    detail: `Ex.: ${without[0].name}. A liderança é definida em Subsistemas.`,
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
    importance: 'normal',
    title: `${cad.length} ${plural(cad.length, 'documento de modelo/CAD', 'documentos de modelo/CAD')} registrado(s)`,
    detail: `Mais recente: ${latest.title} (versão ${latest.version}, ${fmtDate(latest.created_at)}).`,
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
    parts.push(`${openNc.length} não conformidade(s) aberta(s)${severe ? `, ${severe} de severidade alta/crítica` : ''}`);
  }
  if (pending.length) parts.push(`${pending.length} validação(ões) pendente(s)`);
  return {
    id: 'qualidade-pendente',
    importance: severe > 0 ? 'importante' : 'normal',
    title: 'Pendências de testes e qualidade',
    detail: `${parts.join(' · ')}.`,
    href: '/engenharia?aba=testes',
    actionLabel: 'Abrir Testes e qualidade',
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
      importance: 'normal',
      title: `${myDrafts.length} ${plural(myDrafts.length, 'artigo seu', 'artigos seus')} ainda não publicado(s)`,
      detail: `Ex.: “${myDrafts[0].title}” (${myDrafts[0].category}).`,
      href: '/engenharia?aba=conhecimento',
      actionLabel: 'Abrir Base de conhecimento',
    };
  }
  const published = ctx.data.knowledge_articles.filter((a) => a.is_published);
  if (!published.length) return null;
  const latest = [...published].sort(
    (a, b) => b.updated_at.localeCompare(a.updated_at),
  )[0];
  return {
    id: 'conhecimento-recente',
    importance: 'normal',
    title: `${published.length} ${plural(published.length, 'artigo publicado', 'artigos publicados')} na Base de conhecimento`,
    detail: `Atualizado por último: “${latest.title}” (${fmtDate(latest.updated_at)}).`,
    href: '/engenharia?aba=conhecimento',
    actionLabel: 'Abrir Base de conhecimento',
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
      importance: 'normal',
      title: `${maintenance.length} ${plural(maintenance.length, 'ferramenta', 'ferramentas')} em manutenção/indisponível`,
      detail: `Ex.: ${maintenance[0].name} em ${maintenance[0].location}${mine.length ? ` · ${mine.length} em uso com você` : ''}.`,
      href: '/oficina-e-estoque?aba=ferramentas',
      actionLabel: 'Abrir Ferramentas',
    };
  }
  if (mine.length) {
    return {
      id: 'ferramentas-comigo',
      importance: 'normal',
      title: `${mine.length} ${plural(mine.length, 'ferramenta em uso', 'ferramentas em uso')} sob sua responsabilidade`,
      detail: `Ex.: ${mine[0].name} (${mine[0].location}).`,
      href: '/oficina-e-estoque?aba=ferramentas',
      actionLabel: 'Abrir Ferramentas',
    };
  }
  return null;
}

function tipMyWithdrawals(ctx: Ctx): MascotTip | null {
  if (!ctx.has('inventory.view')) return null;
  const recent = ctx.data.inventory_transactions.filter(
    (t) => t.type === 'retirada' && t.performed_by === ctx.user.id
      && time(t.created_at) >= ctx.now - 7 * DAY,
  );
  if (!recent.length) return null;
  const itemName = ctx.data.inventory_items.find(
    (i) => i.id === recent[0].item_id,
  )?.name;
  return {
    id: 'minhas-retiradas',
    importance: 'normal',
    title: `${recent.length} ${plural(recent.length, 'retirada sua', 'retiradas suas')} de estoque nos últimos 7 dias`,
    detail: itemName
      ? `A mais recente: ${itemName}. Devolução é registrada na mesma aba.`
      : 'Devolução é registrada na mesma aba do Estoque.',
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
    importance: 'importante',
    title: `${overdue.length} ${plural(overdue.length, 'lançamento previsto vencido', 'lançamentos previstos vencidos')}`,
    detail: despesas
      ? `${despesas} de despesa. Valores e detalhes ficam na aba Financeiro.`
      : 'Valores e detalhes ficam na aba Financeiro.',
    href: '/financeiro?aba=financeiro',
    actionLabel: 'Abrir Financeiro',
  };
}

function tipSponsors(ctx: Ctx): MascotTip | null {
  if (!ctx.has('sponsors.view') || !ctx.loaded.has('sponsors')) return null;
  const negotiating = ctx.data.sponsors.filter(
    (s) => s.stage === 'negociacao' || s.stage === 'proposta',
  );
  if (!negotiating.length) return null;
  return {
    id: 'patrocinios-funil',
    importance: 'normal',
    title: `${negotiating.length} ${plural(negotiating.length, 'patrocinador', 'patrocinadores')} em proposta/negociação`,
    detail: `Ex.: ${negotiating[0].name}${negotiating[0].segment ? ` (${negotiating[0].segment})` : ''}.`,
    href: '/financeiro?aba=patrocinios',
    actionLabel: 'Abrir Patrocínios',
  };
}

function tipMembers(ctx: Ctx): MascotTip | null {
  if (!ctx.has('members.view_directory')) return null;
  const active = ctx.data.members.filter((m) => m.status === 'ativo');
  const withoutSubsystem = active.filter((m) => !m.subsystem_ids.length);
  if (withoutSubsystem.length && ctx.has('members.manage')) {
    return {
      id: 'membros-sem-subsistema',
      importance: 'normal',
      title: `${withoutSubsystem.length} ${plural(withoutSubsystem.length, 'membro ativo', 'membros ativos')} sem subsistema`,
      detail: 'Cargo e subsistema são atribuídos no diretório da equipe.',
      href: '/equipe?aba=membros',
      actionLabel: 'Abrir Membros',
    };
  }
  if (!active.length) return null;
  return {
    id: 'equipe-ativa',
    importance: 'normal',
    title: `${active.length} ${plural(active.length, 'membro ativo', 'membros ativos')} na equipe`,
    detail: 'Diretório, cargos e subsistemas estão em Equipe › Membros.',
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
    importance: 'importante',
    title: `${open} ${plural(open, 'solicitação', 'solicitações')} de dados de membro em aberto`,
    detail: 'Atualização/correção/exclusão pedida pelo próprio membro.',
    href: '/equipe?aba=membros',
    actionLabel: 'Abrir Membros',
  };
}

function tipDrivers(ctx: Ctx): MascotTip | null {
  // Só contagem de habilitação a vencer: nome, categoria e aptidão
  // médica ficam na aba restrita de Pilotos.
  if (!ctx.has('drivers.view') || !ctx.loaded.has('driver_records')) return null;
  const expiring = ctx.data.driver_records.filter((d) => {
    const at = time(d.license_expires_at);
    return !Number.isNaN(at) && at <= ctx.now + 60 * DAY;
  });
  if (!expiring.length) return null;
  const expired = expiring.filter(
    (d) => time(d.license_expires_at) < ctx.now,
  ).length;
  return {
    id: 'pilotos-habilitacao',
    importance: expired > 0 ? 'importante' : 'normal',
    title: `${expiring.length} ${plural(expiring.length, 'habilitação de piloto', 'habilitações de pilotos')} vencendo em até 60 dias`,
    detail: expired
      ? `${expired} já vencida(s). Detalhes ficam na aba Pilotos.`
      : 'Detalhes ficam na aba Pilotos.',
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
      importance: 'normal',
      title: `${waiting} ${plural(waiting, 'candidato aguardando', 'candidatos aguardando')} triagem`,
      detail: 'Candidatos inscritos ainda na primeira etapa do seletivo.',
      href: '/equipe?aba=processos-seletivos',
      actionLabel: 'Abrir Processos seletivos',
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
    importance: 'normal',
    title: `Seletivo fechando: ${closing[0].name}`,
    detail: `Inscrições até ${fmtDate(closing[0].closes_at)}.`,
    href: '/equipe?aba=processos-seletivos',
    actionLabel: 'Abrir Processos seletivos',
  };
}

function tipCompetition(ctx: Ctx): MascotTip | null {
  if (!ctx.has('competitions.view')) return null;
  const upcoming = ctx.data.competitions
    .filter((c) => time(c.starts_at) >= ctx.now - DAY)
    .sort((a, b) => (a.starts_at ?? '').localeCompare(b.starts_at ?? ''));
  if (!upcoming.length) return null;
  const next = upcoming[0];
  const days = calendarDaysUntil(next.starts_at as string, ctx.now);
  return {
    id: 'proxima-competicao',
    importance: days <= 14 ? 'importante' : 'normal',
    title: `Próxima competição: ${next.name}`,
    detail: `${days === 0 ? 'Começa hoje' : `Em ${days} ${plural(days, 'dia', 'dias')}`} (${fmtDate(next.starts_at)})${next.location ? ` · ${next.location}` : ''} · ${next.status}.`,
    href: '/competicoes',
    actionLabel: 'Abrir Competições',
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
    importance: 'normal',
    title: `${mine.length} ${plural(mine.length, 'rascunho seu', 'rascunhos seus')} do CalangoGPT para revisar`,
    detail: `Ex.: “${mine[0].title}”. Rascunho não é documento oficial.`,
    href: '/cali?aba=rascunhos',
    actionLabel: 'Abrir Rascunhos e briefings',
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
    importance: overdue > 0 ? 'importante' : 'normal',
    title: `${done}/${total} atividades concluídas na equipe`,
    detail: overdue
      ? `${overdue} aberta(s) em atraso. Exportações ficam em Relatórios.`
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
  tipNextMilestone, tipUnreadNotifications,
];

const SCREEN_TIPS: Record<string, TipBuilder[]> = {
  'inicio/dashboard': [
    tipMyOverdue, tipPendingRegistrations, tipNextMilestone,
    tipLowStock, tipMyReminders, tipUnreadNotifications,
  ],
  'inicio/minhas-atividades': [
    tipMyOverdue, tipMyBlocked, tipMyDueSoon, tipMyReminders,
    tipMyWithdrawals,
  ],
  'inicio/calendario': [tipNextEvent, tipNextMilestone, tipMyDueSoon],
  'inicio/comunicados': [tipLatestAnnouncement, tipUnreadNotifications],
  'inicio/lembretes': [tipMyReminders, tipNextMilestone],
  'projetos/projetos': [
    tipMyOverdue, tipMyBlocked, tipTeamBlocked, tipNextMilestone,
  ],
  'cali/conversa': PERSONAL_TIPS,
  'cali/memoria': [tipAiMemories, tipMyOverdue],
  'cali/rascunhos': [tipAiDrafts, tipMyOverdue],
  'cali/base-indexada': [tipKnowledge, tipMyOverdue],
  'cali/controle': [tipAiMemories, tipPendingRegistrations],
  'ideias/ideias': [tipIdeasWaiting, tipMyIdeas],
  'prototipos/prototipos': [tipPrototype, tipNextMilestone],
  'subsistemas/subsistemas': [
    tipMySubsystem, tipSubsystemsWithoutLeader, tipTeamBlocked,
  ],
  'engenharia/modelo-cad': [tipCadDocuments, tipDocuments],
  'engenharia/documentacao': [tipDocuments, tipCadDocuments],
  'engenharia/mapa-dependencias': [tipTeamBlocked, tipNextMilestone],
  'engenharia/testes': [tipQuality, tipNextMilestone],
  'engenharia/conhecimento': [tipKnowledge, tipDocuments],
  'oficina-estoque/oficina': [tipTools, tipLowStock, tipNextEvent],
  'oficina-estoque/ferramentas': [tipTools, tipLowStock],
  'oficina-estoque/estoque': [tipLowStock, tipMyWithdrawals, tipPurchasesAwaiting],
  'financeiro/financeiro': [
    tipFinanceOverdue, tipPurchasesAwaiting, tipMyPurchases,
  ],
  'financeiro/compras': [
    tipPurchasesAwaiting, tipMyPurchases, tipLowStock,
  ],
  'financeiro/patrocinios': [tipSponsors, tipFinanceOverdue],
  'equipe/membros': [tipDataRequests, tipMembers, tipPendingRegistrations],
  'equipe/pilotos': [tipDrivers, tipCompetition],
  'equipe/processos-seletivos': [tipRecruitment, tipMembers],
  'competicoes/competicoes': [tipCompetition, tipNextMilestone, tipMyReminders],
  'administracao/relatorios': [tipReports, tipLowStock],
  'administracao/configuracoes': PERSONAL_TIPS,
  'administracao/administracao': [
    tipPendingRegistrations, tipDataRequests, tipMembers,
  ],
  'administracao/status': [tipPendingRegistrations, tipAiMemories],
};

export function mascoteTips(input: MascotInput): MascotScreenTips {
  const ctx: Ctx = {
    data: input.data,
    user: input.user,
    has: input.has,
    now: input.now ?? Date.now(),
    pendingCount: input.pendingRegistrationsCount ?? 0,
    loaded: new Set(input.loadedCollections ?? []),
  };
  const hub = findHubByPathname(input.pathname);
  let screenLabel = 'Calangoverso';
  let builders = PERSONAL_TIPS;
  if (hub) {
    const resolution = resolveHubTab(hub.slug, input.aba, input.has);
    if (resolution?.state === 'ok') {
      const tab = resolution.active;
      screenLabel = hub.tabs.length > 1
        ? `${hub.label} › ${tab.label}`
        : hub.label;
      builders = SCREEN_TIPS[`${hub.slug}/${tab.slug}`] ?? PERSONAL_TIPS;
    } else {
      // Aba restrita/oculta/inválida: só dicas pessoais, sem ler nem
      // anunciar dado do módulo que a pessoa não pode abrir.
      screenLabel = hub.label;
    }
  }
  const seen = new Set<string>();
  const tips: MascotTip[] = [];
  for (const build of builders) {
    const tip = build(ctx);
    if (tip && !seen.has(tip.id)) {
      seen.add(tip.id);
      tips.push(tip);
    }
  }
  // Importantes primeiro, ordem dos construtores preservada no empate.
  const ordered = tips
    .map((tip, index) => ({ tip, index }))
    .sort((a, b) => Number(b.tip.importance === 'importante')
      - Number(a.tip.importance === 'importante') || a.index - b.index)
    .map(({ tip }) => tip)
    .slice(0, MAX_TIPS);
  return {
    screenLabel,
    tips: ordered,
    emptyText: `Nada pendente por aqui em ${screenLabel} para o seu acesso. `
      + 'Quando um registro pedir atenção, a dica aparece aqui.',
  };
}
