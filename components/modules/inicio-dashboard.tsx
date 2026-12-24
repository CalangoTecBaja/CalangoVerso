'use client';

import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowDown, ArrowUp, BellRing, CalendarDays, Eye, EyeOff, Flag, History,
  LayoutDashboard, Megaphone, Pin, Radar, RotateCcw, SlidersHorizontal,
  Trophy, Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  agenda, availableWidgets, defaultPrefs, financeSummary, greetingContext,
  indicators, moveWidget, nextMilestone, parsePrefs, prefsStorageKey,
  presetForRoles, radar, recentActivity, toggleWidget, visibleWidgets,
  WIDGET_DESCRIPTIONS, WIDGET_LABELS,
  type DashboardInput, type DashboardPrefs, type DashboardWidgetId, type Indicator,
} from '@/lib/dashboard';
import { fmtDate, fmtDateTime, fmtMoney } from '@/lib/format';
import { resolveLegacyHref } from '@/lib/nav';
import { can } from '@/lib/permissions';
import { subsystemColor } from '@/lib/schedule';
import { useHub } from '@/lib/store';
import type { Permission } from '@/lib/types';
import { AskCaliButton } from '../cali/cali-shared';
import { btnGhost, btnPrimary, cardCls, PageHeader } from '../ui';
import { Pill, SubsystemDot } from './shared';

// Dashboard inteligente do Início (spec §§13–14). Toda a derivação vive em
// lib/dashboard.ts (funções puras testadas em scripts/test-dashboard.mjs);
// aqui só apresentação + personalização. Widget sem permissão não existe
// na tela nem no painel de personalização — personalizar nunca concede
// acesso, só reordena/oculta o que a pessoa já pode ver.

