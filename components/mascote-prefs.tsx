'use client';

// Preferências unificadas do mascote e do CalangoGPT (ondas A+B): a
// fonte única é AssistentePrefs em lib/preferences.ts, por usuário,
// com migração das chaves antigas sem ressuscitar presença ocultada.
// Este hook adapta essa fonte para a visão dos painéis flutuantes e
// sincroniza painel, widget e Configurações na hora (evento próprio na
// mesma aba, `storage` nas outras), sem recarregar. Dispensas de dica
// seguem o mesmo padrão, em chave própria por usuário.

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { LoadingNotice } from '@/components/brand-loading';
import {
  DEFAULT_MASCOT_PREFS, MASCOT_FREQUENCY_HINTS, MASCOT_FREQUENCY_LABELS,
  TIP_DISMISSALS_EVENT, parseTipDismissals, tipDismissalsKey,
  withTipDismissal,
  type MascotFrequency, type MascotPrefs, type TipDismissal,
} from '@/lib/mascote-prefs';
import {
  ASSISTENTE_PREFS_EVENT, assistentePrefsFromRow,
  assistentePrefsToRow, assistenteStorageKey, frequenciaEfetiva,
  launcherState, parseAssistentePrefs, readAssistentePrefs,
  writeAssistentePrefs,
  type AssistentePrefs, type AssistentePrefsEventDetail,
} from '@/lib/preferences';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { inputCls, labelCls } from './ui';

/** AssistentePrefs (fonte única) na visão dos painéis flutuantes. */
function toMascotPrefs(prefs: AssistentePrefs): MascotPrefs {
  const launcher = launcherState(prefs);
  return {
    visible: launcher.visible,
    dicasVisible: launcher.dicas,
    perguntarVisible: launcher.perguntar,
    ultimoModo: launcher.initialMode,
    frequency: frequenciaEfetiva(prefs),
    silenced: prefs.silencio,
    reducedMotion: prefs.movimentoReduzido,
  };
}

export type AssistentePrefsSync = 'verificando' | 'conta' | 'local';

