'use client';

// Perfil individual do membro (/equipe/membros/[id]).
// Abas por categoria com permissão granular: Dados pessoais, Saúde e
// Emergência só para a própria pessoa ou quem tem a permissão da categoria
// (selo técnico de Administrador não acessa saúde). CPF/RG mascarados;
// revelar exige finalidade e grava log de auditoria (sem o valor).

import {
  ArrowLeft, CreditCard, Download, Eye, Pencil, Plus, RefreshCw, ShieldCheck,
  Siren, Star, Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ageLabel } from '@/lib/birthdays';
import { fmtDate, fmtDateTime } from '@/lib/format';
import {
  COMPLETENESS_LABELS, SENSITIVE_ACTION_LABELS, SENSITIVE_CATEGORY_LABELS,
  SITUATION_LABELS, allergyLabel, bloodTypeLabel, canAccessCategory,
  displayName, entryLabel, formatCpf, formatPhoneBR, isLeadership,
  isValidPhoneBR, maskCpf, maskRg, normalizePhoneBR, phoneInputMask,
  primaryRole,
} from '@/lib/members';
import {
  canHierarquia as can, effectiveMemberPermissions as memberPermissions,
  gestaoNucleoPendency, hasAccumulatedRoles, isPilot, isSystemAdmin,
  memberRoleSummary, nucleosOfMember, singleRoleOf,
} from '@/lib/hierarquia';
import { useHub, type MemberSensitiveData } from '@/lib/store';
import {
  ROLE_LABELS, type Member, type MemberEmergencyContact,
  type SensitiveAccessLog,
} from '@/lib/types';
import {
  btnGhost, btnPrimary, cardCls, Field, inputCls, Modal,
  RestrictedNotice,
} from '../ui';
import {
  HierarchyNoticeBanner, MemberIdentityPills, PilotFunctionControl,
} from './hierarquia-panels';
import {
  CarteirinhaModal, DataRequestsPanel, EmergencyModal, ExportMembersModal,
  MemberAvatar, MemberFormModal, PrivacyPolicyPanel, useMemberDerived,
} from './membros';
import { CompactEmpty, IndicatorStrip, Pill, SectionBlock, SubsystemChip, useNames } from './shared';

type ProfileTab =
  | 'visao-geral' | 'dados-pessoais' | 'saude' | 'emergencia' | 'historico'
  | 'configuracoes';

const TABS: { slug: ProfileTab; label: string }[] = [
  { slug: 'visao-geral', label: 'Visão geral' },
  { slug: 'dados-pessoais', label: 'Dados pessoais' },
  { slug: 'saude', label: 'Saúde' },
  { slug: 'emergencia', label: 'Emergência' },
  { slug: 'historico', label: 'Histórico' },
  { slug: 'configuracoes', label: 'Configurações' },
];

// Completude do essencial da ficha: curso, documentos e saúde são
// obrigatórios, junto de telefone, emergência, cargo, subsistema e
// ingresso. Pendência sensível aparece só pela categoria genérica
// (Documentos, Saúde), nunca pelo valor nem pelo campo detalhado.
const ESSENTIAL_PENDING = [
  'Curso', 'Telefone de contato', 'Documentos', 'Saúde',
  'Contato de emergência', 'Cargo', 'Cargo único',
  'Núcleo principal de Gestão', 'Subsistema', 'Ingresso na equipe',
] as const;

type EssentialPending = (typeof ESSENTIAL_PENDING)[number];

/** Normaliza qualquer nome de pendência do cálculo (frente A) para o
 *  rótulo genérico exibível. Desconhecido é descartado: nada de expor
 *  nome de campo sensível detalhado no banner. */
function pendingLabel(field: string): EssentialPending | null {
  const key = field.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (key.includes('curso')) return 'Curso';
  if (key.includes('telefone')) return 'Telefone de contato';
  if (/documento|identidade|nascimento/.test(key)
    || /\b(cpf|rg)\b/.test(key)) return 'Documentos';
  if (/saude|sangue|alergia/.test(key)) return 'Saúde';
  if (key.includes('emergencia')) return 'Contato de emergência';
  if (key.includes('nucleo')) return 'Núcleo principal de Gestão';
  if (key.includes('cargo unico')) return 'Cargo único';
  if (key.includes('cargo')) return 'Cargo';
  if (key.includes('subsistema')) return 'Subsistema';
  if (key.includes('ingresso')) return 'Ingresso na equipe';
  return null;
}

// Etapa do formulário por pendência: 0 Você, 1 Documentos, 2 Saúde,
// 3 Emergência, 4 Equipe.
function pendingStep(field: string | undefined): number {
  if (field === 'Curso' || field === 'Telefone de contato') return 0;
  if (field === 'Documentos') return 1;
  if (field === 'Saúde') return 2;
  if (field === 'Contato de emergência') return 3;
  return 4;
}

/** Modelo do documento de identidade, quando a frente A/B o gravar.
 *  Lido só dentro da aba Dados pessoais, já restrita por categoria.
 *  Aceita os nomes prováveis do campo sem vazar para o diretório. */
function identityModelLabel(personal: unknown): string | null {
  if (!personal || typeof personal !== 'object') return null;
  const row = personal as Record<string, unknown>;
  const raw = row.identity_model ?? row.rg_model ?? row.document_model
    ?? row.identity_document_model ?? row.rg_type
    ?? row.modelo_identidade;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const labels: Record<string, string> = {
    cin: 'Carteira de Identidade Nacional (CIN)',
    carteira_identidade_nacional: 'Carteira de Identidade Nacional (CIN)',
    novo: 'Carteira de Identidade Nacional (CIN)',
    rg_antigo: 'RG tradicional',
    tradicional: 'RG tradicional',
    antigo: 'RG tradicional',
  };
  const key = raw.trim().toLowerCase();
  return labels[key] ?? raw.trim().replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());
}

/** Saúde obrigatória: o legado "prefiro/prefere não informar" não é
 *  mais resposta válida na leitura; vira pendência genérica. */
