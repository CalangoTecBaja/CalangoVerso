'use client';

// Trajetória na equipe (0056): linha do tempo cadastrada pela
// própria pessoa no perfil, no lugar dos eventos do site (cargo
// atribuído e removido a cada troca). O histórico do site segue
// gravado para auditoria, só não aparece aqui.
//
// Visual de barra de progresso enxuta: trilho vertical com nós,
// trecho entre marcos em gradiente das cores dos contextos,
// marco atual no topo em evidência e o primeiro embaixo. Ao lado
// do mês vai a marca do contexto: ícone do subsistema, logotipo
// da equipe na Capitania ou traço de reserva sem vínculo.
// Cadastro pela própria pessoa; Capitania e Vice corrigem, com
// auditoria no servidor. Cargo é selecionável da hierarquia e
// Piloto é função separada combinável ao cargo (0059): marco
// antigo só de Piloto continua legível e, ao editar, a pessoa
// escolhe o cargo da época com a função já marcada. Em Gestão,
// quem não é Gerente escolhe um dos núcleos; Gerente de Gestão
// não tem núcleo.

import { Check, Flag, Pencil, Plus, Trash2 } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useMemo, useState } from 'react';
import { civilToday } from '@/lib/format';
import { useHub } from '@/lib/store';
import {
  TRAJECTORY_MONTHS, TRAJECTORY_ROLE_OPTIONS, applyTrajectoryArea,
  canEditTrajectory, isGestaoSubsystem, isLegacyPilotOnly,
  sortTrajectory, trajectoryAreaOf, trajectoryContextLabel,
  trajectoryDateLabel, trajectoryEntryColor, trajectoryHeaderMark,
  trajectoryIsPilot,
  trajectoryNeedsNucleo, trajectoryShowsPilotBadge,
  validateTrajectoryForm, type TrajectoryArea, type TrajectoryInput,
} from '@/lib/trajetoria';
import type { Member, MemberTrajectoryEntry } from '@/lib/types';
import {
  btnGhost, btnPrimary, cardCls, ConfirmDeleteModal, Field, inputCls,
  Modal,
} from '../ui';
import { CompactEmpty, Pill } from './shared';
import { SubsystemIcon, subsystemIconSlug } from '../subsystem-icon';

interface Draft extends TrajectoryInput {
  id?: string;
}

function emptyDraft(): Draft {
  const [year, month] = civilToday().split('-').map(Number);
  return {
    month, year, role_label: '', is_pilot: false,
    subsystem_id: null, nucleo_id: null,
    description: null, is_current: false,
  };
}