export function useMascotePrefs(userId: string | null | undefined) {
  const [prefs, setPrefs] = useState<MascotPrefs>(DEFAULT_MASCOT_PREFS);
  const [loaded, setLoaded] = useState(false);
  const [prefsSync, setPrefsSync] =
    useState<AssistentePrefsSync>('verificando');
  const assistenteRef = useRef<AssistentePrefs | null>(null);
  const dirtyRef = useRef(false);

  useEffect(() => {
    if (!userId) {
      setLoaded(false);
      setPrefsSync('local');
      return;
    }
    dirtyRef.current = false;
    // Primeira leitura migra as chaves antigas sem ressuscitar
    // presença ocultada (lib/preferences.ts). A conta vence quando
    // responde (0066): trocar de aparelho mantém ocultar e silêncio.
    const assistente = readAssistentePrefs(userId);
    assistenteRef.current = assistente;
    setPrefs(toMascotPrefs(assistente));
    setLoaded(true);
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setPrefsSync('local');
      return;
    }
    let cancelled = false;
    void (async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      if (cancelled) return;
      if (sessionData.session?.user.id !== userId) {
        setPrefsSync('local');
        return;
      }
      const { data, error } = await supabase
        .from('ai_assistant_preferences')
        .select('user_id, mascote_visivel, calango_gpt_visivel, '
          + 'ultimo_modo, quais_dicas, silencio, movimento_reduzido')
        .eq('user_id', userId)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        // Migration 0066 ainda não chegou ou conta não respondeu:
        // a cópia local vale, declarado em Configurações.
        console.warn('[cali] preferência da conta indisponível:',
          error.message);
        setPrefsSync('local');
        return;
      }
      const remote = assistentePrefsFromRow(
        data as Record<string, unknown> | null);
      if (remote && !dirtyRef.current) {
        assistenteRef.current = remote;
        setPrefs(toMascotPrefs(remote));
        writeAssistentePrefs(userId, remote);
      } else {
        // Sem linha na conta, ou escolha feita antes da leitura:
        // a escolha local sobe e vira a da conta.
        const current = assistenteRef.current ?? assistente;
        const { error: upsertError } = await supabase
          .from('ai_assistant_preferences')
          .upsert(assistentePrefsToRow(userId, current),
            { onConflict: 'user_id' });
        if (cancelled) return;
        if (upsertError) {
          console.warn('[cali] gravar preferência da conta falhou:',
            upsertError.message);
          setPrefsSync('local');
          return;
        }
      }
      setPrefsSync('conta');
    })();
    return () => { cancelled = true; };
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const apply = (assistente: AssistentePrefs) => {
      assistenteRef.current = assistente;
      setPrefs(toMascotPrefs(assistente));
    };
    const onPrefsEvent = (event: Event) => {
      const detail = (event as CustomEvent<AssistentePrefsEventDetail>).detail;
      if (detail?.userId === userId) apply(detail.prefs);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === assistenteStorageKey(userId)) {
        apply(parseAssistentePrefs(event.newValue));
      }
    };
    window.addEventListener(ASSISTENTE_PREFS_EVENT, onPrefsEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(ASSISTENTE_PREFS_EVENT, onPrefsEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, [userId]);

  const updatePrefs = useCallback((patch: Partial<MascotPrefs>) => {
    if (!userId) return;
    const current = assistenteRef.current ?? readAssistentePrefs(userId);
    const next: AssistentePrefs = { ...current };
    if (patch.visible !== undefined) {
      // Launcher único: mostrar ou ocultar vale para os dois modos.
      // Reativar é escolha explícita e traz Dicas e Perguntar.
      next.mascoteVisivel = patch.visible;
      next.calangoGptVisivel = patch.visible;
    }
    if (patch.dicasVisible !== undefined) {
      next.mascoteVisivel = patch.dicasVisible;
    }
    if (patch.perguntarVisible !== undefined) {
      next.calangoGptVisivel = patch.perguntarVisible;
    }
    if (patch.ultimoModo !== undefined) next.ultimoModo = patch.ultimoModo;
    if (patch.reducedMotion !== undefined) {
      next.movimentoReduzido = patch.reducedMotion;
    }
    if (patch.silenced !== undefined) next.silencio = patch.silenced;
    if (patch.frequency !== undefined) {
      if (patch.frequency === 'desligado') {
        // Desligar pelo painel é o silêncio compartilhado, sem apagar
        // a escolha guardada em quaisDicas.
        next.silencio = true;
      } else {
        next.silencio = false;
        next.quaisDicas = patch.frequency;
      }
    }
    assistenteRef.current = next;
    dirtyRef.current = true;
    setPrefs(toMascotPrefs(next));
    // Grava a unificada, o espelho transitório e avisa a própria aba
    // (o evento volta para este hook com os mesmos valores).
    writeAssistentePrefs(userId, next);
    // E sincroniza na conta (0066), sem bloquear a tela: falha aqui
    // mantém a cópia local e declara local em Configurações.
    const supabase = getSupabaseBrowserClient();
    if (supabase) {
      void supabase.auth.getSession().then(async ({ data }) => {
        if (data.session?.user.id !== userId) {
          setPrefsSync('local');
          return;
        }
        const { error } = await supabase
          .from('ai_assistant_preferences')
          .upsert(assistentePrefsToRow(userId, next),
            { onConflict: 'user_id' });
        setPrefsSync(error ? 'local' : 'conta');
        if (error) {
          console.warn('[cali] sincronizar preferência falhou:',
            error.message);
        }
      });
    }
  }, [userId]);

  return { prefs, prefsLoaded: loaded, prefsSync, updatePrefs };
}

interface DismissalsEventDetail {
  userId: string;
  dismissals: TipDismissal[];
}

