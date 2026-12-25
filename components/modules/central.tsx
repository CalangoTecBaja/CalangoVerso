'use client';

import Link from 'next/link';
import { Cake, Flag, Pin, Plus } from 'lucide-react';
import { useState } from 'react';
import { birthdayOccurrencesInYear } from '@/lib/birthdays';
import { fmtDate, fmtDateTime } from '@/lib/format';
import {
  calendarItems, canCompleteTask, dependencyState, isTaskOverdue,
  readableTextOn,
  type CalendarItem, type CalendarItemKind,
} from '@/lib/schedule';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import { TASK_STATUS_LABELS } from '@/lib/types';
import { btnGhost, btnPrimary, Field, inputCls, PageHeader, Modal } from '../ui';
import {
  CompactEmpty, FilterBar, IndicatorStrip, Pill, SectionBlock, SubsystemDot, useNames,
} from './shared';

// Dashboard inteligente (spec §§13–14) mora em inicio-dashboard.tsx, com a
// derivação pura em lib/dashboard.ts. Re-exportado aqui para preservar o
// import da página do Início e dos demais consumidores deste módulo.
export { DashboardModule } from './inicio-dashboard';

// Reorganização no padrão do Dashboard do Início (2026-12-24): cabeçalho
// compacto, IndicatorStrip derivado dos registros reais (clique aplica o
// filtro da própria aba), FilterBar consistente e blocos SectionBlock com
// vazio compacto. Lógica, permissões e regras intactas — só organização.

const ANNOUNCEMENT_CATEGORIES = ['Geral', 'Oficina', 'Competição', 'Financeiro', 'Seletivo', 'Segurança'];

