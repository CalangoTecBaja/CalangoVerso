'use client';

// Interface da cerca de escopo (H3): aviso curto onde a pessoa escreve
// e painel de conferência na Administração. O texto vem da lógica pura
// de lib/escopo.ts; aqui só o desenho compacto, no padrão das abas.

import { useMemo, useState } from 'react';
import { fmtDateTime } from '@/lib/format';
import {
  canToggleScopeFence, canViewScopeWarnings, evaluateScope, scopeAreaLabel,
  scopeFenceModeConsequence, scopeFenceToggleRefusal, scopeNoticeText,
  type ScopeTarget,
} from '@/lib/escopo';
import { useHub } from '@/lib/store';
import { btnGhost, btnPrimary, Modal } from '../ui';
import { CompactEmpty, Pill, SectionBlock } from './shared';

/**
 * Escopo declarado no formulário: de qual subsistema ou núcleo é o
 * registro e se está fora do escopo da pessoa. Fora de escopo em modo
 * aviso continua possível, com o aviso antes de salvar. Na trava dura
 * o texto avisa a recusa. O botão nunca morre por causa da cerca: quem
 * recusa é o banco, com mensagem clara.
 */
export function ScopeNotice({ target, className = '', compact = false }: {
  target: ScopeTarget;
  className?: string;
  /** Uma linha curta no formulário; fora de escopo mantém o alerta
   *  e a consequência, só encurta a frase (L3). */
  compact?: boolean;
}) {
  const {
    data, currentUser, gestaoNucleos, nucleoMembers, scopeFence,
  } = useHub();
  const evaluation = evaluateScope(currentUser, target, {
    subsystems: data.subsystems,
    nucleos: gestaoNucleos,
    nucleoMembers,
  });
  const text = scopeNoticeText(evaluation, scopeFence, compact);
  const tone = evaluation.inScope
    ? 'border-neutral-200 text-neutral-600 dark:border-carbon-700 dark:text-neutral-400'
    : 'border-amber-500/70 bg-amber-50 dark:bg-amber-950 font-semibold text-neutral-800 dark:text-neutral-100';
  return (
    <p
      role={evaluation.inScope ? undefined : 'alert'}
      className={`break-words rounded-lg border px-3 py-2 text-xs leading-relaxed ${tone} ${className}`}
    >
      {text}
    </p>
  );
}

/**
 * Conferência dos avisos de cerca, para Capitania e Vice-capitania,
 * com quem, quando, área e registro. O interruptor de modo aviso para
 * trava dura só aparece habilitado para Capitania com selo técnico,
 * com confirmação e consequência declarada. Sem a tabela da cerca
 * neste ambiente, o painel declara a falta em vez de fingir lista.
 */
