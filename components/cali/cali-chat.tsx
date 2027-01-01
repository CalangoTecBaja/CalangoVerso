'use client';

// Centro do CalangoGPT (/cali), L2 e L3 (2026-12-31): coluna de
// leitura no padrão das outras IA, abertura com mascote, saudação
// curta e sugestões em linha, pergunta em bolha, resposta em texto
// corrido e campo em pílula com menu de mais e especialidade dentro
// dele. A coluna lateral de conversas e áreas mora em cali-sidebar.
// Anexo de texto, cards/citações, streaming de provedor quando houver
// e modo local identificado quando não houver. Escrita só por prévia,
// confirmação, idempotência, auditoria e resultado real.

import {
  Brain, Copy, Download, Globe, Layers, Paperclip, Plus, RefreshCw,
  Send, SlidersHorizontal, Sparkles, Square, ThumbsDown, ThumbsUp,
  Wand2, X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CALI_LIMITS, CALI_OPEN_EVENT, CALI_READY_QUESTION_KEY,
  EXTERNAL_PROCESSING_NOTICE, LOCAL_PROCESSING_NOTICE, SPECIALTIES,
  WRITE_PAYLOAD_FIELDS, WRITE_TOOLS, answerLocal, buildWritePreview,
  caliActor, caliContinuationSuggestions, caliOpeningGroups,
  caliToolAreaLabels, caliWaitingLabel, checkRateLimit, describeWrite,
  detectWriteIntent, externalSearchGate, isLongCaliAnswer,
  visibleCaliCards,
  findIdempotentResult, parseContext, parseReadyQuestion,
  normalizeText, relationEntityName, RELATION_ENTITY_TYPES,
  resolveContextRefs, sanitizeExternalQuery,
  suggestionsFor, validateAttachment, validateConfirmation,
  validateMemoryProposal,
  type CaliContextKind, type CaliContextRef, type WritePayload,
  type WritePreview,
} from '@/lib/cali';
import {
  caliQuestionError, requestCaliAnswer,
} from '@/lib/cali-client';
import { downloadText } from '@/lib/download';
import { canHierarquia as can } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { visibleMembers } from '@/lib/conta-oculta';
import {
  TASK_STATUS_LABELS,
  type AiCard, type AiCitation, type AiConversation, type AiMessage,
  type AiMemoryScope, type AiSpecialty,
} from '@/lib/types';
import { tabHeader } from '@/lib/nav';
import { useMascotePrefs } from '../mascote-prefs';
import { btnGhost, btnPrimary, cardCls, inputCls, labelCls } from '../ui';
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
  initialContext, initialQuestion, initialSpecialty, selection,
  onActiveConversationChange,
}: {
  initialContext?: string | null;
  initialQuestion?: string | null;
  initialSpecialty?: string | null;
  // Seleção vinda da coluna lateral (cali-sidebar): tick muda a cada
  // clique, conversa nula é Nova conversa.
  selection: { conversation: AiConversation | null; tick: number };
  onActiveConversationChange: (id: string | null) => void;
}) {
  const {
    data, currentUser, mode, loading, addRecord, addRecordReturning,
    updateRecord, removeRecord, toast, refreshCollections,
  } = useHub();
  const { status, refresh: refreshStatus } = useCaliStatus();
  const actor = useMemo(() => caliActor(currentUser), [currentUser]);
  // Movimento reduzido é a preferência das Configurações (G1): a
  // conversa lê e grava a mesma fonte do launcher, por usuário.
  const { prefs: assistentePrefs, updatePrefs: updateAssistentePrefs } =
    useMascotePrefs(currentUser?.id);
  const reducedMotion = assistentePrefs.reducedMotion;

  // Especialidade da URL fora do catálogo cai para Automático
  // declarado, nunca seletor sem opção nem descrição vazia (G1).
  const validSpecialty = (value: string | null | undefined): AiSpecialty =>
    SPECIALTIES.some((s) => s.slug === value)
      ? value as AiSpecialty : 'automatico';
  const invalidInitialSpecialty = Boolean(initialSpecialty)
    && !SPECIALTIES.some((s) => s.slug === initialSpecialty);
  const [specialty, setSpecialty] = useState<AiSpecialty>(
    selection.conversation
      ? validSpecialty(selection.conversation.specialty)
      : validSpecialty(initialSpecialty));
  const [contextRefs, setContextRefs] = useState<CaliContextRef[]>(
    () => selection.conversation
      ? parseContext(selection.conversation.context)
      : parseContext(initialContext));
  const [question, setQuestion] = useState('');
  const [attachment, setAttachment] = useState<{ name: string; text: string } | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(
    selection.conversation?.id ?? null);
  const [mascot, setMascot] = useState<MascotState>('greeting');
  const [busy, setBusy] = useState(false);
  const [streamText, setStreamText] = useState('');
  // V3: espera nomeada pelas ferramentas já escolhidas e sombra do
  // campo quando a conversa rolou por baixo dele.
  const [waitingTools, setWaitingTools] = useState<string[]>([]);
  const [waitingPhase, setWaitingPhase] = useState<
    'consultando' | 'escrevendo' | 'externo'>('consultando');
  const [fieldShadow, setFieldShadow] = useState(false);
  const [preview, setPreview] = useState<WritePreview | null>(null);
  const [previewRunId, setPreviewRunId] = useState<string | null>(null);
  const [useProvider, setUseProvider] = useState(true);
  const [useExternal, setUseExternal] = useState(false);
  const [actionTool, setActionTool] = useState<string>('');
  const [actionForm, setActionForm] = useState<WritePayload>({});
  const [memorySuggestion, setMemorySuggestion] = useState('');
  const [memoryScope, setMemoryScope] = useState<AiMemoryScope>('individual');
  const [readyNotice, setReadyNotice] = useState<string | null>(null);
  // Painel aberto sobre o campo ou atrás do selo de modo (L3): um por
  // vez, sem segunda cópia de formulário.
  const [openPanel, setOpenPanel] = useState<
    null | 'mais' | 'contexto' | 'especialidade' | 'acao' | 'memoria'
    | 'modo'>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const rateRef = useRef<number[]>([]);
  const askedInitial = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  // V3: rolagem acompanha o streaming só perto do fim. Quem subiu
  // para reler não é puxado de volta a cada trecho.
  const nearBottomRef = useRef(true);

  const settings = data.ai_settings[0];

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
  useEffect(() => {
    const t = setTimeout(() => setMascot((m) => (m === 'greeting' ? 'idle' : m)), 2600);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    const onScroll = () => {
      const el = document.scrollingElement;
      if (!el) return;
      nearBottomRef.current = el.scrollHeight - el.scrollTop
        - el.clientHeight < 280;
      setFieldShadow(el.scrollTop > 8);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!nearBottomRef.current) return;
    bottomRef.current?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }, [messages.length, streamText, reducedMotion]);

  // Trocar de conversa abre no fim dela, como antes.
  useEffect(() => { nearBottomRef.current = true; }, [conversationId]);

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
    const questionError = caliQuestionError(text);
    if (questionError) { toast(questionError, 'erro'); return; }
    const rate = checkRateLimit(rateRef.current);
    if (!rate.ok) { toast(rate.message!, 'erro'); setMascot('warning'); return; }
    // Sem contagem própria de limite: quem bloqueia provedor é a
    // reserva atômica no servidor; mensagem local não consome cota.
    rateRef.current.push(Date.now());

    const convId = await ensureConversation(text, askSpecialty, askRefs);
    if (!convId) { toast('Erro ao abrir a conversa.', 'erro'); return; }
    await addRecord('ai_messages', {
      conversation_id: convId, owner_id: currentUser?.id ?? null,
      role: 'user', content: text, specialty: askSpecialty,
    });
    setQuestion('');
    nearBottomRef.current = true;
    setBusy(true);
    setStreamText('');
    setWaitingTools([]);
    setWaitingPhase('consultando');

    // Escrita detectada na frase: vira PRÉVIA, nunca execução direta.
    // Cobre as 11 ferramentas (G3): campo obrigatório faltando, alvo
    // ambíguo ou não encontrado abre o formulário Pedir ação
    // preenchido e declarado, sem presumir data, valor ou registro.
    const writeIntent = detectWriteIntent(text);
    if (writeIntent && can(currentUser, 'ai.execute_actions')) {
      setMascot('analyzing');
      const openForm = async (
        form: WritePayload, missingField: string,
      ) => {
        setActionTool(writeIntent.tool);
        setActionForm(form);
        setOpenPanel('acao');
        await addRecord('ai_messages', {
          conversation_id: convId, owner_id: currentUser?.id ?? null,
          role: 'assistant', mode: 'local', specialty: askSpecialty,
          content: `Para gerar a prévia, ${missingField} no formulário `
            + '"Pedir ação" abaixo e toque em Gerar prévia. '
            + 'Nada foi gravado ainda.',
          tools_used: JSON.stringify([writeIntent.tool]),
        });
        setBusy(false);
      };
      if (writeIntent.tool === 'criar_evento'
        || writeIntent.tool === 'solicitar_compra'
        || writeIntent.tool === 'criar_lembrete') {
        const missingField = writeIntent.tool === 'criar_evento'
          ? 'informe a data e a hora do evento. Sem data, nenhum evento é criado'
          : writeIntent.tool === 'criar_lembrete'
            ? 'informe a data e a hora do lembrete. Sem data, nenhum lembrete é criado'
            : 'informe o valor estimado da solicitação';
        await openForm({ title: writeIntent.title }, missingField);
        return;
      }
      if (writeIntent.tool === 'atualizar_atividade') {
        // Alvo resolve por título exato ou único parcial, só entre
        // atividades que a pessoa pode atualizar. Ambíguo ou ausente
        // não presume: formulário com a escolha declarada.
        const wanted = normalizeText(writeIntent.title);
        const editable = data.tasks.filter((task) =>
          task.assignee_ids.includes(currentUser?.id ?? '')
          || can(currentUser, 'projects.manage'));
        const exact = editable.filter(
          (task) => normalizeText(task.title) === wanted);
        const partial = wanted
          ? editable.filter((task) =>
            normalizeText(task.title).includes(wanted))
          : [];
        const found = exact.length === 1 ? exact
          : partial.length === 1 ? partial : [];
        if (found.length === 1
          && (writeIntent.status || writeIntent.priority)) {
          await openPreview(writeIntent.tool, {
            task_id: found[0].id,
            ...(writeIntent.status
              ? { status: writeIntent.status } : {}),
            ...(writeIntent.priority
              ? { priority: writeIntent.priority } : {}),
          }, convId);
          setBusy(false);
          return;
        }
        await openForm(
          found.length === 1 ? { task_id: found[0].id } : {},
          found.length === 1
            ? 'escolha o que muda na atividade (status, prioridade ou prazo)'
            : `escolha a atividade alvo${writeIntent.title ? ` para "${writeIntent.title}"` : ''}: o nome não resolveu para uma única atividade sua ou gerenciável`);
        return;
      }
      if (writeIntent.tool === 'sugerir_relacao_mapa') {
        // Cada lado resolve por nome único entre os tipos do contrato
        // que a pessoa pode abrir. Sem resolução única dos dois lados,
        // formulário declarado, sem relação presumida.
        const resolveSide = (name: string) => {
          const wanted = normalizeText(name);
          if (!wanted) return [];
          const hits: { type: string; id: string }[] = [];
          const collections: Record<string, { id: string }[]> = {
            prototipo: data.prototypes, subsistema: data.subsystems,
            projeto: data.projects, tarefa: data.tasks,
            marco: data.tasks.filter((t) => t.is_milestone),
            item_estoque: data.inventory_items,
            documento: data.documents, compra: data.purchase_requests,
            membro: visibleMembers(data.members, currentUser?.id), competicao: data.competitions,
            validacao: data.validation_records,
          };
          for (const def of RELATION_ENTITY_TYPES) {
            if (!can(currentUser, def.permission)) continue;
            for (const row of collections[def.type] ?? []) {
              const label = relationEntityName(data, def.type, row.id);
              if (label && normalizeText(label) === wanted) {
                hits.push({ type: def.type, id: row.id });
              }
            }
          }
          return hits;
        };
        const source = resolveSide(writeIntent.title);
        const target = resolveSide(writeIntent.targetTitle ?? '');
        if (source.length === 1 && target.length === 1
          && !(source[0].type === target[0].type
            && source[0].id === target[0].id)) {
          await openPreview(writeIntent.tool, {
            source_type: source[0].type, source_id: source[0].id,
            target_type: target[0].type, target_id: target[0].id,
            relation_type: 'RELACIONADO_A',
          }, convId);
          setBusy(false);
          return;
        }
        await openForm({}, 'escolha as duas entidades da relação: '
          + 'o nome de um dos lados não resolveu para um único '
          + 'registro que você pode abrir');
        return;
      }
      if (!writeIntent.title) {
        await openForm({}, 'informe o título da ação');
        return;
      }
      await openPreview(writeIntent.tool, { title: writeIntent.title }, convId);
      setBusy(false);
      return;
    }

    setMascot('thinking');
    const local = answerLocal(
      data, actor, text, askSpecialty, askRefs, attachment?.text);
    // Espera nomeada a partir das ferramentas já escolhidas e já
    // filtradas pela permissão, sem nome interno (V3).
    setWaitingTools(local.toolsUsed);
    // Status real do servidor antes de decidir o caminho: pergunta
    // inicial não cai em local só porque o status ainda não chegou.
    const currentStatus = status ?? await refreshStatus();
    const willUseProvider = currentStatus?.mode === 'provedor'
      && useProvider;
    let externalForProvider = false;
    let externalNote = '';
    const externalCitations: AiCitation[] = [];
    if (useExternal) {
      setMascot('searching');
      const gate = externalSearchGate({
        actor,
        settingsEnabled: Boolean(settings?.external_search_enabled),
        serverConfigured: Boolean(currentStatus?.externalSearchConfigured),
      });
      if (!gate.ok) {
        externalNote = `\n\n> Sem pesquisa externa: ${gate.message}`;
        setMascot('warning');
      } else if (willUseProvider) {
        externalForProvider = true;
        setWaitingPhase('externo');
      } else {
        setWaitingPhase('externo');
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
          externalNote = '\n\n### Fontes externas\n'
            + (json.results ?? []).map((r) => `- [${r.title}](${r.url}): ${r.snippet}`).join('\n');
          externalCitations.push(...(json.results ?? []).map((r) => ({
            kind: 'externo' as const, label: r.title, href: r.url,
          })));
        } catch (err) {
          externalNote = `\n\n> Busca externa falhou: ${err instanceof Error ? err.message : 'erro'}`;
        }
      }
    }

    // Pipeline único com o launcher (lib/cali-client.ts): provedor
    // em streaming, local no servidor com sessão ou local do cliente
    // no demo. Limite e orçamento são só do servidor.
    let answerText = local.markdown;
    let answerMode: 'local' | 'provedor' = 'local';
    let providerName: string | undefined;
    let modelName: string | undefined;
    let citations: AiCitation[] = [...local.citations];
    let cards: AiCard[] = [...local.cards];
    let toolsUsed = [...local.toolsUsed];
    const controller = new AbortController();
    abortRef.current = controller;
    if (willUseProvider) {
      setMascot('writing');
      setWaitingPhase('escrevendo');
    }
    try {
      const answer = await requestCaliAnswer({
        mode,
        useProvider: willUseProvider,
        question: text,
        specialty: askSpecialty,
        contextRefs: askRefs,
        conversationId: convId,
        attachmentText: attachment?.text,
        externalSearch: externalForProvider,
        allowLocalServer: !useExternal,
        signal: controller.signal,
        onDelta: setStreamText,
        local,
      });
      answerText = answer.answerText;
      answerMode = answer.answerMode;
      providerName = answer.providerName ?? currentStatus?.provider;
      modelName = answer.modelName ?? currentStatus?.model;
      citations = answer.citations;
      cards = answer.cards;
      toolsUsed = answer.toolsUsed;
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
    if (externalNote && answerMode === 'local') {
      answerText += externalNote;
      citations = [...citations, ...externalCitations];
    }

    await addRecord('ai_messages', {
      conversation_id: convId, owner_id: currentUser?.id ?? null,
      role: 'assistant', content: answerText, specialty: local.specialtyUsed,
      mode: answerMode, provider: providerName, model: modelName,
      citations: JSON.stringify(citations), cards: JSON.stringify(cards),
      tools_used: JSON.stringify(toolsUsed),
    });
    // Uso/auditoria foram gravados pelo servidor na rota. Recarga
    // escopada (OR4): só as coleções do CalangoGPT que a resposta
    // tocou, sem refazer a carga inteira.
    if (mode === 'supabase') {
      void refreshCollections([
        'ai_conversations', 'ai_messages', 'ai_usage_records',
        'ai_audit_logs',
      ]);
    }
    void refreshStatus();
    setAttachment(null);
    setBusy(false);
    setMascot((m) => (m === 'warning' ? m : 'success'));
    setTimeout(() => setMascot('idle'), 2200);
  }

  // Link com pergunta pronta (G1): preenche e declara, sem autoenvio.
  // Enviar é o clique em Perguntar, como na pergunta pronta da dica.
  useEffect(() => {
    if (initialQuestion && !askedInitial.current) {
      askedInitial.current = true;
      setQuestion(initialQuestion);
      setReadyNotice('Pergunta do link preenchida abaixo. Confira e '
        + 'toque em Perguntar para enviar: nada foi enviado ainda.');
    }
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
      setReadyNotice('Pergunta pronta preenchida abaixo. '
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

  /** Recarga escopada da confirmação: prévia, mensagens, auditoria
   *  e a coleção alvo da ferramenta, sem carga completa. */
  async function refreshAfterConfirm() {
    const scopes: Parameters<typeof refreshCollections>[0][number][] = [
      'ai_action_runs', 'ai_messages', 'ai_audit_logs',
    ];
    if (preview) {
      try {
        scopes.push(
          describeWrite(preview.tool, preview.payload, actor).collection);
      } catch { /* alvo desconhecido: só as coleções do CalangoGPT */ }
    }
    await refreshCollections(scopes);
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
          void refreshAfterConfirm();
        } else {
          toast(json.error ?? 'A ação não foi executada.', 'erro');
          setMascot('error');
          void refreshAfterConfirm();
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

  function contextOptions(kind: CaliContextKind): { id: string; label: string }[] {
    // Só registro que a pessoa pode abrir vira referência de contexto.
    switch (kind) {
      case 'subsistema': return can(currentUser, 'subsystems.view')
        ? data.subsystems.map((s) => ({ id: s.id, label: s.name })) : [];
      case 'projeto': return can(currentUser, 'projects.view')
        ? data.projects.map((p) => ({ id: p.id, label: p.name })) : [];
      case 'prototipo': return can(currentUser, 'prototypes.view')
        ? data.prototypes.map((p) => ({ id: p.id, label: p.name })) : [];
      case 'temporada': return can(currentUser, 'dashboard.view')
        ? data.seasons.map((s) => ({ id: s.id, label: s.name })) : [];
      case 'competicao': return can(currentUser, 'competitions.view')
        ? data.competitions.map((c) => ({ id: c.id, label: c.name })) : [];
      case 'documento': return can(currentUser, 'engineering.view')
        ? data.documents.map((d) => ({ id: d.id, label: d.title })) : [];
      case 'atividade': return can(currentUser, 'projects.view')
        ? data.tasks.slice(0, 60).map((t) => ({ id: t.id, label: t.title })) : [];
      default: return [];
    }
  }

  /** Opções de entidade da relação do mapa (G3): todos os tipos do
   *  contrato, só registro que a pessoa pode abrir, com corte de 60
   *  declarado no formulário quando a coleção passa dele. */
  function relationOptions(type: string): { id: string; label: string }[] {
    const def = RELATION_ENTITY_TYPES.find((x) => x.type === type);
    if (!def || !can(currentUser, def.permission)) return [];
    const collections: Record<string, { id: string }[]> = {
      prototipo: data.prototypes, subsistema: data.subsystems,
      projeto: data.projects, tarefa: data.tasks,
      marco: data.tasks.filter((t) => t.is_milestone),
      item_estoque: data.inventory_items, documento: data.documents,
      compra: data.purchase_requests, membro: visibleMembers(data.members, currentUser?.id),
      competicao: data.competitions,
      validacao: data.validation_records,
    };
    return (collections[type] ?? [])
      .map((row) => ({
        id: row.id,
        label: relationEntityName(data, type, row.id) ?? row.id,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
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
    downloadText('conversa-cali.md', md, 'text/markdown');
    // Auditoria da exportação no servidor, sem conteúdo. Falha aqui
    // não desfaz o download da própria conversa, mas é declarada.
    if (mode === 'supabase') {
      void fetch('/api/cali/audit', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'exportacao_conversa' }),
      }).then(async (res) => {
        const json = await res.json().catch(() => null) as
          { recorded?: boolean } | null;
        if (!res.ok || !json?.recorded) {
          toast('Conversa exportada, mas a auditoria da exportação '
            + 'não foi registrada no servidor.', 'erro');
        }
      }).catch(() => {
        toast('Conversa exportada, mas a auditoria da exportação '
          + 'não foi registrada no servidor.', 'erro');
      });
    }
  }

  const lastUserQuestion = [...messages].reverse()
    .find((m) => m.role === 'user')?.content;

  // Seleção da coluna lateral: aplicar conversa escolhida ou Nova
  // conversa. Tick zero é a montagem, já refletida no estado inicial.
  const appliedSelectionTick = useRef(selection.tick);
  useEffect(() => {
    if (selection.tick === appliedSelectionTick.current) return;
    appliedSelectionTick.current = selection.tick;
    const chosen = selection.conversation;
    setConversationId(chosen?.id ?? null);
    if (chosen) {
      setSpecialty(validSpecialty(chosen.specialty));
      setContextRefs(parseContext(chosen.context));
    } else {
      setMascot('greeting');
    }
    // validSpecialty é função pura do catálogo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection]);

  // Destaque da conversa aberta na coluna lateral.
  useEffect(() => {
    onActiveConversationChange(conversationId);
  }, [conversationId, onActiveConversationChange]);

  // Campo em pílula cresce com o texto, com teto e rolagem própria.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [question]);

  // Menu e painel fecham ao clicar fora ou com Esc.
  useEffect(() => {
    if (!openPanel) return;
    const onClick = (e: MouseEvent) => {
      if (!(e.target as Element).closest('[data-cali-menu]')) {
        setOpenPanel(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPanel(null);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [openPanel]);

  const specialtyLabel = (SPECIALTIES.find((s) => s.slug === specialty)
    ?.label ?? 'Automático').replace('CalangoGPT ', '');
  const opening = !conversationId && messages.length === 0;
  // V2: mascote só na primeira resposta da conversa e na espera.
  const firstAssistantId = messages.find((m) => m.role === 'assistant')?.id;
  // V3: chips de continuação depois da última resposta, no máximo
  // três, nunca com prévia aberta nem após recusa.
  const lastMessage = messages[messages.length - 1];
  const lastQuestion = [...messages].reverse()
    .find((m) => m.role === 'user')?.content ?? '';
  const continuation = !busy && !preview
    && lastMessage?.role === 'assistant'
    ? caliContinuationSuggestions({
      question: lastQuestion,
      answer: lastMessage.content,
      tools: parseJson<string[]>(lastMessage.tools_used, []),
      pool: suggestions,
      canWrite: can(currentUser, 'ai.execute_actions'),
      previewOpen: Boolean(preview),
    })
    : [];
  const openingGroups = caliOpeningGroups({
    pool: suggestions,
    canWrite: can(currentUser, 'ai.execute_actions'),
  });
  // V3: pesquisa externa só aparece quando disponível de verdade.
  const externalAvailable = Boolean(settings?.external_search_enabled)
    && Boolean(status?.externalSearchConfigured)
    && can(currentUser, 'ai.use_external_search');


  return (
    <section aria-label="Conversa do CalangoGPT"
      className="mx-auto w-full max-w-[760px]">
      <h1 className="sr-only">{tabHeader('cali', 'conversa').title}</h1>

      {/* Topo discreto (L2/L3): selo de modo à direita, aviso de
          processamento, limites e caixas recolhidos atrás dele,
          declarados como antes sem ocupar a primeira tela. */}
      <div className="relative flex items-center justify-end" data-cali-menu>
        <button type="button" aria-expanded={openPanel === 'modo'}
          aria-label="Modo, aviso e limites do CalangoGPT"
          className="max-w-full rounded-full"
          onClick={() => setOpenPanel(openPanel === 'modo' ? null : 'modo')}>
          <CaliModeBadge status={status} />
        </button>
        {openPanel === 'modo' && (
          <div className="absolute right-0 top-full z-40 mt-2 w-96 max-w-[92vw] rounded-xl border border-neutral-200 bg-white p-3 shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                <input type="checkbox" checked={reducedMotion}
                  onChange={(e) => updateAssistentePrefs({
                    reducedMotion: e.target.checked,
                  })} />
                Movimento reduzido
              </label>
              {status?.mode === 'provedor' && (
                <label className="flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                  <input type="checkbox" checked={useProvider}
                    onChange={(e) => setUseProvider(e.target.checked)} />
                  Usar provedor
                </label>
              )}
            </div>
            {mode === 'demo' && (
              <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Ambiente de demonstração: dados [DEMO].
              </p>
            )}
            {status?.mode === 'provedor' ? (
              <p className="mt-2 break-words rounded-lg border border-calango/40 bg-calango/10 px-3 py-2 text-xs leading-relaxed">
                {useProvider
                  ? EXTERNAL_PROCESSING_NOTICE
                  : 'Provedor configurado, mas desligado por você nesta '
                    + 'tela: a próxima pergunta fica local e nada sai.'}
              </p>
            ) : status?.mode === 'local' ? (
              <p className="mt-2 break-words rounded-lg border border-neutral-300 px-3 py-2 text-xs leading-relaxed dark:border-carbon-700">
                {LOCAL_PROCESSING_NOTICE}
              </p>
            ) : null}
            {status == null ? (
              <p className="mt-2 break-words text-xs text-neutral-600 dark:text-neutral-400">
                Verificando modo no servidor…
              </p>
            ) : status.mode === 'nao-verificado' ? (
              <p className="mt-2 break-words text-xs text-red-700 dark:text-red-300">
                Não foi possível verificar o modo no servidor. Isso não
                confirma modo local nem custo zero: a resposta declara a
                origem real quando chegar.
              </p>
            ) : status.mode === 'provedor' ? (
              <p className="mt-2 break-words text-xs text-neutral-600 dark:text-neutral-400">
                {useProvider
                  ? 'Se o provedor falhar, a resposta local vem identificada.'
                  : 'Modo local por sua escolha: nenhum dado sai.'}
              </p>
            ) : null}
            <div className="mt-2">
              <CaliLimitsStrip status={status} />
            </div>
          </div>
        )}
      </div>

      {/* Estado de abertura (L2): mascote, saudação curta sem nome, a
          regra em uma linha, campo logo abaixo e sugestões em linha. */}
      {opening && (
        <div className="flex flex-col items-center px-2 pb-2 pt-8 text-center sm:pt-14">
          <CaliMascot state={mascot} size={88} reducedMotion={reducedMotion} />
          <p className="mt-4 font-title text-2xl leading-tight">
            Por onde começamos?
          </p>
          <p className="mt-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
            {tabHeader('cali', 'conversa').description}
            {mode === 'demo' ? ' Dados [DEMO].' : ''}
          </p>
        </div>
      )}

      {/* Mensagens: sem região viva na conversa inteira (leitura
          excessiva); só anúncio curto de estado para leitor de tela. */}
      <p className="sr-only" role="status">
        {busy ? 'CalangoGPT consultando e escrevendo a resposta.'
          : messages.length ? 'Resposta pronta na conversa.' : ''}
      </p>
      {!opening && (
        <div className="mt-2 space-y-6 pb-2">
          {messages.map((m, index) => (
            <MessageBubble key={m.id} message={m}
              question={[...messages.slice(0, index)].reverse()
                .find((x) => x.role === 'user')?.content ?? ''}
              showMascot={m.id === firstAssistantId}
              reducedMotion={reducedMotion}
              onFeedback={(feedback) => void updateRecord('ai_messages', m.id, { feedback })} />
          ))}
          {busy && streamText && (
            <div className="flex min-w-0 gap-3">
              <CaliMascot state={mascot} size={32} reducedMotion={reducedMotion} />
              <div className="min-w-0 flex-1 pt-1">
                <p className="mb-1 break-words text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                  {caliWaitingLabel({ phase: 'escrevendo' })}…
                </p>
                <CaliMarkdown text={streamText} />
                <span aria-hidden
                  className={`mt-1 inline-block h-4 w-2 rounded-sm bg-calango align-text-bottom ${
                    reducedMotion ? '' : 'cali-cursor'}`} />
              </div>
            </div>
          )}
          {busy && !streamText && (
            <div className="flex min-w-0 items-center gap-3">
              <CaliMascot state={mascot} size={32} reducedMotion={reducedMotion} />
              <p className="break-words text-sm text-neutral-600 dark:text-neutral-400">
                {caliWaitingLabel({
                  tools: waitingTools, phase: waitingPhase,
                })}…
              </p>
            </div>
          )}
          {continuation.length > 0 && (
            <nav aria-label="Sugestões de continuação"
              className="sm:pl-11">
              <ul className="flex gap-2 overflow-x-auto pb-1">
                {continuation.map((chip) => (
                  <li key={chip} className="shrink-0">
                    <button type="button"
                      className="inline-flex min-h-10 max-w-[80vw] items-center rounded-full border border-neutral-300 px-3.5 py-2 text-left text-sm font-medium leading-snug text-neutral-700 transition hover:border-calango-dark hover:text-neutral-900 dark:border-carbon-600 dark:text-neutral-300 dark:hover:text-white"
                      onClick={() => void ask(chip)}>
                      <span className="min-w-0 break-words">{chip}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <div ref={bottomRef} className="scroll-mb-44" />
        </div>
      )}

      {/* Prévia de escrita: único cartão do centro, porque é decisão */}
      {preview && (
        <section className="mt-4 rounded-xl border-2 border-calango bg-calango/10 p-4" role="alertdialog" aria-label="Prévia da ação">
          <h3 className="font-title text-lg leading-tight">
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

      {/* Painéis do menu de mais e da especialidade, sobre o campo */}
      {openPanel === 'especialidade' && (
        <div data-cali-menu className={`${cardCls} mt-3 p-4`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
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
                  {invalidInitialSpecialty && (
                    <> A especialidade do link não existe no catálogo e
                      foi trocada por Automático.</>
                  )}
                </span>
              </label>
            </div>
            <button type="button" aria-label="Fechar especialidade"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-neutral-600 hover:bg-neutral-900/5 dark:text-neutral-400 dark:hover:bg-neutral-100/5"
              onClick={() => setOpenPanel(null)}>
              <X size={16} aria-hidden />
            </button>
          </div>
        </div>
      )}
      {openPanel === 'contexto' && (
        <div data-cali-menu className={`${cardCls} mt-3 p-4`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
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
                {contextKind === 'atividade'
                  && can(currentUser, 'projects.view')
                  && data.tasks.length > 60 && (
                  <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    Seletor cortado: mostrando 60 de {data.tasks.length}{' '}
                    atividades. A referência de tela do launcher não tem
                    esse corte.
                  </p>
                )}
              </div>
            </div>
            <button type="button" aria-label="Fechar contexto"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-neutral-600 hover:bg-neutral-900/5 dark:text-neutral-400 dark:hover:bg-neutral-100/5"
              onClick={() => setOpenPanel(null)}>
              <X size={16} aria-hidden />
            </button>
          </div>
        </div>
      )}
      {/* Ação estruturada */}
      {can(currentUser, 'ai.execute_actions') && openPanel === 'acao' && (
        <div data-cali-menu className={`${cardCls} mt-3 p-4`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold uppercase tracking-wide">
              <Wand2 size={16} className="mr-1 inline" aria-hidden /> Pedir ação (com prévia)
            </h3>
            <button type="button" aria-label="Fechar pedir ação" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-neutral-600 hover:bg-neutral-900/5 dark:text-neutral-400 dark:hover:bg-neutral-100/5" onClick={() => setOpenPanel(null)}>
              <X size={16} aria-hidden />
            </button>
          </div>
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
                  {data.tasks.length > 60 && (
                    <span className="mt-1 block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                      Seletor cortado: mostrando 60 de{' '}
                      {data.tasks.length} atividades, na ordem
                      carregada. Atividade fora da lista se atualiza
                      na aba Projetos ou por frase com o título exato.
                    </span>
                  )}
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
                {(['source', 'target'] as const).map((side) => {
                  const typeField = side === 'source'
                    ? 'source_type' : 'target_type';
                  const idField = side === 'source'
                    ? 'source_id' : 'target_id';
                  const type = String(
                    actionForm[typeField] ?? 'tarefa');
                  const options = relationOptions(type);
                  return (
                    <div key={side} className="grid gap-3">
                      <label className="block">
                        <span className={labelCls}>
                          {side === 'source' ? 'De (tipo)' : 'Para (tipo)'}
                        </span>
                        <select className={inputCls}
                          aria-label={side === 'source'
                            ? 'Tipo da entidade de origem'
                            : 'Tipo da entidade de destino'}
                          value={type}
                          onChange={(e) => setActionForm((f) => ({
                            ...f,
                            [typeField]: e.target.value,
                            [idField]: '',
                          }))}>
                          {RELATION_ENTITY_TYPES
                            .filter((def) => can(
                              currentUser, def.permission))
                            .map((def) => (
                              <option key={def.type} value={def.type}>
                                {def.label}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className={labelCls}>
                          {side === 'source' ? 'De (registro)' : 'Para (registro)'}
                        </span>
                        <select className={inputCls}
                          aria-label={side === 'source'
                            ? 'Entidade de origem'
                            : 'Entidade de destino'}
                          value={String(actionForm[idField] ?? '')}
                          onChange={(e) => setActionForm((f) => ({
                            ...f,
                            [typeField]: type,
                            [idField]: e.target.value,
                          }))}>
                          <option value="">Escolher…</option>
                          {options.slice(0, 60).map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        {options.length > 60 && (
                          <span className="mt-1 block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                            Seletor cortado: mostrando 60 de{' '}
                            {options.length} registros deste tipo, em
                            ordem alfabética.
                          </span>
                        )}
                        {options.length === 0 && (
                          <span className="mt-1 block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                            Nenhum registro deste tipo que você pode
                            abrir.
                          </span>
                        )}
                      </label>
                    </div>
                  );
                })}
                <label className="block">
                  <span className={labelCls}>Tipo da relação</span>
                  <select className={inputCls}
                    aria-label="Tipo da relação"
                    value={String(
                      actionForm.relation_type ?? 'RELACIONADO_A')}
                    onChange={(e) => setActionForm((f) => ({
                      ...f, relation_type: e.target.value,
                    }))}>
                    {['RELACIONADO_A', 'PERTENCE_A', 'CONTEM',
                      'DEPENDE_DE', 'BLOQUEIA', 'UTILIZA', 'REQUER',
                      'DOCUMENTADO_POR', 'VALIDADO_POR',
                      'RESPONSAVEL_POR', 'FORNECIDO_POR',
                      'FINANCIADO_POR', 'SUBSTITUI', 'REVISA',
                      'ASSOCIADO_A', 'AFETADO_POR'].map((type) => (
                      <option key={type} value={type}>{type}</option>
                    ))}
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
                {actionTool !== 'criar_lembrete' && (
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
                )}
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
                  || actionTool === 'criar_projeto'
                  || actionTool === 'criar_lembrete') && (
                  <label className="block">
                    <span className={labelCls}>
                      {actionTool === 'criar_evento'
                        || actionTool === 'criar_lembrete'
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
                    {(actionTool === 'criar_evento'
                      || actionTool === 'criar_lembrete') && (
                      <span className="mt-1 block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                        Sem data, nada é criado: não nasce hoje
                        automaticamente.
                        {actionTool === 'criar_lembrete'
                          ? ' Lembrete é só seu: ninguém mais lê.'
                          : ''}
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
          <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
            Nunca altera cargo, privilégio, credencial, segurança ou pagamento.
          </p>
        </div>
      )}
      {/* Sugerir memória */}
      {openPanel === 'memoria' && (
        <div data-cali-menu className={`${cardCls} mt-3 p-4`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold uppercase tracking-wide">
              Sugerir memória (aprovação humana)
            </h3>
            <button type="button" aria-label="Fechar sugerir memória" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-neutral-600 hover:bg-neutral-900/5 dark:text-neutral-400 dark:hover:bg-neutral-100/5" onClick={() => setOpenPanel(null)}>
              <X size={16} aria-hidden />
            </button>
          </div>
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
      </div>
        )}

      {/* Campo de pergunta em pílula (L3) */}
      <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 mt-4 lg:bottom-4">
        {readyNotice && (
          <p className="mb-2 flex flex-wrap items-center gap-2 break-words rounded-lg border border-amber-500/70 bg-amber-50 px-3 py-2 text-xs leading-relaxed dark:bg-amber-950"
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
          <p className="mb-2 flex flex-wrap items-center gap-2 px-2 text-xs">
            <Paperclip size={14} aria-hidden className="shrink-0" />
            <span className="min-w-0 break-all">
              {attachment.name} ({attachment.text.length} de{' '}
              {CALI_LIMITS.maxAttachmentChars} caracteres, como dado)
            </span>
            <button type="button" aria-label="Remover anexo"
              className="grid h-8 w-8 shrink-0 place-items-center"
              onClick={() => setAttachment(null)}>
              <X size={14} aria-hidden />
            </button>
          </p>
        )}
        <div data-cali-menu
          className={`relative rounded-[28px] border border-neutral-300 bg-white p-2 transition-shadow dark:border-carbon-700 dark:bg-carbon-850 ${
            fieldShadow ? 'shadow-lg' : 'shadow-sm'}`}>
          {contextRefs.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-2 pb-1.5">
              {contextRefs.map((ref, i) => (
                <span key={`${ref.kind}-${ref.id ?? i}`}
                  className="inline-flex max-w-full items-center gap-1 rounded-full border border-amber-500/70 bg-amber-50 px-2 py-0.5 text-xs leading-snug dark:bg-amber-950">
                  <span className="min-w-0 break-words">{ref.label}</span>
                  <button type="button" aria-label={`Remover contexto ${ref.label}`}
                    className="grid h-6 w-6 shrink-0 place-items-center"
                    onClick={() => setContextRefs((refs) => refs.filter((_, j) => j !== i))}>
                    <X size={12} aria-hidden />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex items-end gap-1">
            <div className="relative shrink-0">
              <button type="button" aria-label="Mais opções da pergunta"
                aria-haspopup="menu" aria-expanded={openPanel === 'mais'}
                className="grid h-10 w-10 place-items-center rounded-full text-neutral-700 transition hover:bg-neutral-900/5 dark:text-neutral-300 dark:hover:bg-neutral-100/10"
                onClick={() => setOpenPanel(openPanel === 'mais' ? null : 'mais')}>
                <Plus size={20} aria-hidden />
              </button>
              {openPanel === 'mais' && (
                <div role="menu" aria-label="Opções da pergunta"
                  className="absolute bottom-full left-0 z-40 mb-2 w-64 max-w-[90vw] rounded-xl border border-neutral-200 bg-white p-1.5 shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
                  <label role="menuitem"
                    className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800">
                    <Paperclip size={16} aria-hidden className="shrink-0" />
                    Anexar texto (.txt/.md/.csv)
                    <input type="file" accept=".txt,.md,.markdown,.csv"
                      className="hidden" aria-label="Anexar arquivo de texto"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        setOpenPanel(null);
                        if (!file) return;
                        const text = await file.text();
                        const error = validateAttachment(file.name, text);
                        if (error) { toast(error, 'erro'); return; }
                        setAttachment({ name: file.name, text });
                      }} />
                  </label>
                  <button type="button" role="menuitem"
                    className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                    onClick={() => setOpenPanel('contexto')}>
                    <Layers size={16} aria-hidden className="shrink-0" />
                    Adicionar contexto
                  </button>
                  {can(currentUser, 'ai.execute_actions') && (
                    <button type="button" role="menuitem"
                      className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                      onClick={() => setOpenPanel('acao')}>
                      <Wand2 size={16} aria-hidden className="shrink-0" />
                      Pedir ação (com prévia)
                    </button>
                  )}
                  <button type="button" role="menuitem"
                    className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                    onClick={() => setOpenPanel('memoria')}>
                    <Brain size={16} aria-hidden className="shrink-0" />
                    Sugerir memória
                  </button>
                  {lastUserQuestion && !busy && (
                    <button type="button" role="menuitem"
                      className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                      onClick={() => {
                        setOpenPanel(null);
                        void ask(lastUserQuestion);
                      }}>
                      <RefreshCw size={16} aria-hidden className="shrink-0" />
                      Regenerar última resposta
                    </button>
                  )}
                  {conversationId && (
                    <button type="button" role="menuitem"
                      className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                      onClick={() => {
                        setOpenPanel(null);
                        exportConversation();
                      }}>
                      <Download size={16} aria-hidden className="shrink-0" />
                      Exportar conversa (.md)
                    </button>
                  )}
                </div>
              )}
            </div>
            <textarea
              ref={textareaRef}
              value={question}
              rows={1}
              maxLength={CALI_LIMITS.maxQuestionChars}
              placeholder="Pergunte ao CalangoGPT"
              aria-label="Pergunta para o CalangoGPT"
              className="max-h-40 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2 text-sm leading-relaxed text-neutral-900 outline-none placeholder:text-neutral-600 dark:text-neutral-100 dark:placeholder:text-neutral-400"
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
            <button type="button"
              aria-label={`Especialidade: ${specialtyLabel}. Trocar especialidade`}
              aria-expanded={openPanel === 'especialidade'}
              title="Especialidade: não amplia seu acesso"
              className="flex h-10 max-w-36 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-sm font-medium text-neutral-700 transition hover:bg-neutral-900/5 dark:text-neutral-300 dark:hover:bg-neutral-100/10"
              onClick={() => setOpenPanel(
                openPanel === 'especialidade' ? null : 'especialidade')}>
              <SlidersHorizontal size={15} aria-hidden className="shrink-0" />
              <span className="hidden min-w-0 truncate sm:block">
                {specialtyLabel}
              </span>
            </button>
            {busy ? (
              <button type="button" aria-label="Interromper resposta"
                title="Parar"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-neutral-300 text-neutral-700 transition hover:border-calango-dark dark:border-carbon-600 dark:text-neutral-300"
                onClick={() => abortRef.current?.abort()}>
                <Square size={15} aria-hidden />
              </button>
            ) : (
              <button type="button" aria-label="Perguntar" title="Perguntar"
                disabled={!question.trim()}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-calango text-black transition hover:bg-calango-light disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => void ask(question)}>
                <Send size={16} aria-hidden />
              </button>
            )}
          </div>
        </div>
        {externalAvailable && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-2 text-xs text-neutral-600 dark:text-neutral-400">
            <label className="flex min-h-8 items-center gap-1.5">
              <input type="checkbox" checked={useExternal}
                onChange={(e) => setUseExternal(e.target.checked)} />
              <Globe size={13} aria-hidden /> Pesquisa externa
            </label>
          </div>
        )}
      </div>

      {/* Abertura agrupada por intenção (V4): Navegar, Conferir, Pedir */}
      {opening && (
        <div className="mx-auto mt-2 w-full max-w-xl">
          {openingGroups.length === 0 ? (
            <CompactEmpty title="Sem sugestões para o seu cargo" />
          ) : openingGroups.map((group) => (
            <div key={group.label} className="mt-3 first:mt-0">
              <p className="px-2.5 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                {group.label}
              </p>
              <ul>
                {group.items.map((s) => (
                  <li key={s}>
                    <button type="button"
                      className="flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-sm font-medium leading-snug text-neutral-700 transition hover:bg-neutral-900/5 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-100/5 dark:hover:text-white"
                      onClick={() => void ask(s)}>
                      <Sparkles size={15} aria-hidden className="shrink-0" />
                      <span className="min-w-0 break-words">{s}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function MessageBubble({
  message, question, showMascot, reducedMotion, onFeedback,
}: {
  message: AiMessage;
  /** Pergunta que gerou a resposta: decide o cartão (V2). */
  question: string;
  /** Mascote só na primeira resposta e na espera (V2). */
  showMascot: boolean;
  reducedMotion: boolean;
  onFeedback: (feedback: 'util' | 'nao_util') => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const isUser = message.role === 'user';
  const citations = parseJson<AiCitation[]>(message.citations, []);
  const cards = parseJson<AiCard[]>(message.cards, []);
  const tools = parseJson<string[]>(message.tools_used, []);
  if (isUser) {
    return (
      <article className="flex justify-end" aria-label="Sua pergunta">
        <div className="min-w-0 max-w-[85%] rounded-3xl bg-neutral-200/80 px-4 py-2.5 dark:bg-carbon-800">
          <CaliMarkdown text={message.content} citations={citations} />
        </div>
      </article>
    );
  }
  const areas = caliToolAreaLabels(tools);
  const long = isLongCaliAnswer(message.content);
  return (
    <article className="group flex min-w-0 gap-3" aria-label="Resposta do CalangoGPT">
      {showMascot
        ? <CaliMascot state="idle" size={32} reducedMotion={reducedMotion} />
        : <span aria-hidden className="hidden w-8 shrink-0 sm:block" />}
      <div className="min-w-0 flex-1 pt-1">
        <div className={long && !expanded
          ? 'relative max-h-[420px] overflow-hidden' : undefined}>
          <CaliMarkdown text={message.content} citations={citations} />
          {long && !expanded && (
            <span aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-b from-transparent to-neutral-100 dark:to-carbon-950" />
          )}
        </div>
        {long && (
          <button type="button" aria-expanded={expanded}
            className="mt-1 inline-flex min-h-10 items-center text-sm font-semibold text-yellow-800 underline dark:text-calango"
            onClick={() => setExpanded((v) => !v)}>
            {expanded ? 'Recolher' : 'Mostrar tudo'}
          </button>
        )}
        <CaliCards cards={visibleCaliCards(cards, question)} />
        <CaliCitations citations={citations} />
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          <span className={message.mode === 'provedor'
            ? 'font-semibold text-emerald-700 dark:text-emerald-300'
            : 'font-semibold text-yellow-800 dark:text-calango'}>
            {message.mode === 'provedor'
              ? `Provedor ${message.provider ?? '(nome não registrado)'}`
                + `${message.model ? ` · ${message.model}` : ''}`
              : 'Local · custo zero'}
          </span>
          {areas.length > 0 && (
            <details className="min-w-0">
              <summary className="cursor-pointer break-words">
                Áreas consultadas
              </summary>
              <span className="break-words">{areas.join(', ')}</span>
            </details>
          )}
        </div>
        <footer className="mt-1 flex flex-wrap gap-1 transition lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
          <button type="button" aria-label="Copiar resposta" title="Copiar"
            className="grid h-9 w-9 place-items-center rounded-lg text-neutral-600 transition hover:bg-neutral-900/5 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-100/10 dark:hover:text-white"
            onClick={() => void navigator.clipboard?.writeText(message.content)}>
            <Copy size={15} aria-hidden />
          </button>
          <button type="button" aria-label="Resposta útil" title="Útil"
            aria-pressed={message.feedback === 'util'}
            className={`grid h-9 w-9 place-items-center rounded-lg transition hover:bg-neutral-900/5 dark:hover:bg-neutral-100/10 ${
              message.feedback === 'util'
                ? 'text-yellow-800 dark:text-calango'
                : 'text-neutral-600 dark:text-neutral-400'}`}
            onClick={() => onFeedback('util')}>
            <ThumbsUp size={15} aria-hidden />
          </button>
          <button type="button" aria-label="Resposta não útil" title="Não útil"
            aria-pressed={message.feedback === 'nao_util'}
            className={`grid h-9 w-9 place-items-center rounded-lg transition hover:bg-neutral-900/5 dark:hover:bg-neutral-100/10 ${
              message.feedback === 'nao_util'
                ? 'text-yellow-800 dark:text-calango'
                : 'text-neutral-600 dark:text-neutral-400'}`}
            onClick={() => onFeedback('nao_util')}>
            <ThumbsDown size={15} aria-hidden />
          </button>
        </footer>
      </div>
    </article>
  );
}
