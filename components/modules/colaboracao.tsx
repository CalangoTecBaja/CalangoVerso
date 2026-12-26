'use client';

import {
  BellRing, Check, ChevronDown, ExternalLink, HandHeart, LayoutGrid,
  Lightbulb, List, Pencil, Plus, RotateCcw, ThumbsUp, Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  civilDateOf, civilDateTimeToIso, civilTimeOf, fmtDate, fmtDateTime,
} from '@/lib/format';
import { reminderDonePatch } from '@/lib/escritas-seguras';
import {
  ownReminders, REMINDER_STATE_LABEL, reminderState, sortReminders,
  type ReminderState,
} from '@/lib/lembretes';
import { canHierarquia as can, singleRoleOf } from '@/lib/hierarquia';
import {
  canAdoptRicIdea, effectiveRicStatus, RIC_BUTTONS, RIC_FLOW_STEPS, RIC_FORMS,
  RIC_ROLE_LABELS, RIC_ROLES, RIC_SEASON_LABEL, RIC_STATUS_LABELS, ricWaitingDays,
  splitRicIdeas,
} from '@/lib/ric';
import { useHub } from '@/lib/store';
import type { Idea, IdeaStatus, Member, Reminder, RicRole } from '@/lib/types';
import { tabHeader } from '@/lib/nav';
import { btnGhost, btnPrimary, cardCls, chipCls, Field, inputCls, Modal, PageHeader } from '../ui';
import {
  CompactEmpty, FilterBar, IndicatorStrip, Pill, SectionBlock, SubsystemChip, useNames,
} from './shared';

// Hub do Repositório de Ideias (RIC) da CalangoTec em /ideias (2026-12-23):
// réplica das funções/redirecionamentos do site atual do RIC (selo 2026.2,
// 4 botões amarelos, acordeão do fluxo, 2 formulários Google incorporados)
// na identidade do Calangoverso, com a lista interna adaptada (Nº do RIC,
// autor nome/cargo, status do RIC, adoção, Velha derivada após 30 dias,
// Implementadas separadas). URLs externas só em lib/ric.ts.
// Sem permissão nova: membro ativo cria/apoia/
// adota; editar/excluir ideia é do autor ou de quem tem
// knowledge.manage — a RLS das migrations 0006/0007 repete a regra
// no banco e a adoção no Supabase vai pela RPC adopt_idea.
// Lembrete é outra regra desde a 0054: individual, só o dono lê,
// edita e exclui, nem Capitania nem selo de administrador. A RLS
// impõe no servidor e ownReminders repete o recorte na tela.

/** Cargo do RIC sugerido a partir do cargo único da plataforma (editável). */
function suggestedRicRole(member: Member | null): RicRole {
  const role = singleRoleOf(member);
  if (role === 'capitania' || role === 'vice-capitania') return 'capitao';
  if (role === 'gerente') return 'gerente';
  if (role === 'lider_subsistema') return 'lider';
  if (role === 'trainee') return 'trainee';
  return 'membro';
}

const RIC_PILL_TONE: Record<IdeaStatus, 'neutral' | 'yellow' | 'green' | 'red'> = {
  em_espera: 'yellow',
  desenvolvimento: 'yellow',
  execucao: 'green',
  velha: 'red',
  implementada: 'green',
};

