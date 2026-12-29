'use client';

// Documentos e assinaturas (0073), ondas D1 a D5.
//
// Hub próprio no Dia a dia: Para assinar, Meus documentos, Coletas
// e Modelos. Estado local por conta, fora das coleções globais, da
// busca global e do CalangoGPT: a tela lê as tabelas signature_*
// direto com RLS e escreve só pelas RPCs signature_*. Trocar de
// conta limpa o estado antes de qualquer nova leitura. No demo, o
// mesmo fluxo roda sobre estado local persistido com seed sintético
// marcado, e o PDF baixa do cliente com a mesma lib do servidor.
//
// A assinatura é eletrônica interna, com aceite explícito, versão
// congelada e trilha de eventos. Não é assinatura qualificada com
// certificado ICP-Brasil, e a tela declara isso no hub e no ato.

import {
  CalendarClock, ClipboardList, Download, FileSignature, FileText,
  Plus, Search, ShieldCheck, Upload,
} from 'lucide-react';
import Link from 'next/link';
import {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import {
  ACEITE_TEXTO, ASSINATURAS_BUCKET, ASSINATURAS_DEMO_KEY, CATEGORIAS,
  CAMPAIGN_STATUS_LABEL, COMPLETION_RULE_LABEL, DEADLINE_LABEL,
  DECLARACAO_LIMITE, FIELD_SOURCE_LABEL, FIELD_TYPE_LABEL, MISSING_0073,
  MODE_LABEL, PARTICIPANT_STATUS_LABEL, PRIVACY_LABEL,
  TEMPLATE_STATUS_LABEL, answerText, assinaturasDemoSeed, campaignProgress,
  canRemind, completionReached, deadlineState, emptyAssinaturasState,
  isMissingAssinaturas, isPending, normalizeCampaign, normalizeFile,
  normalizeParticipant, normalizeResponse, normalizeSignature,
  normalizeTemplate, normalizeVerification, normalizeVersion,
  participantDeadline, resolveAudience, shortHash, slugifyFieldKey,
  sortPending, suggestedAnswers, validateAnswers, validateTemplateInput,
  type AssinaturasState, type AudienceKind, type SignatureAnswers,
  type SignatureCampaign, type SignatureCompletionRule, type SignatureField,
  type SignatureFieldSource, type SignatureFieldType, type SignatureMethod,
  type SignatureMode, type SignatureParticipant, type SignaturePrivacyClass,
  type SignatureStrokes, type SignatureTemplate,
  type SignatureTemplateMode, type VerificationResult,
} from '@/lib/assinaturas';
import {
  buildSignaturePdf, signaturePdfFileName,
} from '@/lib/assinaturas-pdf';
import { downloadCsv } from '@/lib/csv';
import { downloadBlob } from '@/lib/download';
import { fmtDateTime } from '@/lib/format';
import { canHierarquia as can, roleLabel } from '@/lib/hierarquia';
import { tabHeader } from '@/lib/nav';
import { useHub } from '@/lib/store';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { Member } from '@/lib/types';
import {
  btnGhost, btnPrimary, cardCls, chipCls, Field, inputCls, Modal,
  PageHeader, warnCls,
} from '../ui';
import { CompactEmpty, IndicatorStrip, Pill, SectionBlock } from './shared';

export type AssinaturasTab =
  | 'para-assinar' | 'meus-documentos' | 'coletas' | 'modelos';

const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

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

// ---------------------------------------------------------------------------
// Assinatura desenhada: canvas com traços normalizados de 0 a 1.
// ---------------------------------------------------------------------------

function SignaturePad({ strokes, onChange }: {
  strokes: SignatureStrokes;
  onChange: (strokes: SignatureStrokes) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#171717';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const stroke of strokes) {
      if (!stroke.length) continue;
      ctx.beginPath();
      stroke.forEach((point, index) => {
        const x = point.x * canvas.width;
        const y = point.y * canvas.height;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
  }, [strokes]);

  const pointFromEvent = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    };
  };

  return (
    <div>
      <canvas
        ref={canvasRef}
        width={560}
        height={180}
        aria-label="Área para desenhar a assinatura"
        className="h-36 w-full touch-none rounded-lg border border-neutral-300 bg-white dark:border-carbon-700"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drawingRef.current = true;
          onChange([...strokes, [pointFromEvent(event)]]);
        }}
        onPointerMove={(event) => {
          if (!drawingRef.current || !strokes.length) return;
          const next = [...strokes];
          next[next.length - 1] = [...next[next.length - 1], pointFromEvent(event)];
          onChange(next);
        }}
        onPointerUp={() => { drawingRef.current = false; }}
        onPointerCancel={() => { drawingRef.current = false; }}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className={btnGhost}
          onClick={() => onChange([])} disabled={!strokes.length}>
          Limpar desenho
        </button>
        <span className="text-xs text-neutral-600 dark:text-neutral-400">
          Desenhe com dedo, mouse ou caneta. O traço nasce neste ato e
          não é reutilizado.
        </span>
      </div>
    </div>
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
}

