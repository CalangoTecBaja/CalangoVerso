'use client';

import { MoreVertical } from 'lucide-react';
import { FIELD_SOURCE_LABEL, type SignatureField } from '@/lib/assinaturas';
import { btnGhost, Field, inputCls } from '../ui';

/** Menu de três pontos: uma ação primária fora, o resto aqui. */
export function ActionMenu({ label, open, onToggle, items }: {
  label: string;
  open: boolean;
  onToggle: () => void;
  items: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
  }[];
}) {
  if (!items.length) return null;
  return (
    <span className="relative inline-block">
      <button type="button" className={btnGhost} aria-label={label}
        aria-haspopup="menu" aria-expanded={open} onClick={onToggle}>
        <MoreVertical size={16} aria-hidden />
      </button>
      {open && (
        <>
          <button type="button" aria-hidden tabIndex={-1}
            className="fixed inset-0 z-10 cursor-default"
            onClick={onToggle} />
          <span role="menu"
            className="absolute right-0 z-20 mt-1 grid w-60 gap-0.5 rounded-lg border border-neutral-200 bg-white p-1 shadow-lg dark:border-carbon-700 dark:bg-carbon-850">
            {items.map((item) => (
              <button key={item.label} type="button" role="menuitem"
                disabled={item.disabled}
                className="min-h-10 rounded-md px-3 text-left text-sm hover:bg-neutral-100 disabled:opacity-50 dark:hover:bg-carbon-700"
                onClick={() => { onToggle(); item.onClick(); }}>
                {item.label}
              </button>
            ))}
          </span>
        </>
      )}
    </span>
  );
}

export function AnswerField({ field, value, onChange }: {
  field: SignatureField;
  value: string | number | boolean | null | undefined;
  onChange: (value: string | number | boolean | null) => void;
}) {
  if (field.type === 'aceite') {
    return (
      <label className="flex min-h-10 items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)} />
        <span>{field.label}{field.required ? ' (obrigatório)' : ''}</span>
      </label>
    );
  }
  if (field.type === 'sim_nao') {
    return (
      <Field label={`${field.label}${field.required ? ' *' : ''}`}>
        <select className={inputCls}
          value={value === true ? 'sim' : value === false ? 'nao' : ''}
          onChange={(e) => onChange(
            e.target.value === '' ? null : e.target.value === 'sim')}>
          <option value="">Escolha</option>
          <option value="sim">Sim</option>
          <option value="nao">Não</option>
        </select>
      </Field>
    );
  }
  if (field.type === 'escolha') {
    return (
      <Field label={`${field.label}${field.required ? ' *' : ''}`}>
        <select className={inputCls} value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value || null)}>
          <option value="">Escolha</option>
          {(field.options ?? []).map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </Field>
    );
  }
  if (field.type === 'texto_longo') {
    return (
      <Field label={`${field.label}${field.required ? ' *' : ''}`}>
        <textarea className={inputCls} rows={3} value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)} />
      </Field>
    );
  }
  const inputType = field.type === 'numero' ? 'number'
    : field.type === 'data' || field.source === 'data_assinatura' ? 'date'
      : 'text';
  return (
    <Field label={`${field.label}${field.required ? ' *' : ''}`}>
      <input className={inputCls} type={inputType}
        value={value === null || value === undefined ? '' : String(value)}
        readOnly={field.type === 'calculado' && field.source === 'data_assinatura'}
        onChange={(e) => onChange(field.type === 'numero'
          ? (e.target.value === '' ? null : Number(e.target.value))
          : e.target.value)} />
      {field.source && field.source !== 'data_assinatura' && (
        <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
          Sugerido da sua ficha ({FIELD_SOURCE_LABEL[field.source]}).
          Corrija aqui se estiver errado e ajuste a ficha depois.
        </span>
      )}
    </Field>
  );
}
