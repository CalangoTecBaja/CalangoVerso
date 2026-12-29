'use client';

// Cronogramas micro e macro (C1 a C5): visão macro do protótipo,
// quadro da semana com WIP e capacidade, linha de base do projeto e
// bloco do carro do Início. Um cadastro só: tudo lê projetos, tarefas
// e compras existentes. Lógica pura em lib/cronogramas.ts.

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  BASELINE_READING_LABELS, DEFAULT_INTEGRATION_MILESTONES,
  baselineExpected, baselineSnapshot, baselineStatus, civilDay,
  macroSummary, scheduleConfig, subsystemWipLimit,
  suggestedTargetCompetition, weekSummary,
} from '@/lib/cronogramas';
import { fmtDate } from '@/lib/format';
import { canHierarquia as can, singleRoleOf } from '@/lib/hierarquia';
import { colorForSubsystemId } from '@/lib/schedule';
import { useHub } from '@/lib/store';
import type { Project, Prototype, Task } from '@/lib/types';
import { btnGhost, btnPrimary, Field, inputCls } from '../ui';
import {
  CompactEmpty, IndicatorStrip, Pill, SectionBlock, useNames,
} from './shared';

const selectCls =
  'min-h-10 rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-carbon-700 dark:bg-carbon-850';

function catalogItems(
  data: ReturnType<typeof useHub>['data'],
): { id?: string; key: string; label: string; is_active: boolean }[] {
  if (data.schedule_milestone_catalog.length) {
    return [...data.schedule_milestone_catalog]
      .sort((a, b) => a.sort_order - b.sort_order);
  }
  // Demo ou ambiente sem a 0061: catálogo padrão declarado, sem fingir
  // que a edição está gravada.
  return DEFAULT_INTEGRATION_MILESTONES.map((item) => ({
    ...item, is_active: true,
  }));
}

// ---------------------------------------------------------------------------
// C2: linha do tempo macro do protótipo
// ---------------------------------------------------------------------------

