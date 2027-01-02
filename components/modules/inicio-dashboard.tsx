'use client';

import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowDown, ArrowUp, BellRing, Cake, CalendarDays, CheckCircle2,
  Eye, EyeOff, Flag, ListChecks, Pin, Radar, RotateCcw,
  SlidersHorizontal, Trophy, Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  agenda, availableWidgets, birthdayStrip, defaultPrefs, financeSummary,
  followingDeadlines, greetingContext, moveWidget, nextMilestone,
  parsePrefs, precisaDeVoce, prefsStorageKey, presetForRoles, radar,
  teamSupportLine, toggleWidget, visibleWidgets, WIDGET_DESCRIPTIONS,
  WIDGET_LABELS, type DashboardInput, type DashboardPrefs,
  type DashboardWidgetId, type PrecisaItem, type RadarSubsystem,
} from '@/lib/dashboard';
import { macroSummary } from '@/lib/cronogramas';
import { readPref, writePref } from '@/lib/preferences';
import { pendingRegistrationsCount } from '@/lib/cadastros-pendentes';
import { fmtDate, fmtDateTime, fmtMoney } from '@/lib/format';
import { resolveLegacyHref } from '@/lib/nav';
import { canHierarquia as can } from '@/lib/hierarquia';
import {
  ASSINATURAS_DEMO_KEY, dueSoonCount, normalizeCampaign,
  normalizeParticipant, type AssinaturasState,
} from '@/lib/assinaturas';
import {
  FORMULARIOS_DEMO_KEY, dueSoonForms, normalizeAudience,
  normalizeAudienceGroup, normalizeForm, normalizeMark,
  type FormulariosState,
} from '@/lib/formularios';
import { useHub } from '@/lib/store';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { Permission } from '@/lib/types';
import { btnGhost, cardCls, chipCls } from '../ui';
import { Pill, SubsystemDot } from './shared';

// Dashboard do Início em três faixas (revisão I1 a I4, 2026-12-30):
// Precisa de você, O carro e o prazo, Equipe agora (Radar), com Agenda
// curta, aniversários em faixa fina e Financeiro em linha oculta por
// padrão. Toda a derivação vive em lib/dashboard.ts (funções puras
// testadas em scripts/test-dashboard.mjs e
// scripts/test-personalizacao.mjs); aqui só apresentação e
// personalização de ordem e visibilidade. Bloco sem permissão não
// existe na tela nem no painel: personalizar nunca concede acesso.
// Atividade recente mora em Administração e não volta para cá.

const WIDGET_ICONS: Record<DashboardWidgetId, ReactNode> = {
  precisa: <ListChecks size={17} aria-hidden />,
  carro: <Flag size={17} aria-hidden />,
  radar: <Radar size={17} aria-hidden />,
  agenda: <CalendarDays size={17} aria-hidden />,
  financeiro: <Wallet size={17} aria-hidden />,
  aniversarios: <Cake size={17} aria-hidden />,
};

const AGENDA_KIND_LABELS: Record<string, string> = {
  evento: 'Evento', reuniao: 'Reunião', prazo: 'Prazo', lembrete: 'Lembrete',
};

