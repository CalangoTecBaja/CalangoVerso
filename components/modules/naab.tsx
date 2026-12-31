'use client';

// NAAB, Núcleo de Apoio e Acolhimento ao Bajeiro (0055).
//
// Registro para a liderança de Recursos Humanos, visível só para
// quem enviou e para a liderança atual de RH. A privacidade é
// imposta no servidor (RLS e RPC); esta tela busca o recorte
// direto do banco e guarda em estado local, fora das coleções
// globais, da exportação geral e do CalangoGPT. Trocar de conta
// limpa o estado antes de qualquer nova leitura.
//
// Propostas que completam o pedido de Marcelo: estados do
// registro, resposta da liderança na conversa do próprio
// registro, urgência declarada por quem registra, encaminhamento
// só com consentimento (sem liberar leitura de ninguém aqui
// dentro), indicador agregado sem conteúdo só para a liderança e
// regras de acolhimento declaradas sem promessa que o sistema não
// cumpre.

import {
  CalendarClock, HeartHandshake, MessageCircle, Plus, Send,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fmtDateTime } from '@/lib/format';
import { tabHeader } from '@/lib/nav';
import {
  NAAB_CATEGORY_HINT, NAAB_CATEGORY_LABEL, NAAB_DEMO_KEY,
  NAAB_RULES, NAAB_SLOT_MODE_LABEL, NAAB_STATUS_LABEL,
  NAAB_URGENCY_LABEL, isNaabOpen, naabDemoSeed, naabLeaderSummary,
  sortNaabCases, validateNaabCaseInput, validateNaabMessage,
  validateNaabSlot, visibleNaabCases,
  type NaabBookedMode, type NaabCase, type NaabCaseInput,
  type NaabCategory, type NaabDemoState, type NaabLeaderSummary,
  type NaabMessage, type NaabSlot, type NaabSlotMode, type NaabStatus,
  type NaabUrgency,
} from '@/lib/naab';
import { isNucleoLeader } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { visibleMembers } from '@/lib/conta-oculta';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import {
  btnGhost, btnPrimary, cardCls, chipCls, Field, inputCls, Modal,
  PageHeader, warnCls,
} from '../ui';
import { CompactEmpty, IndicatorStrip, Pill, SectionBlock } from './shared';

const MISSING_0055 =
  'NAAB indisponível neste ambiente: falta aplicar a migration '
  + '0055 (NAAB) no Supabase. Nada foi gravado nem fingido.';

function isMissingNaab(error: { code?: string; message?: string }): boolean {
  const message = error.message ?? '';
  return error.code === '42P01' || error.code === 'PGRST202'
    || error.code === 'PGRST205'
    || /naab_(cases|messages|slots|create_case|status|list_slots)/i
      .test(message)
    || /relation .*naab.* does not exist/i.test(message);
}

const STATUS_TONE: Record<NaabStatus, 'neutral' | 'yellow' | 'green' | 'red'> = {
  recebido: 'yellow',
  em_acolhimento: 'yellow',
  aguardando_voce: 'red',
  em_andamento: 'neutral',
  concluido: 'green',
  encerrado_pela_pessoa: 'neutral',
};

const URGENCY_TONE: Record<NaabUrgency, 'neutral' | 'yellow' | 'red'> = {
  sem_pressa: 'neutral',
  preciso_resposta: 'yellow',
  urgente: 'red',
};

type View = 'meus' | 'caixa' | 'horarios';