export function MemberTrajectory({ member }: { member: Member }) {
  const {
    data, currentUser, gestaoNucleos,
    saveTrajectoryEntry, deleteTrajectoryEntry, toast,
    loadedCollections, collectionLoadState, ensureCollections,
  } = useHub();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [area, setArea] = useState<TrajectoryArea>('');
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

  const gestaoSubsystem = data.subsystems.find(isGestaoSubsystem);
  const technicalSubsystems = data.subsystems.filter(
    (subsystem) => subsystem.is_active !== false
      && !isGestaoSubsystem(subsystem));
  const activeNucleos = gestaoNucleos.filter(
    (nucleo) => nucleo.is_active !== false);
  const needsNucleo = draft
    ? trajectoryNeedsNucleo(area, draft.role_label) : false;
  // Marco antigo em texto livre fora da lista continua editável:
  // o rótulo gravado entra como opção preservada.
  const legacyRole = draft?.role_label
    && !(TRAJECTORY_ROLE_OPTIONS as readonly string[])
      .includes(draft.role_label)
    ? draft.role_label : null;

  const legacyPilotOnly = draft ? isLegacyPilotOnly(draft) : false;
  const oldest = entries.length
    ? [...entries].sort((a, b) => a.year - b.year || a.month - b.month)[0]
    : null;

  const openNew = () => {
    setError('');
    setArea('');
    setDraft({ ...emptyDraft(), is_current: entries.length === 0 });
  };
  const openEdit = (entry: MemberTrajectoryEntry) => {
    setError('');
    setArea(trajectoryAreaOf(entry, data.subsystems));
    setDraft({
      id: entry.id,
      month: entry.month,
      year: entry.year,
      role_label: entry.role_label,
      is_pilot: trajectoryIsPilot(entry),
      subsystem_id: entry.subsystem_id ?? null,
      nucleo_id: entry.nucleo_id ?? null,
      description: entry.description ?? null,
      is_current: entry.is_current,
    });
  };
  const close = () => { setDraft(null); setArea(''); setError(''); };

  const setRole = (roleLabel: string) => {
    if (!draft) return;
    setDraft({
      ...draft, role_label: roleLabel,
      is_pilot: draft.is_pilot
        || roleLabel.trim().toLowerCase() === 'piloto',
      ...applyTrajectoryArea(
        draft, area, roleLabel, gestaoSubsystem?.id ?? null),
    });
  };
  const setAreaAndLink = (nextArea: TrajectoryArea) => {
    if (!draft) return;
    setArea(nextArea);
    setDraft({
      ...draft,
      ...applyTrajectoryArea(
        draft, nextArea, draft.role_label,
        gestaoSubsystem?.id ?? null),
    });
  };

  const save = async () => {
    if (!draft || saving) return;
    const check = validateTrajectoryForm(draft, area);
    if (check) { setError(check); return; }
    setSaving(true);
    try {
      const saved = await saveTrajectoryEntry({
        ...draft, member_id: member.id,
      });
      if (saved) {
        toast(draft.id ? 'Marco atualizado.' : 'Marco cadastrado na trajetória.');
        close();
      }
    } finally {
      setSaving(false);
    }
  };

  const years = useMemo(() => {
    const current = Number(civilToday().slice(0, 4));
    return Array.from(
      { length: current - 2017 + 1 }, (_, i) => current - i);
  }, []);

  return (
    <section className={`${cardCls} max-w-3xl p-4`}
      aria-label="Trajetória na equipe">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-title text-lg leading-tight">
            Trajetória na equipe
          </h2>
          {entries.length > 0 && oldest && (
            <p className="mt-0.5 text-xs font-medium text-neutral-600 dark:text-neutral-400">
              {entries.length}{' '}
              {entries.length === 1 ? 'marco' : 'marcos'} desde{' '}
              {trajectoryDateLabel(oldest.month, oldest.year)}
            </p>
          )}
        </div>
        {canEdit && (
          <button type="button" className={`${btnPrimary} min-h-10`}
            onClick={openNew}>
            <Plus size={15} /> Adicionar marco
          </button>
        )}
      </div>

      {!loaded && !loadFailed ? (
        <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
          Carregando a trajetória...
        </p>
      ) : loadFailed && entries.length === 0 ? (
        <div className="mt-3">
          <CompactEmpty
            title="Trajetória indisponível neste ambiente"
            hint="A leitura falhou ou a migration da trajetória ainda não foi aplicada. Nada foi fingido: recarregue a página ou avise a Capitania." />
        </div>
      ) : entries.length === 0 ? (
        <div className="mt-3">
          <CompactEmpty
            title={isSelf
              ? 'Sua trajetória ainda está em branco'
              : 'Nenhum marco cadastrado ainda'}
            hint={isSelf
              ? 'Comece pelo ingresso: mês, ano, cargo e área. Ex.: Abril 2025, Trainee de Freios.'
              : 'A pessoa ainda não cadastrou os marcos dela na equipe.'} />
        </div>
      ) : (
        <ol className="relative mt-3">
          {entries.map((entry, index) => {
            const color = trajectoryEntryColor(
              entry, data.subsystems, gestaoNucleos);
            const next = entries[index + 1];
            const nextColor = next
              ? trajectoryEntryColor(next, data.subsystems, gestaoNucleos)
              : color;
            const context = trajectoryContextLabel(
              entry, data.subsystems, gestaoNucleos);
            const headerMark = trajectoryHeaderMark(
              entry, data.subsystems);
            const headerIconSlug = headerMark.kind === 'subsystem'
              ? subsystemIconSlug(headerMark.slug) : null;
            const last = index === entries.length - 1;
            return (
              <li key={entry.id}
                aria-current={entry.is_current ? 'true' : undefined}
                className="relative grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3">
                <div aria-hidden className="relative flex justify-center">
                  {!last && (
                    <span
                      className="absolute bottom-[-16px] w-[3px] rounded-full opacity-90"
                      style={{
                        top: entry.is_current ? '2.25rem' : '1.75rem',
                        background: `linear-gradient(to bottom, ${color}, ${nextColor})`,
                      }} />
                  )}
                  {entry.is_current ? (
                    <span className="z-10 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-calango text-black shadow-[0_0_18px_rgba(255,204,0,0.45)] ring-4 ring-calango/25">
                      <Check size={16} strokeWidth={3.5} />
                    </span>
                  ) : (
                    <span
                      className="z-10 mt-1 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border-[3px] bg-white dark:bg-carbon-900"
                      style={{ borderColor: color }}>
                      <span className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: color }} />
                    </span>
                  )}
                </div>
                <div className={`flex min-w-0 items-start gap-1 ${last ? 'pb-1' : 'pb-5'}`}>
                  <div className={`min-w-0 flex-1 rounded-xl px-3 py-2 ${
                    entry.is_current
                      ? 'bg-calango/10 ring-1 ring-calango/35'
                      : ''}`}>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-bold uppercase tracking-[0.14em] text-neutral-600 dark:text-neutral-400">
                      {headerMark.kind === 'logo' ? (
                        <Image src="/logo-calangotec-baja.png" alt=""
                          aria-hidden width={24} height={24}
                          className="h-6 w-6 shrink-0 object-contain" />
                      ) : headerMark.kind === 'subsystem'
                        && headerIconSlug ? (
                          <SubsystemIcon slug={headerIconSlug} size={20}
                            color={headerMark.color}
                            className="shrink-0" />
                        ) : (
                          <span aria-hidden
                            className="h-1.5 w-6 shrink-0 rounded-full"
                            style={{ backgroundColor: color }} />
                        )}
                      {trajectoryDateLabel(entry.month, entry.year)}
                      {entry.is_current && (
                        <Pill tone="yellow">Marco atual</Pill>
                      )}
                      {trajectoryShowsPilotBadge(entry) && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-calango/60 bg-calango/10 px-2 py-0.5 text-[11px] font-bold normal-case tracking-normal text-yellow-800 dark:text-calango">
                          <Flag size={11} aria-hidden /> Piloto
                        </span>
                      )}
                    </p>
                    <p className="mt-1 break-words text-base font-bold leading-snug">
                      {entry.role_label}
                    </p>
                    <p className="mt-0.5 break-words text-sm text-neutral-600 dark:text-neutral-400">
                      {context}
                      {entry.description ? ` · ${entry.description}` : ''}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex shrink-0">
                      <button type="button"
                        aria-label={`Editar marco ${entry.role_label}`}
                        className="grid h-10 w-10 place-items-center rounded-lg text-yellow-800 hover:bg-calango/15 dark:text-calango"
                        onClick={() => openEdit(entry)}>
                        <Pencil size={15} />
                      </button>
                      <button type="button"
                        aria-label={`Excluir marco ${entry.role_label}`}
                        className="grid h-10 w-10 place-items-center rounded-lg text-red-600 hover:bg-red-500/10 dark:text-red-300"
                        onClick={() => setToRemove(entry)}>
                        <Trash2 size={15} />
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {canEdit && !isSelf && entries.length > 0 && (
        <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
          Correção da Capitania ou da Vice-capitania fica registrada
          em auditoria.
        </p>
      )}

      {draft && (
        <Modal open onClose={close}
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
            <Field label="Cargo *">
              <select className={`${inputCls} min-h-11`}
                value={draft.role_label}
                onChange={(e) => setRole(e.target.value)}>
                <option value="">Escolha o cargo</option>
                {TRAJECTORY_ROLE_OPTIONS.map((role) => (
                  <option key={role} value={role}>{role}</option>
                ))}
                {legacyRole && (
                  <option value={legacyRole}>
                    {legacyPilotOnly
                      ? 'Piloto (marco antigo, escolha o cargo da época)'
                      : `${legacyRole} (já cadastrado)`}
                  </option>
                )}
              </select>
            </Field>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-neutral-300 p-3 dark:border-carbon-700">
              <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0"
                checked={draft.is_pilot}
                disabled={legacyPilotOnly}
                onChange={(e) => setDraft({
                  ...draft, is_pilot: e.target.checked,
                })} />
              <span>
                <span className="flex items-center gap-1.5 font-semibold">
                  <Flag size={14} aria-hidden
                    className="text-yellow-700 dark:text-calango" />
                  Também era Piloto neste marco
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {legacyPilotOnly
                    ? 'Marco antigo só de Piloto. Escolha o cargo da época acima para combinar cargo e função; sem escolher, ele continua legível como Piloto.'
                    : 'Piloto é função somada ao cargo: a pessoa continua no cargo escolhido e também pilota, sem marco separado.'}
                </span>
              </span>
            </label>
            <Field label="Área">
              <select className={`${inputCls} min-h-11`}
                value={area}
                onChange={(e) => setAreaAndLink(e.target.value)}>
                <option value="">Equipe inteira</option>
                <optgroup label="Subsistemas">
                  {technicalSubsystems.map((subsystem) => (
                    <option key={subsystem.id} value={subsystem.id}>
                      {subsystem.name}
                    </option>
                  ))}
                  <option value="gestao">Gestão</option>
                </optgroup>
              </select>
            </Field>
            {needsNucleo && (
              <Field label="Núcleo de Gestão *">
                <select className={`${inputCls} min-h-11`}
                  value={draft.nucleo_id ?? ''}
                  onChange={(e) => setDraft({
                    ...draft, nucleo_id: e.target.value || null,
                    subsystem_id: null,
                  })}>
                  <option value="">Escolha o núcleo</option>
                  {activeNucleos.map((nucleo) => (
                    <option key={nucleo.id} value={nucleo.id}>
                      {nucleo.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {area === 'gestao' && !needsNucleo && (
              <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Gerente de Gestão comanda todos os núcleos: este
                marco fica sem núcleo.
              </p>
            )}
            <Field label="Descrição curta (opcional)">
              <textarea className={`${inputCls} min-h-16`}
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
                onClick={close}>Cancelar</button>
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