function bloodTypeDisplay(value: string | undefined): string {
  if (!value || value === 'prefiro_nao_informar') {
    return 'Não informado (obrigatório)';
  }
  return bloodTypeLabel(value as Parameters<typeof bloodTypeLabel>[0]);
}

function allergyDisplay(
  health: Parameters<typeof allergyLabel>[0],
): string {
  if (!health?.allergy_status
    || health.allergy_status === 'prefere_nao_informar') {
    return 'Não informado (obrigatório)';
  }
  return allergyLabel(health);
}

interface ContactDraft {
  id?: string;
  name: string;
  phone: string;
  relationship: string;
  is_primary: boolean;
}

export function MembroPerfilModule({ id, voltar }: {
  id: string;
  voltar: string | null;
}) {
  const {
    data, currentUser, addRecord, updateRecord, removeRecord,
    logSensitiveAccess, loadMemberSensitive, loadSensitiveAccessLogs, toast,
    gestaoNucleos, nucleoMembers, systemAdminIds,
  } = useHub();
  const derived = useMemberDerived();
  const names = useNames();
  const [tab, setTab] = useState<ProfileTab>('visao-geral');
  const [editing, setEditing] = useState(false);
  const [editingStep, setEditingStep] = useState(0);
  const [contactDraft, setContactDraft] = useState<ContactDraft | null>(null);
  const [contactError, setContactError] = useState('');
  const [contactSaving, setContactSaving] = useState(false);
  const [contactToRemove, setContactToRemove] =
    useState<MemberEmergencyContact | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [reveal, setReveal] = useState<{ field: 'cpf' | 'rg'; purpose: string } | null>(null);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [requestKind, setRequestKind] = useState<'correcao' | 'exclusao' | null>(null);
  const [requestMessage, setRequestMessage] = useState('');
  const loggedTabs = useRef<Set<string>>(new Set());
  // Sensível deste perfil, só em estado local (OR2): categoria de
  // terceiro nunca entra no estado global e limpa ao trocar de
  // pessoa ou sair da tela.
  const [sensitiveLocal, setSensitiveLocal] =
    useState<MemberSensitiveData | null>(null);
  const [accessLogsLocal, setAccessLogsLocal] =
    useState<SensitiveAccessLog[] | null>(null);
  useEffect(() => {
    setSensitiveLocal(null);
    setAccessLogsLocal(null);
    setRevealed(new Set());
    loggedTabs.current = new Set();
  }, [id]);

  const member = data.members.find((m) => m.id === id) ?? null;
  const isSelf = currentUser?.id === id;
  const canManage = can(currentUser, 'members.manage');
  const gerenteDoSubsistema = Boolean(member && !isSelf
    && singleRoleOf(currentUser) === 'gerente' && currentUser
    && member.subsystem_ids.some((id) => currentUser.subsystem_ids.includes(id)));
  const canEditFicha = canManage || isSelf || gerenteDoSubsistema;
  const perms = memberPermissions(currentUser);
  const canView = (category: 'dados_pessoais' | 'saude' | 'emergencia') =>
    canAccessCategory(perms, category, isSelf, 'view');
  const canEmergency = can(currentUser, 'members.view_health_data')
    && can(currentUser, 'members.view_emergency_contacts');
  const canEditEmergency = canAccessCategory(perms, 'emergencia', isSelf, 'edit');

  // Aba restrita sem acesso não aparece. Nada de aba só para negar acesso.
  const visibleTabs = TABS.filter((t) => {
    if (t.slug === 'dados-pessoais') return canView('dados_pessoais');
    if (t.slug === 'saude') return canView('saude');
    if (t.slug === 'emergencia') return canView('emergencia');
    return true;
  });
  const effectiveTab: ProfileTab = visibleTabs.some((t) => t.slug === tab)
    ? tab : 'visao-geral';

  useEffect(() => {
    if (effectiveTab !== tab) setTab('visao-geral');
  }, [effectiveTab, tab]);

  const local = sensitiveLocal?.memberId === id ? sensitiveLocal : null;
  const personal = local && local.personal !== undefined
    ? local.personal ?? undefined
    : isSelf && member ? derived.personalOf(member) : undefined;
  const health = local && local.health !== undefined
    ? local.health ?? undefined
    : isSelf && member ? derived.healthOf(member) : undefined;
  const emergencyContacts = local && local.emergency !== undefined
    ? local.emergency
    : isSelf && member ? derived.emergencyOf(member) : [];
  const loginEmail = local?.loginEmail
    ?? (isSelf ? member?.email : undefined);
  const detail = member ? derived.detailOf(member) : null;

  // Sensível por alvo e categoria (OR2): abrir a aba busca só aquela
  // categoria daquele membro, pela RPC auditada, para estado local.
  // Uma vez por aba nesta visita a este perfil; trocar de perfil
  // limpa e audita de novo.
  useEffect(() => {
    if (!member) return;
    const category = effectiveTab === 'dados-pessoais' ? 'dados_pessoais'
      : effectiveTab === 'saude' ? 'saude'
        : effectiveTab === 'emergencia' ? 'emergencia' : null;
    if (!category || !canView(category)
      || loggedTabs.current.has(effectiveTab)) return;
    loggedTabs.current.add(effectiveTab);
    const targetId = member.id;
    void loadMemberSensitive(targetId, [category], {
      purpose: 'Consulta de ficha (perfil do membro)',
    }).then((loaded) => {
      if (!loaded) {
        loggedTabs.current.delete(effectiveTab); // permite tentar de novo
        return;
      }
      setSensitiveLocal((prev) => ({
        ...(prev?.memberId === targetId ? prev : { memberId: targetId }),
        ...loaded,
      }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveTab, member?.id]);

  // Logs de acesso também são preguiçosos: só na aba Histórico, para a
  // própria pessoa ou quem tem members.view_access_logs.
  useEffect(() => {
    if (!member || effectiveTab !== 'historico') return;
    if (!isSelf && !can(currentUser, 'members.view_access_logs')) return;
    const targetId = member.id;
    void loadSensitiveAccessLogs(targetId).then((rows) => {
      if (rows) setAccessLogsLocal(rows);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveTab, member?.id]);

  // Editar abre o formulário, que busca por alvo as categorias que
  // quem edita pode ver, com auditoria, para estado local do modal.
  // Contrato com o formulário: categoria sensível só é gravada se foi
  // carregada ou editada na sessão. Abrir sem carregar não apaga nada.
  const openEditing = (step = 0) => {
    setEditingStep(step);
    setEditing(true);
  };

  const projects = useMemo(() => {
    if (!member) return [];
    const taskProjectIds = new Set(data.tasks
      .filter((t) => t.assignee_ids.includes(member.id) && t.project_id)
      .map((t) => t.project_id));
    return data.projects.filter(
      (p) => p.owner_id === member.id || taskProjectIds.has(p.id));
  }, [data, member]);
  const memberTasks = useMemo(
    () => (member ? data.tasks.filter((t) => t.assignee_ids.includes(member.id)) : []),
    [data, member]);
  const history = useMemo(
    () => data.member_history.filter((h) => h.member_id === id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [data, id]);
  const accessLogs = useMemo(
    () => [...(accessLogsLocal ?? [])]
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [accessLogsLocal]);
  const driverRecord = data.driver_records.find((d) => d.member_id === id);

  if (!can(currentUser, 'members.view_directory')) {
    return <RestrictedNotice what="ver perfis de membros" />;
  }
  if (!member) {
    return (
      <CompactEmpty title="Membro não encontrado"
        action={(
          <Link href="/equipe?aba=membros" className={btnPrimary}>
            Voltar para Nossa equipe
          </Link>
        )} />
    );
  }

  const primary = member.primary_subsystem_id ?? member.subsystem_ids[0];
  const backHref = voltar ? `/equipe?${voltar}` : '/equipe?aba=membros';

  // Pendências do cálculo, genericamente rotuladas, mais a conferência
  // local da própria ficha (curso é institucional; documentos e saúde
  // só da própria pessoa, cujas linhas já vêm na carga inicial). Assim
  // o banner reflete o desenho obrigatório mesmo se o cálculo ainda
  // não listar a categoria nova. Nenhum valor sensível é exibido.
  const essentialPendingSet = new Set<EssentialPending>();
  for (const field of detail?.pending_fields ?? []) {
    const label = pendingLabel(field);
    if (label) essentialPendingSet.add(label);
  }
  if (isSelf) {
    if (!member.course?.trim()) essentialPendingSet.add('Curso');
    if (!personal?.cpf || !personal?.rg) {
      essentialPendingSet.add('Documentos');
    }
    const bloodOk = Boolean(health?.blood_type)
      && health?.blood_type !== 'prefiro_nao_informar';
    const allergyOk = Boolean(health?.allergy_status)
      && health?.allergy_status !== 'prefere_nao_informar';
    if (!bloodOk || !allergyOk) essentialPendingSet.add('Saúde');
  }
  if (hasAccumulatedRoles(member.roles)) {
    essentialPendingSet.add('Cargo único');
  }
  if (gestaoNucleoPendency(member, data.subsystems, nucleoMembers)) {
    essentialPendingSet.add('Núcleo principal de Gestão');
  }
  const essentialPending = ESSENTIAL_PENDING
    .filter((field) => essentialPendingSet.has(field));

  const sortedContacts = [...emergencyContacts]
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary)
      || a.sort_order - b.sort_order);

  // Depois de escrever, recarrega só emergência deste alvo para o
  // estado local: contato de terceiro não mora no global.
  const reloadEmergency = async () => {
    const loaded = await loadMemberSensitive(member.id, ['emergencia'], {
      purpose: 'Atualização de contato de emergência (perfil do membro)',
    });
    if (loaded) {
      setSensitiveLocal((prev) => ({
        ...(prev?.memberId === member.id ? prev : { memberId: member.id }),
        ...loaded,
      }));
    }
  };

  // Principal único: desmarca o anterior antes de marcar o novo.
  // Escrita sensível segue auditada pelo trigger no banco.
  const demoteOtherPrimaries = async (keepId?: string) => {
    for (const other of sortedContacts) {
      if (other.is_primary && other.id !== keepId) {
        const ok = await updateRecord('member_emergency_contacts', other.id,
          { is_primary: false, member_id: member.id });
        if (!ok) return false;
      }
    }
    return true;
  };

  const saveContact = async () => {
    if (!contactDraft || contactSaving) return;
    const name = contactDraft.name.trim();
    const relationship = contactDraft.relationship.trim();
    if (!name) { setContactError('Informe o nome do contato.'); return; }
    if (!relationship) { setContactError('Informe o vínculo.'); return; }
    if (!isValidPhoneBR(contactDraft.phone)) {
      setContactError('Telefone inválido. Use DDD e número.');
      return;
    }
    const phone = normalizePhoneBR(contactDraft.phone) ?? contactDraft.phone;
    const isPrimary = contactDraft.is_primary || sortedContacts.length === 0
      || (sortedContacts.length === 1 && sortedContacts[0].id === contactDraft.id);
    setContactSaving(true);
    try {
      if (isPrimary && !(await demoteOtherPrimaries(contactDraft.id))) return;
      const payload = {
        name, phone, relationship, is_primary: isPrimary,
        member_id: member.id,
      };
      const ok = contactDraft.id
        ? await updateRecord('member_emergency_contacts', contactDraft.id, payload)
        : await addRecord('member_emergency_contacts', {
          ...payload, member_id: member.id,
          sort_order: sortedContacts.reduce(
            (max, c) => Math.max(max, c.sort_order), -1) + 1,
        });
      if (ok) {
        // Desmarcou o principal: o próximo da lista assume.
        const wasPrimary = sortedContacts.some(
          (c) => c.id === contactDraft.id && c.is_primary);
        if (wasPrimary && !isPrimary) {
          const next = sortedContacts.find((c) => c.id !== contactDraft.id);
          if (next) {
            await updateRecord('member_emergency_contacts', next.id,
              { is_primary: true, member_id: member.id });
          }
        }
        await reloadEmergency();
        toast(contactDraft.id ? 'Contato atualizado.' : 'Contato adicionado.');
        setContactDraft(null);
        setContactError('');
      }
    } finally {
      setContactSaving(false);
    }
  };

  const makePrimary = async (contact: MemberEmergencyContact) => {
    if (contactSaving || contact.is_primary) return;
    setContactSaving(true);
    try {
      if (!(await demoteOtherPrimaries(contact.id))) return;
      const ok = await updateRecord('member_emergency_contacts', contact.id,
        { is_primary: true, member_id: member.id });
      if (ok) {
        await reloadEmergency();
        toast(`${contact.name} agora é o contato principal.`);
      }
    } finally {
      setContactSaving(false);
    }
  };

  const removeContact = async () => {
    if (!contactToRemove || contactSaving) return;
    const removed = contactToRemove;
    setContactSaving(true);
    try {
      const ok = await removeRecord('member_emergency_contacts', removed.id);
      if (!ok) return;
      // Sem principal, o próximo da lista assume.
      if (removed.is_primary) {
        const next = sortedContacts.find((c) => c.id !== removed.id);
        if (next) {
          await updateRecord('member_emergency_contacts', next.id,
            { is_primary: true, member_id: member.id });
        }
      }
      await reloadEmergency();
      toast('Contato removido.');
      setContactToRemove(null);
    } finally {
      setContactSaving(false);
    }
  };

  const requestUpdate = async () => {
    const ok = await addRecord('member_data_requests', {
      member_id: member.id, requested_by: currentUser?.id,
      kind: 'atualizacao', status: 'aberta',
      message: 'Solicitação de atualização de cadastro.',
    });
    if (ok) {
      await addRecord('notifications', {
        title: 'Atualização de cadastro solicitada',
        body: 'Abra seu perfil em Equipe › Membros para revisar seus dados.',
        href: `/equipe/membros/${member.id}`, user_id: member.id, is_read: false,
      });
      toast(`Atualização solicitada para ${displayName(member)}.`);
    }
  };

  const submitRequest = async () => {
    if (!requestKind) return;
    const ok = await addRecord('member_data_requests', {
      member_id: member.id, requested_by: currentUser?.id, kind: requestKind,
      status: 'aberta', message: requestMessage.trim() || undefined,
    });
    if (ok) {
      toast(requestKind === 'exclusao'
        ? 'Solicitação de exclusão registrada. A Capitania avalia retenção e obrigações antes de excluir; acompanhe a decisão aqui em Configurações.'
        : 'Solicitação de correção registrada. Acompanhe o andamento e a decisão aqui em Configurações.');
      setRequestKind(null);
      setRequestMessage('');
    }
  };

  const confirmReveal = async () => {
    if (!reveal) return;
    const logged = await logSensitiveAccess({
      targetMemberId: member.id, category: 'dados_pessoais',
      action: 'revelacao', purpose: reveal.purpose.trim(),
    });
    if (logged) {
      setRevealed(new Set([...revealed, reveal.field]));
      setReveal(null);
    }
  };

  const infoRow = (label: string, value: React.ReactNode) => (
    <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 border-b border-neutral-100 py-2.5 last:border-0 dark:border-carbon-800">
      <dt className="text-sm font-bold text-neutral-600 dark:text-neutral-400">{label}</dt>
      <dd className="min-w-0 break-words text-right text-sm font-medium">{value}</dd>
    </div>
  );

  return (
    <div>
      <Link href={backHref}
        className="mb-3 inline-flex min-h-10 items-center gap-1.5 text-sm font-bold text-yellow-800 hover:underline dark:text-calango">
        <ArrowLeft size={15} /> Voltar para Nossa equipe
      </Link>

      {/* Banner do perfil: foto grande à esquerda, identidade no
          meio, ações em faixa própria embaixo. Sem coluna estreita
          espremendo texto nem vazio à direita. */}
      <div className="dark relative mb-4 overflow-hidden rounded-2xl bg-neutral-950 text-neutral-50">
        <div className="hazard-stripe h-2" aria-hidden />
        <div className="grid items-center gap-4 p-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-6 sm:p-6">
          <div className="relative mx-auto flex h-40 w-40 items-end justify-center sm:mx-0 sm:h-48 sm:w-48"
            aria-hidden={false}>
            <div className="absolute inset-0 rounded-full bg-calango/15 blur-2xl" aria-hidden />
            <MemberAvatar member={member} size={176} variant="hero" />
          </div>
          <div className="min-w-0 text-center sm:text-left">
            <h1 className="font-title text-[clamp(2.4rem,8vw,4rem)] leading-[1.02]">
              {displayName(member)}
            </h1>
            {displayName(member) !== member.full_name && (
              <p className="mt-1 break-words text-sm text-neutral-400">{member.full_name}</p>
            )}
            <p className="mt-2.5 flex flex-wrap items-center justify-center gap-2 text-sm sm:justify-start">
              <span className="text-base font-bold text-calango">
                {primaryRole(member) ? ROLE_LABELS[primaryRole(member)!] : 'Sem cargo'}
              </span>
              {isLeadership(member) && <Pill tone="yellow">liderança</Pill>}
              <MemberIdentityPills member={member} hideRole />
              <Pill tone={member.status === 'ativo' ? 'green' : member.status === 'pendente' ? 'yellow' : 'neutral'}>
                {SITUATION_LABELS[member.status]}
              </Pill>
            </p>
            <dl className="mt-3 flex flex-wrap justify-center gap-x-6 gap-y-1.5 text-sm sm:justify-start">
              <div className="flex items-baseline gap-1.5">
                <dt className="text-neutral-400">Ingresso</dt>
                <dd className="font-semibold text-neutral-200">
                  {entryLabel(member, data.seasons)}
                </dd>
              </div>
              {member.course?.trim() && (
                <div className="flex items-baseline gap-1.5">
                  <dt className="text-neutral-400">Curso</dt>
                  <dd className="font-semibold text-neutral-200">{member.course}</dd>
                </div>
              )}
            </dl>
            <div className="mt-3 flex flex-wrap justify-center gap-1.5 sm:justify-start">
              {member.subsystem_ids.map((sid) => (
                <SubsystemChip key={sid} subsystemId={sid} />
              ))}
              {member.subsystem_ids.length === 0 && <Pill>Sem subsistema</Pill>}
              {nucleosOfMember(member.id, gestaoNucleos, nucleoMembers).map((row) => (
                <Pill key={row.nucleo.id}>
                  {row.nucleo.name}
                  {row.isPrimary ? ' · principal' : ''}
                  {row.isLeader ? ' · liderança' : ''}
                </Pill>
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-neutral-800 px-4 py-3 sm:px-6">
          {canEditFicha && (
            <button type="button" className={btnPrimary}
              onClick={() => openEditing()}>
              <Pencil size={15} /> {isSelf && !canManage ? 'Meu cadastro' : 'Editar'}
            </button>
          )}
          <button type="button" className={btnGhost} onClick={() => setCardOpen(true)}>
            <CreditCard size={15} /> Carteirinha
          </button>
          {(canManage || isSelf) && (
            <button type="button" className={btnGhost} onClick={() => setExportOpen(true)}>
              <Download size={15} /> Ficha
            </button>
          )}
          {canManage && !isSelf && (
            <button type="button" className={btnGhost}
              onClick={() => void requestUpdate()}>
              <RefreshCw size={15} /> Solicitar atualização
            </button>
          )}
          {canEmergency && (
            <button type="button"
              className="ml-auto inline-flex items-center gap-2 rounded-lg border border-red-500/60 px-3 py-2 text-sm font-bold text-red-600 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950"
              onClick={() => setEmergencyOpen(true)}>
              <Siren size={15} /> Emergência
            </button>
          )}
        </div>
      </div>

      {(isSelf || canManage) && detail && essentialPending.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-4 py-3 text-sm">
          <div className="min-w-0 flex-1">
            <p className="font-bold">
              Essencial do cadastro: {detail.percent >= 100
                ? 'incompleto' : `${detail.percent}%`}
            </p>
            <p className="text-neutral-600 dark:text-neutral-300">
              Falta: {essentialPending.join(', ')}.
            </p>
          </div>
          <button type="button" className={`${btnPrimary} min-h-11`}
            onClick={() => openEditing(pendingStep(essentialPending[0]))}>
            Completar agora
          </button>
        </div>
      )}
      {!isSelf && canManage && detail && essentialPending.length === 0 && (
        <p className="mb-4 text-xs text-neutral-600 dark:text-neutral-400">
          Essencial do cadastro: {detail.percent}%
          {' · '}{COMPLETENESS_LABELS[detail.status]}.
        </p>
      )}

      {/* Abas */}
      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-neutral-200 dark:border-carbon-700"
        role="tablist" aria-label="Seções do perfil">
        {visibleTabs.map((t) => (
          <button key={t.slug} type="button" role="tab" aria-selected={effectiveTab === t.slug}
            onClick={() => setTab(t.slug)}
            className={`min-h-11 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-bold ${effectiveTab === t.slug
              ? 'border-calango text-neutral-900 dark:text-neutral-50'
              : 'border-transparent text-neutral-600 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {effectiveTab === 'visao-geral' && (
        <div>
          <IndicatorStrip label="Resumo na equipe" items={[
            {
              label: 'Projetos ligados', value: projects.length,
              hint: 'Como responsável ou com tarefa atribuída',
            },
            {
              label: 'Tarefas concluídas',
              value: memberTasks.filter((t) => t.status === 'concluido').length,
              hint: `De ${memberTasks.length} ${memberTasks.length === 1 ? 'atribuída' : 'atribuídas'}`,
              onClick: () => setTab('historico'),
            },
            {
              label: 'Subsistemas', value: member.subsystem_ids.length,
              hint: primary ? `Principal: ${names.subsystem(primary)}` : undefined,
            },
          ]} />
          <div className="grid gap-4 lg:grid-cols-2">
            <SectionBlock title="Na equipe">
              <HierarchyNoticeBanner />
              <dl>
                {infoRow('Cargo', primaryRole(member) ? ROLE_LABELS[primaryRole(member)!] : 'Sem cargo')}
                {infoRow('Função Piloto', isPilot(member)
                  ? 'Sim, somada ao cargo'
                  : 'Não')}
                {infoRow('Selo técnico', systemAdminIds.includes(member.id)
                  || isSystemAdmin(member)
                  ? 'Administrador, sem comando nem dado sensível'
                  : 'Sem selo')}
                {infoRow('Núcleos de Gestão',
                  nucleosOfMember(member.id, gestaoNucleos, nucleoMembers).length
                    ? nucleosOfMember(member.id, gestaoNucleos, nucleoMembers)
                      .map((row) => `${row.nucleo.name}${row.isPrimary ? ' (principal)' : ''}${row.isLeader ? ' (liderança)' : ''}`)
                      .join(', ')
                    : 'Nenhum vínculo')}
                {infoRow('Subsistema principal',
                  primary ? names.subsystem(primary) : 'Sem subsistema')}
                {infoRow('Subsistemas',
                  member.subsystem_ids.map((sid) => names.subsystem(sid)).join(', ') || 'Nenhum')}
                {infoRow('Situação', SITUATION_LABELS[member.status])}
                {infoRow('Ingresso', entryLabel(member, data.seasons))}
                {infoRow('Temporada de ingresso',
                  data.seasons.find((season) => season.id === member.entry_season_id)?.name ?? 'Não informada')}
                {infoRow('Curso', member.course?.trim() || 'Não informado (obrigatório)')}
                {infoRow('Competências', (member.skills ?? []).join(', ') || 'Não informadas')}
              </dl>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <PilotFunctionControl member={member} />
                {isPilot(member) && (
                  <Link
                    href="/equipe?aba=pilotos"
                    className="text-sm font-bold text-yellow-800 hover:underline dark:text-calango"
                  >
                    Abrir ficha de piloto
                  </Link>
                )}
              </div>
              <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Cargo, função e selo são separados: {memberRoleSummary(member) || 'sem cargo'}.
                Selo de Administrador só muda em Administração, por outro
                administrador.
              </p>
            </SectionBlock>
            <SectionBlock title="Projetos e tarefas">
              {projects.length === 0 && memberTasks.length === 0 ? (
                <CompactEmpty title="Nenhum projeto ou tarefa ligado" />
              ) : (
                <>
                  {projects.map((project) => (
                    <p key={project.id} className="flex flex-wrap items-center gap-2 border-b border-neutral-100 py-2 text-sm last:border-0 dark:border-carbon-800">
                      <Link href={`/projetos/${project.id}`}
                        className="min-w-0 break-words font-semibold hover:text-yellow-800 dark:hover:text-calango">
                        {project.name}
                      </Link>
                      {project.owner_id === member.id && <Pill tone="yellow">responsável</Pill>}
                    </p>
                  ))}
                  <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
                    {memberTasks.filter((t) => t.status === 'concluido').length}{' '}
                    {memberTasks.filter((t) => t.status === 'concluido').length === 1
                      ? 'tarefa concluída' : 'tarefas concluídas'} de {memberTasks.length}{' '}
                    {memberTasks.length === 1 ? 'atribuída' : 'atribuídas'}.
                  </p>
                </>
              )}
            </SectionBlock>
          </div>
        </div>
      )}

      {effectiveTab === 'dados-pessoais' && (
          <section className={`${cardCls} max-w-2xl p-4`} aria-label="Dados pessoais">
            <h2 className="mb-1 font-title text-xl leading-tight ">
              Dados pessoais
            </h2>
            <p className="mb-3 flex items-start gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-yellow-800 dark:text-calango" />
              CPF e documento de identidade são obrigatórios e ficam mascarados. Revelar exige finalidade e fica em auditoria, sem o valor.
            </p>
            <dl>
              {infoRow('CPF', personal?.cpf ? (
                <span className="inline-flex items-center gap-2">
                  <span className="font-mono">
                    {revealed.has('cpf') || isSelf ? formatCpf(personal.cpf) : maskCpf(personal.cpf)}
                  </span>
                  {!isSelf && !revealed.has('cpf') && (
                    <button type="button" className="inline-flex min-h-10 items-center gap-1 text-xs font-bold text-yellow-800 hover:underline dark:text-calango"
                      onClick={() => setReveal({ field: 'cpf', purpose: '' })}>
                      <Eye size={13} /> Revelar
                    </button>
                  )}
                </span>
              ) : 'Não informado (obrigatório)')}
              {identityModelLabel(personal) && infoRow(
                'Modelo de identidade', identityModelLabel(personal))}
              {infoRow('RG', personal?.rg ? (
                <span className="inline-flex items-center gap-2">
                  <span className="font-mono">
                    {revealed.has('rg') || isSelf
                      ? [personal.rg, personal.rg_issuer, personal.rg_uf].filter(Boolean).join(' ')
                      : maskRg(personal.rg)}
                  </span>
                  {!isSelf && !revealed.has('rg') && (
                    <button type="button" className="inline-flex min-h-10 items-center gap-1 text-xs font-bold text-yellow-800 hover:underline dark:text-calango"
                      onClick={() => setReveal({ field: 'rg', purpose: '' })}>
                      <Eye size={13} /> Revelar
                    </button>
                  )}
                </span>
              ) : 'Não informado (obrigatório)')}
              {infoRow('Data de nascimento', personal?.birth_date ? (
                <span className="inline-flex items-center gap-2">
                  <span>{fmtDate(personal.birth_date)}</span>
                  {ageLabel(personal.birth_date) && (
                    <Pill tone="yellow">{ageLabel(personal.birth_date)}</Pill>
                  )}
                </span>
              ) : 'Não informada')}
              {infoRow('Telefone de contato',
                personal?.phone ? formatPhoneBR(personal.phone) : 'Não informado')}
              {infoRow('E-mail de contato', personal?.contact_email ?? 'Não informado')}
              {infoRow('E-mail de login', loginEmail || 'Oculto')}
              {infoRow('Última atualização', fmtDate(personal?.updated_at))}
            </dl>
            {essentialPendingSet.has('Documentos') && isSelf && (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p className="min-w-0 flex-1 text-sm text-neutral-600 dark:text-neutral-400">
                  Documentos pendentes na ficha. Complete para fechar o
                  cadastro essencial.
                </p>
                <button type="button" className={`${btnPrimary} min-h-11`}
                  onClick={() => openEditing(1)}>
                  Completar agora
                </button>
              </div>
            )}
          </section>
      )}

      {effectiveTab === 'saude' && (
          <section className={`${cardCls} max-w-2xl p-4`} aria-label="Saúde">
            <h2 className="mb-1 font-title text-xl leading-tight ">
              Saúde
            </h2>
            <p className="mb-3 text-xs text-neutral-600 dark:text-neutral-400">
              Obrigatória e autodeclarada, sem validação clínica. Acesso: Capitania, Orientador e você, com auditoria.
            </p>
            <dl>
              {infoRow('Tipo sanguíneo', bloodTypeDisplay(health?.blood_type))}
              {infoRow('Alergias', allergyDisplay(health))}
              {infoRow('Última atualização', fmtDate(health?.updated_at))}
            </dl>
            {essentialPendingSet.has('Saúde') && isSelf && (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p className="min-w-0 flex-1 text-sm text-neutral-600 dark:text-neutral-400">
                  Saúde pendente na ficha. Complete tipo sanguíneo e
                  alergias para fechar o cadastro essencial.
                </p>
                <button type="button" className={`${btnPrimary} min-h-11`}
                  onClick={() => openEditing(2)}>
                  Completar agora
                </button>
              </div>
            )}
          </section>
      )}

      {effectiveTab === 'emergencia' && (
          <section className={`${cardCls} max-w-2xl p-4`} aria-label="Contatos de emergência">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-title text-xl leading-tight ">
                Contatos de emergência
              </h2>
              {canEditEmergency && (
                <button type="button" className={`${btnPrimary} min-h-11`}
                  onClick={() => {
                    setContactError('');
                    setContactDraft({
                      name: '', phone: '', relationship: '',
                      is_primary: sortedContacts.length === 0,
                    });
                  }}>
                  <Plus size={15} /> Adicionar contato
                </button>
              )}
            </div>
            {!canEditEmergency && (
              <p className="mb-3 text-xs text-neutral-600 dark:text-neutral-400">
                Somente leitura para o seu acesso.
              </p>
            )}
            {sortedContacts.length === 0 ? (
              <CompactEmpty title="Nenhum contato de emergência cadastrado" />
            ) : (
              <ul>
                {sortedContacts.map((contact) => (
                  <li key={contact.id}
                    className="border-b border-neutral-100 py-3 last:border-0 dark:border-carbon-800">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-bold">
                          <span className="break-words">{contact.name}</span>
                          {contact.is_primary && <Pill tone="yellow">principal</Pill>}
                        </p>
                        <p className="text-sm text-neutral-600 dark:text-neutral-400">
                          {contact.relationship}
                        </p>
                      </div>
                      <a href={`tel:${contact.phone}`}
                        className="inline-flex min-h-11 items-center break-all font-display text-xl font-bold text-yellow-800 underline dark:text-calango sm:text-2xl">
                        {formatPhoneBR(contact.phone)}
                      </a>
                    </div>
                    {canEditEmergency && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        <button type="button" disabled={contactSaving}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-bold text-yellow-800 hover:underline disabled:opacity-50 dark:text-calango"
                          onClick={() => {
                            setContactError('');
                            setContactDraft({
                              id: contact.id, name: contact.name,
                              phone: phoneInputMask(contact.phone),
                              relationship: contact.relationship,
                              is_primary: contact.is_primary,
                            });
                          }}>
                          <Pencil size={14} /> Editar
                        </button>
                        {!contact.is_primary && (
                          <button type="button" disabled={contactSaving}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-bold text-yellow-800 hover:underline disabled:opacity-50 dark:text-calango"
                            onClick={() => void makePrimary(contact)}>
                            <Star size={14} /> Marcar principal
                          </button>
                        )}
                        <button type="button" disabled={contactSaving}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-bold text-red-600 hover:underline disabled:opacity-50 dark:text-red-300"
                          onClick={() => setContactToRemove(contact)}>
                          <Trash2 size={14} /> Remover
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
      )}

      {effectiveTab === 'historico' && (
        <section className={`${cardCls} max-w-3xl p-4`} aria-label="Histórico">
          <h2 className="mb-3 font-title text-xl leading-tight ">
            Histórico na equipe
          </h2>
          <ol className="space-y-0">
            {history.map((event) => (
              <li key={event.id}
                className="flex gap-3 border-b border-neutral-100 py-2.5 last:border-0 dark:border-carbon-800">
                <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-calango" aria-hidden />
                <div className="text-sm">
                  <p>{event.detail}</p>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    {fmtDateTime(event.created_at)}
                    {event.actor_id && event.actor_id !== member.id
                      ? ` · por ${names.member(event.actor_id)}` : ''}
                  </p>
                </div>
              </li>
            ))}
            <li className="flex gap-3 py-2.5">
              <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-neutral-400" aria-hidden />
              <div className="text-sm">
                <p>Cadastro criado{member.entry_date
                  ? ` · ingresso em ${fmtDate(member.entry_date)}` : ''}.</p>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">{fmtDateTime(member.created_at)}</p>
              </div>
            </li>
          </ol>
          <div className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
            <p><strong>{projects.length}</strong> {projects.length === 1 ? 'projeto ligado' : 'projetos ligados'}</p>
            <p>
              <strong>{memberTasks.filter((t) => t.status === 'concluido').length}</strong>
              {' '}{memberTasks.filter((t) => t.status === 'concluido').length === 1
                ? 'tarefa concluída' : 'tarefas concluídas'}
            </p>
            <p>
              {driverRecord && (can(currentUser, 'drivers.view')
                || (isSelf && isPilot(member)))
                ? <><strong>{driverRecord.training_hours}h</strong> de treino de pilotagem</>
                : 'Sem treino de pilotagem registrado'}
            </p>
          </div>
          <p className="mt-3 text-xs text-neutral-600 dark:text-neutral-400">
            Mudanças são registradas a partir desta versão. Passado não é inventado.
          </p>
        </section>
      )}

      {effectiveTab === 'configuracoes' && (
        <div className="grid max-w-3xl gap-4">
          <section className={`${cardCls} p-4`} aria-label="Configurações do cadastro">
            <h2 className="mb-3 font-title text-xl leading-tight ">
              Configurações
            </h2>
            <dl>
              {infoRow('Última atualização do cadastro',
                fmtDate(detail?.last_updated_at ?? member.updated_at))}
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              {(canManage || isSelf) && (
                <button type="button" className={btnPrimary}
                  onClick={() => openEditing()}>
                  <Pencil size={15} /> Editar cadastro
                </button>
              )}
              {canManage && !isSelf && (
                <button type="button" className={btnGhost}
                  onClick={() => void requestUpdate()}>
                  <RefreshCw size={15} /> Solicitar atualização
                </button>
              )}
              {isSelf && (
                <>
                  <button type="button" className={btnGhost}
                    onClick={() => setRequestKind('correcao')}>
                    Solicitar correção
                  </button>
                  <button type="button"
                    className="inline-flex items-center gap-2 rounded-lg border border-red-500/60 px-3 py-2 text-sm font-bold text-red-600 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950"
                    onClick={() => setRequestKind('exclusao')}>
                    Solicitar exclusão dos meus dados
                  </button>
                </>
              )}
            </div>
            <p className="mt-4 flex items-start gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-yellow-800 dark:text-calango" />
              Correção/exclusão são tratadas com decisão registrada
              (justificativa, autor e data). Nada é apagado automaticamente
              ao solicitar. O andamento e o desfecho aparecem abaixo.
            </p>
          </section>

          {(isSelf || canManage) && <DataRequestsPanel memberId={member.id} />}

          <PrivacyPolicyPanel compact />

          {(isSelf || can(currentUser, 'members.view_access_logs')) && (
            <section className={`${cardCls} p-4`} aria-label="Acessos aos dados sensíveis">
              <h2 className="mb-3 font-title text-xl leading-tight ">
                Acessos aos dados sensíveis
              </h2>
              {accessLogs.length === 0 ? (
                <CompactEmpty title="Nenhum acesso registrado" />
              ) : (
                <ul className="space-y-2 text-sm">
                  {accessLogs.slice(0, 20).map((log) => (
                    <li key={log.id}
                      className="border-b border-neutral-100 pb-2 last:border-0 dark:border-carbon-800">
                      <strong>{SENSITIVE_ACTION_LABELS[log.action] ?? log.action}</strong>
                      {' · '}{SENSITIVE_CATEGORY_LABELS[log.category] ?? log.category}
                      {' · '}{names.member(log.actor_id)}
                      {' · '}{fmtDateTime(log.created_at)}
                      {log.purpose && (
                        <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                          Finalidade: {log.purpose}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                O log guarda categoria, ação e finalidade, nunca o valor acessado.
              </p>
            </section>
          )}

        </div>
      )}

      {editing && (
        <MemberFormModal member={member} initialStep={editingStep}
          onClose={() => setEditing(false)} />
      )}
      {cardOpen && (
        <CarteirinhaModal member={member} onClose={() => setCardOpen(false)} />
      )}
      {emergencyOpen && (
        <EmergencyModal member={member} onClose={() => setEmergencyOpen(false)} />
      )}
      {exportOpen && (
        <ExportMembersModal scope="ficha" memberId={member.id}
          onClose={() => setExportOpen(false)} />
      )}
      {contactDraft && (
        <Modal open onClose={() => setContactDraft(null)}
          title={contactDraft.id ? 'Editar contato de emergência' : 'Adicionar contato de emergência'}>
          <div className="space-y-3 text-sm">
            <Field label="Nome *">
              <input className={`${inputCls} min-h-11`} value={contactDraft.name}
                autoComplete="off"
                onChange={(e) => setContactDraft({ ...contactDraft, name: e.target.value })} />
            </Field>
            <Field label="Vínculo *">
              <input className={`${inputCls} min-h-11`} value={contactDraft.relationship}
                placeholder="Ex.: mãe, pai, cônjuge" autoComplete="off"
                onChange={(e) => setContactDraft({ ...contactDraft, relationship: e.target.value })} />
            </Field>
            <Field label="Telefone *">
              <input className={`${inputCls} min-h-11`} value={contactDraft.phone}
                inputMode="tel" autoComplete="off" placeholder="(71) 90000-0000"
                onChange={(e) => setContactDraft({
                  ...contactDraft, phone: phoneInputMask(e.target.value),
                })} />
            </Field>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 font-medium">
              <input type="checkbox" className="h-5 w-5 shrink-0"
                checked={contactDraft.is_primary}
                disabled={sortedContacts.length === 0
                  || (sortedContacts.length === 1
                    && sortedContacts[0].id === contactDraft.id)}
                onChange={(e) => setContactDraft({
                  ...contactDraft, is_primary: e.target.checked,
                })} />
              Contato principal
            </label>
            {contactError && (
              <p role="alert" className="font-bold text-red-600 dark:text-red-300">
                {contactError}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={`${btnGhost} min-h-11`}
                onClick={() => setContactDraft(null)}>Cancelar</button>
              <button type="button" className={`${btnPrimary} min-h-11`}
                disabled={contactSaving}
                onClick={() => void saveContact()}>
                {contactSaving ? 'Salvando...' : 'Salvar contato'}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {contactToRemove && (
        <Modal open onClose={() => setContactToRemove(null)}
          title="Remover contato de emergência">
          <div className="space-y-3 text-sm">
            <p>
              Remover <strong>{contactToRemove.name}</strong> ({formatPhoneBR(contactToRemove.phone)})?
              {contactToRemove.is_primary && sortedContacts.length > 1
                && ' O próximo contato vira o principal.'}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={`${btnGhost} min-h-11`}
                onClick={() => setContactToRemove(null)}>Cancelar</button>
              <button type="button" disabled={contactSaving}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                onClick={() => void removeContact()}>
                <Trash2 size={15} /> Remover
              </button>
            </div>
          </div>
        </Modal>
      )}
      {reveal && (
        <Modal open onClose={() => setReveal(null)}
          title={`Revelar ${reveal.field.toUpperCase()}`}>
          <div className="space-y-3 text-sm">
            <p>
              Revelar documento é acesso sensível auditado. Informe a
              finalidade; o valor não entra no log.
            </p>
            <Field label="Finalidade *">
              <input className={inputCls} value={reveal.purpose}
                placeholder="Ex.: inscrição em competição"
                onChange={(e) => setReveal({ ...reveal, purpose: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" className={btnGhost}
                onClick={() => setReveal(null)}>Cancelar</button>
              <button type="button" className={btnPrimary}
                disabled={!reveal.purpose.trim()}
                onClick={() => void confirmReveal()}>
                <Eye size={15} /> Registrar e revelar
              </button>
            </div>
          </div>
        </Modal>
      )}
      {requestKind && (
        <Modal open onClose={() => setRequestKind(null)}
          title={requestKind === 'exclusao'
            ? 'Solicitar exclusão dos meus dados'
            : 'Solicitar correção'}>
          <div className="space-y-3 text-sm">
            <p>
              {requestKind === 'exclusao'
                ? 'A solicitação vai para a Capitania, que avalia retenção, obrigações da competição e o que pode ser excluído. Nada é apagado automaticamente.'
                : 'Descreva o que precisa ser corrigido. Você também pode editar direto em "Meu cadastro".'}
            </p>
            <Field label="Mensagem">
              <textarea rows={3} className={inputCls} value={requestMessage}
                onChange={(e) => setRequestMessage(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" className={btnGhost}
                onClick={() => setRequestKind(null)}>Cancelar</button>
              <button type="button" className={btnPrimary}
                onClick={() => void submitRequest()}>
                Enviar solicitação
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
