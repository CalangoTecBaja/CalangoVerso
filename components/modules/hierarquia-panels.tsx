'use client';

// Painéis da hierarquia H1+H2 compartilhados entre Administração,
// Equipe e perfil: selo técnico de Administrador, função Piloto e
// núcleos de Gestão. Cargo, função e selo aparecem sempre separados:
// Piloto somado ao cargo, Administrador como selo técnico sem comando.

import { BadgeCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  NUCLEO_SCOPE_NOTICE, canManageNucleos, isCommand, isGestaoSubsystem,
  isPilot, isSystemAdmin, memberBadges, memberRoleSummary, nucleosOfMember,
  singleRoleOf,
} from '@/lib/hierarquia';
import { displayName } from '@/lib/members';
import { useHub } from '@/lib/store';
import type { Member } from '@/lib/types';
import { btnGhost, btnPrimary, ConfirmModal, Field, inputCls } from '../ui';
import { CompactEmpty, Pill, SectionBlock } from './shared';

/** Cargo único e função Piloto em selos; Administrador é só o selo
 *  de verificação, com rótulo acessível e título. */
export function MemberIdentityPills({ member, hideRole = false }: {
  member: Member;
  /** Quando o cargo único já aparece em texto ao lado, só função e selo. */
  hideRole?: boolean;
}) {
  const { systemAdminIds } = useHub();
  const badges = memberBadges({
    ...member,
    isSystemAdmin: systemAdminIds.includes(member.id) || isSystemAdmin(member),
  });
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {hideRole ? null : badges.roles.length
        ? badges.roles.map((label) => (
          <Pill key={label} tone="yellow">{label}</Pill>
        ))
        : <Pill>Sem cargo</Pill>}
      {badges.pilot && <Pill tone="green">Piloto</Pill>}
      {badges.systemAdmin && (
        <span role="img" aria-label="Administrador, selo técnico"
          title="Administrador, selo técnico"
          className="inline-flex shrink-0 items-center text-yellow-800 dark:text-calango">
          <BadgeCheck size={18} aria-hidden />
        </span>
      )}
    </span>
  );
}

/** Aviso honesto quando as migrations da hierarquia ainda não estão
 *  neste ambiente. Sem aviso, nada é renderizado. */
export function HierarchyNoticeBanner() {
  const { hierarchyNotice } = useHub();
  if (!hierarchyNotice) return null;
  return (
    <p
      role="alert"
      className="mb-4 break-words rounded-xl border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-4 py-3 text-sm leading-relaxed text-neutral-800 dark:text-neutral-100"
    >
      {hierarchyNotice}
    </p>
  );
}

/**
 * Selo técnico de Administrador: quem já é administrador concede e
 * remove, sempre para outra pessoa (a concessão é a aprovação de outro
 * administrador), nunca para trainee e nunca removendo o último selo.
 * As recusas chegam em mensagem clara do store e do banco.
 */
