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
  EXTERNAL_PROCESSING_NOTICE, LOCAL_PROCESSING_NOTICE, SPECIALTIES,
  WRITE_PAYLOAD_FIELDS, WRITE_TOOLS, answerLocal, buildWritePreview,
  caliActor, checkRateLimit, describeWrite,
  detectWriteIntent, externalSearchGate,
  findIdempotentResult, parseContext, parseReadyQuestion,
  normalizeText, relationEntityName, RELATION_ENTITY_TYPES,
  resolveContextRefs, sanitizeExternalQuery,
  suggestionsFor, validateAttachment, validateConfirmation,
  validateMemoryProposal,
  type CaliContextKind, type CaliContextRef, type WritePayload,
  type WritePreview,
} from '@/lib/cali';
import {
  confirmadaIndeterminadaMessage, confirmadaState, resultTargetId,
} from '@/lib/escritas-seguras';
import {
  caliQuestionError, requestCaliAnswer,
} from '@/lib/cali-client';
import { downloadText } from '@/lib/download';
import { fmtDateTime } from '@/lib/format';
import { displayName } from '@/lib/members';
import { canHierarquia as can } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import {
  TASK_STATUS_LABELS,
  type AiCard, type AiCitation, type AiConversation, type AiMessage,
  type AiMemoryScope, type AiSpecialty,
} from '@/lib/types';
import { tabHeader } from '@/lib/nav';
import { useMascotePrefs } from '../mascote-prefs';
import { btnGhost, btnPrimary, cardCls, ConfirmDeleteModal, inputCls, labelCls, Modal, TYPE_SCALE } from '../ui';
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
    validSpecialty(initialSpecialty));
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
  const [showHistoryMobile, setShowHistoryMobile] = useState(false);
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
    setBusy(true);
    setStreamText('');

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
        setActionOpen(true);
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
            membro: data.members, competicao: data.competitions,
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
    if (willUseProvider) setMascot('writing');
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
        void refreshCollections([
          'ai_action_runs', 'ai_audit_logs',
        ]);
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
      compra: data.purchase_requests, membro: data.members,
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

  return (
    <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
      {/* Mobile: histórico recolhido atrás de botão, sem rolar a
          conversa inteira para trocar de conversa (G1). */}
      <button type="button" className={`${btnGhost} order-1 lg:hidden`}
        aria-expanded={showHistoryMobile}
        onClick={() => setShowHistoryMobile((v) => !v)}>
        {showHistoryMobile ? 'Ocultar conversas' : `Conversas (${myConversations.length})`}
      </button>
      {/* Histórico */}
      <aside className={`${cardCls} order-2 p-3 lg:order-1 ${showHistoryMobile ? '' : 'hidden'} lg:block`}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="font-title text-xl">Conversas</p>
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
        <label className="mb-2 flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
          <input type="checkbox" checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)} />
          Mostrar arquivadas
        </label>
        <ul className="max-h-[46vh] space-y-1 overflow-y-auto">
          {myConversations.map((c) => (
            <li key={c.id} className={`rounded-lg border px-2 py-1.5 ${
              c.id === conversationId
                ? 'border-neutral-900 bg-neutral-900/5 dark:border-neutral-100 dark:bg-neutral-100/10'
                : 'border-transparent hover:bg-neutral-100 dark:hover:bg-carbon-800'}`}>
              <button type="button" title={c.title} className="block w-full break-words text-left text-sm font-medium leading-snug"
                onClick={() => {
                  setConversationId(c.id);
                  setSpecialty(validSpecialty(c.specialty));
                  setContextRefs(parseContext(c.context));
                  setShowHistoryMobile(false);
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
      <section className="order-3 lg:order-2">
        <div className={`${cardCls} p-4`}>
          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <CaliMascot state={mascot} size={72} reducedMotion={reducedMotion} />
            <div className="min-w-0 flex-1 basis-56">
              {/* Título igual à aba (C2); o modo (local ou provedor)
                  é declarado no selo logo abaixo, não no título. */}
              <h1 className={TYPE_SCALE.pagina}>
                {tabHeader('cali', 'conversa').title}
              </h1>
              <p className="mt-0.5 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                Olá{currentUser ? `, ${displayName(currentUser)}` : ''}.{' '}
                {tabHeader('cali', 'conversa').description}
                {mode === 'demo' ? ' Dados [DEMO].' : ''}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <CaliModeBadge status={status} />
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
            </div>
          </div>
          {status?.mode === 'provedor' ? (
            <p className="mt-3 break-words rounded-lg border border-calango/40 bg-calango/10 px-3 py-2 text-xs leading-relaxed">
              {useProvider
                ? EXTERNAL_PROCESSING_NOTICE
                : 'Provedor configurado, mas desligado por você nesta '
                  + 'tela: a próxima pergunta fica local e nada sai.'}
            </p>
          ) : status?.mode === 'local' ? (
            <p className="mt-3 break-words rounded-lg border border-neutral-300 px-3 py-2 text-xs leading-relaxed dark:border-carbon-700">
              {LOCAL_PROCESSING_NOTICE}
            </p>
          ) : null}
          {status == null ? (
            <p className="mt-3 break-words text-xs text-neutral-600 dark:text-neutral-400">
              Verificando modo no servidor…
            </p>
          ) : status.mode === 'nao-verificado' ? (
            <p className="mt-3 break-words text-xs text-red-700 dark:text-red-300">
              Não foi possível verificar o modo no servidor. Isso não
              confirma modo local nem custo zero: a resposta declara a
              origem real quando chegar.
            </p>
          ) : status.mode === 'provedor' ? (
            <p className="mt-3 break-words text-xs text-neutral-600 dark:text-neutral-400">
              {useProvider
                ? 'Se o provedor falhar, a resposta local vem identificada.'
                : 'Modo local por sua escolha: nenhum dado sai.'}
            </p>
          ) : null}
          <div className="mt-2">
            <CaliLimitsStrip status={status} />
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
                {invalidInitialSpecialty && (
                  <> A especialidade do link não existe no catálogo e
                    foi trocada por Automático.</>
                )}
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
              {contextKind === 'atividade'
                && can(currentUser, 'projects.view')
                && data.tasks.length > 60 && (
                <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Seletor cortado: mostrando 60 de {data.tasks.length}{' '}
                  atividades. A referência de tela do launcher não tem
                  esse corte.
                </p>
              )}
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {contextRefs.map((ref, i) => (
                  <span key={`${ref.kind}-${ref.id ?? i}`}
                    className="inline-flex max-w-full items-center gap-1 rounded-full border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-2 py-0.5 text-xs leading-snug">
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

        {/* Mensagens: sem região viva na conversa inteira (leitura
            excessiva); só anúncio curto de estado para leitor de tela. */}
        <p className="sr-only" role="status">
          {busy ? 'CalangoGPT consultando e escrevendo a resposta.'
            : messages.length ? 'Resposta pronta na conversa.' : ''}
        </p>
        <div className="mt-4 space-y-3">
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
            <h3 className="font-title text-lg leading-tight ">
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
            <p className="mb-2 flex flex-wrap items-center gap-2 break-words rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2 text-xs leading-relaxed"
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
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-neutral-600 dark:text-neutral-400">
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
