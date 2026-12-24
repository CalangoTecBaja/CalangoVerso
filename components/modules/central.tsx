'use client';

import Image from 'next/image';
import Link from 'next/link';
import { BellRing, Flag, Pin, Plus, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { fmtDate, fmtDateTime } from '@/lib/format';
import {
  calendarItems, canCompleteTask, dependencyState, isTaskOverdue, nextDeadline,
  subsystemColor, subsystemProgress, type CalendarItem, type CalendarItemKind,
} from '@/lib/schedule';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import { TASK_STATUS_LABELS } from '@/lib/types';
import { AskCaliButton } from '../cali/cali-shared';
import { btnGhost, btnPrimary, cardCls, EmptyState, Field, inputCls, PageHeader, Modal } from '../ui';
import { Pill, StatCard, SubsystemDot, useNames } from './shared';

// Dashboard: TODOS os indicadores são derivados dos registros existentes.
// Nenhum percentual arbitrário é apresentado como dado real; quando há
// percentual, ele é a razão explícita entre duas contagens exibidas.
export function DashboardModule() {
  const { data, currentUser, mode, selectedPrototypeId } = useHub();
  const names = useNames();

  const activeMembers = data.members.filter((m) => m.status === 'ativo');
  const openTasks = data.tasks.filter((t) => t.status !== 'concluido');
  // Atraso derivado da data (aberta + prazo passado), nunca status manual.
  const overdueTasks = openTasks.filter((t) => isTaskOverdue(t));
  const doneTasks = data.tasks.filter((t) => t.status === 'concluido');
  const blockedTasks = openTasks.filter((t) => dependencyState(t, data.tasks).blocked);
  const upcomingReminders = [...data.reminders]
    .filter((r) => !r.is_done)
    .sort((a, b) => a.due_at.localeCompare(b.due_at))
    .slice(0, 4);
  const myTasks = openTasks.filter((t) => currentUser && t.assignee_ids.includes(currentUser.id));
  const lowStock = data.inventory_items.filter((i) => i.is_active && i.quantity <= i.min_quantity);
  const nextEvents = [...data.events]
    .filter((e) => new Date(e.starts_at).getTime() >= Date.now() - 86400000)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .slice(0, 5);
  // Contagem regressiva derivada do próximo marco/competição cadastrado.
  const deadline = nextDeadline(data.tasks, data.competitions);
  const pinned = data.announcements.filter((a) => a.is_pinned);
  const prototype = data.prototypes.find((p) => p.id === selectedPrototypeId)
    ?? data.prototypes.find((p) => p.status.toLowerCase().includes('constru'))
    ?? data.prototypes[0];

  const tasksBySubsystem = useMemo(
    () => subsystemProgress(data.subsystems, data.tasks).map((row) => ({
      ...row,
      members: activeMembers.filter((m) => m.subsystem_ids.includes(row.subsystem.id)).length,
    })),
    [data, activeMembers],
  );

  return (
    <div>
      <PageHeader
        title="Dashboard"
        status="completo"
        description={`Visão geral da CalangoTec Baja${mode === 'demo' ? ' (dados de demonstração [DEMO])' : ''}. Indicadores calculados dos registros cadastrados.`}
        actions={<AskCaliButton contextKind="geral" contextLabel="Dashboard"
          question="O que está atrasado ou bloqueado na equipe?" />}
      />
      <div className={`${cardCls} mb-5 flex flex-wrap items-center gap-4 overflow-hidden p-0`}>
        <Image src="/mascote-calangotec.png" alt="Mascote da CalangoTec" width={110} height={165} className="h-28 w-20 object-cover sm:h-32 sm:w-24" />
        <div className="min-w-56 flex-1 py-4 pr-4">
          <p className="font-display text-2xl font-bold uppercase tracking-wide">
            Olá, {currentUser?.full_name.split(' ')[0]}. Bora acelerar?
          </p>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            {prototype
              ? <>Protótipo em foco: <strong className="text-neutral-800 dark:text-neutral-100">{prototype.name}</strong> — {prototype.status}.</>
              : 'Nenhum protótipo cadastrado ainda.'}
            {deadline && (
              <> Próximo {deadline.kind === 'marco' ? 'marco' : 'prazo de competição'} em{' '}
                <strong className="text-neutral-800 dark:text-neutral-100">{deadline.days} dia(s)</strong>{' '}
                ({fmtDate(deadline.at)}).</>
            )}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/inicio?aba=minhas-atividades" className={btnPrimary}>Minhas atividades ({myTasks.length})</Link>
            <Link href="/projetos" className={btnGhost}>Abrir Kanban</Link>
            <Link href="/oficina-e-estoque?aba=estoque" className={btnGhost}>Estoque</Link>
          </div>
        </div>
      </div>

      <section className={`${cardCls} mb-5 overflow-hidden p-0`} aria-label="Contagem regressiva do próximo prazo">
        <div className="flex flex-wrap items-stretch">
          <div className="flex min-w-52 flex-1 flex-col justify-center bg-calango px-5 py-4 text-black">
            {deadline ? (
              <>
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest">
                  {deadline.kind === 'marco' ? <Flag size={13} /> : <Trophy size={13} />}
                  {deadline.kind === 'marco' ? 'Próximo marco' : 'Próxima competição'}
                  {mode === 'demo' ? ' · [DEMO]' : ''}
                </p>
                <p className="font-display text-6xl font-bold leading-none">
                  {deadline.days}
                  <span className="ml-2 text-2xl uppercase">{deadline.days === 1 ? 'dia' : 'dias'}</span>
                </p>
                <p className="mt-1 text-sm font-semibold">{deadline.title}</p>
                <p className="text-xs font-medium">{fmtDate(deadline.at)} · derivado do registro cadastrado</p>
              </>
            ) : (
              <>
                <p className="text-[11px] font-bold uppercase tracking-widest">Próximo prazo</p>
                <p className="font-display text-3xl font-bold uppercase leading-tight">Nenhum marco ou competição cadastrado</p>
                <p className="text-xs font-medium">Cadastre um marco em Projetos ou uma competição para a contagem aparecer.</p>
              </>
            )}
          </div>
          <dl className="grid flex-[2] grid-cols-2 gap-px bg-neutral-200 dark:bg-carbon-800 sm:grid-cols-4">
            {[
              ['Tarefas', `${doneTasks.length}/${data.tasks.length} concluídas`],
              ['Abertas', String(openTasks.length)],
              ['Em atraso', String(overdueTasks.length)],
              ['Bloqueadas', `${blockedTasks.length} por dependência`],
            ].map(([label, value]) => (
              <div key={label} className="bg-white px-4 py-4 dark:bg-carbon-850">
                <dt className="text-[11px] font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">{label}</dt>
                <dd className={`mt-1 font-display text-3xl font-bold leading-none ${label === 'Em atraso' && overdueTasks.length > 0 ? 'text-red-600 dark:text-red-400' : ''}`}>
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Membros ativos" value={activeMembers.length} hint={`${data.members.filter((m) => m.status === 'pendente').length} cadastro(s) pendente(s)`} href="/equipe?aba=membros" />
        <StatCard label="Tarefas abertas" value={openTasks.length} hint={`${overdueTasks.length} em atraso · ${doneTasks.length} concluída(s) no total`} href="/projetos" />
        <StatCard label="Itens em estoque" value={data.inventory_items.filter((i) => i.is_active).length} hint={`${lowStock.length} no/abaixo do mínimo`} href="/oficina-e-estoque?aba=estoque" />
        <StatCard label="Subsistemas" value={data.subsystems.filter((s) => s.is_active).length} hint="Sete times, um carro" href="/subsistemas" />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section className={`${cardCls} p-4`}>
          <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wide">Subsistemas</h2>
          <ul className="space-y-3">
            {tasksBySubsystem.map(({ subsystem, total, done, overdue, blocked, ratio, members }) => (
              <li key={subsystem.id}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <Link href={`/subsistemas/${subsystem.id}`} className="flex items-center gap-2 font-semibold hover:text-calango-dark dark:hover:text-calango">
                    <SubsystemDot subsystemId={subsystem.id} size={11} />
                    {subsystem.name}
                  </Link>
                  <span className="text-xs text-neutral-500 dark:text-neutral-400">
                    {members} membro(s) · {done}/{total} concluída(s)
                    {overdue > 0 ? ` · ${overdue} em atraso` : ''}
                    {blocked > 0 ? ` · ${blocked} bloqueada(s)` : ''}
                  </span>
                </div>
                <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-800" role="img"
                  aria-label={total ? `${done} de ${total} tarefas concluídas` : 'Sem tarefas'}>
                  <div className="h-full" style={{ backgroundColor: subsystemColor(subsystem), width: `${ratio * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-neutral-400">
            Barra na cor fixa do subsistema = tarefas concluídas ÷ tarefas cadastradas dele.
          </p>
        </section>

        <div className="space-y-5">
          <section className={`${cardCls} p-4`}>
            <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wide">Próximos eventos</h2>
            {nextEvents.length === 0 ? (
              <p className="text-sm text-neutral-500 dark:text-neutral-400">Nenhum evento futuro cadastrado.</p>
            ) : (
              <ul className="space-y-2.5">
                {nextEvents.map((e) => (
                  <li key={e.id} className="flex items-start justify-between gap-3 text-sm">
                    <span>
                      <span className="font-semibold">{e.title}</span>
                      <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                        {e.category}{e.location ? ` · ${e.location}` : ''}
                      </span>
                    </span>
                    <Pill tone="yellow">{fmtDateTime(e.starts_at)}</Pill>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/inicio?aba=calendario" className="mt-3 inline-block text-sm font-bold text-calango-dark hover:underline dark:text-calango">
              Abrir calendário
            </Link>
          </section>

          <section className={`${cardCls} p-4`}>
            <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wide">Atenção</h2>
            <ul className="space-y-2 text-sm">
              {overdueTasks.slice(0, 4).map((t) => (
                <li key={t.id} className="flex items-start justify-between gap-3">
                  <span className="flex items-center gap-1.5">
                    <SubsystemDot subsystemId={t.subsystem_id} />
                    <Pill tone="red">Em atraso</Pill> <span className="font-medium">{t.title}</span>
                  </span>
                  <span className="shrink-0 text-xs text-neutral-500">{fmtDate(t.due_at)}</span>
                </li>
              ))}
              {lowStock.slice(0, 4).map((i) => (
                <li key={i.id} className="flex items-start justify-between gap-3">
                  <span><Pill tone="yellow">Estoque</Pill> <span className="font-medium">{i.name}</span></span>
                  <span className="shrink-0 text-xs text-neutral-500">{i.quantity}/{i.min_quantity} {i.unit} · {i.location}</span>
                </li>
              ))}
              {overdueTasks.length === 0 && lowStock.length === 0 && (
                <li className="text-neutral-500 dark:text-neutral-400">Nada em atraso nem abaixo do mínimo. Pista livre.</li>
              )}
            </ul>
          </section>

          <section className={`${cardCls} p-4`}>
            <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-bold uppercase tracking-wide">
              <BellRing size={18} className="text-calango-dark dark:text-calango" /> Próximos lembretes
            </h2>
            {upcomingReminders.length === 0 ? (
              <p className="text-sm text-neutral-500 dark:text-neutral-400">Nenhum lembrete pendente.</p>
            ) : (
              <ul className="space-y-2.5">
                {upcomingReminders.map((r) => {
                  const late = new Date(r.due_at).getTime() < Date.now();
                  return (
                    <li key={r.id} className="flex items-start justify-between gap-3 text-sm">
                      <span>
                        <span className="font-semibold">{r.title}</span>
                        <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                          {names.member(r.assignee_id)}
                        </span>
                      </span>
                      <Pill tone={late ? 'red' : 'yellow'}>
                        {late ? 'Em atraso · ' : ''}{fmtDateTime(r.due_at)}
                      </Pill>
                    </li>
                  );
                })}
              </ul>
            )}
            <Link href="/inicio?aba=lembretes" className="mt-3 inline-block text-sm font-bold text-calango-dark hover:underline dark:text-calango">
              Abrir lembretes
            </Link>
          </section>

          {pinned.length > 0 && (
            <section className={`${cardCls} border-calango/60 p-4`}>
              <h2 className="mb-2 flex items-center gap-2 font-display text-xl font-bold uppercase tracking-wide">
                <Pin size={18} className="text-calango-dark dark:text-calango" /> Comunicado fixado
              </h2>
              {pinned.slice(0, 2).map((a) => (
                <div key={a.id} className="mb-2 last:mb-0">
                  <p className="font-semibold">{a.title}</p>
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">{a.body}</p>
                  <p className="mt-1 text-xs text-neutral-400">{names.member(a.author_id)} · {fmtDateTime(a.created_at)}</p>
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

export function ComunicadosModule() {
  const { data, currentUser, addRecord, updateRecord, removeRecord, toast } = useHub();
  const names = useNames();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', body: '', category: 'Geral', audience: 'Toda a equipe', is_pinned: false });
  const canManage = can(currentUser, 'announcements.manage');
  const rows = [...data.announcements].sort((a, b) =>
    Number(b.is_pinned) - Number(a.is_pinned) || b.created_at.localeCompare(a.created_at));

  const submit = async () => {
    if (!form.title.trim() || !form.body.trim()) { toast('Preencha título e texto.', 'erro'); return; }
    const ok = await addRecord('announcements', { ...form, author_id: currentUser?.id });
    if (ok) { toast('Comunicado publicado.'); setOpen(false); setForm({ title: '', body: '', category: 'Geral', audience: 'Toda a equipe', is_pinned: false }); }
  };

  return (
    <div>
      <PageHeader
        title="Comunicados" status="completo"
        description="Avisos da capitania, gerentes e líderes para a equipe."
        actions={canManage && (
          <button type="button" className={btnPrimary} onClick={() => setOpen(true)}>
            <Plus size={16} /> Novo comunicado
          </button>
        )}
      />
      {rows.length === 0 ? (
        <EmptyState title="Nenhum comunicado" hint="Quando a capitania publicar um aviso, ele aparece aqui." />
      ) : (
        <div className="space-y-3">
          {rows.map((a) => (
            <article key={a.id} className={`${cardCls} p-4 ${a.is_pinned ? 'border-calango/60' : ''}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="flex items-center gap-2 font-display text-2xl font-bold uppercase tracking-wide">
                  {a.is_pinned && <Pin size={18} className="text-calango-dark dark:text-calango" />}
                  {a.title}
                </h2>
                <div className="flex gap-1.5">
                  <Pill tone="yellow">{a.category}</Pill>
                  <Pill>{a.audience}</Pill>
                </div>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-neutral-600 dark:text-neutral-300">{a.body}</p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-400">
                <span>{names.member(a.author_id)} · {fmtDateTime(a.created_at)}</span>
                {canManage && (
                  <span className="flex gap-2">
                    <button type="button" className="font-semibold hover:text-calango-dark dark:hover:text-calango"
                      onClick={() => void updateRecord('announcements', a.id, { is_pinned: !a.is_pinned })}>
                      {a.is_pinned ? 'Desafixar' : 'Fixar'}
                    </button>
                    <button type="button" className="font-semibold text-red-500 hover:underline"
                      onClick={async () => { if (await removeRecord('announcements', a.id)) toast('Comunicado excluído.'); }}>
                      Excluir
                    </button>
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Novo comunicado">
        <div className="space-y-3">
          <Field label="Título *">
            <input className={inputCls} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <Field label="Texto *">
            <textarea rows={5} className={inputCls} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Categoria">
              <select className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {['Geral', 'Oficina', 'Competição', 'Financeiro', 'Seletivo', 'Segurança'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Público">
              <select className={inputCls} value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>
                {['Toda a equipe', 'Lideranças', 'Pilotos', 'Trainees'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.is_pinned} onChange={(e) => setForm({ ...form, is_pinned: e.target.checked })} />
            Fixar no topo e no dashboard
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={() => setOpen(false)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={submit}>Publicar</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

// Calendário único (R1, aba do Início): eventos + tarefas com prazo +
// marcos derivados dos registros existentes (lib/schedule.ts
// calendarItems) — nenhuma fonte duplicada. Tipos distinguíveis pelo
// rótulo e pelo estilo: evento preenchido na cor do subsistema, tarefa
// contornada, marco com bandeira. Tarefas/marcos só entram para quem tem
// projects.view. A visão calendário de Projetos continua a visão de
// tarefas (fração concluída/total por dia).
const CALENDAR_KIND_LABELS: Record<CalendarItemKind, string> = {
  evento: 'Evento',
  tarefa: 'Tarefa',
  marco: 'Marco',
};

export function CalendarioModule() {
  const { data, currentUser, addRecord, removeRecord, toast } = useHub();
  const names = useNames();
  const [open, setOpen] = useState(false);
  const [monthOffset, setMonthOffset] = useState(0);
  const [kinds, setKinds] = useState<Record<CalendarItemKind, boolean>>({
    evento: true, tarefa: true, marco: true,
  });
  const [form, setForm] = useState({ title: '', category: 'Reunião', date: '', time: '19:00', location: '', description: '', subsystem_id: '' });
  const canManage = can(currentUser, 'calendar.manage');
  const canSeeTasks = can(currentUser, 'projects.view');

  const items = calendarItems(data.events, data.tasks, { includeTasks: canSeeTasks })
    .filter((item) => kinds[item.kind]);

  const base = new Date();
  base.setDate(1);
  base.setMonth(base.getMonth() + monthOffset);
  const year = base.getFullYear();
  const month = base.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const itemsOfDay = (dayNum: number) => items.filter((item) => {
    const d = new Date(item.at);
    return d.getFullYear() === year && d.getMonth() === month && d.getDate() === dayNum;
  });
  const upcoming = items
    .filter((item) => new Date(item.at).getTime() >= Date.now() - 86400000)
    .slice(0, 20);

  const submit = async () => {
    if (!form.title.trim() || !form.date) { toast('Preencha título e data.', 'erro'); return; }
    const ok = await addRecord('events', {
      title: form.title, category: form.category,
      starts_at: new Date(`${form.date}T${form.time || '12:00'}:00`).toISOString(),
      location: form.location || undefined,
      description: form.description || undefined,
      subsystem_id: form.subsystem_id || undefined,
      created_by: currentUser?.id,
    });
    if (ok) { toast('Evento criado.'); setOpen(false); }
  };

  const chip = (item: CalendarItem) => {
    const color = names.subsystemColor(item.subsystem_id);
    const label = `${CALENDAR_KIND_LABELS[item.kind]}: ${item.title}`;
    const title = `${label} — ${fmtDateTime(item.at)}`;
    if (item.kind === 'evento') {
      return (
        <span key={`${item.kind}-${item.id}`} title={title}
          className="mt-1 block truncate rounded px-1 py-0.5 text-[10px] font-bold text-black"
          style={{ backgroundColor: color }}>
          {item.title}
        </span>
      );
    }
    return (
      <Link key={`${item.kind}-${item.id}`} href={item.href} title={title}
        className="mt-1 flex items-center gap-0.5 truncate rounded border px-1 py-0.5 text-[10px] font-bold hover:underline"
        style={{ borderColor: color, color: 'inherit' }}>
        {item.kind === 'marco' && <Flag size={10} className="shrink-0" aria-hidden />}
        <span className="truncate">{item.title}</span>
      </Link>
    );
  };

  return (
    <div>
      <PageHeader
        title="Calendário" status="completo"
        description="Um calendário só: eventos da equipe, tarefas com prazo e marcos, cada tipo com seu rótulo. Tarefa e marco abrem o detalhe em Projetos."
        actions={canManage && (
          <button type="button" className={btnPrimary} onClick={() => setOpen(true)}>
            <Plus size={16} /> Novo evento
          </button>
        )}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Tipos no calendário">
        {(Object.keys(CALENDAR_KIND_LABELS) as CalendarItemKind[]).map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={kinds[kind]}
            disabled={kind !== 'evento' && !canSeeTasks}
            onClick={() => setKinds((k) => ({ ...k, [kind]: !k[kind] }))}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition disabled:opacity-40 ${
              kinds[kind]
                ? 'border-calango bg-calango/15 text-neutral-900 dark:text-calango'
                : 'border-neutral-300 text-neutral-500 dark:border-carbon-700 dark:text-neutral-400'
            }`}
          >
            {kind === 'marco' && <Flag size={12} aria-hidden />}
            {CALENDAR_KIND_LABELS[kind]}s
          </button>
        ))}
        {!canSeeTasks && (
          <span className="text-xs text-neutral-400">
            Tarefas e marcos exigem permissão de Projetos.
          </span>
        )}
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <section className={`${cardCls} p-4`}>
          <div className="mb-3 flex items-center justify-between">
            <button type="button" className={btnGhost} onClick={() => setMonthOffset((m) => m - 1)}>← Anterior</button>
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide">
              {base.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
            </h2>
            <button type="button" className={btnGhost} onClick={() => setMonthOffset((m) => m + 1)}>Próximo →</button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase tracking-widest text-neutral-400">
            {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => <span key={d} className="py-1">{d}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((dayNum, i) => {
              const isToday = dayNum !== null && monthOffset === 0 && dayNum === new Date().getDate();
              const dayItems = dayNum ? itemsOfDay(dayNum) : [];
              return (
                <div key={i} className={`min-h-16 rounded-lg border p-1.5 text-left sm:min-h-20 ${
                  dayNum === null
                    ? 'border-transparent'
                    : isToday
                      ? 'border-calango bg-calango/10'
                      : 'border-neutral-200 dark:border-carbon-800'
                }`}>
                  {dayNum && <span className={`text-xs font-bold ${isToday ? 'text-calango-dark dark:text-calango' : ''}`}>{dayNum}</span>}
                  {dayItems.map(chip)}
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-neutral-400">
            Evento preenchido na cor do subsistema · tarefa contornada · marco com bandeira.
          </p>
        </section>
        <section className={`${cardCls} p-4`}>
          <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wide">Próximos itens</h2>
          {upcoming.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">Nenhum evento, tarefa com prazo ou marco futuro.</p>
          ) : (
            <ul className="space-y-3">
              {upcoming.map((item) => (
                <li key={`${item.kind}-${item.id}`} className="border-b border-neutral-100 pb-3 last:border-0 dark:border-carbon-800">
                  <p className="flex items-center gap-2 font-semibold">
                    <SubsystemDot subsystemId={item.subsystem_id} />
                    <Pill tone={item.kind === 'marco' ? 'yellow' : undefined}>
                      {CALENDAR_KIND_LABELS[item.kind]}
                    </Pill>
                    {item.kind === 'evento' ? (
                      <span>{item.title}</span>
                    ) : (
                      <Link href={item.href} className="hover:text-calango-dark hover:underline dark:hover:text-calango">
                        {item.title}
                      </Link>
                    )}
                  </p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {fmtDateTime(item.at)}
                    {item.detail ? ` · ${item.kind === 'evento' ? item.detail : (TASK_STATUS_LABELS[item.detail as keyof typeof TASK_STATUS_LABELS] ?? item.detail)}` : ''}
                    {item.location ? ` · ${item.location}` : ''}
                    {item.subsystem_id ? ` · ${names.subsystem(item.subsystem_id)}` : ''}
                  </p>
                  {item.description && <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">{item.description}</p>}
                  {item.kind === 'evento' && canManage && (
                    <button type="button" className="mt-1 text-xs font-semibold text-red-500 hover:underline"
                      onClick={async () => { if (await removeRecord('events', item.id)) toast('Evento excluído.'); }}>
                      Excluir
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Novo evento">
        <div className="space-y-3">
          <Field label="Título *">
            <input className={inputCls} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Data *">
              <input type="date" className={inputCls} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            <Field label="Hora">
              <input type="time" className={inputCls} value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
            </Field>
            <Field label="Categoria">
              <select className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {['Reunião', 'Teste', 'Oficina', 'Competição', 'Prazo', 'Treino', 'Social'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Local">
              <input className={inputCls} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
            </Field>
            <Field label="Subsistema (opcional)">
              <select className={inputCls} value={form.subsystem_id} onChange={(e) => setForm({ ...form, subsystem_id: e.target.value })}>
                <option value="">Toda a equipe</option>
                {data.subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Descrição">
            <textarea rows={3} className={inputCls} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={() => setOpen(false)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={submit}>Criar evento</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function MinhasAtividadesModule() {
  const { data, currentUser, updateRecord, toast } = useHub();
  const names = useNames();
  if (!currentUser) return null;
  const myTasks = data.tasks
    .filter((t) => t.assignee_ids.includes(currentUser.id))
    .sort((a, b) => (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999'));
  const open = myTasks.filter((t) => t.status !== 'concluido');
  const overdueMine = open.filter((t) => isTaskOverdue(t));
  const done = myTasks.filter((t) => t.status === 'concluido');
  const myMoves = data.inventory_transactions
    .filter((tx) => tx.performed_by === currentUser.id)
    .slice(0, 8);
  const itemName = (id: string) => data.inventory_items.find((i) => i.id === id)?.name ?? 'Item';

  return (
    <div>
      <PageHeader
        title="Minhas atividades" status="completo"
        description="Suas tarefas por prazo e suas movimentações de estoque recentes."
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Abertas" value={open.length} />
        <StatCard label="Em atraso" value={overdueMine.length} hint="Derivado da data do prazo" />
        <StatCard label="Concluídas" value={done.length} />
        <StatCard label="Movimentações de estoque" value={data.inventory_transactions.filter((tx) => tx.performed_by === currentUser.id).length} />
      </div>
      {open.length === 0 ? (
        <EmptyState title="Nenhuma tarefa aberta" hint="Pista livre — ou peça uma tarefa ao seu líder de subsistema." />
      ) : (
        <div className={`${cardCls} divide-y divide-neutral-100 dark:divide-carbon-800`}>
          {open.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center gap-3 p-4"
              style={{ borderLeft: `5px solid ${names.subsystemColor(t.subsystem_id)}` }}>
              <div className="min-w-52 flex-1">
                <p className="flex items-center gap-2 font-semibold">
                  <SubsystemDot subsystemId={t.subsystem_id} /> {t.title}
                  {t.is_milestone && <Pill tone="yellow">Marco</Pill>}
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {names.subsystem(t.subsystem_id)} · {TASK_STATUS_LABELS[t.status]} · prioridade {t.priority}
                  {t.due_at ? ` · prazo ${fmtDate(t.due_at)}` : ''}
                </p>
              </div>
              {isTaskOverdue(t) && <Pill tone="red">Em atraso</Pill>}
              {dependencyState(t, data.tasks).blocked && <Pill tone="red">Bloqueada</Pill>}
              <label className="text-xs text-neutral-500">
                Status{' '}
                <select
                  aria-label={`Status de ${t.title}`}
                  className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-carbon-700 dark:bg-carbon-900"
                  value={t.status}
                  onChange={async (e) => {
                    const status = e.target.value as typeof t.status;
                    if (status === 'concluido' && !canCompleteTask(t, data.tasks)) {
                      toast('Bloqueada: conclua antes as dependências desta tarefa.', 'erro');
                      return;
                    }
                    const ok = await updateRecord('tasks', t.id, {
                      status,
                      completed_at: status === 'concluido' ? new Date().toISOString() : undefined,
                    });
                    if (ok) toast('Status atualizado.');
                  }}
                >
                  {Object.entries(TASK_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
            </div>
          ))}
        </div>
      )}
      <section className={`${cardCls} mt-5 p-4`}>
        <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wide">Minhas movimentações de estoque</h2>
        {myMoves.length === 0 ? (
          <p className="text-sm text-neutral-500 dark:text-neutral-400">Nenhuma movimentação registrada por você.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {myMoves.map((tx) => (
              <li key={tx.id} className="flex flex-wrap justify-between gap-2">
                <span><Pill tone="yellow">{tx.type}</Pill> {itemName(tx.item_id)} — {tx.quantity}</span>
                <span className="text-xs text-neutral-400">{fmtDateTime(tx.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