export function SystemAdminPanel() {
  const {
    data, currentUser, systemAdminIds, setSystemAdmin, hierarchyNotice,
  } = useHub();
  const [candidateId, setCandidateId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRemoveSeal, setConfirmRemoveSeal] = useState<Member | null>(null);
  const actorIsAdmin = isSystemAdmin(currentUser)
    || Boolean(currentUser && systemAdminIds.includes(currentUser.id));
  const admins = data.members.filter(
    (m) => systemAdminIds.includes(m.id) || isSystemAdmin(m));
  const candidates = data.members.filter((m) => m.status === 'ativo'
    && m.id !== currentUser?.id
    && singleRoleOf(m.roles) !== 'trainee'
    && !systemAdminIds.includes(m.id)
    && !isSystemAdmin(m));

  return (
    <SectionBlock
      id="selo-administrador"
      title="Selo técnico de Administrador"
      subtitle="Manutenção do sistema: configuração, status e logs. Não dá comando da equipe nem dado sensível."
    >
      {hierarchyNotice && (
        <p role="alert" className="mb-3 break-words text-sm leading-relaxed text-red-700 dark:text-red-300">
          {hierarchyNotice}
        </p>
      )}
      {admins.length === 0 ? (
        <CompactEmpty
          title="Nenhum selo de Administrador conhecido neste ambiente"
          hint="Sem a migration da hierarquia, o selo não é fingido na tela."
        />
      ) : (
        <ul className="space-y-2 text-sm">
          {admins.map((member) => (
            <li
              key={member.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700"
            >
              <span className="min-w-0">
                <strong className="break-words leading-snug">{displayName(member)}</strong>
                <span className="block break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                  {memberRoleSummary(member) || 'Sem cargo'}
                </span>
              </span>
              {actorIsAdmin && member.id !== currentUser?.id && (
                <button
                  type="button"
                  className={btnGhost}
                  disabled={busy === member.id}
                  onClick={() => setConfirmRemoveSeal(member)}
                >
                  Remover selo
                </button>
              )}
              {member.id === currentUser?.id && (
                <Pill>Você</Pill>
              )}
            </li>
          ))}
        </ul>
      )}
      {actorIsAdmin ? (
        <div className="mt-4 space-y-2">
          <Field label="Designar pessoa para o selo">
            <select
              className={inputCls}
              value={candidateId}
              onChange={(e) => setCandidateId(e.target.value)}
            >
              <option value="">Escolha uma pessoa ativa, que não seja trainee</option>
              {candidates.map((member) => (
                <option key={member.id} value={member.id}>
                  {displayName(member)} · {memberRoleSummary(member) || 'Sem cargo'}
                </option>
              ))}
            </select>
          </Field>
          <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Qualquer pessoa designada pode receber o selo, exceto trainee.
            Conceder aqui é a aprovação de outro administrador: ninguém se
            autoaprova e a equipe nunca fica sem administrador ativo.
          </p>
          <button
            type="button"
            className={btnPrimary}
            disabled={!candidateId || busy === candidateId}
            onClick={async () => {
              setBusy(candidateId);
              if (await setSystemAdmin(candidateId, true)) setCandidateId('');
              setBusy(null);
            }}
          >
            Conceder selo com minha aprovação
          </button>
        </div>
      ) : (
        <p className="mt-3 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Só quem já tem o selo concede ou remove o selo de outra pessoa.
        </p>
      )}
      <ConfirmModal
        open={confirmRemoveSeal !== null}
        title="Remover selo técnico?"
        body={confirmRemoveSeal
          ? `Remover o selo técnico de ${displayName(confirmRemoveSeal)}? O cargo da pessoa não muda.`
          : ''}
        confirmLabel="Remover selo"
        busyLabel="Removendo…"
        onClose={() => setConfirmRemoveSeal(null)}
        onConfirm={async () => {
          if (!confirmRemoveSeal) return false;
          setBusy(confirmRemoveSeal.id);
          try {
            await setSystemAdmin(confirmRemoveSeal.id, false);
            return true;
          } finally {
            setBusy(null);
          }
        }}
      />
    </SectionBlock>
  );
}

/** Função Piloto de uma pessoa: conceder e remover é do comando. */
export function PilotFunctionControl({ member }: { member: Member }) {
  const { currentUser, setPilotFunction, hierarchyNotice } = useHub();
  const [busy, setBusy] = useState(false);
  const pilot = isPilot(member);
  if (!isCommand(currentUser)) {
    return pilot ? <Pill tone="green">Função Piloto</Pill> : null;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {pilot && <Pill tone="green">Função Piloto</Pill>}
      <button
        type="button"
        className={btnGhost}
        disabled={busy || member.status !== 'ativo'}
        onClick={async () => {
          setBusy(true);
          await setPilotFunction(member.id, !pilot);
          setBusy(false);
        }}
      >
        {pilot ? 'Remover função Piloto' : 'Conceder função Piloto'}
      </button>
      {hierarchyNotice && (
        <span className="break-words text-xs leading-snug text-red-700 dark:text-red-300">
          Função depende da migration da hierarquia neste ambiente.
        </span>
      )}
    </span>
  );
}

/**
 * Núcleos de Gestão: vincular pessoa, marcar principal e nomear
 * liderança. Capitania, Vice-capitania ou Gerente de Gestão. A cerca
 * de escrita por núcleo ainda não existe e isso é declarado.
 */
export function NucleosGestaoPanel() {
  const {
    data, currentUser, gestaoNucleos, nucleoMembers,
    setNucleoMembership, setNucleoLeader, hierarchyNotice,
  } = useHub();
  const [nucleoId, setNucleoId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const canManage = canManageNucleos(currentUser, data.subsystems);
  const gestao = data.subsystems.find(isGestaoSubsystem);
  const activeNucleoId = nucleoId || gestaoNucleos[0]?.id || '';
  const nucleo = gestaoNucleos.find((n) => n.id === activeNucleoId);
  const people = useMemo(() => {
    const linked = new Set(nucleoMembers
      .filter((link) => link.nucleo_id === activeNucleoId)
      .map((link) => link.user_id));
    return data.members
      .filter((m) => m.status === 'ativo'
        && (linked.has(m.id)
          || (gestao && m.subsystem_ids.includes(gestao.id))))
      .sort((a, b) => displayName(a).localeCompare(displayName(b), 'pt-BR'));
  }, [data.members, gestao, nucleoMembers, activeNucleoId]);

  if (!canManage && !gestaoNucleos.length) return null;

  return (
    <SectionBlock
      id="nucleos-gestao"
      title="Núcleos de Gestão"
      subtitle="Seis núcleos sob o Gerente de Gestão, cada um com sua liderança."
    >
      {hierarchyNotice && (
        <p role="alert" className="mb-3 break-words text-sm leading-relaxed text-red-700 dark:text-red-300">
          {hierarchyNotice}
        </p>
      )}
      {gestaoNucleos.length === 0 ? (
        <CompactEmpty
          title="Núcleos ainda não carregados neste ambiente"
          hint="Eles nascem semeados na migration da hierarquia. Nada é fingido aqui."
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Núcleo">
              <select
                className={inputCls}
                value={activeNucleoId}
                onChange={(e) => setNucleoId(e.target.value)}
              >
                {gestaoNucleos.map((n) => (
                  <option key={n.id} value={n.id}>{n.name}</option>
                ))}
              </select>
            </Field>
            <div className="min-w-0 self-end break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
              {nucleo && (
                <>
                  {nucleoMembers.filter((l) => l.nucleo_id === nucleo.id).length}
                  {' '}
                  {nucleoMembers.filter((l) => l.nucleo_id === nucleo.id).length === 1
                    ? 'pessoa vinculada'
                    : 'pessoas vinculadas'}
                  {' · '}
                  {(() => {
                    const leader = nucleoMembers.find(
                      (l) => l.nucleo_id === nucleo.id && l.is_leader);
                    const person = data.members.find((m) => m.id === leader?.user_id);
                    return person
                      ? `liderança: ${displayName(person)}`
                      : 'sem liderança nomeada';
                  })()}
                </>
              )}
            </div>
          </div>
          {people.length === 0 ? (
            <div className="mt-3">
              <CompactEmpty
                title="Ninguém de Gestão para vincular ainda"
                hint="Vincule a pessoa ao subsistema Gestão na ficha dela e volte aqui."
              />
            </div>
          ) : (
            <ul className="mt-3 space-y-2 text-sm">
              {people.map((member) => {
                const link = nucleoMembers.find(
                  (l) => l.user_id === member.id && l.nucleo_id === activeNucleoId);
                const mine = nucleosOfMember(member.id, gestaoNucleos, nucleoMembers);
                return (
                  <li
                    key={member.id}
                    className="rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0">
                        <strong className="break-words leading-snug">{displayName(member)}</strong>
                        <span className="block break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                          {memberRoleSummary(member) || 'Sem cargo'}
                          {mine.length > 0 && (
                            <>
                              {' · núcleos: '}
                              {mine.map((row) => `${row.nucleo.name}${row.isPrimary ? ' (principal)' : ''}${row.isLeader ? ' (liderança)' : ''}`).join(', ')}
                            </>
                          )}
                        </span>
                      </span>
                      {link?.is_leader && <Pill tone="yellow">Liderança do núcleo</Pill>}
                      {link?.is_primary && <Pill>Principal</Pill>}
                    </div>
                    {canManage && nucleo && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={btnGhost}
                          disabled={busy === member.id}
                          onClick={async () => {
                            setBusy(member.id);
                            await setNucleoMembership(member.id, nucleo.id, {
                              member: !link,
                            });
                            setBusy(null);
                          }}
                        >
                          {link ? 'Desvincular' : 'Vincular ao núcleo'}
                        </button>
                        {link && !link.is_primary && (
                          <button
                            type="button"
                            className={btnGhost}
                            disabled={busy === member.id}
                            onClick={async () => {
                              setBusy(member.id);
                              await setNucleoMembership(member.id, nucleo.id, {
                                member: true, isPrimary: true,
                              });
                              setBusy(null);
                            }}
                          >
                            Tornar principal
                          </button>
                        )}
                        {!link?.is_leader && (
                          <button
                            type="button"
                            className={btnGhost}
                            disabled={busy === member.id}
                            onClick={async () => {
                              setBusy(member.id);
                              await setNucleoLeader(nucleo.id, member.id);
                              setBusy(null);
                            }}
                          >
                            Nomear liderança
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-3 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            {NUCLEO_SCOPE_NOTICE}
          </p>
          {!canManage && (
            <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Vincular e nomear liderança é da Capitania, da Vice-capitania
              ou do Gerente de Gestão.
            </p>
          )}
        </>
      )}
    </SectionBlock>
  );
}
