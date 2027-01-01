'use client';

// Formulário de membro (OR7: separado de membros.tsx): ficha por
// etapas com salvamento por categoria e convite. Regras de campo e
// obrigatoriedade vivem em lib/members.ts; aqui é só a tela.

import { ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createMemberAccount, inviteMember } from '@/app/actions';
import { SENHA_PADRAO_INICIAL, validarDadosContaCriada } from '@/lib/conta-criada';
import { ageLabel } from '@/lib/birthdays';
import { fmtDate } from '@/lib/format';
import { EMERGENCY_FORM_FIELDS, HEALTH_FORM_FIELDS, INSTITUTIONAL_FORM_FIELDS, MEMBER_COURSES, MEMBER_FORM_STEPS, NEW_IDENTITY_ISSUER, PERSONAL_FORM_FIELDS, REQUIRED_BLOOD_TYPES, SITUATION_LABELS, TEAM_FORM_FIELDS, buildAdminPartialPatch, buildEntryMemberPatch, buildInstitutionalMemberPatch, buildTeamMemberPatch, canAccessCategory, isAdminPartialRecord, canGrantRole, categoryPatchFields, changedFormFields, cpfInputMask, dataRequestPatch, diffAssignment, displayName, emergencySaveAction, formatPhoneBR, friendlyMemberSaveError, inferIdentityModel, isDataRequestOpen, maskCpf, normalizeCpf, normalizePhoneBR, phoneInputMask, shouldSaveCategory, grantableRoles, validateMemberFormField, validateRoleGovernance, type MemberDataRequestDetail, type MemberFormField, type MemberFormValues } from '@/lib/members';
import { canHierarquia as can, gestaoNucleoPendency, effectiveMemberPermissions as memberPermissions, grantRefusalMessage, hasAccumulatedRoles, isSystemAdmin, memberRoleSummary, isSubsystemGerente, needsGestaoNucleo, nucleoLeaderIdsOf, nucleosOfMember, primarySubsystemIdOf, singleRoleOf, validateGestaoNucleoSelection } from '@/lib/hierarquia';
import { canRequestRoleChange, hasDirectRoleAuthority, isActiveSystemAdmin, roleChangeRequestStatusLabel, roleChangeSummary } from '@/lib/cargo-solicitacoes';
import { ROLE_PERMISSIONS } from '@/lib/permissions';
import { PROFILE_PHOTO_ACCEPT, PROFILE_PHOTO_MAX_INPUT_LABEL, formatPhotoBytes, optimizeProfilePhoto } from '@/lib/profile-photo';
import { useHub, type MemberSensitiveData } from '@/lib/store';
import { ROLE_LABELS, type IdentityModel, type Member, type RoleSlug } from '@/lib/types';
import { btnGhost, btnPrimary, Field, inputCls, labelCls, Modal, MediaPipeWeightNotice } from '../ui';
import { MemberIdentityPills, PilotFunctionControl } from './hierarquia-panels';
import { SeasonSelect } from './shared';
import { ScopeNotice } from './escopo';
import { seasonForCivilDate, sortSeasons } from '@/lib/seasons';
import type { Season } from '@/lib/types';
import { MemberAvatar, useMemberDerived } from './membros-paineis';


export const FORM_STEPS = MEMBER_FORM_STEPS;

/** Campos de cada etapa editável (a Revisão, índice 5, não tem
 *  campo). Serve para saber se a etapa atual foi editada nesta
 *  sessão: alteração pendente em relação ao que já está gravado
 *  (persistedRef). Editar e voltar exatamente ao valor gravado
 *  conta como sem edição pendente. */
const FORM_STEP_FIELDS: Record<number, MemberFormField[]> = {
  0: [...INSTITUTIONAL_FORM_FIELDS, 'phone', 'auth_email'],
  1: PERSONAL_FORM_FIELDS.filter((f) => f !== 'phone'),
  2: HEALTH_FORM_FIELDS,
  3: EMERGENCY_FORM_FIELDS,
  4: TEAM_FORM_FIELDS,
};

// Frente B (2026-12-25): layout e textos do formulário. Regras puras
// (cursos, modelo de identidade, obrigatoriedade) vivem em
// lib/members.ts (frente A); aqui ficam só os rótulos curtos de
// alergias, a temporada sugerida e o curso exato da lista.

/** Alergias com rótulo curto para caber em 3 colunas; valores são os
 *  de REQUIRED_ALLERGY_STATUSES (sem "prefere não informar"). */
const ALLERGY_OPTIONS: { value: string; label: string }[] = [
  { value: 'possui', label: 'Possui' },
  { value: 'nao_possui_conhecidas', label: 'Não possui conhecidas' },
  { value: 'nao_sabe', label: 'Não sabe' },
];

/** Temporada sugerida pela data civil de ingresso: a cujo período
 *  contém o ingresso; sem período que cubra, a do ano de referência.
 *  A flag manual legada nunca decide. Editável depois. */
function suggestedSeasonId(entryDate: string, seasons: Season[]): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) return '';
  const byPeriod = seasonForCivilDate(seasons, entryDate);
  if (byPeriod) return byPeriod.id;
  const year = Number(entryDate.slice(0, 4));
  return seasons.find((x) => x.year === year && !x.archived_at)?.id ?? '';
}

/** Validação ao sair do campo e ao avançar. Só é chamada para etapa
 *  e categoria que a pessoa pode editar, por isso cobra tudo: quem
 *  edita terceiro sem permissão da categoria nunca passa por aqui
 *  naquela categoria e salva o resto sem bloqueio. Curso exige o
 *  nome exato da lista: texto livre antigo fica preservado na tela
 *  pedindo seleção, mesmo se for variação de acento ou caixa. */
function validateFormFieldLocal(
  field: MemberFormField,
  values: MemberFormValues,
  opts: { authEmailRequired?: boolean; partialAdmin?: boolean } = {},
): string | null {
  if (field === 'course') {
    if (!values.course.trim()) {
      return opts.partialAdmin ? null : 'Selecione o curso.';
    }
    return (MEMBER_COURSES as readonly string[]).includes(values.course)
      ? null
      : 'Selecione um curso da lista. O valor atual foi mantido até você escolher.';
  }
  return validateMemberFormField(field, values, {
    authEmailRequired: opts.authEmailRequired,
    requireCourse: !opts.partialAdmin,
    requireDocuments: !opts.partialAdmin,
    requireHealth: !opts.partialAdmin,
    partialAdmin: opts.partialAdmin,
  });
}

const EMPTY_FORM: MemberFormValues = {
  full_name: '', display_name: '', photo_url: '', auth_email: '',
  rg: '', rg_issuer: '', rg_uf: '', cpf: '', identity_model: 'antigo',
  phone: '', contact_email: '',
  birth_date: '',
  blood_type: '', allergy_status: '', allergy_description: '',
  emergency_name: '', emergency_phone: '', emergency_relationship: '',
  roles: [], subsystem_ids: [], primary_subsystem_id: '', primary_nucleo_id: '',
  entry_date: '', entry_season_id: '', situation: 'ativo', course: '', skills: '',
};

export function MemberFormModal({ member, onClose, initialStep }: {
  member: Member | null;
  onClose: () => void;
  /** Etapa de abertura (contrato com o perfil): 0 Você, 1 Documentos,
   *  2 Saúde, 3 Emergência, 4 Equipe, 5 Revisão. */
  initialStep?: number;
}) {
  const { mode, currentUser, loadMemberSensitive } = useHub();
  // Sensível por alvo e categoria (OR2): abrir a ficha busca só as
  // categorias que quem edita pode ver, pela RPC auditada, para
  // estado local deste modal. Fechar limpa. Nada vem da carga
  // coletiva que a Equipe fazia ao abrir.
  const [sensitiveData, setSensitiveData] =
    useState<MemberSensitiveData | null>(null);
  const [sensitiveState, setSensitiveState] =
    useState<'carregando' | 'pronto' | 'erro'>(
      member && mode === 'supabase' ? 'carregando' : 'pronto');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!member || mode !== 'supabase') return;
    let cancelled = false;
    setSensitiveState('carregando');
    const perms = memberPermissions(currentUser);
    const isSelf = currentUser?.id === member.id;
    const categories = (['dados_pessoais', 'saude', 'emergencia'] as const)
      .filter((category) => canAccessCategory(perms, category, isSelf, 'view'));
    void loadMemberSensitive(member.id, categories, {
      purpose: 'Edição de ficha (Equipe/perfil do membro)',
    }).then((loaded) => {
      if (cancelled) return;
      if (!loaded) { setSensitiveState('erro'); return; }
      setSensitiveData(loaded);
      setSensitiveState('pronto');
    });
    return () => { cancelled = true; setSensitiveData(null); };
    // currentUser muda de identidade a cada carga; o alvo é o membro.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member?.id, mode, attempt]);
  // Convite no Supabase: ainda não existe perfil, então é só nome e
  // e-mail, sem etapas. Cargo e subsistema nascem na aprovação;
  // categorias, depois que a pessoa entrar e completar a ficha.
  if (member === null && mode === 'supabase') {
    return <InviteMemberModal onClose={onClose} />;
  }
  if (member && mode === 'supabase' && sensitiveState !== 'pronto') {
    return (
      <Modal open onClose={onClose} title="Editar ficha">
        {sensitiveState === 'carregando' ? (
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Carregando a ficha de {displayName(member)} com auditoria
            de acesso...
          </p>
        ) : (
          <div className="space-y-3 text-sm">
            <p role="alert" className="rounded-xl border border-red-500/50 bg-red-50 px-4 py-3 text-red-800 dark:bg-red-950 dark:text-red-200">
              Não foi possível carregar as categorias sensíveis desta
              ficha. Nada foi revelado nem gravado.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={btnGhost} onClick={onClose}>
                Fechar
              </button>
              <button type="button" className={btnPrimary}
                onClick={() => setAttempt((n) => n + 1)}>
                Tentar de novo
              </button>
            </div>
          </div>
        )}
      </Modal>
    );
  }
  return (
    <MemberFormModalInner member={member} onClose={onClose}
      initialStep={initialStep} sensitiveData={sensitiveData} />
  );
}

