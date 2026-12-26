'use client';

// Detalhe da tarefa (OR7: separado de projetos.tsx): comentários,
// checklist, links de evidência e histórico.

import Link from 'next/link';
import { CheckCircle2, ChevronLeft, ChevronRight, ExternalLink, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { adjacentTaskStatus, canCommentOnTask, canDeleteComment, checklistProgress, checklistTogglePatch, PRIORITY_LABELS, TASK_COLUMNS, validateEvidenceLink } from '@/lib/projects';
import { dependencyState, isTaskOverdue } from '@/lib/schedule';
import { useHub } from '@/lib/store';
import { TASK_STATUS_LABELS, type Task, type TaskStatus } from '@/lib/types';
import { btnGhost, btnPrimary, inputCls, Modal } from '../ui';
import { SelfAssignButton, TaskBadges, TaskCounts } from './projetos-views';
import { Pill, SubsystemChip, SubsystemDot, useNames, ViewInMapLink } from './shared';
import { ScopeNotice } from './escopo';
import { PriorityPill, type TaskActions } from './projetos-acoes';

export function TaskDetailModal({ task, actions, onClose }: {
  task: Task; actions: TaskActions; onClose: () => void;
}) {
  const { data, currentUser, addRecord, updateRecord, removeRecord, toast } = useHub();
  const names = useNames();
  const editable = actions.canEdit(task);
  const [commentBody, setCommentBody] = useState('');
  const [checklistTitle, setChecklistTitle] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const deps = dependencyState(task, data.tasks);
  const dependents = data.tasks.filter((t) => t.depends_on_ids.includes(task.id));
  const comments = data.task_comments
    .filter((c) => c.task_id === task.id)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const checklist = data.task_checklist_items
    .filter((i) => i.task_id === task.id)
    .sort((a, b) => a.sort_order - b.sort_order
      || a.created_at.localeCompare(b.created_at));
  const progress = checklistProgress(checklist);
  const links = data.task_links
    .filter((l) => l.task_id === task.id)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const history = data.task_history
    .filter((h) => h.task_id === task.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const overdueDays = isTaskOverdue(task) && task.due_at
    ? Math.max(1, Math.ceil((Date.now() - new Date(task.due_at).getTime()) / 86400000))
    : 0;
  const prevStatus = adjacentTaskStatus(task.status, -1);
  const nextStatus = adjacentTaskStatus(task.status, 1);

  const submitComment = async () => {
    if (!commentBody.trim() || !currentUser) return;
    setSaving(true);
    const ok = await addRecord('task_comments', {
      task_id: task.id, author_id: currentUser.id, body: commentBody.trim(),
    });
    setSaving(false);
    if (ok) { setCommentBody(''); toast('Comentário publicado.'); }
  };

  const submitChecklist = async () => {
    if (!checklistTitle.trim()) return;
    const ok = await addRecord('task_checklist_items', {
      task_id: task.id, title: checklistTitle.trim(), is_done: false,
      sort_order: checklist.length, created_by: currentUser?.id,
    });
    if (ok) setChecklistTitle('');
  };

  const submitLink = async () => {
    const error = validateEvidenceLink(linkLabel, linkUrl);
    if (error) { toast(error, 'erro'); return; }
    const ok = await addRecord('task_links', {
      task_id: task.id, label: linkLabel.trim(), url: linkUrl.trim(),
      created_by: currentUser?.id,
    });
    if (ok) { setLinkLabel(''); setLinkUrl(''); toast('Link de evidência adicionado.'); }
  };

  const removeWithConfirm = async (
    collection: 'task_comments' | 'task_checklist_items' | 'task_links',
    id: string,
  ) => {
    if (confirmRemove !== id) { setConfirmRemove(id); return; }
    setConfirmRemove(null);
    await removeRecord(collection, id);
  };

  const removeButton = (
    collection: 'task_comments' | 'task_checklist_items' | 'task_links',
    id: string, label: string,
  ) => (
    <button
      type="button"
      aria-label={label}
      className={`min-h-10 shrink-0 rounded-lg border px-2.5 py-1 text-xs font-bold ${
        confirmRemove === id
          ? 'border-red-500 bg-red-600 text-white'
          : 'border-neutral-300 text-red-600 dark:border-carbon-700 dark:text-red-400'}`}
      onClick={() => void removeWithConfirm(collection, id)}
    >
      {confirmRemove === id ? 'Excluir?' : <Trash2 size={13} />}
    </button>
  );

  const meta: [string, ReactNode][] = [
    ['Status', TASK_STATUS_LABELS[task.status]],
    ['Prioridade', PRIORITY_LABELS[task.priority]],
    ['Projeto', task.project_id
      ? <Link className="font-semibold text-yellow-800 hover:underline dark:text-calango"
          href={`/projetos/${task.project_id}`}>{names.project(task.project_id)}</Link>
      : 'Sem projeto'],
    ['Subsistema', names.subsystem(task.subsystem_id)],
    ['Responsáveis', task.assignee_ids.map((id) => names.member(id)).join(', ') || 'Sem responsável'],
    ['Início', fmtDate(task.starts_at)],
    ['Prazo', task.due_at
      ? `${fmtDate(task.due_at)}${overdueDays ? `, em atraso há ${overdueDays} ${overdueDays === 1 ? 'dia' : 'dias'}` : ''}`
      : 'Sem prazo'],
    ['Marco', task.is_milestone ? 'Sim' : 'Não'],
    ['Criada por', `${names.member(task.created_by)} · ${fmtDateTime(task.created_at)}`],
    ...(task.status === 'concluido'
      ? [['Concluída', task.completed_at
        ? `${fmtDateTime(task.completed_at)}${task.completed_by ? ` por ${names.member(task.completed_by)}` : ''}`
        : 'Sem registro de quando (concluída antes do histórico)'] as [string, ReactNode]]
      : []),
  ];

  return (
    <Modal open onClose={onClose} title="Detalhe da tarefa" wide>
      <div className="space-y-5">
        <div>
          <h3 className="text-lg font-bold leading-snug">{task.title}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <PriorityPill priority={task.priority} />
            <SubsystemChip subsystemId={task.subsystem_id} />
            <TaskBadges task={task} allTasks={data.tasks} />
            <TaskCounts task={task} commentCounts={actions.commentCounts}
              checklistCounts={actions.checklistCounts} />
          </div>
          {task.description && (
            <p className="mt-3 whitespace-pre-wrap text-sm text-neutral-600 dark:text-neutral-300">
              {task.description}
            </p>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
          {meta.map(([label, value]) => (
            <div key={label}>
              <dt className="text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">{label}</dt>
              <dd className="mt-0.5">{value}</dd>
            </div>
          ))}
        </dl>

        {editable && (
          <ScopeNotice target={{
            area: 'tarefa', action: 'mover',
            subsystemId: task.subsystem_id ?? null,
            nucleoId: (task as unknown as { nucleo_id?: string }).nucleo_id ?? null,
            assigneeIds: task.assignee_ids,
            ownerId: task.created_by ?? null,
          }} />
        )}

        {/* Ações: editar/mover/concluir/+ Sou eu conforme permissão */}
        <div className="flex flex-wrap items-center gap-2 border-y border-neutral-200 py-3 dark:border-carbon-700">
          {editable && (
            <>
              <button type="button" className={btnPrimary}
                onClick={() => actions.openEditTask(task)}>
                Editar
              </button>
              <label className="flex items-center gap-1.5 text-sm">
                Mover para
                <select
                  aria-label="Mover tarefa para"
                  className="rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-900"
                  value={task.status}
                  onChange={(e) => void actions.moveTask(task, e.target.value as TaskStatus)}
                >
                  {TASK_COLUMNS.map((s) => (
                    <option key={s} value={s}>{TASK_STATUS_LABELS[s]}</option>
                  ))}
                </select>
              </label>
              {prevStatus && (
                <button type="button" className={btnGhost}
                  onClick={() => void actions.moveTask(task, prevStatus)}>
                  <ChevronLeft size={15} /> {TASK_STATUS_LABELS[prevStatus]}
                </button>
              )}
              {nextStatus && (
                <button type="button" className={btnGhost}
                  onClick={() => void actions.moveTask(task, nextStatus)}>
                  {TASK_STATUS_LABELS[nextStatus]} <ChevronRight size={15} />
                </button>
              )}
              {task.status !== 'concluido' ? (
                <button type="button"
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800"
                  onClick={() => void actions.moveTask(task, 'concluido')}>
                  <CheckCircle2 size={15} /> Concluir
                </button>
              ) : (
                <button type="button" className={btnGhost}
                  onClick={() => void actions.moveTask(task, 'em_andamento')}>
                  <RotateCcw size={15} /> Reabrir
                </button>
              )}
            </>
          )}
          <SelfAssignButton task={task} currentUserId={currentUser?.id}
            canManage={actions.canManageTasks}
            onSelfAssign={(t) => void actions.selfAssign(t)} />
          <ViewInMapLink type={task.is_milestone ? 'marco' : 'tarefa'} id={task.id} />
          {actions.canManageTasks && (
            <button type="button"
              className="ml-auto inline-flex min-h-10 items-center text-sm font-semibold text-red-600 hover:underline dark:text-red-400"
              onClick={() => actions.setConfirmDelete(task)}>
              Excluir tarefa
            </button>
          )}
          {!editable && (
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Só leitura e comentários para você.
            </p>
          )}
        </div>

        {/* Dependências e dependentes com estado */}
        {(deps.total > 0 || dependents.length > 0) && (
          <section>
            <h4 className="mb-2 font-title text-xl ">
              Dependências
            </h4>
            {deps.total > 0 && (
              <>
                {deps.blocked && (
                  <p className="mb-2 text-sm text-neutral-600 dark:text-neutral-400">
                    Bloqueada por {deps.pending.length + deps.missingIds.length}{' '}
                    {deps.pending.length + deps.missingIds.length === 1 ? 'dependência' : 'dependências'}.
                  </p>
                )}
                <ul className="space-y-1.5 text-sm">
                  {task.depends_on_ids.map((id) => {
                    const dep = data.tasks.find((t) => t.id === id);
                    if (!dep) {
                      return <li key={id} className="text-red-600 dark:text-red-400">Dependência removida</li>;
                    }
                    return (
                      <li key={id} className="flex flex-wrap items-center gap-2">
                        <SubsystemDot subsystemId={dep.subsystem_id} />
                        <button type="button"
                          className="text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                          onClick={() => actions.setDetailId(dep.id)}>
                          {dep.is_milestone ? 'Marco: ' : ''}{dep.title}
                        </button>
                        <Pill tone={dep.status === 'concluido' ? 'green' : 'red'}>
                          {TASK_STATUS_LABELS[dep.status]}
                        </Pill>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            {dependents.length > 0 && (
              <>
                <p className="mb-2 mt-3 text-sm font-semibold">
                  Libera ao concluir ({dependents.length}):
                </p>
                <ul className="space-y-1.5 text-sm">
                  {dependents.map((dep) => (
                    <li key={dep.id} className="flex flex-wrap items-center gap-2">
                      <SubsystemDot subsystemId={dep.subsystem_id} />
                      <button type="button"
                        className="text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                        onClick={() => actions.setDetailId(dep.id)}>
                        {dep.title}
                      </button>
                      <Pill>{TASK_STATUS_LABELS[dep.status]}</Pill>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        {/* Checklist estruturado (decisão P2: sem subtarefa por enquanto) */}
        <section>
          <h4 className="mb-2 font-title text-xl ">
            Checklist {checklist.length > 0 && `(${progress.done}/${progress.total})`}
          </h4>
          {checklist.length > 0 && (
            <div className="mb-2 h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-800">
              <div className="h-full bg-emerald-500 transition-all"
                style={{ width: `${progress.ratio * 100}%` }} />
            </div>
          )}
          {checklist.length === 0
            ? <p className="text-sm text-neutral-600 dark:text-neutral-400">Sem itens.</p>
            : (
              <ul className="space-y-1.5">
                {checklist.map((item) => (
                  <li key={item.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-yellow-500"
                      checked={item.is_done}
                      disabled={!editable}
                      aria-label={`Marcar "${item.title}"`}
                      onChange={() => void updateRecord(
                        'task_checklist_items', item.id,
                        checklistTogglePatch(item, currentUser?.id),
                      )}
                    />
                    <span className={`min-w-0 flex-1 ${item.is_done ? 'text-neutral-600 dark:text-neutral-400 line-through' : ''}`}>
                      {item.title}
                      {item.is_done && item.done_by && (
                        <span className="block text-xs text-neutral-600 dark:text-neutral-400 no-underline">
                          {names.member(item.done_by)} · {fmtDateTime(item.done_at)}
                        </span>
                      )}
                    </span>
                    {editable && removeButton('task_checklist_items', item.id, `Remover "${item.title}"`)}
                  </li>
                ))}
              </ul>
            )}
          {editable && (
            <div className="mt-2 flex gap-2">
              <input
                className={inputCls} value={checklistTitle}
                placeholder="Novo item do checklist…"
                aria-label="Novo item do checklist"
                onChange={(e) => setChecklistTitle(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void submitChecklist(); }}
              />
              <button type="button" className={btnGhost} onClick={() => void submitChecklist()}>
                <Plus size={15} /> Item
              </button>
            </div>
          )}
        </section>

        {/* Links de evidência (upload de anexo: limite declarado) */}
        <section>
          <h4 className="mb-2 font-title text-xl ">
            Evidências (links)
          </h4>
          {links.length === 0
            ? <p className="text-sm text-neutral-600 dark:text-neutral-400">Sem links.</p>
            : (
              <ul className="space-y-1.5 text-sm">
                {links.map((link) => (
                  <li key={link.id} className="flex items-center gap-2">
                    <a href={link.url} target="_blank" rel="noreferrer"
                      className="flex min-w-0 flex-1 items-center gap-1.5 font-medium text-yellow-800 hover:underline dark:text-calango">
                      <ExternalLink size={14} className="shrink-0" />
                      <span className="truncate">{link.label}</span>
                    </a>
                    <span className="hidden shrink-0 text-xs text-neutral-600 dark:text-neutral-400 sm:block">
                      {names.member(link.created_by)} · {fmtDate(link.created_at)}
                    </span>
                    {editable && removeButton('task_links', link.id, `Remover link "${link.label}"`)}
                  </li>
                ))}
              </ul>
            )}
          {editable && (
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input className={inputCls} value={linkLabel} placeholder="Rótulo (ex.: foto do teste)"
                aria-label="Rótulo do link" onChange={(e) => setLinkLabel(e.target.value)} />
              <input className={inputCls} value={linkUrl} placeholder="https://…"
                aria-label="URL do link" inputMode="url"
                onChange={(e) => setLinkUrl(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void submitLink(); }} />
              <button type="button" className={btnGhost} onClick={() => void submitLink()}>
                <Plus size={15} /> Link
              </button>
            </div>
          )}
        </section>

        {/* Comentários (task_comments) */}
        <section>
          <h4 className="mb-2 font-title text-xl ">
            Comentários ({comments.length})
          </h4>
          {comments.length === 0
            ? <p className="text-sm text-neutral-600 dark:text-neutral-400">Sem comentários.</p>
            : (
              <ul className="space-y-3">
                {comments.map((comment) => (
                  <li key={comment.id} className="rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                    <p className="flex items-center justify-between gap-2 text-xs text-neutral-600 dark:text-neutral-400">
                      <span>
                        <strong className="text-neutral-600 dark:text-neutral-300">
                          {names.member(comment.author_id)}
                        </strong>
                        {' · '}{fmtDateTime(comment.created_at)}
                      </span>
                      {canDeleteComment(comment, currentUser?.id, actions.canManageTasks)
                        && removeButton('task_comments', comment.id, 'Excluir comentário')}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm">{comment.body}</p>
                  </li>
                ))}
              </ul>
            )}
          {canCommentOnTask(currentUser) ? (
            <div className="mt-3 space-y-2">
              <textarea
                rows={2} className={inputCls} value={commentBody}
                placeholder="Comentar como você…"
                aria-label="Novo comentário"
                onChange={(e) => setCommentBody(e.target.value)}
              />
              <div className="flex justify-end">
                <button type="button" className={btnPrimary} disabled={saving || !commentBody.trim()}
                  onClick={() => void submitComment()}>
                  {saving ? 'Publicando…' : 'Comentar'}
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
              Comentar exige membro ativo com cargo.
            </p>
          )}
        </section>

        {/* Histórico auditável (sem passado inventado) */}
        <section>
          <h4 className="mb-2 font-title text-xl ">
            Histórico
          </h4>
          {history.length === 0
            ? (
              <p className="text-sm text-neutral-600 dark:text-neutral-400"
                title="Criação e conclusão acima vêm dos campos da tarefa, sem passado inventado.">
                Sem eventos ainda. Registro a partir de agora.
              </p>
            )
            : (
              <ul className="space-y-1.5 text-sm">
                {history.map((event) => (
                  <li key={event.id} className="flex flex-wrap gap-x-2 text-neutral-600 dark:text-neutral-300">
                    <span className="text-xs text-neutral-600 dark:text-neutral-400">{fmtDateTime(event.created_at)}</span>
                    <span className="font-medium">{names.member(event.actor_id)}</span>
                    <span>{event.detail}</span>
                  </li>
                ))}
              </ul>
            )}
        </section>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Formulário da tarefa (criar na coluna certa, status editável, herança de
// subsistema do projeto, seletores com busca, validação de datas)
// ---------------------------------------------------------------------------
