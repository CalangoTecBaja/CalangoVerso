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
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CALI_LIMITS, CALI_OPEN_EVENT, CALI_READY_QUESTION_KEY,
  EXTERNAL_PROCESSING_NOTICE, SPECIALTIES,
  WRITE_PAYLOAD_FIELDS, WRITE_TOOLS, answerLocal, buildWritePreview,
  caliActor, checkDailyLimit, checkRateLimit, describeWrite,
  detectWriteIntent, externalSearchGate,
  findIdempotentResult, parseContext, parseReadyQuestion,
  resolveContextRefs, sanitizeExternalQuery,
  suggestionsFor, validateAttachment, validateConfirmation,
  validateMemoryProposal,
  type CaliContextKind, type CaliContextRef, type WritePayload,
  type WritePreview,
} from '@/lib/cali';
import {
  confirmadaIndeterminadaMessage, confirmadaState, resultTargetId,
} from '@/lib/escritas-seguras';
import { fmtDateTime } from '@/lib/format';
import { displayName } from '@/lib/members';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import {
  TASK_STATUS_LABELS,
  type AiCard, type AiCitation, type AiConversation, type AiMessage,
  type AiMemoryScope, type AiSpecialty,
} from '@/lib/types';
import { btnGhost, btnPrimary, cardCls, ConfirmDeleteModal, inputCls, labelCls, Modal } from '../ui';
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
    data, currentUser, mode, loading, addRecord, addRecordReturning,
    updateRecord, removeRecord, toast, refresh,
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
  const [confirmDeleteConversation, setConfirmDeleteConversation] =
    useState<AiConversation | null>(null);
  const [reconcilingRunId, setReconcilingRunId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [memorySuggestion, setMemorySuggestion] = useState('');
  const [memoryScope, setMemoryScope] = useState<AiMemoryScope>('individual');
  const [readyNotice, setReadyNotice] = useState<string | null>(null);
  const [actionOpen, setActionOpen] = useState(false);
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

  // Prévias presas em "confirmada" (claim sem fechamento): listadas
  // para reconciliação segura. Conferir nunca reexecuta: o servidor
  // procura a evidência da execução ou declara indeterminado.
  const stuckRuns = useMemo(() => data.ai_action_runs
    .filter((r) => r.owner_id === currentUser?.id && r.status === 'confirmada')
    .sort((a, b) => String(b.updated_at ?? b.created_at)
      .localeCompare(String(a.updated_at ?? a.created_at))),
  [data.ai_action_runs, currentUser]);

  const messages = useMemo(() => data.ai_messages
    .filter((m) => m.conversation_id === conversationId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at)),
  [data.ai_messages, conversationId]);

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

  async function ensureConversation(
    title: string,
    spec: AiSpecialty = specialty,
    refs: CaliContextRef[] = contextRefs,
  ): Promise<string | null> {
    if (conversationId) return conversationId;
    const id = await addRecordReturning('ai_conversations', {
      owner_id: currentUser?.id ?? null,
      title: title.slice(0, 80) || 'Conversa com o CalangoGPT',
      specialty: spec, context: JSON.stringify(refs),
      is_archived: false, is_favorite: false,
    });
    if (id) setConversationId(id);
    return id;
  }

  // Uso/auditoria NÃO são gravados pelo cliente: as rotas /api/cali/*
  // gravam no servidor com provedor/modelo/tokens reais (ou null).

  async function ask(
    rawQuestion: string,
    overrides?: { specialty?: AiSpecialty; refs?: CaliContextRef[] },
  ) {
    const askSpecialty = overrides?.specialty ?? specialty;
    const askRefs = overrides?.refs ?? contextRefs;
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
    // Limite diário é só do provedor: modo local não consome e nunca
    // é bloqueado por ele.
    if (status?.mode === 'provedor' && useProvider) {
      const daily = checkDailyLimit(sentToday, dailyLimit);
      if (!daily.ok) { toast(daily.message!, 'erro'); setMascot('warning'); return; }
    }
    rateRef.current.push(Date.now());

    const convId = await ensureConversation(text, askSpecialty, askRefs);
    if (!convId) { toast('Erro ao abrir a conversa.', 'erro'); return; }
    await addRecord('ai_messages', {
      conversation_id: convId, owner_id: currentUser?.id ?? null,
      role: 'user', content: text, specialty: askSpecialty,
    });
    setQuestion('');
    setBusy(true);
    setStreamText('');

    // Escrita detectada na frase: vira PRÉVIA, nunca execução direta.
    const writeIntent = detectWriteIntent(text);
    if (writeIntent && can(currentUser, 'ai.execute_actions')) {
      setMascot('analyzing');
      if (writeIntent.tool === 'criar_evento'
        || writeIntent.tool === 'solicitar_compra') {
        // Falta campo obrigatório (data do evento, valor da compra):
        // abre o formulário preenchido e declara. Nada nasce com data
        // de hoje nem valor presumido.
        setActionTool(writeIntent.tool);
        setActionForm({ title: writeIntent.title });
        setActionOpen(true);
        const missingField = writeIntent.tool === 'criar_evento'
          ? 'a data e a hora do evento. Sem data, nenhum evento é criado'
          : 'o valor estimado da solicitação';
        await addRecord('ai_messages', {
          conversation_id: convId, owner_id: currentUser?.id ?? null,
          role: 'assistant', mode: 'local', specialty: askSpecialty,
          content: `Para gerar a prévia de "${writeIntent.title}", `
            + `informe ${missingField} no formulário "Pedir ação" abaixo `
            + 'e toque em Gerar prévia. Nada foi gravado ainda.',
          tools_used: JSON.stringify([writeIntent.tool]),
        });
        setBusy(false);
        return;
      }
      await openPreview(writeIntent.tool, { title: writeIntent.title }, convId);
      setBusy(false);
      return;
    }

    setMascot('thinking');
    const local = answerLocal(
      data, actor, text, askSpecialty, askRefs, attachment?.text);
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
    // Modo local com sessão real: resposta montada no servidor com a
    // RLS de quem pergunta, memórias aprovadas citadas e uso/auditoria
    // gravados pelo servidor. Demo segue local no cliente, declarado.
    if (!willUseProvider && mode === 'supabase' && !useExternal) {
      try {
        const res = await fetch('/api/cali/chat', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            mode: 'local', conversationId: convId, question: text,
            specialty: askSpecialty, contextRefs: askRefs,
            ...(attachment?.text ? { attachmentText: attachment.text } : {}),
          }),
        });
        const json = await res.json().catch(() => ({})) as {
          markdown?: string; citations?: AiCitation[]; cards?: AiCard[];
          toolsUsed?: string[]; usageRecorded?: boolean; error?: string;
        };
        if (res.ok && json.markdown) {
          answerText = json.markdown;
          citations.length = 0;
          citations.push(...(json.citations ?? []));
          cards.length = 0;
          cards.push(...(json.cards ?? []));
          local.toolsUsed = json.toolsUsed ?? local.toolsUsed;
          if (json.usageRecorded === false) {
            answerText += '\n\n> Uso desta consulta não foi gravado: '
              + 'registro no servidor não configurado.';
          }
        }
      } catch { /* mantém a resposta local do cliente, sem fingir registro */ }
    }
    let externalForProvider = false;
    if (useExternal) {
      setMascot('searching');
      const gate = externalSearchGate({
        actor,
        settingsEnabled: Boolean(settings?.external_search_enabled),
        serverConfigured: Boolean(status?.externalSearchConfigured),
      });
      if (!gate.ok) {
        answerText += `\n\n> Sem pesquisa externa: ${gate.message}`;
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
          if (!res.ok) throw new Error(json.error ?? 'busca falhou');
          answerText += '\n\n### Fontes externas\n'
            + (json.results ?? []).map((r) => `- [${r.title}](${r.url}): ${r.snippet}`).join('\n');
          citations.push(...(json.results ?? []).map((r) => ({
            kind: 'externo' as const, label: r.title, href: r.url,
          })));
        } catch (err) {
          answerText += `\n\n> Busca externa falhou: ${err instanceof Error ? err.message : 'erro'}`;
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
            specialty: askSpecialty,
            contextRefs: askRefs,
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
            answerText += '\n\n> Fontes do servidor não vieram; '
              + 'citações abaixo são das ferramentas locais.';
          }
          if (res.headers.get('x-cali-internal-context') === 'nao-incluido') {
            answerText += '\n\n> Contexto interno não incluído '
              + '(sem ai.use_internal_tools ou demo sem sessão): '
              + 'o provedor não consultou registros internos.';
          }
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          answerText = streamText || 'Resposta interrompida por você.';
          setMascot('warning');
        } else {
          answerText = `${local.markdown}\n\n> Provedor indisponível `
            + `(${err instanceof Error ? err.message : 'erro'}): resposta local.`;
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

  // Contexto vindo da URL (botão Perguntar): só kind + id valem. O
  // rótulo é resolvido contra o registro real quando os dados carregam;
  // texto livre de quem chamou nunca vira autoridade nem exibição.
  const resolvedInitialContext = useRef(false);
  useEffect(() => {
    if (loading || resolvedInitialContext.current) return;
    resolvedInitialContext.current = true;
    if (initialContext) {
      setContextRefs(resolveContextRefs(
        data, actor, parseContext(initialContext)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // Pergunta pronta da dica do mascote (contrato em lib/cali.ts):
  // sessionStorage 'calango:pergunta-pronta' + evento
  // 'calango:abrir-cali'. Consome uma vez, preenche o campo e só envia
  // com autoSend explícito no pacote; sem isso, o envio é o clique em
  // Perguntar, declarado no aviso.
  const consumeReadyQuestion = () => {
    let raw: string | null = null;
    try {
      raw = window.sessionStorage.getItem(CALI_READY_QUESTION_KEY);
      if (raw) window.sessionStorage.removeItem(CALI_READY_QUESTION_KEY);
    } catch { raw = null; }
    const ready = parseReadyQuestion(raw);
    if (!ready) return;
    const refs = ready.contextRefs
      ? resolveContextRefs(data, actor, ready.contextRefs)
      : undefined;
    if (refs) setContextRefs(refs);
    if (ready.specialty) setSpecialty(ready.specialty);
    if (ready.autoSend) {
      setReadyNotice('Pergunta da dica enviada ao clicar nela, '
        + 'como o botão da dica declarava.');
      void ask(ready.question, { specialty: ready.specialty, refs });
    } else {
      setQuestion(ready.question);
      setReadyNotice('Pergunta pronta da dica preenchida abaixo. '
        + 'Confira e toque em Perguntar para enviar: nada foi enviado ainda.');
    }
  };
  const consumeReadyRef = useRef(consumeReadyQuestion);
  consumeReadyRef.current = consumeReadyQuestion;
  const consumedReadyOnMount = useRef(false);
  useEffect(() => {
    if (loading || consumedReadyOnMount.current) return;
    consumedReadyOnMount.current = true;
    consumeReadyRef.current();
  }, [loading]);
  useEffect(() => {
    const onOpen = () => consumeReadyRef.current();
    window.addEventListener(CALI_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(CALI_OPEN_EVENT, onOpen);
  }, []);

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
    if (!runId) {
      // Prévia que não gravou não é confirmável: sem botão morto de
      // confirmar, sem estado de prévia aberta e nada executado.
      setPreview(null);
      setPreviewRunId(null);
      toast('A prévia não foi gravada, então não pode ser confirmada. '
        + 'Nada foi executado. Gere a prévia de novo.', 'erro');
      setMascot('error');
      return;
    }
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
          indeterminate?: boolean; closePending?: boolean;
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
                ? `Já executada, sem duplicar: ${summary} [Abrir registro](${href})`
                : `✅ ${summary} [Abrir registro](${href})`,
              tools_used: JSON.stringify([preview.tool]),
            });
          }
          toast(json.closePending
            ? `${summary} O fechamento da prévia ficou pendente e será `
              + 'reconciliado na lista de confirmações, sem duplicar.'
            : json.alreadyExecuted
              ? 'Já executada, sem duplicar.'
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
        toast('Já executada, sem duplicar.');
        return;
      }
      const error = validateConfirmation({
        tool: preview.tool, payload: JSON.stringify(preview.payload),
        confirmation_hash: preview.hash, status: 'previa',
        expires_at: preview.expiresAt,
      }, actor);
      if (error) { toast(error, 'erro'); setMascot('error'); return; }
      const descriptor = describeWrite(preview.tool, preview.payload, actor);
      const targetId = descriptor.kind === 'add'
        ? await addRecordReturning(descriptor.collection, descriptor.record ?? {})
        : (await updateRecord(
          descriptor.collection, descriptor.id!, descriptor.patch ?? {})
          ? descriptor.id ?? null : null);
      const ok = targetId !== null;
      const closed = await updateRecord('ai_action_runs', previewRunId, {
        status: ok ? 'executada' : 'falhou',
        result: JSON.stringify({
          summary: descriptor.summary, href: descriptor.href, ok, targetId,
        }),
      });
      if (ok && !closed) {
        toast('A ação gravou, mas o fechamento da prévia não. Ela fica '
          + 'na lista de confirmações para reconciliar, sem duplicar.',
        'erro');
      }
      if (conversationId) {
        await addRecord('ai_messages', {
          conversation_id: conversationId, owner_id: currentUser?.id ?? null,
          role: 'assistant', mode: 'local', specialty,
          content: ok
            ? `✅ ${descriptor.summary} [Abrir registro](${descriptor.href})`
            : `Não executado: ${descriptor.summary} Tente pelo módulo.`,
          tools_used: JSON.stringify([preview.tool]),
        });
      }
      if (closed) {
        toast(ok ? descriptor.summary : 'A ação não foi gravada.',
          ok ? 'ok' : 'erro');
      }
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
      const ok = await updateRecord(
        'ai_action_runs', previewRunId, { status: 'recusada' });
      if (!ok) return; // erro já declarado; prévia segue aberta
    }
    setPreview(null);
    setPreviewRunId(null);
    setMascot('idle');
  }

  /** Reconcilia prévia presa em "confirmada" sem reexecutar. No
   *  Supabase quem decide é a rota de confirmação (mesma allowlist,
   *  hash e permissão): evidência única fecha como executada, sem
   *  evidência declara indeterminado com caminho manual. No demo, a
   *  evidência é o targetId gravado no resultado. */
  async function reconcileStuckRun(runId: string) {
    const run = data.ai_action_runs.find((r) => r.id === runId);
    if (!run || reconcilingRunId) return;
    setReconcilingRunId(runId);
    try {
      if (mode === 'supabase') {
        const res = await fetch('/api/cali/actions/confirm', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ runId }),
        });
        const json = await res.json().catch(() => ({})) as {
          ok?: boolean; summary?: string; error?: string;
          result?: { summary?: string } | null;
        };
        if (res.ok && json.ok) {
          toast(json.summary ?? json.result?.summary
            ?? 'Confirmação reconciliada, sem duplicar.');
        } else {
          toast(json.error ?? 'Estado indeterminado: confira o registro '
            + 'no módulo antes de qualquer nova ação.', 'erro');
        }
        void refresh();
        return;
      }
      const targetId = resultTargetId(run.result);
      const descriptor = (() => {
        try {
          return describeWrite(
            run.tool, JSON.parse(run.payload) as WritePayload, actor);
        } catch { return null; }
      })();
      const found = Boolean(targetId && descriptor
        && (data[descriptor.collection] as { id: string }[])
          .some((row) => row.id === targetId));
      if (found && descriptor) {
        const closed = await updateRecord('ai_action_runs', runId, {
          status: 'executada',
        });
        toast(closed
          ? 'Confirmação reconciliada, sem duplicar.'
          : 'Evidência encontrada, mas o fechamento não gravou.',
        closed ? 'ok' : 'erro');
      } else {
        toast(confirmadaIndeterminadaMessage(descriptor?.href ?? '/cali'),
          'erro');
      }
    } catch {
      toast('Falha ao conferir o estado da prévia. Nada foi reexecutado.',
        'erro');
    } finally {
      setReconcilingRunId(null);
    }
  }

  function contextOptions(kind: CaliContextKind): { id: string; label: string }[] {
    // Só registro que a pessoa pode abrir vira referência de contexto.
    switch (kind) {
      case 'subsistema': return can(currentUser, 'subsystems.view')
        ? data.subsystems.map((s) => ({ id: s.id, label: s.name })) : [];
      case 'projeto': return can(currentUser, 'projects.view')
        ? data.projects.map((p) => ({ id: p.id, label: p.name })) : [];
      case 'prototipo': return can(currentUser, 'prototypes.view')
        ? data.prototypes.map((p) => ({ id: p.id, label: p.name })) : [];
      case 'temporada': return data.seasons.map((s) => ({ id: s.id, label: s.name }));
      case 'competicao': return can(currentUser, 'competitions.view')
        ? data.competitions.map((c) => ({ id: c.id, label: c.name })) : [];
      case 'documento': return can(currentUser, 'engineering.view')
        ? data.documents.map((d) => ({ id: d.id, label: d.title })) : [];
      case 'atividade': return can(currentUser, 'projects.view')
        ? data.tasks.slice(0, 60).map((t) => ({ id: t.id, label: t.title })) : [];
      default: return [];
    }
  }

  const [contextKind, setContextKind] = useState<CaliContextKind>('geral');
  const [contextEntity, setContextEntity] = useState('');

  function addContext() {
    if (contextRefs.length >= CALI_LIMITS.maxContextRefs) {
      toast(`Máximo de ${CALI_LIMITS.maxContextRefs} contextos.`, 'erro');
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
        ? `\n\nFontes:\n${cites.map((c, i) =>
          `${i + 1}. ${c.label}${c.href ? `: ${c.href}` : ''}`).join('\n')}`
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
                  onClick={() => setConfirmDeleteConversation(c)}>
                  <Trash2 size={13} />
                </button>
              </span>
            </li>
          ))}
          {!myConversations.length && (
            <li>
              <CompactEmpty
                title={historyQuery ? 'Nenhuma conversa nesta busca' : 'Nenhuma conversa ainda'}
              />
            </li>
          )}
        </ul>
        {stuckRuns.length > 0 && (
          <div className="mt-4 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3">
            <h3 className="break-words text-sm font-bold">
              Confirmações aguardando fechamento
            </h3>
            <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
              Prévia confirmada sem fechamento gravado. Conferir o
              estado nunca reexecuta a ação: ou a evidência fecha a
              prévia, ou o estado é declarado indeterminado com o
              caminho manual.
            </p>
            <ul className="mt-2 space-y-2">
              {stuckRuns.map((run) => {
                const label = WRITE_TOOLS.find(
                  (t) => t.name === run.tool)?.label ?? run.tool;
                const antiga = confirmadaState(
                  run.updated_at ?? run.created_at) === 'antiga';
                return (
                  <li key={run.id} className="break-words text-xs leading-relaxed">
                    <span className="font-semibold">{label}</span>
                    {' · confirmada em '}
                    {fmtDateTime(run.updated_at ?? run.created_at)}
                    {antiga ? ' · fechamento perdido' : ' · em andamento'}
                    <button type="button" className={`${btnGhost} mt-1`}
                      disabled={reconcilingRunId !== null}
                      onClick={() => void reconcileStuckRun(run.id)}>
                      {reconcilingRunId === run.id
                        ? 'Conferindo…'
                        : 'Conferir estado sem reexecutar'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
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
              <p className="mt-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                Olá{currentUser ? `, ${displayName(currentUser)}` : ''}.
                Só respondo com o que você pode abrir{mode === 'demo' ? ', nos dados [DEMO]' : ''}.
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
                    Usar provedor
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
          {status == null ? (
            <p className="mt-3 break-words text-xs text-neutral-600 dark:text-neutral-400">
              Verificando modo no servidor…
            </p>
          ) : status.mode === 'provedor' ? (
            <p className="mt-3 break-words text-xs text-neutral-600 dark:text-neutral-400">
              {useProvider
                ? 'Se o provedor falhar, a resposta local vem identificada.'
                : 'Modo local por sua escolha: nenhum dado sai.'}
            </p>
          ) : null}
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
                Sugestões
              </p>
              {suggestions.length === 0 ? (
                <CompactEmpty title="Sem sugestões para o seu cargo" />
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
                  <option key={s.slug} value={s.slug}>
                    {s.label.replace('CalangoGPT ', '')}
                  </option>
                ))}
              </select>
              <span className="mt-1 block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                {SPECIALTIES.find((s) => s.slug === specialty)?.description}{' '}
                Fontes: {SPECIALTIES.find((s) => s.slug === specialty)?.sources.join(', ')}.
                Não amplia seu acesso.
              </span>
            </label>
            <div>
              <span className={labelCls} title="Referências autorizadas">Contexto</span>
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
                Escrevendo…
              </p>
              <CaliMarkdown text={streamText} />
            </div>
          )}
          {busy && !streamText && (
            <p className="break-words text-sm text-neutral-600 dark:text-neutral-400">Consultando…</p>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Prévia de escrita */}
        {preview && (
          <section className="mt-4 rounded-xl border-2 border-calango bg-calango/10 p-4" role="alertdialog" aria-label="Prévia da ação">
            <h3 className="break-words font-display text-xl font-bold uppercase leading-tight tracking-wide">
              Prévia: {preview.label}
            </h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed">
              {preview.summaryLines.map((line) => <li key={line} className="break-words">{line}</li>)}
            </ul>
            <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Válida por {CALI_LIMITS.previewTtlMinutes} min. Confirmar
              executa exatamente esta ação, com auditoria e sem duplicar.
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
          <details className={`${cardCls} mt-4 p-4`} open={actionOpen}
            onToggle={(e) => setActionOpen(
              (e.target as HTMLDetailsElement).open)}>
            <summary className="cursor-pointer font-display text-lg font-bold uppercase tracking-wide">
              <Wand2 size={16} className="mr-1 inline" /> Pedir ação (com prévia)
            </summary>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <label className="block">
                <span className={labelCls}>Ação</span>
                <select value={actionTool} aria-label="Ação do CalangoGPT"
                  onChange={(e) => setActionTool(e.target.value)} className={inputCls}>
                  <option value="">Escolher…</option>
                  {WRITE_TOOLS.filter((t) => can(currentUser, t.permission)).map((t) => (
                    <option key={t.name} value={t.name} title={t.description}>{t.label}</option>
                  ))}
                </select>
              </label>
              {actionTool === 'atualizar_atividade' ? (
                <>
                  <label className="block">
                    <span className={labelCls}>Atividade</span>
                    <select className={inputCls} aria-label="Atividade"
                      value={String(actionForm.task_id ?? '')}
                      onChange={(e) => setActionForm((f) => ({ ...f, task_id: e.target.value }))}>
                      <option value="">Escolher…</option>
                      {data.tasks.slice(0, 60)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title} ({TASK_STATUS_LABELS[t.status]})
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className={labelCls}>Novo status</span>
                    <select className={inputCls} aria-label="Novo status"
                      onChange={(e) => setActionForm((f) => ({ ...f, status: e.target.value }))}>
                      <option value="">Manter</option>
                      <option value="backlog">Backlog</option>
                      <option value="a_fazer">A fazer</option>
                      <option value="em_andamento">Em andamento</option>
                      <option value="em_revisao">Em revisão</option>
                      <option value="bloqueado">Bloqueado</option>
                      <option value="concluido">Concluído</option>
                    </select>
                    <span className="mt-1 block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                      Concluir com predecessora aberta é recusado na
                      prévia. Reabrir limpa a conclusão anterior.
                    </span>
                  </label>
                  <label className="block">
                    <span className={labelCls}>Nova prioridade</span>
                    <select className={inputCls} aria-label="Nova prioridade"
                      onChange={(e) => setActionForm((f) => ({ ...f, priority: e.target.value }))}>
                      <option value="">Manter</option>
                      <option value="baixa">Baixa</option>
                      <option value="media">Média</option>
                      <option value="alta">Alta</option>
                      <option value="critica">Crítica</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className={labelCls}>Novo prazo</span>
                    <input type="datetime-local" className={inputCls}
                      aria-label="Novo prazo"
                      onChange={(e) => setActionForm((f) => ({
                        ...f,
                        due_at: e.target.value
                          ? new Date(e.target.value).toISOString() : undefined,
                      }))} />
                    <label className="mt-1 flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                      <input type="checkbox"
                        checked={actionForm.due_at === null}
                        onChange={(e) => setActionForm((f) => ({
                          ...f, due_at: e.target.checked ? null : undefined,
                        }))} />
                      Remover o prazo
                    </label>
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
                  {['criar_atividade', 'solicitar_compra', 'documento_rascunho']
                    .includes(actionTool) && (
                    <label className="block">
                      <span className={labelCls}>Projeto vinculado</span>
                      <select className={inputCls} aria-label="Projeto vinculado"
                        onChange={(e) => setActionForm((f) => ({
                          ...f, project_id: e.target.value || null,
                        }))}>
                        <option value="">Nenhum</option>
                        {data.projects.map((x) => (
                          <option key={x.id} value={x.id}>{x.name}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {actionTool === 'criar_atividade' && (
                    <label className="block">
                      <span className={labelCls}>Prioridade</span>
                      <select className={inputCls} aria-label="Prioridade"
                        onChange={(e) => setActionForm((f) => ({
                          ...f, priority: e.target.value,
                        }))}>
                        <option value="">Média (padrão declarado na prévia)</option>
                        <option value="baixa">Baixa</option>
                        <option value="media">Média</option>
                        <option value="alta">Alta</option>
                        <option value="critica">Crítica</option>
                      </select>
                    </label>
                  )}
                  {['criar_evento', 'documento_rascunho', 'artigo_base']
                    .includes(actionTool) && (
                    <label className="block">
                      <span className={labelCls}>
                        {actionTool === 'documento_rascunho' ? 'Tipo' : 'Categoria'}
                      </span>
                      <input className={inputCls}
                        value={String(actionForm.category ?? '')}
                        placeholder={actionTool === 'criar_evento'
                          ? 'Reunião (padrão)'
                          : actionTool === 'artigo_base'
                            ? 'Procedimentos (padrão)' : 'Relatório (padrão)'}
                        onChange={(e) => setActionForm((f) => ({
                          ...f, category: e.target.value,
                        }))} />
                    </label>
                  )}
                  {actionTool === 'comunicado_rascunho' && (
                    <label className="block">
                      <span className={labelCls}>Audiência</span>
                      <input className={inputCls}
                        value={String(actionForm.audience ?? '')}
                        placeholder="Toda a equipe (padrão)"
                        onChange={(e) => setActionForm((f) => ({
                          ...f, audience: e.target.value,
                        }))} />
                    </label>
                  )}
                  <label className="block md:col-span-2">
                    <span className={labelCls}>
                      {['comunicado_rascunho', 'artigo_base'].includes(actionTool)
                        ? 'Corpo do texto' : 'Descrição'}
                    </span>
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
                  {(actionTool === 'criar_atividade' || actionTool === 'criar_evento'
                    || actionTool === 'criar_projeto') && (
                    <label className="block">
                      <span className={labelCls}>
                        {actionTool === 'criar_evento'
                          ? 'Data e hora (obrigatória)'
                          : actionTool === 'criar_projeto'
                            ? 'Término previsto' : 'Prazo'}
                      </span>
                      <input type="datetime-local" className={inputCls}
                        aria-label={actionTool === 'criar_evento'
                          ? 'Data e hora do evento' : 'Prazo'}
                        onChange={(e) => setActionForm((f) => ({
                          ...f,
                          ...(actionTool === 'criar_evento'
                            ? {
                              starts_at: e.target.value
                                ? new Date(e.target.value).toISOString()
                                : undefined,
                            }
                            : {
                              due_at: e.target.value
                                ? new Date(e.target.value).toISOString()
                                : undefined,
                            }),
                        }))} />
                      {actionTool === 'criar_evento' && (
                        <span className="mt-1 block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                          Sem data, nenhum evento é criado: ele não nasce
                          hoje automaticamente.
                        </span>
                      )}
                    </label>
                  )}
                  {actionTool === 'criar_atividade' && (
                    <label className="block">
                      <span className={labelCls}>Início</span>
                      <input type="datetime-local" className={inputCls}
                        aria-label="Início da atividade"
                        onChange={(e) => setActionForm((f) => ({
                          ...f,
                          starts_at: e.target.value
                            ? new Date(e.target.value).toISOString()
                            : undefined,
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
              Nunca altera cargo, privilégio, credencial, segurança ou pagamento.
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
            <select value={memoryScope} className={`${inputCls} sm:w-52`}
              aria-label="Escopo da memória sugerida"
              onChange={(e) => setMemoryScope(e.target.value as AiMemoryScope)}>
              <option value="individual">Individual</option>
              <option value="institucional">Institucional (equipe)</option>
            </select>
            <button type="button" className={btnGhost}
              onClick={async () => {
                const error = validateMemoryProposal(memorySuggestion, memoryScope);
                if (error) { toast(error, 'erro'); return; }
                const ok = await addRecord('ai_memories', {
                  scope: memoryScope, content: memorySuggestion.trim(),
                  status: 'pendente', origin: 'sugestão na conversa',
                  owner_id: currentUser?.id ?? null,
                  proposed_by: currentUser?.id ?? null,
                });
                if (ok) {
                  setMemorySuggestion('');
                  toast(memoryScope === 'individual'
                    ? 'Memória individual sugerida, aguardando aprovação de outra pessoa.'
                    : 'Memória sugerida, aguardando aprovação de outra pessoa.');
                }
              }}>
              Sugerir
            </button>
          </div>
          <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Ninguém aprova a própria memória. Individual nasce pendente,
            visível para quem aprova até a decisão, e aprovada entra nas
            suas respostas. Institucional é
            aprovada por Capitania ou Administrador com
            ai.approve_memories. Outros escopos coletivos ficam na aba
            Memória. Dado sensível nunca entra.
          </p>
        </details>

        {/* Campo de pergunta */}
        <div className={`${cardCls} sticky bottom-20 mt-4 p-3 lg:bottom-4`}>
          {readyNotice && (
            <p className="mb-2 flex flex-wrap items-center gap-2 break-words rounded-lg border border-calango/50 bg-calango/10 px-3 py-2 text-xs leading-relaxed"
              role="status">
              <span className="min-w-0 flex-1">{readyNotice}</span>
              <button type="button" aria-label="Fechar aviso da pergunta pronta"
                className="grid h-8 w-8 shrink-0 place-items-center"
                onClick={() => setReadyNotice(null)}>
                <X size={14} aria-hidden />
              </button>
            </p>
          )}
          {attachment && (
            <p className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              <Paperclip size={14} aria-hidden className="shrink-0" />
              <span className="min-w-0 break-all">{attachment.name} ({attachment.text.length} caracteres, como dado)</span>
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
                && ' (indisponível)'}
            </label>
            {lastUserQuestion && !busy && (
              <button type="button" className="inline-flex items-center gap-1 hover:text-yellow-800 dark:hover:text-calango"
                onClick={() => void ask(lastUserQuestion)}>
                <RefreshCw size={13} /> Regenerar
              </button>
            )}
            {conversationId && (
              <button type="button" className="inline-flex items-center gap-1 hover:text-yellow-800 dark:hover:text-calango"
                onClick={exportConversation}>
                <Download size={13} /> Exportar (.md)
              </button>
            )}
            <span className="break-words">
              Anexo até {CALI_LIMITS.maxAttachmentChars} caracteres ·{' '}
              {status?.mode === 'provedor' && useProvider
                ? 'próxima: provedor'
                : 'próxima: local'}
            </span>
          </div>
        </div>
      </section>

      <ConfirmDeleteModal
        open={confirmDeleteConversation !== null}
        title="Excluir conversa?"
        body={confirmDeleteConversation ? (
          <p>
            Exclui a conversa{' '}
            <strong>{confirmDeleteConversation.title}</strong> com todas
            as mensagens dela, de forma definitiva (LGPD). Memórias e
            rascunhos salvos não apagam junto. Não há desfazer.
          </p>
        ) : null}
        onClose={() => setConfirmDeleteConversation(null)}
        onConfirm={async () => {
          if (!confirmDeleteConversation) return false;
          const ok = await removeRecord(
            'ai_conversations', confirmDeleteConversation.id);
          if (ok) {
            if (conversationId === confirmDeleteConversation.id) {
              setConversationId(null);
            }
            toast('Conversa excluída.');
          }
          return ok;
        }}
      />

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
        {isUser && <span>Você</span>}
        {!isUser && (
          <span className={message.mode === 'provedor'
            ? 'text-emerald-600 dark:text-emerald-300' : 'text-yellow-800 dark:text-calango'}>
            {message.mode === 'provedor'
              ? `Provedor ${message.provider ?? '(nome não registrado)'}`
                + `${message.model ? ` · ${message.model}` : ''}`
              : 'Local · custo zero'}
          </span>
        )}
        {tools.length > 0 && <span className="min-w-0 break-all">{tools.join(', ')}</span>}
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