function InviteMemberModal({ onClose }: { onClose: () => void }) {
  const { toast, currentUser, data } = useHub();
  // Criar conta direto é só do selo de administrador (0069), conferido
  // de novo no servidor. Sem selo, o caminho segue o convite comum.
  const podeCriarConta = isSystemAdmin(currentUser);
  const [modo, setModo] = useState<'convite' | 'criar'>('convite');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [course, setCourse] = useState('');
  const [phone, setPhone] = useState('');
  const [subsystemId, setSubsystemId] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);

  const blur = (field: 'full_name' | 'auth_email') => {
    const values = { ...EMPTY_FORM, full_name: fullName, auth_email: email };
    const error = validateMemberFormField(field, values, { authEmailRequired: true });
    setErrors((e) => ({ ...e, [field]: error ?? '' }));
  };

  const send = async () => {
    if (modo === 'criar') {
      const dados = {
        fullName, email, displayName, course, phone, subsystemId, entryDate,
      };
      const invalido = validarDadosContaCriada(dados);
      if (invalido) {
        toast(invalido, 'erro');
        return;
      }
      setSending(true);
      try {
        const created = await createMemberAccount(dados);
        if (!created.ok) {
          toast(friendlyMemberSaveError(created.message ?? 'Falha ao criar a conta.'), 'erro');
          return;
        }
        toast(created.message ?? 'Conta criada.');
        onClose();
      } finally {
        setSending(false);
      }
      return;
    }
    const values = { ...EMPTY_FORM, full_name: fullName, auth_email: email };
    const nextErrors: Record<string, string> = {};
    for (const field of ['full_name', 'auth_email'] as const) {
      const error = validateMemberFormField(field, values, { authEmailRequired: true });
      if (error) nextErrors[field] = error;
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSending(true);
    try {
      const invited = await inviteMember(email.trim(), fullName.trim());
      if (!invited.ok) {
        toast(friendlyMemberSaveError(invited.message ?? 'Falha no convite.'), 'erro');
        return;
      }
      toast('Convite enviado. Cargo e subsistema são definidos na aprovação, em Administração; a pessoa completa a ficha depois que entrar.');
      onClose();
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal open onClose={onClose}
      title={modo === 'criar' ? 'Criar conta de novo usuário' : 'Convidar membro'}>
      {podeCriarConta && (
        <div className="mb-4 grid grid-cols-2 gap-2" role="group"
          aria-label="Como a pessoa entra">
          {([
            ['convite', 'Convidar por e-mail'],
            ['criar', 'Criar conta agora'],
          ] as const).map(([valor, rotulo]) => (
            <button key={valor} type="button" aria-pressed={modo === valor}
              className={modo === valor ? btnPrimary : btnGhost}
              onClick={() => setModo(valor)}>
              {rotulo}
            </button>
          ))}
        </div>
      )}
      {modo === 'criar' && (
        <p className="mb-4 rounded-xl border border-amber-500/50 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          A conta nasce aprovada por você, como Trainee, com ficha
          incompleta. Preencha só os dados que já tiver em mãos: a
          pessoa finaliza o perfil depois. Passe para ela o e-mail de
          login e a senha padrão inicial{' '}
          <strong>{SENHA_PADRAO_INICIAL}</strong>: no primeiro acesso o
          sistema pede a troca da senha antes de usar.
        </p>
      )}
      <div className="grid gap-3">
        <Field label="Nome completo *">
          <input className={inputCls} value={fullName} autoComplete="off"
            onChange={(e) => setFullName(e.target.value)}
            onBlur={() => blur('full_name')} />
          {errors.full_name && (
            <span role="alert" className="mt-1 block text-xs font-semibold text-red-600 dark:text-red-400">
              {errors.full_name}
            </span>
          )}
        </Field>
        <Field label="E-mail de login *">
          <input className={inputCls} type="email" value={email} autoComplete="off"
            placeholder="login@exemplo.com"
            onChange={(e) => setEmail(e.target.value)}
            onBlur={() => blur('auth_email')} />
          {errors.auth_email && (
            <span role="alert" className="mt-1 block text-xs font-semibold text-red-600 dark:text-red-400">
              {errors.auth_email}
            </span>
          )}
          <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
            {modo === 'criar'
              ? 'É com este e-mail e a senha padrão inicial que a pessoa entra pela primeira vez.'
              : 'A pessoa recebe o convite e entra na fila de aprovação.'}
          </span>
        </Field>
        {modo === 'criar' && (
          <>
            <Field label="Nome de exibição (opcional)">
              <input className={inputCls} value={displayName} autoComplete="off"
                onChange={(e) => setDisplayName(e.target.value)} />
            </Field>
            <Field label="Curso (opcional)">
              <select className={inputCls} value={course}
                onChange={(e) => setCourse(e.target.value)}>
                <option value="">A pessoa completa depois</option>
                {MEMBER_COURSES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Telefone (opcional)">
              <input className={inputCls} value={phone} autoComplete="off"
                inputMode="tel" placeholder="(71) 99999-9999"
                onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Field label="Subsistema (opcional)">
              <select className={inputCls} value={subsystemId}
                onChange={(e) => setSubsystemId(e.target.value)}>
                <option value="">Definir depois</option>
                {data.subsystems.filter((s) => s.is_active !== false).map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Data de ingresso (opcional)">
              <input className={inputCls} type="date" value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)} />
            </Field>
            <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Documentos, saúde e contato de emergência não entram
              aqui: quem preenche é a própria pessoa, na ficha dela,
              com os campos obrigatórios atuais.
            </p>
          </>
        )}
      </div>
      <div className="mt-6 flex flex-wrap justify-between gap-2">
        <button type="button" className={btnGhost} onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className={btnPrimary} disabled={sending}
          onClick={() => void send()}>
          {sending
            ? (modo === 'criar' ? 'Criando…' : 'Enviando…')
            : (modo === 'criar' ? 'Criar conta' : 'Enviar convite')}
        </button>
      </div>
    </Modal>
  );
}

function MemberFormModalInner({ member, onClose, initialStep, sensitiveData }: {
  member: Member | null;
  onClose: () => void;
  initialStep?: number;
  /** Categorias do alvo carregadas por alvo (OR2), só neste modal. */
  sensitiveData?: MemberSensitiveData | null;
}) {
  const {
    data, mode, currentUser, addRecord, updateRecord, removeRecord,
    assignRoles, loadMemberSensitive, saveMemberRecordPartial, toast,
    gestaoNucleos, nucleoMembers, systemAdminIds,
    roleChangeRequests, roleChangeRequestsAvailable,
    roleChangeRequestsNotice, requestRoleChange,
    cancelRoleChangeRequest,
  } = useHub();
  const derived = useMemberDerived();
  const isSelf = member !== null && currentUser?.id === member.id;
  const canManage = can(currentUser, 'members.manage');
  // Gerente do subsistema da pessoa abre a etapa Equipe só para
  // conceder ou remover Líder; subsistema, situação e ingresso seguem
  // travados para ele.
  const gerenteDoSubsistema = Boolean(member && !isSelf
    && currentUser
    && isSubsystemGerente(currentUser, primarySubsystemIdOf(member)));
  // Administrador ativo (selo, 0037) edita o próprio cargo e outros
  // diretamente. Quem não é administrador e não tem autoridade direta
  // H2 solicita na etapa Equipe e aguarda um administrador autorizar.
  const actorIsAdmin = isActiveSystemAdmin(currentUser);
  const canRequestCargo = Boolean(member && currentUser
    && canRequestRoleChange(currentUser, member));
  const canTeamStep = canManage || gerenteDoSubsistema || actorIsAdmin
    || canRequestCargo;
  // Situação não faz parte da solicitação: só comando ou
  // administrador mexem nela nesta etapa. Ingresso é fato da
  // história da pessoa: o dono ajusta o próprio, sem depender da
  // Capitania; ingresso de terceiro segue com comando ou selo.
  const canEditTeamPatch = canManage || actorIsAdmin;
  const canEditEntry = canEditTeamPatch || isSelf;
  // Ficha alheia parcial (0075): selo ativo salva como estiver, sem
  // travar nos obrigatorios. Leitura sensivel nao muda.
  const partialAdmin = isAdminPartialRecord({
    actorIsAdmin, isSelf, hasMember: member !== null,
  });
  const canEditInstitutional = isSelf || canManage || gerenteDoSubsistema
    || partialAdmin || member === null;
  const managerRoles = (Object.keys(ROLE_PERMISSIONS) as RoleSlug[])
    .filter((slug) => ROLE_PERMISSIONS[slug].includes('members.manage'));
  const grantable = actorIsAdmin || canRequestCargo
    ? Object.keys(ROLE_LABELS) as RoleSlug[]
    : grantableRoles(
      currentUser?.roles ?? [], Object.keys(ROLE_LABELS) as RoleSlug[]);
  const perms = memberPermissions(currentUser);
  const canEditCategory = (category: 'dados_pessoais' | 'saude' | 'emergencia') =>
    partialAdmin || canAccessCategory(perms, category, isSelf, 'edit');
  // Autocomplete só com dado da própria pessoa; editando terceiro, o
  // navegador não pode sugerir dado de quem está no teclado.
  const ownData = isSelf || member === null;
  const sensitiveAutoComplete = (token: string) => (ownData ? token : 'off');

  // Retrato de abertura: valores iniciais, quais categorias vieram
  // carregadas e o que já está gravado no servidor. Categoria não
  // carregada abre vazia e só grava campo editado nesta sessão.
  const initial = useMemo(() => {
    if (!member) {
      return {
        values: { ...EMPTY_FORM },
        loaded: { personal: false, health: false, emergency: false },
        emergencyId: undefined as string | undefined,
        identityNote: '',
      };
    }
    const personal = sensitiveData
      ? sensitiveData.personal ?? undefined
      : derived.personalOf(member);
    const health = sensitiveData
      ? sensitiveData.health ?? undefined
      : derived.healthOf(member);
    const emergency = [...(sensitiveData
      ? sensitiveData.emergency ?? []
      : derived.emergencyOf(member))]
      .sort((a, b) => Number(b.is_primary) - Number(a.is_primary)
        || a.sort_order - b.sort_order)[0];
    return {
      values: {
        full_name: member.full_name,
        display_name: member.display_name ?? '',
        photo_url: member.photo_url ?? '',
        auth_email: sensitiveData?.loginEmail ?? member.email,
        rg: personal?.rg ?? '', rg_issuer: personal?.rg_issuer ?? '',
        rg_uf: personal?.rg_uf ?? '',
        // Declarado manda; sem declaração, inferido só com RG igual
        // ao CPF; nos demais casos desmarcada (antigo), com a nota
        // acima declarando a inferência na tela.
        identity_model: inferIdentityModel(personal) ?? 'antigo',
        cpf: personal?.cpf ? cpfInputMask(personal.cpf) : '',
        phone: personal?.phone ? phoneInputMask(personal.phone) : '',
        contact_email: personal?.contact_email ?? '',
        birth_date: personal?.birth_date ?? '',
        blood_type: health?.blood_type ?? '',
        allergy_status: health?.allergy_status ?? '',
        allergy_description: health?.allergy_description ?? '',
        emergency_name: emergency?.name ?? '',
        emergency_phone: emergency?.phone ? phoneInputMask(emergency.phone) : '',
        emergency_relationship: emergency?.relationship ?? '',
        // Retrato gravado: cargos como estão no banco, inclusive
        // acumulados legados. A tela abre com o maior cargo só e a
        // diferença conta como edição da etapa Equipe para corrigir
        // ao salvar, sem somar cargos na exibição.
        roles: member.roles,
        subsystem_ids: member.subsystem_ids,
        primary_subsystem_id: member.primary_subsystem_id ?? member.subsystem_ids[0] ?? '',
        primary_nucleo_id: member.primary_nucleo_id
          ?? nucleoMembers.find(
            (link) => link.user_id === member.id && link.is_primary,
          )?.nucleo_id
          ?? '',
        entry_date: member.entry_date ?? '',
        entry_season_id: member.entry_season_id ?? '',
        situation: member.status,
        course: member.course ?? '',
        skills: (member.skills ?? []).join(', '),
      } satisfies MemberFormValues,
      loaded: {
        personal: Boolean(personal),
        health: Boolean(health),
        emergency: Boolean(emergency),
      },
      emergencyId: emergency?.id,
      identityNote: !personal || personal.identity_model
        ? ''
        : inferIdentityModel(personal) === 'novo'
          ? ' Marcação inferida do cadastro: RG gravado igual ao CPF.'
          : (personal.rg || personal.cpf)
            ? ' Sem declaração gravada: desmarcada porque o RG gravado não é igual ao CPF. Confira.'
            : '',
    };
    // Só a abertura conta; derived muda a cada carga e não pode
    // reescrever o retrato no meio da edição.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const initialRef = useRef(initial.values);
  const persistedRef = useRef<MemberFormValues>({
    ...initial.values,
    roles: [...initial.values.roles],
    subsystem_ids: [...initial.values.subsystem_ids],
  });
  const loadedRef = useRef({ ...initial.loaded });
  const emergencyIdRef = useRef(initial.emergencyId);
  // Id do cadastro novo gerado uma vez por abertura: repetir o
  // salvamento depois de falha parcial atualiza, não duplica.
  const newMemberIdRef = useRef(
    `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
  const createdIdRef = useRef<string | null>(null);

  const startStep = Math.min(Math.max(initialStep ?? 0, 0), FORM_STEPS.length - 1);
  const [step, setStep] = useState(startStep);
  const [visited, setVisited] = useState<Set<number>>(() => new Set([startStep]));
  const [values, setValues] = useState<MemberFormValues>(() => {
    const single = singleRoleOf(initial.values.roles);
    return { ...initial.values, roles: single ? [single] : [] };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [optimizingPhoto, setOptimizingPhoto] = useState(false);
  const [photoStage, setPhotoStage] = useState('');
  const [removePhotoBackground, setRemovePhotoBackground] = useState(true);
  // Variantes do último upload, para alternar transparente/original
  // na prévia sem enviar o arquivo de novo.
  const [photoVariants, setPhotoVariants] = useState<{
    transparent: string | null; original: string;
    sourceTransparent: boolean;
  } | null>(null);
  // Último arquivo enviado e falha de remoção declarada: tentar de
  // novo sem escolher o arquivo outra vez, ou manter o original por
  // escolha explícita. Nunca fundo branco silencioso.
  const lastPhotoFileRef = useRef<File | null>(null);
  const [photoBackgroundFailed, setPhotoBackgroundFailed] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [roleJustification, setRoleJustification] = useState('');
  const identityModel: IdentityModel = values.identity_model === 'novo'
    ? 'novo' : 'antigo';
  // RG do modelo antigo guardado ao marcar o novo, para desmarcar na
  // mesma sessão restaurar em vez de deixar o CPF no lugar.
  const previousRgRef = useRef('');

  const memberId = member?.id ?? createdIdRef.current;

  const set = <K extends keyof MemberFormValues>(key: K, value: MemberFormValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: '' } : e));
  };

  const runPhoto = (file: File) => {
    lastPhotoFileRef.current = file;
    setOptimizingPhoto(true);
    setPhotoStage('Otimizando…');
    setPhotoBackgroundFailed(false);
    void optimizeProfilePhoto(file, {
      removeBackground: removePhotoBackground,
      onStage: (stage) => setPhotoStage(
        stage === 'baixando-modelo'
          ? 'Baixando modelo…'
          : stage === 'removendo-fundo'
            ? 'Removendo fundo…'
            : 'Otimizando…'),
    })
      .then((photo) => {
        set('photo_url', photo.dataUrl);
        setPhotoVariants({
          transparent: photo.transparentDataUrl,
          original: photo.originalDataUrl,
          sourceTransparent: photo.sourceTransparent,
        });
        setPhotoBackgroundFailed(photo.backgroundFailed);
        toast(photo.sourceTransparent
          ? `Fundo transparente original mantido: ${formatPhotoBytes(photo.inputBytes)} viraram ${formatPhotoBytes(photo.storedBytes)}. Salve a etapa para gravar.`
          : photo.transparent
          ? `Fundo removido no seu aparelho${photo.backgroundMethod === 'classico' ? ' (algoritmo clássico, confira a prévia)' : ''}: ${formatPhotoBytes(photo.inputBytes)} viraram ${formatPhotoBytes(photo.storedBytes)}. Salve a etapa para gravar.`
          : photo.backgroundFailed
            ? 'Não deu para remover o fundo dessa foto. Tente de novo ou mantenha a original pelos botões abaixo da prévia.'
            : `Foto otimizada: ${formatPhotoBytes(photo.inputBytes)} viraram ${formatPhotoBytes(photo.storedBytes)}. Salve a etapa para gravar.`,
        photo.backgroundFailed ? 'erro' : 'ok');
      })
      .catch((error: unknown) => {
        toast(error instanceof Error
          ? error.message
          : 'Não foi possível ler essa imagem. Tente JPG ou PNG.', 'erro');
      })
      .finally(() => { setOptimizingPhoto(false); setPhotoStage(''); });
  };

  // Foto já gravada com fundo: reprocessa a atual sem reenviar.
  const reprocessCurrentPhoto = () => {
    const current = values.photo_url;
    if (!current) return;
    setOptimizingPhoto(true);
    setPhotoStage('Baixando foto atual…');
    void fetch(current)
      .then(async (res) => {
        if (!res.ok) throw new Error('download');
        const blob = await res.blob();
        return new File([blob], 'foto-atual',
          { type: blob.type || 'image/png' });
      })
      .then((file) => runPhoto(file))
      .catch(() => {
        setOptimizingPhoto(false);
        setPhotoStage('');
        toast('Não deu para baixar a foto atual para reprocessar. Envie o arquivo de novo.', 'erro');
      });
  };

  const setCpf = (raw: string) => {
    const masked = cpfInputMask(raw);
    setValues((v) => ({
      ...v,
      cpf: masked,
      // Modelo novo: RG espelha o CPF (só dígitos) a cada digitação.
      ...(v.identity_model === 'novo' ? { rg: normalizeCpf(masked) } : {}),
    }));
    setErrors((e) => (e.cpf ? { ...e, cpf: '' } : e));
  };

  const toggleIdentityModel = (isNew: boolean) => {
    if (isNew) {
      previousRgRef.current = values.rg;
      setValues((v) => ({
        ...v,
        identity_model: 'novo',
        rg: normalizeCpf(v.cpf),
        // Órgão vazio vira CIN (frente A); UF não deriva de nada e
        // continua obrigatória e editável, como impressa.
        rg_issuer: v.rg_issuer.trim() ? v.rg_issuer : NEW_IDENTITY_ISSUER,
      }));
    } else {
      setValues((v) => ({
        ...v,
        identity_model: 'antigo',
        rg: previousRgRef.current || v.rg,
      }));
      previousRgRef.current = '';
    }
    setErrors((e) => ({ ...e, rg: '', rg_issuer: '', rg_uf: '' }));
  };

  const goTo = (index: number) => {
    setStep(index);
    setVisited((v) => new Set(v).add(index));
  };

  const blurField = (field: MemberFormField) => {
    const error = validateFormFieldLocal(field, values, {
      authEmailRequired: member === null, partialAdmin,
    });
    setErrors((e) => ({ ...e, [field]: error ?? '' }));
  };

  const validateStep = (index: number): Record<string, string> => {
    const e: Record<string, string> = {};
    const check = (field: MemberFormField) => {
      const error = validateFormFieldLocal(field, values, {
        authEmailRequired: member === null, partialAdmin,
      });
      if (error) e[field] = error;
    };
    if (index === 0) {
      if (canEditInstitutional) { check('full_name'); check('course'); }
      if (member === null) check('auth_email');
      if (canEditCategory('dados_pessoais')) check('phone');
    }
    if (index === 1 && canEditCategory('dados_pessoais')) {
      check('cpf'); check('rg'); check('rg_issuer'); check('rg_uf');
      check('birth_date'); check('contact_email');
    }
    if (index === 2 && canEditCategory('saude')) {
      check('blood_type'); check('allergy_status');
      check('allergy_description');
    }
    if (index === 3 && canEditCategory('emergencia')) {
      const parts = [values.emergency_name, values.emergency_phone,
        values.emergency_relationship].filter((x) => x.trim());
      if (!partialAdmin && parts.length > 0 && parts.length < 3) {
        e.emergency_name = 'Preencha nome, telefone e vínculo (ou deixe tudo vazio).';
      }
      check('emergency_phone');
    }
    if (index === 4 && canTeamStep) {
      if (values.primary_subsystem_id
        && !values.subsystem_ids.includes(values.primary_subsystem_id)) {
        e.primary_subsystem_id = 'O subsistema principal precisa estar entre os selecionados.';
      }
      if (!partialAdmin && values.situation === 'ativo' && values.roles.length === 0) {
        e.roles = 'Membro ativo precisa de um cargo. Selecione o cargo.';
      }
      if (values.roles.length > 1) {
        e.roles = 'Cada pessoa tem apenas um cargo. Selecione um cargo só.';
      }
      const nucleoError = validateGestaoNucleoSelection({
        role: values.roles[0] ?? null,
        subsystemIds: values.subsystem_ids,
        subsystems: data.subsystems,
        nucleoId: values.primary_nucleo_id || null,
        nucleos: gestaoNucleos.length ? gestaoNucleos : undefined,
      });
      if (nucleoError && !partialAdmin) {
        e.primary_nucleo_id = gestaoNucleos.length
          ? nucleoError
          : 'Núcleo de Gestão é obrigatório, mas os seis núcleos ainda não estão disponíveis neste ambiente. Falta aplicar as migrations da hierarquia e a 0038. Nada foi fingido.';
      }
      if (roleChangeMode() === 'solicitacao'
        && !roleJustification.trim()) {
        e.role_justification =
          'Justificativa obrigatória para solicitar a mudança de cargo.';
      }
    }
    return e;
  };

  const markPersisted = (fields: MemberFormField[]) => {
    const next = { ...persistedRef.current };
    for (const field of fields) {
      const value = values[field];
      (next as Record<string, unknown>)[field] = Array.isArray(value)
        ? [...value] : value;
    }
    persistedRef.current = next;
  };

  type BlockOutcome = { label: string; ok: boolean; saved: boolean };
  const skipped = (label: string): BlockOutcome => ({ label, ok: true, saved: false });
  const done = (label: string, ok: boolean): BlockOutcome => ({ label, ok, saved: ok });


  // Ficha parcial (0075): um patch so com campo editado vai para a
  // RPC do selo. Campo nao editado nao viaja e o gravado fica, mesmo
  // sem a tela ter mostrado o valor.
  const savePartial = async (
    id: string, fields: MemberFormField[], label: string,
  ): Promise<BlockOutcome> => {
    const patch = buildAdminPartialPatch(persistedRef.current, values, fields);
    if (Object.keys(patch).length === 0) return skipped(label);
    const ok = await saveMemberRecordPartial(id, patch);
    if (ok) markPersisted(fields);
    return done(label, ok);
  };

  const saveInstitutional = async (id: string): Promise<BlockOutcome> => {
    const label = 'dados institucionais';
    const changed = changedFormFields(
      persistedRef.current, values, INSTITUTIONAL_FORM_FIELDS);
    if (!canEditInstitutional || changed.length === 0) return skipped(label);
    // Cast mínimo: types.ts declara display_name/photo_url/course como
    // string opcional, sem null; a coluna é anulável e a store só
    // remove undefined, então o null explícito limpa o campo.
    const ok = await updateRecord('members', id,
      buildInstitutionalMemberPatch(values) as Partial<Member>);
    if (ok) markPersisted(INSTITUTIONAL_FORM_FIELDS);
    return done(label, ok);
  };

  // Registro existente da categoria: o que já está em memória ou, só
  // quando a pessoa editou a categoria, uma busca daquela categoria
  // para achar o id (sem isso, gravar viraria duplicidade). Categoria
  // não editada nunca é buscada nem gravada.
  const findCategoryRecord = async <T extends { member_id: string; id?: string }>(
    category: 'dados_pessoais' | 'saude' | 'emergencia',
    id: string,
    rows: T[],
  ): Promise<T[] | null> => {
    // Só linha com id é registro existente: objeto sem id (resposta
    // sintética da RPC sem linha pessoal) é ausência, e gravar vira
    // insert, nunca update com id undefined.
    const withId = (list: T[]) => list.filter((x) => x.id);
    const found = withId(rows.filter((x) => x.member_id === id));
    if (found.length || member === null) return found;
    // Categoria já carregada na abertura do modal: reusa, sem nova
    // consulta auditada só para achar o id.
    if (sensitiveData && sensitiveData.memberId === id) {
      const local = category === 'dados_pessoais'
        ? (sensitiveData.personal ? [sensitiveData.personal] : [])
        : category === 'saude'
          ? (sensitiveData.health ? [sensitiveData.health] : [])
          : sensitiveData.emergency;
      if (local) return withId(local as unknown as T[]);
    }
    const loaded = await loadMemberSensitive(id, [category], {
      purpose: 'Edição de ficha (Equipe/perfil do membro)',
    });
    if (!loaded) return null;
    const rowsLoaded = category === 'dados_pessoais'
      ? (loaded.personal ? [loaded.personal] : [])
      : category === 'saude'
        ? (loaded.health ? [loaded.health] : [])
        : loaded.emergency;
    // Categoria ausente é sem permissão de leitura: não grava por cima
    // do que não foi possível conferir.
    if (!rowsLoaded) return null;
    return withId(rowsLoaded as unknown as T[]);
  };

  const savePersonal = async (
    id: string, subset: MemberFormField[], label: string,
  ): Promise<BlockOutcome> => {
    const changed = changedFormFields(persistedRef.current, values, subset);
    if (!shouldSaveCategory({
      canEdit: canEditCategory('dados_pessoais'), changedFields: changed,
    })) return skipped(label);
    const patchFields = categoryPatchFields({
      loaded: loadedRef.current.personal, changedFields: changed, allFields: subset,
    });
    const dbValue: Partial<Record<MemberFormField, unknown>> = {
      phone: values.phone ? normalizePhoneBR(values.phone) : null,
      cpf: values.cpf ? normalizeCpf(values.cpf) : null,
      rg: values.rg.trim() || null,
      rg_issuer: values.rg_issuer.trim() || null,
      rg_uf: values.rg_uf.trim().toUpperCase() || null,
      identity_model: identityModel,
      birth_date: values.birth_date || null,
      contact_email: values.contact_email.trim() || null,
    };
    const patch: Record<string, unknown> = { member_id: id };
    for (const field of patchFields) patch[field] = dbValue[field] ?? null;
    // A declaração do modelo grava junto dos documentos mesmo sem
    // troca da caixa: ficha antiga sem declaração sai declarada.
    if (subset.includes('rg')) patch.identity_model = identityModel;
    const rows = await findCategoryRecord(
      'dados_pessoais', id, data.member_personal_data);
    if (rows === null) return done(label, false);
    const existing = rows[0];
    let ok: boolean;
    if (existing) {
      ok = await updateRecord('member_personal_data', existing.id, patch);
    } else {
      const payload = Object.fromEntries(
        Object.entries(patch).filter(([, v]) => v !== null));
      ok = Object.keys(payload).length === 0
        || await addRecord('member_personal_data', { member_id: id, ...payload });
    }
    if (ok) markPersisted(subset);
    // loadedRef.personal NÃO vira true aqui: salvar o telefone não
    // significa que CPF/RG foram exibidos; eles só gravam se editados.
    return done(label, ok);
  };

  const saveHealth = async (id: string): Promise<BlockOutcome> => {
    const label = 'saúde';
    const changed = changedFormFields(
      persistedRef.current, values, HEALTH_FORM_FIELDS);
    if (!shouldSaveCategory({
      canEdit: canEditCategory('saude'), changedFields: changed,
    })) return skipped(label);
    const patchFields = categoryPatchFields({
      loaded: loadedRef.current.health,
      changedFields: changed, allFields: HEALTH_FORM_FIELDS,
    });
    const dbValue: Partial<Record<MemberFormField, unknown>> = {
      blood_type: values.blood_type || null,
      allergy_status: values.allergy_status || null,
      allergy_description: values.allergy_status === 'possui'
        ? values.allergy_description.trim() || null : null,
    };
    const patch: Record<string, unknown> = { member_id: id };
    for (const field of patchFields) patch[field] = dbValue[field] ?? null;
    const rows = await findCategoryRecord('saude', id, data.member_health_data);
    if (rows === null) return done(label, false);
    const existing = rows[0];
    let ok: boolean;
    if (existing) {
      ok = await updateRecord('member_health_data', existing.id, patch);
    } else {
      const payload = Object.fromEntries(
        Object.entries(patch).filter(([, v]) => v !== null));
      ok = Object.keys(payload).length === 0
        || await addRecord('member_health_data', { member_id: id, ...payload });
    }
    if (ok) markPersisted(HEALTH_FORM_FIELDS);
    // Idem saúde: só campo editado grava enquanto não foi carregada.
    return done(label, ok);
  };

  const saveEmergency = async (id: string): Promise<BlockOutcome> => {
    const label = 'emergência';
    const changed = changedFormFields(
      persistedRef.current, values, EMERGENCY_FORM_FIELDS);
    const allEmpty = EMERGENCY_FORM_FIELDS
      .every((field) => !String(values[field]).trim());
    const action = emergencySaveAction({
      canEdit: canEditCategory('emergencia'),
      loadedExisting: loadedRef.current.emergency,
      changed: changed.length > 0,
      allEmpty,
    });
    if (action === 'skip') return skipped(label);
    if (action === 'remove') {
      // Apagar os campos apaga o contato principal de verdade.
      const contactId = emergencyIdRef.current
        ?? data.member_emergency_contacts
          .filter((x) => x.member_id === id)
          .sort((a, b) => Number(b.is_primary) - Number(a.is_primary)
            || a.sort_order - b.sort_order)[0]?.id;
      if (!contactId) return done(label, false);
      const ok = await removeRecord('member_emergency_contacts', contactId);
      if (ok) {
        markPersisted(EMERGENCY_FORM_FIELDS);
        loadedRef.current.emergency = false;
        emergencyIdRef.current = undefined;
      }
      return done(label, ok);
    }
    const rows = await findCategoryRecord(
      'emergencia', id, data.member_emergency_contacts);
    if (rows === null) return done(label, false);
    const existing = [...rows]
      .sort((a, b) => Number(b.is_primary) - Number(a.is_primary)
        || a.sort_order - b.sort_order)[0];
    const payload = {
      member_id: id,
      name: values.emergency_name.trim(),
      phone: normalizePhoneBR(values.emergency_phone) ?? values.emergency_phone,
      relationship: values.emergency_relationship.trim(),
      is_primary: true, sort_order: 0,
    };
    const ok = existing
      ? await updateRecord('member_emergency_contacts', existing.id, payload)
      : await addRecord('member_emergency_contacts', payload);
    if (ok) {
      markPersisted(EMERGENCY_FORM_FIELDS);
      loadedRef.current.emergency = true;
      if (existing) emergencyIdRef.current = existing.id;
    }
    return done(label, ok);
  };

  // Caminho da mudança de cargo (0037): administrador direto; quem
  // tem autoridade direta H2 sobre outra pessoa, direto; o resto,
  // inclusive o próprio cargo de quem não é administrador, vira
  // solicitação aguardando um administrador autorizar.
  const roleChangeMode = (): 'direto' | 'solicitacao' | null => {
    if (!member || !currentUser) return null;
    const effectivePrimary = values.subsystem_ids.length === 1
      ? values.subsystem_ids[0] : values.primary_subsystem_id;
    const changed = !diffAssignment(
      persistedRef.current.roles, values.roles).unchanged
      || !diffAssignment(
        persistedRef.current.subsystem_ids, values.subsystem_ids).unchanged
      || (effectivePrimary || null)
        !== (persistedRef.current.primary_subsystem_id || null)
      || (values.primary_nucleo_id || null)
        !== (persistedRef.current.primary_nucleo_id || null);
    if (!changed) return null;
    if (actorIsAdmin) return 'direto';
    if (!isSelf && hasDirectRoleAuthority(
      currentUser, member, persistedRef.current.roles, values.roles, {
        currentSubsystemIds: persistedRef.current.subsystem_ids,
        nextSubsystemIds: values.subsystem_ids,
        currentPrimarySubsystemId:
          persistedRef.current.primary_subsystem_id || null,
        nextPrimarySubsystemId: effectivePrimary || null,
      })) return 'direto';
    return canRequestCargo ? 'solicitacao' : null;
  };

  const pendingRoleRequest = member
    ? roleChangeRequests.find(
      (r) => r.member_id === member.id && r.status === 'pendente')
    : undefined;

  // Governança de cargos e situação antes de qualquer escrita da
  // etapa Equipe: hierarquia, autoelevação, ativo sem cargo e últimos
  // protegidos recusam sem gravar cargo nenhum.
  const governanceError = (id: string): string | null => {
    if (!canTeamStep) return null;
    if (member && isSelf && persistedRef.current.situation === 'ativo'
      && values.situation === 'arquivado') {
      return 'Arquivar a própria conta é em Configurações, com confirmação. A trava de último gestor vale lá também.';
    }
    if (member && values.situation === 'pendente'
      && persistedRef.current.situation !== 'pendente') {
      return 'Situação Pendente é só para cadastro aguardando aprovação, sem perfil. Para tirar o acesso, arquive.';
    }
    const modeCargo = roleChangeMode();
    if (modeCargo === 'solicitacao'
      && changedFormFields(persistedRef.current, values,
        ['situation']).length > 0
      && !canEditTeamPatch) {
      return 'Situação não faz parte da solicitação de cargo. Desfaça essa parte ou peça ao comando ou a um administrador.';
    }
    if (changedFormFields(persistedRef.current, values,
        ['entry_date', 'entry_season_id']).length > 0
      && !canEditEntry) {
      return 'Ingresso de outra pessoa só o comando ou um administrador ajusta.';
    }
    return validateRoleGovernance({
      actorId: currentUser?.id ?? null,
      actorRoles: currentUser?.roles ?? [],
      memberId: id,
      currentRoles: persistedRef.current.roles,
      nextRoles: values.roles,
      // Solicitação não muda situação: a viabilidade é conferida com
      // a situação atual e as proteções de últimos, como na aprovação.
      nextStatus: (modeCargo === 'solicitacao'
        ? persistedRef.current.situation
        : values.situation) as Member['status'],
      members: data.members.map((m) => ({
        ...m,
        is_system_admin: systemAdminIds.includes(m.id) || isSystemAdmin(m),
        nucleo_leader_ids: nucleoLeaderIdsOf(
          m, gestaoNucleos, nucleoMembers, data.subsystems),
      })),
      managerRoles,
      actorSubsystemIds: currentUser?.subsystem_ids ?? [],
      memberSubsystemIds: member?.subsystem_ids ?? values.subsystem_ids,
      nextSubsystemIds: values.subsystem_ids,
      actorPrimarySubsystemId: primarySubsystemIdOf(currentUser),
      memberPrimarySubsystemId: primarySubsystemIdOf(member),
      nextPrimarySubsystemId: values.subsystem_ids.length === 1
        ? values.subsystem_ids[0] : values.primary_subsystem_id || null,
      actorIsSystemAdmin: actorIsAdmin || modeCargo === 'solicitacao',
    });
  };

  const saveTeam = async (id: string): Promise<BlockOutcome> => {
    const label = 'equipe (cargo, subsistema, núcleo e ingresso)';
    const changed = changedFormFields(
      persistedRef.current, values, TEAM_FORM_FIELDS);
    if (!canTeamStep || changed.length === 0) return skipped(label);
    const error = governanceError(id);
    if (error) {
      toast(error, 'erro');
      return done(label, false);
    }
    // Um subsistema só: principal derivado dele, sem seletor.
    const effectivePrimary = values.subsystem_ids.length === 1
      ? values.subsystem_ids[0] : values.primary_subsystem_id;
    const rolesChanged = !diffAssignment(
      persistedRef.current.roles, values.roles).unchanged
      || !diffAssignment(
        persistedRef.current.subsystem_ids, values.subsystem_ids).unchanged
      || (effectivePrimary || null)
        !== (persistedRef.current.primary_subsystem_id || null)
      || (values.primary_nucleo_id || null)
        !== (persistedRef.current.primary_nucleo_id || null);
    const entryChanged = changed.some((field) =>
      ['entry_date', 'entry_season_id'].includes(field));
    const situationChanged = changed.includes('situation');
    const teamPatchChanged = entryChanged || situationChanged;
    // Patch só com o que quem edita pode gravar: ingresso do dono ou
    // do comando, situação só do comando ou do selo. Situação nunca
    // viaja junto do ingresso de quem não pode mexer nela.
    const teamPatch = (): Record<string, unknown> => ({
      ...(entryChanged && canEditEntry
        ? buildEntryMemberPatch(values) : {}),
      ...(situationChanged && canEditTeamPatch
        ? { status: values.situation } : {}),
    });
    if (roleChangeMode() === 'solicitacao') {
      // Sem autoridade direta: nada de cargo é aplicado agora. A
      // solicitação aguarda um administrador autorizar; ingresso do
      // dono e situação de quem pode gravam direto e separados.
      if (teamPatchChanged
        && Object.keys(teamPatch()).length > 0) {
        const patchOk = await updateRecord('members', id,
          teamPatch() as Partial<Member>);
        if (!patchOk) return done(label, false);
        markPersisted(['entry_date', 'entry_season_id', 'situation']);
      }
      const requested = await requestRoleChange(
        id, values.roles, values.subsystem_ids,
        effectivePrimary || null, roleJustification,
        values.primary_nucleo_id || null);
      if (!requested) return done('solicitação de cargo', false);
      // A tela volta ao cargo atual: o pedido está pendente, não
      // aplicado. A pendência aparece no aviso da etapa Equipe.
      setValues((v) => {
        const single = singleRoleOf(persistedRef.current.roles);
        return {
          ...v,
          roles: single ? [single] : [],
          subsystem_ids: [...persistedRef.current.subsystem_ids],
          primary_subsystem_id: persistedRef.current.primary_subsystem_id,
          primary_nucleo_id: persistedRef.current.primary_nucleo_id ?? '',
        };
      });
      setRoleJustification('');
      return done('solicitação de cargo enviada', true);
    }
    const writeRoles = async () => !rolesChanged || assignRoles(
      id, values.roles, values.subsystem_ids,
      effectivePrimary || null, values.primary_nucleo_id || null);
    // Cast mínimo igual ao institucional: entry_date/entry_season_id
    // anuláveis no banco, string opcional em types.ts.
    const writeTeamPatch = async () => !teamPatchChanged
      || Object.keys(teamPatch()).length === 0
      || updateRecord('members', id,
        teamPatch() as Partial<Member>);
    // Ordem pela transição: arquivar primeiro só quando os cargos
    // serão zerados (ativo sem cargo é recusado); nos demais casos
    // cargos primeiro, para uma falha da RPC não deixar a situação
    // já gravada.
    const ok = values.situation !== 'ativo' && values.roles.length === 0
      ? await writeTeamPatch() && await writeRoles()
      : await writeRoles() && await writeTeamPatch();
    if (ok) markPersisted(TEAM_FORM_FIELDS);
    return done(label, ok);
  };

  const runBlocks = async (
    blocks: (() => Promise<BlockOutcome>)[],
  ): Promise<{ saved: string[]; failed: string | null }> => {
    const saved: string[] = [];
    for (const block of blocks) {
      const outcome = await block();
      if (!outcome.ok) return { saved, failed: outcome.label };
      if (outcome.saved) saved.push(outcome.label);
    }
    return { saved, failed: null };
  };

  const partialMessage = (saved: string[], failed: string) =>
    `Gravou: ${saved.length ? saved.join(', ') : 'nada ainda'}. `
    + `Falta: ${failed}. O formulário continua aberto com os valores `
    + 'para tentar de novo.';

  // Salvar por etapa no servidor ao sair dela (membro existente ou já
  // criado nesta sessão). Cadastro novo ainda não criado não grava
  // nada por etapa: criar pela metade deixaria membro incompleto se a
  // pessoa abandonasse o formulário.
  const saveStep = async (index: number): Promise<boolean> => {
    if (!memberId) return true;
    const blocks: Record<number, (() => Promise<BlockOutcome>)[]> =
      partialAdmin ? {
        0: [() => savePartial(memberId,
          [...INSTITUTIONAL_FORM_FIELDS, 'phone'], 'dados parciais')],
        1: [() => savePartial(memberId,
          PERSONAL_FORM_FIELDS.filter((f) => f !== 'phone'),
          'documentos parciais')],
        2: [() => savePartial(memberId, HEALTH_FORM_FIELDS,
          'saúde parcial')],
        3: [() => savePartial(memberId, EMERGENCY_FORM_FIELDS,
          'emergência parcial')],
        4: [() => saveTeam(memberId)],
      } : {
        0: [
          () => saveInstitutional(memberId),
          () => savePersonal(memberId, ['phone'], 'telefone'),
        ],
        1: [() => savePersonal(
          memberId,
          PERSONAL_FORM_FIELDS.filter((f) => f !== 'phone'),
          'documentos')],
        2: [() => saveHealth(memberId)],
        3: [() => saveEmergency(memberId)],
        4: [() => saveTeam(memberId)],
      };
    const { saved, failed } = await runBlocks(blocks[index] ?? []);
    if (failed) {
      setSaveError(partialMessage(saved, failed));
      return false;
    }
    setSaveError(null);
    if (saved.length) setSavedNote(`Salvo · ${FORM_STEPS[index]}`);
    return true;
  };

  // Navegação livre entre etapas (2026-12-25): qualquer chip é
  // clicável sempre, sem depender de etapa já visitada; visited é
  // só indicador visual no chip. Regra de saída da etapa atual:
  // - Etapa editada nesta sessão (alteração pendente em relação ao
  //   gravado) e inválida: bloqueia qualquer saída, declara o erro
  //   nos campos e mantém o digitado. Editada e válida: salva a
  //   etapa (saveStep) antes de navegar, em qualquer direção,
  //   inclusive Voltar. Se salvar falhar, também não navega.
  // - Etapa intocada e inválida por dado antigo faltante: só
  //   bloqueia ao avançar (Continuar ou chip para etapa editável
  //   posterior). Voltar, chip para etapa anterior e chip para a
  //   Revisão navegam direto, e a pendência aparece listada na
  //   Revisão, com botão para voltar à etapa. Assim dá para pular
  //   etapa obrigatória ainda não preenchida e ver tudo o que falta
  //   de uma vez, sem ficar preso numa etapa que nem foi tocada.
  // - Sair da Revisão nunca valida nem salva: ela não tem campos.
  //   O salvamento final continua validando todas as etapas.
  const stepEdited = (index: number) => changedFormFields(
    persistedRef.current, values, FORM_STEP_FIELDS[index] ?? [],
  ).length > 0;

  const navigateTo = async (target: number, via: 'continuar' | 'livre') => {
    if (target === step || saving) return;
    if (step === FORM_STEPS.length - 1) { goTo(target); return; }
    const stepErrors = validateStep(step);
    const hasErrors = Object.keys(stepErrors).length > 0;
    const advancing = via === 'continuar'
      || (target > step && target < FORM_STEPS.length - 1);
    if (hasErrors && (advancing || stepEdited(step))) {
      setErrors(stepErrors);
      return;
    }
    // Intocada inválida saindo para trás ou para a Revisão: o erro
    // fica declarado para quando a pessoa voltar à etapa, e a
    // pendência é listada na Revisão.
    setErrors(hasErrors ? stepErrors : {});
    setSaving(true);
    try {
      if (await saveStep(step)) goTo(target);
    } finally {
      setSaving(false);
    }
  };

  const next = () => void navigateTo(
    Math.min(step + 1, FORM_STEPS.length - 1), 'continuar');

  const back = () => void navigateTo(step - 1, 'livre');

  const chipClick = (index: number) => void navigateTo(index, 'livre');

  const requestClose = () => {
    const unsaved = changedFormFields(persistedRef.current, values).length > 0;
    if (unsaved && !confirmDiscard) { setConfirmDiscard(true); return; }
    onClose();
  };

  const save = async () => {
    for (let i = 0; i < FORM_STEPS.length - 1; i++) {
      const stepErrors = validateStep(i);
      if (Object.keys(stepErrors).length) {
        setErrors(stepErrors);
        goTo(i);
        return;
      }
    }
    // Governança conferida antes de gravar qualquer bloco na revisão,
    // para a recusa previsível não virar salvamento parcial.
    if (canTeamStep && (!memberId
      || changedFormFields(persistedRef.current, values, TEAM_FORM_FIELDS)
        .length > 0)) {
      const error = governanceError(memberId ?? newMemberIdRef.current);
      if (error) {
        toast(error, 'erro');
        goTo(4);
        return;
      }
    }
    setSaving(true);
    try {
      const saved: string[] = [];
      let id = memberId;
      if (!id) {
        // Cadastro novo (demo): id fixo desta abertura. Se uma
        // categoria falhar depois da criação, repetir atualiza este
        // mesmo membro em vez de criar outro.
        id = newMemberIdRef.current;
        const ok = await addRecord('members', {
          id,
          ...buildInstitutionalMemberPatch(values),
          ...(canManage ? buildTeamMemberPatch(values) : {}),
          email: values.auth_email.trim().toLowerCase(),
          roles: values.roles,
          subsystem_ids: values.subsystem_ids,
          primary_subsystem_id: values.primary_subsystem_id || undefined,
          primary_nucleo_id: values.primary_nucleo_id || undefined,
          nucleo_ids: values.primary_nucleo_id
            ? [values.primary_nucleo_id] : undefined,
        });
        if (!ok) {
          setSaveError('Nada foi gravado. Confira os dados e tente de novo; o formulário continua aberto.');
          return;
        }
        createdIdRef.current = id;
        if (values.primary_nucleo_id) {
          const linked = await assignRoles(
            id, values.roles, values.subsystem_ids,
            values.primary_subsystem_id || null,
            values.primary_nucleo_id);
          if (!linked) {
            setSaveError('Cadastro criado, mas o núcleo de Gestão não foi vinculado. Confira a etapa Equipe e tente salvar de novo.');
            return;
          }
        }
        saved.push('cadastro');
        markPersisted([
          ...INSTITUTIONAL_FORM_FIELDS, ...TEAM_FORM_FIELDS, 'auth_email',
        ]);
      }
      const memberIdNow = id;
      const { saved: blockSaved, failed } = await runBlocks(
        partialAdmin ? [
          () => savePartial(memberIdNow, [
            ...INSTITUTIONAL_FORM_FIELDS, ...PERSONAL_FORM_FIELDS,
            ...HEALTH_FORM_FIELDS, ...EMERGENCY_FORM_FIELDS,
          ], 'ficha parcial'),
          () => saveTeam(memberIdNow),
        ] : [
          () => saveInstitutional(memberIdNow),
          () => savePersonal(memberIdNow, PERSONAL_FORM_FIELDS, 'dados pessoais'),
          () => saveHealth(memberIdNow),
          () => saveEmergency(memberIdNow),
          () => saveTeam(memberIdNow),
        ]);
      saved.push(...blockSaved);
      if (failed) {
        setSaveError(partialMessage(saved, failed));
        return;
      }
      // Só a solicitação de ATUALIZAÇÃO da própria pessoa é concluída ao
      // salvar o cadastro. Correção/exclusão NUNCA fecham por salvar o
      // formulário: exigem decisão registrada da gestão/Capitania (0023).
      if (isSelf && member) {
        const open = (data.member_data_requests as MemberDataRequestDetail[])
          .filter((r) => r.member_id === member.id
            && r.kind === 'atualizacao' && isDataRequestOpen(r.status));
        for (const req of open) {
          await updateRecord('member_data_requests', req.id, dataRequestPatch({
            status: 'atendida',
            decision_note: 'Cadastro atualizado pelo próprio titular.',
            decided_by: member.id,
            decided_at: new Date().toISOString(),
          }));
        }
      }
      toast(member ? 'Cadastro atualizado.' : 'Membro cadastrado.');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const fieldError = (key: string) => errors[key]
    ? <span role="alert" className="mt-1 block text-xs font-semibold text-red-600 dark:text-red-400">{errors[key]}</span>
    : null;

  const hint = (text: string) => (
    <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
      {text}
    </span>
  );

  const lockedNote = (categoryLabel: string) => (
    <p className="rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-600 dark:border-carbon-700 dark:text-neutral-300">
      <ShieldCheck size={15} className="mr-1.5 inline text-yellow-800 dark:text-calango" />
      {categoryLabel}: você não tem permissão para editar esta categoria de
      outra pessoa. Os dados não são exibidos nem alterados aqui. A própria
      pessoa pode preencher no autocadastro.
    </p>
  );

  const blockTitle = (text: string) => (
    <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
      {text}
    </h3>
  );

  const toggleList = <T,>(list: T[], value: T): T[] =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  // Revisão: só o que mudou em relação ao cadastro da abertura, por
  // bloco, com link para voltar à etapa. Sensível aparece genérico.
  const initialValues = initialRef.current;
  const changedSinceOpen = new Set(
    changedFormFields(initialValues, values));
  const reviewValue = (field: MemberFormField, display: string) =>
    display || (String(initialValues[field] ?? '').trim()
      ? 'Apagado' : 'Não informado');
  const reviewBlocks: {
    step: number; title: string; rows: { label: string; value: string }[];
  }[] = [
    {
      step: 0, title: 'Você',
      rows: [
        ...(changedSinceOpen.has('full_name')
          ? [{ label: 'Nome completo', value: values.full_name }] : []),
        ...(changedSinceOpen.has('display_name')
          ? [{ label: 'Nome de exibição', value: reviewValue('display_name', values.display_name) }] : []),
        ...(changedSinceOpen.has('photo_url')
          ? [{ label: 'Foto', value: values.photo_url ? 'Atualizada' : 'Removida' }] : []),
        ...(changedSinceOpen.has('phone')
          ? [{ label: 'Telefone', value: reviewValue('phone', values.phone ? formatPhoneBR(values.phone) : '') }] : []),
        ...(changedSinceOpen.has('course')
          ? [{ label: 'Curso', value: reviewValue('course', values.course) }] : []),
        ...(changedSinceOpen.has('skills')
          ? [{ label: 'Competências', value: reviewValue('skills', values.skills) }] : []),
        ...(member === null && values.auth_email
          ? [{ label: 'E-mail de login', value: values.auth_email }] : []),
      ],
    },
    {
      step: 1, title: 'Documentos',
      rows: [
        ...(changedSinceOpen.has('cpf')
          ? [{ label: 'CPF', value: values.cpf ? maskCpf(values.cpf) : 'Apagado' }] : []),
        ...(changedSinceOpen.has('rg') || changedSinceOpen.has('rg_issuer')
          || changedSinceOpen.has('rg_uf')
          ? [{ label: 'RG', value: values.rg ? 'Informado (mascarado)' : 'Apagado' }] : []),
        ...(changedSinceOpen.has('birth_date')
          ? [{
            label: 'Data de nascimento',
            value: values.birth_date
              ? `${fmtDate(values.birth_date)} (${ageLabel(values.birth_date) ?? 'idade não calculada'})`
              : 'Apagada',
          }] : []),
        ...(changedSinceOpen.has('contact_email')
          ? [{ label: 'E-mail de contato', value: reviewValue('contact_email', values.contact_email) }] : []),
        ...(changedSinceOpen.has('identity_model')
          ? [{
            label: 'Modelo de identidade',
            value: identityModel === 'novo'
              ? 'Novo (RG igual ao CPF)' : 'Antigo (RG separado)',
          }] : []),
      ],
    },
    {
      step: 2, title: 'Saúde',
      rows: HEALTH_FORM_FIELDS.some((f) => changedSinceOpen.has(f))
        ? [{
          label: 'Saúde',
          value: values.blood_type || values.allergy_status
            ? 'Atualizada (autodeclarada, acesso restrito)'
            : 'Apagada',
        }]
        : [],
    },
    {
      step: 3, title: 'Emergência',
      rows: EMERGENCY_FORM_FIELDS.some((f) => changedSinceOpen.has(f))
        ? [{
          label: 'Contato principal',
          value: values.emergency_name
            ? 'Atualizado (acesso restrito)'
            : 'Apagado',
        }]
        : [],
    },
    {
      step: 4, title: 'Equipe',
      rows: [
        ...(changedSinceOpen.has('roles')
          ? [{ label: 'Cargo', value: values.roles[0] ? ROLE_LABELS[values.roles[0]] : 'Sem cargo' }] : []),
        ...(changedSinceOpen.has('primary_nucleo_id')
          ? [{
            label: 'Núcleo de Gestão',
            value: gestaoNucleos.find(
              (n) => n.id === values.primary_nucleo_id)?.name
              || 'Sem núcleo',
          }] : []),
        ...(changedSinceOpen.has('subsystem_ids')
          || changedSinceOpen.has('primary_subsystem_id')
          ? [{
            label: 'Subsistemas',
            value: values.subsystem_ids.map((id) =>
              data.subsystems.find((s) => s.id === id)?.name)
              .filter(Boolean).join(', ') || 'Sem subsistema',
          }] : []),
        ...(changedSinceOpen.has('entry_date')
          || changedSinceOpen.has('entry_season_id')
          ? [{
            label: 'Ingresso',
            value: values.entry_date
              || data.seasons.find((s) => s.id === values.entry_season_id)?.name
              || 'Apagado',
          }] : []),
        ...(changedSinceOpen.has('situation')
          ? [{
            label: 'Situação',
            value: SITUATION_LABELS[values.situation as Member['status']]
              ?? values.situation,
          }] : []),
      ],
    },
  ].filter((block) => block.rows.length > 0);

  // Pendências da Revisão: validação de cada etapa editável, para
  // quem pulou etapa obrigatória ver tudo o que falta de uma vez.
  // validateStep só cobra categoria que a pessoa pode editar, e as
  // mensagens são genéricas, sem valor de campo sensível.
  const reviewPendencies = FORM_STEPS.slice(0, -1)
    .map((title, i) => ({
      step: i, title, errors: Object.values(validateStep(i)),
    }))
    .filter((block) => block.errors.length > 0);

  return (
    <Modal open onClose={requestClose} wide
      title={member
        ? (isSelf && !canManage ? 'Meu cadastro' : `Editar: ${displayName(member)}`)
        : 'Novo membro'}>
      <ol className="mb-3 flex flex-wrap gap-1.5" aria-label="Etapas do cadastro">
        {FORM_STEPS.map((label, i) => (
          <li key={label} className="max-w-full">
            <button type="button" onClick={() => chipClick(i)}
              disabled={saving}
              aria-current={i === step ? 'step' : undefined}
              className={`inline-flex min-h-10 max-w-full items-center rounded-full border px-3 py-2 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/60 dark:focus-visible:ring-calango disabled:opacity-60 ${i === step
                ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-black'
                : visited.has(i)
                  ? 'border-calango/60 text-yellow-800 dark:text-calango'
                  : 'border-neutral-300 text-neutral-600 dark:text-neutral-400 dark:border-carbon-700'}`}>
              {i + 1}. {label}
            </button>
          </li>
        ))}
      </ol>
      <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-700"
        role="progressbar" aria-valuenow={step + 1} aria-valuemin={1} aria-valuemax={6}
        aria-label={`Etapa ${step + 1} de 6: ${FORM_STEPS[step]}`}>
        <div className="h-full bg-calango transition-all"
          style={{ width: `${((step + 1) / FORM_STEPS.length) * 100}%` }} />
      </div>
      <div className="mb-4 flex min-h-5 flex-wrap items-center gap-x-3 text-xs">
        {memberId
          ? <span className="text-neutral-600 dark:text-neutral-400">
              {partialAdmin
                ? 'Ficha parcial de outra pessoa: salve com os dados que '
                  + 'você já tem, sem travar nos obrigatórios. Ela completa '
                  + 'depois o que faltar. Categoria que você não pode ler '
                  + 'abre vazia e só grava o campo que você preencher.'
                : 'Clique em qualquer etapa para navegar. Ao sair de uma '
                  + 'etapa editada, ela valida e salva. Campos com * são '
                  + 'obrigatórios.'}
            </span>
          : <span className="text-neutral-600 dark:text-neutral-400">
              Clique em qualquer etapa para navegar. Cadastro novo grava
              ao concluir. Campos com * são obrigatórios.
            </span>}
        {savedNote && (
          <span role="status" className="font-bold text-green-700 dark:text-green-400">
            {savedNote}
          </span>
        )}
      </div>

      {confirmDiscard && (
        <div role="alertdialog" aria-label="Descartar alterações"
          className="mb-4 rounded-xl border border-red-500/50 bg-red-50 px-4 py-3 text-sm dark:bg-red-950">
          <p className="font-bold">
            Descartar as alterações ainda não salvas?
            {memberId ? ' O que já foi salvo por etapa permanece.' : ''}
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" className={btnGhost}
              onClick={() => setConfirmDiscard(false)}>Continuar editando</button>
            <button type="button"
              className="rounded-lg bg-red-600 px-3 py-2 text-sm font-bold text-white"
              onClick={onClose}>Descartar</button>
          </div>
        </div>
      )}

      {saveError && (
        <p role="alert"
          className="mb-4 rounded-xl border border-red-500/50 bg-red-50 px-4 py-3 text-sm font-semibold dark:bg-red-950">
          {saveError}
        </p>
      )}

      <ScopeNotice
        className="mb-4"
        target={{
          area: 'membros',
          action: member ? 'editar' : 'criar',
          subsystemId: values.primary_subsystem_id
            || member?.primary_subsystem_id || null,
          targetSubsystemIds: values.subsystem_ids.length
            ? values.subsystem_ids
            : member?.subsystem_ids,
          targetPrimarySubsystemId: values.primary_subsystem_id
            || member?.primary_subsystem_id || null,
          ownerId: member?.id ?? null,
        }}
      />

      {step === 0 && (
        <div className="space-y-4">
          {canEditInstitutional ? (
            <div className="space-y-3">
              {blockTitle('Na equipe')}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nome completo *">
                  <input className={inputCls} value={values.full_name}
                    autoComplete={sensitiveAutoComplete('name')}
                    onChange={(e) => set('full_name', e.target.value)}
                    onBlur={() => blurField('full_name')} />
                  {fieldError('full_name')}
                </Field>
                <Field label="Nome de exibição">
                  <input className={inputCls} value={values.display_name}
                    autoComplete="off"
                    placeholder="Ex.: apelido usado na equipe"
                    onChange={(e) => set('display_name', e.target.value)} />
                  {hint('Aparece no diretório no lugar do nome completo.')}
                </Field>
                <Field label="Foto (URL ou arquivo)">
                  <div className="flex flex-wrap items-start gap-3">
                    {values.photo_url ? (
                      <span className="checkerboard flex h-24 w-24 shrink-0 items-end justify-center overflow-hidden rounded-xl border border-neutral-300 dark:border-carbon-700"
                        title="Prévia da foto">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={values.photo_url} alt="Prévia da foto de perfil"
                          className="h-full w-full object-contain object-bottom" />
                      </span>
                    ) : null}
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input className={`${inputCls} min-w-40 flex-1`} value={values.photo_url.startsWith('data:') ? '' : values.photo_url}
                          placeholder="https://…" autoComplete="off"
                          onChange={(e) => { setPhotoVariants(null); set('photo_url', e.target.value); }} />
                        <label className={`${btnGhost} whitespace-nowrap ${optimizingPhoto ? 'pointer-events-none opacity-60' : 'cursor-pointer'}`}>
                          {optimizingPhoto ? (photoStage || 'Otimizando…') : 'Arquivo'}
                          <input type="file" accept={PROFILE_PHOTO_ACCEPT} className="sr-only"
                            disabled={optimizingPhoto}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file) runPhoto(file);
                            }} />
                        </label>
                        {values.photo_url && (
                          <button type="button" className={`${btnGhost} whitespace-nowrap`}
                            disabled={optimizingPhoto}
                            onClick={() => { setPhotoVariants(null); set('photo_url', ''); }}>
                            Remover
                          </button>
                        )}
                      </div>
                      <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
                        <input type="checkbox" className="h-5 w-5 shrink-0"
                          checked={removePhotoBackground}
                          disabled={optimizingPhoto}
                          onChange={(e) => setRemovePhotoBackground(e.target.checked)} />
                        Remover o fundo da foto ao enviar
                      </label>
                      {removePhotoBackground && <MediaPipeWeightNotice />}
                      {photoVariants?.transparent && !photoVariants.sourceTransparent && (
                        <div className="flex flex-wrap gap-1" role="group"
                          aria-label="Versão da foto">
                          <button type="button"
                            aria-pressed={values.photo_url === photoVariants.transparent}
                            className={values.photo_url === photoVariants.transparent ? btnPrimary : btnGhost}
                            onClick={() => set('photo_url', photoVariants.transparent!)}>
                            Fundo transparente
                          </button>
                          <button type="button"
                            aria-pressed={values.photo_url === photoVariants.original}
                            className={values.photo_url === photoVariants.original ? btnPrimary : btnGhost}
                            onClick={() => set('photo_url', photoVariants.original)}>
                            Fundo original
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                      {photoBackgroundFailed && (
                        <div className="flex flex-wrap items-center gap-2"
                          role="alert">
                          <span className="text-sm font-semibold text-red-700 dark:text-red-300">
                            O fundo não saiu dessa foto.
                          </span>
                          <button type="button" className={btnPrimary}
                            disabled={optimizingPhoto}
                            onClick={() => {
                              const file = lastPhotoFileRef.current;
                              if (file) runPhoto(file);
                            }}>
                            Tentar remover de novo
                          </button>
                          <button type="button" className={btnGhost}
                            disabled={optimizingPhoto}
                            onClick={() => setPhotoBackgroundFailed(false)}>
                            Manter fundo original
                          </button>
                        </div>
                      )}
                      {values.photo_url && !photoVariants?.transparent
                        && removePhotoBackground && !photoBackgroundFailed && (
                        <button type="button" className={`${btnGhost} self-start`}
                          disabled={optimizingPhoto}
                          onClick={reprocessCurrentPhoto}>
                          Remover fundo da foto atual
                        </button>
                      )}
                  {hint(`Arquivo até ${PROFILE_PHOTO_MAX_INPUT_LABEL}, otimizado automaticamente. A prévia quadriculada mostra a transparência.`)}
                </Field>
              </div>
            </div>
          ) : lockedNote('Dados institucionais')}
          <div className="space-y-3">
            {blockTitle('Contato (opcional)')}
            {canEditCategory('dados_pessoais') ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Telefone de contato">
                  <input className={inputCls} type="tel" inputMode="tel"
                    value={values.phone} placeholder="(71) 90000-0000"
                    autoComplete={sensitiveAutoComplete('tel')}
                    onChange={(e) => set('phone', phoneInputMask(e.target.value))}
                    onBlur={() => blurField('phone')} />
                  {fieldError('phone')}
                  {hint('Não aparece no diretório.')}
                </Field>
              </div>
            ) : lockedNote('Telefone')}
          </div>
          {canEditInstitutional && (
            <div className="space-y-3">
              {blockTitle('Curso e competências')}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Field label={partialAdmin ? 'Curso' : 'Curso *'}>
                    <select className={inputCls}
                      value={(MEMBER_COURSES as readonly string[])
                        .includes(values.course) ? values.course : ''}
                      onChange={(e) => set('course', e.target.value)}
                      onBlur={() => blurField('course')}>
                      <option value="">Selecione o curso</option>
                      {MEMBER_COURSES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </Field>
                  {values.course
                    && !(MEMBER_COURSES as readonly string[])
                      .includes(values.course) && (
                    <p className="mt-1 rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-2.5 py-1.5 text-xs">
                      Curso atual fora da lista: “{values.course}”.
                      Selecione um dos cursos para continuar. Nada foi
                      apagado.
                    </p>
                  )}
                  {fieldError('course')}
                </div>
                <Field label="Competências (opcional)">
                  <input className={inputCls} value={values.skills} autoComplete="off"
                    placeholder="Soldagem, CAD, telemetria"
                    onChange={(e) => set('skills', e.target.value)} />
                  {hint('Separadas por vírgula.')}
                </Field>
                {member === null && (
                  <Field label="E-mail de login *">
                    <input className={inputCls} type="email" value={values.auth_email}
                      autoComplete="off" placeholder="login@exemplo.com"
                      onChange={(e) => set('auth_email', e.target.value)}
                      onBlur={() => blurField('auth_email')} />
                    {fieldError('auth_email')}
                    {hint('É o acesso ao Calangoverso.')}
                  </Field>
                )}
              </div>
              {member && values.auth_email && hint(
                `E-mail de login: ${values.auth_email} (não muda por aqui).`)}
            </div>
          )}
        </div>
      )}

      {step === 1 && (
        canEditCategory('dados_pessoais') ? (
          <div className="space-y-2.5">
            {blockTitle('Documentos')}
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-carbon-700">
              <input type="checkbox" className="mt-0.5"
                checked={identityModel === 'novo'}
                onChange={(e) => toggleIdentityModel(e.target.checked)} />
              <span>
                <span className="font-semibold">
                  Possuo o modelo novo de identidade digital (RG igual ao CPF)
                </span>
                <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                  {identityModel === 'novo'
                    ? 'RG espelha o CPF. Órgão vazio grava CIN; UF é a do estado emissor, como impressa.'
                    : 'Desmarcado: modelo antigo, RG e CPF separados.'}
                  {initial.identityNote}
                </span>
              </span>
            </label>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-6">
              <div className="col-span-2 sm:col-span-3">
                <Field label={partialAdmin ? 'CPF' : 'CPF *'}>
                  <input className={inputCls} inputMode="numeric" value={values.cpf}
                    placeholder="000.000.000-00" autoComplete="off"
                    onChange={(e) => setCpf(e.target.value)}
                    onBlur={() => blurField('cpf')} />
                </Field>
                {fieldError('cpf')}
              </div>
              <div className="col-span-2 sm:col-span-3">
                <Field label={partialAdmin ? (identityModel === 'novo' ? 'RG (igual ao CPF)' : 'RG') : (identityModel === 'novo' ? 'RG * (igual ao CPF)' : 'RG *')}>
                  <input className={inputCls} autoComplete="off"
                    value={identityModel === 'novo'
                      ? cpfInputMask(values.rg) : values.rg}
                    readOnly={identityModel === 'novo'}
                    aria-readonly={identityModel === 'novo'}
                    placeholder={identityModel === 'novo'
                      ? 'Repete o CPF' : undefined}
                    onChange={(e) => set('rg', e.target.value)}
                    onBlur={() => blurField('rg')} />
                </Field>
                {fieldError('rg')}
              </div>
              <div className="sm:col-span-2">
                <Field label={partialAdmin ? 'Órgão emissor' : 'Órgão emissor *'}>
                  <input className={inputCls} value={values.rg_issuer}
                    placeholder={identityModel === 'novo' ? 'CIN' : 'SSP'}
                    autoComplete="off"
                    onChange={(e) => set('rg_issuer', e.target.value)}
                    onBlur={() => blurField('rg_issuer')} />
                </Field>
                {fieldError('rg_issuer')}
              </div>
              <div>
                <Field label={partialAdmin ? 'UF' : 'UF *'}>
                  <input className={`${inputCls} uppercase`} maxLength={2}
                    value={values.rg_uf} placeholder="BA" autoComplete="off"
                    onChange={(e) => set('rg_uf', e.target.value.toUpperCase())}
                    onBlur={() => blurField('rg_uf')} />
                </Field>
                {fieldError('rg_uf')}
              </div>
              <div className="col-span-2 sm:col-span-3">
                <Field label={partialAdmin ? 'Data de nascimento' : 'Data de nascimento *'}>
                  <div className="flex items-center gap-2">
                    <input type="date" className={inputCls} value={values.birth_date}
                      max={new Date().toISOString().slice(0, 10)}
                      autoComplete={sensitiveAutoComplete('bday')}
                      onChange={(e) => set('birth_date', e.target.value)}
                      onBlur={() => blurField('birth_date')} />
                    {ageLabel(values.birth_date) && (
                      <span className="whitespace-nowrap text-sm font-bold text-yellow-800 dark:text-calango">
                        {ageLabel(values.birth_date)}
                      </span>
                    )}
                  </div>
                </Field>
                {fieldError('birth_date')}
              </div>
              <div className="col-span-2 sm:col-span-3">
                <Field label={partialAdmin ? 'E-mail de contato' : 'E-mail de contato *'}>
                  <input className={inputCls} type="email" value={values.contact_email}
                    placeholder="contato@exemplo.com"
                    autoComplete={sensitiveAutoComplete('email')}
                    onChange={(e) => set('contact_email', e.target.value)}
                    onBlur={() => blurField('contact_email')} />
                </Field>
                {fieldError('contact_email')}
              </div>
              <p className="col-span-2 self-end pb-1 text-xs text-neutral-600 sm:col-span-3 dark:text-neutral-400">
                CPF exibido mascarado ({maskCpf(values.cpf)}). Nascimento:
                a equipe vê só dia e mês. E-mail de contato é para avisos;
                o de login continua sendo o acesso.
              </p>
            </div>
          </div>
        ) : lockedNote('Documentos')
      )}

      {step === 2 && (
        canEditCategory('saude') ? (
          <div className="space-y-3">
            {blockTitle('Saúde')}
            <p className="rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2 text-sm">
              Uso emergencial em oficina, viagem e competição. Só você,
              Capitania e Orientador acessam. Autodeclarado.
            </p>
            {(values.blood_type === 'prefiro_nao_informar'
              || values.allergy_status === 'prefere_nao_informar') && (
              <p role="alert" className="rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2 text-sm">
                Resposta anterior: prefere não informar. Essa opção saiu;
                escolha uma das atuais para continuar. Nada foi apagado.
              </p>
            )}
            <fieldset>
              <legend className={labelCls}>Tipo sanguíneo{partialAdmin ? '' : ' *'}</legend>
              <div className="flex flex-wrap gap-1.5">
                {REQUIRED_BLOOD_TYPES.map((b) => (
                  <label key={b.value}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${values.blood_type === b.value ? 'border-calango bg-calango/15 font-bold' : 'border-neutral-300 dark:border-carbon-700'}`}>
                    <input type="radio" name="blood" className="sr-only"
                      checked={values.blood_type === b.value}
                      onChange={() => set('blood_type', b.value)}
                      onBlur={() => blurField('blood_type')} />
                    {b.label}
                  </label>
                ))}
              </div>
              {fieldError('blood_type')}
            </fieldset>
            <fieldset>
              <legend className={labelCls}>Alergias{partialAdmin ? '' : ' *'}</legend>
              <div className="grid gap-1.5 sm:grid-cols-3">
                {ALLERGY_OPTIONS.map((a) => (
                  <label key={a.value}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${values.allergy_status === a.value ? 'border-calango bg-calango/10 font-bold' : 'border-neutral-300 dark:border-carbon-700'}`}>
                    <input type="radio" name="allergy"
                      checked={values.allergy_status === a.value}
                      onChange={() => set('allergy_status', a.value)}
                      onBlur={() => blurField('allergy_status')} />
                    {a.label}
                  </label>
                ))}
              </div>
              {hint('Não sabe nunca é tratado como não possui.')}
              {fieldError('allergy_status')}
            </fieldset>
            {values.allergy_status === 'possui' && (
              <Field label={partialAdmin ? 'Quais alergias?' : 'Quais alergias? *'}>
                <textarea rows={2} className={inputCls}
                  value={values.allergy_description} autoComplete="off"
                  placeholder="Ex.: poeira, látex, medicamento…"
                  onChange={(e) => set('allergy_description', e.target.value)}
                  onBlur={() => blurField('allergy_description')} />
                {fieldError('allergy_description')}
              </Field>
            )}
          </div>
        ) : lockedNote('Saúde')
      )}

      {step === 3 && (
        canEditCategory('emergencia') ? (
          <div className="space-y-3">
            {blockTitle('Emergência (opcional)')}
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Contato principal para oficina, viagem e competição. Contatos
              adicionais ficam na aba Emergência do perfil. Apagar os campos
              e salvar remove o contato principal.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nome do contato">
                <input className={inputCls} value={values.emergency_name}
                  autoComplete="off"
                  onChange={(e) => set('emergency_name', e.target.value)} />
                {fieldError('emergency_name')}
              </Field>
              <Field label="Telefone do contato">
                <input className={inputCls} type="tel" inputMode="tel"
                  value={values.emergency_phone} placeholder="(71) 90000-0000"
                  autoComplete="off"
                  onChange={(e) => set('emergency_phone', phoneInputMask(e.target.value))}
                  onBlur={() => blurField('emergency_phone')} />
                {fieldError('emergency_phone')}
              </Field>
              <Field label="Vínculo">
                <input className={inputCls} value={values.emergency_relationship}
                  placeholder="Mãe, pai, responsável, cônjuge…" autoComplete="off"
                  onChange={(e) => set('emergency_relationship', e.target.value)}
                  onBlur={() => {
                    const parts = [values.emergency_name, values.emergency_phone,
                      values.emergency_relationship].filter((x) => x.trim());
                    setErrors((e) => ({
                      ...e,
                      emergency_name: parts.length > 0 && parts.length < 3
                        ? 'Preencha nome, telefone e vínculo (ou deixe tudo vazio).'
                        : '',
                    }));
                  }} />
              </Field>
            </div>
          </div>
        ) : lockedNote('Contato de emergência')
      )}

      {step === 4 && (
        canTeamStep ? (
          <div className="space-y-4">
            {member && !roleChangeRequestsAvailable
              && roleChangeRequestsNotice && (
              <p role="status" className="rounded-lg border border-amber-500/60 px-3 py-2 text-sm leading-relaxed">
                {roleChangeRequestsNotice}
              </p>
            )}
            {pendingRoleRequest && (
              <div className="rounded-lg border border-calango/60 px-3 py-2 text-sm leading-relaxed">
                <p>
                  <strong>Solicitação de cargo {roleChangeRequestStatusLabel(pendingRoleRequest.status).toLowerCase()}</strong>
                  {' · '}
                  {roleChangeSummary(
                    pendingRoleRequest.current_role_slugs,
                    pendingRoleRequest.requested_role_slugs).text}
                  {' '}Aguardando um administrador autorizar. O cargo
                  atual continua valendo até a decisão.
                </p>
                <p className="mt-1 text-neutral-600 dark:text-neutral-400">
                  Justificativa: {pendingRoleRequest.justification}
                </p>
                {pendingRoleRequest.requested_by === currentUser?.id && (
                  <button type="button"
                    className="mt-2 inline-flex min-h-10 items-center rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-bold dark:border-carbon-700"
                    onClick={() => void cancelRoleChangeRequest(
                      pendingRoleRequest.id)}>
                    Cancelar solicitação
                  </button>
                )}
              </div>
            )}
            {member && hasAccumulatedRoles(member.roles) && (
              <p role="status" className="rounded-lg border border-amber-500/60 px-3 py-2 text-sm leading-relaxed">
                Pendência: esta pessoa tem cargos acumulados no cadastro.
                Cada pessoa tem apenas um cargo. A tela mostra o maior
                cargo, {memberRoleSummary(member)}, e salvar esta etapa
                grava só esse cargo, salvo se outro for selecionado.
              </p>
            )}
            {member && gestaoNucleoPendency(
              member, data.subsystems, nucleoMembers) && (
              <p role="status" className="rounded-lg border border-amber-500/60 px-3 py-2 text-sm leading-relaxed">
                {gestaoNucleoPendency(member, data.subsystems, nucleoMembers)}
              </p>
            )}
            <fieldset>
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                Cargo *
              </legend>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cargo">
                {(Object.keys(ROLE_LABELS) as RoleSlug[])
                  .filter((role) => grantable.includes(role)
                    || values.roles.includes(role)
                    || (gerenteDoSubsistema
                      && ['lider_subsistema', 'membro', 'trainee'].includes(role)))
                  .map((role) => {
                    const checked = values.roles[0] === role;
                    const currentSingle = singleRoleOf(initialValues.roles);
                    const gerenteSwap = gerenteDoSubsistema
                      && ((role === 'lider_subsistema'
                        && (currentSingle === 'membro'
                          || currentSingle === 'trainee'))
                        || (currentSingle === 'lider_subsistema'
                          && (role === 'membro' || role === 'trainee')));
                    const locked = !actorIsAdmin && !canRequestCargo
                      && !gerenteSwap
                      && (!canGrantRole(currentUser?.roles ?? [], role)
                        || (isSelf && currentSingle !== role));
                    return (
                      <label key={role}
                        title={locked
                          ? (isSelf && currentSingle !== role
                            ? 'Você não pode trocar o próprio cargo. Peça a Capitania ou à Vice-capitania, ou solicite a mudança.'
                            : grantRefusalMessage(role))
                          : undefined}
                        className={`rounded-full border px-3 py-1.5 text-sm ${locked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${checked ? 'border-calango bg-calango/15 font-bold' : 'border-neutral-300 dark:border-carbon-700'}`}>
                        <input type="radio" name="cargo" className="sr-only"
                          checked={checked}
                          disabled={locked}
                          onChange={() => set('roles', [role])} />
                        {ROLE_LABELS[role]}{locked && checked ? ' (atual)' : ''}
                      </label>
                    );
                  })}
              </div>
              {fieldError('roles')}
              {hint(actorIsAdmin
                ? 'Um cargo só. Você é administrador: a mudança de cargo, inclusive a sua, é aplicada direto e fica registrada. As proteções de último Capitania, Vice, aprovador, gestor e selo continuam valendo.'
                : 'Um cargo só. Quem tem autoridade direta concede na hora: Capitania concede todos, Vice até Gerente, Gerente troca entre Líder e Membro ou Trainee no subsistema dele. Sem autoridade direta, inclusive no próprio cargo, a mudança vira solicitação e aguarda um administrador autorizar.')}
              {roleChangeMode() === 'solicitacao' && (
                <div className="mt-3">
                  <Field label="Justificativa da solicitação *">
                    <textarea className={inputCls} rows={3}
                      value={roleJustification}
                      placeholder="Explique o motivo da mudança de cargo."
                      onChange={(e) => {
                        setRoleJustification(e.target.value);
                        setErrors((err) => ({
                          ...err, role_justification: '',
                        }));
                      }} />
                  </Field>
                  {fieldError('role_justification')}
                  {hint('Ao salvar esta etapa, o pedido vai para a fila dos administradores. O cargo só muda depois da autorização.')}
                </div>
              )}
            </fieldset>
            {member && (
              <div className="space-y-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                  Função, selo e núcleo
                </p>
                <MemberIdentityPills member={member} />
                <div>
                  <PilotFunctionControl member={member} />
                </div>
                {nucleosOfMember(member, gestaoNucleos, nucleoMembers, data.subsystems).length > 0 ? (
                  <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                    Núcleo de Gestão:{' '}
                    {nucleosOfMember(member, gestaoNucleos, nucleoMembers, data.subsystems)
                      .map((row) => `${row.nucleo.name}${row.isLeader ? ' (liderança)' : ''}`)
                      .join(', ')}
                    . Vincular e nomear liderança fica em Administração ou
                    no painel de núcleos da Equipe.
                  </p>
                ) : (
                  <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                    Sem núcleo de Gestão vinculado. O vínculo fica em
                    Administração ou no painel de núcleos da Equipe.
                  </p>
                )}
                <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Selo de Administrador é concedido por outro administrador
                  em Administração, nunca nesta ficha e nunca para trainee.
                </p>
              </div>
            )}
            <fieldset disabled={!canEditTeamPatch && !canRequestCargo}>
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                Subsistemas
              </legend>
              <div className="flex flex-wrap gap-2">
                {data.subsystems.map((s) => {
                  const checked = values.subsystem_ids.includes(s.id);
                  return (
                    <label key={s.id}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${checked ? 'border-calango bg-calango/15 font-bold' : 'border-neutral-300 dark:border-carbon-700'}`}>
                      <input type="checkbox" className="sr-only" checked={checked}
                        onChange={() => {
                          const nextIds = toggleList(values.subsystem_ids, s.id);
                          set('subsystem_ids', nextIds);
                          if (nextIds.length === 1) {
                            set('primary_subsystem_id', nextIds[0]);
                          } else if (!nextIds.includes(values.primary_subsystem_id)) {
                            set('primary_subsystem_id', nextIds[0] ?? '');
                          }
                        }} />
                      {s.name}
                    </label>
                  );
                })}
              </div>
              {values.subsystem_ids.length === 1 && hint(
                `Principal: ${data.subsystems.find(
                  (x) => x.id === values.subsystem_ids[0])?.name ?? ''} (único selecionado).`)}
              {values.subsystem_ids.length > 1 && (
                <div className="mt-2 sm:max-w-xs">
                  <Field label="Principal">
                    <select className={inputCls} value={values.primary_subsystem_id}
                      onChange={(e) => set('primary_subsystem_id', e.target.value)}>
                      {data.subsystems.filter((x) => values.subsystem_ids.includes(x.id))
                        .map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                  </Field>
                  {fieldError('primary_subsystem_id')}
                </div>
              )}
            </fieldset>
            {(() => {
              const inGestao = data.subsystems.some((sub) =>
                (sub.slug === 'gestao' || sub.name === 'Gestão')
                && values.subsystem_ids.includes(sub.id));
              if (!inGestao) return null;
              const needsNucleo = needsGestaoNucleo(
                values.roles, values.subsystem_ids, data.subsystems);
              return (
                <div className="sm:max-w-md">
                  <Field label={needsNucleo
                    ? 'Núcleo de Gestão *'
                    : 'Núcleo de Gestão'}>
                    <select className={inputCls}
                      value={values.primary_nucleo_id ?? ''}
                      disabled={!canEditTeamPatch && !canRequestCargo}
                      onChange={(e) => set(
                        'primary_nucleo_id', e.target.value)}>
                      <option value="">
                        {needsNucleo
                          ? 'Selecione um dos seis núcleos'
                          : 'Sem núcleo'}
                      </option>
                      {gestaoNucleos
                        .filter((nucleo) => nucleo.is_active !== false)
                        .map((nucleo) => (
                          <option key={nucleo.id} value={nucleo.id}>
                            {nucleo.name}
                          </option>
                        ))}
                    </select>
                  </Field>
                  {fieldError('primary_nucleo_id')}
                  {hint(needsNucleo
                    ? 'Obrigatório para quem é de Gestão e não é Gerente, Capitania ou Vice-capitania. Um núcleo entre os seis.'
                    : 'Gerente, Capitania e Vice-capitania são isentos da exigência de núcleo. A seleção é opcional para este cargo.')}
                  {gestaoNucleos.length === 0 && (
                    <p role="status" className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
                      Os seis núcleos ainda não estão disponíveis neste
                      ambiente. Falta aplicar as migrations da hierarquia
                      e a 0038. Nada foi fingido.
                    </p>
                  )}
                </div>
              );
            })()}
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Field label="Situação">
                  <select className={inputCls} value={values.situation} disabled={!canEditTeamPatch}
                    onChange={(e) => set('situation', e.target.value)}>
                    <option value="ativo">Ativo</option>
                    {(!member || member.status === 'pendente') && (
                      <option value="pendente">Pendente</option>
                    )}
                    <option value="arquivado">Inativo</option>
                  </select>
                </Field>
                {hint({
                  ativo: 'Com acesso, cargo valendo.',
                  pendente: 'Aguardando aprovação, ainda sem perfil.',
                  arquivado: 'Sem acesso. Histórico preservado.',
                }[values.situation] ?? '')}
              </div>
              <div>
                <Field label="Data de ingresso">
                  <input type="date" className={inputCls} value={values.entry_date}
                    disabled={!canEditEntry}
                    onChange={(e) => {
                      set('entry_date', e.target.value);
                      const suggested = suggestedSeasonId(
                        e.target.value, sortSeasons(data.seasons));
                      if (suggested) set('entry_season_id', suggested);
                    }} />
                </Field>
                {hint('Sugere o ano ao lado.')}
              </div>
              <div>
                <span className={labelCls}>Ano de ingresso</span>
                <SeasonSelect
                  disabled={!canEditEntry}
                  value={values.entry_season_id}
                  onChange={(v) => set('entry_season_id', v)}
                  emptyLabel="Não informada"
                />
                {hint('Editável se foi em outra.')}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-sm">
            <p className="rounded-lg border border-neutral-300 px-3 py-2 dark:border-carbon-700">
              Cargo, subsistema, situação e ingresso são dados institucionais.
              Administrador edita cargo direto; quem tem autoridade direta
              concede na hora; sem autoridade direta, a mudança é
              solicitada e aguarda um administrador autorizar.
            </p>
            {member && (
              <p>
                Atual: {memberRoleSummary(member) || 'sem cargo'}
                {' · '}
                {member.subsystem_ids.map((id) =>
                  data.subsystems.find((s) => s.id === id)?.name).filter(Boolean).join(', ')
                  || 'sem subsistema'}
                {' · '}{SITUATION_LABELS[member.status]}
              </p>
            )}
          </div>
        )
      )}

      {step === 5 && (
        <div className="space-y-3 text-sm">
          <div className="flex items-center gap-3">
            <MemberAvatar size={52} member={{
              full_name: values.full_name || '?',
              display_name: values.display_name,
              photo_url: values.photo_url,
            } as Member} />
            <div>
              <p className="font-title text-[clamp(1.75rem,8vw,2.25rem)] leading-[1.02]">
                {values.display_name || values.full_name || 'Sem nome'}
              </p>
              <p className="text-neutral-600 dark:text-neutral-400">
                {values.roles[0] ? ROLE_LABELS[values.roles[0]] : 'Sem cargo'}
                {' · '}
                {data.subsystems.find((x) => x.id === (values.subsystem_ids.length === 1
                  ? values.subsystem_ids[0] : values.primary_subsystem_id))?.name
                  ?? 'Sem subsistema principal'}
              </p>
            </div>
          </div>
          <p className="text-neutral-600 dark:text-neutral-400">
            {member
              ? 'Só o que mudou em relação ao cadastro atual.'
              : 'Confira o que será cadastrado.'}
          </p>
          {reviewPendencies.length > 0 ? (
            <section aria-label="Pendências para concluir"
              className="rounded-lg border border-red-500/50 bg-red-50 px-3 py-2 dark:bg-red-950">
              <h3 className="font-bold">Pendências para concluir</h3>
              <p className="mt-0.5 text-xs">
                Estas etapas ainda têm campos obrigatórios ou inválidos.
                O salvamento final só conclui quando tudo estiver válido.
              </p>
              <ul className="mt-2 space-y-2">
                {reviewPendencies.map((block) => (
                  <li key={block.step}
                    className="flex flex-wrap items-start gap-x-3 gap-y-1">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">
                        {block.step + 1}. {block.title}
                      </p>
                      <ul className="list-inside list-disc text-xs">
                        {block.errors.map((error, idx) => (
                          <li key={`${idx}-${error}`}>{error}</li>
                        ))}
                      </ul>
                    </div>
                    <button type="button" disabled={saving}
                      className="inline-flex min-h-10 items-center rounded-lg px-2 text-xs font-bold text-yellow-800 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/60 dark:text-calango dark:focus-visible:ring-calango disabled:opacity-60"
                      onClick={() => goTo(block.step)}>
                      Ir para {block.title}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <p className="rounded-lg border border-neutral-300 px-3 py-2 text-xs font-semibold text-green-700 dark:border-carbon-700 dark:text-green-400">
              Sem pendências: todas as etapas editáveis estão válidas.
            </p>
          )}
          {reviewBlocks.length === 0 ? (
            <p className="rounded-lg border border-neutral-300 px-3 py-2 dark:border-carbon-700">
              Nenhuma alteração nesta sessão.
            </p>
          ) : reviewBlocks.map((block) => (
            <div key={block.step}
              className="rounded-lg border border-neutral-300 px-3 py-2 dark:border-carbon-700">
              <div className="mb-1 flex items-center justify-between gap-2">
                <h3 className="font-bold">{block.title}</h3>
                <button type="button" disabled={saving}
                  className="inline-flex min-h-10 items-center rounded-lg px-2 text-xs font-bold text-yellow-800 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/60 dark:text-calango dark:focus-visible:ring-calango disabled:opacity-60"
                  onClick={() => goTo(block.step)}>
                  Editar
                </button>
              </div>
              <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                {block.rows.map((row) => (
                  <div key={row.label}>
                    <dt className="font-bold">{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
          <p className="rounded-lg border border-neutral-300 px-3 py-2 text-xs text-neutral-600 dark:border-carbon-700 dark:text-neutral-300">
            <ShieldCheck size={14} className="mr-1 inline text-yellow-800 dark:text-calango" />
            Finalidade: gestão interna e segurança da equipe. Detalhes em
            Nossa equipe, Privacidade e retenção.
            {mode === 'demo'
              && ' Modo demonstração: nunca registre dado real sensível aqui.'}
          </p>
        </div>
      )}

      <div className="mt-6 flex flex-wrap justify-between gap-2">
        <button type="button" className={btnGhost} onClick={requestClose}>
          Cancelar
        </button>
        <div className="flex gap-2">
          {step > 0 && (
            <button type="button" className={btnGhost} disabled={saving}
              onClick={back}>Voltar</button>
          )}
          {step < FORM_STEPS.length - 1 ? (
            <button type="button" className={btnPrimary} disabled={saving}
              onClick={next}>
              {saving ? 'Salvando…' : 'Continuar'}
            </button>
          ) : (
            <button type="button" className={btnPrimary} disabled={saving}
              onClick={() => void save()}>
              {saving
                ? 'Salvando…'
                : member ? 'Salvar cadastro' : 'Cadastrar membro'}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Importação CSV completa (modelo, mapeamento, prévia, validação,
// duplicidade, confirmação, resultado). XLSX: pendente declarado — a
// biblioteca usual (xlsx/SheetJS) soma centenas de KB ao bundle; exporte a
// planilha como CSV. O arquivo NÃO é retido: é lido em memória e descartado.
// ---------------------------------------------------------------------------
