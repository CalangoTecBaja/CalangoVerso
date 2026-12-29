'use client';

import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowDown, ArrowUp, BellRing, Bookmark, Cake, CalendarDays, Check, Eye, EyeOff,
  Flag, History, LayoutDashboard, Megaphone, Pencil, Pin, Plus, Radar,
  RotateCcw, SlidersHorizontal, Star, Trash2, Trophy, Wallet, X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  agenda, applyView, availableWidgets, createView, deleteView,
  emptyDashboardState, financeSummary, greetingContext, indicators,
  isActiveViewModified, MAX_DASHBOARD_VIEWS, monthBirthdays, moveWidget, nextMilestone,
  parseDashboardState, prefsStorageKey, presetForRoles, radar, recentActivity,
  renameView, resolveInitialState, restorePreset, setDefaultView, toggleWidget,
  viewSummary, visibleWidgets, WIDGET_DESCRIPTIONS, WIDGET_LABELS,
  type DashboardInput, type DashboardPrefs, type DashboardState,
  type DashboardWidgetId, type Indicator,
} from '@/lib/dashboard';
import { readPref, writePref } from '@/lib/preferences';
import { pendingRegistrationsCount } from '@/lib/cadastros-pendentes';
import { fmtDate, fmtDateTime, fmtMoney } from '@/lib/format';
import { resolveLegacyHref } from '@/lib/nav';
import { canHierarquia as can } from '@/lib/hierarquia';
import { subsystemColor } from '@/lib/schedule';
import {
  ASSINATURAS_DEMO_KEY, dueSoonCount, normalizeCampaign,
  normalizeParticipant, type AssinaturasState,
} from '@/lib/assinaturas';
import { useHub } from '@/lib/store';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { Permission } from '@/lib/types';
import { DensityControl } from '../preferences';
import { btnGhost, btnPrimary, cardCls, chipCls, inputCls } from '../ui';
import { Pill, SubsystemDot } from './shared';
import { BlocoCarro } from './projetos-cronograma';

// Dashboard inteligente do Início (spec §§13–14 + P3 visões/densidade).
// Toda a derivação vive em lib/dashboard.ts (funções puras testadas em
// scripts/test-dashboard.mjs e scripts/test-personalizacao.mjs); aqui só
// apresentação + personalização. Widget sem permissão não existe na tela
// nem no painel — personalizar nunca concede acesso, só reordena/oculta o
// que a pessoa já pode ver, inclusive ao aplicar uma visão salva antiga.

const WIDGET_ICONS: Record<DashboardWidgetId, ReactNode> = {
  indicadores: <LayoutDashboard size={17} aria-hidden />,
  marco: <Flag size={17} aria-hidden />,
  radar: <Radar size={17} aria-hidden />,
  agenda: <CalendarDays size={17} aria-hidden />,
  atividade: <History size={17} aria-hidden />,
  financeiro: <Wallet size={17} aria-hidden />,
  aniversarios: <Cake size={17} aria-hidden />,
};

const AGENDA_KIND_LABELS: Record<string, string> = {
  evento: 'Evento', reuniao: 'Reunião', prazo: 'Prazo', marco: 'Marco',
  lembrete: 'Lembrete', competicao: 'Competição',
};

