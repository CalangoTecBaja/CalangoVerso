'use client';

// Calculadora de dimensionamento de freios no espaco de Freios,
// a partir da planilha Dimensionamento_Freio_Baja.xlsx. Resultado
// imediato a cada entrada, status por verificacao, cenario nomeado
// salvo no banco (0078) ou no demo local, comparacao e exportacao
// do resumo. Nada aqui substitui medicao: dado marcado conferir ou
// medir deixa o resultado preliminar, como na planilha.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { canHierarquia as can } from '@/lib/hierarquia';
import { downloadText } from '@/lib/download';
import { fmtNumber } from '@/lib/format';
import {
  BRAKE_DEFAULT_INPUTS, BRAKE_DEFAULT_STATUSES, BRAKE_FIELDS,
  brakeInputEvaluation, brakeSummary, computeBrakeSizing,
  normalizeBrakeInputs, normalizeBrakeStatuses,
  type BrakeCheckStatus, type BrakeInputKey, type BrakeInputs,
  type BrakeInputStatus, type BrakeInputStatuses, type BrakeScenario,
} from '@/lib/freios-dimensionamento';
import { useHub } from '@/lib/store';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { Subsystem } from '@/lib/types';
import { btnGhost, btnPrimary, chipCls, inputCls } from '../ui';
import { CompactEmpty, Pill, SectionBlock } from './shared';

const DEMO_KEY = 'calangoverso-freios-cenarios-demo';
const MISSING_0078 = 'Cenários salvos indisponíveis neste ambiente: falta '
  + 'aplicar a migration 0078 (dimensionamento de freios) no Supabase. '
  + 'A calculadora funciona, nada foi gravado nem fingido.';

const STATUS_TONE: Record<BrakeCheckStatus, 'neutral' | 'yellow' | 'green' | 'red'> = {
  OK: 'green', 'ATENÇÃO': 'yellow', PROBLEMA: 'red', INFO: 'neutral',
  AUMENTAR: 'yellow', REDUZIR: 'yellow',
};

const KEY_METRICS: { key: string; label: string; unit: string; digits: number }[] = [
  { key: 'pressaoGerada', label: 'Pressão gerada', unit: 'bar', digits: 1 },
  { key: 'margem', label: 'Margem no projeto', unit: 'x', digits: 2 },
  { key: 'margemPista', label: 'Margem na pista', unit: 'x', digits: 2 },
  { key: 'pedal4', label: 'Pedal para travar, projeto', unit: 'N', digits: 0 },
  { key: 'pedal4Pista', label: 'Pedal para travar, pista', unit: 'N', digits: 0 },
  { key: 'relacaoPressoes', label: 'Relação de pressões', unit: 'x', digits: 2 },
  { key: 'pressaoMaxima', label: 'Pressão máxima necessária', unit: 'bar', digits: 1 },
  { key: 'distancia', label: 'Distância de parada, projeto', unit: 'm', digits: 1 },
  { key: 'distanciaPista', label: 'Distância de parada, pista', unit: 'm', digits: 1 },
  { key: 'energiaDiscoD', label: 'Energia por disco dianteiro', unit: 'J', digits: 0 },
];

function fmt(value: number, digits = 2): string {
  return fmtNumber(value, {
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  });
}

function parseNumber(text: string): number {
  return Number(text.replace(/\s/g, '').replace(',', '.'));
}

function toTexts(inputs: BrakeInputs): Record<BrakeInputKey, string> {
  const out = {} as Record<BrakeInputKey, string>;
  for (const field of BRAKE_FIELDS) {
    out[field.key] = String(inputs[field.key]).replace('.', ',');
  }
  return out;
}

function isMissingTable(error: { code?: string; message?: string }): boolean {
  return error.code === '42P01' || error.code === 'PGRST205'
    || /brake_sizing_scenarios/i.test(error.message ?? '');
}