/** Dispensar/adiar dica por usuário, só ids, datas e contagem. */
export function useTipDismissals(userId: string | null | undefined) {
  const [dismissals, setDismissals] = useState<TipDismissal[]>([]);
  const dismissalsRef = useRef(dismissals);
  dismissalsRef.current = dismissals;

  useEffect(() => {
    if (!userId) {
      setDismissals([]);
      return;
    }
    try {
      setDismissals(parseTipDismissals(
        localStorage.getItem(tipDismissalsKey(userId)),
      ));
    } catch {
      setDismissals([]);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<DismissalsEventDetail>).detail;
      if (detail?.userId === userId) setDismissals(detail.dismissals);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === tipDismissalsKey(userId)) {
        setDismissals(parseTipDismissals(event.newValue));
      }
    };
    window.addEventListener(TIP_DISMISSALS_EVENT, onEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(TIP_DISMISSALS_EVENT, onEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, [userId]);

  const saveDismissal = useCallback((next: TipDismissal) => {
    if (!userId) return;
    const updated = withTipDismissal(dismissalsRef.current, next);
    setDismissals(updated);
    try {
      localStorage.setItem(tipDismissalsKey(userId), JSON.stringify(updated));
    } catch { /* dispensa não salva: vale nesta sessão */ }
    window.dispatchEvent(new CustomEvent<DismissalsEventDetail>(
      TIP_DISMISSALS_EVENT, { detail: { userId, dismissals: updated } },
    ));
  }, [userId]);

  return { dismissals, saveDismissal };
}

/**
 * Campos de preferência. `compact` é a versão do painel flutuante
 * (quais dicas mostrar + ocultar); a versão completa, com as duas
 * presenças, movimento reduzido e explicação de cada escolha, vive em
 * Configurações.
 */
export function MascotePrefsFields({
  prefs, onChange, compact = false, compactHideLabel = 'Ocultar assistente',
}: {
  prefs: MascotPrefs;
  onChange: (patch: Partial<MascotPrefs>) => void;
  compact?: boolean;
  /** Rótulo do ocultar no compacto: oculta o launcher único. */
  compactHideLabel?: string;
}) {
  const frequencyId = useId();
  const visibleId = useId();
  const motionId = useId();
  const silenceId = useId();
  return (
    <div className="space-y-3">
      {!compact && (
        <>
          <label htmlFor={visibleId} className="density-target flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
            <input
              id={visibleId}
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-yellow-500"
              checked={prefs.visible}
              onChange={(e) => onChange({ visible: e.target.checked })}
            />
            Mostrar o assistente (Dicas e CalangoGPT num botão só)
          </label>
          {prefs.visible && (!prefs.dicasVisible || !prefs.perguntarVisible) && (
            <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              {!prefs.dicasVisible
                ? 'O modo Dicas está oculto desde antes da integração. '
                : 'O modo Perguntar está oculto desde antes da integração. '}
              Desligar e religar o assistente traz os dois modos de volta.
            </p>
          )}
          <label htmlFor={silenceId} className="density-target flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
            <input
              id={silenceId}
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-yellow-500"
              checked={prefs.silenced}
              onChange={(e) => onChange({ silenced: e.target.checked })}
            />
            Silêncio: sem dicas, sem selo e sem sugestões do CalangoGPT
          </label>
          <label htmlFor={motionId} className="density-target flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
            <input
              id={motionId}
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-yellow-500"
              checked={prefs.reducedMotion}
              onChange={(e) => onChange({ reducedMotion: e.target.checked })}
            />
            Movimento reduzido do assistente
          </label>
        </>
      )}
      <div>
        <label htmlFor={frequencyId} className={labelCls}>
          Quais dicas mostrar
        </label>
        <select
          id={frequencyId}
          className={inputCls}
          value={prefs.frequency}
          onChange={(e) => onChange({
            frequency: e.target.value as MascotFrequency,
          })}
        >
          {(Object.keys(MASCOT_FREQUENCY_LABELS) as MascotFrequency[]).map(
            (frequency) => (
              <option key={frequency} value={frequency}>
                {MASCOT_FREQUENCY_LABELS[frequency]}
              </option>
            ),
          )}
        </select>
        <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          {MASCOT_FREQUENCY_HINTS[prefs.frequency]}
        </p>
      </div>
      {compact && (
        <button
          type="button"
          className="density-target inline-flex min-h-10 items-center rounded-lg px-2 text-sm font-medium text-neutral-600 underline-offset-2 hover:underline dark:text-neutral-400"
          onClick={() => onChange({ visible: false })}
        >
          {compactHideLabel}
        </button>
      )}
    </div>
  );
}

/** Bloco completo p/ Configurações (hook próprio, por usuário). */
export function MascotePrefsControls({ userId }: { userId: string }) {
  const { prefs, prefsLoaded, prefsSync, updatePrefs } =
    useMascotePrefs(userId);
  if (!prefsLoaded) {
    return (
      <LoadingNotice message="Carregando preferências" />
    );
  }
  return (
    <div className="space-y-3">
      <MascotePrefsFields prefs={prefs} onChange={updatePrefs} />
      <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        Um botão só, com Dicas da tela e o CalangoGPT. O silêncio vale
        para as dicas e para as sugestões.{' '}
        {prefsSync === 'conta'
          ? 'Preferência sincronizada na sua conta: vale em outro aparelho.'
          : prefsSync === 'verificando'
            ? 'Verificando a preferência da sua conta…'
            : 'Preferência guardada só neste navegador agora: a conta '
              + 'não respondeu ou a sincronização ainda não chegou.'}
      </p>
    </div>
  );
}
