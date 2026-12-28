'use client';

// Control Center do CalangoGPT (OR7: separado de cali-panels.tsx).
// Uso, limites e custo; sem ler conversa privada alheia.

import { useEffect, useMemo, useState } from 'react';
import { PENDING_SOURCES, READ_TOOLS, SPECIALTIES, WRITE_TOOLS, summarizeUsageCost } from '@/lib/cali';
import { fmtDate, fmtNumber } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { tabHeader } from '@/lib/nav';
import { btnGhost, btnPrimary, cardCls, inputCls, labelCls, PageHeader } from '../ui';
import { CompactEmpty, SectionBlock } from '../modules/shared';
import { CaliLimitsStrip, CaliModeBadge, useCaliStatus } from './cali-shared';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

type UsagePeriod = '7d' | '30d' | '90d' | 'tudo' | 'personalizado';

interface UsageFilters {
  period: UsagePeriod;
  from: string; // yyyy-mm-dd (personalizado)
  to: string;
  model: string; // '' = todos; 'local' = modo local sem modelo
  userId: string; // '' = todos; 'sem-usuario' = actor_id nulo
}

function usageModelKey(record: { mode: string; provider?: string | null; model?: string | null }): string {
  if (record.mode === 'local') return 'local';
  return `${record.provider ?? 'provedor?'} / ${record.model ?? 'modelo não registrado'}`;
}

function inPeriod(createdAt: string, filters: UsageFilters, now: number): boolean {
  const at = new Date(createdAt).getTime();
  if (!Number.isFinite(at)) return false;
  switch (filters.period) {
    case 'tudo': return true;
    case '7d': return at >= now - 7 * 86400000;
    case '30d': return at >= now - 30 * 86400000;
    case '90d': return at >= now - 90 * 86400000;
    case 'personalizado': {
      const from = filters.from ? new Date(`${filters.from}T00:00:00`).getTime() : -Infinity;
      const to = filters.to ? new Date(`${filters.to}T23:59:59`).getTime() : Infinity;
      return at >= from && at <= to;
    }
  }
}