function WidgetShell({
  id, subtitle, href, hrefLabel, children,
}: {
  id: DashboardWidgetId; subtitle?: string; href?: string; hrefLabel?: string;
  children: ReactNode;
}) {
  const wide = id === 'indicadores' || id === 'marco' || id === 'radar';
  return (
    <section
      aria-label={WIDGET_LABELS[id]}
      className={`${cardCls} density-card ${wide ? 'lg:col-span-2' : ''}`}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-title text-xl text-neutral-900 dark:text-neutral-50">
            <span className="text-yellow-800 dark:text-calango">{WIDGET_ICONS[id]}</span>
            {WIDGET_LABELS[id]}
          </h2>
          {subtitle && (
            <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400">{subtitle}</p>
          )}
        </div>
        {href && (
          <Link href={href} className="inline-flex min-h-10 items-center text-xs font-bold text-yellow-800 hover:underline dark:text-calango">
            {hrefLabel ?? 'Abrir'}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="text-sm text-neutral-600 dark:text-neutral-400">{children}</p>;
}

function IndicatorCard({ indicator }: { indicator: Indicator }) {
  const toneCls = {
    neutral: 'text-neutral-900 dark:text-neutral-50',
    red: 'text-red-600 dark:text-red-400',
    yellow: 'text-yellow-700 dark:text-calango',
    green: 'text-emerald-700 dark:text-emerald-300',
  }[indicator.tone];
  return (
    <Link
      href={resolveLegacyHref(indicator.href)}
      className="density-indicator block min-w-0 rounded-lg border border-neutral-200 px-3 transition hover:border-calango-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:border-carbon-700 dark:hover:border-calango dark:focus-visible:ring-calango/50"
      aria-label={`${indicator.label}: ${indicator.value}${indicator.hint ? `. ${indicator.hint}` : ''}`}
    >
      <span className="block break-words text-[11px] font-bold uppercase leading-snug tracking-widest text-neutral-600 dark:text-neutral-400">
        {indicator.label}
      </span>
      <span className={`mt-0.5 block break-words font-display text-2xl font-bold leading-none tabular-nums sm:text-3xl ${toneCls}`}>
        {indicator.value}
      </span>
      {indicator.hint && (
        <span className="mt-1 block break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
          {indicator.hint}
        </span>
      )}
    </Link>
  );
}


// Indicador de assinaturas vencendo (0073, D5): só a contagem das
// pendências próprias vencendo em até 3 dias ou atrasadas, ligando
// para a aba Para assinar. Sem lista duplicada e sem conteúdo de
// documento no Início. Leitura por demanda, fora do store global;
// sem a migration, o indicador simplesmente não aparece.
function AssinaturasDueChip() {
  const { mode, currentUser } = useHub();
  const userId = currentUser?.id ?? null;
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    setCount(null);
    if (!userId) return;
    const compute = (state: AssinaturasState) => {
      const campaigns = new Map(state.campaigns.map((c) => [c.id, c]));
      const rows = state.participants
        .filter((p) => p.member_id === userId && campaigns.has(p.campaign_id))
        .map((participant) => ({
          participant, campaign: campaigns.get(participant.campaign_id)!,
        }));
      if (alive) setCount(dueSoonCount(rows, 3));
    };
    if (mode === 'demo') {
      try {
        const raw = window.localStorage.getItem(ASSINATURAS_DEMO_KEY);
        if (raw) compute(JSON.parse(raw) as AssinaturasState);
      } catch { /* sem indicador no demo vazio */ }
      return () => { alive = false; };
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    void (async () => {
      const participants = await supabase.from('signature_participants')
        .select('*').eq('member_id', userId).limit(200);
      if (!alive || participants.error || !participants.data?.length) return;
      const ids = [...new Set(participants.data.map(
        (row) => String((row as Record<string, unknown>).campaign_id)))];
      const campaigns = await supabase.from('signature_campaigns')
        .select('*').in('id', ids).limit(200);
      if (!alive || campaigns.error) return;
      compute({
        templates: [], versions: [],
        campaigns: (campaigns.data ?? []).map(
          (row) => normalizeCampaign(row as Record<string, unknown>)),
        participants: participants.data.map(
          (row) => normalizeParticipant(row as Record<string, unknown>)),
        responses: [], signatures: [], files: [], events: [],
      });
    })();
    return () => { alive = false; };
  }, [mode, userId]);
  if (!count) return null;
  return (
    <Link
      href="/documentos-e-assinaturas?aba=para-assinar"
      className="density-target inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-amber-500/70 bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-900 transition hover:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
    >
      <strong>{count}</strong>
      {count === 1
        ? 'assinatura vencendo ou atrasada'
        : 'assinaturas vencendo ou atrasadas'}
    </Link>
  );
}

export function DashboardModule() {
  const {
    data, currentUser, mode, pendingRegistrations, toast,
  } = useHub();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 60_000);
    window.addEventListener('focus', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); };
  }, []);
  const [customizing, setCustomizing] = useState(false);
  const [dashState, setDashState] = useState<DashboardState | null>(null);
  const [newViewName, setNewViewName] = useState('');
  const [viewError, setViewError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const preset = useMemo(
    () => presetForRoles(currentUser?.roles ?? []),
    [currentUser?.roles],
  );
  const available = useMemo(
    () => availableWidgets((p: Permission) => can(currentUser, p), preset),
    [currentUser, preset],
  );
  const availableKey = available.join(',');

  // Personalização por usuário neste navegador (ordem/ocultos + visões
  // nomeadas; lib/preferences.ts). Sem dado da equipe: só ids de widget e
  // nomes de visão. Falha de localStorage (modo privado) mantém tudo só
  // nesta sessão. Ao abrir, a visão padrão (se houver) é aplicada já
  // normalizada contra as permissões atuais.
  useEffect(() => {
    if (!currentUser) return;
    const availableNow = availableKey.split(',').filter(Boolean) as DashboardWidgetId[];
    const resolved = resolveInitialState(
      parseDashboardState(readPref(prefsStorageKey(currentUser.id)), availableNow),
      availableNow,
    );
    setDashState(resolved);
    writePref(prefsStorageKey(currentUser.id), JSON.stringify(resolved));
  }, [currentUser?.id, availableKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveState = (next: DashboardState) => {
    setDashState(next);
    if (currentUser) {
      writePref(prefsStorageKey(currentUser.id), JSON.stringify(next));
    }
  };
  const savePrefs = (next: DashboardPrefs) => {
    if (dashState) saveState({ ...dashState, current: next });
  };

  const input: DashboardInput | null = currentUser ? {
    data,
    user: currentUser,
    has: (p: Permission) => can(currentUser, p),
    now,
    // Fonte única (lib/cadastros-pendentes.ts): mesma contagem da
    // Administração e de Membros, só cadastro sem perfil na fila.
    pendingRegistrationsCount: pendingRegistrationsCount({
      mode, currentUser, pendingRegistrations, members: data.members,
    }),
  } : null;

  const derived = useMemo(() => {
    if (!input) return null;
    return {
      greeting: greetingContext(input),
      indicators: indicators(input),
      milestone: nextMilestone(input),
      radar: radar(input),
      agenda: agenda(input),
      activity: recentActivity(input),
      finance: financeSummary(input),
      birthdays: monthBirthdays(input),
    };
    // input é remontado a cada render; as dependências reais são estas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, currentUser, mode, pendingRegistrations, now]);

  if (!currentUser || !input || !derived) return null;
  const effectiveState = dashState ?? emptyDashboardState(available);
  const effectivePrefs = effectiveState.current;
  const activeView = effectiveState.views.find(
    (view) => view.id === effectiveState.activeViewId,
  ) ?? null;
  const activeViewModified = isActiveViewModified(effectiveState, available);
  const visible = visibleWidgets(effectivePrefs)
    .filter((id) => available.includes(id));
  const { greeting } = derived;
  const canSeeTasks = can(currentUser, 'projects.view');
  const canSeeDirectory = can(currentUser, 'members.view_directory');

  const renderWidget = (id: DashboardWidgetId) => {
    switch (id) {
      case 'indicadores': {
        const { personal, institutional } = derived.indicators;
        return (
          <WidgetShell id={id}>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-widest text-yellow-800 dark:text-calango">
              Para você
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
              {personal.map((indicator) => (
                <IndicatorCard key={indicator.id} indicator={indicator} />
              ))}
            </div>
            {institutional.length > 0 && (
              <>
                <p className="mb-2 mt-4 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                  Equipe (institucional)
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {institutional.map((indicator) => (
                    <IndicatorCard key={indicator.id} indicator={indicator} />
                  ))}
                </div>
              </>
            )}
          </WidgetShell>
        );
      }
      case 'marco': {
        const milestone = derived.milestone;
        if (!milestone) {
          return (
            <WidgetShell id={id}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Flag size={18} className="text-neutral-600 dark:text-neutral-400" aria-hidden />
                <p className="text-sm text-neutral-600 dark:text-neutral-300">
                  Nenhum marco ou competição cadastrado.
                </p>
                <span className="flex gap-3 text-sm font-bold">
                  {canSeeTasks && (
                    <Link href="/projetos" className="text-yellow-800 hover:underline dark:text-calango">
                      Cadastrar marco em Projetos
                    </Link>
                  )}
                  {can(currentUser, 'competitions.view') && (
                    <Link href="/competicoes" className="text-yellow-800 hover:underline dark:text-calango">
                      Ver competições
                    </Link>
                  )}
                </span>
              </div>
            </WidgetShell>
          );
        }
        return (
          <WidgetShell id={id}>
            <div className="flex flex-wrap items-stretch gap-4">
              <div className="flex min-w-32 flex-col items-center justify-center rounded-lg bg-calango px-4 py-3 text-center text-black">
                <span className="font-display text-5xl font-bold leading-none">{milestone.days}</span>
                <span className="text-xs font-bold uppercase tracking-widest">
                  {milestone.days === 1 ? 'dia' : 'dias'}
                </span>
              </div>
              <div className="min-w-56 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <Pill tone="yellow">
                    {milestone.kind === 'marco'
                      ? <><Flag size={11} aria-hidden /> Próximo marco</>
                      : <><Trophy size={11} aria-hidden /> Próxima competição</>}
                  </Pill>
                  {mode === 'demo' && <Pill>[DEMO]</Pill>}
                  <span className="text-xs text-neutral-600 dark:text-neutral-400">
                    {fmtDate(milestone.at)}{milestone.detail ? ` · ${milestone.detail}` : ''}
                  </span>
                </p>
                <Link
                  href={milestone.href}
                  className="mt-1 block text-lg font-bold leading-snug text-neutral-900 hover:text-yellow-800 hover:underline dark:text-neutral-50 dark:hover:text-calango"
                >
                  {milestone.title}
                </Link>
                {milestone.progress ? (
                  <div className="mt-2">
                    <div
                      className="h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-800"
                      role="img"
                      aria-label={`${milestone.progress.done} de ${milestone.progress.total}, ${milestone.progress.label}`}
                    >
                      <div
                        className="h-full bg-calango"
                        style={{
                          width: `${milestone.progress.total
                            ? (milestone.progress.done / milestone.progress.total) * 100 : 0}%`,
                        }}
                      />
                    </div>
                    <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                      {milestone.progress.done}/{milestone.progress.total} {milestone.progress.label}
                    </p>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                    Sem progresso calculável: sem vínculo cadastrado.
                  </p>
                )}
              </div>
            </div>
          </WidgetShell>
        );
      }
      case 'radar': {
        const { subsystems, sections } = derived.radar;
        return (
          <WidgetShell
            id={id}
            subtitle={canSeeTasks
              ? 'Concluídas ÷ cadastradas, por subsistema.'
              : 'Seções conforme suas permissões.'}
          >
            {subsystems.length > 0 && (
              <ul className="grid gap-x-5 gap-y-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {subsystems.map((sub) => (
                  <li key={sub.id}>
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <Link
                        href={sub.href}
                        className="flex min-w-0 items-center gap-1.5 font-semibold hover:text-yellow-800 dark:hover:text-calango"
                      >
                        <SubsystemDot subsystemId={sub.id} size={10} />
                        <span className="truncate">{sub.name}</span>
                        {sub.mine && <Pill tone="yellow">seu</Pill>}
                      </Link>
                      <span className="shrink-0 text-xs text-neutral-600 dark:text-neutral-400">
                        {canSeeDirectory && `${sub.members} ${sub.members === 1 ? 'membro' : 'membros'}`}
                        {canSeeTasks && `${canSeeDirectory ? ' · ' : ''}${sub.done}/${sub.total} ${sub.done === 1 ? 'concluída' : 'concluídas'}`}
                        {canSeeTasks && sub.overdue > 0 && ` · ${sub.overdue} em atraso`}
                        {canSeeTasks && sub.blocked > 0 && ` · ${sub.blocked} ${sub.blocked === 1 ? 'bloqueada' : 'bloqueadas'}`}
                      </span>
                    </div>
                    {canSeeTasks && (
                      <div
                        className="mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-800"
                        role="img"
                        aria-label={sub.total
                          ? `${sub.done} de ${sub.total} tarefas concluídas em ${sub.name}`
                          : `${sub.name} sem tarefas cadastradas`}
                      >
                        <div
                          className="h-full"
                          style={{
                            backgroundColor: subsystemColor(
                              data.subsystems.find((s) => s.id === sub.id),
                            ),
                            width: `${sub.ratio * 100}%`,
                          }}
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {sections.length > 0 && (
              <div className={`grid gap-4 md:grid-cols-2 ${subsystems.length ? 'mt-4 border-t border-neutral-100 pt-4 dark:border-carbon-800' : ''}`}>
                {sections.map((section) => (
                  <div key={section.id}>
                    <h3 className="mb-2 flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                      {section.label}
                      <Link href={section.href} className="font-bold normal-case tracking-normal text-yellow-800 hover:underline dark:text-calango">
                        Abrir
                      </Link>
                    </h3>
                    {section.items.length === 0 ? (
                      <EmptyLine>{section.emptyText}</EmptyLine>
                    ) : (
                      <ul className="density-list">
                        {section.items.map((item) => (
                          <li key={item.id} className="flex items-start gap-2 text-sm">
                            {item.subsystemId !== undefined && (
                              <span className="mt-1.5"><SubsystemDot subsystemId={item.subsystemId} size={8} /></span>
                            )}
                            <span className="min-w-0">
                              <Link href={item.href} className="font-medium hover:text-yellow-800 hover:underline dark:hover:text-calango">
                                {item.title}
                              </Link>
                              {item.detail && (
                                <span className="block truncate text-xs text-neutral-600 dark:text-neutral-400" title={item.detail}>
                                  {item.detail}
                                </span>
                              )}
                            </span>
                            {item.tone === 'red' && <Pill tone="red">atenção</Pill>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
            {subsystems.length === 0 && sections.length === 0 && (
              <EmptyLine>Nada no radar com suas permissões atuais.</EmptyLine>
            )}
          </WidgetShell>
        );
      }
      case 'agenda': {
        const { upcoming, announcements } = derived.agenda;
        return (
          <WidgetShell
            id={id}
            href={can(currentUser, 'calendar.view')
              ? '/inicio?aba=calendario'
              : can(currentUser, 'announcements.view') ? '/inicio?aba=comunicados' : undefined}
            hrefLabel={can(currentUser, 'calendar.view') ? 'Calendário' : 'Comunicados'}
          >
            {upcoming.length === 0 ? (
              <EmptyLine>Nada próximo registrado.</EmptyLine>
            ) : (
              <ul className="density-list">
                {upcoming.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 text-sm">
                    <span className="flex min-w-0 items-start gap-2">
                      <Pill tone={item.overdue ? 'red' : item.kind === 'marco' || item.kind === 'competicao' ? 'yellow' : 'neutral'}>
                        {item.kind === 'lembrete' && <BellRing size={11} aria-hidden />}
                        {AGENDA_KIND_LABELS[item.kind]}
                      </Pill>
                      <span className="min-w-0">
                        <Link href={item.href} className="font-medium hover:text-yellow-800 hover:underline dark:hover:text-calango">
                          {item.title}
                        </Link>
                        {item.detail && (
                          <span className="block truncate text-xs text-neutral-600 dark:text-neutral-400">
                            {item.detail}{item.overdue ? ' · vencido' : ''}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                      {fmtDateTime(item.at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {announcements.length > 0 && (
              <div className="mt-4 border-t border-neutral-100 pt-3 dark:border-carbon-800">
                <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                  <Megaphone size={13} aria-hidden /> Comunicados fixados e recentes
                </h3>
                <ul className="density-list">
                  {announcements.map((announcement) => (
                    <li key={announcement.id} className="flex items-start justify-between gap-3 text-sm">
                      <span className="flex min-w-0 items-start gap-1.5">
                        {announcement.pinned && (
                          <Pin size={13} className="mt-0.5 shrink-0 text-yellow-800 dark:text-calango" aria-label="Fixado" />
                        )}
                        <span className="min-w-0">
                          <Link href="/inicio?aba=comunicados" className="font-medium hover:text-yellow-800 hover:underline dark:hover:text-calango">
                            {announcement.title}
                          </Link>
                          {announcement.detail && (
                            <span className="block truncate text-xs text-neutral-600 dark:text-neutral-400">
                              {announcement.detail}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-neutral-600 dark:text-neutral-400">{fmtDate(announcement.at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </WidgetShell>
        );
      }
      case 'atividade': {
        return (
          <WidgetShell
            id={id}
            subtitle="Só registros que você já pode abrir; sem dado sensível."
          >
            {derived.activity.length === 0 ? (
              <EmptyLine>Nenhuma atividade registrada ainda.</EmptyLine>
            ) : (
              <ul className="density-list">
                {derived.activity.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 text-sm">
                    <span className="min-w-0">
                      <Pill>{item.kind}</Pill>{' '}
                      <Link href={item.href} className="font-medium hover:text-yellow-800 hover:underline dark:hover:text-calango">
                        {item.title}
                      </Link>
                      {item.detail && (
                        <span className="block truncate text-xs text-neutral-600 dark:text-neutral-400" title={item.detail}>
                          {item.detail}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-xs text-neutral-600 dark:text-neutral-400">{fmtDateTime(item.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </WidgetShell>
        );
      }
      case 'financeiro': {
        const finance = derived.finance;
        if (!finance) return null;
        return (
          <WidgetShell id={id} href="/financeiro?aba=financeiro" hrefLabel="Abrir financeiro">
            {finance.unavailable && !finance.hasRecords ? (
              <EmptyLine>
                Resumo financeiro indisponível agora. Nenhum valor
                foi estimado.
              </EmptyLine>
            ) : !finance.hasRecords ? (
              <EmptyLine>Nenhum lançamento financeiro cadastrado.</EmptyLine>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-2">
                  {[
                    ['Saldo realizado', fmtMoney(finance.saldoRealizado)],
                    ...(finance.unavailable
                      ? [['Receitas e despesas', 'indisponível'] as [string, string]]
                      : [
                        ['Receitas realizadas', fmtMoney(finance.receitasRealizadas)] as [string, string],
                        ['Arrecadações realizadas', fmtMoney(finance.arrecadacoesRealizadas)] as [string, string],
                        ['Despesas realizadas', fmtMoney(finance.despesasRealizadas)] as [string, string],
                      ]),
                    [
                      `Previstos (${finance.previstosCount})`,
                      finance.unavailable
                        ? 'indisponível' : fmtMoney(finance.previstosNet),
                    ] as [string, string],
                  ].map(([label, value]) => (
                    <div key={label} className="density-indicator rounded-lg border border-neutral-200 px-3 dark:border-carbon-700">
                      <dt className="text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                        {label}
                      </dt>
                      <dd className="mt-0.5 font-display text-2xl font-bold leading-none text-neutral-900 dark:text-neutral-50">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                  Saldo só de realizados.
                  {finance.nextDue && (
                    <> Próxima despesa prevista: {finance.nextDue.description},{' '}
                      {fmtMoney(finance.nextDue.amount)} em {fmtDate(finance.nextDue.dueAt)}.</>
                  )}
                </p>
              </>
            )}
          </WidgetShell>
        );
      }
      case 'aniversarios': {
        const { items } = derived.birthdays;
        return (
          <WidgetShell
            id={id}
            subtitle="Só dia e mês."
          >
            {items.length === 0 ? (
              <EmptyLine>
                Nenhum aniversário neste mês.
              </EmptyLine>
            ) : (
              <ul className="density-list">
                {items.map((item) => (
                  <li key={item.member_id}
                    className={`flex items-center justify-between gap-3 rounded-lg px-2 py-1 text-sm ${
                      item.isToday
                        ? 'bg-calango/15 font-bold'
                        : item.daysUntil > 0 && item.daysUntil <= 7
                          ? 'bg-neutral-100 dark:bg-carbon-800'
                          : ''
                    }`}>
                    <span className="flex min-w-0 items-center gap-2">
                      <Cake size={14} aria-hidden
                        className="shrink-0 text-yellow-800 dark:text-calango" />
                      <Link href={`/equipe/membros/${item.member_id}`}
                        className="min-w-0 truncate hover:text-yellow-800 hover:underline dark:hover:text-calango">
                        {item.name}
                      </Link>
                      {item.isToday && <Pill tone="yellow">hoje</Pill>}
                      {!item.isToday && item.daysUntil > 0 && item.daysUntil <= 7 && (
                        <Pill>em {item.daysUntil}d</Pill>
                      )}
                    </span>
                    <span className="shrink-0 font-display text-lg font-bold leading-none">
                      {String(item.day).padStart(2, '0')}/{String(item.month).padStart(2, '0')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </WidgetShell>
        );
      }
      default:
        return null;
    }
  };

  // Contexto só com o que é novo (C1): temporada atual e protótipo
  // atual com status. O dashboard não tem filtro de ano nem de
  // protótipo: é sempre o recorte padrão. Cargo e selo já estão no
  // perfil da topbar e não repetem aqui.
  const contextParts: ReactNode[] = [];
  if (mode === 'demo') contextParts.push('Dados [DEMO]');
  contextParts.push(greeting.season
    ? String(greeting.season.year)
    : 'Sem temporada atual hoje');
  if (greeting.prototype) {
    contextParts.push(
      <span key="prototipo">
        Protótipo atual:{' '}
        <strong className="text-neutral-800 dark:text-neutral-100">
          {greeting.prototype.name}
        </strong> ({greeting.prototype.status})
      </span>,
    );
  } else if (greeting.season) {
    contextParts.push('Sem carro ativo ligado à temporada atual.');
  }

  const pendingChipCls = (tone: 'red' | 'yellow' | 'neutral') => (
    `density-target inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold transition ${
      tone === 'red'
        ? 'border-red-500/50 bg-red-500/10 text-red-700 hover:border-red-500 dark:text-red-300'
        : tone === 'yellow'
          ? 'border-amber-500/60 bg-amber-500/10 text-yellow-800 hover:border-amber-500 dark:text-calango'
          : 'border-neutral-300 text-neutral-700 hover:border-neutral-500 hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white'
    }`
  );

  return (
    <div>
      {/* Saudação é o h1 único do Início (C1): sem título Dashboard
          acima, sem pergunta pronta no cabeçalho e sem cartão pesado
          em volta. Mascote oficial inteiro, menor: proporção real do
          arquivo (714x1321) com object-contain, sem corte. */}
      <div className="mb-4 flex items-start gap-3 sm:gap-4">
        <Image
          src="/mascote-calangotec.png"
          alt="Mascote da CalangoTec"
          width={122}
          height={226}
          sizes="(min-width: 640px) 43px, 35px"
          className="h-16 w-auto shrink-0 object-contain sm:h-20"
          priority
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
            <h1 className="font-title text-[clamp(1.25rem,5vw,1.75rem)] leading-tight text-neutral-900 dark:text-neutral-50">
              {greeting.greeting}, {greeting.firstName}. Bora acelerar?
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              {activeView && (
                <Pill tone={activeViewModified ? 'yellow' : 'neutral'}>
                  <Bookmark size={11} aria-hidden /> Visão: {activeView.name}
                  {activeViewModified ? ' (alterada)' : ''}
                </Pill>
              )}
              <button
                type="button"
                className={chipCls(customizing)}
                aria-expanded={customizing}
                aria-pressed={customizing}
                onClick={() => setCustomizing((v) => !v)}
              >
                <SlidersHorizontal size={16} aria-hidden /> Personalizar
              </button>
            </div>
          </div>
          <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">
            {contextParts.map((part, index) => (
              <span key={index}>
                {index > 0 && ' · '}
                {part}
              </span>
            ))}
          </p>
          {greeting.pending.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {greeting.pending.map((pending) => (
                <Link
                  key={pending.id}
                  href={resolveLegacyHref(pending.href)}
                  className={pendingChipCls(pending.tone)}
                >
                  <strong>{pending.count}</strong> {pending.label}
                </Link>
              ))}
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <AssinaturasDueChip />
          </div>
          {greeting.shortcuts.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {greeting.shortcuts.map((shortcut) => (
                <Link
                  key={shortcut.href}
                  href={shortcut.href}
                  className="density-target inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-700 transition hover:border-neutral-500 hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white"
                >
                  {shortcut.label}:{' '}
                  <strong>{shortcut.count}</strong> {shortcut.countLabel}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      <BlocoCarro prototype={greeting.prototype} />

      {customizing && (
        <section
          aria-label="Personalizar dashboard"
          className={`${cardCls} density-card mb-4`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-title text-xl ">
                Personalizar dashboard
              </h2>
              <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Preset {preset.label} · salvo só para você, neste navegador.
                Personalizar não muda permissão.
              </p>
            </div>
            <button
              type="button"
              className={btnGhost}
              onClick={() => {
                saveState(restorePreset(effectiveState, available));
                toast(`Preset ${preset.label} restaurado. Visões salvas mantidas.`);
              }}
            >
              <RotateCcw size={15} aria-hidden /> Restaurar preset {preset.label}
            </button>
          </div>

          {/* Visões nomeadas */}
          <h3 className="mb-2 mt-5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
            <Bookmark size={13} aria-hidden /> Minhas visões
            {effectiveState.views.length > 0 && (
              <span className="font-semibold normal-case tracking-normal">
                ({effectiveState.views.length}/{MAX_DASHBOARD_VIEWS})
              </span>
            )}
          </h3>
          {effectiveState.views.length === 0 ? (
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Nenhuma visão salva.
            </p>
          ) : (
            <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
              {effectiveState.views.map((view) => {
                const summary = viewSummary(view, available);
                const isActive = view.id === effectiveState.activeViewId;
                const isDefault = view.id === effectiveState.defaultViewId;
                return (
                  <li key={view.id} className="density-row flex flex-wrap items-center gap-2">
                    <span className="min-w-48 flex-1">
                      {renamingId === view.id ? (
                        <span className="flex flex-wrap items-center gap-1.5">
                          <input
                            className={`${inputCls} max-w-56`}
                            value={renameDraft}
                            maxLength={40}
                            aria-label={`Novo nome da visão ${view.name}`}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const result = renameView(effectiveState, view.id, renameDraft);
                                if (result.ok) {
                                  saveState(result.state);
                                  setRenamingId(null);
                                  setViewError(null);
                                  toast('Visão renomeada.');
                                } else setViewError(result.error);
                              }
                              if (e.key === 'Escape') setRenamingId(null);
                            }}
                          />
                          <button
                            type="button"
                            className={btnPrimary}
                            onClick={() => {
                              const result = renameView(effectiveState, view.id, renameDraft);
                              if (result.ok) {
                                saveState(result.state);
                                setRenamingId(null);
                                setViewError(null);
                                toast('Visão renomeada.');
                              } else setViewError(result.error);
                            }}
                          >
                            <Check size={15} aria-hidden /> Salvar nome
                          </button>
                          <button
                            type="button"
                            className={btnGhost}
                            onClick={() => setRenamingId(null)}
                          >
                            <X size={15} aria-hidden /> Cancelar
                          </button>
                        </span>
                      ) : (
                        <>
                          <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                            {view.name}
                            {isDefault && (
                              <Pill tone="yellow">
                                <Star size={11} aria-hidden /> padrão ao abrir
                              </Pill>
                            )}
                            {isActive && (
                              <Pill tone={activeViewModified ? 'yellow' : 'green'}>
                                {activeViewModified ? 'em uso, alterada' : 'em uso'}
                              </Pill>
                            )}
                          </span>
                          <span className="block text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                            {summary.visible} {summary.visible === 1 ? 'widget visível' : 'widgets visíveis'}
                            {summary.hidden > 0 && ` · ${summary.hidden} ${summary.hidden === 1 ? 'oculto' : 'ocultos'}`}
                            {summary.unavailable > 0
                              && ` · ${summary.unavailable} sem permissão agora (não aparece ao aplicar)`}
                          </span>
                        </>
                      )}
                    </span>
                    {renamingId !== view.id && (
                      confirmDeleteId === view.id ? (
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-red-700 dark:text-red-300">
                            Excluir “{view.name}”?
                          </span>
                          <button
                            type="button"
                            className="density-target inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
                            onClick={() => {
                              saveState(deleteView(effectiveState, view.id));
                              setConfirmDeleteId(null);
                              toast(`Visão “${view.name}” excluída.`);
                            }}
                          >
                            <Trash2 size={14} aria-hidden /> Excluir
                          </button>
                          <button
                            type="button"
                            className={btnGhost}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancelar
                          </button>
                        </span>
                      ) : (
                        <span className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            className={isActive && !activeViewModified ? btnGhost : btnPrimary}
                            aria-label={`Aplicar visão ${view.name}`}
                            onClick={() => {
                              saveState(applyView(effectiveState, view.id, available));
                              setViewError(null);
                              toast(`Visão “${view.name}” aplicada.`);
                            }}
                          >
                            <Check size={15} aria-hidden /> Aplicar
                          </button>
                          <button
                            type="button"
                            className={btnGhost}
                            aria-pressed={isDefault}
                            aria-label={isDefault
                              ? `Deixar de abrir na visão ${view.name}`
                              : `Abrir sempre na visão ${view.name}`}
                            onClick={() => {
                              saveState(setDefaultView(
                                effectiveState, isDefault ? null : view.id,
                              ));
                              toast(isDefault
                                ? 'Visão padrão removida.'
                                : `O dashboard vai abrir na visão “${view.name}”.`);
                            }}
                          >
                            <Star
                              size={15}
                              aria-hidden
                              fill={isDefault ? 'currentColor' : 'none'}
                            />
                            {isDefault ? 'Padrão' : 'Tornar padrão'}
                          </button>
                          <button
                            type="button"
                            className={btnGhost}
                            aria-label={`Renomear visão ${view.name}`}
                            onClick={() => {
                              setRenamingId(view.id);
                              setRenameDraft(view.name);
                              setConfirmDeleteId(null);
                              setViewError(null);
                            }}
                          >
                            <Pencil size={15} aria-hidden /> Renomear
                          </button>
                          <button
                            type="button"
                            className="density-target inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium text-red-600 transition hover:border-red-500 dark:border-carbon-700 dark:text-red-400"
                            aria-label={`Excluir visão ${view.name}`}
                            onClick={() => {
                              setConfirmDeleteId(view.id);
                              setRenamingId(null);
                            }}
                          >
                            <Trash2 size={15} aria-hidden /> Excluir
                          </button>
                        </span>
                      )
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="nova-visao-nome">
              Nome da nova visão
            </label>
            <input
              id="nova-visao-nome"
              className={`${inputCls} max-w-64`}
              value={newViewName}
              maxLength={40}
              placeholder="Nome da visão (ex.: Dia de competição)"
              onChange={(e) => { setNewViewName(e.target.value); setViewError(null); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') document.getElementById('salvar-visao')?.click();
              }}
            />
            <button
              id="salvar-visao"
              type="button"
              className={btnPrimary}
              disabled={!newViewName.trim()}
              onClick={() => {
                const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
                  ? crypto.randomUUID()
                  : `visao-${Date.now().toString(36)}`;
                const result = createView(effectiveState, newViewName, id);
                if (result.ok) {
                  saveState(result.state);
                  setNewViewName('');
                  setViewError(null);
                  toast('Visão salva com a configuração atual.');
                } else setViewError(result.error);
              }}
            >
              <Plus size={15} aria-hidden /> Salvar como visão
            </button>
            {activeView && activeViewModified && (
              <span className="text-xs text-neutral-600 dark:text-neutral-400">
                Visão “{activeView.name}” alterada: salve como nova ou reaplique para descartar.
              </span>
            )}
          </div>
          {viewError && (
            <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">
              {viewError}
            </p>
          )}

          {/* Densidade global */}
          <h3 className="mb-2 mt-5 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
            Densidade
          </h3>
          <DensityControl idPrefix="dashboard-densidade" />

          {/* Widgets */}
          <h3 className="mb-1 mt-5 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
            Widgets (ordem e visibilidade)
          </h3>
          <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
            {effectivePrefs.order.filter((id) => available.includes(id)).map((id) => {
              const hidden = effectivePrefs.hidden.includes(id);
              const visibleIndex = visible.indexOf(id);
              return (
                <li key={id} className="density-row flex flex-wrap items-center gap-2">
                  <span className="min-w-48 flex-1">
                    <span className={`block text-sm font-semibold ${hidden ? 'text-neutral-600 line-through dark:text-neutral-400' : ''}`}>
                      {WIDGET_LABELS[id]}
                    </span>
                    {id === 'financeiro' && (
                      <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                        {WIDGET_DESCRIPTIONS[id]}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="density-target grid min-w-10 place-items-center rounded-lg border border-neutral-300 disabled:opacity-40 dark:border-carbon-700"
                    aria-label={`Mover ${WIDGET_LABELS[id]} para cima`}
                    disabled={hidden || visibleIndex <= 0}
                    onClick={() => savePrefs(moveWidget(effectivePrefs, id, -1))}
                  >
                    <ArrowUp size={15} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="density-target grid min-w-10 place-items-center rounded-lg border border-neutral-300 disabled:opacity-40 dark:border-carbon-700"
                    aria-label={`Mover ${WIDGET_LABELS[id]} para baixo`}
                    disabled={hidden || visibleIndex < 0 || visibleIndex >= visible.length - 1}
                    onClick={() => savePrefs(moveWidget(effectivePrefs, id, 1))}
                  >
                    <ArrowDown size={15} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="density-target inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs font-bold dark:border-carbon-700"
                    aria-pressed={!hidden}
                    aria-label={`${hidden ? 'Mostrar' : 'Ocultar'} ${WIDGET_LABELS[id]}`}
                    onClick={() => savePrefs(toggleWidget(effectivePrefs, id))}
                  >
                    {hidden
                      ? <><Eye size={14} aria-hidden /> Mostrar</>
                      : <><EyeOff size={14} aria-hidden /> Ocultar</>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {visible.length === 0 ? (
        <div className={`${cardCls} density-card flex flex-wrap items-center gap-3`}>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            Todos os widgets estão ocultos na sua personalização.
          </p>
          <button
            type="button"
            className={btnPrimary}
            onClick={() => saveState(restorePreset(effectiveState, available))}
          >
            <RotateCcw size={15} aria-hidden /> Restaurar preset {preset.label}
          </button>
        </div>
      ) : (
        <div className="density-gap grid lg:grid-cols-2">
          {visible.map((id) => <div key={id} className="contents">{renderWidget(id)}</div>)}
        </div>
      )}
    </div>
  );
}