function WidgetShell({
  id, subtitle, href, hrefLabel, children,
}: {
  id: DashboardWidgetId; subtitle?: string; href?: string; hrefLabel?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={WIDGET_LABELS[id]} className={`${cardCls} density-card`}>
      <div className="mb-2 flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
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

function PrecisaChip({ item }: { item: PrecisaItem }) {
  const toneCls = item.tone === 'red'
    ? 'border-red-500/50 bg-red-500/10 text-red-700 hover:border-red-500 dark:text-red-300'
    : item.tone === 'yellow'
      ? 'border-amber-500/60 bg-amber-500/10 text-yellow-800 hover:border-amber-500 dark:text-calango'
      : 'border-neutral-300 text-neutral-700 hover:border-neutral-500 hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white';
  return (
    <Link
      href={resolveLegacyHref(item.href)}
      className={`density-target inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold transition ${toneCls}`}
    >
      <strong>{item.count}</strong> {item.label}
    </Link>
  );
}

// Contagem de assinaturas vencendo (0073, D5): só as pendências
// próprias vencendo em até 3 dias ou atrasadas, para entrar na faixa
// Precisa de você na ordem de urgência. Sem lista e sem conteúdo de
// documento no Início. Leitura por demanda, fora do store global;
// null = ainda não se sabe (carregando ou leitura falhou), e a faixa
// não declara calma sem saber. Sem a migration, a leitura falha e a
// contagem simplesmente não entra.
function useAssinaturasDueCount(enabled: boolean): number | null {
  const { mode, currentUser } = useHub();
  const userId = currentUser?.id ?? null;
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    setCount(null);
    if (!enabled || !userId) return;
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
        else if (alive) setCount(0);
      } catch { if (alive) setCount(0); }
      return () => { alive = false; };
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    void (async () => {
      const participants = await supabase.from('signature_participants')
        .select('*').eq('member_id', userId).limit(200);
      if (!alive || participants.error) return;
      if (!participants.data?.length) { setCount(0); return; }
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
  }, [enabled, mode, userId]);
  return count;
}

// Contagem de formulários vencendo (0085 e P2): mesma leitura por
// demanda das assinaturas, só os com a janela da pessoa aberta, sem
// resposta dela e fechando para o grupo dela em até 3 dias. Quem
// aguarda abertura, foi retirado ou já encerrou para o grupo não
// entra. Sem conteúdo de resposta nem público alheio no Início: só
// a própria linha e o próprio grupo.
function useFormulariosDueCount(enabled: boolean): number | null {
  const { mode, currentUser } = useHub();
  const userId = currentUser?.id ?? null;
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    setCount(null);
    if (!enabled || !userId) return;
    const compute = (state: FormulariosState) => {
      if (alive) {
        setCount(dueSoonForms(
          state.forms, state.audience, state.marks, userId,
          new Date(), state.audience_groups ?? []));
      }
    };
    if (mode === 'demo') {
      try {
        const raw = window.localStorage.getItem(FORMULARIOS_DEMO_KEY);
        if (raw) compute(JSON.parse(raw) as FormulariosState);
        else if (alive) setCount(0);
      } catch { if (alive) setCount(0); }
      return () => { alive = false; };
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    void (async () => {
      const audience = await supabase.from('form_audience')
        .select('*').eq('member_id', userId).limit(200);
      if (!alive || audience.error) return;
      if (!audience.data?.length) { setCount(0); return; }
      const ids = [...new Set(audience.data.map(
        (row) => String((row as Record<string, unknown>).form_id)))];
      const [forms, marks, groups] = await Promise.all([
        supabase.from('form_surveys').select('*').in('id', ids).limit(200),
        supabase.from('form_response_marks').select('*')
          .eq('member_id', userId).limit(200),
        supabase.from('form_audience_groups').select('*')
          .in('form_id', ids).limit(200),
      ]);
      if (!alive || forms.error || marks.error) return;
      const ownAudience = audience.data.map(
        (row) => normalizeAudience(row as Record<string, unknown>));
      const ownGroupIds = new Set(ownAudience
        .map((row) => row.group_id).filter(Boolean));
      compute({
        templates: [], responses: [], drafts: [], slot_claims: [],
        progress_events: [], action_links: [], quiz_keys: [],
        collaborators: [], question_bank: [], quiz_scores: [],
        forms: (forms.data ?? []).map(
          (row) => normalizeForm(row as Record<string, unknown>)),
        audience: ownAudience,
        // Só o próprio grupo: público alheio não entra no Início.
        // Grupo ilegível cai no ritmo geral, sem inventar janela.
        audience_groups: groups.error ? []
          : (groups.data ?? [])
            .map((row) => normalizeAudienceGroup(
              row as Record<string, unknown>))
            .filter((group) => ownGroupIds.has(group.id)),
        marks: (marks.data ?? []).map(
          (row) => normalizeMark(row as Record<string, unknown>)),
      });
    })();
    return () => { alive = false; };
  }, [enabled, mode, userId]);
  return count;
}