export function NaabModule() {
  const { mode, data, currentUser, gestaoNucleos, nucleoMembers, toast } =
    useHub();
  const userId = currentUser?.id ?? null;
  const localIsLeader = Boolean(currentUser?.rh_leader);
  // No Supabase quem decide é naab_status, a mesma função do
  // servidor que libera leitura, resposta e publicação. O cálculo
  // local só vale na demonstração, sem servidor para confirmar.
  const [serverIsLeader, setServerIsLeader] = useState<boolean | null>(null);
  const isLeader = mode === 'demo'
    ? localIsLeader : serverIsLeader === true;
  const [view, setView] = useState<View>('meus');
  const [cases, setCases] = useState<NaabCase[]>([]);
  const [messages, setMessages] = useState<NaabMessage[]>([]);
  const [slots, setSlots] = useState<NaabSlot[]>([]);
  const [summary, setSummary] = useState<NaabLeaderSummary | null>(null);
  const [leaderNames, setLeaderNames] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<NaabCase | 'new' | null>(null);
  const [form, setForm] = useState<NaabCaseInput>({
    category: 'ocorrencia_comigo', title: '', body: '',
    urgency: 'sem_pressa', consent_forward: false,
  });
  const [reply, setReply] = useState('');
  const [forwardTo, setForwardTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [slotForm, setSlotForm] = useState({
    date: '', start: '14:00', end: '15:00',
    mode: 'ambos' as NaabSlotMode, meeting_detail: '',
  });
  const [bookMode, setBookMode] = useState<Record<string, NaabBookedMode>>({});
  const [bookCaseId, setBookCaseId] = useState('');
  const ownerRef = useRef<string | null>(null);

  const memberName = useCallback((id?: string | null) => {
    if (!id) return 'Pessoa da equipe';
    const member = data.members.find((m) => m.id === id);
    return member?.display_name || member?.full_name || 'Pessoa da equipe';
  }, [data.members]);

  // Liderança de RH pelo vínculo, para a tela nomear quem recebe.
  // No Supabase a RPC naab_status confirma; aqui é o mesmo vínculo.
  const localLeaderNames = useMemo(() => {
    const nucleo = gestaoNucleos.find(
      (n) => n.slug === 'recursos-humanos' || n.name === 'Recursos Humanos');
    if (!nucleo) return [];
    const ids = new Set([
      ...visibleMembers(data.members, currentUser?.id)
        .filter((m) => m.rh_leader || isNucleoLeader(
          m, nucleo.id, nucleoMembers, data.subsystems))
        .map((m) => m.id),
    ]);
    return [...ids].map((id) => memberName(id));
    }, [gestaoNucleos, nucleoMembers, memberName, data.members, data.subsystems, currentUser?.id]);

  const loadDemo = useCallback((): NaabDemoState => {
    try {
      const raw = window.localStorage.getItem(NAAB_DEMO_KEY);
      if (raw) return JSON.parse(raw) as NaabDemoState;
    } catch { /* seed abaixo */ }
    const seed = naabDemoSeed();
    try {
      window.localStorage.setItem(NAAB_DEMO_KEY, JSON.stringify(seed));
    } catch { /* memória basta */ }
    return seed;
  }, []);

  const saveDemo = useCallback((state: NaabDemoState) => {
    try {
      window.localStorage.setItem(NAAB_DEMO_KEY, JSON.stringify(state));
    } catch { /* memória basta */ }
  }, []);

  const applyDemo = useCallback((state: NaabDemoState) => {
    const visible = visibleNaabCases(state.cases, userId, isLeader);
    const visibleIds = new Set(visible.map((c) => c.id));
    setCases(sortNaabCases(visible));
    setMessages(state.messages.filter((m) => visibleIds.has(m.case_id)));
    setSlots(state.slots
      .filter((s) => s.status === 'ativo' || s.booked_by === userId
        || (isLeader && s.leader_id === userId))
      .map((s) => ({
        ...s,
        is_booked: Boolean(s.booked_by),
        booked_by_me: s.booked_by === userId,
        booked_by: isLeader ? s.booked_by : undefined,
        meeting_detail: isLeader || s.booked_by === userId
          ? s.meeting_detail : null,
      })));
    setSummary(isLeader ? naabLeaderSummary(state.cases, state.slots) : null);
    setLeaderNames(localLeaderNames);
  }, [userId, isLeader, localLeaderNames]);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setLoadError(null);
    if (mode === 'demo') {
      applyDemo(loadDemo());
      setLoading(false);
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setLoadError('Conexão com o banco indisponível nesta tela.');
      setLoading(false);
      return;
    }
    const [statusRes, casesRes, slotsRes] = await Promise.all([
      supabase.rpc('naab_status'),
      supabase.from('naab_cases').select('*')
        .order('created_at', { ascending: false }).limit(500),
      supabase.rpc('naab_list_slots'),
    ]);
    const firstError = statusRes.error ?? casesRes.error ?? slotsRes.error;
    if (firstError) {
      setLoadError(isMissingNaab(firstError)
        ? MISSING_0055
        : `Erro ao carregar o NAAB: ${firstError.message}`);
      setCases([]); setMessages([]); setSlots([]); setSummary(null);
      setServerIsLeader(null);
      setLoading(false);
      return;
    }
    const status = statusRes.data as {
      is_leader?: boolean;
      leaders?: { id: string; name: string }[];
    } | null;
    const leaderNow = status?.is_leader === true;
    setServerIsLeader(leaderNow);
    setLeaderNames((status?.leaders ?? []).map((l) => l.name));
    const loadedCases = sortNaabCases(
      (casesRes.data ?? []) as NaabCase[]);
    setCases(loadedCases);
    setSlots((slotsRes.data ?? []) as NaabSlot[]);
    if (loadedCases.length) {
      const messagesRes = await supabase.from('naab_messages')
        .select('*')
        .in('case_id', loadedCases.map((c) => c.id))
        .order('created_at', { ascending: true }).limit(2000);
      if (messagesRes.error) {
        setLoadError(
          `Erro ao carregar a conversa: ${messagesRes.error.message}`);
      } else {
        setMessages((messagesRes.data ?? []) as NaabMessage[]);
      }
    } else {
      setMessages([]);
    }
    if (leaderNow) {
      const summaryRes = await supabase.rpc('naab_leader_summary');
      setSummary(summaryRes.error
        ? null : summaryRes.data as NaabLeaderSummary);
    } else {
      setSummary(null);
    }
    setLoading(false);
  }, [mode, userId, applyDemo, loadDemo]);

  // Troca de conta limpa o recorte antes de ler de novo: registro
  // de outra sessão nunca fica na tela.
  useEffect(() => {
    if (ownerRef.current !== userId) {
      ownerRef.current = userId;
      setCases([]); setMessages([]); setSlots([]); setSummary(null);
      setServerIsLeader(null);
      setSelectedId(null); setView('meus'); setReply('');
    }
    void load();
  }, [userId, load]);

  const ownCases = useMemo(
    () => cases.filter((c) => c.author_id === userId), [cases, userId]);
  const inboxCases = useMemo(
    () => cases.filter((c) => c.author_id !== userId), [cases, userId]);
  const listed = view === 'caixa' ? inboxCases : ownCases;
  const filtered = listed.filter((c) =>
    (!statusFilter || c.status === statusFilter)
    && (!categoryFilter || c.category === categoryFilter)
    && (!query.trim()
      || `${c.title} ${c.body} ${memberName(c.author_id)}`
        .toLowerCase().includes(query.trim().toLowerCase())));
  const selected = cases.find((c) => c.id === selectedId) ?? null;
  const selectedMessages = selected
    ? messages.filter((m) => m.case_id === selected.id) : [];
  const ownOpen = ownCases.filter((c) => isNaabOpen(c.status));
  const inboxOpen = inboxCases.filter((c) => isNaabOpen(c.status));

  const rpc = async (
    name: string, args: Record<string, unknown>,
    success: string,
  ): Promise<boolean> => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) { toast('Conexão indisponível.', 'erro'); return false; }
    setBusy(true);
    const { error } = await supabase.rpc(name, args);
    setBusy(false);
    if (error) {
      toast(isMissingNaab(error) ? MISSING_0055 : error.message, 'erro');
      return false;
    }
    toast(success);
    await load();
    return true;
  };

  const demoMutate = (
    mutate: (state: NaabDemoState) => string | null, success: string,
  ): boolean => {
    const state = loadDemo();
    const error = mutate(state);
    if (error) { toast(error, 'erro'); return false; }
    saveDemo(state);
    applyDemo(state);
    toast(success);
    return true;
  };

  const openNew = () => {
    setForm({
      category: 'ocorrencia_comigo', title: '', body: '',
      urgency: 'sem_pressa', consent_forward: false,
    });
    setEditing('new');
  };

  const openEdit = (record: NaabCase) => {
    setForm({
      category: record.category, title: record.title,
      body: record.body, urgency: record.urgency,
      consent_forward: record.consent_forward,
    });
    setEditing(record);
  };

  const submitCase = async () => {
    const error = validateNaabCaseInput(form);
    if (error) { toast(error, 'erro'); return; }
    if (mode === 'demo') {
      const now = new Date().toISOString();
      const ok = demoMutate((state) => {
        if (editing === 'new') {
          state.cases.unshift({
            id: `naab-${Date.now().toString(36)}`,
            author_id: userId!, ...form,
            title: form.title.trim(), body: form.body.trim(),
            status: 'recebido', created_at: now, updated_at: now,
          });
        } else if (editing) {
          const record = state.cases.find((c) => c.id === editing.id);
          if (!record || record.author_id !== userId) {
            return 'Registro não encontrado para você.';
          }
          if (record.status !== 'recebido') {
            return 'Depois do acolhimento, ajuste pela conversa.';
          }
          Object.assign(record, form, {
            title: form.title.trim(), body: form.body.trim(),
            updated_at: now,
          });
        }
        return null;
      }, editing === 'new'
        ? 'Registro enviado para a liderança de RH.'
        : 'Registro atualizado.');
      if (ok) setEditing(null);
      return;
    }
    const ok = editing === 'new'
      ? await rpc('naab_create_case', {
        p_category: form.category, p_title: form.title,
        p_body: form.body, p_urgency: form.urgency,
        p_consent_forward: form.consent_forward,
      }, 'Registro enviado para a liderança de RH.')
      : editing
        ? await rpc('naab_update_own_case', {
          p_case_id: editing.id, p_category: form.category,
          p_title: form.title, p_body: form.body,
          p_urgency: form.urgency,
          p_consent_forward: form.consent_forward,
        }, 'Registro atualizado.')
        : false;
    if (ok) setEditing(null);
  };

  const sendReply = async () => {
    if (!selected) return;
    const error = validateNaabMessage(reply);
    if (error) { toast(error, 'erro'); return; }
    if (mode === 'demo') {
      const now = new Date().toISOString();
      const ok = demoMutate((state) => {
        const record = state.cases.find((c) => c.id === selected.id);
        if (!record) return 'Registro não encontrado.';
        if (!isNaabOpen(record.status)) return 'Registro encerrado.';
        state.messages.push({
          id: `naab-msg-${Date.now().toString(36)}`,
          case_id: record.id, author_id: userId!,
          body: reply.trim(), created_at: now,
        });
        record.last_message_at = now;
        record.updated_at = now;
        if (isLeader && record.author_id !== userId) {
          record.first_response_at ??= now;
          if (record.status === 'recebido') {
            record.status = 'em_acolhimento';
          }
        }
        if (record.author_id === userId
          && record.status === 'aguardando_voce') {
          record.status = 'em_andamento';
        }
        return null;
      }, 'Mensagem enviada na conversa do registro.');
      if (ok) setReply('');
      return;
    }
    const ok = await rpc('naab_add_message', {
      p_case_id: selected.id, p_body: reply,
    }, 'Mensagem enviada na conversa do registro.');
    if (ok) setReply('');
  };

  const setStatus = async (record: NaabCase, status: NaabStatus) => {
    if (mode === 'demo') {
      demoMutate((state) => {
        const row = state.cases.find((c) => c.id === record.id);
        if (!row) return 'Registro não encontrado.';
        row.status = status;
        row.concluded_at = isNaabOpen(status)
          ? null : new Date().toISOString();
        row.updated_at = new Date().toISOString();
        return null;
      }, `Registro marcado como ${NAAB_STATUS_LABEL[status]}.`);
      return;
    }
    await rpc('naab_set_case_status', {
      p_case_id: record.id, p_status: status,
    }, `Registro marcado como ${NAAB_STATUS_LABEL[status]}.`);
  };

  const setConsent = async (record: NaabCase, consent: boolean) => {
    if (mode === 'demo') {
      demoMutate((state) => {
        const row = state.cases.find((c) => c.id === record.id);
        if (!row || row.author_id !== userId) {
          return 'Registro não encontrado para você.';
        }
        row.consent_forward = consent;
        return null;
      }, consent
        ? 'Consentimento de encaminhamento marcado.'
        : 'Consentimento de encaminhamento retirado.');
      return;
    }
    await rpc('naab_set_consent', {
      p_case_id: record.id, p_consent: consent,
    }, consent
      ? 'Consentimento de encaminhamento marcado.'
      : 'Consentimento de encaminhamento retirado.');
  };

  const markForwarded = async () => {
    if (!selected) return;
    if (forwardTo.trim().length < 2) {
      toast('Informe para onde foi encaminhado.', 'erro');
      return;
    }
    if (mode === 'demo') {
      const ok = demoMutate((state) => {
        const row = state.cases.find((c) => c.id === selected.id);
        if (!row) return 'Registro não encontrado.';
        if (!row.consent_forward) {
          return 'Sem consentimento, não encaminha.';
        }
        row.forwarded_to = forwardTo.trim();
        row.forwarded_at = new Date().toISOString();
        row.forwarded_by = userId;
        return null;
      }, 'Encaminhamento registrado, sem liberar leitura de ninguém.');
      if (ok) setForwardTo('');
      return;
    }
    const ok = await rpc('naab_mark_forwarded', {
      p_case_id: selected.id, p_destination: forwardTo,
    }, 'Encaminhamento registrado, sem liberar leitura de ninguém.');
    if (ok) setForwardTo('');
  };

  const publishSlot = async () => {
    const starts = slotForm.date
      ? new Date(`${slotForm.date}T${slotForm.start}:00`) : null;
    const ends = slotForm.date
      ? new Date(`${slotForm.date}T${slotForm.end}:00`) : null;
    const input = {
      starts_at: starts?.toISOString() ?? '',
      ends_at: ends?.toISOString() ?? '',
      mode: slotForm.mode,
      meeting_detail: slotForm.meeting_detail,
    };
    const error = validateNaabSlot(input);
    if (error) { toast(error, 'erro'); return; }
    if (mode === 'demo') {
      const ok = demoMutate((state) => {
        const overlap = state.slots.some((s) =>
          s.leader_id === userId && s.status === 'ativo'
          && s.starts_at < input.ends_at && s.ends_at > input.starts_at);
        if (overlap) return 'Já existe horário seu nesse intervalo.';
        state.slots.push({
          id: `naab-slot-${Date.now().toString(36)}`,
          leader_id: userId!, leader_name: memberName(userId),
          starts_at: input.starts_at, ends_at: input.ends_at,
          mode: input.mode, status: 'ativo',
          is_booked: false, booked_by_me: false,
          meeting_detail: input.meeting_detail.trim() || null,
        });
        return null;
      }, 'Horário publicado para a equipe reservar.');
      if (ok) setSlotForm({ ...slotForm, date: '', meeting_detail: '' });
      return;
    }
    const ok = await rpc('naab_publish_slot', {
      p_starts_at: input.starts_at, p_ends_at: input.ends_at,
      p_mode: input.mode,
      p_meeting_detail: input.meeting_detail.trim() || null,
    }, 'Horário publicado para a equipe reservar.');
    if (ok) setSlotForm({ ...slotForm, date: '', meeting_detail: '' });
  };

  const bookSlot = async (slot: NaabSlot) => {
    const chosen = slot.mode === 'ambos'
      ? (bookMode[slot.id] ?? 'presencial') : slot.mode;
    if (mode === 'demo') {
      demoMutate((state) => {
        const row = state.slots.find((s) => s.id === slot.id);
        if (!row || row.status !== 'ativo' || row.booked_by) {
          return 'Horário indisponível ou já reservado.';
        }
        if (row.leader_id === userId) {
          return 'A liderança não reserva o próprio horário.';
        }
        row.booked_by = userId;
        row.booked_mode = chosen;
        row.booked_case_id = bookCaseId || null;
        return null;
      }, 'Conversa reservada com a liderança de RH.');
      return;
    }
    await rpc('naab_book_slot', {
      p_slot_id: slot.id, p_mode: chosen,
      p_case_id: bookCaseId || null,
    }, 'Conversa reservada com a liderança de RH.');
  };

  const cancelBooking = async (slot: NaabSlot) => {
    if (mode === 'demo') {
      demoMutate((state) => {
        const row = state.slots.find((s) => s.id === slot.id);
        if (!row || row.booked_by !== userId) {
          return 'Reserva não encontrada para você.';
        }
        row.booked_by = null;
        row.booked_mode = null;
        row.booked_case_id = null;
        return null;
      }, 'Reserva cancelada, horário liberado.');
      return;
    }
    await rpc('naab_cancel_booking', { p_slot_id: slot.id },
      'Reserva cancelada, horário liberado.');
  };

  const cancelSlot = async (slot: NaabSlot) => {
    if (mode === 'demo') {
      demoMutate((state) => {
        const row = state.slots.find((s) => s.id === slot.id);
        if (!row || row.leader_id !== userId) {
          return 'Horário não encontrado para você.';
        }
        row.status = 'cancelado';
        return null;
      }, 'Horário cancelado.');
      return;
    }
    await rpc('naab_cancel_slot', { p_slot_id: slot.id },
      'Horário cancelado.');
  };

  const caseCard = (record: NaabCase) => (
    <button
      key={record.id}
      type="button"
      onClick={() => setSelectedId(record.id)}
      aria-pressed={selectedId === record.id}
      className={`w-full rounded-xl border p-3 text-left transition ${
        selectedId === record.id
          ? 'border-neutral-900 bg-neutral-100 dark:border-neutral-100 dark:bg-carbon-800'
          : 'border-neutral-200 bg-white hover:border-neutral-400 dark:border-carbon-700 dark:bg-carbon-850'
      }`}
    >
      <span className="flex flex-wrap items-center gap-1.5">
        <Pill tone={STATUS_TONE[record.status]}>
          {NAAB_STATUS_LABEL[record.status]}
        </Pill>
        <Pill tone={URGENCY_TONE[record.urgency]}>
          {NAAB_URGENCY_LABEL[record.urgency]}
        </Pill>
        <Pill>{NAAB_CATEGORY_LABEL[record.category]}</Pill>
      </span>
      <span className="mt-2 block break-words font-semibold leading-snug">
        {record.title}
      </span>
      <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
        {record.author_id === userId
          ? 'Seu registro'
          : `De ${memberName(record.author_id)}`}
        {' · '}{fmtDateTime(record.last_message_at ?? record.created_at)}
      </span>
    </button>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        {...tabHeader('naab', 'naab')}
        actions={(
          <button type="button" className={btnPrimary} onClick={openNew}>
            <Plus size={16} aria-hidden /> Novo registro
          </button>
        )}
      />

      <section className={`${cardCls} density-card p-4`}>
        <div className="flex flex-wrap items-start gap-3">
          <HeartHandshake
            size={28} aria-hidden
            className="mt-0.5 shrink-0 text-yellow-700 dark:text-calango"
          />
          <div className="min-w-0 flex-1 basis-64">
            <h2 className="font-title text-xl leading-tight">
              Núcleo de Apoio e Acolhimento ao Bajeiro
            </h2>
            <p className="mt-1 break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
              Um caminho direto com Recursos Humanos para ocorrência,
              mediação de conflito e proposta de melhoria no âmbito
              pessoal. Você também pode reservar uma conversa com a
              liderança de RH, presencial ou virtual.
            </p>
            <p className="mt-2 break-words text-sm font-semibold">
              {leaderNames.length
                ? `Responsável atual: ${leaderNames.join(', ')} `
                  + '(liderança de Recursos Humanos).'
                : 'Sem liderança de Recursos Humanos definida no '
                  + 'momento: o registro fica guardado e só será lido '
                  + 'quando houver liderança.'}
            </p>
            {mode === 'demo' && (
              <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                Demonstração com dados fictícios [DEMO] e seleção de
                perfil, que não é login real. Nunca registre assunto
                real aqui.
              </p>
            )}
          </div>
        </div>
        <details className="mt-3">
          <summary className="min-h-10 cursor-pointer py-2 text-sm font-bold">
            Como funciona e quem vê
          </summary>
          <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
            {NAAB_RULES.map((rule) => <li key={rule}>{rule}</li>)}
          </ul>
        </details>
      </section>

      {loadError && (
        <div role="alert" className={warnCls}>
          <p className="break-words">{loadError}</p>
          <button
            type="button" className={`${btnGhost} mt-2`}
            onClick={() => void load()}
          >
            Tentar de novo
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Visões do NAAB">
        <button
          type="button" className={chipCls(view === 'meus')}
          aria-pressed={view === 'meus'} onClick={() => setView('meus')}
        >
          Meus registros{ownOpen.length ? ` (${ownOpen.length} abertos)` : ''}
        </button>
        {isLeader && (
          <button
            type="button" className={chipCls(view === 'caixa')}
            aria-pressed={view === 'caixa'} onClick={() => setView('caixa')}
          >
            Caixa do RH{inboxOpen.length ? ` (${inboxOpen.length} abertos)` : ''}
          </button>
        )}
        <button
          type="button" className={chipCls(view === 'horarios')}
          aria-pressed={view === 'horarios'}
          onClick={() => setView('horarios')}
        >
          <CalendarClock size={16} aria-hidden /> Horários de conversa
        </button>
      </div>

      {isLeader && summary && view === 'caixa' && (
        <IndicatorStrip
          label="Indicador agregado do NAAB, sem conteúdo"
          items={[
            {
              label: 'Abertos',
              value: inboxOpen.length + ownOpen.length,
              hint: 'registros em andamento',
            },
            {
              label: 'Urgentes abertos',
              value: summary.by_urgency_open.urgente ?? 0,
              tone: (summary.by_urgency_open.urgente ?? 0) > 0
                ? 'red' : 'neutral',
              hint: 'urgência declarada por quem registrou',
            },
            {
              label: 'Primeira resposta',
              value: summary.avg_first_response_hours === null
                ? 'sem resposta ainda'
                : `${summary.avg_first_response_hours}h em média`,
              hint: 'tempo até a liderança responder',
            },
            {
              label: 'Horários futuros',
              value: summary.slots_upcoming,
              hint: `${summary.slots_booked_upcoming} reservados`,
            },
          ]}
        />
      )}

      {view !== 'horarios' && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <SectionBlock
            title={view === 'caixa' ? 'Caixa do RH' : 'Meus registros'}
            subtitle={view === 'caixa'
              ? 'Só a liderança atual de RH vê esta caixa.'
              : 'Só você e a liderança atual de RH veem.'}
          >
            <div className="mb-3 grid gap-2 sm:grid-cols-3">
              <Field label="Buscar">
                <input
                  className={inputCls} value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Título ou texto"
                />
              </Field>
              <Field label="Estado">
                <select
                  className={inputCls} value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">Todos</option>
                  {(Object.keys(NAAB_STATUS_LABEL) as NaabStatus[])
                    .map((status) => (
                      <option key={status} value={status}>
                        {NAAB_STATUS_LABEL[status]}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Tipo">
                <select
                  className={inputCls} value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                >
                  <option value="">Todos</option>
                  {(Object.keys(NAAB_CATEGORY_LABEL) as NaabCategory[])
                    .map((category) => (
                      <option key={category} value={category}>
                        {NAAB_CATEGORY_LABEL[category]}
                      </option>
                    ))}
                </select>
              </Field>
            </div>
            {loading ? (
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Carregando o seu recorte do NAAB.
              </p>
            ) : filtered.length ? (
              <div className="space-y-2">{filtered.map(caseCard)}</div>
            ) : (
              <CompactEmpty
                title={view === 'caixa'
                  ? 'Nenhum registro na caixa'
                  : 'Nenhum registro seu'}
                hint={view === 'caixa'
                  ? 'Quando alguém registrar, aparece aqui só para a liderança de RH.'
                  : 'Quando precisar, registre aqui ou reserve uma conversa.'}
              />
            )}
          </SectionBlock>

          <SectionBlock
            title={selected ? selected.title : 'Conversa do registro'}
            subtitle={selected
              ? `${NAAB_CATEGORY_LABEL[selected.category]} · `
                + `${NAAB_STATUS_LABEL[selected.status]}`
              : 'Escolha um registro para ver a conversa.'}
          >
            {!selected ? (
              <CompactEmpty
                title="Nada selecionado"
                hint="A conversa com a liderança de RH fica dentro do próprio registro."
              />
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  {selected.author_id === userId
                    ? 'Registro seu'
                    : `Registro de ${memberName(selected.author_id)}`}
                  {' · '}{fmtDateTime(selected.created_at)}
                  {' · '}{NAAB_URGENCY_LABEL[selected.urgency]}
                </p>
                <p className="whitespace-pre-wrap break-words rounded-xl bg-neutral-100 p-3 text-sm leading-relaxed dark:bg-carbon-800">
                  {selected.body}
                </p>
                {selected.forwarded_at && (
                  <p className="break-words text-sm">
                    Encaminhado para {selected.forwarded_to} em{' '}
                    {fmtDateTime(selected.forwarded_at)}, com
                    consentimento. Ninguém ganhou leitura aqui dentro.
                  </p>
                )}
                {selected.author_id === userId && (
                  <label className="flex min-h-10 items-start gap-2 text-sm leading-relaxed">
                    <input
                      type="checkbox" className="mt-1"
                      checked={selected.consent_forward}
                      onChange={(e) => void setConsent(
                        selected, e.target.checked)}
                    />
                    <span>
                      Autorizo a liderança de RH a encaminhar este
                      assunto para outra instância da equipe, se
                      precisar. Sem esta marca, não encaminha.
                    </span>
                  </label>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {selected.author_id === userId
                    && selected.status === 'recebido' && (
                    <button
                      type="button" className={btnGhost}
                      onClick={() => openEdit(selected)}
                    >
                      Editar registro
                    </button>
                  )}
                  {selected.author_id === userId
                    && isNaabOpen(selected.status) && (
                    <button
                      type="button" className={btnGhost} disabled={busy}
                      onClick={() => void setStatus(
                        selected, 'encerrado_pela_pessoa')}
                    >
                      Encerrar meu registro
                    </button>
                  )}
                  {selected.author_id === userId
                    && selected.status === 'encerrado_pela_pessoa' && (
                    <button
                      type="button" className={btnGhost} disabled={busy}
                      onClick={() => void setStatus(selected, 'recebido')}
                    >
                      Reabrir registro
                    </button>
                  )}
                  {isLeader && selected.author_id !== userId
                    && ([
                      'em_acolhimento', 'aguardando_voce',
                      'em_andamento', 'concluido',
                    ] as NaabStatus[])
                      .filter((status) => status !== selected.status)
                      .map((status) => (
                        <button
                          key={status} type="button" className={btnGhost}
                          disabled={busy}
                          onClick={() => void setStatus(selected, status)}
                        >
                          {NAAB_STATUS_LABEL[status]}
                        </button>
                      ))}
                  {isNaabOpen(selected.status) && (
                    <button
                      type="button" className={btnGhost}
                      onClick={() => {
                        setBookCaseId(
                          selected.author_id === userId ? selected.id : '');
                        setView('horarios');
                      }}
                    >
                      <CalendarClock size={16} aria-hidden />
                      Conversar com o RH
                    </button>
                  )}
                </div>
                {isLeader && selected.author_id !== userId && (
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-0 flex-1 basis-56">
                      <Field label="Encaminhar com consentimento para">
                        <input
                          className={inputCls} value={forwardTo}
                          onChange={(e) => setForwardTo(e.target.value)}
                          placeholder="Ex.: Capitania, Orientador"
                          disabled={!selected.consent_forward}
                        />
                      </Field>
                    </div>
                    <button
                      type="button" className={btnGhost} disabled={busy
                        || !selected.consent_forward}
                      onClick={() => void markForwarded()}
                    >
                      Registrar encaminhamento
                    </button>
                    {!selected.consent_forward && (
                      <p className="w-full text-xs text-neutral-600 dark:text-neutral-400">
                        Sem consentimento de quem registrou, o
                        encaminhamento fica bloqueado.
                      </p>
                    )}
                  </div>
                )}
                <div className="space-y-2" aria-label="Conversa">
                  {selectedMessages.length ? selectedMessages.map((m) => (
                    <article
                      key={m.id}
                      className={`rounded-xl border p-3 ${
                        m.author_id === userId
                          ? 'border-neutral-300 bg-neutral-50 dark:border-carbon-600 dark:bg-carbon-800'
                          : 'border-neutral-200 dark:border-carbon-700'
                      }`}
                    >
                      <p className="text-xs font-bold">
                        {m.author_id === userId
                          ? 'Você' : memberName(m.author_id)}
                        <span className="ml-2 font-normal text-neutral-600 dark:text-neutral-400">
                          {fmtDateTime(m.created_at)}
                        </span>
                      </p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">
                        {m.body}
                      </p>
                    </article>
                  )) : (
                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                      <MessageCircle
                        size={15} aria-hidden className="mr-1 inline"
                      />
                      Ainda sem resposta na conversa.
                    </p>
                  )}
                </div>
                {isNaabOpen(selected.status) && (
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-0 flex-1 basis-64">
                      <Field label="Responder na conversa">
                        <textarea
                          className={inputCls} rows={3} value={reply}
                          onChange={(e) => setReply(e.target.value)}
                          placeholder={isLeader
                            && selected.author_id !== userId
                            ? 'Resposta da liderança de RH'
                            : 'Complemente ou responda aqui'}
                        />
                      </Field>
                    </div>
                    <button
                      type="button" className={btnPrimary} disabled={busy}
                      onClick={() => void sendReply()}
                    >
                      <Send size={16} aria-hidden /> Enviar
                    </button>
                  </div>
                )}
              </div>
            )}
          </SectionBlock>
        </div>
      )}

      {view === 'horarios' && (
        <div className="space-y-4">
          {isLeader && (
            <SectionBlock
              title="Publicar horário"
              subtitle="A equipe reserva nos momentos que você disponibilizar."
            >
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                <Field label="Data">
                  <input
                    type="date" className={inputCls} value={slotForm.date}
                    onChange={(e) => setSlotForm({
                      ...slotForm, date: e.target.value })}
                  />
                </Field>
                <Field label="Início">
                  <input
                    type="time" className={inputCls} value={slotForm.start}
                    onChange={(e) => setSlotForm({
                      ...slotForm, start: e.target.value })}
                  />
                </Field>
                <Field label="Fim">
                  <input
                    type="time" className={inputCls} value={slotForm.end}
                    onChange={(e) => setSlotForm({
                      ...slotForm, end: e.target.value })}
                  />
                </Field>
                <Field label="Formato">
                  <select
                    className={inputCls} value={slotForm.mode}
                    onChange={(e) => setSlotForm({
                      ...slotForm, mode: e.target.value as NaabSlotMode })}
                  >
                    {(Object.keys(NAAB_SLOT_MODE_LABEL) as NaabSlotMode[])
                      .map((slotMode) => (
                        <option key={slotMode} value={slotMode}>
                          {NAAB_SLOT_MODE_LABEL[slotMode]}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="Local ou link">
                  <input
                    className={inputCls} value={slotForm.meeting_detail}
                    onChange={(e) => setSlotForm({
                      ...slotForm, meeting_detail: e.target.value })}
                    placeholder="Só quem reservar vê"
                  />
                </Field>
              </div>
              <button
                type="button" className={`${btnPrimary} mt-3`}
                disabled={busy} onClick={() => void publishSlot()}
              >
                Publicar horário
              </button>
            </SectionBlock>
          )}

          <SectionBlock
            title="Horários de conversa"
            subtitle="Local e link só aparecem para quem reservou e para a liderança."
          >
            {ownOpen.length > 0 && (
              <div className="mb-3 max-w-xl">
                <Field label="Ligar a reserva a um registro seu (opcional)">
                  <select
                    className={inputCls} value={bookCaseId}
                    onChange={(e) => setBookCaseId(e.target.value)}
                  >
                    <option value="">Sem registro ligado</option>
                    {ownOpen.map((record) => (
                      <option key={record.id} value={record.id}>
                        {record.title}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            )}
            {loading ? (
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Carregando horários.
              </p>
            ) : slots.length ? (
              <div className="grid gap-2 md:grid-cols-2">
                {slots.map((slot) => (
                  <article
                    key={slot.id}
                    className="rounded-xl border border-neutral-200 p-3 dark:border-carbon-700"
                  >
                    <p className="font-semibold leading-snug">
                      {fmtDateTime(slot.starts_at)} até{' '}
                      {fmtDateTime(slot.ends_at)}
                    </p>
                    <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                      Com {slot.leader_name ?? memberName(slot.leader_id)}
                      {' · '}{NAAB_SLOT_MODE_LABEL[slot.mode]}
                      {slot.booked_mode
                        ? ` · reservado ${slot.booked_mode}` : ''}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {slot.status === 'cancelado' ? (
                        <Pill tone="red">Cancelado pela liderança</Pill>
                      ) : slot.booked_by_me ? (
                        <Pill tone="green">Sua reserva</Pill>
                      ) : slot.is_booked ? (
                        <Pill>Reservado</Pill>
                      ) : (
                        <Pill tone="yellow">Disponível</Pill>
                      )}
                      {isLeader && slot.booked_by && (
                        <span className="text-sm">
                          Reservado por {memberName(slot.booked_by)}
                        </span>
                      )}
                    </div>
                    {slot.meeting_detail
                      && (slot.booked_by_me || isLeader) && (
                      <p className="mt-2 break-words text-sm">
                        Local ou link: {slot.meeting_detail}
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap items-end gap-2">
                      {slot.status === 'ativo' && !slot.is_booked
                        && slot.leader_id !== userId && (
                        <>
                          {slot.mode === 'ambos' && (
                            <Field label="Formato da conversa">
                              <select
                                className={inputCls}
                                value={bookMode[slot.id] ?? 'presencial'}
                                onChange={(e) => setBookMode({
                                  ...bookMode,
                                  [slot.id]: e.target.value as NaabBookedMode,
                                })}
                              >
                                <option value="presencial">Presencial</option>
                                <option value="virtual">Virtual</option>
                              </select>
                            </Field>
                          )}
                          <button
                            type="button" className={btnPrimary}
                            disabled={busy}
                            onClick={() => void bookSlot(slot)}
                          >
                            Reservar conversa
                          </button>
                        </>
                      )}
                      {slot.booked_by_me && slot.status === 'ativo' && (
                        <button
                          type="button" className={btnGhost} disabled={busy}
                          onClick={() => void cancelBooking(slot)}
                        >
                          Cancelar minha reserva
                        </button>
                      )}
                      {isLeader && slot.leader_id === userId
                        && slot.status === 'ativo' && (
                        <button
                          type="button" className={btnGhost} disabled={busy}
                          onClick={() => void cancelSlot(slot)}
                        >
                          Cancelar horário
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <CompactEmpty
                title="Nenhum horário publicado"
                hint={isLeader
                  ? 'Publique momentos acima para a equipe reservar.'
                  : 'A liderança de RH ainda não publicou horários. O registro escrito continua aberto.'}
              />
            )}
          </SectionBlock>
        </div>
      )}

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Novo registro no NAAB' : 'Editar registro'}
        wide
      >
        <div className="space-y-3">
          <p className="break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
            Só você e a liderança atual de Recursos Humanos veem.
            A liderança vê quem mandou: não é anônimo.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Tipo">
              <select
                className={inputCls} value={form.category}
                onChange={(e) => setForm({
                  ...form, category: e.target.value as NaabCategory })}
              >
                {(Object.keys(NAAB_CATEGORY_LABEL) as NaabCategory[])
                  .map((category) => (
                    <option key={category} value={category}>
                      {NAAB_CATEGORY_LABEL[category]}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Pressa para você">
              <select
                className={inputCls} value={form.urgency}
                onChange={(e) => setForm({
                  ...form, urgency: e.target.value as NaabUrgency })}
              >
                {(Object.keys(NAAB_URGENCY_LABEL) as NaabUrgency[])
                  .map((urgency) => (
                    <option key={urgency} value={urgency}>
                      {NAAB_URGENCY_LABEL[urgency]}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            {NAAB_CATEGORY_HINT[form.category]}
          </p>
          <Field label="Título">
            <input
              className={inputCls} value={form.title} maxLength={160}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Resumo do seu jeito"
            />
          </Field>
          <Field label="O que você quer registrar">
            <textarea
              className={inputCls} rows={7} value={form.body}
              maxLength={8000}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              placeholder="Conte o que aconteceu, o que você viu ou o que propõe."
            />
          </Field>
          <label className="flex min-h-10 items-start gap-2 text-sm leading-relaxed">
            <input
              type="checkbox" className="mt-1"
              checked={form.consent_forward}
              onChange={(e) => setForm({
                ...form, consent_forward: e.target.checked })}
            />
            <span>
              Autorizo encaminhar para outra instância da equipe se
              precisar. Posso mudar isso depois no registro.
            </span>
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button" className={btnGhost}
              onClick={() => setEditing(null)}
            >
              Cancelar
            </button>
            <button
              type="button" className={btnPrimary} disabled={busy}
              onClick={() => void submitCase()}
            >
              {editing === 'new' ? 'Enviar para o RH' : 'Salvar registro'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