export function MacroCronograma() {
  const hub = useHub();
  const { data, currentUser, selectedPrototypeId } = hub;
  const names = useNames();
  const canManage = can(currentUser, 'projects.manage');
  const role = singleRoleOf(currentUser);
  const isCommand = role === 'capitania' || role === 'vice-capitania';
  const activePrototypes = data.prototypes
    .filter((p) => p.status !== 'Aposentado');
  const [chosenId, setChosenId] = useState<string>('');
  const prototype = activePrototypes.find(
    (p) => p.id === (chosenId || selectedPrototypeId))
    ?? activePrototypes[0] ?? null;
  const [manualDate, setManualDate] = useState('');
  const [milestone, setMilestone] = useState({
    key: DEFAULT_INTEGRATION_MILESTONES[0].key as string, projectId: '', date: '',
  });
  const [catalogLabel, setCatalogLabel] = useState('');
  const catalog = catalogItems(data);
  const summary = useMemo(() => (prototype ? macroSummary({
    prototype, projects: data.projects, tasks: data.tasks,
  }) : null), [prototype, data.projects, data.tasks]);
  const suggestion = prototype
    ? suggestedTargetCompetition(
      prototype.id, data.competitions, data.competition_entries)
    : null;
  const looseTasks = data.tasks.filter(
    (t) => !t.project_id && t.status !== 'concluido').length;

  if (!prototype || !summary) {
    return (
      <SectionBlock title="Cronograma macro">
        <CompactEmpty
          title="Nenhum protótipo ativo."
          hint="Protótipo aposentado não ganha cronograma macro." />
      </SectionBlock>
    );
  }

  const confirmTarget = async (
    date: string, source: 'competicao' | 'manual',
    competitionId: string | null,
  ) => {
    const ok = await hub.updateRecord('prototypes', prototype.id, {
      target_date: date,
      target_source: source,
      target_competition_id: competitionId,
    });
    if (ok) hub.toast('Data alvo do carro confirmada.');
  };

  const createMilestone = async () => {
    const item = catalog.find((c) => c.key === milestone.key);
    const project = data.projects.find((p) => p.id === milestone.projectId)
      ?? summary.fronts[0]?.project;
    if (!item || !project || !milestone.date) {
      hub.toast('Escolha marco, frente e data do marco de integração.', 'erro');
      return;
    }
    const ok = await hub.addRecord('tasks', {
      title: item.label,
      project_id: project.id,
      subsystem_id: project.subsystem_id ?? null,
      status: 'a_fazer', priority: 'alta', assignee_ids: [],
      starts_at: null, due_at: `${milestone.date}T12:00:00.000Z`,
      is_milestone: true, integration_key: item.key,
      depends_on_ids: [], created_by: currentUser?.id,
    });
    if (ok) {
      hub.toast('Marco de integração criado na frente escolhida.');
      setMilestone({ ...milestone, date: '' });
    }
  };

  const addCatalogItem = async () => {
    const label = catalogLabel.trim();
    if (!label) return;
    const key = label.normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    if (!key || catalog.some((c) => c.key === key)) {
      hub.toast('Marco já existe no catálogo.', 'erro');
      return;
    }
    const ok = await hub.addRecord('schedule_milestone_catalog', {
      key, label, sort_order: catalog.length, is_active: true,
    });
    if (ok) {
      hub.toast('Marco incluído no catálogo de integração.');
      setCatalogLabel('');
    }
  };

  const starts = summary.fronts.map((f) => f.bar.start).filter(Boolean) as string[];
  const ends = summary.fronts.map((f) => f.bar.end).filter(Boolean) as string[];
  const rangeStart = starts.sort()[0] ?? summary.targetDate;
  const rangeEnd = [...ends, summary.targetDate].filter(Boolean).sort().pop();
  const spanDays = rangeStart && rangeEnd
    ? Math.max(1, (Date.parse(rangeEnd) - Date.parse(rangeStart)) / 86400000)
    : 1;
  const pct = (day: string | null) => (day && rangeStart
    ? Math.min(100, Math.max(0,
      ((Date.parse(day) - Date.parse(rangeStart)) / 86400000 / spanDays) * 100))
    : 0);

  return (
    <div className="space-y-5">
      <SectionBlock
        title={`Cronograma macro: ${prototype.name}`}
        subtitle="Barras montadas dos projetos ligados ao carro, sem digitar duas vezes."
        action={(
          <label className="flex items-center gap-1.5 text-sm">
            Protótipo
            <select aria-label="Protótipo do cronograma macro"
              className={selectCls} value={prototype.id}
              onChange={(e) => setChosenId(e.target.value)}>
              {activePrototypes.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
        )}
      >
        <IndicatorStrip
          label="Saúde do macro"
          items={[
            {
              label: 'Data alvo',
              value: summary.targetDate ? fmtDate(summary.targetDate) : 'Sem data',
              hint: summary.targetDate
                ? `${summary.daysToTarget} dias · ${summary.targetSource === 'competicao' ? 'competição confirmada' : 'manual declarada'}`
                : 'confirme a sugestão ou informe a data',
              tone: summary.daysToTarget !== null && summary.daysToTarget < 0
                ? 'red' : 'neutral',
            },
            {
              label: 'Próximo marco',
              value: summary.nextMilestone
                ? fmtDate(summary.nextMilestone.due_at) : 'Sem marco',
              hint: summary.nextMilestone?.title ?? 'crie o marco de integração',
            },
            {
              label: 'Marcos no prazo',
              value: `${summary.milestonesOnTime}/${summary.milestonesTotal}`,
              tone: summary.milestonesTotal
                && summary.milestonesOnTime < summary.milestonesTotal
                ? 'red' : 'green',
            },
            {
              label: 'Frentes atrasadas',
              value: summary.lateFronts,
              hint: `de ${summary.fronts.length} ${summary.fronts.length === 1 ? 'frente' : 'frentes'}`,
              tone: summary.lateFronts ? 'red' : 'green',
            },
            {
              label: 'Folga até a data alvo',
              value: summary.slackDays === null
                ? 'Sem cálculo' : `${summary.slackDays} dias`,
              hint: summary.openWorkEnd
                ? `trabalho aberto datado termina em ${fmtDate(summary.openWorkEnd)}`
                : 'sem tarefa aberta datada nas frentes',
              tone: summary.slackDays !== null && summary.slackDays < 0
                ? 'red' : 'neutral',
            },
          ]}
        />

        {canManage && (
          <div className="mb-4 grid gap-3 rounded-xl border border-neutral-200 p-3 dark:border-carbon-700 lg:grid-cols-2">
            <div className="space-y-2">
              <h3 className="text-sm font-bold">Data alvo do carro</h3>
              {suggestion?.starts_at ? (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Sugestão da competição ligada: {suggestion.name} em{' '}
                  {fmtDate(suggestion.starts_at)}. Nada grava sem confirmar.
                </p>
              ) : (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Sem competição futura ligada para sugerir a data.
                </p>
              )}
              <div className="flex flex-wrap items-end gap-2">
                {suggestion?.starts_at && (
                  <button type="button" className={btnPrimary}
                    onClick={() => void confirmTarget(
                      civilDay(suggestion.starts_at) as string,
                      'competicao', suggestion.id)}>
                    Confirmar data da competição
                  </button>
                )}
                <Field label="Ou data manual">
                  <input type="date" className={inputCls} value={manualDate}
                    onChange={(e) => setManualDate(e.target.value)} />
                </Field>
                <button type="button" className={btnGhost}
                  disabled={!manualDate}
                  onClick={() => void confirmTarget(manualDate, 'manual', null)}>
                  Confirmar manual
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-bold">Marco de integração</h3>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Marco">
                  <select className={inputCls} value={milestone.key}
                    onChange={(e) => setMilestone({ ...milestone, key: e.target.value })}>
                    {catalog.filter((c) => c.is_active).map((c) => (
                      <option key={c.key} value={c.key}>{c.label}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Frente">
                  <select className={inputCls}
                    value={milestone.projectId || summary.fronts[0]?.project.id || ''}
                    onChange={(e) => setMilestone({ ...milestone, projectId: e.target.value })}>
                    {summary.fronts.map((f) => (
                      <option key={f.project.id} value={f.project.id}>
                        {f.project.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Data">
                  <input type="date" className={inputCls} value={milestone.date}
                    onChange={(e) => setMilestone({ ...milestone, date: e.target.value })} />
                </Field>
                <button type="button" className={btnGhost}
                  onClick={() => void createMilestone()}>
                  Criar marco
                </button>
              </div>
              {isCommand && (
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Novo marco no catálogo (Capitania)">
                    <input className={inputCls} value={catalogLabel}
                      placeholder="Ex.: Freios sangrados"
                      onChange={(e) => setCatalogLabel(e.target.value)} />
                  </Field>
                  <button type="button" className={btnGhost}
                    onClick={() => void addCatalogItem()}>
                    Incluir no catálogo
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {summary.fronts.length === 0 ? (
          <CompactEmpty
            title="Nenhuma frente ligada a este protótipo."
            hint="Ligue projetos ao carro ou crie o projeto de uma ideia aprovada do RIC." />
        ) : (
          <ul className="space-y-3">
            {summary.fronts.map((front) => (
              <li key={front.project.id} className="text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/projetos/${front.project.id}`}
                    className="font-semibold hover:text-yellow-800 dark:hover:text-calango">
                    {front.project.name}
                  </Link>
                  <span className="text-xs text-neutral-600 dark:text-neutral-400">
                    {names.subsystem(front.project.subsystem_id)}
                    {' · '}{front.progress.done}/{front.progress.total} tarefas
                    {' · '}{Math.round(front.progress.ratio * 100)}% ponderado
                    {front.bar.start && front.bar.end
                      ? ` · ${fmtDate(front.bar.start)} a ${fmtDate(front.bar.end)}`
                      : ' · sem datas, fora da barra'}
                    {front.bar.source === 'projeto' ? ' · datas do projeto' : ''}
                  </span>
                  {front.overdue > 0 && (
                    <Pill tone="red">{front.overdue} em atraso</Pill>
                  )}
                  {front.blocked > 0 && (
                    <Pill tone="yellow">{front.blocked} bloqueadas</Pill>
                  )}
                </div>
                <div className="relative mt-1 h-4 rounded bg-neutral-100 dark:bg-carbon-800"
                  role="img"
                  aria-label={`Barra de ${front.project.name}`}>
                  {front.bar.start && front.bar.end && (
                    <div className="absolute top-0 h-4 rounded"
                      style={{
                        left: `${pct(front.bar.start)}%`,
                        width: `${Math.max(2, pct(front.bar.end) - pct(front.bar.start))}%`,
                        backgroundColor: colorForSubsystemId(
                          data.subsystems, front.project.subsystem_id),
                        opacity: 0.85,
                      }} />
                  )}
                  {summary.targetDate && (
                    <div className="absolute top-0 h-4 w-0.5 bg-red-600"
                      style={{ left: `${pct(summary.targetDate)}%` }}
                      title={`Data alvo ${fmtDate(summary.targetDate)}`} />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-neutral-600 dark:text-neutral-400">
          {summary.undatedFronts > 0
            ? `${summary.undatedFronts} frente(s) sem datas, declaradas fora da barra. `
            : ''}
          {looseTasks > 0
            ? `${looseTasks} tarefa(s) aberta(s) sem projeto, fora do macro.`
            : 'Nenhuma tarefa aberta fora de projeto.'}
        </p>
        {summary.integrationMilestones.length > 0 && (
          <div className="mt-3">
            <h3 className="text-sm font-bold">Marcos de integração</h3>
            <ul className="mt-1 flex flex-wrap gap-1.5 text-xs">
              {summary.integrationMilestones.map((task) => (
                <li key={task.id}>
                  <Pill tone={task.status === 'concluido' ? 'green' : 'yellow'}>
                    ◆ {task.title} · {fmtDate(task.due_at)}
                  </Pill>
                </li>
              ))}
            </ul>
          </div>
        )}
      </SectionBlock>
    </div>
  );
}

// ---------------------------------------------------------------------------
// C4: quadro da semana, WIP e capacidade
// ---------------------------------------------------------------------------

export function SemanaCronograma() {
  const hub = useHub();
  const { data, currentUser } = hub;
  const names = useNames();
  const canManage = can(currentUser, 'projects.manage');
  const summary = useMemo(() => weekSummary({
    tasks: data.tasks,
    settings: data.schedule_settings,
    wipLimits: data.subsystem_wip_limits,
  }), [data.tasks, data.schedule_settings, data.subsystem_wip_limits]);
  const config = scheduleConfig(data.schedule_settings);
  const [settingsForm, setSettingsForm] = useState({
    weekStartDay: String(config.weekStartDay),
    personWipLimit: String(config.personWipLimit),
  });
  const [wipForm, setWipForm] = useState<Record<string, string>>({});

  const toggleCommitment = async (task: Task) => {
    const committed = civilDay(task.committed_week_start) === summary.window.start;
    const ok = await hub.updateRecord('tasks', task.id, {
      committed_week_start: committed ? null : summary.window.start,
    });
    if (ok) {
      hub.toast(committed
        ? 'Tarefa fora do compromisso da semana.'
        : 'Tarefa no compromisso da semana.');
    }
  };

  const saveSettings = async () => {
    const payload = {
      week_start_day: Number(settingsForm.weekStartDay),
      person_wip_limit: Number(settingsForm.personWipLimit),
      updated_by: currentUser?.id ?? null,
    };
    const existing = data.schedule_settings[0];
    const ok = existing
      ? await hub.updateRecord('schedule_settings', existing.id, payload)
      : await hub.addRecord('schedule_settings', payload);
    if (ok) hub.toast('Cadência da semana salva.');
  };

  const saveWip = async (subsystemId: string) => {
    const limit = Number(wipForm[subsystemId]);
    if (!Number.isInteger(limit) || limit < 1) {
      hub.toast('Limite de WIP precisa ser inteiro a partir de 1.', 'erro');
      return;
    }
    const existing = data.subsystem_wip_limits
      .find((l) => l.subsystem_id === subsystemId);
    const ok = existing
      ? await hub.updateRecord('subsystem_wip_limits', existing.id, {
        wip_limit: limit, updated_by: currentUser?.id ?? null,
      })
      : await hub.addRecord('subsystem_wip_limits', {
        subsystem_id: subsystemId, wip_limit: limit,
        updated_by: currentUser?.id ?? null,
      });
    if (ok) hub.toast('Limite de WIP do subsistema salvo.');
  };

  const taskRow = (task: Task, showCommit = true) => (
    <li key={task.id}
      className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
      <span className="min-w-48 flex-1">
        <span className="font-medium">{task.title}</span>
        <span className="block text-xs text-neutral-600 dark:text-neutral-400">
          {names.subsystem(task.subsystem_id)}
          {task.project_id ? ` · ${names.project(task.project_id)}` : ' · sem projeto'}
          {task.due_at ? ` · prazo ${fmtDate(task.due_at)}` : ' · sem prazo'}
          {' · '}{task.assignee_ids.map((id) => names.member(id)).join(', ')
            || 'sem responsável'}
        </span>
      </span>
      {showCommit && canManage && (
        <button type="button" className={btnGhost}
          onClick={() => void toggleCommitment(task)}>
          {civilDay(task.committed_week_start) === summary.window.start
            ? 'Tirar do compromisso' : 'Comprometer'}
        </button>
      )}
    </li>
  );

  return (
    <div className="space-y-5">
      <SectionBlock
        title="Quadro da semana"
        subtitle={`${fmtDate(summary.window.start)} a ${fmtDate(summary.window.end)} · compromisso escolhido na reunião, sem cerimônia no sistema.`}
      >
        <IndicatorStrip
          label="Semana"
          items={[
            { label: 'Compromisso', value: summary.committed.length },
            {
              label: 'Bloqueadas', value: summary.blocked.length,
              tone: summary.blocked.length ? 'yellow' : 'neutral',
            },
            { label: 'Vencendo na semana', value: summary.dueThisWeek.length },
            {
              label: 'Concluídas na semana',
              value: summary.doneThisWeek.length, tone: 'green',
            },
          ]}
        />
        <div className="grid gap-5 lg:grid-cols-2">
          <div>
            <h3 className="text-sm font-bold">Compromisso da semana</h3>
            {summary.committed.length === 0
              ? <CompactEmpty title="Nenhum compromisso escolhido ainda." />
              : <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
                {summary.committed.map((t) => taskRow(t))}
              </ul>}
            <h3 className="mt-4 text-sm font-bold">Bloqueadas</h3>
            {summary.blocked.length === 0
              ? <CompactEmpty title="Nenhuma tarefa bloqueada." />
              : <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
                {summary.blocked.slice(0, 12).map((t) => taskRow(t))}
              </ul>}
          </div>
          <div>
            <h3 className="text-sm font-bold">Vencendo na semana</h3>
            {summary.dueThisWeek.length === 0
              ? <CompactEmpty title="Nada vencendo nesta semana fora do compromisso." />
              : <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
                {summary.dueThisWeek.slice(0, 12).map((t) => taskRow(t))}
              </ul>}
            <h3 className="mt-4 text-sm font-bold">
              Em andamento por subsistema (WIP)
            </h3>
            {summary.wip.length === 0
              ? <CompactEmpty title="Nada em andamento agora." />
              : (
                <ul className="space-y-1.5 text-sm">
                  {summary.wip.map((row) => (
                    <li key={row.subsystemId ?? 'sem'}
                      className="flex flex-wrap items-center gap-2">
                      <span className="min-w-40 flex-1">
                        {names.subsystem(row.subsystemId)}
                      </span>
                      <Pill tone={row.over ? 'red' : 'neutral'}>
                        {row.doing} de {row.limit} em andamento
                      </Pill>
                      {row.over && (
                        <span className="text-xs text-red-700 dark:text-red-300">
                          acima do limite, aviso sem trava
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            <h3 className="mt-4 text-sm font-bold">Capacidade da semana</h3>
            {summary.capacity.length === 0
              ? <CompactEmpty title="Nenhuma tarefa aberta com responsável." />
              : (
                <ul className="space-y-1.5 text-sm">
                  {summary.capacity.slice(0, 12).map((row) => (
                    <li key={row.memberId}
                      className="flex flex-wrap items-center gap-2">
                      <span className="min-w-40 flex-1">
                        {names.member(row.memberId)}
                      </span>
                      <span className="text-xs text-neutral-600 dark:text-neutral-400">
                        {row.open} abertas · {row.doing} em andamento ·{' '}
                        {row.dueThisWeek} vencendo na semana
                      </span>
                      {row.overPersonLimit && (
                        <Pill tone="red">
                          acima de {config.personWipLimit} em andamento
                        </Pill>
                      )}
                    </li>
                  ))}
                </ul>
              )}
          </div>
        </div>
      </SectionBlock>

      {canManage && (
        <SectionBlock
          title="Cadência e limites"
          subtitle="Liderança configura. Limite é aviso visual, nunca trava a pessoa no meio do trabalho."
        >
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Dia de virada da semana">
              <select className={inputCls} value={settingsForm.weekStartDay}
                onChange={(e) => setSettingsForm({
                  ...settingsForm, weekStartDay: e.target.value,
                })}>
                {['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
                  .map((label, day) => (
                    <option key={day} value={day}>{label}</option>
                  ))}
              </select>
            </Field>
            <Field label="Em andamento por pessoa">
              <input type="number" min={1} className={inputCls}
                value={settingsForm.personWipLimit}
                onChange={(e) => setSettingsForm({
                  ...settingsForm, personWipLimit: e.target.value,
                })} />
            </Field>
            <button type="button" className={btnPrimary}
              onClick={() => void saveSettings()}>
              Salvar cadência
            </button>
          </div>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {data.subsystems.filter((s) => s.is_active).map((subsystem) => (
              <li key={subsystem.id}
                className="flex flex-wrap items-end gap-2 text-sm">
                <span className="min-w-36 flex-1 font-medium">
                  {subsystem.name}
                  <span className="block text-xs font-normal text-neutral-600 dark:text-neutral-400">
                    limite atual {subsystemWipLimit(
                      subsystem.id, data.subsystem_wip_limits)}
                  </span>
                </span>
                <input type="number" min={1} aria-label={`WIP de ${subsystem.name}`}
                  className={`${inputCls} w-24`}
                  value={wipForm[subsystem.id] ?? ''}
                  placeholder={String(subsystemWipLimit(
                    subsystem.id, data.subsystem_wip_limits))}
                  onChange={(e) => setWipForm({
                    ...wipForm, [subsystem.id]: e.target.value,
                  })} />
                <button type="button" className={btnGhost}
                  onClick={() => void saveWip(subsystem.id)}>
                  Salvar
                </button>
              </li>
            ))}
          </ul>
        </SectionBlock>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// C3: linha de base na página do projeto
// ---------------------------------------------------------------------------

export function BaselineProjeto({ project }: { project: Project }) {
  const hub = useHub();
  const { data, currentUser } = hub;
  const names = useNames();
  const canManage = can(currentUser, 'projects.manage');
  const baselines = data.project_baselines
    .filter((b) => b.project_id === project.id)
    .sort((a, b) => b.approved_at.localeCompare(a.approved_at));
  const latest = baselines[0] ?? null;
  const status = baselineStatus({
    baseline: latest, project, tasks: data.tasks,
  });
  const expected = baselineExpected(project, data.ideas);
  const [label, setLabel] = useState('');

  const approve = async () => {
    const ok = await hub.addRecord('project_baselines', {
      project_id: project.id,
      label: label.trim() || `Plano aprovado em ${fmtDate(new Date().toISOString())}`,
      approved_by: currentUser?.id ?? null,
      approved_at: new Date().toISOString(),
      snapshot: baselineSnapshot(project, data.tasks),
    });
    if (ok) {
      hub.toast('Linha de base guardada. Replanejar cria outra, sem apagar esta.');
      setLabel('');
    }
  };

  return (
    <SectionBlock
      title="Linha de base"
      subtitle={expected
        ? 'Foto do plano aprovado contra o realizado.'
        : 'Projeto menor sem protótipo e fora do RIC: linha de base não é exigida.'}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Pill tone={status.reading === 'atrasado' ? 'red'
          : status.reading === 'adiantado' ? 'green' : 'neutral'}>
          {BASELINE_READING_LABELS[status.reading]}
        </Pill>
        {latest && (
          <span className="text-neutral-600 dark:text-neutral-400">
            {latest.label} · aprovada por {names.member(latest.approved_by)}
            {' · '}{fmtDate(latest.approved_at)}
            {status.slipDays !== null && status.slipDays > 0
              ? ` · escorregamento de ${status.slipDays} dias` : ''}
            {status.expectedRatio !== null
              ? ` · avanço ${Math.round(status.progressRatio * 100)}% contra ${Math.round(status.expectedRatio * 100)}% esperado pelo tempo`
              : ''}
          </span>
        )}
      </div>
      {status.slippedTasks.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {status.slippedTasks.map((task) => (
            <li key={task.id}>
              {task.title}: prazo {task.days > 0 ? `empurrado ${task.days} dias` : `antecipado ${-task.days} dias`} contra a foto.
            </li>
          ))}
        </ul>
      )}
      {canManage && expected && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label="Nome da foto do plano">
            <input className={inputCls} value={label}
              placeholder={latest ? 'Replanejamento aprovado' : 'Plano aprovado'}
              onChange={(e) => setLabel(e.target.value)} />
          </Field>
          <button type="button" className={btnPrimary}
            onClick={() => void approve()}>
            {latest ? 'Guardar nova linha de base' : 'Aprovar plano e guardar foto'}
          </button>
        </div>
      )}
      {baselines.length > 1 && (
        <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
          {baselines.length} fotos guardadas. A leitura usa a mais recente e
          nenhuma anterior é apagada.
        </p>
      )}
    </SectionBlock>
  );
}

// ---------------------------------------------------------------------------
// Bloco do carro no Início
// ---------------------------------------------------------------------------

export function BlocoCarro({ prototype }: { prototype: Prototype | null }) {
  const { data } = useHub();
  if (!prototype || prototype.status === 'Aposentado') return null;
  const summary = macroSummary({
    prototype, projects: data.projects, tasks: data.tasks,
  });
  return (
    <SectionBlock
      title={`O carro: ${prototype.name}`}
      subtitle="Cronograma do protótipo atual, sem filtros."
      className="mb-5"
      action={(
        <Link href="/projetos?visao=macro"
          className="text-xs font-bold text-yellow-800 hover:underline dark:text-calango">
          Abrir cronograma macro
        </Link>
      )}
    >
      <IndicatorStrip
        label="O carro"
        items={[
          {
            label: 'Dias para a data alvo',
            value: summary.daysToTarget === null
              ? 'Sem data' : summary.daysToTarget,
            hint: summary.targetDate
              ? fmtDate(summary.targetDate) : 'confirme no macro',
            tone: summary.daysToTarget !== null && summary.daysToTarget < 0
              ? 'red' : 'neutral',
          },
          {
            label: 'Próximo marco',
            value: summary.nextMilestone
              ? fmtDate(summary.nextMilestone.due_at) : 'Sem marco',
            hint: summary.nextMilestone?.title,
          },
          {
            label: 'Frentes atrasadas',
            value: summary.lateFronts,
            hint: `de ${summary.fronts.length} frentes`,
            tone: summary.lateFronts ? 'red' : 'green',
          },
          {
            label: 'Folga',
            value: summary.slackDays === null
              ? 'Sem cálculo' : `${summary.slackDays} dias`,
            tone: summary.slackDays !== null && summary.slackDays < 0
              ? 'red' : 'neutral',
          },
        ]}
      />
    </SectionBlock>
  );
}