export function ComunicadosModule() {
  const { data, currentUser, addRecord, updateRecord, removeRecord, toast } = useHub();
  const names = useNames();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [scope, setScope] = useState<'todos' | 'fixados' | 'recentes'>('todos');
  const [form, setForm] = useState({ title: '', body: '', category: 'Geral', audience: 'Toda a equipe', is_pinned: false });
  const canManage = can(currentUser, 'announcements.manage');
  const rows = [...data.announcements].sort((a, b) =>
    Number(b.is_pinned) - Number(a.is_pinned) || b.created_at.localeCompare(a.created_at));

  const weekAgo = Date.now() - 7 * 86400000;
  const pinned = rows.filter((a) => a.is_pinned);
  const recent = rows.filter((a) => new Date(a.created_at).getTime() >= weekAgo);
  const categoriesInUse = [...new Set(rows.map((a) => a.category))];
  const filtered = rows
    .filter((a) => scope === 'todos' || (scope === 'fixados' ? a.is_pinned : new Date(a.created_at).getTime() >= weekAgo))
    .filter((a) => !category || a.category === category)
    .filter((a) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return `${a.title} ${a.body} ${a.category} ${a.audience} ${names.member(a.author_id)}`
        .toLowerCase().includes(q);
    });
  const hasFilter = Boolean(query || category || scope !== 'todos');
  const clearFilters = () => { setQuery(''); setCategory(''); setScope('todos'); };

  const submit = async () => {
    if (!form.title.trim() || !form.body.trim()) { toast('Preencha título e texto.', 'erro'); return; }
    const ok = await addRecord('announcements', { ...form, author_id: currentUser?.id });
    if (ok) { toast('Comunicado publicado.'); setOpen(false); setForm({ title: '', body: '', category: 'Geral', audience: 'Toda a equipe', is_pinned: false }); }
  };

  return (
    <div>
      <PageHeader title="Comunicados" status="completo" />
      <IndicatorStrip
        label="Avisos da equipe: clique para filtrar"
        items={[
          {
            label: 'Publicados', value: rows.length,
            hint: 'Todos os comunicados cadastrados',
            onClick: clearFilters,
          },
          {
            label: 'Fixados', value: pinned.length, tone: pinned.length ? 'yellow' : 'neutral',
            hint: 'No topo da lista e do dashboard',
            onClick: () => setScope('fixados'),
          },
          {
            label: 'Últimos 7 dias', value: recent.length,
            hint: 'Publicados na última semana',
            onClick: () => setScope('recentes'),
          },
          {
            label: 'Categorias em uso', value: categoriesInUse.length,
            hint: categoriesInUse.length ? categoriesInUse.join(' · ') : 'Nenhuma categoria ainda',
            onClick: () => setCategory(''),
          },
        ]}
      />
      <FilterBar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar título, texto, autor…"
        searchLabel="Buscar comunicados"
        count={`${filtered.length} de ${rows.length} comunicado(s)`}
        action={canManage ? (
          <button type="button" className={btnPrimary} onClick={() => setOpen(true)}>
            <Plus size={16} aria-hidden /> Novo comunicado
          </button>
        ) : undefined}
      >
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Escopo dos comunicados">
          {([['todos', 'Todos'], ['fixados', 'Fixados'], ['recentes', 'Últimos 7 dias']] as const).map(([key, label]) => (
            <button
              key={key} type="button" aria-pressed={scope === key}
              onClick={() => setScope(key)}
              className={`min-h-10 rounded-lg border px-3 py-1.5 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50 ${
                scope === key
                  ? 'border-calango bg-calango text-black'
                  : 'border-neutral-300 text-neutral-700 hover:border-calango-dark dark:border-carbon-700 dark:text-neutral-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          aria-label="Filtrar por categoria"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="min-h-10 rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:border-carbon-700 dark:bg-carbon-850 dark:text-neutral-100 dark:focus-visible:ring-calango/50"
        >
          <option value="">Todas as categorias</option>
          {ANNOUNCEMENT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </FilterBar>

      <SectionBlock
        title="Avisos publicados"
        subtitle="Fixados primeiro, depois os mais recentes."
      >
        {filtered.length === 0 ? (
          <CompactEmpty
            title={rows.length === 0 ? 'Nenhum comunicado' : 'Nenhum comunicado neste filtro'}
            hint={rows.length === 0
              ? 'Quando a capitania publicar um aviso, ele aparece aqui.'
              : 'Ajuste a busca, o escopo ou a categoria para ver os demais avisos.'}
            action={rows.length === 0
              ? (canManage ? (
                <button type="button" className={btnPrimary} onClick={() => setOpen(true)}>
                  <Plus size={16} aria-hidden /> Novo comunicado
                </button>
              ) : undefined)
              : (hasFilter ? (
                <button type="button" className={btnGhost} onClick={clearFilters}>
                  Limpar filtros
                </button>
              ) : undefined)}
          />
        ) : (
          <div className="space-y-2.5">
            {filtered.map((a) => (
              <article
                key={a.id}
                className={`min-w-0 rounded-lg border border-neutral-200 p-3.5 dark:border-carbon-700 ${a.is_pinned ? 'border-calango/60 dark:border-calango/50' : ''}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 title={a.title} className="flex min-w-0 flex-1 basis-56 items-start gap-2 break-words font-display text-xl font-bold uppercase leading-tight tracking-wide text-neutral-900 dark:text-neutral-50">
                    {a.is_pinned && <Pin size={17} aria-label="Fixado" className="mt-0.5 shrink-0 text-yellow-800 dark:text-calango" />}
                    <span className="min-w-0 break-words">{a.title}</span>
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    <Pill tone="yellow">{a.category}</Pill>
                    <Pill>{a.audience}</Pill>
                  </div>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">{a.body}</p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400">
                  <span className="break-words">{names.member(a.author_id)} · {fmtDateTime(a.created_at)}</span>
                  {canManage && (
                    <span className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        className="inline-flex min-h-10 items-center rounded-lg px-2.5 font-semibold text-neutral-700 transition hover:text-yellow-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:text-neutral-300 dark:hover:text-calango dark:focus-visible:ring-calango/50"
                        onClick={() => void updateRecord('announcements', a.id, { is_pinned: !a.is_pinned })}
                      >
                        {a.is_pinned ? 'Desafixar' : 'Fixar'}
                      </button>
                      <button
                        type="button"
                        className="inline-flex min-h-10 items-center rounded-lg px-2.5 font-semibold text-red-600 transition hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/50 dark:text-red-400"
                        onClick={async () => { if (await removeRecord('announcements', a.id)) toast('Comunicado excluído.'); }}
                      >
                        Excluir
                      </button>
                    </span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </SectionBlock>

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
                {ANNOUNCEMENT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Público">
              <select className={inputCls} value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>
                {['Toda a equipe', 'Lideranças', 'Pilotos', 'Trainees'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
          </div>
          <label className="flex min-h-10 items-center gap-2 text-sm">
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
  aniversario: 'Aniversário',
};

export function CalendarioModule() {
  const { data, currentUser, addRecord, removeRecord, toast } = useHub();
  const names = useNames();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [monthOffset, setMonthOffset] = useState(0);
  const [kinds, setKinds] = useState<Record<CalendarItemKind, boolean>>({
    evento: true, tarefa: true, marco: true, aniversario: true,
  });
  const [form, setForm] = useState({ title: '', category: 'Reunião', date: '', time: '19:00', location: '', description: '', subsystem_id: '' });
  const canManage = can(currentUser, 'calendar.manage');
  const canSeeTasks = can(currentUser, 'projects.view');
  // Aniversários (0026): só dia/mês da view, para quem vê o diretório.
  const canSeeBirthdays = can(currentUser, 'members.view_directory');

  // Indicadores derivam de todos os itens visíveis à pessoa (sem o filtro
  // de tipo/busca da tela), para a contagem não mudar ao filtrar.
  const baseForBirthdays = new Date();
  const birthdayYears = [...new Set([
    baseForBirthdays.getFullYear() + Math.floor((baseForBirthdays.getMonth() + monthOffset) / 12),
    baseForBirthdays.getFullYear(),
    baseForBirthdays.getFullYear() + 1,
  ])];
  const birthdayItems: CalendarItem[] = canSeeBirthdays
    ? birthdayYears.flatMap((y) =>
      birthdayOccurrencesInYear(data.member_birthdays, data.members, y)
        .map((o) => ({
          kind: 'aniversario' as const,
          id: `aniv-${o.member_id}-${o.year}`,
          title: `Aniversário de ${o.name}`,
          at: o.at.toISOString(),
          detail: 'Aniversário',
          href: `/equipe/membros/${o.member_id}`,
        })))
    : [];
  const allItems = [
    ...calendarItems(data.events, data.tasks, { includeTasks: canSeeTasks }),
    ...birthdayItems,
  ].sort((a, b) => a.at.localeCompare(b.at));
  const items = allItems
    .filter((item) => kinds[item.kind])
    .filter((item) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return `${item.title} ${item.detail ?? ''} ${item.location ?? ''} ${item.description ?? ''}`
        .toLowerCase().includes(q);
    });

  const base = new Date();
  base.setDate(1);
  base.setMonth(base.getMonth() + monthOffset);
  const year = base.getFullYear();
  const month = base.getMonth();
  const monthLabel = base.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const inShownMonth = (item: CalendarItem) => {
    const d = new Date(item.at);
    return d.getFullYear() === year && d.getMonth() === month;
  };
  const monthItems = allItems.filter(inShownMonth);
  const monthCount = (kind: CalendarItemKind) => monthItems.filter((i) => i.kind === kind).length;
  const now = Date.now();
  const next7 = allItems.filter((i) => {
    const t = new Date(i.at).getTime();
    return t >= now && t <= now + 7 * 86400000;
  });
  const todayCount = allItems.filter((i) => {
    const d = new Date(i.at);
    const t = new Date();
    return d.getFullYear() === t.getFullYear() && d.getMonth() === t.getMonth() && d.getDate() === t.getDate();
  }).length;
  const onlyKind = (kind: CalendarItemKind) =>
    setKinds({
      evento: kind === 'evento', tarefa: kind === 'tarefa',
      marco: kind === 'marco', aniversario: kind === 'aniversario',
    });
  const allKinds = () => setKinds({
    evento: true, tarefa: true, marco: true, aniversario: true,
  });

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
    const title = item.kind === 'aniversario'
      ? `${label}, ${fmtDate(item.at)}`
      : `${label}, ${fmtDateTime(item.at)}`;
    if (item.kind === 'evento') {
      return (
        <span key={`${item.kind}-${item.id}`} title={title}
          className="mt-1 block truncate rounded px-1 py-0.5 text-[10px] font-bold"
          style={{ backgroundColor: color, color: readableTextOn(color) }}>
          {item.title}
        </span>
      );
    }
    return (
      <Link key={`${item.kind}-${item.id}`} href={item.href} title={title}
        className="mt-1 flex items-center gap-0.5 truncate rounded border px-1 py-0.5 text-[10px] font-bold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50"
        style={{ borderColor: color, color: 'inherit' }}>
        {item.kind === 'marco' && <Flag size={10} className="shrink-0" aria-hidden />}
        {item.kind === 'aniversario' && <Cake size={10} className="shrink-0" aria-hidden />}
        <span className="truncate">{item.title}</span>
      </Link>
    );
  };

  return (
    <div>
      <PageHeader title="Calendário" status="completo" />
      <IndicatorStrip
        label="No calendário: clique para filtrar"
        items={[
          {
            label: 'No mês exibido', value: monthItems.length,
            hint: `${monthLabel} · clique para ver todos os tipos`,
            onClick: allKinds,
          },
          {
            label: 'Eventos no mês', value: monthCount('evento'),
            hint: 'Clique para mostrar só eventos',
            onClick: () => onlyKind('evento'),
          },
          ...(canSeeTasks ? [
            {
              label: 'Tarefas no mês', value: monthCount('tarefa'),
              hint: 'Com prazo no mês · só tarefas',
              onClick: () => onlyKind('tarefa'),
            },
            {
              label: 'Marcos no mês', value: monthCount('marco'),
              hint: 'Clique para mostrar só marcos',
              onClick: () => onlyKind('marco'),
              tone: monthCount('marco') ? 'yellow' as const : 'neutral' as const,
            },
          ] : []),
          ...(canSeeBirthdays ? [{
            label: 'Aniversários no mês', value: monthCount('aniversario'),
            hint: 'Clique para mostrar só aniversários',
            onClick: () => onlyKind('aniversario'),
            tone: monthCount('aniversario') ? 'yellow' as const : 'neutral' as const,
          }] : []),
          {
            label: 'Próximos 7 dias', value: next7.length,
            hint: 'A partir de agora · volta ao mês atual',
            onClick: () => { setMonthOffset(0); allKinds(); },
          },
          {
            label: 'Hoje', value: todayCount,
            hint: 'Itens com data de hoje',
            onClick: () => { setMonthOffset(0); allKinds(); },
          },
        ]}
      />
      <FilterBar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar evento, tarefa, marco, aniversário…"
        searchLabel="Buscar no calendário"
        count={`${items.length} item(ns) no filtro`}
        action={canManage ? (
          <button type="button" className={btnPrimary} onClick={() => setOpen(true)}>
            <Plus size={16} aria-hidden /> Novo evento
          </button>
        ) : undefined}
      >
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Tipos no calendário">
          {(Object.keys(CALENDAR_KIND_LABELS) as CalendarItemKind[]).map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={kinds[kind]}
              disabled={(kind === 'tarefa' || kind === 'marco') && !canSeeTasks
                || (kind === 'aniversario' && !canSeeBirthdays)}
              onClick={() => setKinds((k) => ({ ...k, [kind]: !k[kind] }))}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 disabled:opacity-40 dark:focus-visible:ring-calango/50 ${
                kinds[kind]
                  ? 'border-calango bg-calango/15 text-neutral-900 dark:text-calango'
                  : 'border-neutral-300 text-neutral-600 dark:border-carbon-700 dark:text-neutral-400'
              }`}
            >
              {kind === 'marco' && <Flag size={12} aria-hidden />}
              {kind === 'aniversario' && <Cake size={12} aria-hidden />}
              {CALENDAR_KIND_LABELS[kind]}s
            </button>
          ))}
          {!canSeeTasks && (
            <span className="text-xs text-neutral-600 dark:text-neutral-400">
              Tarefas e marcos exigem permissão de Projetos.
            </span>
          )}
        </div>
      </FilterBar>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <SectionBlock
          title={monthLabel}
          subtitle="Evento preenchido na cor do subsistema · tarefa contornada · marco com bandeira · aniversário com bolo."
          action={(
            <>
              <button type="button" className={btnGhost} onClick={() => setMonthOffset((m) => m - 1)}>← Anterior</button>
              {monthOffset !== 0 && (
                <button type="button" className={btnGhost} onClick={() => setMonthOffset(0)}>Hoje</button>
              )}
              <button type="button" className={btnGhost} onClick={() => setMonthOffset((m) => m + 1)}>Próximo →</button>
            </>
          )}
        >
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
            {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => <span key={d} className="py-1">{d}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((dayNum, i) => {
              const isToday = dayNum !== null && monthOffset === 0 && dayNum === new Date().getDate();
              const dayItems = dayNum ? itemsOfDay(dayNum) : [];
              return (
                <div key={i} className={`min-h-16 min-w-0 rounded-lg border p-1.5 text-left sm:min-h-20 ${
                  dayNum === null
                    ? 'border-transparent'
                    : isToday
                      ? 'border-calango bg-calango/10'
                      : 'border-neutral-200 dark:border-carbon-800'
                }`}>
                  {dayNum && <span className={`text-xs font-bold ${isToday ? 'text-yellow-800 dark:text-calango' : ''}`}>{dayNum}</span>}
                  {dayItems.map(chip)}
                </div>
              );
            })}
          </div>
          {monthItems.length === 0 && (
            <div className="mt-3">
              <CompactEmpty
                title={`Nada em ${monthLabel}`}
                hint={canSeeTasks
                  ? 'Nenhum evento, tarefa com prazo ou marco neste mês.'
                  : 'Nenhum evento neste mês.'}
                action={canManage ? (
                  <button type="button" className={btnPrimary} onClick={() => setOpen(true)}>
                    <Plus size={16} aria-hidden /> Novo evento
                  </button>
                ) : undefined}
              />
            </div>
          )}
        </SectionBlock>

        <SectionBlock
          title="Próximos itens"
          subtitle="Na ordem da data, com o filtro atual."
        >
          {upcoming.length === 0 ? (
            <CompactEmpty
              title="Nenhum item próximo"
              hint={canSeeTasks
                ? 'Nenhum evento, tarefa com prazo ou marco futuro neste filtro.'
                : 'Nenhum evento futuro neste filtro.'}
              action={query || !kinds.evento || !kinds.aniversario || (canSeeTasks && (!kinds.tarefa || !kinds.marco)) ? (
                <button
                  type="button" className={btnGhost}
                  onClick={() => { setQuery(''); allKinds(); }}
                >
                  Limpar filtro
                </button>
              ) : (canManage ? (
                <button type="button" className={btnPrimary} onClick={() => setOpen(true)}>
                  <Plus size={16} aria-hidden /> Novo evento
                </button>
              ) : undefined)}
            />
          ) : (
            <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
              {upcoming.map((item) => (
                <li key={`${item.kind}-${item.id}`} className="min-w-0 py-2.5 first:pt-0 last:pb-0">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold leading-snug">
                    <SubsystemDot subsystemId={item.subsystem_id} />
                    <Pill tone={item.kind === 'marco' ? 'yellow' : undefined}>
                      {CALENDAR_KIND_LABELS[item.kind]}
                    </Pill>
                    {item.kind === 'evento' ? (
                      <span title={item.title} className="min-w-0 break-words">{item.title}</span>
                    ) : (
                      <Link href={item.href} title={item.title} className="min-w-0 break-words hover:text-yellow-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:hover:text-calango dark:focus-visible:ring-calango/50">
                        {item.title}
                      </Link>
                    )}
                  </p>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {item.kind === 'aniversario' ? fmtDate(item.at) : fmtDateTime(item.at)}
                    {item.detail && item.kind !== 'aniversario' ? ` · ${item.kind === 'evento' ? item.detail : (TASK_STATUS_LABELS[item.detail as keyof typeof TASK_STATUS_LABELS] ?? item.detail)}` : ''}
                    {item.location ? ` · ${item.location}` : ''}
                    {item.subsystem_id ? ` · ${names.subsystem(item.subsystem_id)}` : ''}
                  </p>
                  {item.description && <p className="mt-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">{item.description}</p>}
                  {item.kind === 'evento' && canManage && (
                    <button
                      type="button"
                      className="inline-flex min-h-10 items-center rounded-lg px-2 text-xs font-semibold text-red-600 transition hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/50 dark:text-red-400"
                      onClick={async () => { if (await removeRecord('events', item.id)) toast('Evento excluído.'); }}
                    >
                      Excluir
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </SectionBlock>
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

type MyTaskFilter = 'abertas' | 'atraso' | 'bloqueadas' | 'semana' | 'concluidas';

const MY_TASK_FILTER_LABELS: Record<MyTaskFilter, string> = {
  abertas: 'Tarefas abertas',
  atraso: 'Em atraso',
  bloqueadas: 'Bloqueadas',
  semana: 'Vencem em 7 dias',
  concluidas: 'Concluídas',
};

export function MinhasAtividadesModule() {
  const { data, currentUser, updateRecord, toast } = useHub();
  const names = useNames();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<MyTaskFilter>('abertas');
  if (!currentUser) return null;

  const myTasks = data.tasks
    .filter((t) => t.assignee_ids.includes(currentUser.id))
    .sort((a, b) => (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999'));
  const open = myTasks.filter((t) => t.status !== 'concluido');
  const overdueMine = open.filter((t) => isTaskOverdue(t));
  const blockedMine = open.filter((t) => dependencyState(t, data.tasks).blocked);
  const now = Date.now();
  const dueSoon = open.filter((t) => {
    if (!t.due_at) return false;
    const due = new Date(t.due_at).getTime();
    return due >= now && due <= now + 7 * 86400000;
  });
  const done = myTasks.filter((t) => t.status === 'concluido');
  const allMyMoves = data.inventory_transactions
    .filter((tx) => tx.performed_by === currentUser.id);
  const myMoves = allMyMoves.slice(0, 8);
  const itemName = (id: string) => data.inventory_items.find((i) => i.id === id)?.name ?? 'Item';

  const byFilter: Record<MyTaskFilter, typeof myTasks> = {
    abertas: open,
    atraso: overdueMine,
    bloqueadas: blockedMine,
    semana: dueSoon,
    concluidas: done,
  };
  const shown = byFilter[filter].filter((t) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${t.title} ${names.subsystem(t.subsystem_id)} ${TASK_STATUS_LABELS[t.status]}`
      .toLowerCase().includes(q);
  });

  return (
    <div>
      <PageHeader title="Minhas atividades" status="completo" />
      <IndicatorStrip
        label="Suas tarefas: clique para filtrar"
        items={[
          {
            label: 'Abertas', value: open.length,
            hint: 'Atribuídas a você, por prazo',
            onClick: () => setFilter('abertas'),
          },
          {
            label: 'Em atraso', value: overdueMine.length,
            tone: overdueMine.length ? 'red' : 'neutral',
            hint: 'Derivado da data do prazo',
            onClick: () => setFilter('atraso'),
          },
          {
            label: 'Bloqueadas', value: blockedMine.length,
            tone: blockedMine.length ? 'red' : 'neutral',
            hint: 'Esperando dependências',
            onClick: () => setFilter('bloqueadas'),
          },
          {
            label: 'Vencem em 7 dias', value: dueSoon.length,
            tone: dueSoon.length ? 'yellow' : 'neutral',
            hint: 'Prazo a partir de agora',
            onClick: () => setFilter('semana'),
          },
          {
            label: 'Concluídas', value: done.length,
            tone: done.length ? 'green' : 'neutral',
            hint: 'Suas tarefas já concluídas',
            onClick: () => setFilter('concluidas'),
          },
          {
            label: 'Movimentações', value: allMyMoves.length,
            hint: 'De estoque, feitas por você',
            href: '#minhas-movimentacoes',
          },
        ]}
      />
      <FilterBar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar tarefa ou subsistema…"
        searchLabel="Buscar nas minhas tarefas"
        count={`${shown.length} tarefa(s)`}
        action={(
          <Link href="/projetos" className={btnGhost}>Abrir Projetos</Link>
        )}
      >
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtro das minhas tarefas">
          {(Object.keys(MY_TASK_FILTER_LABELS) as MyTaskFilter[]).map((key) => (
            <button
              key={key} type="button" aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className={`min-h-10 rounded-lg border px-3 py-1.5 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50 ${
                filter === key
                  ? 'border-calango bg-calango text-black'
                  : 'border-neutral-300 text-neutral-700 hover:border-calango-dark dark:border-carbon-700 dark:text-neutral-300'
              }`}
            >
              {MY_TASK_FILTER_LABELS[key]}
            </button>
          ))}
        </div>
      </FilterBar>

      <SectionBlock
        title={MY_TASK_FILTER_LABELS[filter]}
        subtitle={filter === 'bloqueadas'
          ? 'Tarefa bloqueada só conclui depois das dependências.'
          : 'Ordenadas pelo prazo; o título abre o detalhe em Projetos.'}
      >
        {shown.length === 0 ? (
          <CompactEmpty
            title={query
              ? 'Nenhuma tarefa nesta busca'
              : filter === 'abertas'
                ? 'Nenhuma tarefa aberta'
                : `Nada em “${MY_TASK_FILTER_LABELS[filter]}”`}
            hint={query
              ? 'Ajuste a busca ou troque o filtro acima.'
              : filter === 'abertas'
                ? 'Pista livre, ou peça uma tarefa ao seu líder de subsistema.'
                : 'Zero honesto: nenhum registro seu neste recorte.'}
            action={query || filter !== 'abertas' ? (
              <button
                type="button" className={btnGhost}
                onClick={() => { setQuery(''); setFilter('abertas'); }}
              >
                Ver tarefas abertas
              </button>
            ) : (
              <Link href="/projetos" className={btnGhost}>Abrir Projetos</Link>
            )}
          />
        ) : (
          <div className="divide-y divide-neutral-100 dark:divide-carbon-800">
            {shown.map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 pl-3 first:pt-0 last:pb-0"
                style={{ borderLeft: `5px solid ${names.subsystemColor(t.subsystem_id)}` }}
              >
                <div className="min-w-52 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold leading-snug">
                    <SubsystemDot subsystemId={t.subsystem_id} />
                    <Link
                      href={`/projetos?tarefa=${t.id}`}
                      title={t.title}
                      className="min-w-0 break-words hover:text-yellow-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:hover:text-calango dark:focus-visible:ring-calango/50"
                    >
                      {t.title}
                    </Link>
                    {t.is_milestone && <Pill tone="yellow">Marco</Pill>}
                  </p>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {names.subsystem(t.subsystem_id)} · {TASK_STATUS_LABELS[t.status]} · prioridade {t.priority}
                    {t.due_at ? ` · prazo ${fmtDate(t.due_at)}` : ''}
                  </p>
                </div>
                {isTaskOverdue(t) && <Pill tone="red">Em atraso</Pill>}
                {dependencyState(t, data.tasks).blocked && <Pill tone="red">Bloqueada</Pill>}
                <label className="text-xs text-neutral-600 dark:text-neutral-400">
                  Status{' '}
                  <select
                    aria-label={`Status de ${t.title}`}
                    className="min-h-10 rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:border-carbon-700 dark:bg-carbon-900 dark:text-neutral-100 dark:focus-visible:ring-calango/50"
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
      </SectionBlock>

      <SectionBlock
        id="minhas-movimentacoes"
        title="Minhas movimentações de estoque"
        subtitle={allMyMoves.length > myMoves.length
          ? `${myMoves.length} mais recentes de ${allMyMoves.length} registradas por você.`
          : 'Retiradas, devoluções e adições registradas por você.'}
        className="mt-4"
      >
        {myMoves.length === 0 ? (
          <CompactEmpty
            title="Nenhuma movimentação sua"
            hint="Quando você retirar, devolver ou adicionar um item, o registro aparece aqui."
          />
        ) : (
          <ul className="divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
            {myMoves.map((tx) => (
              <li key={tx.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0">
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <Pill tone="yellow">{tx.type}</Pill>
                  <span title={itemName(tx.item_id)} className="min-w-0 break-words font-medium">
                    {itemName(tx.item_id)}: {tx.quantity}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-neutral-600 dark:text-neutral-400">{fmtDateTime(tx.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </SectionBlock>
    </div>
  );
}
