'use client';

// Trajetória na equipe (0056): linha do tempo cadastrada pela
// própria pessoa no perfil, no lugar dos eventos do site (cargo
// atribuído e removido a cada troca). O histórico do site segue
// gravado para auditoria, só não aparece aqui.
//
// Visual: trilho vertical com gradiente na identidade da equipe,
// nó e faixa lateral na cor do subsistema ou do núcleo de cada
// marco, data em selo, marco atual com anel amarelo e selo Atual.
// Cadastro pela própria pessoa; Capitania e Vice corrigem, com
// auditoria no servidor. Sugestão a partir do cargo e do vínculo
// atuais só preenche o formulário: nada grava sem confirmar.

import { Flag, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { civilToday } from '@/lib/format';
import { readableTextOn } from '@/lib/schedule';
import { useHub } from '@/lib/store';
import {
  TRAJECTORY_MONTHS, canEditTrajectory, sortTrajectory,
  suggestTrajectoryEntry, trajectoryContextLabel,
  trajectoryDateLabel, trajectoryEntryColor,
  validateTrajectoryInput, type TrajectoryInput,
} from '@/lib/trajetoria';
import type { Member, MemberTrajectoryEntry } from '@/lib/types';
import {
  btnGhost, btnPrimary, cardCls, ConfirmDeleteModal, Field, inputCls,
  Modal,
} from '../ui';
import { CompactEmpty, Pill } from './shared';

interface Draft extends TrajectoryInput {
  id?: string;
}

function emptyDraft(): Draft {
  const [year, month] = civilToday().split('-').map(Number);
  return {
    month, year, role_label: '', subsystem_id: null, nucleo_id: null,
    description: null, is_current: false,
  };
}

export function MemberTrajectory({ member }: { member: Member }) {
  const {
    data, currentUser, gestaoNucleos, nucleoMembers,
    saveTrajectoryEntry, deleteTrajectoryEntry, toast,
    loadedCollections, collectionLoadState, ensureCollections,
  } = useHub();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [toRemove, setToRemove] = useState<MemberTrajectoryEntry | null>(null);

  useEffect(() => {
    void ensureCollections(['member_trajectory']);
  }, [ensureCollections]);

  const entries = useMemo(
    () => sortTrajectory(data.member_trajectory
      .filter((entry) => entry.member_id === member.id)),
    [data.member_trajectory, member.id]);
  const canEdit = canEditTrajectory(currentUser, member.id);
  const isSelf = currentUser?.id === member.id;
  const loaded = loadedCollections.includes('member_trajectory');
  const loadFailed = collectionLoadState.member_trajectory === 'erro';

  const suggestion = useMemo(() => (canEdit && isSelf
    ? suggestTrajectoryEntry({
      member,
      subsystems: data.subsystems,
      nucleos: gestaoNucleos,
      nucleoMembers,
      existing: entries,
    })
    : null),
  [canEdit, isSelf, member, data.subsystems, gestaoNucleos,
    nucleoMembers, entries]);

  const openNew = (prefill?: TrajectoryInput) => {
    setError('');
    setDraft(prefill
      ? { ...prefill }
      : { ...emptyDraft(), is_current: entries.length === 0 });
  };
  const openEdit = (entry: MemberTrajectoryEntry) => {
    setError('');
    setDraft({
      id: entry.id,
      month: entry.month,
      year: entry.year,
      role_label: entry.role_label,
      subsystem_id: entry.subsystem_id ?? null,
      nucleo_id: entry.nucleo_id ?? null,
      description: entry.description ?? null,
      is_current: entry.is_current,
    });
  };

  const save = async () => {
    if (!draft || saving) return;
    const check = validateTrajectoryInput(draft);
    if (check) { setError(check); return; }
    setSaving(true);
    try {
      const saved = await saveTrajectoryEntry({
        ...draft, member_id: member.id,
      });
      if (saved) {
        toast(draft.id ? 'Marco atualizado.' : 'Marco cadastrado na trajetória.');
        setDraft(null);
      }
    } finally {
      setSaving(false);
    }
  };

  const contextValue = draft
    ? draft.nucleo_id
      ? `nucleo:${draft.nucleo_id}`
      : draft.subsystem_id
        ? `sub:${draft.subsystem_id}`
        : ''
    : '';
  const setContext = (value: string) => {
    if (!draft) return;
    if (value.startsWith('nucleo:')) {
      setDraft({
        ...draft, nucleo_id: value.slice('nucleo:'.length),
        subsystem_id: null,
      });
    } else if (value.startsWith('sub:')) {
      setDraft({
        ...draft, subsystem_id: value.slice('sub:'.length),
        nucleo_id: null,
      });
    } else {
      setDraft({ ...draft, subsystem_id: null, nucleo_id: null });
    }
  };

  const years = useMemo(() => {
    const current = Number(civilToday().slice(0, 4));
    return Array.from(
      { length: current - 2017 + 1 }, (_, i) => current - i);
  }, []);

  return (
    <section className={`${cardCls} max-w-3xl overflow-hidden`}
      aria-label="Trajetória na equipe">
      <div className="hazard-stripe h-2" aria-hidden />
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-title text-xl leading-tight">
              Trajetória na equipe
            </h2>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
              {isSelf
                ? 'Sua história na CalangoTec, marco a marco: quando entrou, por onde passou e onde está agora.'
                : 'História desta pessoa na CalangoTec, marco a marco, cadastrada por ela.'}
            </p>
          </div>
          {canEdit && (
            <button type="button" className={`${btnPrimary} min-h-11`}
              onClick={() => openNew()}>
              <Plus size={15} /> Adicionar marco
            </button>
          )}
        </div>

        {suggestion && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-calango/50 bg-calango/10 px-4 py-3">
            <Sparkles size={18}
              className="shrink-0 text-yellow-800 dark:text-calango" />
            <p className="min-w-0 flex-1 text-sm">
              <strong>Sugestão pelo cargo atual:</strong>{' '}
              {suggestion.summary}. Nada é gravado sem você confirmar
              e ajustar o mês em que começou.
            </p>
            <button type="button" className={`${btnGhost} min-h-11`}
              onClick={() => openNew(suggestion)}>
              Conferir e cadastrar
            </button>
          </div>
        )}

        {!loaded && !loadFailed ? (
          <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-400">
            Carregando a trajetória...
          </p>
        ) : loadFailed && entries.length === 0 ? (
          <div className="mt-4">
            <CompactEmpty
              title="Trajetória indisponível neste ambiente"
              hint="A leitura falhou ou a migration 0056 ainda não foi aplicada. Nada foi fingido: recarregue a página ou avise a Capitania." />
          </div>
        ) : entries.length === 0 ? (
          <div className="mt-4">
            <CompactEmpty
              title={isSelf
                ? 'Sua trajetória ainda está em branco'
                : 'Nenhum marco cadastrado ainda'}
              hint={isSelf
                ? 'Comece pelo ingresso: mês, ano, cargo e subsistema. Ex.: Abril 2025, Trainee de Freios.'
                : 'A pessoa ainda não cadastrou os marcos dela na equipe.'}
              action={canEdit ? (
                <button type="button" className={`${btnPrimary} min-h-11`}
                  onClick={() => openNew()}>
                  <Plus size={15} /> Cadastrar primeiro marco
                </button>
              ) : undefined} />
          </div>
        ) : (
          <ol className="relative mt-6 space-y-4">
            <span aria-hidden
              className="absolute bottom-3 left-[13px] top-3 w-1 rounded-full bg-gradient-to-b from-calango via-neutral-400/50 to-neutral-300 dark:via-carbon-600 dark:to-carbon-700 sm:left-[17px]" />
            {entries.map((entry) => {
              const color = trajectoryEntryColor(
                entry, data.subsystems, gestaoNucleos);
              const context = trajectoryContextLabel(
                entry, data.subsystems, gestaoNucleos);
              return (
                <li key={entry.id} className="relative pl-10 sm:pl-14">
                  <span aria-hidden
                    className={`absolute left-1 top-4 grid h-6 w-6 place-items-center rounded-full border-4 border-white shadow dark:border-carbon-850 sm:left-2 sm:h-8 sm:w-8 ${
                      entry.is_current
                        ? 'ring-4 ring-calango/50' : ''}`}
                    style={{ backgroundColor: color }}>
                    {entry.is_current && (
                      <Flag size={12}
                        style={{ color: readableTextOn(color) }} />
                    )}
                  </span>
                  <article
                    className={`rounded-xl border bg-neutral-50 p-4 dark:bg-carbon-900 ${
                      entry.is_current
                        ? 'border-calango/70 shadow-[0_0_0_1px_rgba(255,204,0,0.35)]'
                        : 'border-neutral-200 dark:border-carbon-700'}`}
                    style={{ borderLeftWidth: 5, borderLeftColor: color }}>
                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2">
                          <span
                            className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold"
                            style={{
                              backgroundColor: color,
                              color: readableTextOn(color),
                            }}>
                            {trajectoryDateLabel(entry.month, entry.year)}
                          </span>
                          {entry.is_current && (
                            <Pill tone="yellow">Marco atual</Pill>
                          )}
                        </p>
                        <h3 className="mt-2 font-title text-lg leading-tight">
                          {entry.role_label}
                        </h3>
                        <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-neutral-600 dark:text-neutral-300">
                          <span aria-hidden
                            className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: color }} />
                          <span className="break-words">{context}</span>
                        </p>
                        {entry.description && (
                          <p className="mt-2 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                            {entry.description}
                          </p>
                        )}
                      </div>
                      {canEdit && (
                        <div className="flex shrink-0 gap-1">
                          <button type="button"
                            aria-label={`Editar marco ${entry.role_label}`}
                            className="grid h-11 w-11 place-items-center rounded-lg text-yellow-800 hover:bg-calango/15 dark:text-calango"
                            onClick={() => openEdit(entry)}>
                            <Pencil size={16} />
                          </button>
                          <button type="button"
                            aria-label={`Excluir marco ${entry.role_label}`}
                            className="grid h-11 w-11 place-items-center rounded-lg text-red-600 hover:bg-red-500/10 dark:text-red-300"
                            onClick={() => setToRemove(entry)}>
                            <Trash2 size={16} />
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                </li>
              );
            })}
          </ol>
        )}

        <p className="mt-4 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          {canEdit && !isSelf
            ? 'Correção da Capitania ou da Vice-capitania fica registrada em auditoria. '
            : ''}
          Os eventos do site continuam gravados para auditoria, fora
          do perfil.
        </p>
      </div>

      {draft && (
        <Modal open onClose={() => setDraft(null)}
          title={draft.id ? 'Editar marco da trajetória' : 'Adicionar marco da trajetória'}>
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Mês *">
                <select className={`${inputCls} min-h-11`}
                  value={draft.month}
                  onChange={(e) => setDraft({
                    ...draft, month: Number(e.target.value),
                  })}>
                  {TRAJECTORY_MONTHS.map((name, index) => (
                    <option key={name} value={index + 1}>{name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Ano *">
                <select className={`${inputCls} min-h-11`}
                  value={draft.year}
                  onChange={(e) => setDraft({
                    ...draft, year: Number(e.target.value),
                  })}>
                  {years.map((year) => (
                    <option key={year} value={year}>{year}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Cargo ou função *">
              <input className={`${inputCls} min-h-11`}
                value={draft.role_label} maxLength={80}
                placeholder="Ex.: Trainee, Membro, Líder do núcleo de Gestão"
                autoComplete="off"
                onChange={(e) => setDraft({
                  ...draft, role_label: e.target.value,
                })} />
            </Field>
            <Field label="Subsistema ou núcleo">
              <select className={`${inputCls} min-h-11`}
                value={contextValue}
                onChange={(e) => setContext(e.target.value)}>
                <option value="">Equipe inteira, sem subsistema</option>
                <optgroup label="Subsistemas">
                  {data.subsystems
                    .filter((subsystem) => subsystem.is_active !== false)
                    .map((subsystem) => (
                      <option key={subsystem.id}
                        value={`sub:${subsystem.id}`}>
                        {subsystem.name}
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Núcleos de Gestão">
                  {gestaoNucleos
                    .filter((nucleo) => nucleo.is_active !== false)
                    .map((nucleo) => (
                      <option key={nucleo.id}
                        value={`nucleo:${nucleo.id}`}>
                        {nucleo.name}
                      </option>
                    ))}
                </optgroup>
              </select>
            </Field>
            <Field label="Descrição curta (opcional)">
              <textarea className={`${inputCls} min-h-20`}
                value={draft.description ?? ''} maxLength={280}
                placeholder="O que marcou essa fase, em uma ou duas frases."
                onChange={(e) => setDraft({
                  ...draft, description: e.target.value,
                })} />
            </Field>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 font-medium">
              <input type="checkbox" className="h-5 w-5 shrink-0"
                checked={draft.is_current}
                onChange={(e) => setDraft({
                  ...draft, is_current: e.target.checked,
                })} />
              Este é o meu marco atual
            </label>
            <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Só um marco fica como atual: marcar este desmarca o
              anterior, sem apagar nenhum marco.
            </p>
            {error && (
              <p role="alert" className="font-bold text-red-600 dark:text-red-300">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={`${btnGhost} min-h-11`}
                onClick={() => setDraft(null)}>Cancelar</button>
              <button type="button" className={`${btnPrimary} min-h-11`}
                disabled={saving}
                onClick={() => void save()}>
                {saving ? 'Salvando...' : 'Salvar marco'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {toRemove && (
        <ConfirmDeleteModal open
          title="Excluir marco da trajetória"
          body={(
            <p>
              Excluir <strong>{toRemove.role_label}</strong> de{' '}
              {trajectoryDateLabel(toRemove.month, toRemove.year)}?
              O marco sai da linha do tempo. A exclusão fica
              registrada em auditoria.
            </p>
          )}
          onClose={() => setToRemove(null)}
          onConfirm={async () => {
            const ok = await deleteTrajectoryEntry(toRemove.id);
            if (ok) toast('Marco excluído da trajetória.');
            return ok;
          }} />
      )}
    </section>
  );
}
