'use client';

// Formulários de tarefa e projeto (OR7: separado de projetos.tsx).

import { Flag, X } from 'lucide-react';
import { useState } from 'react';
import { civilDateOf, civilDateTimeToIso } from '@/lib/format';
import { dependencyCandidates, derivedProjectStatus, PRIORITY_LABELS, searchMembers, TASK_COLUMNS, taskStatusPatch, validateProjectDates, validateTaskDates } from '@/lib/projects';
import { useHub } from '@/lib/store';
import { visibleMembers } from '@/lib/conta-oculta';
import { TASK_STATUS_LABELS, type Project, type Task, type TaskStatus } from '@/lib/types';
import { btnGhost, btnPrimary, Field, inputCls, Modal } from '../ui';
import { SubsystemDot } from './shared';
import { ScopeNotice } from './escopo';
import {
  pendingMaterialNeeds, type TaskActions, type TaskFormRequest,
} from './projetos-acoes';

export function TaskFormModal({ request, actions, onClose }: {
  request: TaskFormRequest; actions: TaskActions; onClose: () => void;
}) {
  const {
    mode, data, currentUser, addRecord, updateRecord, toast,
    gestaoNucleos, scopeFence,
  } = useHub();
  const editing = request.editing;
  const initialProject = data.projects.find((p) => p.id === request.initialProjectId);
  const [form, setForm] = useState({
    title: editing?.title ?? '',
    description: editing?.description ?? '',
    project_id: editing?.project_id ?? request.initialProjectId,
    subsystem_id: editing?.subsystem_id ?? initialProject?.subsystem_id ?? '',
    nucleo_id: (editing as unknown as { nucleo_id?: string } | null)?.nucleo_id ?? '',
    status: editing?.status ?? request.initialStatus,
    priority: editing?.priority ?? ('media' as Task['priority']),
    starts_at: civilDateOf(editing?.starts_at) ?? '',
    due_at: civilDateOf(editing?.due_at) ?? '',
    assignee_ids: editing?.assignee_ids ?? (currentUser ? [currentUser.id] : []),
    is_milestone: editing?.is_milestone ?? false,
    depends_on_ids: editing?.depends_on_ids ?? [],
  });
  const [depQuery, setDepQuery] = useState('');
  const [memberQuery, setMemberQuery] = useState('');
  const [saving, setSaving] = useState(false);

  const candidates = dependencyCandidates(data.tasks, {
    editingTaskId: editing?.id,
    projectId: form.project_id || null,
    subsystemId: form.subsystem_id || null,
    query: depQuery,
  });
  const selectedDeps = form.depends_on_ids
    .map((id) => data.tasks.find((t) => t.id === id))
    .filter((t): t is Task => Boolean(t));
  const memberOptions = searchMembers(visibleMembers(data.members, currentUser?.id), memberQuery);
  const selectedMembers = form.assignee_ids
    .map((id) => data.members.find((m) => m.id === id))
    .filter(Boolean);

  const toggleIn = (list: string[], id: string) =>
    (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const submit = async () => {
    if (!form.title.trim()) { toast('Informe o título da tarefa.', 'erro'); return; }
    // Data civil da Bahia: editar e salvar não empurra o prazo um dia.
    const startsAt = form.starts_at
      ? civilDateTimeToIso(form.starts_at, '09:00') : null;
    const dueAt = form.due_at
      ? civilDateTimeToIso(form.due_at, '23:59') : null;
    const dateError = validateTaskDates({
      startsAt, dueAt, isMilestone: form.is_milestone,
    });
    if (dateError) { toast(dateError, 'erro'); return; }
    if (form.status === 'concluido' && editing?.status !== 'concluido') {
      // União das dependências antigas com as novas (0030): remover a
      // dependência e concluir no mesmo salvamento não libera.
      const allDeps = [...new Set([
        ...(editing?.depends_on_ids ?? []), ...form.depends_on_ids,
      ])];
      const open = allDeps.filter((id) =>
        data.tasks.find((t) => t.id === id)?.status !== 'concluido');
      if (open.length > 0) {
        toast('Tarefa bloqueada: conclua antes as dependências (ou o marco). Remover a dependência no mesmo salvamento não libera a conclusão.', 'erro');
        return;
      }
      if (editing) {
        const pending = await pendingMaterialNeeds(mode, editing.id);
        if (pending > 0) {
          toast(`Tarefa com ${pending} ${pending === 1 ? 'necessidade de material pendente' : 'necessidades de material pendentes'} não conclui. Atenda ou cancele a necessidade no fluxo operacional.`, 'erro');
          return;
        }
      }
    }
    // null explícito limpa campo no update (demo e Supabase).
    const payload: Record<string, unknown> = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      project_id: form.project_id || null,
      subsystem_id: form.subsystem_id || null,
      // Núcleo de Gestão só grava com a cerca ativa neste ambiente:
      // sem a coluna da H3, mandar nucleo_id quebraria o salvamento.
      ...(scopeFence.available
        ? { nucleo_id: form.nucleo_id || null }
        : {}),
      priority: form.priority,
      starts_at: startsAt,
      due_at: dueAt,
      assignee_ids: form.assignee_ids,
      is_milestone: form.is_milestone,
      depends_on_ids: form.depends_on_ids.filter((id) => id !== editing?.id),
    };
    // Status: só mexe em completed_at/completed_by se o status mudou
    // (concluir grava quando/quem; reabrir limpa com null).
    if (!editing || editing.status !== form.status) {
      Object.assign(payload, taskStatusPatch(form.status, currentUser?.id));
    }
    setSaving(true);
    const ok = editing
      ? await updateRecord('tasks', editing.id, payload as Partial<Task>)
      : await addRecord('tasks', { ...payload, created_by: currentUser?.id });
    setSaving(false);
    if (ok) {
      toast(editing ? 'Tarefa atualizada.' : `Tarefa criada em "${TASK_STATUS_LABELS[form.status]}".`);
      onClose();
    }
  };

  const chipCls = (checked: boolean) =>
    `flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm ${
      checked
        ? 'border-neutral-900 bg-neutral-900/5 font-semibold dark:border-neutral-100 dark:bg-neutral-100/10'
        : 'border-neutral-300 dark:border-carbon-700'}`;

  return (
    <Modal open onClose={onClose} wide
      title={editing ? 'Editar tarefa' : `Nova tarefa: ${TASK_STATUS_LABELS[request.initialStatus]}`}>
      <div className="space-y-3">
        <Field label="Título *">
          <input className={inputCls} value={form.title} required aria-required="true"
            onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </Field>
        <Field label="Descrição">
          <textarea rows={3} className={inputCls} value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Projeto">
            <select className={inputCls} value={form.project_id}
              onChange={(e) => {
                const project = data.projects.find((p) => p.id === e.target.value);
                // Herda o subsistema do projeto (continua editável abaixo).
                setForm({
                  ...form,
                  project_id: e.target.value,
                  subsystem_id: project?.subsystem_id ?? form.subsystem_id,
                });
              }}>
              <option value="">Sem projeto</option>
              {data.projects
                .filter((p) => p.status !== 'Arquivado' || p.id === form.project_id)
                .map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Subsistema">
            <select className={inputCls} value={form.subsystem_id}
              onChange={(e) => setForm({ ...form, subsystem_id: e.target.value })}>
              <option value="">Geral (sem subsistema)</option>
              {data.subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          {data.subsystems.find((sub) => sub.id === form.subsystem_id)?.slug === 'gestao'
            && gestaoNucleos.length > 0 && (
            <Field label="Núcleo de Gestão">
              <select className={inputCls} value={form.nucleo_id}
                onChange={(e) => setForm({ ...form, nucleo_id: e.target.value })}>
                <option value="">Sem núcleo definido</option>
                {gestaoNucleos.map((n) => (
                  <option key={n.id} value={n.id}>{n.name}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Status">
            <select className={inputCls} value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as TaskStatus })}>
              {TASK_COLUMNS.map((s) => (
                <option key={s} value={s}>{TASK_STATUS_LABELS[s]}</option>
              ))}
            </select>
          </Field>
          <Field label="Prioridade">
            <select className={inputCls} value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value as Task['priority'] })}>
              {(Object.keys(PRIORITY_LABELS) as Task['priority'][]).map((p) => (
                <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>
              ))}
            </select>
          </Field>
          <Field label="Início">
            <input type="date" className={inputCls} value={form.starts_at}
              max={form.due_at || undefined}
              onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
          </Field>
          <Field label="Prazo">
            <input type="date" className={inputCls} value={form.due_at}
              min={form.starts_at || undefined}
              onChange={(e) => setForm({ ...form, due_at: e.target.value })} />
          </Field>
        </div>
        <label className="flex items-start gap-2 rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 p-3 text-sm">
          <input type="checkbox" className="mt-0.5" checked={form.is_milestone}
            onChange={(e) => setForm({ ...form, is_milestone: e.target.checked })} />
          <span>
            <strong className="flex items-center gap-1"><Flag size={14} /> É um marco</strong>
            <span className="text-neutral-600 dark:text-neutral-400">
              Com data. Concluir libera dependentes.
            </span>
          </span>
        </label>

        <fieldset>
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Depende de
          </legend>
          {selectedDeps.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {selectedDeps.map((t) => (
                <button key={t.id} type="button" className={chipCls(true)}
                  title="Remover dependência"
                  onClick={() => setForm({ ...form, depends_on_ids: toggleIn(form.depends_on_ids, t.id) })}>
                  <SubsystemDot subsystemId={t.subsystem_id} />
                  {t.is_milestone ? 'Marco: ' : ''}{t.title} <X size={13} />
                </button>
              ))}
            </div>
          )}
          <input className={`${inputCls} mb-2`} value={depQuery}
            placeholder="Buscar tarefa para depender…"
            aria-label="Buscar dependência"
            onChange={(e) => setDepQuery(e.target.value)} />
          <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto rounded-lg border border-neutral-200 p-2 dark:border-carbon-700">
            {candidates.map((t) => {
              const checked = form.depends_on_ids.includes(t.id);
              return (
                <label key={t.id} className={chipCls(checked)}>
                  <input type="checkbox" className="sr-only" checked={checked}
                    onChange={() => setForm({ ...form, depends_on_ids: toggleIn(form.depends_on_ids, t.id) })} />
                  <SubsystemDot subsystemId={t.subsystem_id} />
                  {t.is_milestone ? 'Marco: ' : ''}{t.title}
                  {t.status === 'concluido' ? ' (concluída)' : ''}
                </label>
              );
            })}
            {candidates.length === 0 && (
              <span className="text-sm text-neutral-600 dark:text-neutral-400">
                Nenhuma tarefa encontrada{depQuery ? ' para essa busca' : ''}.
              </span>
            )}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Responsáveis
          </legend>
          {currentUser && !form.assignee_ids.includes(currentUser.id) && (
            <button type="button"
              className="mb-2 rounded-full border border-neutral-300 px-3 py-1 text-xs font-bold text-neutral-700 transition hover:bg-neutral-900 hover:text-white dark:border-carbon-700 dark:text-neutral-200 dark:hover:bg-neutral-100 dark:hover:text-black"
              onClick={() => setForm({ ...form, assignee_ids: [...form.assignee_ids, currentUser.id] })}>
              + Sou eu ({currentUser.full_name})
            </button>
          )}
          {selectedMembers.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {selectedMembers.map((m) => m && (
                <button key={m.id} type="button" className={chipCls(true)}
                  title="Remover responsável"
                  onClick={() => setForm({ ...form, assignee_ids: toggleIn(form.assignee_ids, m.id) })}>
                  {m.full_name} <X size={13} />
                </button>
              ))}
            </div>
          )}
          <input className={`${inputCls} mb-2`} value={memberQuery}
            placeholder="Buscar membro…"
            aria-label="Buscar responsável"
            onChange={(e) => setMemberQuery(e.target.value)} />
          <div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto rounded-lg border border-neutral-200 p-2 dark:border-carbon-700">
            {memberOptions.map((m) => {
              const checked = form.assignee_ids.includes(m.id);
              return (
                <label key={m.id} className={chipCls(checked)}>
                  <input type="checkbox" className="sr-only" checked={checked}
                    onChange={() => setForm({ ...form, assignee_ids: toggleIn(form.assignee_ids, m.id) })} />
                  {m.full_name}
                </label>
              );
            })}
            {memberOptions.length === 0 && (
              <span className="text-sm text-neutral-600 dark:text-neutral-400">Nenhum membro encontrado.</span>
            )}
          </div>
        </fieldset>

        <ScopeNotice target={{
          area: 'tarefa',
          action: editing ? 'editar' : 'criar',
          subsystemId: form.subsystem_id || null,
          nucleoId: form.nucleo_id || null,
          assigneeIds: editing?.assignee_ids ?? form.assignee_ids,
          ownerId: editing?.created_by ?? null,
        }} />
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          {editing && actions.canManageTasks ? (
            <button type="button" className="inline-flex min-h-10 items-center text-sm font-semibold text-red-600 hover:underline dark:text-red-400"
              onClick={() => actions.setConfirmDelete(editing)}>
              Excluir tarefa
            </button>
          ) : <span />}
          <span className="flex gap-2">
            <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
            <button type="button" className={btnPrimary} disabled={saving} onClick={() => void submit()}>
              {saving ? 'Salvando…' : 'Salvar'}
            </button>
          </span>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Formulário do projeto (criar/editar; status derivado, pausa manual)
// ---------------------------------------------------------------------------

export function ProjectFormModal({ editing, onClose, onDeleteRequest }: {
  editing: Project | null;
  onClose: () => void;
  onDeleteRequest: (project: Project) => void;
}) {
  const {
    data, currentUser, addRecord, updateRecord, toast,
    gestaoNucleos, scopeFence,
  } = useHub();
  const [form, setForm] = useState({
    name: editing?.name ?? '',
    description: editing?.description ?? '',
    subsystem_id: editing?.subsystem_id ?? '',
    nucleo_id: (editing as unknown as { nucleo_id?: string } | null)?.nucleo_id ?? '',
    prototype_id: editing?.prototype_id ?? '',
    owner_id: editing?.owner_id ?? currentUser?.id ?? '',
    starts_at: civilDateOf(editing?.starts_at) ?? '',
    ends_at: civilDateOf(editing?.ends_at) ?? '',
    manual: editing?.status === 'Pausado' ? 'pausado' : 'automatico',
  });
  const [saving, setSaving] = useState(false);
  const derived = editing ? derivedProjectStatus(editing, data.tasks) : null;

  const submit = async () => {
    if (!form.name.trim()) { toast('Informe o nome do projeto.', 'erro'); return; }
    const startsAt = form.starts_at
      ? civilDateTimeToIso(form.starts_at, '09:00') : null;
    const endsAt = form.ends_at
      ? civilDateTimeToIso(form.ends_at, '23:59') : null;
    const dateError = validateProjectDates({ startsAt, endsAt });
    if (dateError) { toast(dateError, 'erro'); return; }
    const archived = editing?.status === 'Arquivado';
    const payload: Record<string, unknown> = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      subsystem_id: form.subsystem_id || null,
      ...(scopeFence.available
        ? { nucleo_id: form.nucleo_id || null }
        : {}),
      prototype_id: form.prototype_id || null,
      owner_id: form.owner_id || null,
      starts_at: startsAt,
      ends_at: endsAt,
      // Só pausa/arquivo são manuais; o resto é derivado das tarefas.
      status: archived ? 'Arquivado'
        : form.manual === 'pausado' ? 'Pausado' : 'Planejado',
    };
    setSaving(true);
    const ok = editing
      ? await updateRecord('projects', editing.id, payload as Partial<Project>)
      : await addRecord('projects', payload);
    setSaving(false);
    if (ok) {
      toast(editing ? 'Projeto atualizado.' : 'Projeto criado.');
      onClose();
    }
  };

  return (
    <Modal open onClose={onClose} title={editing ? 'Editar projeto' : 'Novo projeto'} wide>
      <div className="space-y-3">
        <Field label="Nome *">
          <input className={inputCls} value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Descrição">
          <textarea rows={3} className={inputCls} value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Subsistema">
            <select className={inputCls} value={form.subsystem_id}
              onChange={(e) => setForm({ ...form, subsystem_id: e.target.value })}>
              <option value="">Geral (sem subsistema)</option>
              {data.subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          {data.subsystems.find((sub) => sub.id === form.subsystem_id)?.slug === 'gestao'
            && gestaoNucleos.length > 0 && (
            <Field label="Núcleo de Gestão">
              <select className={inputCls} value={form.nucleo_id}
                onChange={(e) => setForm({ ...form, nucleo_id: e.target.value })}>
                <option value="">Sem núcleo definido</option>
                {gestaoNucleos.map((n) => (
                  <option key={n.id} value={n.id}>{n.name}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Protótipo">
            <select className={inputCls} value={form.prototype_id}
              onChange={(e) => setForm({ ...form, prototype_id: e.target.value })}>
              <option value="">Sem protótipo</option>
              {data.prototypes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Responsável">
            <select className={inputCls} value={form.owner_id}
              onChange={(e) => setForm({ ...form, owner_id: e.target.value })}>
              <option value="">Sem responsável definido</option>
              {visibleMembers(data.members, currentUser?.id).filter((m) => m.status === 'ativo').map((m) => (
                <option key={m.id} value={m.id}>{m.full_name}</option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select className={inputCls} value={form.manual}
              onChange={(e) => setForm({ ...form, manual: e.target.value })}>
              <option value="automatico">
                Automático{derived && !derived.manual ? ` (hoje: ${derived.status})` : ''}
              </option>
              <option value="pausado">Pausado</option>
            </select>
          </Field>
          <Field label="Início">
            <input type="date" className={inputCls} value={form.starts_at}
              max={form.ends_at || undefined}
              onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
          </Field>
          <Field label="Prazo">
            <input type="date" className={inputCls} value={form.ends_at}
              min={form.starts_at || undefined}
              onChange={(e) => setForm({ ...form, ends_at: e.target.value })} />
          </Field>
        </div>
        <p className="text-xs text-neutral-600 dark:text-neutral-400">
          Status e progresso derivados das tarefas. Pausado e arquivado são manuais.
        </p>
        <ScopeNotice target={{
          area: 'projeto',
          action: editing ? 'editar' : 'criar',
          subsystemId: form.subsystem_id || null,
          nucleoId: form.nucleo_id || null,
          ownerId: editing?.owner_id ?? null,
        }} />
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          {editing ? (
            <button type="button" className="inline-flex min-h-10 items-center text-sm font-semibold text-red-600 hover:underline dark:text-red-400"
              onClick={() => onDeleteRequest(editing)}>
              Excluir projeto
            </button>
          ) : <span />}
          <span className="flex gap-2">
            <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
            <button type="button" className={btnPrimary} disabled={saving} onClick={() => void submit()}>
              {saving ? 'Salvando…' : editing ? 'Salvar' : 'Criar projeto'}
            </button>
          </span>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Cartão leve do Kanban: "Mover para" vive no menu, avançar/voltar por toque
// ---------------------------------------------------------------------------
