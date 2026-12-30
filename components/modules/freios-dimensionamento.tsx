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
import { Pill, SectionBlock } from './shared';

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

// F1: medição que decide o veredito fica visível. Critério, contagem
// de arquitetura e velocidade recolhem. Gravidade é constante e sai
// da tela, mas continua nos dados e no cenário salvo.
const MEASUREMENT_KEYS: BrakeInputKey[] = [
  'massa', 'raioPneu', 'entreEixos', 'xcg', 'ycg',
  'relacaoPedal', 'diametroCilindroMestre',
  'raioEfetivoDianteiro', 'raioEfetivoTraseiro',
  'diametroPistaoDianteiro', 'diametroPistaoTraseiro', 'muPastilha',
];
const CRITERIA_KEYS: BrakeInputKey[] = [
  'muProjeto', 'muPista', 'forcaMaximaPedal', 'margemMinima',
  'velocidadeMaxima', 'pistoesDianteiro', 'pistoesTraseiro',
  'pincasDianteiro', 'pincasTraseiro',
];
const SHORT_LABELS: Partial<Record<BrakeInputKey, string>> = {
  massa: 'Massa com piloto',
  raioPneu: 'Raio do pneu',
  entreEixos: 'Entre-eixos',
  xcg: 'Eixo dianteiro ao CG',
  ycg: 'Altura do CG',
  diametroCilindroMestre: 'Cilindro mestre',
  raioEfetivoDianteiro: 'Raio efetivo dianteiro',
  raioEfetivoTraseiro: 'Raio efetivo traseiro',
  diametroPistaoDianteiro: 'Pistão da pinça dianteira',
  diametroPistaoTraseiro: 'Pistão da pinça traseira',
  muProjeto: 'Atrito pneu e chão, projeto',
  muPista: 'Atrito pneu e chão, pista',
  forcaMaximaPedal: 'Força máxima no pedal',
  margemMinima: 'Margem mínima desejada',
  pistoesDianteiro: 'Pistões por pinça dianteira',
  pistoesTraseiro: 'Pistões por pinça traseira',
};
const REF_DIGITS: Partial<Record<BrakeInputKey, number>> = {
  massa: 0, raioPneu: 3, entreEixos: 2, ycg: 2, relacaoPedal: 1,
  diametroCilindroMestre: 2, raioEfetivoDianteiro: 0,
  raioEfetivoTraseiro: 0, diametroPistaoDianteiro: 0,
  diametroPistaoTraseiro: 0, muPastilha: 2, muProjeto: 2, muPista: 2,
  forcaMaximaPedal: 0, margemMinima: 2, velocidadeMaxima: 0,
  pistoesDianteiro: 0, pistoesTraseiro: 0,
};
const NEXT_STATUS: Record<BrakeInputStatus, BrakeInputStatus> = {
  OK: 'CONFERIR', CONFERIR: 'MEDIR', MEDIR: 'OK',
};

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
  const [selectedId, setSelectedId] = useState('');
  const [compareOpen, setCompareOpen] = useState(false);
  const [openHelp, setOpenHelp] = useState<BrakeInputKey | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const generation = useRef(0);

  const inputs = useMemo(() => {
    const out = { ...BRAKE_DEFAULT_INPUTS };
    for (const field of BRAKE_FIELDS) out[field.key] = parseNumber(texts[field.key]);
    return out;
  }, [texts]);
  const result = useMemo(
    () => computeBrakeSizing(inputs, statuses), [inputs, statuses]);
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
    setSelectedId('');
    setCompareOpen(false);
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
    setSelectedId(scenario.id);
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
        setSelectedId(scenario.id);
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
      setSelectedId(saved.id);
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
      if (selectedId === scenario.id) setSelectedId('');
      if (compareId === scenario.id) { setCompareId(''); setCompareOpen(false); }
      toast('Cenário excluído do demo local.');
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { error } = await supabase.from('brake_sizing_scenarios')
      .delete().eq('id', scenario.id);
    if (error) { toast(`Não foi possível excluir: ${error.message}`, 'erro'); return; }
    if (loadedId === scenario.id) setLoadedId(null);
    if (selectedId === scenario.id) setSelectedId('');
    if (compareId === scenario.id) { setCompareId(''); setCompareOpen(false); }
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

  const fieldByKey = (key: BrakeInputKey) =>
    BRAKE_FIELDS.find((field) => field.key === key)!;
  const selectedScenario = scenarios.find((s) => s.id === selectedId);
  const v = result.values;
  const hasResult = result.errors.length === 0;

  const renderField = (key: BrakeInputKey) => {
    const field = fieldByKey(key);
    const evaluation = brakeInputEvaluation(field, inputs[key]);
    const outOfRange = evaluation === 'ABAIXO' || evaluation === 'ACIMA';
    const digits = REF_DIGITS[key] ?? 2;
    const status = statuses[key];
    return (
      <div key={key} className="min-w-0 py-1.5">
        <div className="grid grid-cols-[minmax(0,1fr)_7.5rem_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_auto]">
          <label
            className="min-w-0 break-words text-sm font-medium"
            htmlFor={`freio-${key}`}
          >
            {SHORT_LABELS[key] ?? field.label}
            <span className="text-neutral-600 dark:text-neutral-400">
              {' '}({field.symbol})
            </span>
          </label>
          <span className="relative block">
            <input
              id={`freio-${key}`}
              className={`${inputCls} ${field.unit ? 'pr-11' : ''} text-right tabular-nums`}
              inputMode={field.integer ? 'numeric' : 'decimal'}
              value={texts[key]}
              onChange={(event) => setTexts({
                ...texts, [key]: event.target.value,
              })}
            />
            {field.unit && (
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-neutral-600 dark:text-neutral-400">
                {field.unit}
              </span>
            )}
          </span>
          <span className="flex items-center gap-1">
            <button
              type="button"
              className={status === 'OK'
                ? 'flex h-8 w-8 items-center justify-center rounded-full text-sm text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-carbon-800 dark:hover:text-neutral-200'
                : 'rounded-full border border-yellow-500/60 bg-yellow-50 px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-yellow-800 dark:bg-yellow-950/40 dark:text-yellow-200'}
              aria-label={`Status de ${field.label}: ${status === 'OK' ? 'OK' : status === 'CONFERIR' ? 'Conferir' : 'Medir'}. Toque para trocar.`}
              title="Toque para trocar: OK, Conferir, Medir"
              onClick={() => setStatuses({
                ...statuses, [key]: NEXT_STATUS[status],
              })}
            >
              {status === 'OK' ? '✓' : status === 'CONFERIR' ? 'Conferir' : 'Medir'}
            </button>
            <button
              type="button"
              className="flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-carbon-800 dark:hover:text-neutral-200"
              aria-label={`Como medir: ${field.label}`}
              aria-expanded={openHelp === key}
              onClick={() => setOpenHelp(openHelp === key ? null : key)}
            >
              ?
            </button>
          </span>
        </div>
        {outOfRange && field.refMin !== undefined && field.refMax !== undefined && (
          <p className="mt-0.5 text-right text-xs font-medium text-yellow-800 dark:text-yellow-200">
            {evaluation === 'ABAIXO' ? 'Abaixo' : 'Acima'} da referência:{' '}
            {fmt(field.refMin, digits)} a {fmt(field.refMax, digits)}
            {field.unit ? ` ${field.unit}` : ''}
          </p>
        )}
        {key === 'xcg' && status !== 'OK' && (
          <p className="mt-0.5 break-words text-xs font-medium text-yellow-800 dark:text-yellow-200">
            {field.source}
          </p>
        )}
        {openHelp === key && (
          <p className="mt-1 break-words rounded-lg bg-neutral-50 p-2 text-xs text-neutral-600 dark:bg-carbon-900 dark:text-neutral-300">
            {field.hint} {field.source}
            {field.refMin !== undefined && field.refMax !== undefined
              ? ` Referência: ${fmt(field.refMin, digits)} a ${fmt(field.refMax, digits)}${field.unit ? ` ${field.unit}` : ''}.`
              : ''}
          </p>
        )}
      </div>
    );
  };

  const verdicts = hasResult ? [
    {
      label: 'Trava no projeto',
      status: (v.margem >= 1 ? 'OK' : 'PROBLEMA') as BrakeCheckStatus,
      value: `margem ${fmt(v.margem)}x, limite 1,00x`,
      action: v.margem >= 1 ? '' : 'Relação de pedal maior, cilindro menor, disco ou pistão maior, ou pastilha com mais atrito.',
      detail: `${result.diagnostics[0].explanation} ${result.diagnostics[1].explanation}`,
    },
    {
      label: 'Trava na pista',
      status: result.diagnostics[2].status,
      value: `margem ${fmt(v.margemPista)}x, desejado ${fmt(inputs.margemMinima)}x`,
      action: result.diagnostics[2].status === 'OK' ? '' : 'Mesmas alavancas do projeto, conferindo antes o atrito real da pista.',
      detail: result.diagnostics[2].explanation,
    },
    {
      label: 'Eixo que trava primeiro',
      status: result.diagnostics[4].status,
      value: `relação de pressões ${fmt(v.relacaoPressoes)}x, faixa 0,80 a 1,20x`,
      action: result.diagnostics[4].status === 'OK' ? '' : result.checks[1].action,
      detail: result.diagnostics[4].explanation,
    },
    {
      label: 'Força no pedal',
      status: result.diagnostics[6].status,
      value: `${fmt(v.pedal4, 0)} N, limite ${fmt(inputs.forcaMaximaPedal, 0)} N`,
      action: result.diagnostics[6].status === 'OK' ? '' : result.checks[0].action,
      detail: result.diagnostics[6].explanation,
    },
    {
      label: 'Margem de segurança',
      status: result.diagnostics[3].status,
      value: `${fmt(v.margem)}x, mínimo ${fmt(inputs.margemMinima)}x`,
      action: result.diagnostics[3].status === 'OK' ? '' : 'Ganhar pressão ou torque: relação de pedal, cilindro, disco, pistão ou pastilha.',
      detail: result.diagnostics[3].explanation,
    },
  ] : [];
  const otherChecks = hasResult
    ? [result.diagnostics[8], result.diagnostics[7], result.diagnostics[9]]
    : [];

  const finalRows: { label: string; project: string; track?: string }[] =
    hasResult ? [
      { label: 'Margem', project: `${fmt(v.margem)}x`, track: `${fmt(v.margemPista)}x` },
      { label: 'Pedal para travar', project: `${fmt(v.pedal4, 0)} N`, track: `${fmt(v.pedal4Pista, 0)} N` },
      { label: 'Pressão necessária, dianteira', project: `${fmt(v.pressaoD, 1)} bar`, track: `${fmt(v.pressaoDPista, 1)} bar` },
      { label: 'Pressão necessária, traseira', project: `${fmt(v.pressaoT, 1)} bar`, track: `${fmt(v.pressaoTPista, 1)} bar` },
      { label: 'Distância de parada', project: `${fmt(v.distancia, 1)} m`, track: `${fmt(v.distanciaPista, 1)} m` },
      { label: 'Pressão gerada', project: `${fmt(v.pressaoGerada, 1)} bar` },
      { label: 'Relação de pressões', project: `${fmt(v.relacaoPressoes)}x` },
    ] : [];

  return (
    <SectionBlock
      title="Dimensionamento de freios"
      subtitle="Lance as medições e veja os valores finais e os vereditos. Tandem sem barra de balanço."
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
        {hasResult && (
          <p className="mt-1 text-neutral-700 dark:text-neutral-200">
            {result.uncertainCount > 0
              ? `${result.uncertainCount} dado(s) a conferir ou medir: resultado preliminar.`
              : 'Todos os dados conferidos.'}
          </p>
        )}
        {result.errors.map((error) => (
          <p key={error} className="mt-1 font-medium text-red-800 dark:text-red-200">
            {error}
          </p>
        ))}
      </div>

      <div className="mt-4 grid items-start gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <div className="min-w-0">
          <h3 className="font-title text-lg leading-tight">Medições</h3>
          <div className="mt-1 divide-y divide-neutral-100 dark:divide-carbon-800">
            {MEASUREMENT_KEYS.map(renderField)}
          </div>
          <details className="mt-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
            <summary className="cursor-pointer text-sm font-bold">
              Critérios e arquitetura
            </summary>
            <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
              Padrões da planilha. Abra só para testar outro critério ou
              hardware. Gravidade fica constante em 9,81 m/s².
            </p>
            <div className="mt-1 divide-y divide-neutral-100 dark:divide-carbon-800">
              {CRITERIA_KEYS.map(renderField)}
            </div>
          </details>
          <button
            type="button" className={`${btnGhost} mt-3`}
            onClick={() => {
              setTexts(toTexts(BRAKE_DEFAULT_INPUTS));
              setStatuses(BRAKE_DEFAULT_STATUSES);
              setName('Cenário atual da planilha');
              setNotes('');
              setLoadedId(null);
              setSelectedId('');
            }}
          >
            Voltar aos valores da planilha
          </button>
        </div>

        <div className="min-w-0 xl:sticky xl:top-24">
          <h3 className="font-title text-lg leading-tight">Valores finais</h3>
          {hasResult ? (
            <>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[340px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-carbon-700">
                      <th className="py-1.5 pr-2 font-semibold"> </th>
                      <th className="py-1.5 pr-2 font-semibold">Projeto</th>
                      <th className="py-1.5 font-semibold">Pista</th>
                    </tr>
                  </thead>
                  <tbody>
                    {finalRows.map((row) => (
                      <tr key={row.label} className="border-b border-neutral-100 dark:border-carbon-800">
                        <td className="py-1.5 pr-2">{row.label}</td>
                        <td className="py-1.5 pr-2 font-bold tabular-nums">{row.project}</td>
                        <td className="py-1.5 tabular-nums">{row.track ?? ' '}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h3 className="mt-4 font-title text-lg leading-tight">Vereditos</h3>
              <ul className="mt-1 divide-y divide-neutral-100 dark:divide-carbon-800">
                {verdicts.map((item) => (
                  <li key={item.label} className="py-2 text-sm">
                    <p className="flex flex-wrap items-center gap-2">
                      <Pill tone={STATUS_TONE[item.status]}>{item.status}</Pill>
                      <span className="font-semibold">{item.label}</span>
                      <span className="tabular-nums">{item.value}</span>
                    </p>
                    {item.action && (
                      <p className="mt-1 break-words text-xs text-neutral-600 dark:text-neutral-400">
                        {item.action}
                      </p>
                    )}
                    <details className="mt-0.5">
                      <summary className="cursor-pointer text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        Detalhe
                      </summary>
                      <p className="mt-1 break-words text-xs text-neutral-600 dark:text-neutral-400">
                        {item.detail}
                      </p>
                    </details>
                  </li>
                ))}
              </ul>

              <details className="mt-2">
                <summary className="cursor-pointer text-sm font-bold">
                  Outras verificações
                </summary>
                <ul className="mt-1 divide-y divide-neutral-100 dark:divide-carbon-800">
                  {otherChecks.map((item) => (
                    <li key={item.question} className="py-2 text-sm">
                      <p className="flex flex-wrap items-center gap-2">
                        <Pill tone={STATUS_TONE[item.status]}>{item.status}</Pill>
                        <span className="font-semibold">{item.question}</span>
                      </p>
                      <p className="mt-1 break-words text-xs text-neutral-600 dark:text-neutral-400">
                        {item.explanation}
                      </p>
                    </li>
                  ))}
                </ul>
              </details>

              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-bold">
                  Como calculou
                </summary>
                <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                  Os 61 passos da planilha e o comparativo com referências.
                  Faixas são prática comum em equipes Baja, não regra do
                  regulamento.
                </p>
                {result.steps.map((part) => (
                  <div key={part.part} className="mt-3">
                    <h4 className="text-sm font-bold">{part.part}</h4>
                    <ul className="mt-1 divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
                      {part.steps.map((step) => (
                        <li key={step.code} className="flex flex-wrap items-baseline gap-x-2 py-1.5">
                          <span className="font-bold text-neutral-600 dark:text-neutral-400">{step.code}</span>
                          <span className="font-semibold">{step.label}</span>
                          <span className="font-bold tabular-nums">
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
                <h4 className="mt-4 text-sm font-bold">
                  Comparativo com referências
                </h4>
                <ul className="mt-1 divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
                  {result.comparisons.map((item) => (
                    <li key={item.label} className="py-2">
                      <p className="flex flex-wrap items-center gap-2">
                        <Pill tone={item.evaluation === 'BOM' ? 'green'
                          : item.evaluation === 'NÃO TRAVA' ? 'red' : 'yellow'}>
                          {item.evaluation}
                        </Pill>
                        <span className="font-semibold">{item.label}</span>
                        <span className="tabular-nums">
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
              </details>
              <p className="mt-3 break-words text-xs text-neutral-600 dark:text-neutral-400">
                Hipóteses: frenagem no limite do grip, tandem com a mesma
                pressão frente e trás, sem perdas hidráulicas, inércia das
                rodas nem resistência do ar.
              </p>
            </>
          ) : (
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
              Corrija as entradas para ver os valores finais.
            </p>
          )}
        </div>
      </div>

      <div className="mt-5 border-t border-neutral-200 pt-3 dark:border-carbon-700">
        {notice && (
          <p className="mb-2 rounded-lg border border-yellow-300 bg-yellow-50 p-3 text-sm dark:border-yellow-800 dark:bg-yellow-950/40">
            {notice}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold">Cenário</span>
          {canViewSaved ? (
            <>
              <select
                className={`${inputCls} w-auto min-w-44 flex-1 sm:flex-none`}
                aria-label="Cenário salvo"
                value={selectedId}
                onChange={(event) => setSelectedId(event.target.value)}
              >
                <option value="">
                  {scenarios.length === 0
                    ? 'Nenhum cenário salvo' : 'Escolher cenário salvo'}
                </option>
                {scenarios.map((scenario) => (
                  <option key={scenario.id} value={scenario.id}>
                    {scenario.name}
                  </option>
                ))}
              </select>
              <button
                type="button" className={btnGhost} disabled={!selectedScenario}
                onClick={() => selectedScenario && applyScenario(selectedScenario)}
              >
                Abrir
              </button>
              <button
                type="button" className={chipCls(compareOpen)}
                aria-pressed={compareOpen} disabled={!selectedScenario}
                onClick={() => {
                  if (!selectedScenario) return;
                  if (compareOpen && compareId === selectedScenario.id) {
                    setCompareOpen(false);
                    setCompareId('');
                  } else {
                    setCompareId(selectedScenario.id);
                    setCompareOpen(true);
                  }
                }}
              >
                Comparar
              </button>
              {canSave && (
                <button
                  type="button" className={btnGhost} disabled={!selectedScenario}
                  onClick={() => selectedScenario && remove(selectedScenario)}
                >
                  Excluir
                </button>
              )}
            </>
          ) : (
            <span className="text-xs text-neutral-600 dark:text-neutral-400">
              Cenários salvos pedem a permissão de ver engenharia.
            </span>
          )}
          <input
            className={`${inputCls} w-auto min-w-44 flex-1`}
            value={name} aria-label="Nome do cenário"
            placeholder="Nome do cenário"
            onChange={(event) => setName(event.target.value)}
          />
          <button
            type="button" className={btnPrimary}
            disabled={!canSave || saving} onClick={save}
          >
            {loadedId ? 'Atualizar' : 'Salvar'}
          </button>
          <button
            type="button" className={btnGhost} disabled={!hasResult}
            onClick={exportSummary}
          >
            Exportar resumo
          </button>
        </div>
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-medium text-neutral-600 dark:text-neutral-400">
            Observações do cenário{notes.trim() ? ' (preenchidas)' : ''}
          </summary>
          <input
            className={`${inputCls} mt-2`} value={notes}
            aria-label="Observações do cenário"
            placeholder="Observações, opcional"
            onChange={(event) => setNotes(event.target.value)}
          />
        </details>
        {!canSave && (
          <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
            Salvar cenário pede a permissão de gerenciar engenharia, do
            gerente e do líder. Calcular e exportar continua livre.
          </p>
        )}
        {compareOpen && compareScenario && compareResult && hasResult && (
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
                      <td className="py-1 pr-2 tabular-nums">{fmt(current, metric.digits)} {metric.unit}</td>
                      <td className="py-1 pr-2 tabular-nums">{fmt(other, metric.digits)} {metric.unit}</td>
                      <td className="py-1 tabular-nums">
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
                .map((field) => `${field.label}: ${String(inputs[field.key]).replace('.', ',')} contra ${String(compareScenario.inputs[field.key]).replace('.', ',')}${field.unit ? ` ${field.unit}` : ''}`)
                .join('; ') || 'nenhuma, cenários iguais nas entradas.'}
            </p>
          </div>
        )}
      </div>
    </SectionBlock>
  );
}