export function FreiosDimensionamento({ subsystem }: { subsystem: Subsystem }) {
  const { mode, currentUser, toast } = useHub();
  const userId = currentUser?.id ?? null;
  const canSave = mode === 'demo' || can(currentUser, 'engineering.manage');
  const canViewSaved = mode === 'demo' || can(currentUser, 'engineering.view');
  const [texts, setTexts] = useState(() => toTexts(BRAKE_DEFAULT_INPUTS));
  const [statuses, setStatuses] = useState<BrakeInputStatuses>(
    BRAKE_DEFAULT_STATUSES);
  const [name, setName] = useState('Cenário atual da planilha');
  const [notes, setNotes] = useState('');
  const [scenarios, setScenarios] = useState<BrakeScenario[]>([]);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [compareId, setCompareId] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const generation = useRef(0);

  const inputs = useMemo(() => {
    const out = { ...BRAKE_DEFAULT_INPUTS };
    for (const field of BRAKE_FIELDS) out[field.key] = parseNumber(texts[field.key]);
    return out;
  }, [texts]);
  const result = useMemo(
    () => computeBrakeSizing(inputs, statuses), [inputs, statuses]);
  const groups = useMemo(
    () => [...new Set(BRAKE_FIELDS.map((field) => field.group))], []);
  const compareScenario = scenarios.find((s) => s.id === compareId);
  const compareResult = useMemo(() => compareScenario
    ? computeBrakeSizing(compareScenario.inputs, compareScenario.input_status)
    : null, [compareScenario]);

  const loadScenarios = useCallback(async () => {
    const gen = ++generation.current;
    setScenarios([]);
    setNotice(null);
    if (mode === 'demo') {
      try {
        const raw = localStorage.getItem(DEMO_KEY);
        const parsed = raw ? JSON.parse(raw) as BrakeScenario[] : [];
        if (generation.current === gen) {
          setScenarios(parsed.map((s) => ({
            ...s,
            inputs: normalizeBrakeInputs(s.inputs),
            input_status: normalizeBrakeStatuses(s.input_status),
          })));
        }
      } catch {
        if (generation.current === gen) setScenarios([]);
      }
      return;
    }
    if (!canViewSaved) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { data, error } = await supabase
      .from('brake_sizing_scenarios')
      .select('id, name, notes, inputs, input_status, created_by, created_at, updated_at')
      .eq('subsystem_id', subsystem.id)
      .order('updated_at', { ascending: false });
    if (generation.current !== gen) return;
    if (error) {
      setNotice(isMissingTable(error) ? MISSING_0078
        : `Não foi possível carregar os cenários salvos: ${error.message}`);
      return;
    }
    setScenarios((data ?? []).map((row) => ({
      ...(row as BrakeScenario),
      inputs: normalizeBrakeInputs((row as BrakeScenario).inputs),
      input_status: normalizeBrakeStatuses(
        (row as BrakeScenario).input_status),
    })));
  }, [mode, canViewSaved, subsystem.id]);

  useEffect(() => {
    setLoadedId(null);
    setCompareId('');
    void loadScenarios();
  }, [loadScenarios, userId]);

  const persistDemo = (next: BrakeScenario[]) => {
    setScenarios(next);
    try { localStorage.setItem(DEMO_KEY, JSON.stringify(next)); } catch { /* demo sem storage */ }
  };

  const applyScenario = (scenario: BrakeScenario) => {
    setTexts(toTexts(scenario.inputs));
    setStatuses(scenario.input_status);
    setName(scenario.name);
    setNotes(scenario.notes ?? '');
    setLoadedId(scenario.id);
  };

  const save = async () => {
    if (!name.trim()) { toast('Dê um nome ao cenário.', 'erro'); return; }
    if (result.errors.length > 0) {
      toast('Corrija as entradas antes de salvar o cenário.', 'erro');
      return;
    }
    setSaving(true);
    try {
      if (mode === 'demo') {
        const now = new Date().toISOString();
        const scenario: BrakeScenario = {
          id: loadedId ?? `demo-${Date.now()}`, name: name.trim(),
          notes: notes.trim() || null, inputs, input_status: statuses,
          created_by: userId, created_at: now, updated_at: now,
        };
        persistDemo(loadedId
          ? scenarios.map((s) => s.id === loadedId ? scenario : s)
          : [scenario, ...scenarios]);
        setLoadedId(scenario.id);
        toast('Cenário salvo no demo local.');
        return;
      }
      const supabase = getSupabaseBrowserClient();
      if (!supabase || !userId) return;
      const payload = {
        subsystem_id: subsystem.id, name: name.trim(),
        notes: notes.trim() || null, inputs, input_status: statuses,
        updated_at: new Date().toISOString(),
      };
      const query = loadedId
        ? supabase.from('brake_sizing_scenarios').update(payload)
          .eq('id', loadedId)
        : supabase.from('brake_sizing_scenarios')
          .insert({ ...payload, created_by: userId });
      const { data, error } = await query
        .select('id, name, notes, inputs, input_status, created_by, created_at, updated_at')
        .single();
      if (error) {
        toast(isMissingTable(error) ? MISSING_0078
          : `Não foi possível salvar: ${error.message}`, 'erro');
        return;
      }
      const saved = data as BrakeScenario;
      setLoadedId(saved.id);
      toast(loadedId ? 'Cenário atualizado.' : 'Cenário salvo.');
      await loadScenarios();
    } finally {
      setSaving(false);
    }
  };

  const remove = async (scenario: BrakeScenario) => {
    if (mode === 'demo') {
      persistDemo(scenarios.filter((s) => s.id !== scenario.id));
      if (loadedId === scenario.id) setLoadedId(null);
      toast('Cenário excluído do demo local.');
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { error } = await supabase.from('brake_sizing_scenarios')
      .delete().eq('id', scenario.id);
    if (error) { toast(`Não foi possível excluir: ${error.message}`, 'erro'); return; }
    if (loadedId === scenario.id) setLoadedId(null);
    toast('Cenário excluído.');
    await loadScenarios();
  };

  const exportSummary = () => {
    const slug = (name.trim() || 'cenario')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    downloadText(
      `dimensionamento-freios-${slug || 'cenario'}.md`,
      brakeSummary(name.trim() || 'Cenário sem nome', inputs, statuses, result),
      'text/markdown;charset=utf-8',
    );
  };

  return (
    <SectionBlock
      title="Dimensionamento de freios"
      subtitle="Planilha da equipe dentro do sistema: alimente os dados e veja margem, pressão, pedal e status na hora. Tandem sem barra de balanço, frenagem no limite do grip."
    >
      <div className={`rounded-lg border p-3 text-sm ${
        result.overallStatus === 'OK'
          ? 'border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-950/40'
          : result.overallStatus === 'ATENÇÃO'
            ? 'border-yellow-300 bg-yellow-50 dark:border-yellow-800 dark:bg-yellow-950/40'
            : 'border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950/40'
      }`}>
        <p className="flex flex-wrap items-center gap-2 font-bold">
          <Pill tone={STATUS_TONE[result.overallStatus]}>{result.overallStatus}</Pill>
          {result.overall}
        </p>
        {result.errors.length === 0 && (
          <p className="mt-1 text-neutral-700 dark:text-neutral-200">
            Margem no projeto {fmt(result.values.margem)}x, na pista{' '}
            {fmt(result.values.margemPista)}x. Pedal para travar:{' '}
            {fmt(result.values.pedal4, 0)} N no projeto e{' '}
            {fmt(result.values.pedal4Pista, 0)} N na pista. Pressão gerada{' '}
            {fmt(result.values.pressaoGerada, 1)} bar.
            {result.uncertainCount > 0
              ? ` ${result.uncertainCount} dado(s) a conferir ou medir: resultado preliminar.`
              : ' Todos os dados conferidos.'}
          </p>
        )}
        {result.errors.map((error) => (
          <p key={error} className="mt-1 font-medium text-red-800 dark:text-red-200">
            {error}
          </p>
        ))}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          {groups.map((group) => (
            <fieldset key={group} className="rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
              <legend className="px-1 text-sm font-bold">{group}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {BRAKE_FIELDS.filter((field) => field.group === group)
                  .map((field) => {
                    const evaluation = brakeInputEvaluation(
                      field, inputs[field.key]);
                    return (
                      <div key={field.key} className="min-w-0">
                        <label
                          className="mb-1 block text-xs font-bold text-neutral-600 dark:text-neutral-400"
                          htmlFor={`freio-${field.key}`}
                        >
                          {field.label} ({field.symbol})
                          {field.unit ? ` em ${field.unit}` : ''}
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            id={`freio-${field.key}`} className={inputCls}
                            inputMode="decimal" value={texts[field.key]}
                            onChange={(event) => setTexts({
                              ...texts, [field.key]: event.target.value,
                            })}
                          />
                          <select
                            className={`${inputCls} w-28 shrink-0`}
                            aria-label={`Status de ${field.label}`}
                            value={statuses[field.key]}
                            onChange={(event) => setStatuses({
                              ...statuses,
                              [field.key]: event.target.value as BrakeInputStatus,
                            })}
                          >
                            <option value="OK">OK</option>
                            <option value="CONFERIR">Conferir</option>
                            <option value="MEDIR">Medir</option>
                          </select>
                        </div>
                        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                          <Pill tone={evaluation === 'BOM' ? 'green'
                            : evaluation === 'sem referência' ? 'neutral' : 'yellow'}>
                            {evaluation}
                          </Pill>
                          {field.refMin !== undefined && field.refMax !== undefined && (
                            <span>referência {fmt(field.refMin, 4)} a {fmt(field.refMax, 4)}</span>
                          )}
                        </p>
                        <p className="mt-1 break-words text-xs text-neutral-600 dark:text-neutral-400">
                          {field.hint} {field.source}
                        </p>
                      </div>
                    );
                  })}
              </div>
            </fieldset>
          ))}
          <div className="flex flex-wrap gap-2">
            <button
              type="button" className={btnGhost}
              onClick={() => {
                setTexts(toTexts(BRAKE_DEFAULT_INPUTS));
                setStatuses(BRAKE_DEFAULT_STATUSES);
                setName('Cenário atual da planilha');
                setNotes('');
                setLoadedId(null);
              }}
            >
              Voltar aos valores da planilha
            </button>
            <button
              type="button" className={btnGhost} disabled={result.errors.length > 0}
              onClick={exportSummary}
            >
              Exportar resumo
            </button>
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <h3 className="font-title text-lg leading-tight">Diagnóstico</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {result.diagnostics.map((item) => (
                <li key={item.question} className="rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    <Pill tone={STATUS_TONE[item.status]}>{item.status}</Pill>
                    {item.question}
                  </p>
                  <p className="mt-1 break-words text-neutral-700 dark:text-neutral-200">
                    {item.explanation}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="font-title text-lg leading-tight">Verificação</h3>
            <ul className="mt-2 divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
              {result.checks.map((check) => (
                <li key={check.label} className="py-2">
                  <p className="flex flex-wrap items-center gap-2">
                    <Pill tone={STATUS_TONE[check.status]}>{check.status}</Pill>
                    <span className="font-semibold">{check.label}</span>
                    <span>{fmt(check.value)} {check.unit}</span>
                    <span className="text-neutral-600 dark:text-neutral-400">
                      limite: {check.limit}
                    </span>
                  </p>
                  <p className="mt-1 break-words text-xs text-neutral-600 dark:text-neutral-400">
                    {check.why} Se não passar: {check.action}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="font-title text-lg leading-tight">
              Comparativo com referências
            </h3>
            <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
              Faixas aproximadas da prática em equipes Baja, não regra do
              regulamento. Fora da faixa pede atenção, não quer dizer errado.
            </p>
            <ul className="mt-2 divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
              {result.comparisons.map((item) => (
                <li key={item.label} className="py-2">
                  <p className="flex flex-wrap items-center gap-2">
                    <Pill tone={item.evaluation === 'BOM' ? 'green'
                      : item.evaluation === 'NÃO TRAVA' ? 'red' : 'yellow'}>
                      {item.evaluation}
                    </Pill>
                    <span className="font-semibold">{item.label}</span>
                    <span>
                      {item.percent
                        ? `${fmt(item.value * 100, 1)}%`
                        : `${fmt(item.value)} ${item.unit}`}
                    </span>
                    <span className="text-neutral-600 dark:text-neutral-400">
                      referência {item.percent
                        ? `${fmt(item.refMin * 100, 0)}% a ${fmt(item.refMax * 100, 0)}%`
                        : `${fmt(item.refMin)} a ${fmt(item.refMax)} ${item.unit}`}
                    </span>
                  </p>
                  <p className="mt-1 break-words text-xs text-neutral-600 dark:text-neutral-400">
                    {item.meaning}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
        <h3 className="font-title text-lg leading-tight">Cenários salvos</h3>
        {notice && (
          <p className="mt-2 rounded-lg border border-yellow-300 bg-yellow-50 p-3 text-sm dark:border-yellow-800 dark:bg-yellow-950/40">
            {notice}
          </p>
        )}
        {!canViewSaved && (
          <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
            Cenários salvos pedem a permissão de ver engenharia. A
            calculadora acima funciona para você.
          </p>
        )}
        <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <input
            className={inputCls} value={name} aria-label="Nome do cenário"
            placeholder="Nome do cenário"
            onChange={(event) => setName(event.target.value)}
          />
          <input
            className={inputCls} value={notes} aria-label="Observações do cenário"
            placeholder="Observações, opcional"
            onChange={(event) => setNotes(event.target.value)}
          />
          <button
            type="button" className={btnPrimary}
            disabled={!canSave || saving} onClick={save}
          >
            {loadedId ? 'Atualizar cenário' : 'Salvar cenário'}
          </button>
        </div>
        {!canSave && (
          <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
            Salvar cenário pede a permissão de gerenciar engenharia, do
            gerente e do líder. Calcular e exportar continua livre.
          </p>
        )}
        {scenarios.length === 0 ? (
          <div className="mt-3">
            <CompactEmpty title="Nenhum cenário salvo ainda" />
          </div>
        ) : (
          <>
            <ul className="mt-3 divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
              {scenarios.map((scenario) => {
                const saved = computeBrakeSizing(
                  scenario.inputs, scenario.input_status);
                return (
                  <li key={scenario.id} className="flex flex-wrap items-center gap-2 py-2">
                    <Pill tone={STATUS_TONE[saved.overallStatus]}>
                      {saved.overallStatus}
                    </Pill>
                    <span className="min-w-0 flex-1 break-words font-semibold">
                      {scenario.name}
                    </span>
                    <span className="text-neutral-600 dark:text-neutral-400">
                      margem {fmt(saved.values.margem ?? 0)}x, pedal{' '}
                      {fmt(saved.values.pedal4 ?? 0, 0)} N
                    </span>
                    <button
                      type="button" className={btnGhost}
                      onClick={() => applyScenario(scenario)}
                    >
                      Abrir
                    </button>
                    <button
                      type="button" className={chipCls(compareId === scenario.id)}
                      aria-pressed={compareId === scenario.id}
                      onClick={() => setCompareId(
                        compareId === scenario.id ? '' : scenario.id)}
                    >
                      Comparar
                    </button>
                    {canSave && (
                      <button
                        type="button" className={btnGhost}
                        onClick={() => remove(scenario)}
                      >
                        Excluir
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {compareScenario && compareResult && result.errors.length === 0 && (
              <div className="mt-3 overflow-x-auto">
                <p className="text-sm font-semibold">
                  Atual contra {compareScenario.name}
                </p>
                <table className="mt-2 w-full min-w-[520px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-carbon-700">
                      <th className="py-1 pr-2">Indicador</th>
                      <th className="py-1 pr-2">Atual</th>
                      <th className="py-1 pr-2">{compareScenario.name}</th>
                      <th className="py-1">Diferença</th>
                    </tr>
                  </thead>
                  <tbody>
                    {KEY_METRICS.map((metric) => {
                      const current = result.values[metric.key] ?? 0;
                      const other = compareResult.values[metric.key] ?? 0;
                      return (
                        <tr key={metric.key} className="border-b border-neutral-100 dark:border-carbon-800">
                          <td className="py-1 pr-2">{metric.label}</td>
                          <td className="py-1 pr-2">{fmt(current, metric.digits)} {metric.unit}</td>
                          <td className="py-1 pr-2">{fmt(other, metric.digits)} {metric.unit}</td>
                          <td className="py-1">
                            {current - other >= 0 ? '+' : ''}
                            {fmt(current - other, metric.digits)} {metric.unit}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="mt-2 break-words text-xs text-neutral-600 dark:text-neutral-400">
                  Entradas diferentes:{' '}
                  {BRAKE_FIELDS
                    .filter((field) => inputs[field.key]
                      !== compareScenario.inputs[field.key])
                    .map((field) => `${field.label}: ${fmt(inputs[field.key], 4)} contra ${fmt(compareScenario.inputs[field.key], 4)} ${field.unit}`)
                    .join('; ') || 'nenhuma, cenários iguais nas entradas.'}
                </p>
              </div>
            )}
          </>
        )}
      </div>

      <div className="mt-4">
        <button
          type="button" className={btnGhost} aria-expanded={showSteps}
          onClick={() => setShowSteps(!showSteps)}
        >
          {showSteps ? 'Esconder cálculos passo a passo'
            : 'Ver cálculos passo a passo'}
        </button>
        {showSteps && result.steps.map((part) => (
          <div key={part.part} className="mt-3">
            <h3 className="font-title text-lg leading-tight">{part.part}</h3>
            <ul className="mt-2 divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
              {part.steps.map((step) => (
                <li key={step.code} className="flex flex-wrap items-baseline gap-x-2 py-1.5">
                  <span className="font-bold text-neutral-600 dark:text-neutral-400">{step.code}</span>
                  <span className="font-semibold">{step.label}</span>
                  <span className="font-bold">
                    {fmt(step.value, Math.abs(step.value) < 0.01 && step.value !== 0 ? 6 : 2)}
                    {step.unit ? ` ${step.unit}` : ''}
                  </span>
                  <span className="break-words text-xs text-neutral-600 dark:text-neutral-400">
                    {step.formula}. {step.meaning}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="mt-3 break-words text-xs text-neutral-600 dark:text-neutral-400">
          Hipóteses da planilha: frenagem no limite do grip, cilindro
          tandem sem barra de balanço com a mesma pressão frente e trás,
          atrito nas duas faces do disco, sem perdas hidráulicas, inércia
          das rodas nem resistência do ar. A força máxima no pedal é
          limite de conforto, não a força real de uma pisada forte.
        </p>
      </div>
    </SectionBlock>
  );
}
