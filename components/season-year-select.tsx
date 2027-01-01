'use client';

// Seletor de ano único do sistema (2026-12-27): temporada se
// escolhe pelo ano, um item por ano, sem nome repetido, sem
// "sem período" e sem "atual legada" em cada item. O valor que
// entra e sai continua sendo o id da temporada: escolher um ano
// resolve para o registro canônico daquele ano (lib/seasons.ts).
// Vínculo já gravado em duplicata não canônica mostra o ano dele
// e só muda se a pessoa escolher outro ano.

import { seasonYearOf, seasonYearOptions } from '@/lib/seasons';
import type { Season } from '@/lib/types';
import { inputCls } from './ui';

export function SeasonYearSelect({
  seasons, value, onChange, emptyLabel = 'Selecione…',
  ariaLabel = 'Ano', title, className = inputCls,
  includeArchived = false, extraOption, required, disabled,
}: {
  seasons: Season[];
  /** Id da temporada gravada ou filtrada; '' ou null é vazio. */
  value: string | null;
  onChange: (seasonId: string) => void;
  emptyLabel?: string;
  ariaLabel?: string;
  title?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  /** Filtros históricos incluem anos de temporadas arquivadas. */
  includeArchived?: boolean;
  /** Item extra no fim, ex.: escolher um ano ainda não listado. */
  extraOption?: { value: string; label: string; onSelect: () => void };
}) {
  const options = seasonYearOptions(seasons, {
    includeArchived, valueSeasonId: value,
  });
  const selectedYear = seasonYearOf(seasons, value);
  return (
    <select
      className={className}
      aria-label={ariaLabel}
      title={title}
      required={required}
      disabled={disabled}
      value={selectedYear === null ? '' : String(selectedYear)}
      onChange={(event) => {
        const picked = event.target.value;
        if (extraOption && picked === extraOption.value) {
          extraOption.onSelect();
          return;
        }
        if (!picked) { onChange(''); return; }
        const option = options.find((o) => o.year === Number(picked));
        if (option) onChange(option.season.id);
      }}
    >
      <option value="">{emptyLabel}</option>
      {options.map((option) => (
        <option key={option.year} value={option.year}>
          {option.label}
        </option>
      ))}
      {extraOption && (
        <option value={extraOption.value}>{extraOption.label}</option>
      )}
    </select>
  );
}
