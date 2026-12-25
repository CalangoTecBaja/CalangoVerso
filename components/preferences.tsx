'use client';

/**
 * Hooks e controle das preferências de aparência (P3): tema e densidade.
 * O estado vive no <html> (classe dark / density-*) + localStorage
 * (lib/preferences.ts); todas as instâncias (cabeçalho, Configurações,
 * Personalizar do dashboard) ouvem o mesmo evento e ficam em sincronia,
 * inclusive entre abas do navegador (evento storage).
 */

import { useCallback, useEffect, useState } from 'react';
import {
  announcePreferenceChange, densityClass, densityStorageKey,
  DENSITY_DESCRIPTIONS, DENSITY_LABELS, legacyThemeStorageKey,
  PREFERENCES_EVENT, readDensityPreference, readThemePreference,
  themeStorageKey, writeDensityPreference, writeThemePreference,
  type DensityPreference,
} from '@/lib/preferences';

function usePreferenceSync(sync: () => void) {
  useEffect(() => {
    sync();
    const onStorage = (event: StorageEvent) => {
      if (!event.key
        || [themeStorageKey(), legacyThemeStorageKey(), densityStorageKey()]
          .includes(event.key)) {
        sync();
      }
    };
    window.addEventListener(PREFERENCES_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(PREFERENCES_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
    // sync é estável via useCallback em cada hook.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export function useTheme() {
  const [dark, setDark] = useState(true);
  const sync = useCallback(() => {
    setDark(document.documentElement.classList.contains('dark'));
  }, []);
  usePreferenceSync(sync);
  const toggle = useCallback(() => {
    const next = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', next);
    setDark(next);
    writeThemePreference(next ? 'dark' : 'light');
    announcePreferenceChange();
  }, []);
  return { dark, toggle };
}

export function useDensity() {
  const [density, setDensity] = useState<DensityPreference>('compacta');
  const sync = useCallback(() => {
    setDensity(readDensityPreference());
  }, []);
  usePreferenceSync(sync);
  const choose = useCallback((next: DensityPreference) => {
    document.documentElement.classList.remove(
      densityClass('compacta'), densityClass('confortavel'),
    );
    document.documentElement.classList.add(densityClass(next));
    setDensity(next);
    writeDensityPreference(next);
    announcePreferenceChange();
  }, []);
  return { density, choose };
}

/** Seletor segmentado de densidade, com a descrição do que muda. */
export function DensityControl({ idPrefix = 'densidade' }: { idPrefix?: string }) {
  const { density, choose } = useDensity();
  return (
    <div>
      <div
        role="radiogroup"
        aria-label="Densidade da interface"
        className="inline-flex flex-wrap gap-1 rounded-lg border border-neutral-300 p-1 dark:border-carbon-700"
      >
        {(Object.keys(DENSITY_LABELS) as DensityPreference[]).map((option) => {
          const active = density === option;
          return (
            <button
              key={option}
              id={`${idPrefix}-${option}`}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => choose(option)}
              className={`density-target rounded-md px-3 py-1.5 text-sm font-bold transition ${
                active
                  ? 'bg-calango text-black'
                  : 'text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-carbon-800'
              }`}
            >
              {DENSITY_LABELS[option]}
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        {DENSITY_DESCRIPTIONS[density]} Vale para o dashboard, as listas e os
        cartões compartilhados, neste navegador.
      </p>
    </div>
  );
}
