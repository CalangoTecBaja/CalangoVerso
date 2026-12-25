'use client';

// Preferências do mascote companheiro (P3, Fase 9): hook de leitura/
// escrita em localStorage por usuário + campos reutilizados no painel
// flutuante e em Administração › Configurações. Painel e Configurações
// se sincronizam na hora (evento próprio na mesma aba, `storage` nas
// outras) — mudar num lugar reflete no outro sem recarregar.

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  DEFAULT_MASCOT_PREFS, MASCOT_FREQUENCY_HINTS, MASCOT_FREQUENCY_LABELS,
  MASCOTE_PREFS_EVENT, mascotePrefsKey, parseMascotPrefs,
  type MascotFrequency, type MascotPrefs,
} from '@/lib/mascote-prefs';
import { inputCls, labelCls } from './ui';

interface PrefsEventDetail {
  userId: string;
  prefs: MascotPrefs;
}

export function useMascotePrefs(userId: string | null | undefined) {
  const [prefs, setPrefs] = useState<MascotPrefs>(DEFAULT_MASCOT_PREFS);
  const [loaded, setLoaded] = useState(false);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  useEffect(() => {
    if (!userId) {
      setLoaded(false);
      return;
    }
    try {
      setPrefs(parseMascotPrefs(localStorage.getItem(mascotePrefsKey(userId))));
    } catch {
      setPrefs(DEFAULT_MASCOT_PREFS);
    }
    setLoaded(true);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const onPrefsEvent = (event: Event) => {
      const detail = (event as CustomEvent<PrefsEventDetail>).detail;
      if (detail?.userId === userId) setPrefs(detail.prefs);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === mascotePrefsKey(userId)) {
        setPrefs(parseMascotPrefs(event.newValue));
      }
    };
    window.addEventListener(MASCOTE_PREFS_EVENT, onPrefsEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(MASCOTE_PREFS_EVENT, onPrefsEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, [userId]);

  const updatePrefs = useCallback((patch: Partial<MascotPrefs>) => {
    if (!userId) return;
    const next = { ...prefsRef.current, ...patch };
    setPrefs(next);
    try {
      localStorage.setItem(mascotePrefsKey(userId), JSON.stringify(next));
    } catch { /* preferência não salva: vale nesta sessão */ }
    window.dispatchEvent(new CustomEvent<PrefsEventDetail>(
      MASCOTE_PREFS_EVENT, { detail: { userId, prefs: next } },
    ));
  }, [userId]);

  return { prefs, prefsLoaded: loaded, updatePrefs };
}

/**
 * Campos de preferência. `compact` é a versão do painel flutuante
 * (frequência + ocultar); a versão completa, com explicação de cada
 * frequência, vive em Configurações.
 */
export function MascotePrefsFields({
  prefs, onChange, compact = false,
}: {
  prefs: MascotPrefs;
  onChange: (patch: Partial<MascotPrefs>) => void;
  compact?: boolean;
}) {
  const frequencyId = useId();
  const visibleId = useId();
  return (
    <div className="space-y-3">
      {!compact && (
        <label htmlFor={visibleId} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
          <input
            id={visibleId}
            type="checkbox"
            className="h-5 w-5 shrink-0 accent-yellow-500"
            checked={prefs.visible}
            onChange={(e) => onChange({ visible: e.target.checked })}
          />
          Mostrar o mascote companheiro
        </label>
      )}
      <div>
        <label htmlFor={frequencyId} className={labelCls}>
          Frequência das dicas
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
        {!compact && (
          <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            {MASCOT_FREQUENCY_HINTS[prefs.frequency]}
          </p>
        )}
      </div>
      {compact && (
        <button
          type="button"
          className="inline-flex min-h-10 items-center rounded-lg px-2 text-sm font-medium text-neutral-600 underline-offset-2 hover:underline dark:text-neutral-400"
          onClick={() => onChange({ visible: false })}
        >
          Ocultar companheiro
        </button>
      )}
    </div>
  );
}

/** Bloco completo p/ Configurações (hook próprio, por usuário). */
export function MascotePrefsControls({ userId }: { userId: string }) {
  const { prefs, prefsLoaded, updatePrefs } = useMascotePrefs(userId);
  if (!prefsLoaded) {
    return (
      <p className="text-sm text-neutral-600 dark:text-neutral-400" role="status">
        Carregando preferências…
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <MascotePrefsFields prefs={prefs} onChange={updatePrefs} />
      <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        O companheiro fica no canto inferior esquerdo, com dicas da tela
        atual derivadas dos registros que você pode abrir. A preferência
        é só deste navegador e da sua conta — não altera nada para a
        equipe. Ele não substitui o CalangoGPT (canto inferior direito),
        que continua sendo a conversa.
      </p>
    </div>
  );
}