export function IdeiasModule() {
  const { data, currentUser, addRecord, updateRecord, removeRecord, adoptIdea, toast } = useHub();
  const names = useNames();
  const [flowOpen, setFlowOpen] = useState(false);
  const [externalOpen, setExternalOpen] = useState(false);
  const [tab, setTab] = useState<'ativas' | 'implementadas'>('ativas');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [subsystemFilter, setSubsystemFilter] = useState('');
  const [editing, setEditing] = useState<Idea | 'new' | null>(null);
  const [adopting, setAdopting] = useState<Idea | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Idea | null>(null);
  const [form, setForm] = useState({
    title: '', description: '', subsystem_id: '', status: 'em_espera' as IdeaStatus,
    author_name: '', author_role: 'membro' as RicRole,
  });
  const [adoptForm, setAdoptForm] = useState({ name: '', role: 'membro' as RicRole });
  const canModerate = can(currentUser, 'knowledge.manage');
  const [now] = useState(() => new Date()); // base da Velha derivada nesta visita

  const votesOf = (ideaId: string) => data.idea_votes.filter((v) => v.idea_id === ideaId);
  const { active, implemented } = useMemo(() => splitRicIdeas(data.ideas, now), [data.ideas, now]);
  const countByStatus = (status: IdeaStatus) =>
    data.ideas.filter((i) => effectiveRicStatus(i, now) === status).length;

  const rows = useMemo(() => (tab === 'ativas' ? active : implemented)
    .filter((idea) => !statusFilter || effectiveRicStatus(idea, now) === statusFilter)
    .filter((idea) => !subsystemFilter || idea.subsystem_id === subsystemFilter)
    .filter((idea) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return `${idea.ric_number ?? ''} ${idea.title} ${idea.description ?? ''} `
        .concat(`${idea.author_name ?? ''} ${idea.adopter_name ?? ''}`)
        .toLowerCase().includes(q);
    })
    .sort((a, b) => (a.ric_number ?? 0) - (b.ric_number ?? 0)),
  [tab, active, implemented, statusFilter, subsystemFilter, query, now]);

  const openForm = (idea: Idea | 'new') => {
    setForm(idea === 'new'
      ? {
          title: '', description: '', subsystem_id: '', status: 'em_espera',
          author_name: currentUser?.full_name ?? '',
          author_role: suggestedRicRole(currentUser),
        }
      : {
          title: idea.title, description: idea.description ?? '',
          subsystem_id: idea.subsystem_id ?? '', status: effectiveRicStatus(idea, now),
          author_name: idea.author_name ?? names.member(idea.author_id),
          author_role: idea.author_role ?? 'membro',
        });
    setEditing(idea);
  };
  /** Patch de status: voltar a “Em espera” reinicia a contagem dos 30 dias. */
  const statusPatch = (idea: Idea, status: IdeaStatus) => ({
    status,
    ...(status === 'em_espera'
      && (idea.status !== 'em_espera' || effectiveRicStatus(idea, now) === 'velha')
      ? { waiting_since: new Date().toISOString() }
      : {}),
  });
  const submit = async () => {
    if (!form.title.trim()) { toast('Informe o título da ideia.', 'erro'); return; }
    if (!form.author_name.trim()) { toast('Informe o nome do autor.', 'erro'); return; }
    const payload = {
      title: form.title.trim(),
      description: form.description || undefined,
      subsystem_id: form.subsystem_id || undefined,
      author_name: form.author_name.trim(),
      author_role: form.author_role,
    };
    const ok = editing === 'new'
      ? await addRecord('ideas', {
          ...payload, status: form.status, author_id: currentUser?.id,
          waiting_since: new Date().toISOString(),
        })
      : await updateRecord('ideas', (editing as Idea).id, {
          ...payload, ...statusPatch(editing as Idea, form.status),
        });
    if (ok) { toast(editing === 'new' ? 'Ideia registrada no RIC.' : 'Ideia atualizada.'); setEditing(null); }
  };
  const openAdopt = (idea: Idea) => {
    setAdoptForm({
      name: currentUser?.full_name ?? '',
      role: suggestedRicRole(currentUser),
    });
    setAdopting(idea);
  };
  const submitAdopt = async () => {
    if (!adopting) return;
    if (!adoptForm.name.trim()) { toast('Informe Nome e Sobrenome.', 'erro'); return; }
    if (await adoptIdea(adopting.id, adoptForm.name, adoptForm.role)) {
      toast(`Ideia Nº ${adopting.ric_number ?? 'não informado'} adotada: agora está em Desenvolvimento. Avise o responsável do RIC para reservar agenda.`);
      setAdopting(null);
    }
  };
  const toggleVote = async (idea: Idea) => {
    if (!currentUser) return;
    const mine = data.idea_votes.find((v) => v.idea_id === idea.id && v.user_id === currentUser.id);
    const ok = mine
      ? await removeRecord('idea_votes', mine.id)
      : await addRecord('idea_votes', { idea_id: idea.id, user_id: currentUser.id });
    if (ok) toast(mine ? 'Apoio retirado.' : 'Você apoiou esta ideia.');
  };
  const canEditIdea = (idea: Idea) => canModerate || idea.author_id === currentUser?.id;

  return (
    <div>
      {/* Cabeçalho único (C2): título igual à aba, com (RIC); selo da
          temporada como eyebrow, primária à direita. */}
      <PageHeader
        {...tabHeader('ideias', 'ideias')}
        eyebrow={(
          <span className="mb-1.5 inline-flex rounded-full bg-calango px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-widest text-black">
            {RIC_SEASON_LABEL}
          </span>
        )}
        actions={currentUser && (
          <button type="button" className={btnPrimary} onClick={() => openForm('new')}>
            <Plus size={16} /> Nova ideia
          </button>
        )}
      />

      {/* Lista interna do RIC: indicadores por status (clique filtra a
          lista) no padrão do Dashboard; botões/formulários/fluxo acima
          intactos. */}
      <IndicatorStrip
        label="Ideias por status"
        items={[
          {
            label: 'Ativas', value: active.length,
            onClick: () => { setTab('ativas'); setStatusFilter(''); },
          },
          {
            label: 'Em espera', value: countByStatus('em_espera'),
            tone: countByStatus('em_espera') ? 'yellow' : 'neutral',
            onClick: () => { setTab('ativas'); setStatusFilter('em_espera'); },
          },
          {
            label: 'Desenvolvimento', value: countByStatus('desenvolvimento'),
            onClick: () => { setTab('ativas'); setStatusFilter('desenvolvimento'); },
          },
          {
            label: 'Execução', value: countByStatus('execucao'),
            tone: countByStatus('execucao') ? 'green' : 'neutral',
            onClick: () => { setTab('ativas'); setStatusFilter('execucao'); },
          },
          {
            label: 'Velhas', value: countByStatus('velha'),
            tone: countByStatus('velha') ? 'red' : 'neutral',
            hint: '30 dias em espera sem evoluir',
            onClick: () => { setTab('ativas'); setStatusFilter('velha'); },
          },
          {
            label: 'Implementadas', value: implemented.length,
            tone: implemented.length ? 'green' : 'neutral',
            onClick: () => { setTab('implementadas'); setStatusFilter(''); },
          },
        ]}
      />
      <SectionBlock title="Lista interna do RIC">
      <FilterBar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar por Nº, título, autor…"
        searchLabel="Buscar ideias do RIC"
        count={`${rows.length} ${rows.length === 1 ? 'ideia' : 'ideias'}`}
      >
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lista do RIC">
          {([['ativas', `Ativas (${active.length})`],
            ['implementadas', `Implementadas (${implemented.length})`]] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={tab === key}
              onClick={() => setTab(key)}
              className={`min-h-10 rounded-lg border px-3 py-1.5 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50 ${
                tab === key
                  ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-black'
                  : 'border-neutral-300 text-neutral-700 hover:border-calango-dark dark:border-carbon-700 dark:text-neutral-300'
              }`}>
              {label}
            </button>
          ))}
        </div>
        <select aria-label="Filtrar por status do RIC" value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="min-h-10 rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:border-carbon-700 dark:bg-carbon-850 dark:text-neutral-100 dark:focus-visible:ring-calango/50">
          <option value="">Todos os status</option>
          {Object.entries(RIC_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select aria-label="Filtrar por subsistema" value={subsystemFilter}
          onChange={(e) => setSubsystemFilter(e.target.value)}
          className="min-h-10 rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:border-carbon-700 dark:bg-carbon-850 dark:text-neutral-100 dark:focus-visible:ring-calango/50">
          <option value="">Todos os subsistemas</option>
          {data.subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </FilterBar>
      {rows.length === 0 ? (
        <CompactEmpty
          title={tab === 'implementadas' ? 'Nenhuma ideia implementada ainda' : 'Nenhuma ideia encontrada'}
          action={query || statusFilter || subsystemFilter ? (
            <button
              type="button" className={btnGhost}
              onClick={() => { setQuery(''); setStatusFilter(''); setSubsystemFilter(''); }}
            >
              Limpar filtros
            </button>
          ) : (currentUser ? (
            <button type="button" className={btnPrimary} onClick={() => openForm('new')}>
              <Plus size={16} aria-hidden /> Nova ideia
            </button>
          ) : undefined)}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((idea) => {
            const votes = votesOf(idea.id);
            const mine = currentUser ? votes.some((v) => v.user_id === currentUser.id) : false;
            const status = effectiveRicStatus(idea, now);
            const waitingDays = ricWaitingDays(idea, now);
            return (
              <article key={idea.id} className={`${cardCls} flex min-w-0 flex-col p-3.5`}
                style={{ borderTop: `4px solid ${names.subsystemColor(idea.subsystem_id)}` }}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span className="inline-flex shrink-0 rounded-md bg-neutral-900 px-2 py-0.5 text-xs font-bold text-white dark:bg-neutral-100 dark:text-black">
                    Nº do RIC {idea.ric_number ?? 'não informado'}
                  </span>
                  <Pill tone={RIC_PILL_TONE[status]}>{RIC_STATUS_LABELS[status]}</Pill>
                </div>
                <h3 title={idea.title} className="mt-2 flex items-start gap-2 font-title text-lg leading-tight text-neutral-900 dark:text-neutral-50">
                  <Lightbulb size={18} aria-hidden className="mt-0.5 shrink-0 text-yellow-800 dark:text-calango" />
                  <span className="min-w-0">{idea.title}</span>
                </h3>
                {idea.description && (
                  <p className="mt-1.5 flex-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">{idea.description}</p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <SubsystemChip subsystemId={idea.subsystem_id} />
                  <span className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {idea.author_name ?? names.member(idea.author_id)}
                    {idea.author_role ? ` · ${RIC_ROLE_LABELS[idea.author_role]}` : ''}
                    {' · '}{fmtDate(idea.created_at)}
                  </span>
                </div>
                {status === 'em_espera' && (
                  <p className="mt-1.5 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    Em espera há {waitingDays} {waitingDays === 1 ? 'dia' : 'dias'}. Vira Velha aos 30 dias sem evoluir.
                  </p>
                )}
                {status === 'velha' && idea.status === 'em_espera' && (
                  <p className="mt-1.5 break-words text-xs leading-relaxed text-red-600 dark:text-red-400">
                    Velha derivada: {waitingDays} dias em espera sem evoluir. Ainda pode ser adotada.
                  </p>
                )}
                {idea.adopter_name && (
                  <p className="mt-1.5 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    Adotada por {idea.adopter_name}
                    {idea.adopter_role ? ` · ${RIC_ROLE_LABELS[idea.adopter_role]}` : ''}
                    {idea.adopted_at ? ` · ${fmtDate(idea.adopted_at)}` : ''}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-3 dark:border-carbon-800">
                  <button
                    type="button"
                    aria-pressed={mine}
                    onClick={() => void toggleVote(idea)}
                    className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50 ${
                      mine
                        ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-black'
                        : 'border border-neutral-300 text-neutral-700 hover:border-calango-dark dark:border-carbon-700 dark:text-neutral-300'
                    }`}
                  >
                    <ThumbsUp size={15} aria-hidden /> Apoiar ({votes.length})
                  </button>
                  {currentUser && canAdoptRicIdea(idea, now) && (
                    <button
                      type="button"
                      onClick={() => openAdopt(idea)}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-calango px-3 py-1.5 text-sm font-bold text-yellow-800 transition hover:bg-neutral-900 hover:text-white dark:hover:bg-neutral-100 dark:hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:text-calango dark:hover:text-black dark:focus-visible:ring-calango/50"
                    >
                      <HandHeart size={15} aria-hidden /> Adotar ideia
                    </button>
                  )}
                  {canEditIdea(idea) && (
                    <>
                      <select
                        aria-label={`Status do RIC ${idea.ric_number ?? ''}: ${idea.title}`}
                        className="min-h-10 rounded-md border border-neutral-300 bg-white px-1.5 py-1.5 text-xs text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:border-carbon-700 dark:bg-carbon-850 dark:text-neutral-100 dark:focus-visible:ring-calango/50"
                        value={status}
                        onChange={async (e) => {
                          const next = e.target.value as IdeaStatus;
                          if (await updateRecord('ideas', idea.id, statusPatch(idea, next))) {
                            toast(`Status atualizado para ${RIC_STATUS_LABELS[next]}.`);
                          }
                        }}
                      >
                        {Object.entries(RIC_STATUS_LABELS).map(([v, l]) => (
                          <option key={v} value={v}>{l}</option>
                        ))}
                      </select>
                      <button type="button" aria-label={`Editar ${idea.title}`}
                        className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 text-neutral-700 transition hover:border-calango-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:border-carbon-700 dark:text-neutral-300 dark:focus-visible:ring-calango/50"
                        onClick={() => openForm(idea)}>
                        <Pencil size={15} aria-hidden />
                      </button>
                      <button type="button" aria-label={`Excluir ${idea.title}`}
                        className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 text-red-600 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/50 dark:border-carbon-700 dark:text-red-400"
                        onClick={() => setConfirmDelete(idea)}>
                        <Trash2 size={15} aria-hidden />
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      </SectionBlock>

      {/* OR6: fluxo externo recolhido depois da lista interna. Os
          formulários Google só montam ao abrir, sem baixar iframe
          de quem veio só consultar a lista. */}
      <div className={`${cardCls} mt-6`}>
        <button
          type="button"
          aria-expanded={externalOpen}
          onClick={() => setExternalOpen((v) => !v)}
          className="flex min-h-10 w-full items-center justify-between gap-2 px-4 py-3 text-left"
        >
          <span className="font-display text-xl font-bold uppercase tracking-wide">
            Fluxo externo do RIC
          </span>
          <ChevronDown
            size={18} aria-hidden
            className={`shrink-0 transition-transform ${externalOpen ? 'rotate-180' : ''}`}
          />
        </button>
        {externalOpen && (
          <div className="border-t border-neutral-100 px-4 py-4 dark:border-carbon-800">
      {/* Destinos externos do site atual, nova aba, destinos de lib/ric.ts. */}
      <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {RIC_BUTTONS.map((button) => (
          <a
            key={button.label}
            href={button.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-neutral-300 px-4 py-2.5 text-sm font-bold text-neutral-800 transition hover:border-neutral-500 dark:border-carbon-700 dark:text-neutral-100 dark:hover:border-carbon-600"
          >
            {button.label} <ExternalLink size={15} aria-hidden />
          </a>
        ))}
      </div>

      {/* Acordeão do fluxo, fechado por padrão. */}
      <div className={`${cardCls} mb-4`}>
        <button
          type="button"
          aria-expanded={flowOpen}
          onClick={() => setFlowOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
        >
          <span className="font-display text-xl font-bold uppercase tracking-wide">
            Fluxo de uso do RIC
          </span>
          <ChevronDown
            size={18} aria-hidden
            className={`shrink-0 transition-transform ${flowOpen ? 'rotate-180' : ''}`}
          />
        </button>
        {flowOpen && (
          <ol className="space-y-3 border-t border-neutral-100 px-4 py-4 dark:border-carbon-800">
            {RIC_FLOW_STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-sm font-bold text-white dark:bg-neutral-100 dark:text-black">
                  {index + 1}
                </span>
                <div>
                  <p className="font-semibold">{step.title}</p>
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* Formulários Google incorporados lado a lado (empilham no celular).
          O Calangoverso não envia nada: quem envia é a pessoa, no Google. */}
      <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {RIC_FORMS.map((googleForm) => (
          <section key={googleForm.title} className={`${cardCls} overflow-hidden`}>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
              <h2 className="font-title text-xl ">
                {googleForm.title}
              </h2>
              <a
                href={googleForm.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm font-bold text-yellow-800 underline-offset-2 hover:underline dark:text-calango"
              >
                abrir em nova janela <ExternalLink size={14} aria-hidden />
              </a>
            </div>
            <p className="px-4 pb-3 pt-1 text-sm text-neutral-600 dark:text-neutral-400">
              {googleForm.hint}
            </p>
            <iframe
              src={googleForm.href}
              title={`Formulário Google: ${googleForm.title}`}
              loading="lazy"
              className="h-[640px] w-full border-0 bg-white"
            />
          </section>
        ))}
      </div>

          </div>
        )}
      </div>

      <Modal open={editing !== null} onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Nova ideia no RIC' : `Editar ideia Nº do RIC ${(editing as Idea)?.ric_number ?? 'não informado'}`}>
        <div className="space-y-3">
          <Field label="Título *">
            <input className={inputCls} value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <Field label="Descrição">
            <textarea rows={4} className={inputCls} value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome do autor *">
              <input className={inputCls} value={form.author_name}
                onChange={(e) => setForm({ ...form, author_name: e.target.value })} />
            </Field>
            <Field label="Cargo do autor">
              <select className={inputCls} value={form.author_role}
                onChange={(e) => setForm({ ...form, author_role: e.target.value as RicRole })}>
                {RIC_ROLES.map((role) => (
                  <option key={role} value={role}>{RIC_ROLE_LABELS[role]}</option>
                ))}
              </select>
            </Field>
            <Field label="Subsistema (opcional)">
              <select className={inputCls} value={form.subsystem_id}
                onChange={(e) => setForm({ ...form, subsystem_id: e.target.value })}>
                <option value="">Geral</option>
                {data.subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Status do RIC">
              <select className={inputCls} value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as IdeaStatus })}>
                {Object.entries(RIC_STATUS_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </Field>
          </div>
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Anexos vão para a pasta “Materiais RIC”. O Nº do RIC é sequencial e
            atribuído automaticamente ao registrar.
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={() => setEditing(null)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={submit}>Salvar</button>
          </div>
        </div>
      </Modal>

      <Modal open={adopting !== null} onClose={() => setAdopting(null)} title="Adotar ideia">
        {adopting && (
          <div className="space-y-3">
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              Você adota a ideia <strong>{adopting.title}</strong> e ela passa para
              “Desenvolvimento”. Depois, avise o responsável do RIC para reservar agenda.
            </p>
            <Field label="Nome e Sobrenome *">
              <input className={inputCls} value={adoptForm.name}
                onChange={(e) => setAdoptForm({ ...adoptForm, name: e.target.value })} />
            </Field>
            <Field label="Cargo *">
              <select className={inputCls} value={adoptForm.role}
                onChange={(e) => setAdoptForm({ ...adoptForm, role: e.target.value as RicRole })}>
                {RIC_ROLES.map((role) => (
                  <option key={role} value={role}>{RIC_ROLE_LABELS[role]}</option>
                ))}
              </select>
            </Field>
            <Field label="Nº do RIC">
              <input className={inputCls} value={adopting.ric_number ?? ''} readOnly
                aria-readonly="true" />
            </Field>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className={btnGhost} onClick={() => setAdopting(null)}>Cancelar</button>
              <button type="button" className={btnPrimary} onClick={submitAdopt}>Adotar ideia</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={confirmDelete !== null} onClose={() => setConfirmDelete(null)} title="Excluir ideia?">
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          Esta ação remove a ideia Nº do RIC {confirmDelete?.ric_number ?? 'não informado'} e os apoios
          dela. Para só tirar de circulação, use o status Velha; concluída, Implementada.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={() => setConfirmDelete(null)}>Cancelar</button>
          <button type="button"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/50"
            onClick={async () => {
              if (confirmDelete && await removeRecord('ideas', confirmDelete.id)) toast('Ideia excluída.');
              setConfirmDelete(null);
            }}>
            Excluir
          </button>
        </div>
      </Modal>
    </div>
  );
}

const REMINDER_STATE_TONE: Record<ReminderState, 'red' | 'yellow' | 'neutral' | 'green'> = {
  vencido: 'red',
  hoje: 'yellow',
  futuro: 'neutral',
  feito: 'green',
};

// Faixa lateral do card com a cor da função do estado: vermelho
// vencido, amarelo hoje, neutro futuro, verde feito.
const REMINDER_STATE_BORDER: Record<ReminderState, string> = {
  vencido: 'border-l-4 border-l-red-500',
  hoje: 'border-l-4 border-l-calango',
  futuro: 'border-l-4 border-l-neutral-300 dark:border-l-carbon-600',
  feito: 'border-l-4 border-l-emerald-500',
};

export function LembretesModule() {
  const { data, currentUser, addRecord, updateRecord, removeRecord, toast } = useHub();
  const [filter, setFilter] = useState<'pendentes' | 'feitos' | 'todos'>('pendentes');
  const [focus, setFocus] = useState<'' | 'vencidos' | 'hoje' | 'semana'>('');
  const [view, setView] = useState<'cards' | 'lista'>('cards');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Reminder | 'new' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Reminder | null>(null);
  const [form, setForm] = useState({
    title: '', notes: '', date: '', time: '18:00',
    task_id: '', competition_id: '',
  });
  const [now] = useState(() => new Date());

  // Só os próprios, sempre: a RLS já entrega assim, e o recorte aqui
  // cobre demo e carga antiga sem mostrar lembrete alheio.
  const mine = useMemo(
    () => ownReminders(data.reminders, currentUser?.id),
    [data.reminders, currentUser?.id]);
  const pending = mine.filter((r) => !r.is_done);
  const overdue = pending.filter((r) => reminderState(r, now) === 'vencido');
  const dueToday = pending.filter((r) => reminderState(r, now) === 'hoje');
  const dueSoon = pending.filter((r) => {
    const due = new Date(r.due_at).getTime();
    return due >= now.getTime() && due <= now.getTime() + 7 * 86400000;
  });
  const doneCount = mine.filter((r) => r.is_done).length;

  const rows = useMemo(() => sortReminders(mine
    .filter((r) => filter === 'todos' || (filter === 'feitos' ? r.is_done : !r.is_done))
    .filter((r) => {
      if (focus === 'vencidos') return reminderState(r, now) === 'vencido';
      if (focus === 'hoje') return reminderState(r, now) === 'hoje';
      if (focus === 'semana') {
        const due = new Date(r.due_at).getTime();
        return !r.is_done && due >= now.getTime()
          && due <= now.getTime() + 7 * 86400000;
      }
      return true;
    })
    .filter((r) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      const linkedTask = data.tasks.find((t) => t.id === r.task_id)?.title ?? '';
      const linkedCompetition = data.competitions.find((c) => c.id === r.competition_id)?.name ?? '';
      return `${r.title} ${r.notes ?? ''} ${linkedTask} ${linkedCompetition}`
        .toLowerCase().includes(q);
    })),
  [mine, data.tasks, data.competitions, filter, focus, query, now]);
  const focusLabel = { vencidos: 'Vencidos', hoje: 'Hoje', semana: 'Vencem em 7 dias' } as const;

  const openForm = (reminder: Reminder | 'new') => {
    if (reminder === 'new') {
      setForm({
        title: '', notes: '', date: '', time: '18:00',
        task_id: '', competition_id: '',
      });
    } else {
      setForm({
        title: reminder.title, notes: reminder.notes ?? '',
        // Dia e hora civis da Bahia: lembrete noturno editado não
        // anda um dia a cada salvamento.
        date: civilDateOf(reminder.due_at) ?? '',
        time: civilTimeOf(reminder.due_at) ?? '18:00',
        task_id: reminder.task_id ?? '',
        competition_id: reminder.competition_id ?? '',
      });
    }
    setEditing(reminder);
  };
  const submit = async () => {
    if (!form.title.trim() || !form.date) { toast('Preencha título e data.', 'erro'); return; }
    const dueAt = civilDateTimeToIso(form.date, form.time || '18:00');
    if (!dueAt) { toast('Data ou hora do lembrete inválida.', 'erro'); return; }
    // Sem responsável para escolher: lembrete é seu, o banco força o
    // dono para quem grava e recusa transferência.
    const payload = {
      title: form.title,
      notes: form.notes || undefined,
      due_at: dueAt,
      owner_id: currentUser?.id,
      assignee_id: currentUser?.id,
      task_id: form.task_id || undefined,
      competition_id: form.competition_id || undefined,
    };
    const ok = editing === 'new'
      ? await addRecord('reminders', { ...payload, is_done: false, created_by: currentUser?.id })
      : await updateRecord('reminders', (editing as Reminder).id, payload);
    if (ok) { toast(editing === 'new' ? 'Lembrete criado.' : 'Lembrete atualizado.'); setEditing(null); }
  };
  const toggleDone = async (reminder: Reminder) => {
    // Reabrir limpa done_at com null explícito, sem carimbo velho.
    const ok = await updateRecord('reminders', reminder.id,
      reminderDonePatch(!reminder.is_done, new Date().toISOString()));
    if (ok) toast(reminder.is_done ? 'Lembrete reaberto.' : 'Lembrete feito.');
  };

  const linkedLine = (reminder: Reminder) => {
    const linkedTask = data.tasks.find((t) => t.id === reminder.task_id);
    const linkedCompetition = data.competitions.find((c) => c.id === reminder.competition_id);
    const parts = [
      linkedTask ? `Tarefa: ${linkedTask.title}` : '',
      linkedCompetition ? `Competição: ${linkedCompetition.name}` : '',
      reminder.notes ?? '',
    ].filter(Boolean);
    return parts.join(' · ');
  };

  const actions = (reminder: Reminder) => (
    <>
      <button type="button"
        aria-label={reminder.is_done ? `Reabrir ${reminder.title}` : `Marcar como feito: ${reminder.title}`}
        className={btnGhost}
        onClick={() => void toggleDone(reminder)}>
        {reminder.is_done
          ? <><RotateCcw size={15} aria-hidden /> Reabrir</>
          : <><Check size={15} aria-hidden /> Feito</>}
      </button>
      <button type="button" aria-label={`Editar ${reminder.title}`}
        className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 text-neutral-700 transition hover:border-calango-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:border-carbon-700 dark:text-neutral-300 dark:focus-visible:ring-calango/50"
        onClick={() => openForm(reminder)}>
        <Pencil size={15} aria-hidden />
      </button>
      <button type="button" aria-label={`Excluir ${reminder.title}`}
        className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 text-red-600 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/50 dark:border-carbon-700 dark:text-red-400"
        onClick={() => setConfirmDelete(reminder)}>
        <Trash2 size={15} aria-hidden />
      </button>
    </>
  );

  return (
    <div>
      <PageHeader
        {...tabHeader('inicio', 'lembretes')}
        actions={currentUser && (
          <button type="button" className={btnPrimary} onClick={() => openForm('new')}>
            <Plus size={16} aria-hidden /> Novo lembrete
          </button>
        )}
      />
      <IndicatorStrip
        label="Seus lembretes"
        items={[
          {
            label: 'Pendentes', value: pending.length,
            onClick: () => { setFilter('pendentes'); setFocus(''); },
          },
          {
            label: 'Vencidos', value: overdue.length,
            tone: overdue.length ? 'red' : 'neutral',
            onClick: () => { setFilter('pendentes'); setFocus('vencidos'); },
          },
          {
            label: 'Hoje', value: dueToday.length,
            tone: dueToday.length ? 'yellow' : 'neutral',
            onClick: () => { setFilter('pendentes'); setFocus('hoje'); },
          },
          {
            label: 'Vencem em 7 dias', value: dueSoon.length,
            tone: dueSoon.length ? 'yellow' : 'neutral',
            onClick: () => { setFilter('pendentes'); setFocus('semana'); },
          },
          {
            label: 'Feitos', value: doneCount,
            tone: doneCount ? 'green' : 'neutral',
            onClick: () => { setFilter('feitos'); setFocus(''); },
          },
        ]}
      />
      <FilterBar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar nos seus lembretes…"
        searchLabel="Buscar nos seus lembretes"
        count={`${rows.length} ${rows.length === 1 ? 'lembrete seu' : 'lembretes seus'}`}
      >
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtro de lembretes">
          {([['pendentes', 'Pendentes'], ['feitos', 'Feitos'], ['todos', 'Todos']] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={filter === key && !focus}
              onClick={() => { setFilter(key); setFocus(''); }}
              className={`${chipCls(filter === key && !focus)} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}>
              {label}
            </button>
          ))}
          {focus && (
            <button
              type="button" aria-pressed
              onClick={() => setFocus('')}
              title="Limpar este recorte"
              className={`${chipCls(true)} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}
            >
              {focusLabel[focus]} ×
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Visualização de lembretes">
          {([['cards', 'Cards', LayoutGrid], ['lista', 'Lista', List]] as const).map(([key, label, Icon]) => (
            <button key={key} type="button" aria-pressed={view === key}
              onClick={() => setView(key)}
              className={`${chipCls(view === key)} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}>
              <Icon size={15} aria-hidden /> {label}
            </button>
          ))}
        </div>
      </FilterBar>

      <SectionBlock
        title={focus ? focusLabel[focus] : filter === 'feitos' ? 'Feitos' : filter === 'todos' ? 'Todos os seus lembretes' : 'Pendentes'}
      >
      {rows.length === 0 ? (
        <CompactEmpty
          title="Nenhum lembrete seu aqui"
          action={query || focus || filter !== 'pendentes' ? (
            <button
              type="button" className={btnGhost}
              onClick={() => { setQuery(''); setFocus(''); setFilter('pendentes'); }}
            >
              Ver pendentes
            </button>
          ) : (currentUser ? (
            <button type="button" className={btnPrimary} onClick={() => openForm('new')}>
              <Plus size={16} aria-hidden /> Novo lembrete
            </button>
          ) : undefined)}
        />
      ) : view === 'cards' ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((reminder) => {
            const state = reminderState(reminder, now);
            const linked = linkedLine(reminder);
            return (
              <article key={reminder.id}
                className={`${cardCls} ${REMINDER_STATE_BORDER[state]} flex min-w-0 flex-col gap-2 p-4`}>
                <div className="flex items-start justify-between gap-2">
                  <h3 title={reminder.title}
                    className={`min-w-0 break-words font-semibold leading-snug ${reminder.is_done ? 'text-neutral-600 line-through dark:text-neutral-400' : 'text-neutral-900 dark:text-neutral-50'}`}>
                    {reminder.title}
                  </h3>
                  <Pill tone={REMINDER_STATE_TONE[state]}>
                    {state === 'hoje' && <BellRing size={11} aria-hidden />}
                    {REMINDER_STATE_LABEL[state]}
                  </Pill>
                </div>
                <p className="text-sm font-bold text-neutral-700 dark:text-neutral-200">
                  {fmtDateTime(reminder.due_at)}
                </p>
                {linked && (
                  <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {linked}
                  </p>
                )}
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                  {actions(reminder)}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="divide-y divide-neutral-100 dark:divide-carbon-800">
          {rows.map((reminder) => {
            const state = reminderState(reminder, now);
            const linked = linkedLine(reminder);
            return (
              <div key={reminder.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-52 flex-1">
                  <p title={reminder.title} className={`break-words font-semibold leading-snug ${reminder.is_done ? 'text-neutral-600 dark:text-neutral-400 line-through' : 'text-neutral-900 dark:text-neutral-50'}`}>
                    {reminder.title}
                  </p>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {fmtDateTime(reminder.due_at)}
                    {linked ? ` · ${linked}` : ''}
                  </p>
                </div>
                <Pill tone={REMINDER_STATE_TONE[state]}>
                  {state === 'hoje' && <BellRing size={11} aria-hidden />}
                  {REMINDER_STATE_LABEL[state]}
                </Pill>
                {actions(reminder)}
              </div>
            );
          })}
        </div>
      )}
      </SectionBlock>
      <Modal open={editing !== null} onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Novo lembrete' : 'Editar lembrete'}>
        <div className="space-y-3">
          <Field label="Título *">
            <input className={inputCls} value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Data *">
              <input type="date" className={inputCls} value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            <Field label="Hora">
              <input type="time" className={inputCls} value={form.time}
                onChange={(e) => setForm({ ...form, time: e.target.value })} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tarefa ligada">
              <select className={inputCls} value={form.task_id}
                onChange={(e) => setForm({ ...form, task_id: e.target.value })}>
                <option value="">Nenhuma</option>
                {data.tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            </Field>
            <Field label="Competição ligada">
              <select className={inputCls} value={form.competition_id}
                onChange={(e) => setForm({ ...form, competition_id: e.target.value })}>
                <option value="">Nenhuma</option>
                {data.competitions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Observações">
            <textarea rows={2} className={inputCls} value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Lembrete é individual: só você vê, edita e exclui. Não dá para
            criar para outra pessoa.
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={() => setEditing(null)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={submit}>Salvar</button>
          </div>
        </div>
      </Modal>
      <Modal open={confirmDelete !== null} onClose={() => setConfirmDelete(null)} title="Excluir lembrete?">
        <p className="break-words text-sm text-neutral-600 dark:text-neutral-300">
          Exclui o seu lembrete “{confirmDelete?.title}”. Não há desfazer.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={() => setConfirmDelete(null)}>Cancelar</button>
          <button type="button"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/50"
            onClick={async () => {
              if (confirmDelete && await removeRecord('reminders', confirmDelete.id)) {
                toast('Lembrete excluído.');
              }
              setConfirmDelete(null);
            }}>
            Excluir
          </button>
        </div>
      </Modal>
    </div>
  );
}