export function ScopeFencePanel() {
  const {
    data, currentUser, gestaoNucleos, scopeFence, setScopeFenceMode,
  } = useHub();
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const canView = canViewScopeWarnings(currentUser);
  const canToggle = canToggleScopeFence(currentUser);
  const nextMode = scopeFence.mode === 'trava' ? 'aviso' : 'trava';

  const memberName = useMemo(() => (id: string | null) =>
    data.members.find((m) => m.id === id)?.full_name ?? 'Pessoa não identificada',
  [data.members]);
  const subsystemName = (id: string | null) =>
    data.subsystems.find((s) => s.id === id)?.name ?? null;
  const nucleoName = (id: string | null) =>
    gestaoNucleos.find((n) => n.id === id)?.name ?? null;

  if (!canView) return null;

  return (
    <SectionBlock
      id="cerca-escopo"
      title="Cerca de escopo"
      subtitle="Escrita fora do subsistema ou do núcleo da pessoa, para conferência do comando."
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">Modo atual:</span>
        {scopeFence.available && scopeFence.mode ? (
          <Pill tone={scopeFence.mode === 'trava' ? 'red' : 'yellow'}>
            {scopeFence.mode === 'trava' ? 'Trava dura' : 'Aviso com registro'}
          </Pill>
        ) : (
          <Pill>Não ativa neste ambiente</Pill>
        )}
        {scopeFence.updatedAt && (
          <span className="break-words text-xs text-neutral-600 dark:text-neutral-400">
            Última troca em {fmtDateTime(scopeFence.updatedAt)}
            {scopeFence.updatedBy ? ` por ${memberName(scopeFence.updatedBy)}` : ''}
          </span>
        )}
      </div>

      {!scopeFence.available || !scopeFence.mode ? (
        <p role="alert" className="mt-3 break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
          {scopeFence.notice
            ?? 'A cerca de escopo ainda não está ativa neste ambiente.'}
        </p>
      ) : (
        <>
          <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            {scopeFence.mode === 'aviso'
              ? 'Em modo aviso, escrita fora de escopo é aceita e fica registrada abaixo para conferência.'
              : 'Na trava dura, escrita fora de escopo é recusada na hora. Os avisos abaixo são do período em modo aviso.'}
          </p>
          {scopeFence.warnings.length === 0 ? (
            <div className="mt-3">
              <CompactEmpty
                title="Nenhum aviso de cerca registrado"
                hint="Quando alguém escrever fora do escopo em modo aviso, o registro aparece aqui."
              />
            </div>
          ) : (() => {
              const renderWarning = (warning: (typeof scopeFence.warnings)[number]) => {
                const place = nucleoName(warning.nucleoId)
                  ?? subsystemName(warning.subsystemId);
                return (
                  <li
                    key={warning.id}
                    className="min-w-0 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700"
                  >
                    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 leading-snug">
                      <strong className="break-words">{memberName(warning.actorId)}</strong>
                      <Pill tone="yellow">{scopeAreaLabel(warning.area)}</Pill>
                      {warning.action && (
                        <span className="text-xs text-neutral-600 dark:text-neutral-400">
                          {warning.action}
                        </span>
                      )}
                      {warning.createdAt && (
                        <span className="text-xs text-neutral-600 dark:text-neutral-400">
                          {fmtDateTime(warning.createdAt)}
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                      {warning.recordLabel
                        ? `Registro: ${warning.recordLabel}. `
                        : 'Registro sem título informado. '}
                      {place ? `Escopo do registro: ${place}.` : 'Registro da equipe toda.'}
                    </p>
                  </li>
                );
              };
              const recent = scopeFence.warnings.slice(0, 8);
              const older = scopeFence.warnings.slice(8);
              return (
                <>
                  <ul className="mt-3 space-y-2 text-sm">
                    {recent.map(renderWarning)}
                  </ul>
                  {older.length > 0 && (
                    <details className="mt-3">
                      <summary className="cursor-pointer text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                        Avisos anteriores ({older.length})
                      </summary>
                      <ul className="mt-2 space-y-2 text-sm">
                        {older.map(renderWarning)}
                      </ul>
                    </details>
                  )}
                </>
              );
            })()}
        </>
      )}

      <div className="mt-4 border-t border-neutral-200 pt-3 dark:border-carbon-700">
        {canToggle && scopeFence.available && scopeFence.mode ? (
          <button
            type="button"
            className={nextMode === 'trava' ? btnPrimary : btnGhost}
            disabled={saving}
            onClick={() => setConfirming(true)}
          >
            {nextMode === 'trava'
              ? 'Ligar a trava dura'
              : 'Voltar ao modo aviso'}
          </button>
        ) : (
          <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            {scopeFence.available
              ? scopeFenceToggleRefusal(currentUser)
              : 'O interruptor de modo aparece quando a cerca estiver ativa neste ambiente. Só a Capitania com selo técnico troca o modo.'}
          </p>
        )}
      </div>

      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title={nextMode === 'trava' ? 'Ligar a trava dura?' : 'Voltar ao modo aviso?'}
      >
        <div className="space-y-3">
          <p className="break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
            {scopeFenceModeConsequence(nextMode)}
          </p>
          <p className="break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
            A troca fica registrada com quem fez e quando. Capitania e
            Vice-capitania continuam escrevendo na equipe toda.
          </p>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              className={btnGhost}
              disabled={saving}
              onClick={() => setConfirming(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className={btnPrimary}
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                const ok = await setScopeFenceMode(nextMode);
                setSaving(false);
                if (ok) setConfirming(false);
              }}
            >
              {saving
                ? 'Trocando…'
                : nextMode === 'trava'
                  ? 'Confirmar trava dura'
                  : 'Confirmar modo aviso'}
            </button>
          </div>
        </div>
      </Modal>
    </SectionBlock>
  );
}
