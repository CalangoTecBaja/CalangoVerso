// Conversão pura dos campos do SimpleCrud. A interface mantém
// permissões, travas, transformação final, gravação e feedback.
import { civilDateOf, civilDateTimeToIso, fmtMoneyInput, parseMoneyInput } from './format';

export type Rec = Record<string, unknown> & { id: string };

export interface CrudField {
  key: string;
  label: string;
  /** botoes: opções visíveis em botões (poucas opções, sem abrir
   *  lista). moeda: prefixo R$, teclado decimal e vírgula aceita,
   *  gravando número como sempre. */
  type?: 'text' | 'number' | 'date' | 'textarea' | 'select' | 'season'
    | 'botoes' | 'moeda';
  options?: { value: string; label: string }[];
  required?: boolean;
  step?: string;
  /** Grade do formulário largo: metade divide a linha com o campo
   *  vizinho no desktop; sem declarar, linha inteira como sempre. */
  span?: 'metade' | 'inteira';
  /** Rótulo da opção vazia do select (ex.: equipe toda). Sem
   *  declarar, "Selecione…" como sempre. */
  emptyLabel?: string;
  /** Valor atual fora das opções continua selecionável ao editar
   *  (categoria antiga), sem voltar a ser oferecido em registro novo. */
  keepCurrentOption?: boolean;
}

export function initializeCrudForm(
  fields: readonly CrudField[], row: Rec | 'new', defaults?: Record<string, unknown>,
): Record<string, string> {
  const initial: Record<string, string> = {};
  for (const f of fields) {
    const v = row === 'new' ? defaults?.[f.key] : row[f.key];
    initial[f.key] = v === undefined || v === null
      ? ''
      : f.type === 'date'
        ? civilDateOf(String(v)) ?? ''
        : f.type === 'moeda' && Number.isFinite(Number(v))
          ? fmtMoneyInput(Number(v))
          : String(v);
  }
  return initial;
}

export type CrudPayloadResult =
  | { ok: true; payload: Record<string, unknown> }
  | { ok: false; error: string };

export function buildCrudPayload(
  fields: readonly CrudField[], form: Record<string, string>,
  editing: Rec | 'new', defaults?: Record<string, unknown>,
): CrudPayloadResult {
  const payload: Record<string, unknown> = { ...(editing === 'new' ? defaults : {}) };
  for (const f of fields) {
    const raw = form[f.key]?.trim() ?? '';
    if (f.required && !raw) { return { ok: false, error: `Preencha: ${f.label}` }; }
    if (f.type === 'number') {
      if (raw !== '' && !Number.isFinite(Number(raw))) {
        return { ok: false, error: `Informe um número válido: ${f.label}` };
      }
      payload[f.key] = raw === '' ? undefined : Number(raw);
    } else if (f.type === 'moeda') {
      // Vírgula decimal e milhar com ponto viram o mesmo número
      // gravado de sempre; texto inválido não vira zero.
      const parsed = raw === '' ? null : parseMoneyInput(raw);
      if (raw !== '' && parsed === null) {
        return { ok: false, error: `Informe um valor válido: ${f.label}` };
      }
      payload[f.key] = parsed === null ? undefined : parsed;
    }
    // Select/data vazios viram null EXPLÍCITO: é o que limpa vínculo
    // (ex.: projeto do documento) no update; undefined não limparia.
    else if (f.type === 'date') {
      const parsed = raw === '' ? null : civilDateTimeToIso(raw, '12:00');
      if (raw !== '' && parsed === null) {
        return { ok: false, error: `Informe uma data válida: ${f.label}` };
      }
      payload[f.key] = parsed;
    }
    else if (f.type === 'select' || f.type === 'season' || f.type === 'botoes') payload[f.key] = raw === '' ? null : raw;
    else payload[f.key] = raw === '' ? undefined : raw;
  }
  return { ok: true, payload };
}