function RadarSubsystemLine({
  sub, canSeeTasks,
}: { sub: RadarSubsystem; canSeeTasks: boolean }) {
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <Link
        href={sub.href}
        className="flex min-w-0 items-center gap-1.5 font-semibold hover:text-yellow-800 dark:hover:text-calango"
      >
        <SubsystemDot subsystemId={sub.id} size={10} />
        <span className="truncate">{sub.name}</span>
        {sub.mine && <Pill tone="yellow">seu</Pill>}
      </Link>
      {canSeeTasks && (
        <span className="text-xs text-neutral-600 dark:text-neutral-400">
          {sub.total === 0 ? 'Sem tarefas no recorte' : `${sub.done}/${sub.total} ${sub.done === 1 ? 'concluída' : 'concluídas'}`}
        </span>
      )}
      {canSeeTasks && sub.overdue > 0 && (
        <Pill tone="red">{sub.overdue} em atraso</Pill>
      )}
      {canSeeTasks && sub.blocked > 0 && (
        <Pill tone="yellow">
          {sub.blocked} {sub.blocked === 1 ? 'bloqueada' : 'bloqueadas'}
        </Pill>
      )}
    </li>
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
  const [prefs, setPrefs] = useState<DashboardPrefs | null>(null);
  const [showOtherSubsystems, setShowOtherSubsystems] = useState(false);

  const preset = useMemo(
    () => presetForRoles(currentUser?.roles ?? []),
    [currentUser?.roles],
  );
  const available = useMemo(
    () => availableWidgets((p: Permission) => can(currentUser, p), preset),
    [currentUser, preset],
  );
  const availableKey = available.join(',');
  const assinaturasDue = useAssinaturasDueCount(available.includes('precisa'));
  const formulariosDue = useFormulariosDueCount(available.includes('precisa'));

  // Personalização por usuário neste navegador: só ordem e ocultos dos
  // blocos, sem dado da equipe. A preferência antiga migra na leitura
  // (ids antigos e visão padrão virando a configuração atual) e é
  // regravada já no formato novo. Falha de localStorage (modo privado)
  // mantém tudo só nesta sessão.
  useEffect(() => {
    if (!currentUser) return;
    const availableNow = availableKey.split(',').filter(Boolean) as DashboardWidgetId[];
    const migrated = parsePrefs(readPref(prefsStorageKey(currentUser.id)), availableNow);
    setPrefs(migrated);
    writePref(prefsStorageKey(currentUser.id), JSON.stringify(migrated));
  }, [currentUser?.id, availableKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const savePrefs = (next: DashboardPrefs) => {
    setPrefs(next);
    if (currentUser) {
      writePref(prefsStorageKey(currentUser.id), JSON.stringify(next));
    }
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
      milestone: nextMilestone(input),
      following: followingDeadlines(input),
      radar: radar(input),
      teamLine: teamSupportLine(input),
      agenda: agenda(input),
      finance: financeSummary(input),
      birthdays: birthdayStrip(input),
    };
    // input é remontado a cada render; as dependências reais são estas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, currentUser, mode, pendingRegistrations, now]);

  const faixa = useMemo(() => {
    if (!input) return null;
    return precisaDeVoce(input, assinaturasDue, formulariosDue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, currentUser, mode, pendingRegistrations, now, assinaturasDue,
    formulariosDue]);

  if (!currentUser || !input || !derived || !faixa) return null;
  const effectivePrefs = prefs ?? defaultPrefs(available);
  const visible = visibleWidgets(effectivePrefs)
    .filter((id) => available.includes(id));
  const { greeting } = derived;
  const canSeeTasks = can(currentUser, 'projects.view');

  const renderWidget = (id: DashboardWidgetId) => {
    switch (id) {
      case 'precisa': {
        return (
          <WidgetShell id={id}>
            {faixa.items.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {faixa.items.map((item) => (
                  <PrecisaChip key={item.id} item={item} />
                ))}
              </div>
            ) : faixa.calm ? (
              <p className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 size={17} aria-hidden />
                Nada pendente para você agora.
              </p>
            ) : null}
            {faixa.openMine !== null && (
              <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                Contexto:{' '}
                <Link
                  href={faixa.openMineHref}
                  className="font-bold text-yellow-800 hover:underline dark:text-calango"
                >
                  {faixa.openMine} {faixa.openMine === 1
                    ? 'atividade sua aberta' : 'atividades suas abertas'}
                </Link>
              </p>
            )}
          </WidgetShell>
        );
      }
      case 'carro': {
        const milestone = derived.milestone;
        const prototype = greeting.prototype;
        const summary = prototype && prototype.status !== 'Aposentado' && canSeeTasks
          ? macroSummary({ prototype, projects: data.projects, tasks: data.tasks, now })
          : null;
        return (
          <WidgetShell
            id={id}
            href={canSeeTasks ? '/projetos?visao=macro' : undefined}
            hrefLabel="Cronograma macro"
          >
            {milestone ? (
              <div className="flex flex-wrap items-stretch gap-3">
                <div className="flex min-w-32 flex-col items-center justify-center rounded-lg bg-calango px-4 py-3 text-center text-black">
                  <span className="font-display text-4xl font-bold leading-none sm:text-5xl">{milestone.days}</span>
                  <span className="text-xs font-bold uppercase tracking-widest">
                    {milestone.days === 1 ? 'dia' : 'dias'}
                  </span>
                </div>
                <div className="min-w-0 flex-1 basis-48">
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
            ) : (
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
            )}
            {derived.following.length > 0 && (
              <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
                Depois:{' '}
                {derived.following.map((next, index) => (
                  <span key={next.id}>
                    {index > 0 && ' · '}
                    <Link
                      href={next.href}
                      className="font-semibold text-neutral-800 hover:text-yellow-800 hover:underline dark:text-neutral-100 dark:hover:text-calango"
                    >
                      {next.title}
                    </Link>
                    {' '}em {next.days} {next.days === 1 ? 'dia' : 'dias'} ({fmtDate(next.at)})
                  </span>
                ))}
              </p>
            )}
            {prototype && (
              <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-neutral-100 pt-3 text-sm text-neutral-600 dark:border-carbon-800 dark:text-neutral-400">
                <span>
                  Protótipo atual:{' '}
                  <strong className="text-neutral-900 dark:text-neutral-50">{prototype.name}</strong>
                  {' '}({prototype.status})
                </span>
                {summary && (
                  <>
                    <span>
                      {summary.daysToTarget === null
                        ? 'Sem data alvo confirmada no macro'
                        : summary.daysToTarget < 0
                          ? <>Data alvo passou há <strong className="text-red-600 dark:text-red-400">{Math.abs(summary.daysToTarget)} {Math.abs(summary.daysToTarget) === 1 ? 'dia' : 'dias'}</strong>{summary.targetDate ? ` (${fmtDate(summary.targetDate)})` : ''}</>
                          : <>Data alvo em <strong className="text-neutral-900 dark:text-neutral-50">{summary.daysToTarget} {summary.daysToTarget === 1 ? 'dia' : 'dias'}</strong>{summary.targetDate ? ` (${fmtDate(summary.targetDate)})` : ''}</>}
                    </span>
                    <span>
                      {summary.slackDays === null
                        ? 'Folga sem cálculo'
                        : <>Folga de{' '}
                          <strong className={summary.slackDays < 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-neutral-900 dark:text-neutral-50'}>
                            {summary.slackDays} {Math.abs(summary.slackDays) === 1 ? 'dia' : 'dias'}
                          </strong>
                        </>}
                    </span>
                    <span>
                      Frentes atrasadas:{' '}
                      <strong className={summary.lateFronts > 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-neutral-900 dark:text-neutral-50'}>
                        {summary.lateFronts} de {summary.fronts.length}
                      </strong>
                    </span>
                  </>
                )}
              </p>
            )}
          </WidgetShell>
        );
      }
      case 'radar': {
        const radarData = derived.radar;
        const shownSubsystems = radarData.collapseOthers && !showOtherSubsystems
          ? radarData.subsystems.filter((sub) => sub.mine)
          : radarData.subsystems;
        const otherCount = radarData.subsystems.filter((sub) => !sub.mine).length;
        return (
          <WidgetShell
            id={id}
            subtitle={canSeeTasks
              ? 'Concluídas sobre cadastradas, por subsistema.'
              : 'Seções conforme suas permissões.'}
          >
            {derived.teamLine.length > 0 && (
              <p className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-sm text-neutral-600 dark:text-neutral-400">
                <span className="font-bold text-neutral-800 dark:text-neutral-100">Equipe:</span>
                {derived.teamLine.map((indicator) => (
                  <Link
                    key={indicator.id}
                    href={resolveLegacyHref(indicator.href)}
                    className="hover:text-yellow-800 hover:underline dark:hover:text-calango"
                    aria-label={`${indicator.value} ${indicator.label}${indicator.hint ? `. ${indicator.hint}` : ''}`}
                  >
                    <strong className={indicator.tone === 'red'
                      ? 'text-red-600 dark:text-red-400'
                      : indicator.tone === 'yellow'
                        ? 'text-yellow-700 dark:text-calango'
                        : 'text-neutral-900 dark:text-neutral-50'}>
                      {indicator.value}
                    </strong>{' '}
                    {indicator.label}
                    {indicator.hint ? ` (${indicator.hint})` : ''}
                  </Link>
                ))}
              </p>
            )}
            {shownSubsystems.length > 0 && (
              <ul className="grid gap-x-5 gap-y-1.5 sm:grid-cols-2 xl:grid-cols-3">
                {shownSubsystems.map((sub) => (
                  <RadarSubsystemLine key={sub.id} sub={sub} canSeeTasks={canSeeTasks} />
                ))}
              </ul>
            )}
            {radarData.collapseOthers && (
              <button
                type="button"
                className="mt-2 inline-flex min-h-10 items-center text-xs font-bold text-yellow-800 hover:underline dark:text-calango"
                aria-expanded={showOtherSubsystems}
                onClick={() => setShowOtherSubsystems((v) => !v)}
              >
                {showOtherSubsystems
                  ? 'Ocultar os outros subsistemas'
                  : `Mostrar os outros ${otherCount} ${otherCount === 1 ? 'subsistema' : 'subsistemas'}`}
              </button>
            )}
            {radarData.sections.length > 0 && (
              <div className={`grid gap-4 md:grid-cols-2 ${radarData.subsystems.length ? 'mt-4 border-t border-neutral-100 pt-4 dark:border-carbon-800' : ''}`}>
                {radarData.sections.map((section) => (
                  <div key={section.id}>
                    <h3 className="mb-2 flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                      {section.label}
                      <Link href={section.href} className="font-bold normal-case tracking-normal text-yellow-800 hover:underline dark:text-calango">
                        Abrir
                      </Link>
                    </h3>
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
                    {section.rest > 0 && (
                      <Link
                        href={section.href}
                        className="mt-1 inline-flex min-h-10 items-center text-xs font-bold text-yellow-800 hover:underline dark:text-calango"
                      >
                        e mais {section.rest} {section.rest === 1 ? 'restante' : 'restantes'} na aba
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            )}
            {radarData.subsystems.length === 0 && radarData.sections.length === 0
              && derived.teamLine.length === 0 && (
              <EmptyLine>Nada no radar com suas permissões atuais.</EmptyLine>
            )}
          </WidgetShell>
        );
      }
      case 'agenda': {
        const agendaData = derived.agenda;
        const group = (label: string, items: typeof agendaData.today) => (
          items.length > 0 && (
            <div key={label}>
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                {label}
              </h3>
              <ul className="density-list">
                {items.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 text-sm">
                    <span className="flex min-w-0 items-start gap-2">
                      <Pill tone="neutral">
                        {item.kind === 'lembrete' && <BellRing size={11} aria-hidden />}
                        {AGENDA_KIND_LABELS[item.kind]}
                      </Pill>
                      <span className="min-w-0">
                        <Link href={item.href} className="font-medium hover:text-yellow-800 hover:underline dark:hover:text-calango">
                          {item.title}
                        </Link>
                        {item.detail && (
                          <span className="block truncate text-xs text-neutral-600 dark:text-neutral-400">
                            {item.detail}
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
            </div>
          )
        );
        return (
          <WidgetShell
            id={id}
            subtitle="Hoje e os próximos sete dias."
            href={can(currentUser, 'calendar.view')
              ? '/inicio?aba=calendario'
              : can(currentUser, 'announcements.view') ? '/inicio?aba=comunicados' : undefined}
            hrefLabel={can(currentUser, 'calendar.view') ? 'Calendário' : 'Comunicados'}
          >
            {agendaData.pinnedNew && (
              <p className="mb-3 flex items-center gap-1.5 text-sm">
                <Pin size={14} className="shrink-0 text-yellow-800 dark:text-calango" aria-hidden />
                <Link
                  href="/inicio?aba=comunicados"
                  className="font-semibold hover:text-yellow-800 hover:underline dark:hover:text-calango"
                >
                  {agendaData.pinnedNew.count === 1
                    ? `Comunicado fixado novo: ${agendaData.pinnedNew.title}`
                    : `${agendaData.pinnedNew.count} comunicados fixados novos`}
                </Link>
                <span className="text-xs text-neutral-600 dark:text-neutral-400">
                  {fmtDate(agendaData.pinnedNew.at)}
                </span>
              </p>
            )}
            {agendaData.today.length === 0 && agendaData.week.length === 0 ? (
              <EmptyLine>Nada hoje nem nos próximos sete dias.</EmptyLine>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {group('Hoje', agendaData.today)}
                {group('Esta semana', agendaData.week)}
              </div>
            )}
            {agendaData.rest > 0 && (can(currentUser, 'calendar.view') ? (
              <Link
                href="/inicio?aba=calendario"
                className="mt-2 inline-flex min-h-10 items-center text-xs font-bold text-yellow-800 hover:underline dark:text-calango"
              >
                e mais {agendaData.rest} {agendaData.rest === 1 ? 'item' : 'itens'} na janela, ver Calendário
              </Link>
            ) : (
              <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                e mais {agendaData.rest} {agendaData.rest === 1 ? 'item' : 'itens'} na janela
              </p>
            ))}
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
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral-600 dark:text-neutral-400">
                <span>
                  Saldo realizado:{' '}
                  <strong className="font-display text-xl font-bold text-neutral-900 dark:text-neutral-50">
                    {fmtMoney(finance.saldoRealizado)}
                  </strong>
                </span>
                {finance.unavailable ? (
                  <span>Receitas e despesas indisponíveis agora.</span>
                ) : (
                  <span>
                    Previstos ({finance.previstosCount}): {fmtMoney(finance.previstosNet)}
                  </span>
                )}
                {finance.nextDue && (
                  <span>
                    Próxima despesa prevista: {finance.nextDue.description},{' '}
                    {fmtMoney(finance.nextDue.amount)} em {fmtDate(finance.nextDue.dueAt)}.
                  </span>
                )}
                <span>Saldo só de realizados.</span>
              </p>
            )}
          </WidgetShell>
        );
      }
      case 'aniversarios': {
        const strip = derived.birthdays;
        const named = [...strip.today, ...strip.next7];
        return (
          <WidgetShell id={id} subtitle="Só dia e mês.">
            {named.length === 0 && strip.restOfMonth === 0 ? (
              <EmptyLine>Nenhum aniversário neste mês.</EmptyLine>
            ) : (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
                {named.map((item) => (
                  <span key={item.member_id} className="inline-flex items-center gap-1.5">
                    <Cake size={14} aria-hidden className="shrink-0 text-yellow-800 dark:text-calango" />
                    <Link
                      href={`/equipe/membros/${item.member_id}`}
                      className={`hover:text-yellow-800 hover:underline dark:hover:text-calango ${item.isToday ? 'font-bold' : 'font-medium'}`}
                    >
                      {item.name}
                    </Link>
                    {item.isToday
                      ? <Pill tone="yellow">hoje</Pill>
                      : <Pill>em {item.daysUntil}d</Pill>}
                    <span className="text-xs text-neutral-600 dark:text-neutral-400">
                      {String(item.day).padStart(2, '0')}/{String(item.month).padStart(2, '0')}
                    </span>
                  </span>
                ))}
                {strip.restOfMonth > 0 && (
                  <Link
                    href={strip.calendarHref}
                    className="inline-flex min-h-10 items-center font-bold text-yellow-800 hover:underline dark:text-calango"
                  >
                    e mais {strip.restOfMonth} {strip.restOfMonth === 1
                      ? 'aniversário' : 'aniversários'} neste mês
                  </Link>
                )}
              </p>
            )}
          </WidgetShell>
        );
      }
      default:
        return null;
    }
  };

  // Contexto só com o que é novo: temporada atual e protótipo atual
  // com status. O dashboard não tem filtro de ano nem de protótipo: é
  // sempre o recorte padrão. Cargo e selo já estão no perfil da topbar
  // e não repetem aqui. Pendência não mora mais na saudação: é a faixa
  // Precisa de você, uma contagem por destino.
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

  return (
    <div>
      {/* Saudação é o h1 único do Início: sem título Dashboard acima,
          sem pergunta pronta no cabeçalho e sem cartão pesado em
          volta. Mascote oficial inteiro, menor: proporção real do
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
          <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">
            {contextParts.map((part, index) => (
              <span key={index}>
                {index > 0 && ' · '}
                {part}
              </span>
            ))}
          </p>
        </div>
      </div>

      {customizing && (
        <section
          aria-label="Personalizar dashboard"
          className={`${cardCls} density-card mb-4`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-title text-xl">
                Personalizar dashboard
              </h2>
              <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Preset {preset.label} · salvo só para você, neste navegador.
                Personalizar não muda permissão. Densidade fica em Configurações.
              </p>
            </div>
            <button
              type="button"
              className={btnGhost}
              onClick={() => {
                savePrefs(defaultPrefs(available));
                toast(`Preset ${preset.label} restaurado.`);
              }}
            >
              <RotateCcw size={15} aria-hidden /> Restaurar preset {preset.label}
            </button>
          </div>

          <h3 className="mb-1 mt-5 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
            Blocos (ordem e visibilidade)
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
                    <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                      {WIDGET_DESCRIPTIONS[id]}
                    </span>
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
            Todos os blocos estão ocultos na sua personalização.
          </p>
          <button
            type="button"
            className={chipCls(false)}
            onClick={() => savePrefs(defaultPrefs(available))}
          >
            <RotateCcw size={15} aria-hidden /> Restaurar preset {preset.label}
          </button>
        </div>
      ) : (
        <div className="density-gap grid grid-cols-1 items-start xl:grid-cols-2">
          {visible.map((id) => <div key={id} className="contents">{renderWidget(id)}</div>)}
        </div>
      )}
    </div>
  );
}
