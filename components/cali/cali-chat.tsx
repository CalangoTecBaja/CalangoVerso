'use client';

// Tela principal do CalangoGPT (/cali): início com mascote/sugestões/contexto e
// chat com histórico, especialidade, anexo de texto, cards/citações,
// streaming de provedor quando houver e modo local identificado quando
// não houver. Escrita só por prévia → confirmação → idempotência →
// auditoria → resultado real.

import {
  Archive, Copy, Download, Globe, Paperclip, Pencil, Plus, RefreshCw,
  Search, Send, Sparkles, Square, Star, ThumbsDown, ThumbsUp, Trash2,
  Wand2, X,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CALI_LIMITS, CALI_SLOGAN, EXTERNAL_PROCESSING_NOTICE, SPECIALTIES,
  WRITE_PAYLOAD_FIELDS, WRITE_TOOLS, answerLocal, buildWritePreview,
  caliActor, checkDailyLimit, checkRateLimit, describeWrite,
  detectWriteIntent, externalSearchGate,
  findIdempotentResult, parseContext, sanitizeExternalQuery,
  suggestionsFor, validateAttachment, validateConfirmation,
  validateMemoryProposal,
  type CaliContextKind, type CaliContextRef, type WritePayload,
  type WritePreview,
} from '@/lib/cali';
import { displayName } from '@/lib/members';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import type {
  AiCard, AiCitation, AiConversation, AiMessage, AiSpecialty,
} from '@/lib/types';
import { btnGhost, btnPrimary, cardCls, inputCls, labelCls, Modal } from '../ui';
import { CompactEmpty } from '../modules/shared';
import {
  CaliCards, CaliCitations, CaliLimitsStrip, CaliMascot, CaliModeBadge,
  useCaliStatus, type MascotState,
} from './cali-shared';
import { CaliMarkdown } from './markdown';

const CONTEXT_KINDS: { slug: CaliContextKind; label: string }[] = [
  { slug: 'geral', label: 'Geral' },
  { slug: 'minha_area', label: 'Minha área' },
  { slug: 'meu_subsistema', label: 'Meu subsistema' },
  { slug: 'subsistema', label: 'Subsistema' },
  { slug: 'projeto', label: 'Projeto' },
  { slug: 'prototipo', label: 'Protótipo' },
  { slug: 'temporada', label: 'Temporada' },
  { slug: 'competicao', label: 'Competição' },
  { slug: 'documento', label: 'Documento' },
  { slug: 'atividade', label: 'Atividade' },
];

function parseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

