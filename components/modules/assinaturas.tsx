'use client';

// Documentos e assinaturas (0073, 0074 e 0080).
//
// Hub próprio no Dia a dia: Para assinar, Meus documentos, Coletas
// e Modelos. Estado local por conta, fora das coleções globais, da
// busca global e do CalangoGPT: a tela lê as tabelas signature_*
// direto com RLS e escreve só pelas RPCs signature_*. Trocar de
// conta limpa o estado antes de qualquer nova leitura. No demo, o
// mesmo fluxo roda sobre estado local persistido com seed sintético
// marcado, e o PDF baixa do cliente com a mesma lib do servidor.
//
// Não há assinatura direto no site: a pessoa preenche, baixa uma
// cópia, assina na Assinatura Eletrônica gov.br por fora e sobe a
// versão assinada. Assinatura interna antiga continua como
// registro histórico, sem apagar nem converter.
// Coleta com regra por prazo fecha sozinha: a tela chama a
// varredura do servidor ao abrir o hub e o pg_cron, quando
// disponível no Supabase, chama a mesma função. Aviso é só
// notificação interna; e-mail está desenhado e desligado.

import {
  Check, ChevronDown, ChevronUp, ClipboardList, Download,
  FileSignature, FileText, GripVertical, MoreVertical, Plus, Search,
  ShieldCheck, Upload,
} from 'lucide-react';
import {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import {
  ACEITE_TEXTO, ASSINATURAS_BUCKET, ASSINATURAS_DEMO_KEY, CATEGORIAS,
  CAMPAIGN_STATUS_LABEL, COMPLETION_RULE_LABEL, DEADLINE_LABEL,
  DECLARACAO_CURTA, FIELD_SOURCE_LABEL, FIELD_TYPE_LABEL,
  GOV_BR_ASSINADOR_URL, METHOD_LABEL, MISSING_ASSINATURAS, MODE_LABEL,
  PARTICIPANT_STATUS_LABEL,
  PRIVACY_LABEL, TEMPLATE_STATUS_LABEL, answerText,
  assinaturasDemoSeed, campaignProgress, canRemind,
  completionReached, deadlineState, emptyAssinaturasState,
  isConcluded, isMissingAssinaturas, isPending, matchesSearch,
  normalizeCampaign, normalizeFile, normalizeParticipant,
  normalizeResponse, normalizeSignature, normalizeTemplate,
  normalizeVerification, normalizeVersion, participantDeadline,
  participantFlowLabel,
  progressPercent, resolveAudience, retentionDefaultDays, signatureSharesScope,
  retentionLabel, shortHash, slugifyFieldKey,
  sortParticipantsForProgress, sortPending, suggestedAnswers,
  validateAnswers, validateTemplateInput,
  type AssinaturasState, type AudienceKind, type SignatureAnswers,
  type SignatureCampaign, type SignatureCompletionRule, type SignatureField,
  type SignatureFieldSource, type SignatureFieldType,
  type SignatureFile, type SignatureMode, type SignatureParticipant,
  type SignaturePrivacyClass, type SignatureTemplate,
  type SignatureTemplateMode, type VerificationResult,
} from '@/lib/assinaturas';
import {
  buildSignaturePdf, signatureCopyFileName, signaturePdfFileName,
} from '@/lib/assinaturas-pdf';
import { downloadCsv } from '@/lib/csv';
import { downloadBlob } from '@/lib/download';
import { fmtDateTime } from '@/lib/format';
import { canHierarquia as can, roleLabel, singleNucleoLink } from '@/lib/hierarquia';
import { tabHeader } from '@/lib/nav';
import { useHub } from '@/lib/store';
import { visibleMembers } from '@/lib/conta-oculta';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { Member } from '@/lib/types';
import {
  btnGhost, btnPrimary, cardCls, chipCls, Field, inputCls, Modal,
  PageHeader, warnCls,
} from '../ui';
import { CompactEmpty, Pill } from './shared';

export type AssinaturasTab =
  | 'para-assinar' | 'meus-documentos' | 'coletas' | 'modelos';

const EXTERNAL_PDF_BODY =
  'Documento externo em PDF. Baixe a cópia, assine no Gov '
  + 'e suba a versão assinada.';

const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function memberDisplay(member?: Member | null): string {
  return member?.display_name || member?.full_name || 'Pessoa da equipe';
}

function deadlineInputValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bahia', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

function deadlineFromInput(value: string): string {
  // Hora de parede da Bahia (UTC-3, sem horário de verão desde 2019).
  return new Date(`${value}:00-03:00`).toISOString();
}

const STATUS_TONE: Record<string, 'neutral' | 'yellow' | 'green' | 'red'> = {
  aguardando: 'yellow', lido: 'yellow', em_preenchimento: 'yellow',
  assinado: 'green', recusado: 'red', dispensado: 'neutral',
  anulado: 'red', expirado: 'red', cancelado: 'neutral',
  aberta: 'yellow', encerrada: 'green', rascunho: 'neutral',
  ativo: 'green', arquivado: 'neutral',
};

/** Menu de três pontos: uma ação primária fora, o resto aqui. */
function ActionMenu({ label, open, onToggle, items }: {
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

function AnswerField({ field, value, onChange }: {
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

// ---------------------------------------------------------------------------
// Módulo
// ---------------------------------------------------------------------------

interface TemplateForm {
  title: string; category: string; mode: SignatureTemplateMode;
  privacy_class: SignaturePrivacyClass; body: string;
  fields: SignatureField[]; instruction: string;
  default_deadline_days: string; retention_days: string;
  show_signers: boolean; refuse_reason_required: boolean;
}

const emptyTemplateForm = (): TemplateForm => ({
  title: '', category: 'Termo', mode: 'ambos', privacy_class: 'interno',
  body: '', fields: [], instruction: '',
  default_deadline_days: '7',
  retention_days: String(retentionDefaultDays('Termo')),
  show_signers: false, refuse_reason_required: false,
});

interface CampaignForm {
  source: 'modelo' | 'pdf_externo';
  template_id: string; title: string; category: string;
  mode: SignatureMode; privacy_class: SignaturePrivacyClass;
  body: string; deadline: string; completion_rule: SignatureCompletionRule;
  minimum_signatures: string; responsible_id: string; substitute_id: string;
  require_password: boolean; audience_kind: AudienceKind;
  audience_ref: string; named_ids: string[]; external_file_path: string;
  external_file_name: string;
  /** Coleta encerrada que está sendo repetida, quando houver. */
  repeat_of_title?: string;
}

type ActionKind =
  | 'prorrogar' | 'dispensar' | 'anular' | 'adicionar' | 'encerrar'
  | 'cancelar' | 'retencao';

export function AssinaturasModule({ tab }: { tab: AssinaturasTab }) {
  const {
    mode, data, currentUser, gestaoNucleos, nucleoMembers, toast,
  } = useHub();
  const userId = currentUser?.id ?? null;
  const canManageAll = can(currentUser, 'signatures.manage_all');
  const canExport = can(currentUser, 'signatures.export');
  const isCommand = canManageAll;

  const [state, setState] = useState<AssinaturasState>(emptyAssinaturasState);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ownerRef = useRef<string | null>(null);

  const [signingId, setSigningId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<SignatureAnswers>({});
  const [acceptance, setAcceptance] = useState(false);
  const [signedFile, setSignedFile] = useState<File | null>(null);
  const [refuseReason, setRefuseReason] = useState('');
  const [showRefuse, setShowRefuse] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<Date | null>(null);
  const [draftSaveError, setDraftSaveError] = useState(false);
  const answersDirtyRef = useRef(false);
  const [signersList, setSignersList] = useState<{
    member_id: string; status: string; signed_at: string | null;
  }[] | null>(null);

  const [myQuery, setMyQuery] = useState('');
  const [myFilter, setMyFilter] = useState<
    'todos' | 'assinados' | 'recusados_dispensados'>('todos');
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyResult, setVerifyResult] = useState<VerificationResult | null>(null);

  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [campaignFilter, setCampaignFilter] = useState<
    'abertas' | 'encerradas' | 'todas'>('abertas');
  const [peopleQuery, setPeopleQuery] = useState('');
  const [peopleFilter, setPeopleFilter] = useState<
    'faltantes' | 'assinados' | 'todos'>('todos');
  const [menuCampaignId, setMenuCampaignId] = useState<string | null>(null);
  const [menuTemplateId, setMenuTemplateId] = useState<string | null>(null);
  const [campaignForm, setCampaignForm] = useState<CampaignForm | null>(null);
  const [campaignStep, setCampaignStep] = useState<1 | 2>(1);
  const [showAdjustments, setShowAdjustments] = useState(false);
  const [audienceQuery, setAudienceQuery] = useState('');
  const [action, setAction] = useState<{
    kind: ActionKind; campaignId: string; participantId?: string;
  } | null>(null);
  const [actionValue, setActionValue] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [externalForm, setExternalForm] = useState<{
    title: string; category: string; member_id: string;
    note: string; file: File | null;
  } | null>(null);
  const [responsesView, setResponsesView] = useState<{
    campaign: SignatureCampaign;
    rows: { participant: SignatureParticipant; answers: SignatureAnswers }[];
  } | null>(null);

  const [templateForm, setTemplateForm] = useState<TemplateForm | null>(null);
  const [versionOfId, setVersionOfId] = useState<string | null>(null);
  const [templateQuery, setTemplateQuery] = useState('');
  const [templateStatus, setTemplateStatusFilter] = useState<
    'todos' | 'rascunho' | 'ativo' | 'arquivado'>('todos');
  const [expandedVersionsId, setExpandedVersionsId] =
    useState<string | null>(null);
  const [dragFieldIndex, setDragFieldIndex] = useState<number | null>(null);
  const sweptForRef = useRef<string | null>(null);

  const membersById = useMemo(
    () => new Map(data.members.map((m) => [m.id, m])), [data.members]);
  const memberName = useCallback(
    (id?: string | null) => memberDisplay(id ? membersById.get(id) : null),
    [membersById]);
  const activeMembers = useMemo(
    () => visibleMembers(data.members, currentUser?.id)
      .filter((m) => m.status === 'ativo'),
    [data.members, currentUser?.id]);

  const profileSuggestion = useMemo(() => {
    if (!currentUser) return {};
    const subsystem = data.subsystems.find(
      (s) => s.id === (currentUser.primary_subsystem_id
        ?? currentUser.subsystem_ids[0]));
    const nucleoId = currentUser.primary_nucleo_id
      ?? currentUser.nucleo_ids?.[0];
    const nucleo = gestaoNucleos.find((n) => n.id === nucleoId);
    return {
      nome: currentUser.full_name,
      curso: currentUser.course,
      cargo: currentUser.roles.map((r) => roleLabel(r)).join(', '),
      subsistema: subsystem?.name,
      nucleo: nucleo?.name,
    };
  }, [currentUser, data.subsystems, gestaoNucleos]);

  // ---- carga ---------------------------------------------------------------

  const loadDemo = useCallback((): AssinaturasState => {
    try {
      const raw = window.localStorage.getItem(ASSINATURAS_DEMO_KEY);
      if (raw) return JSON.parse(raw) as AssinaturasState;
    } catch { /* seed abaixo */ }
    const seed = assinaturasDemoSeed(activeMembers.map((m) => m.id));
    try {
      window.localStorage.setItem(ASSINATURAS_DEMO_KEY, JSON.stringify(seed));
    } catch { /* memória basta */ }
    return seed;
  }, [activeMembers]);

  const saveDemo = useCallback((next: AssinaturasState) => {
    try {
      window.localStorage.setItem(ASSINATURAS_DEMO_KEY, JSON.stringify(next));
    } catch { /* memória basta */ }
  }, []);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setLoadError(null);
    if (mode === 'demo') {
      // Espelho demo do fechamento por prazo: coleta vencida com
      // regra prazo fecha ao abrir o hub, com evento na trilha.
      const demo = loadDemo();
      const now = Date.now();
      let changed = false;
      for (const campaign of demo.campaigns) {
        if (campaign.status === 'aberta'
          && campaign.completion_rule === 'prazo'
          && new Date(campaign.deadline_at).getTime() <= now) {
          campaign.status = 'encerrada';
          campaign.closed_at = new Date().toISOString();
          demo.participants.forEach((p) => {
            if (p.campaign_id === campaign.id && isPending(p)) {
              p.status = 'expirado';
            }
          });
          demo.events.unshift({
            id: uid('evento'), campaign_id: campaign.id,
            actor_id: null, event_type: 'encerrada_prazo',
            detail: 'Fechamento automático por prazo no demo.',
            created_at: new Date().toISOString(),
          });
          changed = true;
        }
      }
      if (changed) saveDemo(demo);
      setState(demo);
      setLoading(false);
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setLoadError('Conexão com o banco indisponível nesta tela.');
      setLoading(false);
      return;
    }
    // Fechamento por prazo: uma varredura por conta e abertura do
    // hub. Falta da 0074 é declarada sem esconder o que já existe.
    let sweepWarning: string | null = null;
    if (sweptForRef.current !== userId) {
      sweptForRef.current = userId;
      const sweep = await supabase.rpc(
        'signature_close_expired_campaigns');
      if (sweep.error && isMissingAssinaturas(sweep.error)) {
        sweepWarning = MISSING_ASSINATURAS;
      }
    }
    const [templates, versions, campaigns, participants, responses,
      signatures, files] = await Promise.all([
      supabase.from('signature_templates').select('*')
        .order('created_at', { ascending: false }).limit(500),
      supabase.from('signature_template_versions').select('*')
        .order('version', { ascending: false }).limit(1000),
      supabase.from('signature_campaigns').select('*')
        .order('created_at', { ascending: false }).limit(500),
      supabase.from('signature_participants').select('*')
        .order('created_at', { ascending: true }).limit(5000),
      supabase.from('signature_participant_responses').select('*')
        .limit(5000),
      supabase.from('signature_signatures').select('*').limit(5000),
      supabase.from('signature_files').select('*')
        .order('created_at', { ascending: false }).limit(1000),
    ]);
    const firstError = templates.error ?? versions.error ?? campaigns.error
      ?? participants.error ?? responses.error ?? signatures.error
      ?? files.error;
    if (firstError) {
      setLoadError(isMissingAssinaturas(firstError)
        ? MISSING_ASSINATURAS
        : `Erro ao carregar documentos e assinaturas: ${firstError.message}`);
      setState(emptyAssinaturasState());
      setLoading(false);
      return;
    }
    const rows = (res: { data: unknown }) =>
      (Array.isArray(res.data) ? res.data : []) as Record<string, unknown>[];
    setState({
      templates: rows(templates).map(normalizeTemplate),
      versions: rows(versions).map(normalizeVersion),
      campaigns: rows(campaigns).map(normalizeCampaign),
      participants: rows(participants).map(normalizeParticipant),
      responses: rows(responses).map(normalizeResponse),
      signatures: rows(signatures).map(normalizeSignature),
      files: rows(files).map(normalizeFile),
      events: [],
    });
    if (sweepWarning) setLoadError(sweepWarning);
    setLoading(false);
  }, [mode, userId, loadDemo, saveDemo]);

  useEffect(() => {
    if (ownerRef.current !== userId) {
      ownerRef.current = userId;
      setState(emptyAssinaturasState());
      setSigningId(null);
      setSelectedCampaignId(null);
      setVerifyResult(null);
      setResponsesView(null);
      sweptForRef.current = null;
    }
    void load();
  }, [userId, load]);

  // ---- escrita: RPC ou espelho demo ----------------------------------------

  const rpc = useCallback(async (
    name: string, args: Record<string, unknown>, success?: string,
  ): Promise<{ ok: boolean; data?: unknown }> => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) { toast('Conexão indisponível.', 'erro'); return { ok: false }; }
    setBusy(true);
    const { data: result, error } = await supabase.rpc(name, args);
    setBusy(false);
    if (error) {
      toast(isMissingAssinaturas(error) ? MISSING_ASSINATURAS : error.message, 'erro');
      return { ok: false };
    }
    if (success) toast(success);
    await load();
    return { ok: true, data: result };
  }, [load, toast]);

  const demoMutate = useCallback((
    mutate: (draft: AssinaturasState) => string | null, success: string,
  ): boolean => {
    const draft = JSON.parse(JSON.stringify(loadDemo())) as AssinaturasState;
    const error = mutate(draft);
    if (error) { toast(error, 'erro'); return false; }
    saveDemo(draft);
    setState(draft);
    toast(success);
    return true;
  }, [loadDemo, saveDemo, toast]);

  const demoEvent = (
    draft: AssinaturasState, campaignId: string | null,
    participantId: string | null, eventType: string, detail: string,
  ) => {
    draft.events.unshift({
      id: uid('evento'), campaign_id: campaignId,
      participant_id: participantId, actor_id: userId,
      event_type: eventType, detail, created_at: new Date().toISOString(),
    });
  };

  // ---- recortes ------------------------------------------------------------

  const campaignById = useMemo(
    () => new Map(state.campaigns.map((c) => [c.id, c])), [state.campaigns]);
  const myRows = useMemo(() => state.participants
    .filter((p) => p.member_id === userId && campaignById.has(p.campaign_id))
    .map((participant) => ({
      participant, campaign: campaignById.get(participant.campaign_id)!,
    })), [state.participants, campaignById, userId]);
  const pendingRows = useMemo(() => sortPending(myRows.filter(
    (row) => isPending(row.participant) && row.campaign.status === 'aberta',
  )), [myRows]);
  const signingRow = signingId
    ? myRows.find((row) => row.participant.id === signingId) ?? null : null;

  const participantsOf = useCallback((campaignId: string) =>
    state.participants.filter((p) => p.campaign_id === campaignId),
  [state.participants]);

  const managedCampaigns = useMemo(() => state.campaigns.filter((campaign) =>
    canManageAll || campaign.responsible_id === userId
    || campaign.substitute_id === userId || campaign.created_by === userId),
  [state.campaigns, canManageAll, userId]);

  // ---- assinar -------------------------------------------------------------

  const openSigning = async (participantId: string) => {
    const row = myRows.find((r) => r.participant.id === participantId);
    if (!row) return;
    const draft = state.responses.find(
      (r) => r.participant_id === participantId && r.is_draft);
    setAnswers(suggestedAnswers(
      row.campaign.fields_snapshot, profileSuggestion, draft?.answers ?? {}));
    setAcceptance(false);
    setSignedFile(null);
    setRefuseReason('');
    setShowRefuse(false);
    answersDirtyRef.current = false;
    setDraftSaveError(false);
    setDraftSavedAt(draft?.updated_at
      ? new Date(draft.updated_at) : null);
    setSignersList(null);
    setSigningId(participantId);
    if (row.campaign.mode === 'coletivo' && row.campaign.show_signers) {
      if (mode === 'demo') {
        setSignersList(participantsOf(row.campaign.id)
          .filter((p) => p.status !== 'anulado')
          .map((p) => ({
            member_id: p.member_id, status: p.status,
            signed_at: p.signed_at ?? null,
          })));
      } else {
        const supabase = getSupabaseBrowserClient();
        if (supabase) {
          const { data: signers, error } = await supabase.rpc(
            'signature_list_signers',
            { p_campaign_id: row.campaign.id });
          if (!error && Array.isArray(signers)) {
            setSignersList(signers as {
              member_id: string; status: string;
              signed_at: string | null;
            }[]);
          }
        }
      }
    }
    if (row.participant.status === 'aguardando') {
      if (mode === 'demo') {
        demoMutate((draftState) => {
          const participant = draftState.participants
            .find((p) => p.id === participantId);
          if (participant && participant.status === 'aguardando') {
            participant.status = 'lido';
            participant.opened_at = new Date().toISOString();
          }
          return null;
        }, 'Documento aberto.');
      } else {
        await rpc('signature_participant_open',
          { p_participant_id: participantId });
      }
    }
  };

  // Rascunho automático: preencher salva sozinho, sem botão e sem
  // fechar o ato. Falha de rede é declarada na tela, nunca fingida
  // como salvo. O rascunho continua privado de quem preenche.
  const persistDraft = useCallback(async (
    participantId: string, snapshot: SignatureAnswers,
  ): Promise<boolean> => {
    if (mode === 'demo') {
      const draft = JSON.parse(
        JSON.stringify(loadDemo())) as AssinaturasState;
      const participant = draft.participants
        .find((row) => row.id === participantId);
      if (!participant || !isPending(participant)) return false;
      const previous = draft.responses.find(
        (r) => r.participant_id === participant.id);
      if (participant.downloaded_at
        && JSON.stringify(previous?.answers ?? {})
          !== JSON.stringify(snapshot)) {
        participant.downloaded_at = null;
        participant.download_hash = null;
      }
      participant.status = 'preenchendo';
      participant.draft_updated_at = new Date().toISOString();
      const existing = draft.responses.find(
        (r) => r.participant_id === participant.id && r.is_draft);
      if (existing) {
        existing.answers = snapshot;
        existing.updated_at = new Date().toISOString();
      } else {
        draft.responses.push({
          id: uid('resposta'), participant_id: participant.id,
          campaign_id: participant.campaign_id, member_id: userId,
          answers: snapshot, is_draft: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }
      saveDemo(draft);
      setState(draft);
      return true;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return false;
    const { error } = await supabase.rpc(
      'signature_participant_draft', {
        p_participant_id: participantId, p_responses: snapshot,
      });
    return !error;
  }, [mode, loadDemo, saveDemo, userId]);

  useEffect(() => {
    if (!signingId || !answersDirtyRef.current) return;
    const snapshot = answers;
    const timer = window.setTimeout(() => {
      void persistDraft(signingId, snapshot).then((ok) => {
        if (ok) {
          setDraftSavedAt(new Date());
          setDraftSaveError(false);
        } else {
          setDraftSaveError(true);
        }
      });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [answers, signingId, persistDraft]);

  // Caminho curto da verificação: o PDF aponta para
  // ?verificar=CODIGO e a tela abre a verificação já preenchida.
  useEffect(() => {
    const code = new URLSearchParams(window.location.search)
      .get('verificar');
    if (code) {
      setVerifyCode(code.toUpperCase());
      setVerifyOpen(true);
    }
  }, []);

  /** Passo 1 do fluxo Gov: congela respostas e baixa a cópia. */
  const downloadCopy = async () => {
    if (!signingRow || !userId) return;
    const { campaign, participant } = signingRow;
    const fieldError = validateAnswers(campaign.fields_snapshot, answers);
    if (fieldError) { toast(fieldError, 'erro'); return; }
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const row = draft.participants.find((p) => p.id === participant.id);
        if (!row || !isPending(row)) {
          return 'Participação não está mais aberta.';
        }
        const now = new Date().toISOString();
        row.status = 'preenchendo';
        row.downloaded_at = now;
        row.download_hash = `demo-copia-${now}`;
        draft.responses = draft.responses.filter(
          (r) => r.participant_id !== row.id);
        draft.responses.push({
          id: uid('resposta'), participant_id: row.id,
          campaign_id: row.campaign_id, member_id: userId, answers,
          is_draft: false, created_at: now, updated_at: now,
        });
        demoEvent(draft, row.campaign_id, row.id, 'copia_baixada',
          'Cópia baixada para assinar no Gov, no demo.');
        return null;
      }, 'Cópia pronta. Assine no Gov e volte para subir o assinado.');
      if (ok) {
        if (campaign.external_file_path
          && campaign.source_kind === 'pdf_externo') {
          await downloadExternalBase(campaign);
        } else {
          await downloadPdf(campaign, participant.id, 'copia');
        }
      }
      return;
    }
    const result = await rpc('signature_participant_download', {
      p_participant_id: participant.id,
      p_responses: answers,
    });
    if (!result.ok) return;
    if (campaign.external_file_path
      && campaign.source_kind === 'pdf_externo') {
      await downloadExternalBase(campaign);
      toast('Cópia baixada. Assine no Gov e volte para subir o assinado.');
    } else {
      await downloadPdf(campaign, participant.id, 'copia');
    }
  };

  /** Passo 2: subir a versão assinada no Gov, com resumo do arquivo. */
  const uploadSigned = async () => {
    if (!signingRow || !userId) return;
    const { campaign, participant } = signingRow;
    if (!participant.downloaded_at) {
      toast('Baixe a cópia antes de subir a versão assinada.', 'erro');
      return;
    }
    if (!signedFile) {
      toast('Escolha o PDF assinado baixado do Gov.', 'erro');
      return;
    }
    if (!signedFile.name.toLowerCase().endsWith('.pdf')) {
      toast('A versão assinada precisa ser o PDF baixado do Gov.', 'erro');
      return;
    }
    if (signedFile.size > 50 * 1024 * 1024) {
      toast('Arquivo acima de 50 MB, limite do bucket privado.', 'erro');
      return;
    }
    if (!acceptance) {
      toast('Confirme que o arquivo é a versão assinada no Gov.', 'erro');
      return;
    }
    const hash = await sha256Hex(signedFile);
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const row = draft.participants.find((p) => p.id === participant.id);
        if (!row || !isPending(row)) return 'Participação já encerrada.';
        if (!row.downloaded_at) return 'Baixe a cópia antes de subir.';
        const now = new Date().toISOString();
        const fileId = uid('arquivo');
        row.status = 'assinado';
        row.signed_at = now;
        row.uploaded_at = now;
        draft.files.unshift({
          id: fileId, campaign_id: row.campaign_id,
          participant_id: row.id, kind: 'assinado_gov',
          storage_path: `demo/${userId}/${signedFile.name}`,
          content_hash: hash, created_by: userId, created_at: now,
        });
        draft.signatures.push({
          id: uid('assinatura'), participant_id: row.id,
          campaign_id: row.campaign_id, member_id: userId,
          method: 'gov_br', typed_name: null, strokes: null,
          acceptance_text: ACEITE_TEXTO, file_id: fileId,
          signed_at: now, content_hash: hash,
          verification_code: campaign.verification_code,
        });
        demoEvent(draft, row.campaign_id, row.id, 'assinado_gov',
          'Versão assinada no Gov subida no demo.');
        return null;
      }, 'Versão assinada registrada. O arquivo fica em Meus documentos.');
      if (ok) { setSigningId(null); setSignedFile(null); }
      return;
    }
    const path = await uploadExternal(signedFile);
    if (!path) return;
    const result = await rpc('signature_participant_upload_signed', {
      p_participant_id: participant.id,
      p_storage_path: path,
      p_sha256: hash,
      p_acceptance_text: ACEITE_TEXTO,
    }, 'Versão assinada registrada. O arquivo fica em Meus documentos.');
    if (result.ok) { setSigningId(null); setSignedFile(null); }
  };

  const refuse = async () => {
    if (!signingRow) return;
    const { campaign, participant } = signingRow;
    if (campaign.refuse_reason_required
      && refuseReason.trim().length < 3) {
      toast('Este modelo exige o motivo da recusa.', 'erro');
      return;
    }
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const row = draft.participants.find((p) => p.id === participant.id);
        if (!row || !isPending(row)) return 'Participação já encerrada.';
        row.status = 'recusado';
        row.refused_at = new Date().toISOString();
        row.refusal_reason = refuseReason.trim() || null;
        demoEvent(draft, row.campaign_id, row.id, 'recusado',
          'Recusa registrada no modo demonstração.');
        return null;
      }, 'Recusa registrada com o motivo informado.');
      if (ok) setSigningId(null);
      return;
    }
    const result = await rpc('signature_participant_refuse', {
      p_participant_id: participant.id,
      p_reason: refuseReason.trim() || null,
    }, 'Recusa registrada com o motivo informado.');
    if (result.ok) setSigningId(null);
  };

  // ---- PDF e arquivos ------------------------------------------------------

  const downloadPdf = async (
    campaign: SignatureCampaign, participantId?: string | null,
    purpose: 'copia' | 'conferencia' = 'conferencia',
  ) => {
    if (mode === 'demo') {
      const participants = participantsOf(campaign.id);
      const pdf = buildSignaturePdf({
        campaign,
        ownParticipantId: purpose === 'copia'
          || campaign.mode === 'individual'
          ? participantId ?? null : null,
        inProgress: campaign.status === 'aberta',
        purpose,
        signers: participants.map((participant) => ({
          participant,
          name: memberName(participant.member_id),
          roleLabel: membersById.get(participant.member_id)?.roles
            .map((r) => roleLabel(r)).join(', '),
          answers: state.responses.find(
            (r) => r.participant_id === participant.id
              && (purpose === 'copia' || !r.is_draft))?.answers,
          signature: state.signatures.find(
            (s) => s.participant_id === participant.id && !s.annulled_at)
            ?? null,
          signedFileHash: state.files.find(
            (f) => f.participant_id === participant.id
              && f.kind === 'assinado_gov')?.content_hash ?? null,
        })),
      });
      downloadBlob(new Blob([pdf as BlobPart], { type: 'application/pdf' }),
        purpose === 'copia'
          ? signatureCopyFileName(campaign)
          : signaturePdfFileName(campaign));
      toast(purpose === 'copia'
        ? 'Cópia baixada. Assine no Gov e volte para subir o assinado.'
        : campaign.status === 'aberta'
          ? 'PDF de conferência baixado, coleta em andamento.'
          : 'PDF de conferência baixado.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/assinaturas/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaign_id: campaign.id,
          participant_id: participantId ?? null,
          purpose,
        }),
      });
      const payload = await response.json() as {
        storage_path?: string; error?: string;
      };
      if (!response.ok || !payload.storage_path) {
        toast(payload.error ?? 'Falha ao gerar o PDF no servidor.', 'erro');
        return;
      }
      const supabase = getSupabaseBrowserClient();
      if (!supabase) { toast('Conexão indisponível.', 'erro'); return; }
      // Checa a linha registrada antes da URL assinada curta.
      const fileRes = await supabase.from('signature_files').select('*')
        .eq('storage_path', payload.storage_path).maybeSingle();
      if (fileRes.error || !fileRes.data) {
        toast('PDF gerado, mas o registro do arquivo não foi confirmado. '
          + 'Tente baixar de novo.', 'erro');
        await load();
        return;
      }
      const signed = await supabase.storage.from(ASSINATURAS_BUCKET)
        .createSignedUrl(payload.storage_path, 300, {
          download: purpose === 'copia'
            ? signatureCopyFileName(campaign)
            : signaturePdfFileName(campaign),
        });
      if (signed.error || !signed.data?.signedUrl) {
        toast('Não foi possível gerar o link temporário do PDF.', 'erro');
        return;
      }
      window.open(signed.data.signedUrl, '_blank', 'noopener');
      await load();
    } catch {
      toast('Falha de rede ao gerar o PDF. Nada foi fingido.', 'erro');
    } finally {
      setBusy(false);
    }
  };

  const downloadExternalBase = async (campaign: SignatureCampaign) => {
    if (!campaign.external_file_path) return;
    if (mode === 'demo') {
      toast('No demo o PDF externo é só o nome do arquivo registrado; '
        + 'o conteúdo real fica no bucket privado.', 'erro');
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const signed = await supabase.storage.from(ASSINATURAS_BUCKET)
      .createSignedUrl(campaign.external_file_path, 300);
    if (signed.error || !signed.data?.signedUrl) {
      toast('Não foi possível abrir o PDF externo.', 'erro');
      return;
    }
    window.open(signed.data.signedUrl, '_blank', 'noopener');
  };

  const downloadSignedFile = async (file: SignatureFile) => {
    if (mode === 'demo') {
      toast('No demo o arquivo assinado é só o registro sintético; '
        + 'o conteúdo real fica no bucket privado.', 'erro');
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    // Trilha antes da URL: o servidor confere a regra de leitura
    // do arquivo e registra quem baixou a versao assinada.
    const logged = await supabase.rpc(
      'signature_log_signed_download', { p_file_id: file.id });
    if (logged.error) {
      toast(isMissingAssinaturas(logged.error) ? MISSING_ASSINATURAS
        : 'Não foi possível registrar o download do assinado. '
          + 'Nada foi baixado.', 'erro');
      return;
    }
    const signed = await supabase.storage.from(ASSINATURAS_BUCKET)
      .createSignedUrl(file.storage_path, 300, {
        download: file.storage_path.split('/').pop() ?? 'assinado.pdf',
      });
    if (signed.error || !signed.data?.signedUrl) {
      toast('Não foi possível abrir o arquivo assinado.', 'erro');
      return;
    }
    window.open(signed.data.signedUrl, '_blank', 'noopener');
  };

  const uploadExternal = async (file: File): Promise<string | null> => {
    const safeName = file.name.normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '-');
    if (mode === 'demo') return `demo/${userId}/${safeName}`;
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !userId) return null;
    const path = `${userId}/externos/${Date.now()}-${safeName}`;
    const { error } = await supabase.storage.from(ASSINATURAS_BUCKET)
      .upload(path, file, { contentType: file.type || 'application/pdf' });
    if (error) {
      toast(isMissingAssinaturas(error) ? MISSING_ASSINATURAS
        : `Falha no envio do arquivo: ${error.message}`, 'erro');
      return null;
    }
    return path;
  };

  const verify = async () => {
    const code = verifyCode.trim().toUpperCase();
    if (code.length < 4) {
      toast('Informe o código de verificação do PDF.', 'erro');
      return;
    }
    if (mode === 'demo') {
      const campaign = state.campaigns.find(
        (c) => (c.verification_code ?? '').toUpperCase() === code);
      setVerifyResult(campaign ? {
        found: true, title: campaign.title,
        campaign_status: campaign.status, mode: campaign.mode,
        closed_at: campaign.closed_at, deadline_at: campaign.deadline_at,
        content_hash: campaign.content_hash, hash_matches: true,
        signed_count: participantsOf(campaign.id)
          .filter((p) => p.status === 'assinado').length,
        total_count: participantsOf(campaign.id).length,
      } : { found: false });
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    const { data: result, error } = await supabase.rpc(
      'signature_verify', { p_code: code });
    setBusy(false);
    if (error) {
      toast(isMissingAssinaturas(error) ? MISSING_ASSINATURAS : error.message, 'erro');
      return;
    }
    setVerifyResult(normalizeVerification(result));
  };

  // ---- modelos -------------------------------------------------------------

  const openNewTemplate = () => {
    setVersionOfId(null);
    setTemplateForm(emptyTemplateForm());
  };

  const openNewVersion = (template: SignatureTemplate) => {
    const latest = state.versions
      .filter((v) => v.template_id === template.id)
      .sort((a, b) => b.version_number - a.version_number)[0];
    setVersionOfId(template.id);
    setTemplateForm({
      title: template.title, category: template.category,
      mode: template.mode, privacy_class: template.privacy_class,
      body: latest?.body ?? '',
      fields: (latest?.fields ?? []).map((f) => ({ ...f })),
      instruction: template.instruction ?? '',
      default_deadline_days: String(template.default_deadline_days ?? 7),
      retention_days: String(template.retention_days
        ?? retentionDefaultDays(template.category)),
      show_signers: template.show_signers,
      refuse_reason_required: template.refuse_reason_required,
    });
  };

  const saveTemplate = async () => {
    if (!templateForm || !userId) return;
    const fields = templateForm.fields.map((field) => ({
      ...field,
      key: field.key || slugifyFieldKey(field.label,
        templateForm.fields.map((f) => f.key).filter(Boolean)),
      options: field.type === 'escolha'
        ? (field.options ?? []).map((o) => o.trim()).filter(Boolean)
        : undefined,
    }));
    const retentionDays = templateForm.retention_days
      ? Number(templateForm.retention_days)
      : retentionDefaultDays(templateForm.category);
    if (!Number.isInteger(retentionDays) || retentionDays <= 0) {
      toast('Retenção deve ser um número de dias maior que zero. '
        + 'Sem ajuste, vale o padrão da categoria.', 'erro');
      return;
    }
    const input = {
      title: templateForm.title, category: templateForm.category,
      mode: templateForm.mode, privacy_class: templateForm.privacy_class,
      body: templateForm.body, fields,
      require_password: false,
      refuse_reason_required: templateForm.refuse_reason_required,
      show_signers: templateForm.show_signers,
      instruction: templateForm.instruction,
      default_deadline_days: templateForm.default_deadline_days
        ? Number(templateForm.default_deadline_days) : null,
    };
    const error = validateTemplateInput(input);
    if (error) { toast(error, 'erro'); return; }
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        if (versionOfId) {
          const template = draft.templates.find((t) => t.id === versionOfId);
          if (!template) return 'Modelo não encontrado.';
          const nextNumber = Math.max(0, ...draft.versions
            .filter((v) => v.template_id === versionOfId)
            .map((v) => v.version_number)) + 1;
          draft.versions.unshift({
            id: uid('versao'), template_id: versionOfId,
            version_number: nextNumber, body: input.body, fields,
            instruction: input.instruction || null,
            content_hash: `demo-hash-v${nextNumber}`,
            created_by: userId, created_at: new Date().toISOString(),
          });
          template.show_signers = input.show_signers;
          template.refuse_reason_required =
            input.refuse_reason_required;
          template.instruction = input.instruction || null;
          template.default_deadline_days =
            input.default_deadline_days;
          template.retention_days = retentionDays;
          template.updated_at = new Date().toISOString();
          return null;
        }
        const templateId = uid('modelo');
        draft.templates.unshift({
          id: templateId, title: input.title.trim(),
          category: input.category, mode: input.mode,
          privacy_class: input.privacy_class, status: 'rascunho',
          require_password: false,
          refuse_reason_required: input.refuse_reason_required,
          show_signers: input.show_signers,
          retention_days: retentionDays,
          instruction: input.instruction || null,
          default_deadline_days: input.default_deadline_days,
          created_by: userId, created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        draft.versions.unshift({
          id: uid('versao'), template_id: templateId, version_number: 1,
          body: input.body, fields, instruction: input.instruction || null,
          content_hash: 'demo-hash-v1', created_by: userId,
          created_at: new Date().toISOString(),
        });
        return null;
      }, versionOfId
        ? 'Nova versão criada. Coletas abertas não mudam.'
        : 'Modelo criado como rascunho. Ative depois de revisar.');
      if (ok) { setTemplateForm(null); setVersionOfId(null); }
      return;
    }
    const result = versionOfId
      ? await rpc('signature_new_template_version', {
        p_template_id: versionOfId, p_body_text: input.body,
        p_fields: fields,
      })
      : await rpc('signature_create_template', {
        p_title: input.title.trim(), p_category: input.category,
        p_allowed_mode: input.mode, p_privacy_class: input.privacy_class,
        p_body_text: input.body, p_fields: fields,
        p_instruction: input.instruction || null,
        p_default_deadline_days: input.default_deadline_days,
        p_retention_days: retentionDays,
      });
    if (!result.ok) return;
    const templateId = versionOfId
      ?? (typeof result.data === 'string' ? result.data : null);
    if (templateId) {
      const options = await rpc('signature_set_template_options', {
        p_template_id: templateId,
        p_show_signers: input.show_signers,
        p_refuse_reason_required: input.refuse_reason_required,
        p_instruction: input.instruction || null,
        p_default_deadline_days: input.default_deadline_days,
        p_retention_days: retentionDays,
      }, versionOfId
        ? 'Nova versão criada. Coletas abertas não mudam.'
        : 'Modelo criado como rascunho. Ative depois de revisar.');
      if (!options.ok) return;
    }
    setTemplateForm(null);
    setVersionOfId(null);
  };

  /** Duplicar nasce rascunho novo, com a versão atual copiada. */
  const duplicateTemplate = async (template: SignatureTemplate) => {
    const latest = state.versions
      .filter((v) => v.template_id === template.id)
      .sort((a, b) => b.version_number - a.version_number)[0];
    if (!latest) {
      toast('Modelo sem versão para duplicar.', 'erro');
      return;
    }
    const title = `${template.title} (cópia)`;
    const retentionDays = template.retention_days
      ?? retentionDefaultDays(template.category);
    if (mode === 'demo') {
      demoMutate((draft) => {
        const templateId = uid('modelo');
        draft.templates.unshift({
          ...template, id: templateId, title, status: 'rascunho',
          is_starter: false, retention_days: retentionDays,
          created_by: userId,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        draft.versions.unshift({
          id: uid('versao'), template_id: templateId,
          version_number: 1, body: latest.body,
          fields: latest.fields.map((f) => ({ ...f })),
          instruction: template.instruction ?? null,
          content_hash: 'demo-hash-copia', created_by: userId,
          created_at: new Date().toISOString(),
        });
        return null;
      }, 'Modelo duplicado como rascunho. Revise antes de ativar.');
      return;
    }
    const created = await rpc('signature_create_template', {
      p_title: title, p_category: template.category,
      p_allowed_mode: template.mode,
      p_privacy_class: template.privacy_class,
      p_body_text: latest.body, p_fields: latest.fields,
      p_instruction: template.instruction ?? null,
      p_default_deadline_days: template.default_deadline_days ?? null,
      p_retention_days: retentionDays,
    });
    if (!created.ok || typeof created.data !== 'string') return;
    await rpc('signature_set_template_options', {
      p_template_id: created.data,
      p_show_signers: template.show_signers,
      p_refuse_reason_required: template.refuse_reason_required,
      p_instruction: template.instruction ?? null,
      p_default_deadline_days: template.default_deadline_days ?? null,
      p_retention_days: retentionDays,
    }, 'Modelo duplicado como rascunho. Revise antes de ativar.');
  };

  const setTemplateStatus = async (
    template: SignatureTemplate, status: 'ativo' | 'arquivado' | 'rascunho',
  ) => {
    if (mode === 'demo') {
      demoMutate((draft) => {
        const row = draft.templates.find((t) => t.id === template.id);
        if (!row) return 'Modelo não encontrado.';
        row.status = status;
        row.updated_at = new Date().toISOString();
        return null;
      }, status === 'ativo' ? 'Modelo ativado.' : 'Modelo arquivado.');
      return;
    }
    await rpc('signature_set_template_status', {
      p_template_id: template.id, p_status: status,
    }, status === 'ativo' ? 'Modelo ativado.' : 'Modelo arquivado.');
  };

  // ---- coletas -------------------------------------------------------------

  const audienceMembers = useMemo(() => activeMembers.map((member) => ({
    id: member.id, status: member.status, roles: member.roles as string[],
    subsystem_ids: member.subsystem_ids,
    primary_subsystem_id: member.primary_subsystem_id,
    nucleo_ids: (() => {
      const link = singleNucleoLink(nucleoMembers, member.id);
      return link ? [link.nucleo_id] : [];
    })(),
    entry_season_id: member.entry_season_id,
    entry_year: member.entry_year,
  })), [activeMembers, nucleoMembers]);

  const openNewCampaign = (templateId?: string) => {
    const template = state.templates.find((t) => t.id === templateId);
    const deadline = new Date(Date.now()
      + (template?.default_deadline_days ?? 7) * 24 * 60 * 60 * 1000);
    setCampaignStep(1);
    setShowAdjustments(false);
    setCampaignForm({
      source: 'modelo', template_id: templateId ?? '',
      title: template?.title ?? '', category: template?.category ?? 'Termo',
      mode: template && template.mode !== 'ambos' ? template.mode : 'individual',
      privacy_class: template?.privacy_class ?? 'interno',
      body: '', deadline: deadlineInputValue(deadline.toISOString()),
      completion_rule: 'todos', minimum_signatures: '',
      responsible_id: userId ?? '', substitute_id: '',
      require_password: false,
      audience_kind: 'pessoas', audience_ref: '', named_ids: [],
      external_file_path: '', external_file_name: '',
    });
    setAudienceQuery('');
  };

  /** Repetir coleta encerrada: mesmo modelo na versão atual,
   *  público anterior pré-selecionado para ajustar e prazo novo. */
  const openRepeatCampaign = (campaign: SignatureCampaign) => {
    if (!campaign.template_id) {
      toast('Coleta sem modelo não se repete. Abra uma nova a '
        + 'partir de um modelo ativo.', 'erro');
      return;
    }
    const template = state.templates
      .find((t) => t.id === campaign.template_id);
    if (!template || template.status !== 'ativo') {
      toast('O modelo desta coleta não está ativo. Ative o modelo '
        + 'antes de repetir.', 'erro');
      return;
    }
    const deadline = new Date(Date.now()
      + (template.default_deadline_days ?? 7) * 24 * 60 * 60 * 1000);
    const previousIds = [...new Set(participantsOf(campaign.id)
      .filter((row) => row.status !== 'anulado')
      .map((row) => row.member_id))]
      .filter((id) => activeMembers.some((m) => m.id === id));
    setCampaignStep(1);
    setShowAdjustments(false);
    setCampaignForm({
      source: 'modelo', template_id: template.id,
      title: campaign.title, category: template.category,
      mode: campaign.mode, privacy_class: template.privacy_class,
      body: '', deadline: deadlineInputValue(deadline.toISOString()),
      completion_rule: campaign.completion_rule,
      minimum_signatures: campaign.minimum_signatures
        ? String(campaign.minimum_signatures) : '',
      responsible_id: userId ?? '',
      substitute_id: campaign.substitute_id ?? '',
      require_password: campaign.require_password,
      audience_kind: 'pessoas', audience_ref: '',
      named_ids: previousIds,
      external_file_path: '', external_file_name: '',
      repeat_of_title: campaign.title,
    });
    setAudienceQuery('');
  };

  const campaignAudienceIds = (form: CampaignForm): string[] =>
    resolveAudience(form.audience_kind, form.audience_ref || null,
      audienceMembers, data.competition_participants, form.named_ids);

  const audienceDescription = (form: CampaignForm): string => {
    switch (form.audience_kind) {
      case 'pessoas': return 'Pessoas nomeadas';
      case 'subsistema': return `Subsistema ${data.subsystems
        .find((s) => s.id === form.audience_ref)?.name ?? ''}`;
      case 'nucleo': return `Núcleo ${gestaoNucleos
        .find((n) => n.id === form.audience_ref)?.name ?? ''}`;
      case 'cargo': return `Cargo ${roleLabel(form.audience_ref)}`;
      case 'temporada_ingresso': return 'Temporada de ingresso';
      case 'equipe_toda': return 'Equipe toda ativa';
      case 'competicao': return `Participantes de ${data.competitions
        .find((c) => c.id === form.audience_ref)?.name ?? 'competição'}`;
      default: return 'Público definido na abertura';
    }
  };

  const createCampaign = async () => {
    if (!campaignForm || !userId) return;
    const form = campaignForm;
    const participantIds = campaignAudienceIds(form);
    if (!form.title.trim()) { toast('Dê um título à coleta.', 'erro'); return; }
    if (!form.deadline) { toast('Informe o prazo.', 'erro'); return; }
    if (form.completion_rule === 'prazo'
      && deadlineFromInput(form.deadline) <= new Date().toISOString()) {
      toast('Regra por prazo precisa de prazo futuro para fechar '
        + 'sozinha.', 'erro');
      return;
    }
    if (!participantIds.length) {
      toast('O público escolhido não tem nenhuma pessoa ativa.', 'erro');
      return;
    }
    if (!canManageAll && currentUser) {
      const outside = participantIds.some((id) => {
        const member = audienceMembers.find((m) => m.id === id);
        return !member || !signatureSharesScope(currentUser, member, {
          nucleos: gestaoNucleos, nucleoMembers,
          subsystems: data.subsystems,
        });
      });
      if (outside) {
        toast('Sem signatures.manage_all, a coleta só alcança quem '
          + 'tem o mesmo subsistema principal que você ou participa '
          + 'do núcleo que você lidera. Vínculo secundário não basta.',
        'erro');
        return;
      }
    }
    if (form.audience_kind === 'equipe_toda' && !isCommand) {
      toast('Coleta para a equipe toda é só do comando '
        + '(Capitania e Vice-capitania).', 'erro');
      return;
    }
    if (form.completion_rule === 'minimo'
      && (!Number(form.minimum_signatures)
        || Number(form.minimum_signatures) < 1
        || Number(form.minimum_signatures) > participantIds.length)) {
      toast('Número mínimo deve ficar entre 1 e o tamanho do público.', 'erro');
      return;
    }
    const template = state.templates.find((t) => t.id === form.template_id);
    const version = state.versions
      .filter((v) => v.template_id === form.template_id)
      .sort((a, b) => b.version_number - a.version_number)[0];
    if (form.source === 'modelo' && (!template || !version)) {
      toast('Escolha um modelo ativo com versão.', 'erro');
      return;
    }
    if (form.source === 'modelo' && template?.status !== 'ativo') {
      toast('Modelo em rascunho ou arquivado não abre coleta. Ative antes.', 'erro');
      return;
    }
    if (form.source === 'pdf_externo' && !form.external_file_path) {
      toast('Envie o PDF externo antes de abrir a coleta.', 'erro');
      return;
    }
    const deadlineAt = deadlineFromInput(form.deadline);
    const bodySnapshot = form.source === 'modelo'
      ? version!.body
      : (form.body.trim()
        || EXTERNAL_PDF_BODY);
    const fieldsSnapshot: SignatureField[] = form.source === 'modelo'
      ? version!.fields
      : [{
        key: 'ciencia_pdf', label: 'Confirmo que vou assinar este PDF no Gov',
        type: 'aceite', required: true, personal: false,
        visible_to_responsible: true,
      }];
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const campaignId = uid('coleta');
        draft.campaigns.unshift({
          id: campaignId,
          template_id: form.source === 'modelo' ? form.template_id : null,
          template_version_id: form.source === 'modelo' ? version!.id : null,
          title: form.title.trim(), category: form.category,
          mode: form.mode, privacy_class: form.privacy_class,
          status: 'aberta', responsible_id: form.responsible_id || userId,
          substitute_id: form.substitute_id || null,
          deadline_at: deadlineAt, completion_rule: form.completion_rule,
          minimum_signatures: form.completion_rule === 'minimo'
            ? Number(form.minimum_signatures) : null,
          require_password: form.require_password,
          refuse_reason_required:
            template?.refuse_reason_required ?? false,
          show_signers: Boolean(template?.show_signers)
            && form.mode === 'coletivo',
          instruction: template?.instruction ?? null,
          retention_until: new Date(Date.now()
            + (template?.retention_days
              ?? retentionDefaultDays(form.category))
              * 24 * 60 * 60 * 1000).toISOString(),
          body_snapshot: bodySnapshot, fields_snapshot: fieldsSnapshot,
          content_hash: `demo-hash-${campaignId}`,
          verification_code: campaignId.slice(-8).toUpperCase(),
          source_kind: form.source,
          external_file_path: form.external_file_path || null,
          audience_description: audienceDescription(form),
          created_by: userId, created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        for (const memberId of participantIds) {
          draft.participants.push({
            id: uid('participacao'), campaign_id: campaignId,
            member_id: memberId, status: 'aguardando',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }
        demoEvent(draft, campaignId, null, 'coleta_aberta',
          `Coleta aberta para ${participantIds.length} pessoa(s).`);
        return null;
      }, `Coleta aberta para ${participantIds.length} pessoa(s). `
        + 'O público virou lista nominal congelada.');
      if (ok) setCampaignForm(null);
      return;
    }
    const result = await rpc('signature_create_campaign', {
      p_template_id: form.source === 'modelo' ? form.template_id : null,
      p_title: form.title.trim(), p_mode: form.mode,
      p_member_ids: participantIds,
      p_deadline_at: deadlineAt,
      p_completion_rule: form.completion_rule,
      p_min_signatures: form.completion_rule === 'minimo'
        ? Number(form.minimum_signatures) : null,
      p_require_password: form.require_password,
      p_responsible_id: form.responsible_id || userId,
      p_substitute_id: form.substitute_id || null,
      p_external_file_path: form.external_file_path || null,
      p_external_file_hash: null,
    }, `Coleta aberta para ${participantIds.length} pessoa(s). `
      + `Público: ${audienceDescription(form)}.`);
    if (result.ok) setCampaignForm(null);
  };

  const remind = async (campaign: SignatureCampaign) => {
    const check = canRemind(campaign);
    if (!check.ok) { toast(check.reason!, 'erro'); return; }
    const missing = participantsOf(campaign.id).filter(isPending).length;
    if (!missing) { toast('Ninguém faltando nesta coleta.', 'erro'); return; }
    if (mode === 'demo') {
      demoMutate((draft) => {
        const row = draft.campaigns.find((c) => c.id === campaign.id);
        if (!row) return 'Coleta não encontrada.';
        row.last_reminded_at = new Date().toISOString();
        demoEvent(draft, campaign.id, null, 'lembrete',
          `Lembrete para ${missing} faltante(s) no demo.`);
        return null;
      }, `Lembrete registrado para ${missing} faltante(s). `
        + 'No sistema real ele vira notificação interna.');
      return;
    }
    await rpc('signature_campaign_remind', { p_campaign_id: campaign.id },
      `Lembrete enviado para ${missing} faltante(s).`);
  };

  const exportStates = async (campaign: SignatureCampaign) => {
    if (!canExport) {
      toast('Exportar estados exige signatures.export (comando).', 'erro');
      return;
    }
    if (mode !== 'demo') {
      const result = await rpc('signature_log_export', {
        p_campaign_id: campaign.id,
        p_detail: 'Exportação CSV de estados da coleta, sem respostas.',
      });
      if (!result.ok) return;
    }
    downloadCsv(
      `coleta-${campaign.id.slice(0, 8)}-estados.csv`,
      ['Pessoa', 'Estado', 'Fluxo Gov', 'Prazo', 'Aberto em',
        'Baixou a cópia em', 'Subiu o assinado em', 'Assinado em',
        'Recusado em', 'Dispensado em'],
      participantsOf(campaign.id).map((participant) => [
        memberName(participant.member_id),
        PARTICIPANT_STATUS_LABEL[participant.status],
        participantFlowLabel(participant, state.signatures.find(
          (row) => row.participant_id === participant.id)),
        fmtDateTime(participantDeadline(participant, campaign)),
        participant.opened_at ? fmtDateTime(participant.opened_at) : '',
        participant.downloaded_at
          ? fmtDateTime(participant.downloaded_at) : '',
        participant.uploaded_at
          ? fmtDateTime(participant.uploaded_at) : '',
        participant.signed_at ? fmtDateTime(participant.signed_at) : '',
        participant.refused_at ? fmtDateTime(participant.refused_at) : '',
        participant.dispensed_at ? fmtDateTime(participant.dispensed_at) : '',
      ]));
    toast('CSV de estados baixado, sem respostas de campos.');
  };

  const viewResponses = async (campaign: SignatureCampaign) => {
    if (mode === 'demo') {
      const rows = participantsOf(campaign.id).map((participant) => {
        const response = state.responses.find(
          (r) => r.participant_id === participant.id && !r.is_draft);
        const answers: SignatureAnswers = {};
        for (const field of campaign.fields_snapshot) {
          if (field.visible_to_responsible === false
            && participant.member_id !== userId) continue;
          if (response && field.key in response.answers) {
            answers[field.key] = response.answers[field.key];
          }
        }
        return { participant, answers };
      }).filter((row) => Object.keys(row.answers).length);
      setResponsesView({ campaign, rows });
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    const rows: {
      participant: SignatureParticipant; answers: SignatureAnswers;
    }[] = [];
    for (const participant of participantsOf(campaign.id)) {
      if (participant.status !== 'assinado') continue;
      const { data: result, error } = await supabase.rpc(
        'signature_get_responses', { p_participant_id: participant.id });
      if (error) {
        setBusy(false);
        toast(isMissingAssinaturas(error) ? MISSING_ASSINATURAS : error.message,
          'erro');
        return;
      }
      const answers = (result && typeof result === 'object'
        && !Array.isArray(result))
        ? result as SignatureAnswers : {};
      if (Object.keys(answers).length) rows.push({ participant, answers });
    }
    setBusy(false);
    setResponsesView({ campaign, rows });
  };


  const registerExternal = async () => {
    if (!externalForm || !userId) return;
    if (externalForm.title.trim().length < 3) {
      toast('Dê um título ao documento externo.', 'erro');
      return;
    }
    if (!externalForm.member_id) {
      toast('Escolha quem assinou fora da plataforma.', 'erro');
      return;
    }
    if (!externalForm.file) {
      toast('Envie o arquivo assinado fora da plataforma.', 'erro');
      return;
    }
    const path = await uploadExternal(externalForm.file);
    if (!path) return;
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const campaignId = uid('coleta');
        const now = new Date().toISOString();
        draft.campaigns.unshift({
          id: campaignId, title: externalForm.title.trim(),
          category: externalForm.category, mode: 'coletivo',
          privacy_class: 'interno', status: 'encerrada',
          responsible_id: userId, deadline_at: now,
          completion_rule: 'manual', require_password: false,
          refuse_reason_required: false, show_signers: false,
          body_snapshot: '', fields_snapshot: [],
          verification_code: campaignId.slice(-8).toUpperCase(),
          source_kind: 'pdf_externo', external_file_path: path,
          closed_at: now, created_by: userId, created_at: now,
          updated_at: now,
        });
        draft.participants.push({
          id: uid('participacao'), campaign_id: campaignId,
          member_id: externalForm.member_id, status: 'assinado',
          signed_at: now, created_at: now, updated_at: now,
        });
        draft.files.unshift({
          id: uid('arquivo'), campaign_id: campaignId,
          participant_id: null, kind: 'externo_assinado',
          storage_path: path, created_by: userId, created_at: now,
        });
        demoEvent(draft, campaignId, null, 'externo_registrado',
          externalForm.note.trim()
          || 'Documento assinado fora registrado no demo.');
        return null;
      }, 'Documento externo assinado registrado.');
      if (ok) setExternalForm(null);
      return;
    }
    const result = await rpc('signature_register_external_signed', {
      p_title: externalForm.title.trim(),
      p_category: externalForm.category,
      p_member_ids: [externalForm.member_id],
      p_storage_path: path,
      p_sha256: null,
      p_note: externalForm.note.trim() || null,
    }, 'Documento externo assinado registrado.');
    if (result.ok) setExternalForm(null);
  };

  const runAction = async () => {
    if (!action || !userId) return;
    const campaign = campaignById.get(action.campaignId);
    if (!campaign) return;
    const participant = action.participantId
      ? state.participants.find((p) => p.id === action.participantId) : null;
    if ((action.kind === 'dispensar' || action.kind === 'anular'
      || action.kind === 'cancelar') && actionReason.trim().length < 3) {
      toast('Informe o motivo. Ele fica na trilha da coleta.', 'erro');
      return;
    }
    if (action.kind === 'prorrogar' && !actionValue) {
      toast('Informe o novo prazo.', 'erro');
      return;
    }
    if (action.kind === 'adicionar' && !actionValue) {
      toast('Escolha a pessoa para adicionar.', 'erro');
      return;
    }
    if (action.kind === 'retencao' && actionReason.trim().length < 3) {
      toast('A tratativa de retenção precisa de nota registrada.', 'erro');
      return;
    }
    const close = () => {
      setAction(null); setActionValue(''); setActionReason('');
    };
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const row = draft.campaigns.find((c) => c.id === campaign.id);
        if (!row) return 'Coleta não encontrada.';
        const person = participant
          ? draft.participants.find((p) => p.id === participant.id) : null;
        const now = new Date().toISOString();
        switch (action.kind) {
          case 'prorrogar':
            row.deadline_at = deadlineFromInput(actionValue);
            demoEvent(draft, row.id, null, 'prazo_prorrogado',
              `Novo prazo ${fmtDateTime(row.deadline_at)}.`);
            break;
          case 'dispensar':
            if (!person) return 'Participação não encontrada.';
            person.status = 'dispensado';
            person.dispensed_at = now;
            person.dispense_reason = actionReason.trim();
            demoEvent(draft, row.id, person.id, 'dispensado', actionReason);
            break;
          case 'anular':
            if (!person) return 'Participação não encontrada.';
            person.status = 'anulado';
            person.annulled_at = now;
            person.annul_reason = actionReason.trim();
            draft.signatures.forEach((signature) => {
              if (signature.participant_id === person.id) {
                signature.annulled_at = now;
              }
            });
            draft.participants.push({
              id: uid('participacao'), campaign_id: row.id,
              member_id: person.member_id, status: 'aguardando',
              created_at: now, updated_at: now,
            });
            demoEvent(draft, row.id, person.id, 'anulado', actionReason);
            break;
          case 'adicionar':
            if (draft.participants.some((p) => p.campaign_id === row.id
              && p.member_id === actionValue && p.status !== 'anulado')) {
              return 'Esta pessoa já participa da coleta.';
            }
            draft.participants.push({
              id: uid('participacao'), campaign_id: row.id,
              member_id: actionValue, status: 'aguardando',
              created_at: now, updated_at: now,
            });
            demoEvent(draft, row.id, null, 'participante_adicionado',
              actionReason || 'Pessoa adicionada pelo responsável.');
            break;
          case 'encerrar':
            row.status = 'encerrada';
            row.closed_at = now;
            draft.participants.forEach((p) => {
              if (p.campaign_id === row.id && isPending(p)) {
                p.status = 'expirado';
              }
            });
            demoEvent(draft, row.id, null, 'coleta_encerrada',
              'Coleta encerrada pelo responsável.');
            break;
          case 'cancelar':
            row.status = 'cancelada';
            row.cancel_reason = actionReason.trim();
            row.closed_at = now;
            draft.participants.forEach((p) => {
              if (p.campaign_id === row.id && isPending(p)) {
                p.status = 'cancelado';
              }
            });
            demoEvent(draft, row.id, null, 'coleta_cancelada', actionReason);
            break;
          case 'retencao':
            demoEvent(draft, row.id, null, 'retencao_revisada',
              actionReason.trim());
            break;
        }
        row.updated_at = now;
        return null;
      }, 'Ação registrada na coleta.');
      if (ok) close();
      return;
    }
    const calls: Record<ActionKind, [string, Record<string, unknown>, string]> = {
      prorrogar: ['signature_campaign_extend', {
        p_campaign_id: campaign.id,
        p_deadline_at: deadlineFromInput(actionValue),
      }, 'Prazo prorrogado com registro.'],
      dispensar: ['signature_campaign_dispense', {
        p_participant_id: participant?.id, p_reason: actionReason.trim(),
      }, 'Participação dispensada com motivo.'],
      anular: ['signature_campaign_annul', {
        p_participant_id: participant?.id, p_reason: actionReason.trim(),
      }, 'Participação anulada e nova participação aberta para a pessoa.'],
      adicionar: ['signature_campaign_add_participant', {
        p_campaign_id: campaign.id, p_member_id: actionValue,
        p_reason: actionReason.trim() || null,
      }, 'Pessoa adicionada à coleta com registro.'],
      encerrar: ['signature_campaign_close',
        { p_campaign_id: campaign.id }, 'Coleta encerrada.'],
      cancelar: ['signature_campaign_cancel', {
        p_campaign_id: campaign.id, p_reason: actionReason.trim(),
      }, 'Coleta cancelada com motivo. Quem já assinou fica no histórico.'],
      retencao: ['signature_retention_review', {
        p_campaign_id: campaign.id, p_note: actionReason.trim(),
      }, 'Tratativa de retenção registrada. Documento assinado não '
        + 'é apagado por botão comum.'],
    };
    const [name, args, success] = calls[action.kind];
    const result = await rpc(name, args, success);
    if (result.ok) close();
  };

  // ---- telas ---------------------------------------------------------------

  const header = tabHeader('documentos-assinaturas', tab);

  const renderParaAssinar = () => (
    <>
      {pendingRows.length === 0 ? (
        <CompactEmpty title="Nada esperando sua assinatura"
          hint="Quando uma coleta chamar você, baixe a cópia aqui, assine no Gov e suba a versão assinada." />
      ) : (
        <div className="grid gap-3">
          {pendingRows.map(({ participant, campaign }) => {
            const stateOfDeadline = deadlineState(
              participantDeadline(participant, campaign), campaign.status);
            return (
              <article key={participant.id} className={`${cardCls} p-4`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <h2 className="font-title text-lg leading-tight">
                      {campaign.title}
                    </h2>
                    <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                      {MODE_LABEL[campaign.mode]} · responsável{' '}
                      {memberName(campaign.responsible_id)} · prazo{' '}
                      {fmtDateTime(participantDeadline(participant, campaign))}
                    </p>
                    <p className="mt-1 text-sm font-semibold">
                      {participantFlowLabel(participant)}
                    </p>
                    {(stateOfDeadline === 'atrasado'
                      || stateOfDeadline === 'vence_hoje'
                      || participant.status === 'preenchendo') && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(stateOfDeadline === 'atrasado'
                          || stateOfDeadline === 'vence_hoje') && (
                          <Pill tone={stateOfDeadline === 'atrasado'
                            ? 'red' : 'yellow'}>
                            {DEADLINE_LABEL[stateOfDeadline]}
                          </Pill>
                        )}
                        {participant.downloaded_at && (
                          <Pill tone="yellow">
                            Baixou, falta subir o assinado
                          </Pill>
                        )}
                      </div>
                    )}
                  </div>
                  <button type="button" className={btnPrimary}
                    onClick={() => void openSigning(participant.id)}>
                    <FileSignature size={16} aria-hidden />
                    {participant.downloaded_at
                      ? 'Subir versão assinada'
                      : 'Baixar, assinar no Gov e subir'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );

  const myConcluded = myRows.filter(
    (row) => isConcluded(row.participant));
  const myFiltered = myConcluded.filter(({ participant, campaign }) => {
    if (myFilter === 'assinados' && participant.status !== 'assinado') {
      return false;
    }
    if (myFilter === 'recusados_dispensados'
      && !['recusado', 'dispensado'].includes(participant.status)) {
      return false;
    }
    return matchesSearch(
      `${campaign.title} ${campaign.category} `
      + `${new Date(campaign.created_at).getFullYear()}`,
      myQuery);
  }).sort((a, b) => b.campaign.created_at.localeCompare(a.campaign.created_at));

  const renderMeusDocumentos = () => (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-56">
          <span className="sr-only">Buscar nos meus documentos</span>
          <Search size={16} aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-600 dark:text-neutral-400" />
          <input className={`${inputCls} pl-9`} value={myQuery}
            placeholder="Buscar por título, categoria ou ano"
            aria-label="Buscar nos meus documentos"
            onChange={(e) => setMyQuery(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-1.5" role="group"
          aria-label="Recorte dos meus documentos">
          {([
            ['todos', 'Todos'],
            ['assinados', 'Assinados'],
            ['recusados_dispensados', 'Recusados e dispensados'],
          ] as const).map(([value, label]) => (
            <button key={value} type="button"
              className={chipCls(myFilter === value)}
              aria-pressed={myFilter === value}
              onClick={() => setMyFilter(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {myFiltered.length === 0 ? (
        <CompactEmpty title="Nenhum documento concluído neste recorte"
          hint="Assinados, recusas e dispensas seus ficam guardados aqui. Pendências ficam em Para assinar." />
      ) : (
        <div className="grid gap-3">
          {myFiltered.map(({ participant, campaign }) => (
            <article key={participant.id} className={`${cardCls} p-4`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-64">
                  <h2 className="font-title text-lg leading-tight">
                    {campaign.title}
                  </h2>
                  <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                    {MODE_LABEL[campaign.mode]} · coleta{' '}
                    {CAMPAIGN_STATUS_LABEL[campaign.status].toLowerCase()}
                    {participant.signed_at
                      ? ` · assinado em ${fmtDateTime(participant.signed_at)}` : ''}
                    {campaign.verification_code
                      ? ` · código ${campaign.verification_code}` : ''}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Pill tone={STATUS_TONE[participant.status]}>
                      {PARTICIPANT_STATUS_LABEL[participant.status]}
                    </Pill>
                    {(() => {
                      const signature = state.signatures.find(
                        (row) => row.participant_id === participant.id);
                      return signature ? (
                        <Pill tone="neutral">
                          {METHOD_LABEL[signature.method]}
                        </Pill>
                      ) : null;
                    })()}
                  </div>
                  <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
                    {participantFlowLabel(participant, state.signatures.find(
                      (row) => row.participant_id === participant.id))}
                    {participant.downloaded_at
                      ? ` · baixou em ${fmtDateTime(participant.downloaded_at)}`
                      : ''}
                    {participant.uploaded_at
                      ? ` · subiu em ${fmtDateTime(participant.uploaded_at)}`
                      : ''}
                  </p>
                  {participant.refusal_reason && (
                    <p className="mt-2 text-sm">Motivo da recusa: {participant.refusal_reason}</p>
                  )}
                  {participant.dispense_reason && (
                    <p className="mt-2 text-sm">Motivo da dispensa: {participant.dispense_reason}</p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(() => {
                    const signedFile = state.files.find(
                      (f) => f.participant_id === participant.id
                        && f.kind === 'assinado_gov');
                    return signedFile ? (
                      <button type="button" className={btnPrimary}
                        onClick={() => void downloadSignedFile(signedFile)}>
                        <Download size={16} aria-hidden />
                        Baixar assinado do Gov
                      </button>
                    ) : null;
                  })()}
                  {(participant.status === 'assinado'
                    || campaign.mode === 'coletivo') && (
                    <button type="button" className={btnGhost} disabled={busy}
                      onClick={() => void downloadPdf(campaign, participant.id)}>
                      <Download size={16} aria-hidden /> PDF de conferência
                    </button>
                  )}
                  {campaign.external_file_path && (
                    <button type="button" className={btnGhost}
                      onClick={() => void downloadExternalBase(campaign)}>
                      <FileText size={16} aria-hidden /> Cópia base externa
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );

  const selectedCampaign = selectedCampaignId
    ? campaignById.get(selectedCampaignId) ?? null : null;
  const campaignCounts = {
    abertas: managedCampaigns.filter((c) => c.status === 'aberta').length,
    encerradas: managedCampaigns.filter((c) => c.status !== 'aberta').length,
    todas: managedCampaigns.length,
  };
  const visibleCampaigns = managedCampaigns
    .filter((campaign) => campaignFilter === 'todas'
      || (campaignFilter === 'abertas'
        ? campaign.status === 'aberta' : campaign.status !== 'aberta'))
    .sort((a, b) => (a.status === 'aberta' ? 0 : 1)
      - (b.status === 'aberta' ? 0 : 1)
      || b.created_at.localeCompare(a.created_at));

  const renderColetas = () => (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" className={btnPrimary}
          onClick={() => openNewCampaign()}>
          <Plus size={16} aria-hidden /> Nova coleta
        </button>
        <button type="button" className={btnGhost}
          onClick={() => setExternalForm({
            title: '', category: 'Termo', member_id: userId ?? '',
            note: '', file: null,
          })}>
          <Upload size={16} aria-hidden /> Registrar externo assinado
        </button>
        <div className="flex flex-wrap gap-1.5" role="group"
          aria-label="Filtro de coletas">
          {([
            ['abertas', `Abertas (${campaignCounts.abertas})`],
            ['encerradas', `Encerradas (${campaignCounts.encerradas})`],
            ['todas', `Todas (${campaignCounts.todas})`],
          ] as const).map(([value, label]) => (
            <button key={value} type="button"
              className={chipCls(campaignFilter === value)}
              aria-pressed={campaignFilter === value}
              onClick={() => setCampaignFilter(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {visibleCampaigns.length === 0 ? (
        <CompactEmpty
          title={campaignFilter === 'abertas'
            ? 'Nenhuma coleta aberta sob sua condução'
            : 'Nenhuma coleta neste recorte'}
          hint="Abra uma coleta a partir de um modelo ativo ou de um PDF externo. Encerradas ficam no filtro ao lado, com repetir coleta no menu." />
      ) : (
        <div className="grid gap-3">
          {visibleCampaigns.map((campaign) => {
            // Quem criou e indicou outro responsavel acompanha e
            // baixa os assinados, sem comandar a coleta.
            const canManageThis = canManageAll
              || campaign.responsible_id === userId
              || campaign.substitute_id === userId;
            const progress = campaignProgress(participantsOf(campaign.id));
            const reached = completionReached(campaign, progress);
            const percent = progressPercent(progress);
            const primary = campaign.status !== 'aberta'
              ? {
                label: 'PDF de conferência',
                onClick: () => void downloadPdf(campaign),
              }
              : reached || progress.pendentes === 0
                ? {
                  label: 'Encerrar coleta',
                  onClick: () => setAction(
                    { kind: 'encerrar', campaignId: campaign.id }),
                }
                : {
                  label: `Lembrar faltantes (${progress.pendentes})`,
                  onClick: () => void remind(campaign),
                };
            const menuItems = !canManageThis ? [] : [
              ...(campaign.status === 'aberta' ? [
                ...(progress.pendentes > 0 && primary.label.startsWith('Encerrar')
                  ? [{
                    label: `Lembrar faltantes (${progress.pendentes})`,
                    onClick: () => void remind(campaign),
                  }] : []),
                {
                  label: 'Prorrogar prazo',
                  onClick: () => {
                    setAction({ kind: 'prorrogar', campaignId: campaign.id });
                    setActionValue(deadlineInputValue(campaign.deadline_at));
                  },
                },
                {
                  label: 'Adicionar pessoa',
                  onClick: () => setAction(
                    { kind: 'adicionar', campaignId: campaign.id }),
                },
                ...(primary.label.startsWith('Lembrar') ? [{
                  label: 'Encerrar coleta',
                  onClick: () => setAction(
                    { kind: 'encerrar', campaignId: campaign.id }),
                }] : []),
                {
                  label: 'Cancelar com motivo',
                  onClick: () => setAction(
                    { kind: 'cancelar', campaignId: campaign.id }),
                },
                {
                  label: 'PDF de conferência parcial',
                  onClick: () => void downloadPdf(campaign),
                },
              ] : [
                ...(campaign.template_id ? [{
                  label: 'Repetir coleta',
                  onClick: () => openRepeatCampaign(campaign),
                }] : []),
              ]),
              {
                label: 'Ver respostas permitidas',
                onClick: () => void viewResponses(campaign),
              },
              ...(canExport ? [{
                label: 'Exportar CSV de estados',
                onClick: () => void exportStates(campaign),
              }] : []),
              ...(campaign.external_file_path ? [{
                label: 'PDF externo base',
                onClick: () => void downloadExternalBase(campaign),
              }] : []),
              {
                label: 'Revisar retenção',
                onClick: () => setAction(
                  { kind: 'retencao', campaignId: campaign.id }),
              },
            ];
            const people = sortParticipantsForProgress(
              participantsOf(campaign.id), memberName)
              .filter((participant) => {
                if (peopleFilter === 'faltantes'
                  && !isPending(participant)) return false;
                if (peopleFilter === 'assinados'
                  && participant.status !== 'assinado') return false;
                return matchesSearch(
                  memberName(participant.member_id), peopleQuery);
              });
            return (
              <article key={campaign.id} className={`${cardCls} p-4`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <h2 className="font-title text-lg leading-tight">
                      {campaign.title}
                    </h2>
                    <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                      {progress.assinados} de {progress.total} subiram o assinado ·
                      {progress.baixados} baixaram e faltam subir ·
                      faltam {progress.pendentes} · recusas {progress.recusados} ·
                      dispensas {progress.dispensados} · prazo{' '}
                      {fmtDateTime(campaign.deadline_at)} · responsável{' '}
                      {memberName(campaign.responsible_id)}
                      {campaign.retention_until
                        ? ` · guarda até ${fmtDateTime(campaign.retention_until)}`
                        : ''}
                    </p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-700"
                      role="progressbar" aria-valuenow={percent}
                      aria-valuemin={0} aria-valuemax={100}
                      aria-label={`Progresso: ${percent}% assinado`}>
                      <div className="h-full rounded-full bg-yellow-400"
                        style={{ width: `${percent}%` }} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Pill tone={STATUS_TONE[campaign.status]}>
                        {CAMPAIGN_STATUS_LABEL[campaign.status]}
                      </Pill>
                      <Pill tone="neutral">{MODE_LABEL[campaign.mode]}</Pill>
                      <Pill tone="neutral">
                        {COMPLETION_RULE_LABEL[campaign.completion_rule]}
                      </Pill>
                      {reached && (
                        <Pill tone="green">Regra de conclusão atingida</Pill>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canManageThis && (
                      <button type="button" className={btnPrimary}
                        disabled={busy} onClick={primary.onClick}>
                        {primary.label}
                      </button>
                    )}
                    <button type="button" className={btnGhost}
                      aria-expanded={selectedCampaignId === campaign.id}
                      onClick={() => {
                        setSelectedCampaignId(
                          selectedCampaignId === campaign.id
                            ? null : campaign.id);
                        setPeopleQuery('');
                        setPeopleFilter('todos');
                      }}>
                      <ClipboardList size={16} aria-hidden />
                      {selectedCampaignId === campaign.id ? 'Fechar' : 'Pessoas'}
                    </button>
                    {menuItems.length > 0 && (
                    <ActionMenu
                      label={`Mais ações da coleta ${campaign.title}`}
                      open={menuCampaignId === campaign.id}
                      onToggle={() => setMenuCampaignId(
                        menuCampaignId === campaign.id ? null : campaign.id)}
                      items={menuItems} />
                    )}
                  </div>
                </div>
                {selectedCampaign?.id === campaign.id && (
                  <div className="mt-4 border-t border-neutral-200 pt-4 dark:border-carbon-700">
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <label className="relative min-w-0 flex-1 basis-52">
                        <span className="sr-only">Buscar pessoa na coleta</span>
                        <Search size={16} aria-hidden
                          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-600 dark:text-neutral-400" />
                        <input className={`${inputCls} pl-9`}
                          value={peopleQuery}
                          placeholder="Buscar pessoa"
                          aria-label="Buscar pessoa na coleta"
                          onChange={(e) => setPeopleQuery(e.target.value)} />
                      </label>
                      <div className="flex flex-wrap gap-1.5" role="group"
                        aria-label="Filtro de pessoas da coleta">
                        {([
                          ['faltantes', 'Faltantes'],
                          ['assinados', 'Assinados'],
                          ['todos', 'Todos'],
                        ] as const).map(([value, label]) => (
                          <button key={value} type="button"
                            className={chipCls(peopleFilter === value)}
                            aria-pressed={peopleFilter === value}
                            onClick={() => setPeopleFilter(value)}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <p className="mb-2 text-xs text-neutral-600 dark:text-neutral-400">
                      Progresso por pessoa mostra quem baixou a cópia,
                      quem subiu o assinado e quem falta, faltantes
                      primeiro. Quem já subiu tem o botão para baixar
                      a versão assinada. Resposta de campo pessoal não
                      aparece nesta lista.
                    </p>
                    {people.length === 0 ? (
                      <p className="text-sm text-neutral-600 dark:text-neutral-400">
                        Nenhuma pessoa neste recorte.
                      </p>
                    ) : (
                      <ul className="grid gap-2">
                        {people.map((participant) => (
                          <li key={participant.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                            <div className="min-w-0">
                              <span className="font-semibold">
                                {memberName(participant.member_id)}
                              </span>
                              <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                                {participantFlowLabel(participant,
                                  state.signatures.find(
                                    (row) => row.participant_id
                                      === participant.id))}
                                {participant.downloaded_at
                                  ? ` · baixou em ${fmtDateTime(participant.downloaded_at)}`
                                  : ''}
                                {participant.uploaded_at
                                  ? ` · subiu em ${fmtDateTime(participant.uploaded_at)}`
                                  : participant.signed_at
                                    ? ` · assinado em ${fmtDateTime(participant.signed_at)}`
                                    : participant.opened_at
                                      ? ` · abriu em ${fmtDateTime(participant.opened_at)}`
                                      : ''}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Pill tone={STATUS_TONE[participant.status]}>
                                {PARTICIPANT_STATUS_LABEL[participant.status]}
                              </Pill>
                              {(() => {
                                const signedFile = state.files.find(
                                  (f) => f.participant_id === participant.id
                                    && f.kind === 'assinado_gov');
                                return signedFile ? (
                                  <button type="button" className={btnGhost}
                                    onClick={() => void downloadSignedFile(
                                      signedFile)}>
                                    <Download size={15} aria-hidden />
                                    Assinado do Gov
                                  </button>
                                ) : null;
                              })()}
                              {canManageThis
                                && campaign.status === 'aberta'
                                && isPending(participant) && (
                                <button type="button" className={btnGhost}
                                  onClick={() => setAction({
                                    kind: 'dispensar',
                                    campaignId: campaign.id,
                                    participantId: participant.id,
                                  })}>
                                  Dispensar
                                </button>
                              )}
                              {canManageThis
                                && campaign.status === 'aberta'
                                && participant.status === 'assinado' && (
                                <button type="button" className={btnGhost}
                                  onClick={() => setAction({
                                    kind: 'anular',
                                    campaignId: campaign.id,
                                    participantId: participant.id,
                                  })}>
                                  Anular participação
                                </button>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </>
  );

  const visibleTemplates = state.templates.filter((template) => {
    if (templateStatus !== 'todos'
      && template.status !== templateStatus) return false;
    return matchesSearch(
      `${template.title} ${template.category}`, templateQuery);
  });

  const renderModelos = () => (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" className={btnPrimary} onClick={openNewTemplate}>
          <Plus size={16} aria-hidden /> Novo modelo
        </button>
        <label className="relative min-w-0 flex-1 basis-52">
          <span className="sr-only">Buscar modelo</span>
          <Search size={16} aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-600 dark:text-neutral-400" />
          <input className={`${inputCls} pl-9`} value={templateQuery}
            placeholder="Buscar por título ou categoria"
            aria-label="Buscar modelo"
            onChange={(e) => setTemplateQuery(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-1.5" role="group"
          aria-label="Filtro de modelos por estado">
          {([
            ['todos', 'Todos'],
            ['rascunho', 'Rascunhos'],
            ['ativo', 'Ativos'],
            ['arquivado', 'Arquivados'],
          ] as const).map(([value, label]) => (
            <button key={value} type="button"
              className={chipCls(templateStatus === value)}
              aria-pressed={templateStatus === value}
              onClick={() => setTemplateStatusFilter(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {visibleTemplates.length === 0 ? (
        <CompactEmpty title="Nenhum modelo neste recorte"
          hint="Modelo nasce como rascunho, com texto e campos, e só abre coleta depois de ativo. Os modelos de partida ficam em Rascunhos, para revisar." />
      ) : (
        <div className="grid gap-3">
          {visibleTemplates.map((template) => {
            const versions = state.versions
              .filter((v) => v.template_id === template.id)
              .sort((a, b) => b.version_number - a.version_number);
            const current = versions[0];
            const older = versions.slice(1);
            return (
              <article key={template.id} className={`${cardCls} p-4`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <h2 className="font-title text-lg leading-tight">
                      {template.title}
                    </h2>
                    <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                      {template.category} ·{' '}
                      {template.mode === 'ambos' ? 'individual ou coletivo'
                        : MODE_LABEL[template.mode]} ·{' '}
                      {PRIVACY_LABEL[template.privacy_class]} ·{' '}
                      {retentionLabel(template.retention_days
                        ?? retentionDefaultDays(template.category))}
                      {template.default_deadline_days
                        ? ` · prazo padrão de ${template.default_deadline_days} dias`
                        : ''}
                      {current
                        ? ` · versão atual v${current.version_number}, ${current.fields.length} campos, ${fmtDateTime(current.created_at)}`
                        : ' · sem versão'}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Pill tone={STATUS_TONE[template.status]}>
                        {TEMPLATE_STATUS_LABEL[template.status]}
                      </Pill>
                      {template.is_starter
                        && template.status === 'rascunho' && (
                        <Pill tone="yellow">
                          Ponto de partida, revisar antes de ativar
                        </Pill>
                      )}
                      {template.show_signers && (
                        <Pill tone="neutral">Mostra signatários</Pill>
                      )}
                      {template.refuse_reason_required && (
                        <Pill tone="neutral">Recusa exige motivo</Pill>
                      )}
                    </div>
                    {older.length > 0 && (
                      <div className="mt-2">
                        <button type="button" className={btnGhost}
                          aria-expanded={expandedVersionsId === template.id}
                          onClick={() => setExpandedVersionsId(
                            expandedVersionsId === template.id
                              ? null : template.id)}>
                          {expandedVersionsId === template.id
                            ? 'Esconder versões anteriores'
                            : `Versões anteriores (${older.length})`}
                        </button>
                        {expandedVersionsId === template.id && (
                          <ul className="mt-2 grid gap-1 text-sm text-neutral-600 dark:text-neutral-400">
                            {older.map((version) => (
                              <li key={version.id}>
                                v{version.version_number} ·{' '}
                                {version.fields.length} campos ·{' '}
                                {fmtDateTime(version.created_at)}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {template.status === 'ativo' ? (
                      <button type="button" className={btnPrimary}
                        onClick={() => openNewCampaign(template.id)}>
                        Nova coleta
                      </button>
                    ) : (
                      <button type="button" className={btnPrimary}
                        disabled={busy}
                        onClick={() => void setTemplateStatus(template, 'ativo')}>
                        Ativar
                      </button>
                    )}
                    <ActionMenu
                      label={`Mais ações do modelo ${template.title}`}
                      open={menuTemplateId === template.id}
                      onToggle={() => setMenuTemplateId(
                        menuTemplateId === template.id ? null : template.id)}
                      items={[
                        {
                          label: 'Nova versão',
                          onClick: () => openNewVersion(template),
                        },
                        {
                          label: 'Duplicar como rascunho',
                          onClick: () => void duplicateTemplate(template),
                        },
                        ...(template.status === 'ativo' ? [{
                          label: 'Voltar para rascunho',
                          onClick: () => void setTemplateStatus(
                            template, 'rascunho'),
                        }] : []),
                        ...(template.status !== 'arquivado' ? [{
                          label: 'Arquivar',
                          onClick: () => void setTemplateStatus(
                            template, 'arquivado'),
                        }] : []),
                      ]} />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );

  // ---- modais --------------------------------------------------------------

  const actionTitles: Record<ActionKind, string> = {
    prorrogar: 'Prorrogar prazo',
    dispensar: 'Dispensar participação',
    anular: 'Anular participação',
    adicionar: 'Adicionar pessoa à coleta',
    encerrar: 'Encerrar coleta',
    cancelar: 'Cancelar coleta',
    retencao: 'Revisar retenção da coleta',
  };

  const updateTemplateField = (index: number, patch: Partial<SignatureField>) => {
    setTemplateForm((form) => form ? {
      ...form,
      fields: form.fields.map((field, i) =>
        i === index ? { ...field, ...patch } : field),
    } : form);
  };

  const audienceRefOptions = (form: CampaignForm) => {
    switch (form.audience_kind) {
      case 'subsistema':
        return data.subsystems.map((s) => ({ id: s.id, label: s.name }));
      case 'nucleo':
        return gestaoNucleos.map((n) => ({ id: n.id, label: n.name }));
      case 'cargo':
        return ['capitania', 'vice-capitania', 'gerente',
          'lider_subsistema', 'membro', 'trainee', 'orientador']
          .map((role) => ({ id: role, label: roleLabel(role) }));
      case 'temporada_ingresso':
        return data.seasons.map((s) => ({
          id: s.id, label: `${s.name} (${s.year})`,
        }));
      case 'competicao':
        return data.competitions.map((c) => ({ id: c.id, label: c.name }));
      default:
        return [];
    }
  };

  return (
    <div>
      <PageHeader {...header} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        {mode === 'demo' ? (
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Modo demonstração: dados sintéticos marcados, guardados
            só neste navegador.
          </p>
        ) : <span />}
        <button type="button" className={btnGhost}
          onClick={() => { setVerifyResult(null); setVerifyOpen(true); }}>
          <ShieldCheck size={16} aria-hidden /> Verificar código
        </button>
      </div>
      {loadError && (
        <div className={`${warnCls} mb-4`} role="alert">{loadError}</div>
      )}
      {loading ? (
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Carregando documentos e assinaturas...
        </p>
      ) : tab === 'para-assinar' ? renderParaAssinar()
        : tab === 'meus-documentos' ? renderMeusDocumentos()
          : tab === 'coletas' ? renderColetas()
            : renderModelos()}

      {/* Baixar cópia, assinar no Gov e subir: leitura cheia */}
      <Modal open={Boolean(signingRow)} wide
        title={signingRow?.campaign.title ?? 'Documento'}
        onClose={() => setSigningId(null)}>
        {signingRow && (
          <div className="grid gap-4">
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              {MODE_LABEL[signingRow.campaign.mode]} · responsável{' '}
              {memberName(signingRow.campaign.responsible_id)} · prazo{' '}
              {fmtDateTime(participantDeadline(
                signingRow.participant, signingRow.campaign))}
              {signingRow.campaign.mode === 'coletivo'
                && !signingRow.campaign.show_signers
                ? ' · você vê o texto comum e a sua linha; a lista completa é do responsável'
                : ''}
            </p>
            {signingRow.campaign.instruction && (
              <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                {signingRow.campaign.instruction}
              </p>
            )}
            {signingRow.campaign.body_snapshot
              && !(signingRow.campaign.source_kind === 'pdf_externo'
                && signingRow.campaign.body_snapshot.trim()
                  === EXTERNAL_PDF_BODY) ? (
              <>
                <div className="whitespace-pre-wrap rounded-lg border border-neutral-200 p-3 text-sm leading-relaxed dark:border-carbon-700">
                  {signingRow.campaign.body_snapshot}
                </div>
                {signingRow.campaign.external_file_path && (
                  <button type="button" className={`${btnGhost} justify-self-start`}
                    onClick={() => void downloadExternalBase(
                      signingRow.campaign)}>
                    <FileText size={16} aria-hidden /> Abrir PDF anexado
                  </button>
                )}
              </>
            ) : (
              <div className="flex flex-col gap-2 rounded-lg border border-neutral-200 p-3 text-sm dark:border-carbon-700 sm:flex-row sm:items-center sm:justify-between">
                <span>Documento externo em PDF.</span>
                {signingRow.campaign.external_file_path && (
                  <button type="button" className={`${btnGhost} w-full sm:w-auto`}
                    onClick={() => void downloadExternalBase(
                      signingRow.campaign)}>
                    <FileText size={16} aria-hidden /> Abrir PDF anexado
                  </button>
                )}
              </div>
            )}
            {signersList && (
              <details className="rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                <summary className="cursor-pointer text-sm font-semibold">
                  Quem já subiu o assinado ({signersList.filter(
                    (row) => row.status === 'assinado').length} de{' '}
                  {signersList.length})
                </summary>
                <ul className="mt-2 grid gap-1 text-sm">
                  {signersList.map((row) => (
                    <li key={row.member_id}
                      className="flex flex-wrap items-center justify-between gap-2">
                      <span>{memberName(row.member_id)}</span>
                      <Pill tone={STATUS_TONE[row.status]}>
                        {PARTICIPANT_STATUS_LABEL[
                          row.status as keyof typeof PARTICIPANT_STATUS_LABEL]
                          ?? row.status}
                      </Pill>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                  A lista mostra só nome e estado, porque o modelo
                  ligou mostrar signatários. Respostas não aparecem.
                </p>
              </details>
            )}
            {signingRow.campaign.fields_snapshot.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {signingRow.campaign.fields_snapshot.map((field) => (
                  <div key={field.key}
                    className={field.type === 'texto_longo' ? 'sm:col-span-2' : ''}>
                    <AnswerField field={field} value={answers[field.key]}
                      onChange={(value) => {
                        answersDirtyRef.current = true;
                        setAnswers(
                          (current) => ({ ...current, [field.key]: value }));
                      }} />
                  </div>
                ))}
              </div>
            )}
            {signingRow.campaign.fields_snapshot.length > 0
              && (draftSaveError || draftSavedAt) && (
              <p className="text-xs text-neutral-600 dark:text-neutral-400"
                role="status">
                {draftSaveError
                  ? 'Não foi possível salvar o rascunho agora. Confira a conexão antes de fechar.'
                  : `Rascunho salvo às ${draftSavedAt?.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`}
              </p>
            )}
            <ol className="grid gap-2 text-sm">
              <li className="flex flex-col gap-2 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700 sm:flex-row sm:items-center sm:justify-between">
                <span className="flex min-w-0 items-start gap-3">
                  <span aria-hidden className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${signingRow.participant.downloaded_at ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-neutral-200 text-neutral-700 dark:bg-carbon-700 dark:text-neutral-200'}`}>
                    {signingRow.participant.downloaded_at
                      ? <Check size={15} aria-hidden /> : '1'}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold">Baixar a cópia</span>
                    {signingRow.participant.downloaded_at && (
                      <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                        Baixada em {fmtDateTime(
                          signingRow.participant.downloaded_at)}
                        {signingRow.campaign.fields_snapshot.length > 0
                          ? '. Se mudar um campo, baixe de novo: a cópia antiga não vale mais.'
                          : ''}
                      </span>
                    )}
                  </span>
                </span>
                <button type="button" className={`${btnPrimary} w-full shrink-0 sm:w-auto`}
                  disabled={busy}
                  onClick={() => void downloadCopy()}>
                  <Download size={16} aria-hidden />
                  {signingRow.participant.downloaded_at
                    ? 'Baixar de novo' : 'Baixar cópia'}
                </button>
              </li>
              <li className="flex flex-col gap-2 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700 sm:flex-row sm:items-center sm:justify-between">
                <span className="flex min-w-0 items-start gap-3">
                  <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-neutral-200 text-xs font-bold text-neutral-700 dark:bg-carbon-700 dark:text-neutral-200">2</span>
                  <span className="min-w-0">
                    <span className="block font-semibold">Assinar no Gov</span>
                    <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                      Conta prata ou ouro
                    </span>
                  </span>
                </span>
                <a className={`${btnGhost} w-full shrink-0 sm:w-auto`}
                  href={GOV_BR_ASSINADOR_URL}
                  target="_blank" rel="noopener noreferrer">
                  <FileSignature size={16} aria-hidden />
                  Abrir o assinador do Gov
                </a>
              </li>
              <li className="flex flex-col gap-2 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700 sm:flex-row sm:items-center sm:justify-between">
                <span className="flex min-w-0 items-start gap-3">
                  <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-neutral-200 text-xs font-bold text-neutral-700 dark:bg-carbon-700 dark:text-neutral-200">3</span>
                  <span className="min-w-0">
                    <span className="block font-semibold">Subir o PDF assinado</span>
                    <span className="block break-all text-xs text-neutral-600 dark:text-neutral-400">
                      {signedFile ? signedFile.name
                        : 'Nenhum arquivo escolhido'}
                    </span>
                  </span>
                </span>
                <label className={`${btnGhost} w-full shrink-0 cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-calango sm:w-auto`}>
                  <Upload size={16} aria-hidden /> Escolher arquivo
                  <input className="sr-only" type="file"
                    accept="application/pdf,.pdf"
                    aria-label="PDF assinado baixado do Gov"
                    onChange={(e) => setSignedFile(
                      e.target.files?.[0] ?? null)} />
                </label>
              </li>
            </ol>
            <details className="rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
              <summary className="cursor-pointer font-semibold">
                Detalhes da versão
              </summary>
              <ul className="mt-2 grid gap-0.5 text-neutral-700 dark:text-neutral-300">
                <li>Quem assina: {currentUser?.full_name}</li>
                <li>
                  Versão:{' '}
                  {state.versions.find(
                    (v) => v.id === signingRow.campaign.template_version_id)
                    ? `v${state.versions.find(
                      (v) => v.id === signingRow.campaign.template_version_id)?.version_number} do modelo`
                    : 'texto congelado na abertura da coleta'}
                  {' '}· resumo {shortHash(signingRow.campaign.content_hash)}
                </li>
              </ul>
              <p className="mt-2 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                {DECLARACAO_CURTA}
              </p>
            </details>
            <label className="flex min-h-10 items-start gap-2 text-sm font-semibold">
              <input type="checkbox" className="mt-1 h-4 w-4 shrink-0"
                checked={acceptance}
                onChange={(e) => setAcceptance(e.target.checked)} />
              <span>{ACEITE_TEXTO}</span>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={btnPrimary} disabled={busy}
                onClick={() => void uploadSigned()}>
                <Upload size={16} aria-hidden /> Subir versão assinada
              </button>
              <button type="button" className={btnGhost}
                onClick={() => setSigningId(null)}>
                Fechar
              </button>
              {!showRefuse && (
                <button type="button"
                  className="ml-auto text-sm font-semibold text-neutral-600 underline dark:text-neutral-400"
                  onClick={() => setShowRefuse(true)}>
                  Não vou assinar
                </button>
              )}
            </div>
            {showRefuse && (
              <div className="grid gap-2">
                <Field label={signingRow.campaign.refuse_reason_required
                  ? 'Motivo da recusa (obrigatório neste modelo, fica registrado)'
                  : 'Motivo da recusa (opcional, fica registrado)'}>
                  <textarea className={inputCls} rows={2}
                    value={refuseReason}
                    onChange={(e) => setRefuseReason(e.target.value)} />
                </Field>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={btnGhost} disabled={busy}
                    onClick={() => void refuse()}>
                    Confirmar recusa
                  </button>
                  <button type="button" className={btnGhost}
                    onClick={() => setShowRefuse(false)}>
                    Voltar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Nova coleta em dois passos: documento, depois público */}
      <Modal open={Boolean(campaignForm)} wide
        title={campaignForm?.repeat_of_title
          ? 'Repetir coleta' : 'Nova coleta'}
        onClose={() => setCampaignForm(null)}>
        {campaignForm && (() => {
          const template = state.templates
            .find((t) => t.id === campaignForm.template_id);
          const audienceIds = campaignAudienceIds(campaignForm);
          const audienceNames = audienceIds
            .map((id) => memberName(id))
            .sort((a, b) => a.localeCompare(b, 'pt-BR'));
          const stepOneError = campaignForm.source === 'modelo'
            && !campaignForm.template_id
            ? 'Escolha um modelo ativo para continuar.'
            : campaignForm.source === 'pdf_externo'
              && !campaignForm.external_file_path
              ? 'Envie o PDF externo para continuar.'
              : !campaignForm.title.trim()
                ? 'Dê um título à coleta para continuar.'
                : !campaignForm.deadline
                  ? 'Informe o prazo para continuar.'
                  : campaignForm.completion_rule === 'prazo'
                    && deadlineFromInput(campaignForm.deadline)
                      <= new Date().toISOString()
                    ? 'Regra por prazo precisa de prazo futuro.'
                    : null;
          return (
          <div className="grid gap-3">
            <p className="text-sm font-semibold" role="status">
              Passo {campaignStep} de 2: {campaignStep === 1
                ? 'documento' : 'público e conferência'}
            </p>
            {campaignForm.repeat_of_title && (
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Repetindo “{campaignForm.repeat_of_title}” com o mesmo
                modelo na versão atual. O público anterior vem
                pré-selecionado no passo 2 para você ajustar, e o
                prazo é novo.
              </p>
            )}
            {campaignStep === 1 && (
              <>
                <div className="flex flex-wrap gap-2" role="group"
                  aria-label="Origem da coleta">
                  <button type="button"
                    className={chipCls(campaignForm.source === 'modelo')}
                    aria-pressed={campaignForm.source === 'modelo'}
                    onClick={() => setCampaignForm(
                      { ...campaignForm, source: 'modelo' })}>
                    A partir de modelo
                  </button>
                  <button type="button"
                    className={chipCls(campaignForm.source === 'pdf_externo')}
                    aria-pressed={campaignForm.source === 'pdf_externo'}
                    onClick={() => setCampaignForm(
                      { ...campaignForm, source: 'pdf_externo' })}>
                    PDF externo para baixar e assinar no Gov
                  </button>
                </div>
                {campaignForm.source === 'modelo' ? (
                  <>
                    <Field label="Modelo ativo">
                      <select className={inputCls}
                        value={campaignForm.template_id}
                        onChange={(e) => {
                          const chosen = state.templates
                            .find((t) => t.id === e.target.value);
                          const deadline = new Date(Date.now()
                            + (chosen?.default_deadline_days ?? 7)
                              * 24 * 60 * 60 * 1000);
                          setCampaignForm({
                            ...campaignForm, template_id: e.target.value,
                            title: chosen?.title ?? campaignForm.title,
                            category: chosen?.category
                              ?? campaignForm.category,
                            privacy_class: chosen?.privacy_class
                              ?? campaignForm.privacy_class,
                            mode: chosen && chosen.mode !== 'ambos'
                              ? chosen.mode : campaignForm.mode,
                            deadline: deadlineInputValue(
                              deadline.toISOString()),
                          });
                        }}>
                        <option value="">Escolha o modelo</option>
                        {state.templates.filter((t) => t.status === 'ativo')
                          .map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.title}
                            </option>
                          ))}
                      </select>
                    </Field>
                    {state.templates.every((t) => t.status !== 'ativo') && (
                      <p className="text-sm text-neutral-600 dark:text-neutral-400">
                        Nenhum modelo ativo ainda. Revise um modelo de
                        partida em Modelos, ative e volte aqui.
                      </p>
                    )}
                    {template && (
                      <p className="rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
                        Herdado do modelo: {template.category} ·{' '}
                        {MODE_LABEL[campaignForm.mode]} ·{' '}
                        {PRIVACY_LABEL[template.privacy_class]} ·{' '}
                        {retentionLabel(template.retention_days
                          ?? retentionDefaultDays(template.category))}
                        {template.default_deadline_days
                          ? ` · prazo padrão de ${template.default_deadline_days} dias, já aplicado abaixo`
                          : ''}
                        {template.show_signers
                          ? ' · mostra signatários' : ''}
                        {template.refuse_reason_required
                          ? ' · recusa exige motivo' : ''}
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <Field label="PDF externo (bucket privado assinaturas)">
                      <input className={inputCls} type="file"
                        accept="application/pdf"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          void uploadExternal(file).then((path) => {
                            if (path) {
                              setCampaignForm((form) => form ? {
                                ...form, external_file_path: path,
                                external_file_name: file.name,
                                title: form.title
                                  || file.name.replace(/\.pdf$/i, ''),
                              } : form);
                              toast('PDF externo enviado para o bucket privado.');
                            }
                          });
                        }} />
                    </Field>
                    {campaignForm.external_file_name && (
                      <p className="text-sm">Arquivo: {campaignForm.external_file_name}</p>
                    )}
                    <Field label="Texto de ciência exibido na tela">
                      <textarea className={inputCls} rows={3}
                        value={campaignForm.body}
                        placeholder="Baixe o PDF anexado, assine no Gov e suba a versão assinada."
                        onChange={(e) => setCampaignForm(
                          { ...campaignForm, body: e.target.value })} />
                    </Field>
                  </>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Prazo (data e hora da Bahia)">
                    <input className={inputCls} type="datetime-local"
                      value={campaignForm.deadline}
                      onChange={(e) => setCampaignForm(
                        { ...campaignForm, deadline: e.target.value })} />
                  </Field>
                  <Field label="Regra de conclusão">
                    <select className={inputCls}
                      value={campaignForm.completion_rule}
                      onChange={(e) => setCampaignForm({
                        ...campaignForm,
                        completion_rule: e.target.value as SignatureCompletionRule,
                      })}>
                      {Object.entries(COMPLETION_RULE_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </Field>
                  {campaignForm.completion_rule === 'minimo' && (
                    <Field label="Número mínimo de assinaturas">
                      <input className={inputCls} type="number" min={1}
                        value={campaignForm.minimum_signatures}
                        onChange={(e) => setCampaignForm({
                          ...campaignForm, minimum_signatures: e.target.value,
                        })} />
                    </Field>
                  )}
                  {campaignForm.completion_rule === 'prazo' && (
                    <p className="text-sm text-neutral-600 dark:text-neutral-400 sm:col-span-2">
                      No prazo, a coleta fecha sozinha, quem faltava
                      fica como expirado e o fechamento entra na
                      trilha. Subida do assinado depois do prazo é recusada.
                    </p>
                  )}
                </div>
                <button type="button" className={btnGhost}
                  aria-expanded={showAdjustments}
                  onClick={() => setShowAdjustments(!showAdjustments)}>
                  {showAdjustments ? 'Esconder ajustes' : 'Ajustes da coleta'}
                </button>
                {showAdjustments && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Título da coleta">
                      <input className={inputCls} value={campaignForm.title}
                        onChange={(e) => setCampaignForm(
                          { ...campaignForm, title: e.target.value })} />
                    </Field>
                    <Field label="Categoria">
                      <select className={inputCls} value={campaignForm.category}
                        disabled={campaignForm.source === 'modelo'}
                        onChange={(e) => setCampaignForm(
                          { ...campaignForm, category: e.target.value })}>
                        {CATEGORIAS.map((category) => (
                          <option key={category} value={category}>{category}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Modo">
                      <select className={inputCls} value={campaignForm.mode}
                        disabled={Boolean(template
                          && template.mode !== 'ambos')}
                        onChange={(e) => setCampaignForm({
                          ...campaignForm, mode: e.target.value as SignatureMode,
                        })}>
                        <option value="individual">Individual, uma cópia por pessoa</option>
                        <option value="coletivo">Lista coletiva, cópia comum e subida individual</option>
                      </select>
                    </Field>
                    <Field label="Classe de privacidade">
                      <select className={inputCls}
                        value={campaignForm.privacy_class}
                        disabled={campaignForm.source === 'modelo'}
                        onChange={(e) => setCampaignForm({
                          ...campaignForm,
                          privacy_class: e.target.value as SignaturePrivacyClass,
                        })}>
                        {Object.entries(PRIVACY_LABEL).map(([value, label]) => (
                          <option key={value} value={value}>{label}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Responsável">
                      <select className={inputCls}
                        value={campaignForm.responsible_id}
                        onChange={(e) => setCampaignForm(
                          { ...campaignForm, responsible_id: e.target.value })}>
                        {activeMembers.map((member) => (
                          <option key={member.id} value={member.id}>
                            {memberDisplay(member)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Substituto (opcional)">
                      <select className={inputCls}
                        value={campaignForm.substitute_id}
                        onChange={(e) => setCampaignForm(
                          { ...campaignForm, substitute_id: e.target.value })}>
                        <option value="">Sem substituto</option>
                        {activeMembers.map((member) => (
                          <option key={member.id} value={member.id}>
                            {memberDisplay(member)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    {campaignForm.source === 'modelo' && (
                      <p className="text-xs text-neutral-600 dark:text-neutral-400 sm:col-span-2">
                        Categoria e privacidade vêm do modelo e ficam
                        congeladas na coleta. Para mudar, edite o
                        modelo e crie uma versão nova.
                      </p>
                    )}
                  </div>
                )}
                {stepOneError && (
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    {stepOneError}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={btnPrimary}
                    disabled={Boolean(stepOneError)}
                    onClick={() => setCampaignStep(2)}>
                    Continuar para o público
                  </button>
                  <button type="button" className={btnGhost}
                    onClick={() => setCampaignForm(null)}>
                    Cancelar
                  </button>
                </div>
              </>
            )}
            {campaignStep === 2 && (
              <>
                <Field label="Público da coleta">
                  <select className={inputCls} value={campaignForm.audience_kind}
                    onChange={(e) => setCampaignForm({
                      ...campaignForm,
                      audience_kind: e.target.value as AudienceKind,
                      audience_ref: '',
                    })}>
                    <option value="pessoas">Pessoas nomeadas</option>
                    <option value="subsistema">Subsistema</option>
                    <option value="nucleo">Núcleo de Gestão</option>
                    <option value="cargo">Cargo</option>
                    <option value="temporada_ingresso">Temporada de ingresso</option>
                    <option value="competicao">Participantes de competição</option>
                    {isCommand && (
                      <option value="equipe_toda">Equipe toda ativa (só comando)</option>
                    )}
                  </select>
                </Field>
                {campaignForm.audience_kind !== 'pessoas'
                  && campaignForm.audience_kind !== 'equipe_toda' && (
                  <Field label="Recorte do público">
                    <select className={inputCls} value={campaignForm.audience_ref}
                      onChange={(e) => setCampaignForm(
                        { ...campaignForm, audience_ref: e.target.value })}>
                      <option value="">Escolha</option>
                      {audienceRefOptions(campaignForm).map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                {campaignForm.audience_kind === 'competicao'
                  && data.competition_participants.length === 0 && (
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    Nenhum participante de competição cadastrado no sistema:
                    este recorte abre vazio até haver participantes registrados.
                  </p>
                )}
                {campaignForm.audience_kind === 'pessoas' && (
                  <div>
                    <Field label="Buscar pessoa">
                      <input className={inputCls} value={audienceQuery}
                        placeholder="Nome da pessoa"
                        aria-label="Buscar pessoa do público"
                        onChange={(e) => setAudienceQuery(e.target.value)} />
                    </Field>
                    <div className="mt-2 grid max-h-48 gap-1 overflow-y-auto">
                      {activeMembers
                        .filter((member) => matchesSearch(
                          memberDisplay(member), audienceQuery))
                        .map((member) => (
                          <label key={member.id}
                            className="flex min-h-10 items-center gap-2 rounded-lg border border-neutral-200 px-3 text-sm dark:border-carbon-700">
                            <input type="checkbox" className="h-4 w-4"
                              checked={campaignForm.named_ids.includes(member.id)}
                              onChange={(e) => setCampaignForm({
                                ...campaignForm,
                                named_ids: e.target.checked
                                  ? [...campaignForm.named_ids, member.id]
                                  : campaignForm.named_ids
                                    .filter((id) => id !== member.id),
                              })} />
                            <span>{memberDisplay(member)}</span>
                          </label>
                        ))}
                    </div>
                    <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                      {activeMembers.filter((member) => matchesSearch(
                        memberDisplay(member), audienceQuery)).length}{' '}
                      pessoa(s) ativa(s) neste recorte de busca, sem corte.
                    </p>
                  </div>
                )}
                <div className="rounded-lg border border-neutral-200 p-3 text-sm dark:border-carbon-700">
                  <h3 className="mb-1 font-semibold">
                    Conferência antes de abrir
                  </h3>
                  <p>
                    {campaignForm.title} · {MODE_LABEL[campaignForm.mode]} ·
                    prazo {campaignForm.deadline
                      ? fmtDateTime(deadlineFromInput(campaignForm.deadline))
                      : 'sem prazo'} ·{' '}
                    {COMPLETION_RULE_LABEL[campaignForm.completion_rule]}
                    {campaignForm.completion_rule === 'minimo'
                      ? ` (${campaignForm.minimum_signatures || '?'} assinaturas)`
                      : ''}
                  </p>
                  <p className="mt-1">
                    Público: {audienceDescription(campaignForm)},{' '}
                    {audienceNames.length} pessoa(s). Ao abrir, vira
                    lista nominal congelada; quem entrar na equipe
                    depois não entra sozinho.
                  </p>
                  {audienceNames.length > 0 ? (
                    <p className="mt-2 max-h-32 overflow-y-auto leading-relaxed">
                      {audienceNames.join(', ')}
                    </p>
                  ) : (
                    <p className="mt-2 font-semibold">
                      Ninguém neste público ainda. Ajuste o recorte
                      acima antes de abrir.
                    </p>
                  )}
                  <p className="mt-2 text-neutral-600 dark:text-neutral-400">
                    Aviso interno para o público ao abrir. E-mail de
                    aviso não está ligado: quem não abre o sistema
                    não recebe aviso fora dele.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={btnPrimary}
                    disabled={busy || audienceNames.length === 0}
                    onClick={() => void createCampaign()}>
                    Abrir coleta para {audienceNames.length} pessoa(s)
                  </button>
                  <button type="button" className={btnGhost}
                    onClick={() => setCampaignStep(1)}>
                    Voltar ao documento
                  </button>
                  <button type="button" className={btnGhost}
                    onClick={() => setCampaignForm(null)}>
                    Cancelar
                  </button>
                </div>
              </>
            )}
          </div>
          );
        })()}
      </Modal>

      {/* Modelo e nova versão, com prévia de quem assina */}
      <Modal open={Boolean(templateForm)} wide
        title={versionOfId ? 'Nova versão do modelo' : 'Novo modelo'}
        onClose={() => { setTemplateForm(null); setVersionOfId(null); }}>
        {templateForm && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
            <div className="grid content-start gap-3">
              {versionOfId && (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Editar cria versão nova. Coleta aberta e documento
                  assinado continuam na versão congelada.
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Título curto">
                  <input className={inputCls} value={templateForm.title}
                    disabled={Boolean(versionOfId)}
                    onChange={(e) => setTemplateForm(
                      { ...templateForm, title: e.target.value })} />
                </Field>
                <Field label="Categoria">
                  <select className={inputCls} value={templateForm.category}
                    disabled={Boolean(versionOfId)}
                    onChange={(e) => setTemplateForm({
                      ...templateForm, category: e.target.value,
                      retention_days: String(
                        retentionDefaultDays(e.target.value)),
                    })}>
                    {CATEGORIAS.map((category) => (
                      <option key={category} value={category}>{category}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Modo permitido">
                  <select className={inputCls} value={templateForm.mode}
                    disabled={Boolean(versionOfId)}
                    onChange={(e) => setTemplateForm({
                      ...templateForm,
                      mode: e.target.value as SignatureTemplateMode,
                    })}>
                    <option value="ambos">Individual ou coletivo</option>
                    <option value="individual">Só individual</option>
                    <option value="coletivo">Só lista coletiva</option>
                  </select>
                </Field>
                <Field label="Classe de privacidade">
                  <select className={inputCls}
                    value={templateForm.privacy_class}
                    disabled={Boolean(versionOfId)}
                    onChange={(e) => setTemplateForm({
                      ...templateForm,
                      privacy_class: e.target.value as SignaturePrivacyClass,
                    })}>
                    {Object.entries(PRIVACY_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Prazo padrão sugerido (dias)">
                  <input className={inputCls} type="number" min={1} max={365}
                    value={templateForm.default_deadline_days}
                    onChange={(e) => setTemplateForm({
                      ...templateForm,
                      default_deadline_days: e.target.value,
                    })} />
                </Field>
                <Field label="Instrução curta para quem assina">
                  <input className={inputCls} value={templateForm.instruction}
                    placeholder="Aparece no topo do ato de assinar"
                    onChange={(e) => setTemplateForm(
                      { ...templateForm, instruction: e.target.value })} />
                </Field>
              </div>
              <Field label="Texto principal do documento">
                <textarea className={inputCls} rows={6} value={templateForm.body}
                  onChange={(e) => setTemplateForm(
                    { ...templateForm, body: e.target.value })} />
              </Field>
              <div className="grid gap-2">
                <label className="flex min-h-10 items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1 h-4 w-4 shrink-0"
                    checked={templateForm.show_signers}
                    onChange={(e) => setTemplateForm(
                      { ...templateForm, show_signers: e.target.checked })} />
                  <span>
                    Mostrar signatários na lista coletiva
                    <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                      Desligado por padrão. Ligado, quem assina em
                      lista coletiva vê nome e estado de quem já
                      assinou, nunca respostas. Faz sentido em lista
                      de presença.
                    </span>
                  </span>
                </label>
                <label className="flex min-h-10 items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1 h-4 w-4 shrink-0"
                    checked={templateForm.refuse_reason_required}
                    onChange={(e) => setTemplateForm({
                      ...templateForm,
                      refuse_reason_required: e.target.checked,
                    })} />
                  <span>
                    Exigir motivo de recusa
                    <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                      Ligado, a recusa só registra com motivo
                      escrito, imposto também no servidor.
                    </span>
                  </span>
                </label>
              </div>
              <Field label="Retenção do documento (dias)">
                <input className={inputCls} type="number" min={1}
                  value={templateForm.retention_days}
                  onChange={(e) => setTemplateForm(
                    { ...templateForm, retention_days: e.target.value })} />
                <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                  Padrão da categoria {templateForm.category}:{' '}
                  {retentionDefaultDays(templateForm.category)} dias (
                  {retentionLabel(
                    retentionDefaultDays(templateForm.category))}).
                  A coleta herda como data de guarda. Ajuste só com
                  decisão registrada.
                </span>
              </Field>
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-title text-lg leading-tight">Campos preenchíveis</h3>
                  <button type="button" className={btnGhost}
                    onClick={() => setTemplateForm({
                      ...templateForm,
                      fields: [...templateForm.fields, {
                        key: '', label: '', type: 'texto_curto',
                        required: true, personal: false,
                        visible_to_responsible: true,
                      }],
                    })}>
                    <Plus size={15} aria-hidden /> Adicionar campo
                  </button>
                </div>
                <div className="grid gap-2">
                  {templateForm.fields.map((field, index) => (
                    <div key={index} draggable
                      onDragStart={() => setDragFieldIndex(index)}
                      onDragEnd={() => setDragFieldIndex(null)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragFieldIndex === null
                          || dragFieldIndex === index) return;
                        const fields = [...templateForm.fields];
                        const [moved] = fields.splice(dragFieldIndex, 1);
                        fields.splice(index, 0, moved);
                        setTemplateForm({ ...templateForm, fields });
                        setDragFieldIndex(null);
                      }}
                      className="grid gap-2 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                      <div className="flex items-center gap-2">
                        <span className="cursor-grab text-neutral-600 dark:text-neutral-400"
                          aria-hidden title="Arraste para ordenar">
                          <GripVertical size={16} />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                          {field.label || 'Campo sem rótulo'} ·{' '}
                          {FIELD_TYPE_LABEL[field.type]}
                          {field.required ? ' · obrigatório' : ''}
                        </span>
                        <button type="button" className={btnGhost}
                          aria-label={`Subir campo ${field.label || index + 1}`}
                          disabled={index === 0}
                          onClick={() => {
                            const fields = [...templateForm.fields];
                            [fields[index - 1], fields[index]] =
                              [fields[index], fields[index - 1]];
                            setTemplateForm({ ...templateForm, fields });
                          }}>
                          <ChevronUp size={15} aria-hidden />
                        </button>
                        <button type="button" className={btnGhost}
                          aria-label={`Descer campo ${field.label || index + 1}`}
                          disabled={index === templateForm.fields.length - 1}
                          onClick={() => {
                            const fields = [...templateForm.fields];
                            [fields[index + 1], fields[index]] =
                              [fields[index], fields[index + 1]];
                            setTemplateForm({ ...templateForm, fields });
                          }}>
                          <ChevronDown size={15} aria-hidden />
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Field label="Rótulo do campo">
                          <input className={inputCls} value={field.label}
                            onChange={(e) => updateTemplateField(index, {
                              label: e.target.value,
                              key: slugifyFieldKey(e.target.value,
                                templateForm.fields
                                  .filter((_, i) => i !== index)
                                  .map((f) => f.key).filter(Boolean)),
                            })} />
                        </Field>
                        <Field label="Tipo">
                          <select className={inputCls} value={field.type}
                            onChange={(e) => updateTemplateField(index, {
                              type: e.target.value as SignatureFieldType,
                            })}>
                            {Object.entries(FIELD_TYPE_LABEL).map(
                              ([value, label]) => (
                                <option key={value} value={value}>{label}</option>
                              ))}
                          </select>
                        </Field>
                        {field.type === 'escolha' && (
                          <Field label="Opções, uma por linha">
                            <textarea className={inputCls} rows={3}
                              value={(field.options ?? []).join('\n')}
                              onChange={(e) => updateTemplateField(index, {
                                options: e.target.value.split('\n'),
                              })} />
                          </Field>
                        )}
                        <Field label="Sugestão da ficha">
                          <select className={inputCls} value={field.source ?? ''}
                            onChange={(e) => updateTemplateField(index, {
                              source: (e.target.value || null) as
                                SignatureFieldSource | null,
                            })}>
                            <option value="">Digitado pela pessoa</option>
                            {Object.entries(FIELD_SOURCE_LABEL).map(
                              ([value, label]) => (
                                <option key={value} value={value}>{label}</option>
                              ))}
                          </select>
                        </Field>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1">
                        <label className="flex min-h-10 items-center gap-2 text-sm">
                          <input type="checkbox" className="h-4 w-4"
                            checked={field.required}
                            onChange={(e) => updateTemplateField(index,
                              { required: e.target.checked })} />
                          Obrigatório
                        </label>
                        <label className="flex min-h-10 items-center gap-2 text-sm">
                          <input type="checkbox" className="h-4 w-4"
                            checked={Boolean(field.personal)}
                            onChange={(e) => updateTemplateField(index,
                              { personal: e.target.checked })} />
                          Dado pessoal
                        </label>
                        <label className="flex min-h-10 items-center gap-2 text-sm">
                          <input type="checkbox" className="h-4 w-4"
                            checked={field.visible_to_responsible !== false}
                            onChange={(e) => updateTemplateField(index, {
                              visible_to_responsible: e.target.checked,
                            })} />
                          Responsável pode ver a resposta
                        </label>
                        <button type="button" className={btnGhost}
                          onClick={() => setTemplateForm({
                            ...templateForm,
                            fields: templateForm.fields
                              .filter((_, i) => i !== index),
                          })}>
                          Remover campo
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnPrimary} disabled={busy}
                  onClick={() => void saveTemplate()}>
                  {versionOfId ? 'Salvar nova versão' : 'Salvar rascunho'}
                </button>
                <button type="button" className={btnGhost}
                  onClick={() => { setTemplateForm(null); setVersionOfId(null); }}>
                  Cancelar
                </button>
              </div>
            </div>
            <aside className="content-start lg:sticky lg:top-0"
              aria-label="Prévia de como quem assina vê">
              <h3 className="mb-2 font-title text-lg leading-tight">
                Prévia de quem assina
              </h3>
              <div className="grid gap-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                <p className="font-semibold">
                  {templateForm.title || 'Título do documento'}
                </p>
                {templateForm.instruction && (
                  <p className="rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm dark:border-yellow-700 dark:bg-carbon-700">
                    {templateForm.instruction}
                  </p>
                )}
                <p className="whitespace-pre-wrap text-sm leading-relaxed">
                  {templateForm.body
                    || 'O texto do documento aparece aqui, em leitura cheia.'}
                </p>
                {templateForm.fields.map((field, index) => (
                  <div key={index} className="pointer-events-none opacity-80">
                    <AnswerField field={{
                      ...field,
                      label: field.label || 'Campo sem rótulo',
                    }} value={undefined} onChange={() => undefined} />
                  </div>
                ))}
                <div className="grid h-20 place-items-center rounded-lg border border-dashed border-neutral-300 text-sm text-neutral-600 dark:border-carbon-700 dark:text-neutral-400">
                  Cada pessoa baixa esta cópia, assina no Gov e
                  sobe a versão assinada
                </div>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  {DECLARACAO_CURTA}
                </p>
              </div>
            </aside>
          </div>
        )}
      </Modal>

      {/* Ação sobre coleta ou participação */}
      <Modal open={Boolean(action)}
        title={action ? actionTitles[action.kind] : 'Ação'}
        onClose={() => setAction(null)}>
        {action && (
          <div className="grid gap-3">
            {action.participantId && (
              <p className="text-sm">
                Pessoa: {memberName(state.participants
                  .find((p) => p.id === action.participantId)?.member_id)}
              </p>
            )}
            {action.kind === 'prorrogar' && (
              <Field label="Novo prazo (data e hora da Bahia)">
                <input className={inputCls} type="datetime-local"
                  value={actionValue}
                  onChange={(e) => setActionValue(e.target.value)} />
              </Field>
            )}
            {action.kind === 'adicionar' && (
              <Field label="Pessoa">
                <select className={inputCls} value={actionValue}
                  onChange={(e) => setActionValue(e.target.value)}>
                  <option value="">Escolha</option>
                  {activeMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {memberDisplay(member)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {action.kind === 'retencao' && (
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Registra a tratativa de retenção na trilha, sem apagar
                prova. Pedido de exclusão de dado pessoal tem tratativa
                própria, porque documento assinado pode ter dever de
                guarda.
              </p>
            )}
            {action.kind === 'encerrar' && (
              <p className="text-sm">
                Encerrar fecha a coleta. Quem não subiu o assinado
                fica como expirado e o PDF de conferência declara
                o resultado.
              </p>
            )}
            {action.kind === 'anular' && (
              <p className="text-sm">
                A assinatura anulada continua no histórico, marcada
                como anulada, e uma nova participação abre para a
                mesma pessoa baixar, assinar no Gov e subir.
              </p>
            )}
            {action.kind !== 'prorrogar' && action.kind !== 'encerrar' && (
              <Field label={['dispensar', 'anular', 'cancelar', 'retencao']
                .includes(action.kind) ? 'Motivo ou nota (obrigatório)' : 'Motivo ou observação'}>
                <textarea className={inputCls} rows={2} value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)} />
              </Field>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} disabled={busy}
                onClick={() => void runAction()}>
                Confirmar
              </button>
              <button type="button" className={btnGhost}
                onClick={() => setAction(null)}>
                Voltar
              </button>
            </div>
          </div>
        )}
      </Modal>


      {/* Documento externo assinado */}
      <Modal open={Boolean(externalForm)}
        title="Registrar documento externo assinado"
        onClose={() => setExternalForm(null)}>
        {externalForm && (
          <div className="grid gap-3">
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Para documento que exigiu Gov.br, certificado ICP-Brasil
              ou plataforma específica: o Calangoverso guarda o arquivo
              final e o estado de entrega, sem fingir que a assinatura
              interna substitui a exigência externa.
            </p>
            <Field label="Título do documento">
              <input className={inputCls} value={externalForm.title}
                onChange={(e) => setExternalForm(
                  { ...externalForm, title: e.target.value })} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Categoria">
                <select className={inputCls} value={externalForm.category}
                  onChange={(e) => setExternalForm(
                    { ...externalForm, category: e.target.value })}>
                  {CATEGORIAS.map((category) => (
                    <option key={category} value={category}>{category}</option>
                  ))}
                </select>
              </Field>
              <Field label="Quem assinou fora">
                <select className={inputCls} value={externalForm.member_id}
                  onChange={(e) => setExternalForm(
                    { ...externalForm, member_id: e.target.value })}>
                  <option value="">Escolha</option>
                  {activeMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {memberDisplay(member)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Arquivo assinado fora (PDF, bucket privado)">
              <input className={inputCls} type="file"
                accept="application/pdf"
                onChange={(e) => setExternalForm(
                  { ...externalForm, file: e.target.files?.[0] ?? null })} />
            </Field>
            <Field label="Observação do registro">
              <textarea className={inputCls} rows={2}
                value={externalForm.note}
                placeholder="Onde foi assinado e quem entregou"
                onChange={(e) => setExternalForm(
                  { ...externalForm, note: e.target.value })} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} disabled={busy}
                onClick={() => void registerExternal()}>
                Registrar
              </button>
              <button type="button" className={btnGhost}
                onClick={() => setExternalForm(null)}>
                Cancelar
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Verificação por código, alcançável de qualquer aba */}
      <Modal open={verifyOpen} title="Verificar por código"
        onClose={() => setVerifyOpen(false)}>
        <div className="grid gap-3">
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Quem tem o código impresso no PDF confere título, coleta,
            versão, prazo e contagem de assinaturas. A verificação
            não mostra o conteúdo do documento nem respostas.
          </p>
          <div className="flex flex-wrap gap-2">
            <label className="min-w-0 flex-1 basis-52">
              <span className="sr-only">Código de verificação</span>
              <input className={inputCls} value={verifyCode}
                placeholder="Código de verificação"
                aria-label="Código de verificação"
                onChange={(e) => setVerifyCode(e.target.value.toUpperCase())} />
            </label>
            <button type="button" className={btnPrimary} disabled={busy}
              onClick={() => void verify()}>
              <ShieldCheck size={16} aria-hidden /> Verificar
            </button>
          </div>
          {verifyResult && (
            <div className="text-sm" role="status">
              {verifyResult.found ? (
                <>
                  <p className="font-bold">{verifyResult.title}</p>
                  <p className="mt-1 text-neutral-600 dark:text-neutral-400">
                    {verifyResult.mode ? `${MODE_LABEL[verifyResult.mode]} · ` : ''}
                    {verifyResult.campaign_status
                      ? `coleta ${CAMPAIGN_STATUS_LABEL[verifyResult.campaign_status].toLowerCase()} · ` : ''}
                    {verifyResult.version_number
                      ? `versão ${verifyResult.version_number} do modelo · ` : ''}
                    {verifyResult.deadline_at
                      ? `prazo ${fmtDateTime(verifyResult.deadline_at)} · ` : ''}
                    {verifyResult.signed_count !== undefined
                      ? `${verifyResult.signed_count} de ${verifyResult.total_count} assinados · ` : ''}
                    resumo {shortHash(verifyResult.content_hash)}
                    {verifyResult.hash_matches === true
                      ? ' · resumo confere' : ''}
                    {verifyResult.hash_matches === false
                      ? ' · resumo não confere, procure o responsável' : ''}
                  </p>
                </>
              ) : (
                <p>Código não encontrado. Confira o código impresso no PDF.</p>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Respostas permitidas */}
      <Modal open={Boolean(responsesView)} wide
        title={responsesView
          ? `Respostas permitidas: ${responsesView.campaign.title}`
          : 'Respostas'}
        onClose={() => setResponsesView(null)}>
        {responsesView && (
          <div className="grid gap-3">
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Leitura pela RPC auditada. Campo marcado como não
              visível ao responsável não aparece aqui.
            </p>
            {responsesView.rows.length === 0 ? (
              <p className="text-sm">Nenhuma resposta visível para você.</p>
            ) : responsesView.rows.map(({ participant, answers: rowAnswers }) => (
              <article key={participant.id}
                className="rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                <h3 className="font-semibold">
                  {memberName(participant.member_id)}
                </h3>
                <ul className="mt-1 grid gap-1 text-sm">
                  {responsesView.campaign.fields_snapshot
                    .filter((field) => field.key in rowAnswers)
                    .map((field) => (
                      <li key={field.key}>
                        {field.label}: {answerText(field, rowAnswers)}
                      </li>
                    ))}
                </ul>
              </article>
            ))}
          </div>
        )}
      </Modal>

    </div>
  );
}