export function CaliControlPanel() {
  const { data, currentUser, mode, addRecord, updateRecord, toast } = useHub();
  const { status } = useCaliStatus();
  const [testResult, setTestResult] = useState<string | null>(null);
  const settings = data.ai_settings[0];
  const [externalEnabled, setExternalEnabled] = useState(
    Boolean(settings?.external_search_enabled));
  const [dailyLimit, setDailyLimit] = useState(
    settings?.daily_message_limit ?? 200);
  const [retention, setRetention] = useState(settings?.retention_days ?? 365);
  const [budget, setBudget] = useState(
    settings?.monthly_budget_usd != null ? String(settings.monthly_budget_usd) : '');

  const canViewUsage = can(currentUser, 'ai.view_usage');
  const canManageSettings = can(currentUser, 'ai.manage_settings');
  const [filters, setFilters] = useState<UsageFilters>({
    period: '30d', from: '', to: '', model: '', userId: '',
  });
  const now = Date.now();

  const usage = data.ai_usage_records;
  const modelOptions = useMemo(
    () => [...new Set(usage.map(usageModelKey))].sort(),
    [usage],
  );
  const userOptions = useMemo(() => {
    const ids = [...new Set(usage.map((u) => u.actor_id ?? 'sem-usuario'))];
    return ids.map((id) => ({
      id,
      label: id === 'sem-usuario'
        ? 'Sem usuário registrado'
        : data.members.find((m) => m.id === id)?.full_name ?? 'Usuário removido',
    })).sort((a, b) => a.label.localeCompare(b.label));
  }, [usage, data.members]);

  const filtered = usage.filter((u) =>
    inPeriod(u.created_at, filters, now)
    && (!filters.model || usageModelKey(u) === filters.model)
    && (!filters.userId || (u.actor_id ?? 'sem-usuario') === filters.userId));
  const localCount = filtered.filter((u) => u.mode === 'local').length;
  const providerCount = filtered.filter((u) => u.mode === 'provedor').length;
  // Origem dos tokens/custo, separada e rotulada (0018): real informado
  // pelo provedor, estimado, desconhecido (nunca zero) e local (zero
  // declarado, sem provedor). Registro antigo sem usage_source cai na
  // leitura honesta pelo modo/custo presente.
  const sourceOf = (u: (typeof filtered)[number]) =>
    u.usage_source ?? (u.mode === 'local' ? 'local'
      : u.estimated_cost_usd != null ? 'estimado' : 'desconhecido');
  const bySource = {
    real: filtered.filter((u) => sourceOf(u) === 'real'),
    estimado: filtered.filter((u) => sourceOf(u) === 'estimado'),
    desconhecido: filtered.filter((u) => sourceOf(u) === 'desconhecido'),
    local: filtered.filter((u) => sourceOf(u) === 'local'),
  };
  const tokensOf = (records: typeof filtered) => ({
    input: records.reduce((sum, u) => sum + (u.input_tokens ?? 0), 0),
    output: records.reduce((sum, u) => sum + (u.output_tokens ?? 0), 0),
    // Tokens nulos em uso de provedor = não informados, não zero medido.
    missing: records.filter(
      (u) => u.mode === 'provedor' && (u.input_tokens == null || u.output_tokens == null),
    ).length,
  });
  // Custo desconhecido (provedor sem preço/tokens) nunca soma como US$ 0.
  const costSummary = summarizeUsageCost(filtered);
  const breakdown = (keyOf: (u: (typeof filtered)[number]) => string) => {
    const groups = new Map<string, typeof filtered>();
    for (const record of filtered) {
      const key = keyOf(record);
      groups.set(key, [...(groups.get(key) ?? []), record]);
    }
    return [...groups.entries()]
      .map(([key, records]) => ({
        key,
        count: records.length,
        cost: summarizeUsageCost(records),
      }))
      .sort((a, b) => b.count - a.count);
  };
  const byModel = breakdown(usageModelKey);
  const userLabel = (id: string) => userOptions.find((o) => o.id === id)?.label ?? id;
  const byUser = breakdown((u) => u.actor_id ?? 'sem-usuario');
  const failures = data.ai_audit_logs.filter(
    (a) => /falh|erro/.test(a.action) && inPeriod(a.created_at, filters, now),
  );
  const pendingMemories = data.ai_memories.filter((m) => m.status === 'pendente').length;
  const [retentionStatus, setRetentionStatus] = useState<{
    scheduled?: boolean; schedule?: string | null;
    last_run_at?: string | null; last_deleted?: number | null;
    manual_step?: string | null;
  } | null>(null);
  useEffect(() => {
    if (mode !== 'supabase' || !canViewUsage) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    let cancelled = false;
    void supabase.rpc('cali_retention_status').then(({ data: row, error }) => {
      if (cancelled) return;
      if (error) {
        console.warn('[cali] estado da retenção indisponível:', error.message);
        setRetentionStatus({
          scheduled: false,
          manual_step: 'Estado da retenção indisponível: falta aplicar '
            + 'a migration 0066 no Supabase.',
        });
        return;
      }
      setRetentionStatus(row as typeof retentionStatus);
    });
    return () => { cancelled = true; };
    // canViewUsage deriva do cargo; recarrega quando ele muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, canViewUsage]);

  async function testConnection() {
    setTestResult('Testando conexão real com o provedor…');
    try {
      const res = await fetch('/api/cali/test', { method: 'POST' });
      const json = await res.json() as { message?: string; error?: string };
      setTestResult(json.message ?? json.error ?? `HTTP ${res.status}`);
    } catch (err) {
      setTestResult(`Falha: ${err instanceof Error ? err.message : 'erro'}`);
    }
  }

  async function saveSettings() {
    if (!can(currentUser, 'ai.manage_settings')) {
      toast('Sem ai.manage_settings.', 'erro');
      return;
    }
    const payload = {
      external_search_enabled: externalEnabled,
      daily_message_limit: Math.max(1, dailyLimit),
      retention_days: Math.max(1, retention),
      monthly_budget_usd: budget ? Number(budget) : null,
    };
    const ok = settings
      ? await updateRecord('ai_settings', settings.id, payload)
      : await addRecord('ai_settings', payload);
    if (ok) toast('Configuração do CalangoGPT salva.');
  }

  return (
    <div>
      <PageHeader {...tabHeader('cali', 'controle')} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SectionBlock title="Provedor e modelos">
          <CaliModeBadge status={status} />
          <div className="mt-3">
            <CaliLimitsStrip status={status} />
          </div>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300 [&>li]:break-words">
            <li>Provedor e modelo definidos no servidor pela administração. A chave nunca aparece aqui.</li>
            <li>Adaptadores: OpenAI, Gemini, Anthropic, DeepSeek, Groq e OpenAI-compatível.</li>
            <li>
              {status?.mode === 'provedor'
                ? status.providerPriceConfigured
                  ? 'Preço do provedor configurado: a reserva usa a tarifa dele.'
                  : 'Sem preço do provedor: ele bloqueia na reserva até a equipe configurar a tarifa. Modo local segue.'
                : 'Hoje o modo é local, custo zero. Ligar provedor pede dono da conta, orçamento, limite diário e preços, conforme o documento de configuração.'}
            </li>
            <li>
              Fallback autorizado com preço próprio: {status?.fallbackConfigured ?? 0}
              {(status?.fallbackWithoutPrice ?? 0) > 0
                ? ` · sem preço próprio e fora de uso: ${status?.fallbackWithoutPrice}`
                : ''}.
            </li>
            <li>Embeddings: {status?.embeddingsConfigured ? 'prontos, com modelo e preço próprio' : 'desligados sem modelo ou preço (só busca textual)'}.</li>
            <li>Pesquisa externa: {status?.externalSearchConfigured ? 'pronta no servidor, ainda pede liberação abaixo e permissão' : 'desligada por padrão ou sem preço próprio (indisponível)'}.</li>
            <li>Pergunta digitada e anexo colado vão ao provedor quando ele estiver ligado; hoje, em modo local, nada sai.</li>
          </ul>
          {can(currentUser, 'ai.manage_models') && (
            <button type="button" className={`${btnGhost} mt-3`}
              onClick={() => void testConnection()}>
              Testar conexão real
            </button>
          )}
          {testResult && <p className="mt-2 break-words text-sm leading-relaxed">{testResult}</p>}
        </SectionBlock>

        <SectionBlock title="Uso agregado" className="lg:col-span-2">
          {!canViewUsage ? (
            <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
              Uso e custo exigem <code>ai.view_usage</code>. Limites podem
              ser administrados com <code>ai.manage_settings</code>.
            </p>
          ) : (
            <>
              <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block">
                  <span className={labelCls}>Período</span>
                  <select value={filters.period} className={inputCls}
                    aria-label="Período do uso"
                    onChange={(e) => setFilters(
                      { ...filters, period: e.target.value as UsagePeriod })}>
                    <option value="7d">Últimos 7 dias</option>
                    <option value="30d">Últimos 30 dias</option>
                    <option value="90d">Últimos 90 dias</option>
                    <option value="tudo">Todo o histórico</option>
                    <option value="personalizado">Personalizado…</option>
                  </select>
                </label>
                {filters.period === 'personalizado' && (
                  <>
                    <label className="block">
                      <span className={labelCls}>De</span>
                      <input type="date" value={filters.from} className={inputCls}
                        onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
                    </label>
                    <label className="block">
                      <span className={labelCls}>Até</span>
                      <input type="date" value={filters.to} className={inputCls}
                        onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
                    </label>
                  </>
                )}
                <label className="block">
                  <span className={labelCls}>Modelo</span>
                  <select value={filters.model} className={inputCls}
                    aria-label="Modelo do uso"
                    onChange={(e) => setFilters({ ...filters, model: e.target.value })}>
                    <option value="">Todos os modelos</option>
                    {modelOptions.map((model) => (
                      <option key={model} value={model}>
                        {model === 'local' ? 'Modo local (sem provedor)' : model}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={labelCls}>Usuário</span>
                  <select value={filters.userId} className={inputCls}
                    aria-label="Usuário do uso"
                    onChange={(e) => setFilters({ ...filters, userId: e.target.value })}>
                    <option value="">Todos os usuários</option>
                    {userOptions.map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </select>
                </label>
              </div>

              {filtered.length === 0 ? (
                <CompactEmpty
                  title="Nenhum registro de uso neste recorte"
                  hint="Ausência de registro não é custo zero."
                />
              ) : (
                <>
                  <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
                    <div><dt className="break-words text-neutral-600 dark:text-neutral-400">Respostas</dt><dd className="font-display text-2xl font-bold">{filtered.length}</dd></div>
                    <div><dt className="break-words text-neutral-600 dark:text-neutral-400">Locais (custo zero)</dt><dd className="font-display text-2xl font-bold">{localCount}</dd></div>
                    <div><dt className="break-words text-neutral-600 dark:text-neutral-400">De provedor</dt><dd className="font-display text-2xl font-bold">{providerCount}</dd></div>
                    <div><dt className="break-words text-neutral-600 dark:text-neutral-400">Falhas no período</dt><dd className="font-display text-2xl font-bold">{failures.length}</dd></div>
                    <div className="col-span-2 min-w-0">
                      <dt className="break-words text-neutral-600 dark:text-neutral-400">Custo (desconhecido nunca é zero)</dt>
                      <dd className="break-words font-display text-lg font-bold leading-snug">{costSummary.label}</dd>
                    </div>
                    <div><dt className="break-words text-neutral-600 dark:text-neutral-400">Memórias pendentes</dt><dd className="font-display text-2xl font-bold">{pendingMemories}</dd></div>
                    <div><dt className="break-words text-neutral-600 dark:text-neutral-400">Trechos no retrato</dt><dd className="font-display text-2xl font-bold">{data.ai_knowledge_chunks.length}</dd></div>
                  </dl>

                  <h3 className="mb-1 mt-4 font-bold">Tokens e custo por origem</h3>
                  <ul className="space-y-1 text-sm">
                    {([
                      ['real', 'Real (do provedor)'],
                      ['estimado', 'Estimado (preço configurado)'],
                      ['desconhecido', 'Desconhecido (não é zero)'],
                      ['local', 'Local (custo zero)'],
                    ] as const).map(([source, label]) => {
                      const records = bySource[source];
                      const tokens = tokensOf(records);
                      return (
                        <li key={source} className="flex flex-wrap gap-x-3 [&>*]:break-words">
                          <strong>{label}:</strong>
                          <span>Respostas: {records.length}</span>
                          {source !== 'local' && (
                            <span>
                              tokens entrada {fmtNumber(tokens.input)}
                              {' · '}saída {fmtNumber(tokens.output)}
                              {tokens.missing > 0
                                && ` · ${tokens.missing} sem tokens informados`}
                            </span>
                          )}
                          <span>custo: {records.length
                            ? summarizeUsageCost(records).label
                            : 'sem registro no recorte'}</span>
                        </li>
                      );
                    })}
                  </ul>

                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    <div>
                      <h3 className="mb-1 font-bold">Por modelo</h3>
                      <ul className="space-y-1 text-sm">
                        {byModel.map((row) => (
                          <li key={row.key} className="flex flex-wrap gap-x-2 [&>*]:break-words">
                            <strong>{row.key === 'local' ? 'Modo local' : row.key}</strong>
                            <span>Respostas: {row.count}</span>
                            <span className="text-neutral-600 dark:text-neutral-400">{row.cost.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h3 className="mb-1 font-bold">Por usuário (agregado)</h3>
                      <ul className="space-y-1 text-sm">
                        {byUser.map((row) => (
                          <li key={row.key} className="flex flex-wrap gap-x-2 [&>*]:break-words">
                            <strong>{userLabel(row.key)}</strong>
                            <span>Respostas: {row.count}</span>
                            <span className="text-neutral-600 dark:text-neutral-400">{row.cost.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </>
              )}
              <p className="mt-3 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Só agregados. Custo sem preço aparece como desconhecido,
                nunca US$ 0.
              </p>
            </>
          )}
        </SectionBlock>

        <SectionBlock
          title="Limites e retenção"
          subtitle={canManageSettings
            ? 'Valem para todo o CalangoGPT ao salvar.'
            : 'Somente leitura: salvar exige ai.manage_settings.'}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={externalEnabled}
                disabled={!canManageSettings}
                onChange={(e) => setExternalEnabled(e.target.checked)} />
              Pesquisa externa liberada (exige servidor e ai.use_external_search)
            </label>
            <label className="block">
              <span className={labelCls}>Limite diário por usuário</span>
              <input type="number" min="1" value={dailyLimit} className={inputCls}
                disabled={!canManageSettings}
                onChange={(e) => setDailyLimit(Number(e.target.value))} />
            </label>
            <label className="block">
              <span className={labelCls}>Retenção (dias)</span>
              <input type="number" min="1" value={retention} className={inputCls}
                disabled={!canManageSettings}
                onChange={(e) => setRetention(Number(e.target.value))} />
            </label>
            <label className="block">
              <span className={labelCls}>Orçamento mensal (US$)</span>
              <input type="number" min="0" step="0.01" value={budget} className={inputCls}
                disabled={!canManageSettings}
                placeholder="Sem teto"
                onChange={(e) => setBudget(e.target.value)} />
            </label>
          </div>
          <button type="button" className={`${btnPrimary} mt-3`}
            disabled={!canManageSettings}
            onClick={() => void saveSettings()}>
            Salvar limites
          </button>
          <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Limite de 20 mensagens por minuto e tetos de anexo, contexto e
            ferramentas valem sempre.
          </p>
          <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Retenção: conversa, rascunho, prévia terminal e auditoria
            vencidos pelo prazo acima são apagados pela rotina
            agendada. Memória aprovada, extração conferida e trecho
            indexado nunca entram.{' '}
            {mode !== 'supabase'
              ? 'No demo não há rotina agendada.'
              : retentionStatus == null
                ? 'Verificando o agendamento…'
                : retentionStatus.scheduled
                  ? `Agendada no banco (${retentionStatus.schedule ?? 'pg_cron'}).`
                  : retentionStatus.manual_step
                    ?? 'Agendamento pendente: passo manual no documento de configuração.'}
            {retentionStatus?.last_run_at
              ? ` Última execução em ${fmtDate(retentionStatus.last_run_at)}, `
                + `${retentionStatus.last_deleted ?? 0} registros apagados.`
              : ' Nenhuma execução registrada ainda.'}
          </p>
        </SectionBlock>

        <details className={`${cardCls} min-w-0 p-4`}>
          <summary className="cursor-pointer font-display text-lg font-bold uppercase tracking-wide">
            Especialidades ({SPECIALTIES.length})
          </summary>
          <ul className="mt-3 space-y-2 text-sm leading-relaxed">
            {SPECIALTIES.map((s) => (
              <li key={s.slug} className="break-words">
                <strong>{s.label}</strong>: {s.instructions}
                <span className="block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Ferramentas: {s.tools.join(', ') || 'todas permitidas'} · Fontes: {s.sources.join(', ')}
                </span>
              </li>
            ))}
          </ul>
        </details>

        <details className={`${cardCls} min-w-0 p-4 lg:col-span-2`}>
          <summary className="cursor-pointer font-display text-lg font-bold uppercase tracking-wide">
            Ferramentas ({READ_TOOLS.length + WRITE_TOOLS.length})
          </summary>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="mb-1 font-bold">Leitura</h3>
              <ul className="space-y-1 text-sm leading-relaxed">
                {READ_TOOLS.map((t) => (
                  <li key={t.name} className="break-words"><code className="break-all">{t.name}</code> · exige <code className="break-all">{t.permission}</code>: {t.description}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-1 font-bold">Escrita (prévia + confirmação)</h3>
              <ul className="space-y-1 text-sm leading-relaxed">
                {WRITE_TOOLS.map((t) => (
                  <li key={t.name} className="break-words"><code className="break-all">{t.name}</code> · exige <code className="break-all">{t.permission}</code>: {t.description}</li>
                ))}
              </ul>
            </div>
          </div>
        </details>

        <details className={`${cardCls} min-w-0 p-4 lg:col-span-2`}>
          <summary className="cursor-pointer font-display text-lg font-bold uppercase tracking-wide">
            Fontes pendentes ({PENDING_SOURCES.length})
          </summary>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
            {PENDING_SOURCES.map((p) => <li key={p} className="break-words">{p}</li>)}
          </ul>
        </details>

        <SectionBlock
          title="Auditoria recente"
          subtitle="Período de Uso agregado. Sem dado sensível nem conversa alheia."
          className="lg:col-span-2"
        >
          {!canViewUsage && (
            <p className="mb-2 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
              Auditoria exige <code>ai.view_usage</code>; lista vazia sem ela
              não significa que nada aconteceu.
            </p>
          )}
          {data.ai_audit_logs.filter(
            (a) => inPeriod(a.created_at, filters, now)).length === 0 ? (
            <CompactEmpty
              title="Nenhum evento auditado no período"
              hint={canViewUsage
                ? undefined
                : 'Sem ai.view_usage, lista vazia não significa que nada aconteceu.'}
            />
          ) : (
          <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
            {data.ai_audit_logs
              .filter((a) => inPeriod(a.created_at, filters, now))
              .slice(0, 30).map((a) => (
              <li key={a.id} className="flex flex-wrap gap-2 border-b border-neutral-200 py-1 dark:border-carbon-800">
                <span className="text-neutral-600 dark:text-neutral-400">{fmtDate(a.created_at)}</span>
                <strong className="break-words">{a.action}</strong>
                {a.tool && <code className="break-all">{a.tool}</code>}
                <span className="min-w-0 break-words text-neutral-600 dark:text-neutral-300">{a.detail}</span>
              </li>
            ))}
          </ul>
          )}
        </SectionBlock>
      </div>
    </div>
  );
}