const emptyTemplateForm = (): TemplateForm => ({
  title: '', category: 'Termo', mode: 'ambos', privacy_class: 'interno',
  body: '', fields: [], instruction: '',
  default_deadline_days: '7', retention_days: '',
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
  const [method, setMethod] = useState<SignatureMethod>('desenhada');
  const [strokes, setStrokes] = useState<SignatureStrokes>([]);
  const [typedName, setTypedName] = useState('');
  const [password, setPassword] = useState('');
  const [refuseReason, setRefuseReason] = useState('');
  const [showRefuse, setShowRefuse] = useState(false);

  const [myQuery, setMyQuery] = useState('');
  const [myStatus, setMyStatus] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyResult, setVerifyResult] = useState<VerificationResult | null>(null);

  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [campaignForm, setCampaignForm] = useState<CampaignForm | null>(null);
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

  const membersById = useMemo(
    () => new Map(data.members.map((m) => [m.id, m])), [data.members]);
  const memberName = useCallback(
    (id?: string | null) => memberDisplay(id ? membersById.get(id) : null),
    [membersById]);
  const activeMembers = useMemo(
    () => data.members.filter((m) => m.status === 'ativo'), [data.members]);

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
      setState(loadDemo());
      setLoading(false);
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setLoadError('Conexão com o banco indisponível nesta tela.');
      setLoading(false);
      return;
    }
    const [templates, versions, campaigns, participants, responses,
      signatures, files] = await Promise.all([
      supabase.from('signature_templates').select('*')
        .order('created_at', { ascending: false }).limit(500),
      supabase.from('signature_template_versions').select('*')
        .order('version_number', { ascending: false }).limit(1000),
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
        ? MISSING_0073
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
    setLoading(false);
  }, [mode, userId, loadDemo]);

  useEffect(() => {
    if (ownerRef.current !== userId) {
      ownerRef.current = userId;
      setState(emptyAssinaturasState());
      setSigningId(null);
      setSelectedCampaignId(null);
      setVerifyResult(null);
      setResponsesView(null);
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
      toast(isMissingAssinaturas(error) ? MISSING_0073 : error.message, 'erro');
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
    setMethod('desenhada');
    setStrokes([]);
    setTypedName(currentUser?.full_name ?? '');
    setPassword('');
    setRefuseReason('');
    setShowRefuse(false);
    setSigningId(participantId);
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

  const saveDraft = async () => {
    if (!signingRow) return;
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const participant = draft.participants
          .find((p) => p.id === signingRow.participant.id);
        if (!participant || !isPending(participant)) {
          return 'Participação não está mais aberta para preenchimento.';
        }
        participant.status = 'preenchendo';
        participant.draft_updated_at = new Date().toISOString();
        const existing = draft.responses.find(
          (r) => r.participant_id === participant.id && r.is_draft);
        if (existing) {
          existing.answers = answers;
          existing.updated_at = new Date().toISOString();
        } else {
          draft.responses.push({
            id: uid('resposta'), participant_id: participant.id,
            campaign_id: participant.campaign_id, member_id: userId,
            answers, is_draft: true,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }
        return null;
      }, 'Rascunho salvo. Só você vê o preenchimento parcial.');
      if (ok) setSigningId(null);
      return;
    }
    const result = await rpc('signature_participant_draft', {
      p_participant_id: signingRow.participant.id, p_responses: answers,
    }, 'Rascunho salvo. Só você vê o preenchimento parcial.');
    if (result.ok) setSigningId(null);
  };

  const sign = async () => {
    if (!signingRow || !userId) return;
    const { campaign, participant } = signingRow;
    const fieldError = validateAnswers(campaign.fields_snapshot, answers);
    if (fieldError) { toast(fieldError, 'erro'); return; }
    if (!acceptance) {
      toast('Marque o aceite explícito para assinar.', 'erro');
      return;
    }
    if (method === 'desenhada'
      && !strokes.some((stroke) => stroke.length > 1)) {
      toast('Desenhe a assinatura ou escolha a forma digitada.', 'erro');
      return;
    }
    if (method === 'digitada' && typedName.trim().length < 3) {
      toast('Digite o nome completo para a assinatura digitada.', 'erro');
      return;
    }
    if (campaign.require_password && mode !== 'demo') {
      if (!password) {
        toast('Este documento exige confirmar a senha da conta.', 'erro');
        return;
      }
      const supabase = getSupabaseBrowserClient();
      const email = currentUser?.email;
      if (!supabase || !email) {
        toast('Não foi possível conferir a senha nesta sessão.', 'erro');
        return;
      }
      setBusy(true);
      const { error } = await supabase.auth.signInWithPassword(
        { email, password });
      setBusy(false);
      if (error) {
        toast('Senha não confere. Nada foi assinado.', 'erro');
        return;
      }
    }
    if (mode === 'demo') {
      const ok = demoMutate((draft) => {
        const row = draft.participants.find((p) => p.id === participant.id);
        if (!row || !isPending(row)) {
          return 'Participação não está mais aberta para assinatura.';
        }
        const now = new Date().toISOString();
        row.status = 'assinado';
        row.signed_at = now;
        draft.responses = draft.responses.filter(
          (r) => !(r.participant_id === row.id && r.is_draft));
        draft.responses.push({
          id: uid('resposta'), participant_id: row.id,
          campaign_id: row.campaign_id, member_id: userId, answers,
          is_draft: false, created_at: now, updated_at: now,
        });
        draft.signatures.push({
          id: uid('assinatura'), participant_id: row.id,
          campaign_id: row.campaign_id, member_id: userId, method,
          typed_name: method === 'digitada' ? typedName.trim() : null,
          strokes: method === 'desenhada' ? strokes : null,
          acceptance_text: ACEITE_TEXTO, signed_at: now,
          content_hash: campaign.content_hash,
          verification_code: campaign.verification_code,
        });
        demoEvent(draft, row.campaign_id, row.id, 'assinado',
          'Assinatura registrada no modo demonstração.');
        return null;
      }, 'Documento assinado. O registro fica em Meus documentos.');
      if (ok) setSigningId(null);
      return;
    }
    const result = await rpc('signature_participant_sign', {
      p_participant_id: participant.id,
      p_responses: answers,
      p_method: method,
      p_typed_name: method === 'digitada' ? typedName.trim() : null,
      p_strokes: method === 'desenhada' ? strokes : null,
      p_acceptance_text: ACEITE_TEXTO,
    }, 'Documento assinado. O registro fica em Meus documentos.');
    if (result.ok) setSigningId(null);
  };

  const refuse = async () => {
    if (!signingRow) return;
    const { campaign, participant } = signingRow;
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
  ) => {
    if (mode === 'demo') {
      const participants = participantsOf(campaign.id);
      const pdf = buildSignaturePdf({
        campaign,
        ownParticipantId: campaign.mode === 'individual'
          ? participantId ?? null : null,
        inProgress: campaign.status === 'aberta',
        signers: participants.map((participant) => ({
          participant,
          name: memberName(participant.member_id),
          roleLabel: membersById.get(participant.member_id)?.roles
            .map((r) => roleLabel(r)).join(', '),
          answers: state.responses.find(
            (r) => r.participant_id === participant.id && !r.is_draft)?.answers,
          signature: state.signatures.find(
            (s) => s.participant_id === participant.id && !s.annulled_at)
            ?? null,
        })),
      });
      downloadBlob(new Blob([pdf as BlobPart], { type: 'application/pdf' }),
        signaturePdfFileName(campaign));
      toast(campaign.status === 'aberta'
        ? 'PDF parcial baixado, declarado como coleta em andamento.'
        : 'PDF baixado.');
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
          download: signaturePdfFileName(campaign),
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
      toast(isMissingAssinaturas(error) ? MISSING_0073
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
      toast(isMissingAssinaturas(error) ? MISSING_0073 : error.message, 'erro');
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
      body: latest?.body ?? '', fields: latest?.fields ?? [],
      instruction: template.instruction ?? '',
      default_deadline_days: String(template.default_deadline_days ?? 7),
      retention_days: template.retention_days
        ? String(template.retention_days) : '',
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
    const input = {
      title: templateForm.title, category: templateForm.category,
      mode: templateForm.mode, privacy_class: templateForm.privacy_class,
      body: templateForm.body, fields,
      require_password: false,
      refuse_reason_required: false,
      show_signers: false,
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
          template.updated_at = new Date().toISOString();
          return null;
        }
        const templateId = uid('modelo');
        draft.templates.unshift({
          id: templateId, title: input.title.trim(),
          category: input.category, mode: input.mode,
          privacy_class: input.privacy_class, status: 'rascunho',
          require_password: false,
          refuse_reason_required: false,
          show_signers: false,
          retention_days: templateForm.retention_days
            ? Number(templateForm.retention_days) : null,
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
      }, 'Nova versão criada. Coletas abertas não mudam.')
      : await rpc('signature_create_template', {
        p_title: input.title.trim(), p_category: input.category,
        p_allowed_mode: input.mode, p_privacy_class: input.privacy_class,
        p_body_text: input.body, p_fields: fields,
        p_instruction: input.instruction || null,
        p_default_deadline_days: input.default_deadline_days,
        p_retention_days: templateForm.retention_days
          ? Number(templateForm.retention_days) : null,
      }, 'Modelo criado como rascunho. Ative depois de revisar.');
    if (result.ok) { setTemplateForm(null); setVersionOfId(null); }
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
    nucleo_ids: nucleoMembers.filter((link) => link.user_id === member.id)
      .map((link) => link.nucleo_id),
    entry_season_id: member.entry_season_id,
    entry_year: member.entry_year,
  })), [activeMembers, nucleoMembers]);

  const openNewCampaign = (templateId?: string) => {
    const template = state.templates.find((t) => t.id === templateId);
    const deadline = new Date(Date.now()
      + (template?.default_deadline_days ?? 7) * 24 * 60 * 60 * 1000);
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
    if (!participantIds.length) {
      toast('O público escolhido não tem nenhuma pessoa ativa.', 'erro');
      return;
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
        || 'Documento externo em PDF. Leia o arquivo anexado e assine '
          + 'a ciência nesta plataforma.');
    const fieldsSnapshot: SignatureField[] = form.source === 'modelo'
      ? version!.fields
      : [{
        key: 'ciencia_pdf', label: 'Li o PDF externo anexado',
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
          refuse_reason_required: false,
          show_signers: false,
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
      ['Pessoa', 'Estado', 'Prazo', 'Aberto em', 'Assinado em',
        'Recusado em', 'Dispensado em'],
      participantsOf(campaign.id).map((participant) => [
        memberName(participant.member_id),
        PARTICIPANT_STATUS_LABEL[participant.status],
        fmtDateTime(participantDeadline(participant, campaign)),
        participant.opened_at ? fmtDateTime(participant.opened_at) : '',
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
        toast(isMissingAssinaturas(error) ? MISSING_0073 : error.message,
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
  const overdue = pendingRows.filter((row) => deadlineState(
    participantDeadline(row.participant, row.campaign),
    row.campaign.status) === 'atrasado').length;
  const dueToday = pendingRows.filter((row) => deadlineState(
    participantDeadline(row.participant, row.campaign),
    row.campaign.status) === 'vence_hoje').length;

  const renderParaAssinar = () => (
    <>
      <IndicatorStrip label="Suas pendências de assinatura" items={[
        { label: 'Para assinar', value: pendingRows.length, hint: pendingRows.length ? 'ordenadas por prazo' : 'nenhuma pendência' },
        { label: 'Atrasadas', value: overdue, tone: overdue ? 'red' : 'neutral' },
        { label: 'Vencem hoje', value: dueToday, tone: dueToday ? 'yellow' : 'neutral' },
      ]} />
      {pendingRows.length === 0 ? (
        <CompactEmpty title="Nada esperando sua assinatura"
          hint="Quando uma coleta chamar você, o documento aparece aqui por prazo." />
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
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Pill tone={STATUS_TONE[participant.status]}>
                        {PARTICIPANT_STATUS_LABEL[participant.status]}
                      </Pill>
                      <Pill tone={stateOfDeadline === 'atrasado' ? 'red'
                        : stateOfDeadline === 'vence_hoje' ? 'yellow' : 'neutral'}>
                        {DEADLINE_LABEL[stateOfDeadline]}
                      </Pill>
                      {campaign.require_password && (
                        <Pill tone="neutral">Confirma senha ao assinar</Pill>
                      )}
                    </div>
                  </div>
                  <button type="button" className={btnPrimary}
                    onClick={() => void openSigning(participant.id)}>
                    <FileSignature size={16} aria-hidden />
                    {campaign.fields_snapshot.length
                      ? 'Preencher e assinar' : 'Ler e assinar'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );

  const myFiltered = myRows.filter(({ participant, campaign }) => {
    if (myStatus && participant.status !== myStatus) return false;
    if (!myQuery.trim()) return true;
    const haystack = `${campaign.title} ${campaign.category} `
      + `${new Date(campaign.created_at).getFullYear()}`;
    return haystack.toLowerCase().includes(myQuery.trim().toLowerCase());
  }).sort((a, b) => b.campaign.created_at.localeCompare(a.campaign.created_at));

  const renderMeusDocumentos = () => (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        <label className="relative min-w-0 flex-1 basis-56">
          <span className="sr-only">Buscar nos meus documentos</span>
          <Search size={16} aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-600 dark:text-neutral-400" />
          <input className={`${inputCls} pl-9`} value={myQuery}
            placeholder="Buscar por título, categoria ou ano"
            aria-label="Buscar nos meus documentos"
            onChange={(e) => setMyQuery(e.target.value)} />
        </label>
        <label>
          <span className="sr-only">Filtrar por estado</span>
          <select className={inputCls} value={myStatus}
            onChange={(e) => setMyStatus(e.target.value)}>
            <option value="">Todos os estados</option>
            {Object.entries(PARTICIPANT_STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      </div>
      {myFiltered.length === 0 ? (
        <CompactEmpty title="Nenhum documento neste recorte"
          hint="Assinados, recusas e dispensas seus ficam guardados aqui." />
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
                    {CAMPAIGN_STATUS_LABEL[campaign.status].toLowerCase()} ·
                    prazo {fmtDateTime(participantDeadline(participant, campaign))}
                    {participant.signed_at
                      ? ` · assinado em ${fmtDateTime(participant.signed_at)}` : ''}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Pill tone={STATUS_TONE[participant.status]}>
                      {PARTICIPANT_STATUS_LABEL[participant.status]}
                    </Pill>
                    {campaign.verification_code && (
                      <Pill tone="neutral">
                        Código {campaign.verification_code}
                      </Pill>
                    )}
                  </div>
                  {participant.refusal_reason && (
                    <p className="mt-2 text-sm">Motivo da recusa: {participant.refusal_reason}</p>
                  )}
                  {participant.dispense_reason && (
                    <p className="mt-2 text-sm">Motivo da dispensa: {participant.dispense_reason}</p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {isPending(participant) && campaign.status === 'aberta' && (
                    <button type="button" className={btnPrimary}
                      onClick={() => void openSigning(participant.id)}>
                      Preencher e assinar
                    </button>
                  )}
                  {(participant.status === 'assinado'
                    || campaign.mode === 'coletivo') && (
                    <button type="button" className={btnGhost} disabled={busy}
                      onClick={() => void downloadPdf(campaign, participant.id)}>
                      <Download size={16} aria-hidden /> Baixar PDF
                    </button>
                  )}
                  {campaign.external_file_path && (
                    <button type="button" className={btnGhost}
                      onClick={() => void downloadExternalBase(campaign)}>
                      <FileText size={16} aria-hidden /> PDF externo
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      <SectionBlock title="Verificar por código" className="mt-6">
        <p className="mb-3 text-sm text-neutral-600 dark:text-neutral-400">
          Quem tem o código do PDF confere título, coleta, versão e
          estado. A verificação não mostra conteúdo restrito.
        </p>
        <div className="flex flex-wrap gap-2">
          <label className="min-w-0 flex-1 basis-52">
            <span className="sr-only">Código de verificação</span>
            <input className={inputCls} value={verifyCode}
              placeholder="Código de verificação"
              onChange={(e) => setVerifyCode(e.target.value.toUpperCase())} />
          </label>
          <button type="button" className={btnPrimary} disabled={busy}
            onClick={() => void verify()}>
            <ShieldCheck size={16} aria-hidden /> Verificar
          </button>
        </div>
        {verifyResult && (
          <div className="mt-3 text-sm" role="status">
            {verifyResult.found ? (
              <>
                <p className="font-bold">{verifyResult.title}</p>
                <p className="mt-1 text-neutral-600 dark:text-neutral-400">
                  {verifyResult.mode ? `${MODE_LABEL[verifyResult.mode]} · ` : ''}
                  {verifyResult.campaign_status
                    ? `coleta ${CAMPAIGN_STATUS_LABEL[verifyResult.campaign_status].toLowerCase()} · ` : ''}
                  {verifyResult.version_number
                    ? `versão ${verifyResult.version_number} do modelo · ` : ''}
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
      </SectionBlock>
    </>
  );

  const selectedCampaign = selectedCampaignId
    ? campaignById.get(selectedCampaignId) ?? null : null;

  const renderColetas = () => (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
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
      </div>
      {managedCampaigns.length === 0 ? (
        <CompactEmpty title="Nenhuma coleta sob sua condução"
          hint="Abra uma coleta a partir de um modelo ativo ou de um PDF externo." />
      ) : (
        <div className="grid gap-3">
          {managedCampaigns.map((campaign) => {
            const progress = campaignProgress(participantsOf(campaign.id));
            const reached = completionReached(campaign, progress);
            return (
              <article key={campaign.id} className={`${cardCls} p-4`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <h2 className="font-title text-lg leading-tight">
                      {campaign.title}
                    </h2>
                    <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                      {progress.assinados} de {progress.total} assinados ·
                      faltam {progress.pendentes} · recusas {progress.recusados} ·
                      dispensas {progress.dispensados} · prazo{' '}
                      {fmtDateTime(campaign.deadline_at)} · responsável{' '}
                      {memberName(campaign.responsible_id)}
                    </p>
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
                  <button type="button" className={btnGhost}
                    aria-expanded={selectedCampaignId === campaign.id}
                    onClick={() => setSelectedCampaignId(
                      selectedCampaignId === campaign.id ? null : campaign.id)}>
                    <ClipboardList size={16} aria-hidden />
                    {selectedCampaignId === campaign.id ? 'Fechar' : 'Acompanhar'}
                  </button>
                </div>
                {selectedCampaign?.id === campaign.id && (
                  <div className="mt-4 border-t border-neutral-200 pt-4 dark:border-carbon-700">
                    <div className="mb-3 flex flex-wrap gap-2">
                      {campaign.status === 'aberta' && (
                        <>
                          <button type="button" className={btnGhost}
                            disabled={busy}
                            onClick={() => void remind(campaign)}>
                            Lembrar faltantes
                          </button>
                          <button type="button" className={btnGhost}
                            onClick={() => {
                              setAction({ kind: 'prorrogar', campaignId: campaign.id });
                              setActionValue(deadlineInputValue(campaign.deadline_at));
                            }}>
                            <CalendarClock size={16} aria-hidden /> Prorrogar
                          </button>
                          <button type="button" className={btnGhost}
                            onClick={() => setAction(
                              { kind: 'adicionar', campaignId: campaign.id })}>
                            <Plus size={16} aria-hidden /> Adicionar pessoa
                          </button>
                          <button type="button" className={btnGhost}
                            onClick={() => setAction(
                              { kind: 'encerrar', campaignId: campaign.id })}>
                            Encerrar
                          </button>
                          <button type="button" className={btnGhost}
                            onClick={() => setAction(
                              { kind: 'cancelar', campaignId: campaign.id })}>
                            Cancelar com motivo
                          </button>
                        </>
                      )}
                      <button type="button" className={btnGhost} disabled={busy}
                        onClick={() => void downloadPdf(campaign)}>
                        <Download size={16} aria-hidden /> Baixar PDF
                      </button>
                      <button type="button" className={btnGhost}
                        onClick={() => void viewResponses(campaign)}>
                        Ver respostas permitidas
                      </button>
                      {canExport && (
                        <button type="button" className={btnGhost}
                          disabled={busy}
                          onClick={() => void exportStates(campaign)}>
                          Exportar CSV de estados
                        </button>
                      )}
                      {campaign.external_file_path && (
                        <button type="button" className={btnGhost}
                          onClick={() => void downloadExternalBase(campaign)}>
                          <FileText size={16} aria-hidden /> PDF externo base
                        </button>
                      )}
                      <button type="button" className={btnGhost}
                        onClick={() => setAction(
                          { kind: 'retencao', campaignId: campaign.id })}>
                        Revisar retenção
                      </button>
                    </div>
                    <p className="mb-2 text-xs text-neutral-600 dark:text-neutral-400">
                      Progresso por pessoa mostra só estado e horários.
                      Resposta de campo pessoal não aparece nesta lista.
                    </p>
                    <ul className="grid gap-2">
                      {participantsOf(campaign.id).map((participant) => (
                        <li key={participant.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                          <div className="min-w-0">
                            <span className="font-semibold">
                              {memberName(participant.member_id)}
                            </span>
                            <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                              {participant.signed_at
                                ? `assinado em ${fmtDateTime(participant.signed_at)}`
                                : participant.opened_at
                                  ? `abriu em ${fmtDateTime(participant.opened_at)}`
                                  : 'ainda não abriu'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Pill tone={STATUS_TONE[participant.status]}>
                              {PARTICIPANT_STATUS_LABEL[participant.status]}
                            </Pill>
                            {campaign.status === 'aberta'
                              && isPending(participant) && (
                              <>
                                <button type="button" className={btnGhost}
                                  onClick={() => setAction({
                                    kind: 'dispensar',
                                    campaignId: campaign.id,
                                    participantId: participant.id,
                                  })}>
                                  Dispensar
                                </button>
                              </>
                            )}
                            {campaign.status === 'aberta'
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
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </>
  );

  const renderModelos = () => (
    <>
      <div className="mb-4">
        <button type="button" className={btnPrimary} onClick={openNewTemplate}>
          <Plus size={16} aria-hidden /> Novo modelo
        </button>
      </div>
      {state.templates.length === 0 ? (
        <CompactEmpty title="Nenhum modelo ainda"
          hint="Modelo nasce como rascunho, com texto e campos, e só abre coleta depois de ativo." />
      ) : (
        <div className="grid gap-3">
          {state.templates.map((template) => {
            const versions = state.versions
              .filter((v) => v.template_id === template.id)
              .sort((a, b) => b.version_number - a.version_number);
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
                      {PRIVACY_LABEL[template.privacy_class]}
                      {template.retention_days
                        ? ` · retenção de ${template.retention_days} dias` : ''}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Pill tone={STATUS_TONE[template.status]}>
                        {TEMPLATE_STATUS_LABEL[template.status]}
                      </Pill>
                      {versions.map((version) => (
                        <Pill key={version.id} tone="neutral">
                          v{version.version_number} · {version.fields.length} campos ·{' '}
                          {fmtDateTime(version.created_at)}
                        </Pill>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {template.status === 'ativo' && (
                      <button type="button" className={btnPrimary}
                        onClick={() => openNewCampaign(template.id)}>
                        Nova coleta
                      </button>
                    )}
                    {template.status !== 'ativo' && (
                      <button type="button" className={btnGhost} disabled={busy}
                        onClick={() => void setTemplateStatus(template, 'ativo')}>
                        Ativar
                      </button>
                    )}
                    <button type="button" className={btnGhost}
                      onClick={() => openNewVersion(template)}>
                      Nova versão
                    </button>
                    {template.status !== 'arquivado' && (
                      <button type="button" className={btnGhost} disabled={busy}
                        onClick={() => void setTemplateStatus(template, 'arquivado')}>
                        Arquivar
                      </button>
                    )}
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
      <div className={`${warnCls} mb-4`} role="note">
        {DECLARACAO_LIMITE}
        {mode === 'demo' && (
          <> Modo demonstração: dados sintéticos marcados, guardados
          só neste navegador.</>
        )}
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

      {/* Assinar */}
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
                ? ' · você vê o texto comum e a sua linha; a lista completa é do responsável'
                : ''}
            </p>
            <div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg border border-neutral-200 p-3 text-sm leading-relaxed dark:border-carbon-700">
              {signingRow.campaign.body_snapshot
                || 'Documento externo em PDF. Leia o arquivo anexado '
                  + 'e assine a ciência nesta plataforma.'}
            </div>
            {signingRow.campaign.external_file_path && (
              <button type="button" className={btnGhost}
                onClick={() => void downloadExternalBase(signingRow.campaign)}>
                <FileText size={16} aria-hidden /> Abrir PDF externo anexado
              </button>
            )}
            {signingRow.campaign.fields_snapshot.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {signingRow.campaign.fields_snapshot.map((field) => (
                  <div key={field.key}
                    className={field.type === 'texto_longo' ? 'sm:col-span-2' : ''}>
                    <AnswerField field={field} value={answers[field.key]}
                      onChange={(value) => setAnswers(
                        (current) => ({ ...current, [field.key]: value }))} />
                  </div>
                ))}
              </div>
            )}
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                Forma de assinar
              </p>
              <div className="mb-3 flex flex-wrap gap-2" role="group"
                aria-label="Forma de assinar">
                <button type="button" className={chipCls(method === 'desenhada')}
                  aria-pressed={method === 'desenhada'}
                  onClick={() => setMethod('desenhada')}>
                  Desenhada
                </button>
                <button type="button" className={chipCls(method === 'digitada')}
                  aria-pressed={method === 'digitada'}
                  onClick={() => setMethod('digitada')}>
                  Digitada
                </button>
              </div>
              {method === 'desenhada' ? (
                <SignaturePad strokes={strokes} onChange={setStrokes} />
              ) : (
                <Field label="Nome completo da assinatura digitada">
                  <input className={inputCls} value={typedName}
                    onChange={(e) => setTypedName(e.target.value)} />
                  <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                    No PDF ela aparece em fonte itálica, declarada como
                    assinatura digitada.
                  </span>
                </Field>
              )}
            </div>
            {signingRow.campaign.require_password && (
              <Field label="Senha da conta (documento de maior peso)">
                <input className={inputCls} type="password" value={password}
                  autoComplete="current-password"
                  onChange={(e) => setPassword(e.target.value)} />
                <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                  {mode === 'demo'
                    ? 'No demo a senha não é conferida; no sistema real ela é reautenticada antes de assinar.'
                    : 'A senha é conferida reautenticando a sua conta antes de assinar.'}
                </span>
              </Field>
            )}
            <label className="flex min-h-10 items-start gap-2 text-sm font-semibold">
              <input type="checkbox" className="mt-1 h-4 w-4 shrink-0"
                checked={acceptance}
                onChange={(e) => setAcceptance(e.target.checked)} />
              <span>{ACEITE_TEXTO}</span>
            </label>
            <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              {DECLARACAO_LIMITE}
            </p>
            {showRefuse && (
              <Field label="Motivo da recusa (opcional, fica registrado)">
                <textarea className={inputCls} rows={2} value={refuseReason}
                  onChange={(e) => setRefuseReason(e.target.value)} />
              </Field>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} disabled={busy}
                onClick={() => void sign()}>
                <FileSignature size={16} aria-hidden /> Assinar
              </button>
              <button type="button" className={btnGhost} disabled={busy}
                onClick={() => void saveDraft()}>
                Salvar rascunho
              </button>
              {!showRefuse ? (
                <button type="button" className={btnGhost}
                  onClick={() => setShowRefuse(true)}>
                  Recusar
                </button>
              ) : (
                <button type="button" className={btnGhost} disabled={busy}
                  onClick={() => void refuse()}>
                  Confirmar recusa
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Nova coleta */}
      <Modal open={Boolean(campaignForm)} wide title="Nova coleta"
        onClose={() => setCampaignForm(null)}>
        {campaignForm && (
          <div className="grid gap-3">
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
                PDF externo para leitura e assinatura interna
              </button>
            </div>
            {campaignForm.source === 'modelo' ? (
              <Field label="Modelo ativo">
                <select className={inputCls} value={campaignForm.template_id}
                  onChange={(e) => {
                    const template = state.templates
                      .find((t) => t.id === e.target.value);
                    setCampaignForm({
                      ...campaignForm, template_id: e.target.value,
                      title: template?.title ?? campaignForm.title,
                      category: template?.category ?? campaignForm.category,
                      privacy_class: template?.privacy_class
                        ?? campaignForm.privacy_class,
                      mode: template && template.mode !== 'ambos'
                        ? template.mode : campaignForm.mode,
                    });
                  }}>
                  <option value="">Escolha o modelo</option>
                  {state.templates.filter((t) => t.status === 'ativo')
                    .map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.title}
                      </option>
                    ))}
                </select>
              </Field>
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
                            title: form.title || file.name.replace(/\.pdf$/i, ''),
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
                    placeholder="Leia o PDF anexado e assine a ciência nesta plataforma."
                    onChange={(e) => setCampaignForm(
                      { ...campaignForm, body: e.target.value })} />
                </Field>
              </>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Título da coleta">
                <input className={inputCls} value={campaignForm.title}
                  onChange={(e) => setCampaignForm(
                    { ...campaignForm, title: e.target.value })} />
              </Field>
              <Field label="Categoria">
                <select className={inputCls} value={campaignForm.category}
                  onChange={(e) => setCampaignForm(
                    { ...campaignForm, category: e.target.value })}>
                  {CATEGORIAS.map((category) => (
                    <option key={category} value={category}>{category}</option>
                  ))}
                </select>
              </Field>
              <Field label="Modo">
                <select className={inputCls} value={campaignForm.mode}
                  onChange={(e) => setCampaignForm({
                    ...campaignForm, mode: e.target.value as SignatureMode,
                  })}>
                  <option value="individual">Individual, uma via por pessoa</option>
                  <option value="coletivo">Lista coletiva, um documento comum</option>
                </select>
              </Field>
              <Field label="Classe de privacidade">
                <select className={inputCls} value={campaignForm.privacy_class}
                  onChange={(e) => setCampaignForm({
                    ...campaignForm,
                    privacy_class: e.target.value as SignaturePrivacyClass,
                  })}>
                  {Object.entries(PRIVACY_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </Field>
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
              <Field label="Responsável">
                <select className={inputCls} value={campaignForm.responsible_id}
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
                <select className={inputCls} value={campaignForm.substitute_id}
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
            </div>
            <label className="flex min-h-10 items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 h-4 w-4 shrink-0"
                checked={campaignForm.require_password}
                onChange={(e) => setCampaignForm(
                  { ...campaignForm, require_password: e.target.checked })} />
              <span>Exigir confirmação de senha ao assinar (documento de maior peso)</span>
            </label>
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
                    .filter((member) => !audienceQuery.trim()
                      || memberDisplay(member).toLowerCase()
                        .includes(audienceQuery.trim().toLowerCase()))
                    .slice(0, 60)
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
              </div>
            )}
            <p className="text-sm" role="status">
              Público conferido: {campaignAudienceIds(campaignForm).length}{' '}
              pessoa(s). Ao abrir, vira lista nominal congelada; quem
              entrar na equipe depois não entra sozinho.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} disabled={busy}
                onClick={() => void createCampaign()}>
                Abrir coleta
              </button>
              <button type="button" className={btnGhost}
                onClick={() => setCampaignForm(null)}>
                Cancelar
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modelo e nova versão */}
      <Modal open={Boolean(templateForm)} wide
        title={versionOfId ? 'Nova versão do modelo' : 'Novo modelo'}
        onClose={() => { setTemplateForm(null); setVersionOfId(null); }}>
        {templateForm && (
          <div className="grid gap-3">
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
                  onChange={(e) => setTemplateForm(
                    { ...templateForm, category: e.target.value })}>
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
                <select className={inputCls} value={templateForm.privacy_class}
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
                  onChange={(e) => setTemplateForm(
                    { ...templateForm, instruction: e.target.value })} />
              </Field>
            </div>
            <Field label="Texto principal do documento">
              <textarea className={inputCls} rows={6} value={templateForm.body}
                onChange={(e) => setTemplateForm(
                  { ...templateForm, body: e.target.value })} />
            </Field>
            <Field label="Retenção do documento (dias, opcional)">
              <input className={inputCls} type="number" min={1}
                value={templateForm.retention_days}
                placeholder="Definir por categoria antes da primeira coleta real"
                onChange={(e) => setTemplateForm(
                  { ...templateForm, retention_days: e.target.value })} />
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
              <div className="grid gap-3">
                {templateForm.fields.map((field, index) => (
                  <div key={index}
                    className="grid gap-2 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700 sm:grid-cols-2">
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
                    <div className="grid gap-1">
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
                    </div>
                    <button type="button" className={btnGhost}
                      onClick={() => setTemplateForm({
                        ...templateForm,
                        fields: templateForm.fields
                          .filter((_, i) => i !== index),
                      })}>
                      Remover campo
                    </button>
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
                Encerrar fecha a coleta. Quem não assinou fica como
                expirado e o PDF final declara o resultado.
              </p>
            )}
            {action.kind === 'anular' && (
              <p className="text-sm">
                A assinatura anulada continua no histórico interno,
                marcada como anulada, e uma nova participação abre
                para a mesma pessoa.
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

      {tab === 'para-assinar' && pendingRows.length > 0 && (
        <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-400">
          Documentos concluídos saem desta lista e ficam em{' '}
          <Link className="font-bold underline"
            href="/documentos-e-assinaturas?aba=meus-documentos">
            Meus documentos
          </Link>.
        </p>
      )}
    </div>
  );
}