const WIDGET_ICONS: Record<DashboardWidgetId, ReactNode> = {
  indicadores: <LayoutDashboard size={17} aria-hidden />,
  marco: <Flag size={17} aria-hidden />,
  radar: <Radar size={17} aria-hidden />,
  agenda: <CalendarDays size={17} aria-hidden />,
  atividade: <History size={17} aria-hidden />,
  financeiro: <Wallet size={17} aria-hidden />,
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
      className={`${cardCls} p-4 ${wide ? 'lg:col-span-2' : ''}`}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-bold uppercase tracking-wide text-neutral-900 dark:text-neutral-50">
            <span className="text-yellow-800 dark:text-calango">{WIDGET_ICONS[id]}</span>
            {WIDGET_LABELS[id]}
          </h2>
          {subtitle && (
            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">{subtitle}</p>
          )}
        </div>
        {href && (
          <Link href={href} className="text-xs font-bold text-yellow-800 hover:underline dark:text-calango">
            {hrefLabel ?? 'Abrir'}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="text-sm text-neutral-500 dark:text-neutral-400">{children}</p>;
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
      className="block rounded-lg border border-neutral-200 px-3 py-2.5 transition hover:border-calango-dark dark:border-carbon-700 dark:hover:border-calango"
      aria-label={`${indicator.label}: ${indicator.value}. ${indicator.hint}`}
    >
      <span className="block text-[11px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
        {indicator.label}
      </span>
      <span className={`mt-0.5 block font-display text-3xl font-bold leading-none ${toneCls}`}>
        {indicator.value}
      </span>
      <span className="mt-1 line-clamp-2 block text-xs text-neutral-500 dark:text-neutral-400">
        {indicator.hint}
      </span>
    </Link>
  );
}

export function DashboardModule() {
  const {
    data, currentUser, mode, pendingRegistrations,
    selectedSeasonId, selectedPrototypeId, toast,
  } = useHub();
  const [now] = useState(() => Date.now());
  const [customizing, setCustomizing] = useState(false);
  const [prefs, setPrefs] = useState<DashboardPrefs | null>(null);

  const preset = useMemo(
    () => presetForRoles(currentUser?.roles ?? []),
    [currentUser?.roles],
  );
  const available = useMemo(
    () => availableWidgets((p: Permission) => can(currentUser, p), preset),
    [currentUser, preset],
  );
  const availableKey = available.join(',');

  // Preferências individuais (ordem/ocultos) por usuário neste navegador.
  // Sem dado da equipe: só ids de widget. Falha de localStorage (modo
  // privado) mantém a personalização só nesta sessão.
  useEffect(() => {
    if (!currentUser) return;
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(prefsStorageKey(currentUser.id));
    } catch { /* sem localStorage: usa o preset */ }
    setPrefs(parsePrefs(saved, availableKey.split(',').filter(Boolean) as DashboardWidgetId[]));
  }, [currentUser?.id, availableKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const savePrefs = (next: DashboardPrefs) => {
    setPrefs(next);
    if (!currentUser) return;
    try {
      window.localStorage.setItem(prefsStorageKey(currentUser.id), JSON.stringify(next));
    } catch { /* personalização vale só nesta sessão */ }
  };

  const input: DashboardInput | null = currentUser ? {
    data,
    user: currentUser,
    has: (p: Permission) => can(currentUser, p),
    now,
    pendingRegistrationsCount: mode === 'supabase'
      ? pendingRegistrations.length
      : data.members.filter((m) => m.status === 'pendente').length,
    selectedSeasonId,
    selectedPrototypeId,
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
    };
    // input é remontado a cada render; as dependências reais são estas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, currentUser, mode, pendingRegistrations, selectedSeasonId, selectedPrototypeId, now]);

  if (!currentUser || !input || !derived) return null;
  const effectivePrefs = prefs ?? defaultPrefs(available);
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
          <WidgetShell id={id} subtitle="Clique num indicador para abrir os registros de origem.">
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
                <p className="mb-2 mt-4 text-[11px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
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
                <Flag size={18} className="text-neutral-400" aria-hidden />
                <p className="text-sm text-neutral-600 dark:text-neutral-300">
                  Nenhum marco ou competição cadastrado — sem registro, sem contagem inventada.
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
          <WidgetShell id={id} href={milestone.href} hrefLabel="Abrir registro">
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
                  <span className="text-xs text-neutral-500 dark:text-neutral-400">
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
                      aria-label={`${milestone.progress.done} de ${milestone.progress.total} — ${milestone.progress.label}`}
                    >
                      <div
                        className="h-full bg-calango"
                        style={{
                          width: `${milestone.progress.total
                            ? (milestone.progress.done / milestone.progress.total) * 100 : 0}%`,
                        }}
                      />
                    </div>
                    <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                      {milestone.progress.done}/{milestone.progress.total} {milestone.progress.label}
                    </p>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
                    Sem progresso relacionado calculável: nenhum projeto, checklist ou
                    vínculo cadastrado liga registros a este {milestone.kind === 'marco' ? 'marco' : 'competição'}.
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
              ? 'Progresso = tarefas concluídas ÷ tarefas cadastradas de cada subsistema.'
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
                      <span className="shrink-0 text-xs text-neutral-500 dark:text-neutral-400">
                        {canSeeDirectory && `${sub.members} membro(s)`}
                        {canSeeTasks && `${canSeeDirectory ? ' · ' : ''}${sub.done}/${sub.total} concluída(s)`}
                        {canSeeTasks && sub.overdue > 0 && ` · ${sub.overdue} em atraso`}
                        {canSeeTasks && sub.blocked > 0 && ` · ${sub.blocked} bloqueada(s)`}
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
                    <h3 className="mb-2 flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
                      {section.label}
                      <Link href={section.href} className="font-bold normal-case tracking-normal text-yellow-800 hover:underline dark:text-calango">
                        Abrir
                      </Link>
                    </h3>
                    {section.items.length === 0 ? (
                      <EmptyLine>{section.emptyText}</EmptyLine>
                    ) : (
                      <ul className="space-y-1.5">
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
                                <span className="block truncate text-xs text-neutral-500 dark:text-neutral-400" title={item.detail}>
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
              <EmptyLine>Nenhum evento, prazo, lembrete ou competição próximo registrado.</EmptyLine>
            ) : (
              <ul className="space-y-2">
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
                          <span className="block truncate text-xs text-neutral-500 dark:text-neutral-400">
                            {item.detail}{item.overdue ? ' · vencido' : ''}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                      {fmtDateTime(item.at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {announcements.length > 0 && (
              <div className="mt-4 border-t border-neutral-100 pt-3 dark:border-carbon-800">
                <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
                  <Megaphone size={13} aria-hidden /> Comunicados fixados e recentes
                </h3>
                <ul className="space-y-1.5">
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
                            <span className="block truncate text-xs text-neutral-500 dark:text-neutral-400">
                              {announcement.detail}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-neutral-400">{fmtDate(announcement.at)}</span>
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
              <EmptyLine>Nenhuma atividade registrada ainda nos módulos que você pode ver.</EmptyLine>
            ) : (
              <ul className="space-y-2">
                {derived.activity.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 text-sm">
                    <span className="min-w-0">
                      <Pill>{item.kind}</Pill>{' '}
                      <Link href={item.href} className="font-medium hover:text-yellow-800 hover:underline dark:hover:text-calango">
                        {item.title}
                      </Link>
                      {item.detail && (
                        <span className="block truncate text-xs text-neutral-500 dark:text-neutral-400" title={item.detail}>
                          {item.detail}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-xs text-neutral-400">{fmtDateTime(item.at)}</span>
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
            {!finance.hasRecords ? (
              <EmptyLine>Nenhum lançamento financeiro cadastrado.</EmptyLine>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-2">
                  {[
                    ['Saldo realizado', fmtMoney(finance.saldoRealizado)],
                    ['Receitas realizadas', fmtMoney(finance.receitasRealizadas)],
                    ['Despesas realizadas', fmtMoney(finance.despesasRealizadas)],
                    [
                      `Previstos (${finance.previstosCount})`,
                      fmtMoney(finance.previstosNet),
                    ],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                      <dt className="text-[11px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
                        {label}
                      </dt>
                      <dd className="mt-0.5 font-display text-2xl font-bold leading-none text-neutral-900 dark:text-neutral-50">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
                  Saldo só de lançamentos realizados; previstos não entram no saldo.
                  {finance.nextDue && (
                    <> Próxima despesa prevista: {finance.nextDue.description} —{' '}
                      {fmtMoney(finance.nextDue.amount)} em {fmtDate(finance.nextDue.dueAt)}.</>
                  )}
                </p>
              </>
            )}
          </WidgetShell>
        );
      }
      default:
        return null;
    }
  };

  return (
    <div>
      <PageHeader
        title="Dashboard"
        status="completo"
        description={`Visão inteligente da CalangoTec Baja${mode === 'demo' ? ' (dados de demonstração [DEMO])' : ''} — preset ${preset.label}, tudo derivado dos registros cadastrados.`}
        actions={(
          <>
            <AskCaliButton
              contextKind="geral"
              contextLabel="Dashboard"
              question="O que está atrasado ou bloqueado na equipe?"
            />
            <button
              type="button"
              className={customizing ? btnPrimary : btnGhost}
              aria-expanded={customizing}
              onClick={() => setCustomizing((v) => !v)}
            >
              <SlidersHorizontal size={16} aria-hidden /> Personalizar
            </button>
          </>
        )}
      />

      {/* Bloco A — saudação compacta. Mascote oficial inteiro: proporção
          real do arquivo (714×1321) com object-contain, sem corte de
          cabeça/corpo e sem ocupar a tela. */}
      <div className={`${cardCls} mb-4 flex items-center gap-3 px-4 py-3 sm:gap-4`}>
        <Image
          src="/mascote-calangotec.png"
          alt="Mascote da CalangoTec"
          width={714}
          height={1321}
          className="h-24 w-auto shrink-0 object-contain sm:h-28"
          priority
        />
        <div className="min-w-0 flex-1">
          <p className="font-display text-xl font-bold uppercase tracking-wide text-neutral-900 dark:text-neutral-50 sm:text-2xl">
            {greeting.greeting}, {greeting.firstName}. Bora acelerar?
          </p>
          <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400">
            {greeting.roleLabels.join(' · ')}
            {greeting.season && <> · {greeting.season.name} ({greeting.season.year})</>}
            {greeting.prototype && (
              <> · Protótipo atual: <strong className="text-neutral-800 dark:text-neutral-100">
                {greeting.prototype.name}
              </strong> ({greeting.prototype.status})</>
            )}
            {!greeting.season && !greeting.prototype && ' · Temporada e protótipo ainda não cadastrados.'}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {greeting.pending.length === 0 ? (
              <Pill tone="green">Sem pendências pessoais registradas</Pill>
            ) : greeting.pending.map((pending) => (
              <Link key={pending.label} href={resolveLegacyHref(pending.href)}>
                <Pill tone={pending.tone}>{pending.count} {pending.label}</Pill>
              </Link>
            ))}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {greeting.shortcuts.map((shortcut, index) => (
              <Link
                key={shortcut.href}
                href={shortcut.href}
                className={index === 0
                  ? 'inline-flex items-center rounded-lg bg-calango px-3 py-1.5 text-xs font-bold text-black transition hover:bg-calango-light'
                  : 'inline-flex items-center rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 transition hover:border-calango-dark dark:border-carbon-700 dark:text-neutral-300'}
              >
                {shortcut.label}
              </Link>
            ))}
          </div>
        </div>
      </div>

      {customizing && (
        <section
          aria-label="Personalizar dashboard"
          className={`${cardCls} mb-4 border-calango/50 p-4`}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold uppercase tracking-wide">
                Personalizar widgets
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Preset {preset.label} · ordem e visibilidade salvas só para você,
                neste navegador. Ocultar não muda permissão nenhuma.
              </p>
            </div>
            <button
              type="button"
              className={btnGhost}
              onClick={() => {
                savePrefs(defaultPrefs(available));
                toast(`Layout padrão do preset ${preset.label} restaurado.`);
              }}
            >
              <RotateCcw size={15} aria-hidden /> Restaurar padrão
            </button>
          </div>
          <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
            {effectivePrefs.order.filter((id) => available.includes(id)).map((id) => {
              const hidden = effectivePrefs.hidden.includes(id);
              const visibleIndex = visible.indexOf(id);
              return (
                <li key={id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="min-w-48 flex-1">
                    <span className={`block text-sm font-semibold ${hidden ? 'text-neutral-400 line-through' : ''}`}>
                      {WIDGET_LABELS[id]}
                    </span>
                    <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                      {WIDGET_DESCRIPTIONS[id]}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="rounded-lg border border-neutral-300 p-1.5 disabled:opacity-40 dark:border-carbon-700"
                    aria-label={`Mover ${WIDGET_LABELS[id]} para cima`}
                    disabled={hidden || visibleIndex <= 0}
                    onClick={() => savePrefs(moveWidget(effectivePrefs, id, -1))}
                  >
                    <ArrowUp size={15} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="rounded-lg border border-neutral-300 p-1.5 disabled:opacity-40 dark:border-carbon-700"
                    aria-label={`Mover ${WIDGET_LABELS[id]} para baixo`}
                    disabled={hidden || visibleIndex < 0 || visibleIndex >= visible.length - 1}
                    onClick={() => savePrefs(moveWidget(effectivePrefs, id, 1))}
                  >
                    <ArrowDown size={15} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs font-bold dark:border-carbon-700"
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
        <div className={`${cardCls} flex flex-wrap items-center gap-3 p-4`}>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            Todos os widgets estão ocultos na sua personalização.
          </p>
          <button
            type="button"
            className={btnPrimary}
            onClick={() => savePrefs(defaultPrefs(available))}
          >
            <RotateCcw size={15} aria-hidden /> Restaurar padrão {preset.label}
          </button>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {visible.map((id) => <div key={id} className="contents">{renderWidget(id)}</div>)}
        </div>
      )}
    </div>
  );
}