export function CaliChat({
  initialContext, initialQuestion, initialSpecialty,
}: {
  initialContext?: string | null;
  initialQuestion?: string | null;
  initialSpecialty?: string | null;
}) {
  const {
    data, currentUser, mode, addRecord, addRecordReturning, updateRecord,
    removeRecord, toast, refresh,
  } = useHub();
  const { status, refresh: refreshStatus } = useCaliStatus();
  const actor = useMemo(() => caliActor(currentUser), [currentUser]);

  const [specialty, setSpecialty] = useState<AiSpecialty>(
    (initialSpecialty as AiSpecialty) || 'automatico');
  const [contextRefs, setContextRefs] = useState<CaliContextRef[]>(
    () => parseContext(initialContext));
  const [question, setQuestion] = useState('');
  const [attachment, setAttachment] = useState<{ name: string; text: string } | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [historyQuery, setHistoryQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [mascot, setMascot] = useState<MascotState>('greeting');
  const [busy, setBusy] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [preview, setPreview] = useState<WritePreview | null>(null);
  const [previewRunId, setPreviewRunId] = useState<string | null>(null);
  const [useProvider, setUseProvider] = useState(true);
  const [useExternal, setUseExternal] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [actionTool, setActionTool] = useState<string>('');
  const [actionForm, setActionForm] = useState<WritePayload>({});
  const [renameTarget, setRenameTarget] = useState<AiConversation | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [memorySuggestion, setMemorySuggestion] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const rateRef = useRef<number[]>([]);
  const askedInitial = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const settings = data.ai_settings[0];
  const dailyLimit = settings?.daily_message_limit
    ?? CALI_LIMITS.defaultDailyMessageLimit;

  const myConversations = useMemo(() => data.ai_conversations
    .filter((c) => c.owner_id === currentUser?.id)
    .filter((c) => showArchived || !c.is_archived)
    .filter((c) => !historyQuery
      || c.title.toLowerCase().includes(historyQuery.toLowerCase()))
    .sort((a, b) => Number(b.is_favorite) - Number(a.is_favorite)
      || String(b.updated_at ?? b.created_at).localeCompare(String(a.updated_at ?? a.created_at))),
  [data.ai_conversations, currentUser, showArchived, historyQuery]);

  const messages = useMemo(() => data.ai_messages
    .filter((m) => m.conversation_id === conversationId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at)),
  [data.ai_messages, conversationId]);

  const recent = myConversations.slice(0, 5);
  // Sugestões da tela/contexto de origem primeiro (ex.: veio de Estoque),
  // filtradas pela permissão; sem contexto conhecido, as do cargo.
  const contextHint = contextRefs
    .map((r) => r.label).find((label) => label && label !== 'Geral');
  const suggestions = useMemo(
    () => suggestionsFor(actor, contextHint), [actor, contextHint]);
  const messagesToday = useMemo(() => {
    const today = new Date().toDateString();
    return data.ai_messages.filter((m) =>
      m.owner_id === currentUser?.id && m.role === 'user'
      && new Date(m.created_at).toDateString() === today).length;
  }, [data.ai_messages, currentUser]);

  useEffect(() => {
    const t = setTimeout(() => setMascot((m) => (m === 'greeting' ? 'idle' : m)), 2600);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [messages.length, streamText, reducedMotion]);

  async function ensureConversation(title: string): Promise<string | null> {
    if (conversationId) return conversationId;
    const id = await addRecordReturning('ai_conversations', {
      owner_id: currentUser?.id ?? null,
      title: title.slice(0, 80) || 'Conversa com o CalangoGPT',
      specialty, context: JSON.stringify(contextRefs),
      is_archived: false, is_favorite: false,
    });
    if (id) setConversationId(id);
    return id;
  }

  // Uso/auditoria NÃO são gravados pelo cliente: as rotas /api/cali/*
  // gravam no servidor com provedor/modelo/tokens reais (ou null).

  async function ask(rawQuestion: string) {
    const text = rawQuestion.trim();
    if (!text || busy) return;
    if (text.length > CALI_LIMITS.maxQuestionChars) {
      toast(`Pergunta acima de ${CALI_LIMITS.maxQuestionChars} caracteres.`, 'erro');
      return;
    }
    const rate = checkRateLimit(rateRef.current);
    if (!rate.ok) { toast(rate.message!, 'erro'); setMascot('warning'); return; }
    const today = new Date().toDateString();
    const sentToday = data.ai_messages.filter((m) =>
      m.owner_id === currentUser?.id && m.role === 'user'
      && new Date(m.created_at).toDateString() === today).length;
    const daily = checkDailyLimit(sentToday, dailyLimit);
    if (!daily.ok) { toast(daily.message!, 'erro'); setMascot('warning'); return; }
    rateRef.current.push(Date.now());

    const convId = await ensureConversation(text);
    if (!convId) { toast('Não foi possível abrir a conversa.', 'erro'); return; }
    await addRecord('ai_messages', {
      conversation_id: convId, owner_id: currentUser?.id ?? null,
      role: 'user', content: text, specialty,
    });
    setQuestion('');
    setBusy(true);
    setStreamText('');

    // Escrita detectada na frase: vira PRÉVIA, nunca execução direta.
    const writeIntent = detectWriteIntent(text);
    if (writeIntent && can(currentUser, 'ai.execute_actions')) {
      setMascot('analyzing');
      await openPreview(writeIntent.tool, { title: writeIntent.title }, convId);
      setBusy(false);
      return;
    }

    setMascot('thinking');
    const local = answerLocal(
      data, actor, text, specialty, contextRefs, attachment?.text);
    let answerText = local.markdown;
    let answerMode: 'local' | 'provedor' = 'local';
    let providerName: string | undefined;
    let modelName: string | undefined;
    const citations: AiCitation[] = [...local.citations];
    let serverSourcesOk = false;
    const cards: AiCard[] = [...local.cards];

    // Pesquisa externa: com provedor, o servidor busca e delimita as
    // fontes (externalSearch: true no contrato); em modo local, a rota
    // /external-search devolve as fontes para anexar à resposta local.
    // Nos dois casos permissão + ai_settings são conferidos no servidor.
    const willUseProvider = status?.mode === 'provedor' && useProvider;
    let externalForProvider = false;
    if (useExternal) {
      setMascot('searching');
      const gate = externalSearchGate({
        actor,
        settingsEnabled: Boolean(settings?.external_search_enabled),
        serverConfigured: Boolean(status?.externalSearchConfigured),
      });
      if (!gate.ok) {
        answerText += `\n\n> Pesquisa externa não usada: ${gate.message}`;
        setMascot('warning');
      } else if (willUseProvider) {
        externalForProvider = true;
      } else {
        try {
          const res = await fetch('/api/cali/external-search', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ query: sanitizeExternalQuery(text) }),
          });
          const json = await res.json() as {
            results?: { title: string; url: string; snippet: string }[];
            error?: string;
          };
          if (!res.ok) throw new Error(json.error ?? 'busca externa falhou');
          answerText += '\n\n### Fontes externas\n'
            + (json.results ?? []).map((r) => `- [${r.title}](${r.url}) — ${r.snippet}`).join('\n');
          citations.push(...(json.results ?? []).map((r) => ({
            kind: 'externo' as const, label: r.title, href: r.url,
          })));
        } catch (err) {
          answerText += `\n\n> Pesquisa externa falhou: ${err instanceof Error ? err.message : 'erro'}`;
        }
      }
    }

    if (willUseProvider) {
      setMascot('writing');
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        // Contrato da fronteira de confiança: só pergunta + referências
        // tipadas. System prompt, histórico, memórias e ferramentas são
        // montados no servidor com a RLS de quem pergunta — o cliente
        // não envia mensagens, papel nem contexto recuperado.
        // Cards/citações locais continuam na UI.
        const res = await fetch('/api/cali/chat', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            ...(mode === 'supabase' ? { conversationId: convId } : {}),
            question: text,
            specialty,
            contextRefs,
            ...(attachment?.text ? { attachmentText: attachment.text } : {}),
            ...(externalForProvider ? { externalSearch: true } : {}),
          }),
        });
        if (!res.ok || !res.body) {
          const json = await res.json().catch(() => ({})) as { error?: string };
          throw new Error(json.error ?? `HTTP ${res.status}`);
        }
        providerName = res.headers.get('x-cali-provider') ?? status.provider;
        modelName = res.headers.get('x-cali-model') ?? status.model;
        // Fontes/ferramentas reais do servidor substituem as locais:
        // a citação exibida é a do registro que o servidor consultou
        // com a RLS de quem perguntou, numerada para o [n] do texto.
        const serverCitations = res.headers.get('x-cali-citations');
        if (serverCitations) {
          try {
            const parsed = JSON.parse(
              decodeURIComponent(serverCitations)) as AiCitation[];
            if (Array.isArray(parsed)) {
              citations.length = 0;
              citations.push(...parsed);
              serverSourcesOk = true;
            }
          } catch { /* mantém as locais e declara abaixo */ }
        }
        const serverTools = res.headers.get('x-cali-tools');
        if (serverTools !== null) {
          local.toolsUsed = serverTools ? serverTools.split(',') : [];
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let streamed = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          streamed += decoder.decode(value, { stream: true });
          setStreamText(streamed);
        }
        if (streamed.trim()) {
          answerText = streamed;
          answerMode = 'provedor';
          if (!serverSourcesOk) {
            answerText += '\n\n> As fontes consultadas no servidor não '
              + 'vieram nesta resposta; as citações abaixo são das '
              + 'ferramentas locais equivalentes — confira nos registros.';
          }
          if (res.headers.get('x-cali-internal-context') === 'nao-incluido') {
            answerText += '\n\n> Contexto interno não incluído nesta '
              + 'resposta (sem ai.use_internal_tools ou demonstração sem '
              + 'sessão): nenhum registro interno foi consultado pelo provedor.';
          }
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          answerText = streamText || 'Resposta interrompida por você.';
          setMascot('warning');
        } else {
          answerText = `${local.markdown}\n\n> Provedor indisponível (${err instanceof Error ? err.message : 'erro'}): `
            + 'respondi em modo local com as ferramentas internas.';
          setMascot('warning');
        }
      } finally {
        abortRef.current = null;
        setStreamText('');
      }
    }

    await addRecord('ai_messages', {
      conversation_id: convId, owner_id: currentUser?.id ?? null,
      role: 'assistant', content: answerText, specialty: local.specialtyUsed,
      mode: answerMode, provider: providerName, model: modelName,
      citations: JSON.stringify(citations), cards: JSON.stringify(cards),
      tools_used: JSON.stringify(local.toolsUsed),
    });
    // Uso/auditoria desta consulta foram gravados pelo servidor na rota
    // (provedor/busca) — o cliente não insere ai_usage_records/ai_audit_logs.
    if (mode === 'supabase') void refresh();
    refreshStatus(); // limites restantes relidos após o uso
    setAttachment(null);
    setBusy(false);
    setMascot((m) => (m === 'warning' ? m : 'success'));
    setTimeout(() => setMascot('idle'), 2200);
  }

  useEffect(() => {
    if (initialQuestion && !askedInitial.current) {
      askedInitial.current = true;
      void ask(initialQuestion);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuestion]);

  async function openPreview(
    tool: string, rawPayload: WritePayload, convId?: string,
  ) {
    // Só campos da allowlist da ferramenta entram na prévia (o formulário
    // mistura campos entre ferramentas); o servidor revalida na confirmação.
    const payload: WritePayload = Object.fromEntries(
      (WRITE_PAYLOAD_FIELDS[tool] ?? [])
        .filter((field) => rawPayload[field] !== undefined
          && rawPayload[field] !== '')
        .map((field) => [field, rawPayload[field]]));
    const built = buildWritePreview(tool, payload, actor, data);
    if ('error' in built) {
      toast(built.error, 'erro');
      setMascot('warning');
      return;
    }
    const runId = await addRecordReturning('ai_action_runs', {
      owner_id: currentUser?.id ?? null,
      conversation_id: convId ?? conversationId,
      tool, payload: JSON.stringify(payload),
      confirmation_hash: built.hash, idempotency_key: built.idempotencyKey,
      status: 'previa', expires_at: built.expiresAt,
    });
    setPreview(built);
    setPreviewRunId(runId);
    setMascot('analyzing');
  }

  async function confirmPreview() {
    if (!preview || !previewRunId) return;
    setBusy(true);
    try {
      if (mode === 'supabase') {
        // Confirmação revalidada no servidor: ele relê a prévia do dono,
        // confere permissões/allowlist/expiração, faz claim atômico e
        // executa o alvo com a RLS de quem confirma. O cliente envia só
        // o id da prévia — nunca ferramenta/payload de novo.
        const res = await fetch('/api/cali/actions/confirm', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ runId: previewRunId }),
        });
        const json = await res.json().catch(() => ({})) as {
          ok?: boolean; alreadyExecuted?: boolean; summary?: string;
          href?: string; error?: string; message?: string;
          result?: { summary?: string; href?: string } | null;
        };
        const summary = json.summary ?? json.result?.summary
          ?? json.message ?? 'Ação executada.';
        const href = json.href ?? json.result?.href ?? '/cali';
        if (res.ok && json.ok) {
          if (conversationId) {
            await addRecord('ai_messages', {
              conversation_id: conversationId,
              owner_id: currentUser?.id ?? null,
              role: 'assistant', mode: 'local', specialty,
              content: json.alreadyExecuted
                ? `Esta ação já tinha sido executada (idempotência): ${summary} [Abrir registro](${href})`
                : `✅ ${summary} [Abrir registro](${href})`,
              tools_used: JSON.stringify([preview.tool]),
            });
          }
          toast(json.alreadyExecuted
            ? 'Esta ação já foi executada (idempotência): nada duplicado.'
            : summary);
          setMascot('celebration');
          void refresh();
        } else {
          toast(json.error ?? 'A ação não foi executada.', 'erro');
          setMascot('error');
          void refresh();
        }
        return;
      }
      // Demo sem servidor/banco: confirmação local declarada (mesmas
      // regras puras de prévia/hash/idempotência, dados [DEMO]).
      const existing = findIdempotentResult(
        data.ai_action_runs, preview.idempotencyKey);
      if (existing) {
        toast('Esta ação já foi executada (idempotência): nada duplicado.');
        return;
      }
      const error = validateConfirmation({
        tool: preview.tool, payload: JSON.stringify(preview.payload),
        confirmation_hash: preview.hash, status: 'previa',
        expires_at: preview.expiresAt,
      }, actor);
      if (error) { toast(error, 'erro'); setMascot('error'); return; }
      const descriptor = describeWrite(preview.tool, preview.payload, actor);
      const ok = descriptor.kind === 'add'
        ? await addRecord(descriptor.collection, descriptor.record ?? {})
        : await updateRecord(
          descriptor.collection, descriptor.id!, descriptor.patch ?? {});
      await updateRecord('ai_action_runs', previewRunId, {
        status: ok ? 'executada' : 'falhou',
        result: JSON.stringify({
          summary: descriptor.summary, href: descriptor.href, ok,
        }),
      });
      if (conversationId) {
        await addRecord('ai_messages', {
          conversation_id: conversationId, owner_id: currentUser?.id ?? null,
          role: 'assistant', mode: 'local', specialty,
          content: ok
            ? `✅ ${descriptor.summary} [Abrir registro](${descriptor.href})`
            : `Não consegui executar: ${descriptor.summary} Verifique permissão e tente pelo módulo.`,
          tools_used: JSON.stringify([preview.tool]),
        });
      }
      toast(ok ? descriptor.summary : 'A ação não foi gravada.',
        ok ? 'ok' : 'erro');
      setMascot(ok ? 'celebration' : 'error');
    } catch {
      toast('Falha ao confirmar a ação.', 'erro');
      setMascot('error');
    } finally {
      setBusy(false);
      setPreview(null);
      setPreviewRunId(null);
      setTimeout(() => setMascot('idle'), 2400);
    }
  }

  async function cancelPreview() {
    if (previewRunId) {
      await updateRecord('ai_action_runs', previewRunId, { status: 'recusada' });
    }
    setPreview(null);
    setPreviewRunId(null);
    setMascot('idle');
  }

  function contextOptions(kind: CaliContextKind): { id: string; label: string }[] {
    switch (kind) {
      case 'subsistema': return data.subsystems.map((s) => ({ id: s.id, label: s.name }));
      case 'projeto': return data.projects.map((p) => ({ id: p.id, label: p.name }));
      case 'prototipo': return data.prototypes.map((p) => ({ id: p.id, label: p.name }));
      case 'temporada': return data.seasons.map((s) => ({ id: s.id, label: s.name }));
      case 'competicao': return data.competitions.map((c) => ({ id: c.id, label: c.name }));
      case 'documento': return can(currentUser, 'engineering.view')
        ? data.documents.map((d) => ({ id: d.id, label: d.title })) : [];
      case 'atividade': return data.tasks.slice(0, 60).map((t) => ({ id: t.id, label: t.title }));
      default: return [];
    }
  }

  const [contextKind, setContextKind] = useState<CaliContextKind>('geral');
  const [contextEntity, setContextEntity] = useState('');

  function addContext() {
    if (contextRefs.length >= CALI_LIMITS.maxContextRefs) {
      toast(`Máximo de ${CALI_LIMITS.maxContextRefs} referências de contexto.`, 'erro');
      return;
    }
    const kindLabel = CONTEXT_KINDS.find((k) => k.slug === contextKind)?.label ?? contextKind;
    const options = contextOptions(contextKind);
    const chosen = options.find((o) => o.id === contextEntity);
    const ref: CaliContextRef = chosen
      ? { kind: contextKind, id: chosen.id, label: `${kindLabel}: ${chosen.label}` }
      : { kind: contextKind, label: kindLabel };
    setContextRefs((refs) => [...refs.filter((r) => r.kind !== 'geral'), ref]);
  }

  function exportConversation() {
    const md = `# Conversa com o CalangoGPT\n\n${messages.map((m) => {
      const cites = parseJson<AiCitation[]>(m.citations, []);
      const fontes = cites.length
        ? `\n\nFontes consultadas:\n${cites.map((c, i) =>
          `${i + 1}. ${c.label}${c.href ? ` — ${c.href}` : ''}`).join('\n')}`
        : '';
      const modo = m.role === 'user' ? 'você'
        : m.mode === 'provedor'
          ? `provedor ${m.provider ?? '(nome não registrado)'} · ${m.model ?? ''}`
          : 'modo local';
      return `## ${m.role === 'user' ? 'Você' : 'CalangoGPT'} (${modo})\n\n${m.content}${fontes}`;
    }).join('\n\n')}\n`;
    const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'conversa-cali.md';
    a.click();
    URL.revokeObjectURL(url);
  }

  const lastUserQuestion = [...messages].reverse()
    .find((m) => m.role === 'user')?.content;

  return (
    <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
      {/* Histórico */}
      <aside className={`${cardCls} order-2 p-3 lg:order-1`}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold uppercase tracking-wide">Conversas</h2>
          <button type="button" className={btnGhost}
            onClick={() => { setConversationId(null); setMascot('greeting'); }}>
            <Plus size={15} /> Nova
          </button>
        </div>
        <label className="relative mb-2 block">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input value={historyQuery} onChange={(e) => setHistoryQuery(e.target.value)}
            placeholder="Buscar conversa…" aria-label="Buscar conversa"
            className={`${inputCls} pl-8`} />
        </label>
        <label className="mb-2 flex items-center gap-2 text-xs text-neutral-500">
          <input type="checkbox" checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)} />
          Mostrar arquivadas
        </label>
        <ul className="max-h-[46vh] space-y-1 overflow-y-auto">
          {myConversations.map((c) => (
            <li key={c.id} className={`rounded-lg border px-2 py-1.5 ${
              c.id === conversationId
                ? 'border-calango bg-calango/10'
                : 'border-transparent hover:bg-neutral-100 dark:hover:bg-carbon-800'}`}>
              <button type="button" title={c.title} className="block w-full break-words text-left text-sm font-medium leading-snug"
                onClick={() => {
                  setConversationId(c.id);
                  setSpecialty(c.specialty);
                  setContextRefs(parseContext(c.context));
                }}>
                {c.is_favorite ? '★ ' : ''}{c.title}
                {c.is_archived ? ' (arquivada)' : ''}
              </button>
              <span className="mt-1 flex gap-1">
                <button type="button" aria-label="Favoritar" title="Favoritar"
                  className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-600"
                  onClick={() => void updateRecord('ai_conversations', c.id, { is_favorite: !c.is_favorite })}>
                  <Star size={13} />
                </button>
                <button type="button" aria-label="Renomear" title="Renomear"
                  className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-600"
                  onClick={() => { setRenameTarget(c); setRenameTitle(c.title); }}>
                  <Pencil size={13} />
                </button>
                <button type="button" aria-label="Arquivar" title="Arquivar/desarquivar"
                  className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-600"
                  onClick={() => void updateRecord('ai_conversations', c.id, { is_archived: !c.is_archived })}>
                  <Archive size={13} />
                </button>
                <button type="button" aria-label="Excluir conversa" title="Excluir (LGPD)"
                  className="grid h-10 w-10 place-items-center rounded-lg border border-red-400/50 text-red-600 dark:text-red-300"
                  onClick={async () => {
                    if (await removeRecord('ai_conversations', c.id)) {
                      if (conversationId === c.id) setConversationId(null);
                      toast('Conversa excluída com as mensagens.');
                    }
                  }}>
                  <Trash2 size={13} />
                </button>
              </span>
            </li>
          ))}
          {!myConversations.length && (
            <li>
              <CompactEmpty
                title={historyQuery ? 'Nenhuma conversa nesta busca' : 'Nenhuma conversa ainda'}
                hint={historyQuery
                  ? 'Limpe a busca ou mostre as arquivadas.'
                  : 'Pergunte algo ao CalangoGPT para começar.'}
              />
            </li>
          )}
        </ul>
        <div className="mt-3 space-y-1.5 border-t border-neutral-200 pt-3 text-sm dark:border-carbon-700">
          <p className="text-[11px] font-bold uppercase tracking-widest text-neutral-500">Atalhos</p>
          <Link className="block break-words py-1 hover:text-yellow-800 dark:hover:text-calango" href="/cali?aba=rascunhos">Briefings e rascunhos</Link>
          <Link className="block break-words py-1 hover:text-yellow-800 dark:hover:text-calango" href="/cali?aba=memoria">Memória aprovada</Link>
          <Link className="block break-words py-1 hover:text-yellow-800 dark:hover:text-calango" href="/cali?aba=base-indexada">Base indexada (RAG)</Link>
          {(can(currentUser, 'ai.manage_settings') || can(currentUser, 'ai.view_usage')) && (
            <Link className="block break-words py-1 hover:text-yellow-800 dark:hover:text-calango" href="/cali?aba=controle">Control Center</Link>
          )}
        </div>
      </aside>

      {/* Conversa */}
      <section className="order-1 lg:order-2">
        <div className={`${cardCls} p-4`}>
          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <CaliMascot state={mascot} size={72} reducedMotion={reducedMotion} />
            <div className="min-w-0 flex-1 basis-56">
              <h1 className="break-words font-display text-2xl font-bold uppercase leading-tight tracking-wide sm:text-3xl">
                CalangoGPT
              </h1>
              <p className="break-words text-sm font-semibold leading-snug text-yellow-800 dark:text-calango">
                {CALI_SLOGAN}
              </p>
              <p className="mt-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                Olá{currentUser ? `, ${displayName(currentUser)}` : ''}. Pergunte sobre
                projetos, estoque, prazos, documentos e o mapa — respondo só com o que
                você já pode abrir{mode === 'demo' ? ', sobre os dados [DEMO]' : ''}.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <CaliModeBadge status={status} />
                <label className="flex items-center gap-1.5 text-xs text-neutral-500">
                  <input type="checkbox" checked={reducedMotion}
                    onChange={(e) => setReducedMotion(e.target.checked)} />
                  Movimento reduzido
                </label>
                {status?.mode === 'provedor' && (
                  <label className="flex items-center gap-1.5 text-xs text-neutral-500">
                    <input type="checkbox" checked={useProvider}
                      onChange={(e) => setUseProvider(e.target.checked)} />
                    Usar provedor (desligado = só modo local)
                  </label>
                )}
              </div>
            </div>
          </div>
          {status?.mode === 'provedor' && (
            <p className="mt-3 rounded-lg border border-calango/40 bg-calango/10 px-3 py-2 text-xs">
              {EXTERNAL_PROCESSING_NOTICE}
            </p>
          )}
          <p className="mt-3 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            {status == null
              ? 'Verificando o modo no servidor… até confirmar, nenhuma '
                + 'resposta é presumida de provedor.'
              : status.mode === 'local'
                ? 'Nesta conversa: modo local identificado — respostas '
                  + 'determinísticas das ferramentas internas, sem provedor '
                  + 'e com custo zero. Cada afirmação cita o registro [n].'
                : useProvider
                  ? `Nesta conversa: provedor ${status.provider ?? ''} · `
                    + `${status.model ?? ''} (processamento externo declarado `
                    + 'acima), com fontes [n] dos registros consultados no '
                    + 'servidor. Se o provedor falhar, a resposta local é '
                    + 'identificada como local.'
                  : 'Nesta conversa: modo local por sua escolha (provedor '
                    + 'configurado, mas desligado acima) — custo zero e '
                    + 'nenhum dado sai do Calangoverso.'}
          </p>
          <div className="mt-2">
            <CaliLimitsStrip
              status={status}
              messagesToday={messagesToday}
              dailyMessageLimit={dailyLimit}
            />
          </div>

          {!conversationId && (
            <div className="mt-4">
              <p className="mb-2 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                Sugestões para o seu cargo
              </p>
              {suggestions.length === 0 ? (
                <CompactEmpty
                  title="Sem sugestões para o seu cargo"
                  hint="Pergunte livremente no campo abaixo — respondo só com o que você já pode abrir."
                />
              ) : (
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {suggestions.map((s) => (
                  <button key={s} type="button"
                    className="flex min-h-10 min-w-0 items-center gap-2 rounded-lg border border-neutral-300 px-3 py-2 text-left text-sm font-medium leading-snug text-neutral-700 transition hover:border-calango-dark hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white"
                    onClick={() => void ask(s)}>
                    <Sparkles size={14} aria-hidden className="shrink-0" />
                    <span className="min-w-0 break-words">{s}</span>
                  </button>
                ))}
              </div>
              )}
              {recent.length > 0 && (
                <p className="mt-3 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Recentes: {recent.map((c) => c.title).join(' · ')}
                </p>
              )}
            </div>
          )}

          {/* Especialidade + contexto */}
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <label className="block">
              <span className={labelCls}>Especialidade</span>
              <select value={specialty} aria-label="Especialidade do CalangoGPT"
                onChange={(e) => setSpecialty(e.target.value as AiSpecialty)}
                className={inputCls}>
                {SPECIALTIES.map((s) => (
                  <option key={s.slug} value={s.slug}>{s.label} — {s.description}</option>
                ))}
              </select>
              <span className="mt-1 block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Fontes: {SPECIALTIES.find((s) => s.slug === specialty)?.sources.join(', ')}.
                Especialidade não amplia seu acesso.
              </span>
            </label>
            <div>
              <span className={labelCls}>Contexto (referências autorizadas)</span>
              <div className="flex flex-wrap gap-1.5">
                <select value={contextKind} aria-label="Tipo de contexto"
                  onChange={(e) => { setContextKind(e.target.value as CaliContextKind); setContextEntity(''); }}
                  className={`${inputCls} min-w-40 flex-1`}>
                  {CONTEXT_KINDS.map((k) => <option key={k.slug} value={k.slug}>{k.label}</option>)}
                </select>
                {contextOptions(contextKind).length > 0 && (
                  <select value={contextEntity} aria-label="Registro do contexto"
                    onChange={(e) => setContextEntity(e.target.value)} className={`${inputCls} min-w-40 flex-1`}>
                    <option value="">Escolher…</option>
                    {contextOptions(contextKind).map((o) => (
                      <option key={o.id} value={o.id}>{o.label}</option>
                    ))}
                  </select>
                )}
                <button type="button" className={btnGhost} onClick={addContext}>Adicionar</button>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {contextRefs.map((ref, i) => (
                  <span key={`${ref.kind}-${ref.id ?? i}`}
                    className="inline-flex max-w-full items-center gap-1 rounded-full border border-calango/50 bg-calango/10 px-2 py-0.5 text-xs leading-snug">
                    <span className="min-w-0 break-words">{ref.label}</span>
                    <button type="button" aria-label={`Remover contexto ${ref.label}`}
                      className="grid h-6 w-6 shrink-0 place-items-center"
                      onClick={() => setContextRefs((refs) => refs.filter((_, j) => j !== i))}>
                      <X size={12} aria-hidden />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Mensagens */}
        <div className="mt-4 space-y-3" aria-live="polite">
          {messages.map((m) => (
            <MessageBubble key={m.id} message={m}
              onFeedback={(feedback) => void updateRecord('ai_messages', m.id, { feedback })} />
          ))}
          {busy && streamText && (
            <div className={`${cardCls} p-4`}>
              <p className="mb-1 break-words text-[11px] font-bold uppercase leading-snug tracking-widest text-neutral-600 dark:text-neutral-400">
                CalangoGPT escrevendo (streaming do provedor)…
              </p>
              <CaliMarkdown text={streamText} />
            </div>
          )}
          {busy && !streamText && (
            <p className="break-words text-sm text-neutral-600 dark:text-neutral-400">CalangoGPT consultando as ferramentas permitidas…</p>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Prévia de escrita */}
        {preview && (
          <section className="mt-4 rounded-xl border-2 border-calango bg-calango/10 p-4" role="alertdialog" aria-label="Prévia da ação">
            <h3 className="break-words font-display text-xl font-bold uppercase leading-tight tracking-wide">
              Prévia — {preview.label}
            </h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed">
              {preview.summaryLines.map((line) => <li key={line} className="break-words">{line}</li>)}
            </ul>
            <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Confirmação vinculada a esta ação exata (hash {preview.hash}),
              válida por {CALI_LIMITS.previewTtlMinutes} min, com idempotência e auditoria.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} disabled={busy}
                onClick={() => void confirmPreview()}>
                Confirmar e executar
              </button>
              <button type="button" className={btnGhost} onClick={() => void cancelPreview()}>
                Recusar
              </button>
            </div>
          </section>
        )}

        {/* Ação estruturada */}
        {can(currentUser, 'ai.execute_actions') && (
          <details className={`${cardCls} mt-4 p-4`}>
            <summary className="cursor-pointer font-display text-lg font-bold uppercase tracking-wide">
              <Wand2 size={16} className="mr-1 inline" /> Pedir uma ação (com prévia)
            </summary>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <label className="block">
                <span className={labelCls}>Ação</span>
                <select value={actionTool} aria-label="Ação do CalangoGPT"
                  onChange={(e) => setActionTool(e.target.value)} className={inputCls}>
                  <option value="">Escolher…</option>
                  {WRITE_TOOLS.filter((t) => can(currentUser, t.permission)).map((t) => (
                    <option key={t.name} value={t.name}>{t.label} — {t.description}</option>
                  ))}
                </select>
              </label>
              {actionTool === 'atualizar_atividade' ? (
                <>
                  <label className="block">
                    <span className={labelCls}>Atividade</span>
                    <select className={inputCls} aria-label="Atividade"
                      onChange={(e) => setActionForm((f) => ({ ...f, task_id: e.target.value }))}>
                      <option value="">Escolher…</option>
                      {data.tasks.filter((t) => t.status !== 'concluido').slice(0, 60)
                        .map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className={labelCls}>Novo status</span>
                    <select className={inputCls} aria-label="Novo status"
                      onChange={(e) => setActionForm((f) => ({ ...f, status: e.target.value }))}>
                      <option value="">Manter</option>
                      <option value="a_fazer">A fazer</option>
                      <option value="em_andamento">Em andamento</option>
                      <option value="em_revisao">Em revisão</option>
                      <option value="bloqueado">Bloqueado</option>
                      <option value="concluido">Concluído</option>
                    </select>
                  </label>
                </>
              ) : actionTool === 'sugerir_relacao_mapa' ? (
                <>
                  <label className="block">
                    <span className={labelCls}>De (atividade)</span>
                    <select className={inputCls} aria-label="Entidade de origem"
                      onChange={(e) => setActionForm((f) => ({
                        ...f, source_type: 'tarefa', source_id: e.target.value,
                      }))}>
                      <option value="">Escolher…</option>
                      {data.tasks.slice(0, 60).map((t) => (
                        <option key={t.id} value={t.id}>{t.title}</option>))}
                    </select>
                  </label>
                  <label className="block">
                    <span className={labelCls}>Para (projeto)</span>
                    <select className={inputCls} aria-label="Entidade de destino"
                      onChange={(e) => setActionForm((f) => ({
                        ...f, target_type: 'projeto', target_id: e.target.value,
                        relation_type: 'RELACIONADO_A',
                      }))}>
                      <option value="">Escolher…</option>
                      {data.projects.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>))}
                    </select>
                  </label>
                </>
              ) : (
                <>
                  <label className="block">
                    <span className={labelCls}>Título</span>
                    <input className={inputCls} value={String(actionForm.title ?? '')}
                      onChange={(e) => setActionForm((f) => ({ ...f, title: e.target.value }))} />
                  </label>
                  <label className="block">
                    <span className={labelCls}>Subsistema</span>
                    <select className={inputCls} aria-label="Subsistema da ação"
                      onChange={(e) => setActionForm((f) => ({
                        ...f, subsystem_id: e.target.value || null,
                      }))}>
                      <option value="">Geral</option>
                      {data.subsystems.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>))}
                    </select>
                  </label>
                  <label className="block md:col-span-2">
                    <span className={labelCls}>Descrição</span>
                    <textarea className={inputCls} rows={3}
                      value={String(actionForm.description ?? '')}
                      onChange={(e) => setActionForm((f) => ({
                        ...f, description: e.target.value, body: e.target.value,
                      }))} />
                  </label>
                  {actionTool === 'solicitar_compra' && (
                    <label className="block">
                      <span className={labelCls}>Valor estimado (R$)</span>
                      <input type="number" min="0" step="0.01" className={inputCls}
                        onChange={(e) => setActionForm((f) => ({
                          ...f, estimated_value: Number(e.target.value),
                        }))} />
                    </label>
                  )}
                  {(actionTool === 'criar_atividade' || actionTool === 'criar_evento') && (
                    <label className="block">
                      <span className={labelCls}>{actionTool === 'criar_evento' ? 'Quando' : 'Prazo'}</span>
                      <input type="datetime-local" className={inputCls}
                        onChange={(e) => setActionForm((f) => ({
                          ...f,
                          ...(actionTool === 'criar_evento'
                            ? { starts_at: new Date(e.target.value).toISOString() }
                            : { due_at: new Date(e.target.value).toISOString() }),
                        }))} />
                    </label>
                  )}
                </>
              )}
            </div>
            <button type="button" className={`${btnPrimary} mt-3`} disabled={!actionTool}
              onClick={async () => {
                const convId = await ensureConversation(
                  WRITE_TOOLS.find((t) => t.name === actionTool)?.label ?? 'Ação CalangoGPT');
                await openPreview(actionTool, actionForm, convId ?? undefined);
              }}>
              Gerar prévia
            </button>
            <p className="mt-2 text-xs text-neutral-500">
              O CalangoGPT nunca altera cargo, privilégio, credencial, segurança ou pagamento.
            </p>
          </details>
        )}

        {/* Sugerir memória */}
        <details className={`${cardCls} mt-4 p-4`}>
          <summary className="cursor-pointer font-display text-lg font-bold uppercase tracking-wide">
            Sugerir memória (aprovação humana)
          </summary>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input value={memorySuggestion} className={inputCls}
              placeholder="Ex.: mutirão de oficina é aos sábados de manhã"
              aria-label="Texto da memória sugerida"
              onChange={(e) => setMemorySuggestion(e.target.value)} />
            <button type="button" className={btnGhost}
              onClick={async () => {
                const error = validateMemoryProposal(memorySuggestion, 'individual');
                if (error) { toast(error, 'erro'); return; }
                const ok = await addRecord('ai_memories', {
                  scope: 'individual', content: memorySuggestion.trim(),
                  status: 'pendente', origin: 'sugestão na conversa',
                  owner_id: currentUser?.id ?? null,
                  proposed_by: currentUser?.id ?? null,
                });
                if (ok) {
                  setMemorySuggestion('');
                  toast('Memória sugerida: aprove na aba Memória para valer.');
                }
              }}>
              Sugerir
            </button>
          </div>
          <p className="mt-2 text-xs text-neutral-500">
            Nada vira memória permanente sozinho; dado sensível nunca entra.
          </p>
        </details>

        {/* Campo de pergunta */}
        <div className={`${cardCls} sticky bottom-20 mt-4 p-3 lg:bottom-4`}>
          {attachment && (
            <p className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              <Paperclip size={14} aria-hidden className="shrink-0" />
              <span className="min-w-0 break-all">{attachment.name} ({attachment.text.length} caracteres, tratado como dado)</span>
              <button type="button" aria-label="Remover anexo" className="grid h-8 w-8 shrink-0 place-items-center" onClick={() => setAttachment(null)}>
                <X size={14} aria-hidden />
              </button>
            </p>
          )}
          <div className="flex items-end gap-2">
            <label className={`${btnGhost} cursor-pointer`} title="Anexar texto (.txt/.md/.csv)">
              <Paperclip size={16} />
              <input type="file" accept=".txt,.md,.markdown,.csv" className="hidden"
                aria-label="Anexar arquivo de texto"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const text = await file.text();
                  const error = validateAttachment(file.name, text);
                  if (error) { toast(error, 'erro'); return; }
                  setAttachment({ name: file.name, text });
                }} />
            </label>
            <textarea
              value={question}
              rows={2}
              maxLength={CALI_LIMITS.maxQuestionChars}
              placeholder="Pergunte ao CalangoGPT… (ex.: o que está bloqueado?)"
              aria-label="Pergunta para o CalangoGPT"
              className={`${inputCls} resize-none`}
              onChange={(e) => {
                setQuestion(e.target.value);
                setMascot(e.target.value ? 'listening' : 'idle');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void ask(question);
                }
              }}
            />
            {busy ? (
              <button type="button" className={btnGhost} aria-label="Interromper resposta"
                onClick={() => abortRef.current?.abort()}>
                <Square size={16} /> Parar
              </button>
            ) : (
              <button type="button" className={btnPrimary} disabled={!question.trim()}
                onClick={() => void ask(question)}>
                <Send size={16} /> Perguntar
              </button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-neutral-500">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={useExternal}
                onChange={(e) => setUseExternal(e.target.checked)} />
              <Globe size={13} /> Pesquisa externa
              {(!settings?.external_search_enabled || !status?.externalSearchConfigured)
                && ' (indisponível: desligada/sem configuração)'}
            </label>
            {lastUserQuestion && !busy && (
              <button type="button" className="inline-flex items-center gap-1 hover:text-yellow-800 dark:hover:text-calango"
                onClick={() => void ask(lastUserQuestion)}>
                <RefreshCw size={13} /> Regenerar última resposta
              </button>
            )}
            {conversationId && (
              <button type="button" className="inline-flex items-center gap-1 hover:text-yellow-800 dark:hover:text-calango"
                onClick={exportConversation}>
                <Download size={13} /> Exportar conversa (Markdown)
              </button>
            )}
            <span className="break-words">
              Anexo até {CALI_LIMITS.maxAttachmentChars} caracteres ·{' '}
              {status?.mode === 'provedor' && useProvider
                ? 'próxima resposta: provedor'
                : 'próxima resposta: modo local'}
            </span>
          </div>
        </div>
      </section>

      <Modal open={Boolean(renameTarget)} onClose={() => setRenameTarget(null)}
        title="Renomear conversa">
        <label className="block">
          <span className={labelCls}>Título</span>
          <input value={renameTitle} className={inputCls} autoFocus
            onChange={(e) => setRenameTitle(e.target.value)} />
        </label>
        <div className="mt-4 flex gap-2">
          <button type="button" className={btnPrimary}
            onClick={async () => {
              if (renameTarget && renameTitle.trim()) {
                await updateRecord('ai_conversations', renameTarget.id, {
                  title: renameTitle.trim(),
                });
              }
              setRenameTarget(null);
            }}>
            Salvar
          </button>
          <button type="button" className={btnGhost} onClick={() => setRenameTarget(null)}>
            Cancelar
          </button>
        </div>
      </Modal>
    </div>
  );
}

function MessageBubble({
  message, onFeedback,
}: {
  message: AiMessage;
  onFeedback: (feedback: 'util' | 'nao_util') => void;
}) {
  const isUser = message.role === 'user';
  const citations = parseJson<AiCitation[]>(message.citations, []);
  const cards = parseJson<AiCard[]>(message.cards, []);
  const tools = parseJson<string[]>(message.tools_used, []);
  return (
    <article className={`${cardCls} min-w-0 p-4 ${isUser ? 'border-calango/40 bg-calango/5' : ''}`}>
      <header className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase leading-snug tracking-widest text-neutral-600 dark:text-neutral-400">
        <span>{isUser ? 'Você' : 'CalangoGPT'}</span>
        {!isUser && (
          <span className={message.mode === 'provedor'
            ? 'text-emerald-600 dark:text-emerald-300' : 'text-yellow-800 dark:text-calango'}>
            {message.mode === 'provedor'
              ? `provedor ${message.provider ?? '(nome não registrado)'}`
                + `${message.model ? ` · ${message.model}` : ''}`
              : 'modo local · sem provedor · custo zero'}
          </span>
        )}
        {tools.length > 0 && <span className="min-w-0 break-all">ferramentas: {tools.join(', ')}</span>}
      </header>
      <CaliMarkdown text={message.content} citations={citations} />
      {!isUser && <CaliCards cards={cards} />}
      {!isUser && <CaliCitations citations={citations} />}
      {!isUser && (
        <footer className="mt-3 flex flex-wrap gap-1.5">
          <button type="button" className={btnGhost} aria-label="Copiar resposta"
            onClick={() => void navigator.clipboard?.writeText(message.content)}>
            <Copy size={14} /> Copiar
          </button>
          <button type="button" className={btnGhost} aria-label="Resposta útil"
            aria-pressed={message.feedback === 'util'}
            onClick={() => onFeedback('util')}>
            <ThumbsUp size={14} />
          </button>
          <button type="button" className={btnGhost} aria-label="Resposta não útil"
            aria-pressed={message.feedback === 'nao_util'}
            onClick={() => onFeedback('nao_util')}>
            <ThumbsDown size={14} />
          </button>
        </footer>
      )}
    </article>
  );
}
