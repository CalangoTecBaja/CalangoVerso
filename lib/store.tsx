'use client';

// Fonte de dados única da interface: contexto e provider. Tabelas e
// constantes vivem em lib/store-tabelas.ts e a carga/normalização em
// lib/store-carga.ts (OR7); aqui fica o estado da sessão e as ações.
// - Modo demonstração (sem NEXT_PUBLIC_SUPABASE_URL/ANON_KEY): dados
//   [DEMO] em memória + localStorage, entrada por seleção de perfil
//   (NÃO é login real).
// - Modo Supabase: Auth real + leituras/escritas nas tabelas das
//   migrations. A autorização é decidida por RLS e pelas server
//   actions; a UI só reflete.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { canAccessCategory, canGrantRole, diffAssignment, friendlyMemberSaveError, isMissingGovernanceRpc, isMissingIdentityModelColumn, MISSING_0029_MESSAGE, MISSING_0032_MESSAGE, MISSING_0037_MESSAGE, sanitizeSelfMemberPatch, validateMemberArchive, validateRoleGovernance, withoutIdentityModel } from './members';
import { birthdayFromBirthDate } from './birthdays';
import { canApproveAiMemory } from './cali-guard';
import { fetchPagedRows, type CollectionLoadInfo, type CollectionLoadState } from './collection-load';
import { normalizeFinanceDashboard } from './financeiro';
import { validateSeasonInput, type SeasonInput } from './seasons';
import { canEditTrajectory, validateTrajectoryInput, type TrajectoryInput } from './trajetoria';
import { isMissingDeleteRpc, MISSING_0025_MESSAGE } from './inventory-delete';
import { canTransitionPurchase, isMissing0030Rpc, MISSING_0030_MESSAGE, newIdempotencyKey, type PurchaseStatus } from './integracao-operacional';
import { isLazyCollection, LAZY_COLLECTIONS } from './lazy-collections';
import { LoadGuard } from './load-guard';
import { authEventAction, ReturnRefreshGate, shouldRevalidateOnReturn } from './session-refresh';
import { exactlyOneAffected } from './escritas-seguras';
import {
  MISSING_HIDDEN_ACCOUNT, isMissingHiddenAccountRpc,
  validateHiddenChange,
} from './conta-oculta';
import { HIERARCHY_MIGRATION_NOTICE, canHierarquia as can, canManageNucleos, effectiveMemberPermissions as memberPermissions, grantRefusalMessage, isCommand, isGestaoSubsystem, isNucleoLeader, isPilot, isPrimarySubsystem, isSystemAdmin, primarySubsystemIdOf, normalizeRoleSlug, nucleoLeaderIdsOf, replacePrimaryNucleoLinks, roleLabel, singleNucleoLinks, singleRoleOf, validateGestaoNucleoSelection, validatePilotChange, validateSystemAdminChange, type GestaoNucleo, type NucleoMember } from './hierarquia';
import { isActiveSystemAdmin, roleChangeSummary, validateRoleChangeRequestInput, type RoleChangeRequest } from './cargo-solicitacoes';
import { EMPTY_SCOPE_FENCE, SCOPE_FENCE_MISSING_NOTICE, canToggleScopeFence, evaluateScope, scopeFenceErrorText, scopeFenceToggleRefusal, scopeRefusalText, type ScopeArea, type ScopeFenceMode, type ScopeFenceState, type ScopeTarget } from './escopo';
import { adoptRicIdeaPatch, canAdoptRicIdea, nextRicNumber, type RicImportRow } from './ric';
import { parseActionSteps, ricProjectName } from './cronogramas';
import { getSupabaseBrowserClient, IS_DEMO_MODE, SUPABASE_CONFIG_ERROR } from './supabase/client';
import { type Collection, type HubData, type InventoryMoveType, type Member, type MemberEmergencyContact, type MemberHealthData, type MemberPersonalData, type MemberHistoryEvent, type RicRole, type RoleSlug, type SensitiveAccessLog } from './types';
import {
  DEMO_KEY, EMPTY, EMPTY_HIERARCHY, EMPTY_ROLE_CHANGE_REQUESTS,
  LAZY_SENSITIVE_COLLECTIONS, MANAGER_ROLES, MISSING_0038_MESSAGE,
  MISSING_0048_MESSAGE, MISSING_0056_MESSAGE, MISSING_0059_MESSAGE,
  PREF_KEY, ROLE_CHANGE_REQUESTS_MISSING_NOTICE, SENSITIVE_VIEW_PERMISSION,
  TABLE_OF, columnsForTable, demoHierarchy, demoScopeFence,
  financeLeaderOf, isMissingNucleoRpc, rhLeaderOf,
  missingCompetitionMigrationMessage, uid,
  type CurrentUser, type HierarchyState, type PendingRegistration,
  type Rec, type RefreshScope, type RoleChangeRequestsState,
  type SensitiveCategoryInput, type SupabaseBrowserClient,
} from './store-tabelas';
import {
  SENSITIVE_COLLECTION_CATEGORY, buildMembersFromRows,
  demoHistoryEvents, fetchCollectionPaged, fetchDirectoryPaged,
  fetchHierarchyBundle, fetchLinksPaged, fetchRoleChangeRequestsState,
  fetchScopeFenceState, memberHistoryRecord,
  mirrorDependencyMembership, normalizeData, rpcGetMemberSensitive,
  sensitiveLogRecord, splitLoginEmail, stripUndefined, withDemoHistory,
  type HierarchyBundle,
} from './store-carga';

// Compatibilidade (OR7): tipos e mensagens continuam importáveis de
// lib/store; a definição vive em lib/store-tabelas.ts.
export {
  MISSING_0038_MESSAGE, MISSING_0039_MESSAGE, MISSING_0040_MESSAGE,
  MISSING_0042_MESSAGE, MISSING_0043_MESSAGE, MISSING_0044_MESSAGE,
  MISSING_0045_MESSAGE, MISSING_0046_MESSAGE, MISSING_0047_MESSAGE,
  MISSING_0048_MESSAGE, ROLE_CHANGE_REQUESTS_MISSING_NOTICE, uid,
  type CurrentUser, type PendingRegistration, type RefreshScope,
  type SensitiveCategoryInput,
} from './store-tabelas';

export type { CollectionLoadInfo, CollectionLoadState };

/** Espelho demo dos gatilhos da 0051: histórico de troca de plano e
 *  checklist herdado somando o novo sem apagar nem resetar o já
 *  herdado. No Supabase quem faz é o banco. */
function inheritPlanChecklist(
  next: HubData, sponsorIds: string[], planId: string | null,
): HubData {
  if (!planId || sponsorIds.length === 0) return next;
  const active = next.sponsorship_plan_counterparties
    .filter((c) => c.plan_id === planId && c.is_active !== false);
  const have = new Set(next.sponsor_plan_counterparties
    .map((item) => `${item.sponsor_id}:${item.plan_counterparty_id}`));
  const added = sponsorIds.flatMap((sponsorId) => active
    .filter((c) => !have.has(`${sponsorId}:${c.id}`))
    .map((c) => ({
      id: uid('sppc'), sponsor_id: sponsorId,
      plan_counterparty_id: c.id, title: c.title,
      status: 'pendente' as const,
      created_at: new Date().toISOString(),
    })));
  return added.length
    ? { ...next, sponsor_plan_counterparties:
        [...added, ...next.sponsor_plan_counterparties] }
    : next;
}

function withSponsorPlanChange(
  next: HubData, sponsorId: string,
  fromPlanId: string | null, toPlanId: string | null,
  actorId: string | null,
): HubData {
  const withHistory = {
    ...next,
    sponsor_plan_history: [{
      id: uid('spplanhist'), sponsor_id: sponsorId,
      from_plan_id: fromPlanId, to_plan_id: toPlanId,
      changed_by: actorId, created_at: new Date().toISOString(),
    }, ...next.sponsor_plan_history],
  };
  return inheritPlanChecklist(withHistory, [sponsorId], toPlanId);
}


/** Sensível de UMA pessoa, carregado sob demanda e guardado só no
 *  estado local de quem abriu. Campo ausente (undefined) é categoria
 *  não pedida ou sem permissão; null é categoria lida e sem cadastro. */
export interface MemberSensitiveData {
  memberId: string;
  personal?: MemberPersonalData | null;
  health?: MemberHealthData | null;
  emergency?: MemberEmergencyContact[];
  /** E-mail de login, só junto da categoria dados_pessoais auditada. */
  loginEmail?: string;
}

interface HubContextValue {
  mode: 'demo' | 'supabase';
  data: HubData;
  loading: boolean;
  loadError: string | null;
  currentUser: CurrentUser | null;
  /** Núcleos de Gestão e vínculos (gestao_nucleos + nucleo_members). */
  gestaoNucleos: GestaoNucleo[];
  nucleoMembers: NucleoMember[];
  /** Quem tem o selo técnico de Administrador (system_admins). */
  systemAdminIds: string[];
  /** false sem as migrations H1/H2 neste ambiente: selo, função e
   *  núcleos aparecem como indisponíveis, com aviso, sem fingir. */
  hierarchyAvailable: boolean;
  hierarchyNotice: string | null;
  /** Cerca de escopo H3: modo aviso ou trava dura, avisos para o
   *  comando conferir e degradação honesta sem a tabela da cerca. */
  scopeFence: ScopeFenceState;
  /** Troca o modo da cerca. Só Capitania com selo técnico, com a
   *  consequência confirmada na tela antes de chamar. */
  setScopeFenceMode: (mode: ScopeFenceMode) => Promise<boolean>;
  /** Solicitações de mudança de cargo (0037) visíveis para esta pessoa:
   *  as próprias, as sobre si e, para administrador, todas. */
  roleChangeRequests: RoleChangeRequest[];
  /** false sem a migration 0037 neste ambiente: a fila aparece como
   *  indisponível, com aviso, sem fingir lista vazia conferida. */
  roleChangeRequestsAvailable: boolean;
  roleChangeRequestsNotice: string | null;
  /** Não administrador sem autoridade direta solicita e aguarda um
   *  administrador autorizar. Não aplica cargo nenhum. */
  requestRoleChange: (
    memberId: string, roles: RoleSlug[], subsystemIds: string[] | null,
    primarySubsystemId: string | null, justification: string,
    nucleoId?: string | null,
  ) => Promise<boolean>;
  /** Só administrador ativo autoriza ou recusa, nunca a própria
   *  solicitação nem solicitação sobre si mesmo. */
  decideRoleChangeRequest: (
    requestId: string, approve: boolean, decisionNote?: string,
  ) => Promise<boolean>;
  cancelRoleChangeRequest: (requestId: string) => Promise<boolean>;
  /** Concede ou remove o selo técnico. Só quem já é administrador,
   *  nunca para si mesmo nem para trainee, último selo protegido. */
  setSystemAdmin: (memberId: string, grant: boolean) => Promise<boolean>;
  /** Concede ou remove a função Piloto. Só Capitania e Vice-capitania. */
  setPilotFunction: (memberId: string, grant: boolean) => Promise<boolean>;
  /** Oculta ou mostra a conta nas listas da equipe (0084). Só quem
   *  abre a Administração, Capitania, Vice-capitania ou selo técnico.
   *  A pessoa continua acessando normalmente, com cargo e dados. */
  setMemberHidden: (memberId: string, hidden: boolean) => Promise<boolean>;
  /** Vincula pessoa ao núcleo único dela, trocando o anterior, ou
   *  desvincula. Capitania, Vice ou Gerente de Gestão. */
  setNucleoMembership: (
    memberId: string, nucleoId: string,
    patch: { member: boolean; isPrimary?: boolean; isLeader?: boolean },
  ) => Promise<boolean>;
  /** Nomeia a liderança de um núcleo, trocando a anterior na mesma
   *  operação para o núcleo não ficar sem líder no meio. */
  setNucleoLeader: (nucleoId: string, memberId: string) => Promise<boolean>;
  /** Id autenticado no Supabase, mesmo sem perfil (cadastro aguardando
   *  aprovação: perfil só surge depois de aprovado na Administração). */
  authUserId: string | null;
  pendingRegistrations: PendingRegistration[];
  approveRegistration: (
    userId: string, roleSlug: RoleSlug, subsystemId?: string | null,
    nucleoId?: string | null,
  ) => Promise<boolean>;
  rejectRegistration: (userId: string) => Promise<boolean>;
  selectedSeasonId: string | null;
  selectedPrototypeId: string | null;
  setSelectedSeasonId: (id: string | null) => void;
  setSelectedPrototypeId: (id: string | null) => void;
  selectDemoProfile: (memberId: string) => void;
  signOut: () => Promise<void>;
  resetDemo: () => void;
  addRecord: <C extends Collection>(collection: C, record: Partial<HubData[C][number]> & Record<string, unknown>) => Promise<boolean>;
  /** Como addRecord, devolvendo o id gravado (CalangoGPT: conversa/mensagem/prévia
   *  precisam do id real nos dois modos; no Supabase o id vem do banco). */
  addRecordReturning: <C extends Collection>(collection: C, record: Partial<HubData[C][number]> & Record<string, unknown>) => Promise<string | null>;
  updateRecord: <C extends Collection>(collection: C, id: string, patch: Partial<HubData[C][number]>) => Promise<boolean>;
  removeRecord: (collection: Collection, id: string) => Promise<boolean>;
  inventoryMove: (itemId: string, type: InventoryMoveType, quantity: number, reason?: string) => Promise<{ ok: boolean; message: string }>;
  /** Exclui item + movimentações/reservas/recebimentos ligados (0025).
   *  Supabase: RPC transacional delete_inventory_item (inventory.manage
   *  conferida no servidor, auditoria gravada). Demo: espelho local,
   *  incluindo o estado do fluxo operacional em localStorage. */
  deleteInventoryItem: (itemId: string) => Promise<{ ok: boolean; message: string }>;
  /** Adoção vinculada ao membro (0058): nome e cargo vêm do perfil
   *  de quem chama; os parâmetros antigos são só compatibilidade. */
  adoptIdea: (ideaId: string, adopterName?: string, adopterRole?: RicRole) => Promise<boolean>;
  /** Importação conferida da planilha do RIC (0058), idempotente
   *  pelo número oficial. Só knowledge.manage, com prévia humana. */
  importRicIdeas: (rows: RicImportRow[]) => Promise<{
    created: number; updated: number; skipped: number;
  } | null>;
  /** Decisão da reunião registrada na ideia (0058). */
  recordRicDecision: (
    ideaId: string, decision: 'aprovada' | 'rejeitada' | 'ajustes',
    detail: string,
  ) => Promise<boolean>;
  /** Reserva de apresentação: evento no Calendário ligado à ideia. */
  scheduleRicPresentation: (
    ideaId: string, startsAt: string, endsAt?: string | null,
    location?: string | null,
  ) => Promise<boolean>;
  /** Feedback da reunião no histórico da ideia (0058). */
  addRicFeedback: (ideaId: string, detail: string) => Promise<boolean>;
  /** Projeto de execução da ideia aprovada (0060, C1): só com
   *  confirmação humana, passos viram tarefas rascunho sem prazo nem
   *  responsável inventados. Devolve o id do projeto. */
  createProjectFromIdea: (
    ideaId: string,
    options?: { prototypeId?: string | null; chain?: boolean },
  ) => Promise<string | null>;
  assignRoles: (
    memberId: string, roles: RoleSlug[], subsystemIds: string[],
    primarySubsystemId?: string | null, nucleoId?: string | null,
  ) => Promise<boolean>;
  /** Temporada oficial (T2/T3, 0052): cria ou edita pela RPC
   *  save_season, com a validação única de nome, ano e período.
   *  Atual é derivada do período, sem troca manual. Demo: espelho
   *  local com a mesma validação e permissão. */
  saveSeason: (input: SeasonInput & {
    id?: string | null; archived?: boolean;
  }) => Promise<string | null>;
  /** Fusão guiada de duplicadas (0052): move vínculos para a que
   *  fica e arquiva a outra, com contagens. Nada é excluído. */
  mergeSeasons: (keepId: string, mergeId: string) => Promise<boolean>;
  /** Trajetória na equipe (0056, Piloto na 0059): marco cadastrado
   *  pela própria pessoa, cargo e função de Piloto combináveis, com
   *  Capitania e Vice podendo corrigir. Escrita só pela RPC
   *  save_member_trajectory_entry, com auditoria. Demo: espelho
   *  local com a mesma validação e permissão. */
  saveTrajectoryEntry: (input: TrajectoryInput & {
    id?: string | null; member_id: string;
  }) => Promise<string | null>;
  deleteTrajectoryEntry: (id: string) => Promise<boolean>;
  /** Auditoria de acesso sensível (consulta/revelação/exportação/emergência):
   *  grava categoria/ação/finalidade, nunca o valor. Supabase: RPC
   *  log_sensitive_access (confere permissão no servidor); demo: log local.
   *  sensitiveExport distingue exportação com campo sensível (só
   *  Capitania ou ficha própria) da institucional (Capitania e Vice). */
  /** Ficha alheia parcial por administrador (0075): só campo
   *  editado, salva como estiver, sem leitura sensível nova.
   *  Supabase: RPC admin_save_member_record_partial, que confere o
   *  selo e audita autor e campos. Demo: espelho local. */
  saveMemberRecordPartial: (
    memberId: string, patch: Record<string, unknown>,
  ) => Promise<boolean>;
  logSensitiveAccess: (input: {
    targetMemberId?: string;
    category: SensitiveAccessLog['category'];
    action: SensitiveAccessLog['action'];
    purpose?: string;
    sensitiveExport?: boolean;
  }) => Promise<boolean>;
  /** Leitura sensível por alvo e categoria (0048), pela RPC auditada
   *  get_member_sensitive: log antes de revelar terceiro, finalidade
   *  obrigatória. O resultado NÃO entra no estado global: quem chamou
   *  guarda local e limpa ao fechar. Categoria sem permissão volta
   *  ausente (undefined), nunca vazia fingida. Null em falha ou se a
   *  conta trocou no meio da leitura. Demo: lê do seed fictício. */
  loadMemberSensitive: (
    targetMemberId: string,
    categories: readonly SensitiveCategoryInput[],
    opts?: { purpose?: string; action?: 'consulta' | 'modo_emergencia' },
  ) => Promise<MemberSensitiveData | null>;
  /** Exportação com campo sensível (0048): leitura em lote pela RPC
   *  auditada, só Capitania ou a própria ficha. O log de exportação é
   *  gravado na mesma transação; quem chama não loga antes. */
  loadMembersSensitiveForExport: (
    memberIds: readonly string[],
    categories: readonly SensitiveCategoryInput[],
    purpose: string,
  ) => Promise<Map<string, MemberSensitiveData> | null>;
  /** Logs de acesso sensível sob demanda, para estado local de quem
   *  abriu a auditoria. Sem alvo: exportações e consultas visíveis
   *  para quem tem members.view_access_logs (RLS decide). */
  loadSensitiveAccessLogs: (
    targetMemberId?: string,
  ) => Promise<SensitiveAccessLog[] | null>;
  /** Duplicidade da importação sem baixar e-mail nem CPF de ninguém
   *  (0048). Null quando a conferência no servidor está indisponível:
   *  quem chama declara e usa só o que já tem em memória. */
  checkImportDuplicates: (
    emails: readonly string[], cpfs: readonly string[],
  ) => Promise<{ emails: Set<string>; cpfs: Set<string> } | null>;
  toast: (message: string, kind?: 'ok' | 'erro') => void;
  refresh: () => Promise<void>;
  /** Recarga escopada após escrita pontual (OR4): relê só as
   *  coleções e fases pedidas, em paralelo, com a mesma geração,
   *  dono e estado parcial ou erro da carga inicial. Coleção que
   *  falha mantém as linhas atuais e declara erro, nunca vira
   *  vazia. Devolve false se algo falhou. Demo: estado local já é
   *  a fonte, devolve true sem rede. */
  refreshCollections: (
    scopes: readonly RefreshScope[],
  ) => Promise<boolean>;
  /** Coleções preguiçosas já carregadas nesta sessão (Fase 10): a casca
   *  do hub só renderiza o módulo quando as dele estão aqui — coleção
   *  ainda não buscada nunca aparece como "nenhum registro". Demo: o
   *  seed inteiro já está em memória, todas constam como carregadas. */
  loadedCollections: readonly Collection[];
  /** Busca sob demanda as coleções preguiçosas pedidas (lib/
   *  lazy-collections.ts), uma vez por sessão/usuário; chamadas
   *  simultâneas dividem a mesma busca. Erro de leitura é visível
   *  (banner loadError) e NÃO marca como carregada — a próxima
   *  entrada tenta de novo. Devolve false se algo falhou. */
  ensureCollections: (collections: readonly Collection[]) => Promise<boolean>;
  /** Sinal honesto por coleção (carga inicial e preguiçosas), para
   *  ninguém afirmar "nada pendente" sobre coleção não lida ou com erro
   *  de leitura (vazio honesto do mascote). Quem consome só deve olhar
   *  as coleções cuja permissão a pessoa tem: tabela restrita pode
   *  voltar 'erro' por RLS para quem não pode abri-la, e isso não é
   *  pendência nem falha para essa pessoa. Demo: tudo 'carregada',
   *  o seed inteiro está em memória. Sensíveis de terceiro seguem fora:
   *  carga própria por alvo (loadMemberSensitive), sem sinal aqui. */
  collectionLoadState: Readonly<Partial<Record<Collection, CollectionLoadState>>>;
  /** Contagem por coleção (OR3): linhas em memória e total visível,
   *  para indicador e relatório declararem parcial com número em
   *  vez de apresentar subconjunto como total. */
  collectionLoadInfo: Readonly<Partial<Record<Collection, CollectionLoadInfo>>>;
}

const HubContext = createContext<HubContextValue | null>(null);

export function useHub(): HubContextValue {
  const ctx = useContext(HubContext);
  if (!ctx) throw new Error('useHub fora do HubProvider');
  return ctx;
}

/** Garante os campos do cronograma (0006) mesmo vindos de banco/demo antigo:
 *  depends_on_ids/is_milestone sempre presentes, cor do subsistema pelo slug. */

export function HubProvider({ children }: { children: ReactNode }) {
  const mode = IS_DEMO_MODE ? 'demo' : 'supabase';
  const [data, setData] = useState<HubData>(EMPTY);
  const [loading, setLoading] = useState(!SUPABASE_CONFIG_ERROR);
  const [loadError, setLoadError] = useState<string | null>(SUPABASE_CONFIG_ERROR);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [pendingRegistrations, setPendingRegistrations] = useState<PendingRegistration[]>([]);
  const [selectedSeasonId, setSelectedSeasonId] = useState<string | null>(null);
  const [selectedPrototypeId, setSelectedPrototypeId] = useState<string | null>(null);
  const pendingPrefsRef = useRef<{
    userId: string; seasonId: string | null; prototypeId: string | null;
  } | null>(null);
  const [toasts, setToasts] = useState<{ id: number; message: string; kind: 'ok' | 'erro' }[]>([]);
  // Hierarquia H1+H2: selo técnico, núcleos de Gestão e vínculos vivem
  // fora de HubData (tabelas próprias), com degradação declarada sem
  // as migrations novas.
  const [hierarchy, setHierarchy] = useState<HierarchyState>(EMPTY_HIERARCHY);
  const hierarchyRef = useRef(hierarchy);
  hierarchyRef.current = hierarchy;
  const [scopeFence, setScopeFence] = useState<ScopeFenceState>(EMPTY_SCOPE_FENCE);
  const scopeFenceRef = useRef(scopeFence);
  scopeFenceRef.current = scopeFence;
  const [roleChangeRequestsState, setRoleChangeRequestsState] =
    useState<RoleChangeRequestsState>(EMPTY_ROLE_CHANGE_REQUESTS);
  const roleChangeRequestsRef = useRef(roleChangeRequestsState);
  roleChangeRequestsRef.current = roleChangeRequestsState;
  const dataRef = useRef(data);
  dataRef.current = data;
  const userRef = useRef(currentUserId);
  userRef.current = currentUserId;
  // Fase 10: coleções preguiçosas já buscadas (por usuário — troca de
  // conta limpa, dado de um login nunca vaza para o próximo) e buscas
  // em voo para deduplicar chamadas simultâneas da casca do hub.
  const [loadedCollections, setLoadedCollections] = useState<readonly Collection[]>(
    () => (mode === 'demo' ? LAZY_COLLECTIONS : []));
  const loadedLazyRef = useRef<Set<Collection>>(
    new Set(mode === 'demo' ? LAZY_COLLECTIONS : []));
  const lazyInFlightRef = useRef(new Map<Collection, Promise<boolean>>());
  const [collectionLoadState, setCollectionLoadState] = useState<
    Readonly<Partial<Record<Collection, CollectionLoadState>>>
  >(() => (mode === 'demo'
    ? Object.fromEntries(
      (Object.keys(EMPTY) as Collection[]).map((c) => [c, 'carregada' as const]),
    )
    : {}));
  const [collectionLoadInfo, setCollectionLoadInfo] = useState<
    Readonly<Partial<Record<Collection, CollectionLoadInfo>>>
  >({});
  const markCollectionState = useCallback((
    entries: Partial<Record<Collection, CollectionLoadState>>,
    infos?: Partial<Record<Collection, CollectionLoadInfo>>,
  ) => {
    setCollectionLoadState((prev) => {
      const changed = (Object.entries(entries) as [Collection, CollectionLoadState][])
        .some(([collection, state]) => prev[collection] !== state);
      return changed ? { ...prev, ...entries } : prev;
    });
    if (infos) {
      setCollectionLoadInfo((prev) => ({ ...prev, ...infos }));
    }
  }, []);
  const markLazyLoaded = useCallback((collections: readonly Collection[]) => {
    let changed = false;
    for (const c of collections) {
      if (!loadedLazyRef.current.has(c)) {
        loadedLazyRef.current.add(c);
        changed = true;
      }
    }
    if (changed) setLoadedCollections([...loadedLazyRef.current]);
  }, []);
  const clearLazyLoaded = useCallback(() => {
    loadedLazyRef.current = new Set();
    lazyInFlightRef.current.clear();
    setLoadedCollections([]);
    // Sinal de leitura é da sessão de quem leu: troca de conta ou saída
    // apaga, para o próximo login não herdar "carregada" de outro.
    setCollectionLoadState({});
    setCollectionLoadInfo({});
  }, []);
  // Geração e dono da carga (OR1): loadGuard decide qual loadSupabase
  // pode aplicar resultado; sessionGuard vence qualquer leitura em voo
  // quando a conta troca ou a pessoa sai. Resposta vencida é
  // descartada sem tocar estado, erro ou loading.
  const loadGuardRef = useRef(new LoadGuard());
  const sessionGuardRef = useRef(new LoadGuard());
  // Conta cuja carga completa já foi aplicada e quando: renovação
  // de token e retorno rápido à aba não recarregam nada; retorno
  // com dado velho revalida em silêncio, sem tela de carregamento
  // desmontando rolagem, modal e formulário (lib/session-refresh).
  const loadedOwnerRef = useRef<string | null>(null);
  const lastLoadedAtRef = useRef<number | null>(null);
  const returnRefreshGateRef = useRef(new ReturnRefreshGate());
  /** Limpeza síncrona de tudo que é da sessão anterior: dado sensível
   *  próprio, diretório, fila de aprovação, hierarquia, cerca e
   *  solicitações saem da memória antes de qualquer leitura nova. */
  const clearSessionState = useCallback(() => {
    sessionGuardRef.current.invalidate();
    loadedOwnerRef.current = null;
    lastLoadedAtRef.current = null;
    returnRefreshGateRef.current.clear();
    dataRef.current = EMPTY;
    setData(EMPTY);
    setPendingRegistrations([]);
    setSelectedSeasonId(null);
    setSelectedPrototypeId(null);
    setCurrentUserId(null);
    userRef.current = null;
    clearLazyLoaded();
    hierarchyRef.current = EMPTY_HIERARCHY;
    setHierarchy(EMPTY_HIERARCHY);
    scopeFenceRef.current = EMPTY_SCOPE_FENCE;
    setScopeFence(EMPTY_SCOPE_FENCE);
    roleChangeRequestsRef.current = EMPTY_ROLE_CHANGE_REQUESTS;
    setRoleChangeRequestsState(EMPTY_ROLE_CHANGE_REQUESTS);
  }, [clearLazyLoaded]);

  const toast = useCallback((message: string, kind: 'ok' | 'erro' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const persistDemo = useCallback((
    next: HubData, userId: string | null, nextHierarchy?: HierarchyState,
    nextFence?: ScopeFenceState,
    nextRoleChangeRequests?: RoleChangeRequestsState,
  ) => {
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify({
        data: next, userId,
        hierarchy: nextHierarchy ?? hierarchyRef.current,
        scopeFence: nextFence ?? scopeFenceRef.current,
        roleChangeRequests:
          nextRoleChangeRequests ?? roleChangeRequestsRef.current,
      }));
    } catch { /* armazenamento cheio/indisponível: segue em memória */ }
  }, []);

  const applyScopeFence = useCallback((next: ScopeFenceState) => {
    scopeFenceRef.current = next;
    setScopeFence(next);
    if (mode === 'demo') {
      persistDemo(dataRef.current, userRef.current, undefined, next);
    }
  }, [mode, persistDemo]);

  const applyRoleChangeRequests = useCallback((
    next: RoleChangeRequestsState,
  ) => {
    roleChangeRequestsRef.current = next;
    setRoleChangeRequestsState(next);
    if (mode === 'demo') {
      persistDemo(
        dataRef.current, userRef.current, undefined, undefined, next);
    }
  }, [mode, persistDemo]);

  const applyHierarchy = useCallback((next: HierarchyState) => {
    const normalized = {
      ...next, nucleoMembers: singleNucleoLinks(next.nucleoMembers),
    };
    hierarchyRef.current = normalized;
    setHierarchy(normalized);
    if (mode === 'demo') {
      persistDemo(dataRef.current, userRef.current, normalized);
    }
  }, [mode, persistDemo]);

  const applyData = useCallback((next: HubData, userId?: string | null) => {
    // Espelho síncrono: escritas em sequência no mesmo salvamento
    // (situação + cargos, importação) leem o estado já atualizado,
    // sem esperar o próximo render.
    dataRef.current = next;
    setData(next);
    if (mode === 'demo') persistDemo(next, userId === undefined ? userRef.current : userId);
  }, [mode, persistDemo]);

  // ---- carga inicial -------------------------------------------------------
  const loadSupabase = useCallback(async (
    options?: { silent?: boolean },
  ) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      // Produção sem env: indisponibilidade explícita (nunca demo).
      if (SUPABASE_CONFIG_ERROR) {
        setLoadError(SUPABASE_CONFIG_ERROR);
        setLoading(false);
      }
      return;
    }
    // Geração e dono (OR1): esta carga só aplica resultado enquanto
    // for a mais recente e da mesma conta. Resposta vencida, inclusive
    // depois de troca de conta, é descartada sem tocar estado.
    const token = loadGuardRef.current.begin(null);
    const stale = () => !loadGuardRef.current.isCurrent(token);
    // Tela de carregamento só na primeira carga (ou troca de conta,
    // abaixo): recarga com sessão já na tela, manual ou silenciosa,
    // mantém a interface montada e o estado da pessoa intacto.
    if (!options?.silent && loadedOwnerRef.current === null) {
      setLoading(true);
    }
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (stale()) return;
      const uidAuth = auth.user?.id ?? null;
      const authEmail = auth.user?.email ?? '';
      if (!uidAuth) {
        loadGuardRef.current.invalidate();
        clearSessionState();
        setLoading(false);
        return;
      }
      const previousOwner = sessionGuardRef.current.currentOwner
        ?? userRef.current;
      if (previousOwner && previousOwner !== uidAuth) {
        // Troca de conta no mesmo aparelho: limpeza síncrona de tudo
        // que era da sessão anterior, antes de qualquer leitura nova.
        clearSessionState();
        setLoading(true);
      }
      if (sessionGuardRef.current.currentOwner !== uidAuth) {
        sessionGuardRef.current.begin(uidAuth);
      }
      if (!loadGuardRef.current.claimOwner(token, uidAuth)) return;
      setCurrentUserId(uidAuth);
      userRef.current = uidAuth;
      // Recarga completa relê também as preguiçosas JÁ carregadas,
      // nunca apaga coleção que a tela está mostrando. Na carga
      // inicial o conjunto é vazio e só entra o essencial.
      const lazyToRefetch = new Set(loadedLazyRef.current);
      const initialCollections = (
        Object.entries(TABLE_OF) as [Collection, string][]
      ).filter(([collection]) =>
        !LAZY_SENSITIVE_COLLECTIONS.includes(collection)
        && (!isLazyCollection(collection)
          || lazyToRefetch.has(collection)));

      // Fases em paralelo (OR4): nenhuma fase depende do resultado
      // de outra para BUSCAR; a montagem de membros e a aplicação
      // de estado esperam todas e conferem geração e dono uma vez.
      // Estado parcial e erro por coleção seguem os da OR3.
      const [
        pending, profilesResult, userRolesResult, subMembersResult,
        hierarchyBundle, fenceState, roleRequestsState,
        collectionResults, financeResult, sensitiveResults,
      ] = await Promise.all([
        fetchCollectionPaged(
          supabase, 'pending_registrations',
          'id, full_name, email, created_at'),
        fetchDirectoryPaged(supabase),
        fetchLinksPaged(
          supabase, 'user_roles', 'user_id, roles(slug)', ['user_id']),
        fetchLinksPaged(
          supabase, 'subsystem_members',
          'user_id, subsystem_id, is_primary',
          ['user_id', 'subsystem_id']),
        fetchHierarchyBundle(supabase),
        fetchScopeFenceState(supabase),
        fetchRoleChangeRequestsState(supabase),
        Promise.all(initialCollections.map(
          async ([collection, table]) => ({
            collection,
            result: await fetchCollectionPaged(
              supabase, table, columnsForTable(table)),
          }))),
        (async () => {
          const year = new Date().getFullYear();
          const { data: dashboardRow, error: dashboardError } =
            await supabase.rpc('finance_dashboard', { p_year: year });
          return { year, dashboardRow, dashboardError };
        })(),
        Promise.all(
          ([
            ['dados_pessoais', 'member_personal_data'],
            ['saude', 'member_health_data'],
            ['emergencia', 'member_emergency_contacts'],
          ] as [SensitiveCategoryInput, Collection][]).map(
            async ([category, collection]) => ({
              category, collection,
              result: await rpcGetMemberSensitive(
                supabase, uidAuth, category, null, 'consulta'),
            }))),
      ]);
      if (stale()) return;

      const loadErrors: string[] = [];
      if (pending.error) {
        loadErrors.push(
          `Fila de cadastros pendentes: ${pending.error.message}`);
      } else if (pending.info.state === 'parcial') {
        loadErrors.push(
          `Fila de cadastros pendentes parcial: mostrando ${pending.info.loaded}`
          + `${pending.info.total ? ` de ${pending.info.total}` : ''}.`);
      }

      const next: HubData = { ...EMPTY };
      const loadState: Partial<Record<Collection, CollectionLoadState>> = {};
      const loadInfo: Partial<Record<Collection, CollectionLoadInfo>> = {};
      loadState.members = profilesResult.error || userRolesResult.error
        || subMembersResult.error
        ? 'erro'
        : profilesResult.info.state === 'parcial'
          || userRolesResult.info.state === 'parcial'
          || subMembersResult.info.state === 'parcial'
          ? 'parcial' : 'carregada';
      loadInfo.members = {
        state: loadState.members,
        loaded: profilesResult.rows.length,
        total: profilesResult.info.total,
      };
      applyHierarchy(hierarchyBundle.hierarchy);
      applyScopeFence(fenceState);
      applyRoleChangeRequests(roleRequestsState);
      next.members = buildMembersFromRows({
        profiles: profilesResult.rows,
        userRoles: userRolesResult.rows,
        subMembers: subMembersResult.rows,
        hierarchy: hierarchyBundle.hierarchy,
        nucleoRows: hierarchyBundle.nucleoRows,
        subsystems: (collectionResults.find(
          (row) => row.collection === 'subsystems')?.result.rows
          ?? []) as never,
        uid: uidAuth,
        authEmail,
      });
      // Fila de aprovação é do comando: sem members.approve ela nem
      // fica em memória nesta sessão.
      const actor = next.members.find((m) => m.id === uidAuth) ?? null;
      setPendingRegistrations(can(actor, 'members.approve')
        ? pending.rows as unknown as PendingRegistration[]
        : []);

      for (const { collection, result } of collectionResults) {
        loadState[collection] = result.info.state;
        loadInfo[collection] = result.info;
        if (!result.error) {
          (next[collection] as unknown[]) = result.rows as unknown[];
        }
        // Erro de permissão numa tabela restrita é coleção vazia na
        // UI, não falha geral; o sinal 'erro' fica registrado e quem
        // consome só olha as coleções cuja permissão a pessoa tem.
      }
      // Fonte financeira única (OR3): agregado da RPC na carga para
      // Financeiro, Início, Relatórios e CalangoGPT lerem o mesmo
      // número. Erro vira indisponível declarado, nunca zero.
      if (financeResult.dashboardError) {
        next.finance_dashboard = null;
        next.finance_dashboard_error =
          'Resumo financeiro indisponível agora. '
          + 'Nenhum valor foi estimado.';
      } else {
        next.finance_dashboard = normalizeFinanceDashboard(
          financeResult.dashboardRow, financeResult.year);
        next.finance_dashboard_error = next.finance_dashboard
          ? null
          : 'Resumo financeiro indisponível agora. '
            + 'Nenhum valor foi estimado.';
      }
      // Sensível inicial: só a própria linha de cada categoria, pela
      // RPC auditada. Terceiro nunca entra aqui.
      for (const { category, collection, result } of sensitiveResults) {
        const { data: row, error } = result;
        loadState[collection] = error ? 'erro' : 'carregada';
        loadInfo[collection] = {
          state: loadState[collection],
          loaded: error ? 0 : 1,
          total: error ? null : 1,
        };
        if (error) {
          loadErrors.push(`Seus dados (${category}): ${error.message}`);
        } else if (category === 'emergencia') {
          (next[collection] as unknown[]) =
            Array.isArray(row) ? row : [];
        } else {
          const { row: clean } = splitLoginEmail(row);
          (next[collection] as unknown[]) = clean ? [clean] : [];
        }
      }
      // Preguiçosa buscada enquanto esta recarga corria não pode ser
      // apagada pelo retrato mais antigo.
      for (const collection of loadedLazyRef.current) {
        if (!lazyToRefetch.has(collection)) {
          (next[collection] as unknown[]) =
            dataRef.current[collection] as unknown[];
        }
      }
      if (stale()) return;
      dataRef.current = normalizeData(next);
      setData(dataRef.current);
      loadedOwnerRef.current = uidAuth;
      lastLoadedAtRef.current = Date.now();
      markCollectionState(loadState, loadInfo);
      setLoadError(loadErrors.length ? loadErrors.join(' | ') : null);
    } catch (err) {
      if (!stale()) {
        setLoadError(err instanceof Error
          ? err.message
          : 'Falha ao carregar dados do Supabase.');
      }
    } finally {
      if (!stale()) setLoading(false);
    }
  }, [clearSessionState, markCollectionState, applyHierarchy,
    applyScopeFence, applyRoleChangeRequests]);


  // ---- carga sob demanda por módulo (Fase 10) ------------------------------
  // A casca do hub pede as coleções da aba antes de renderizar o módulo.
  // Mesma paginação da carga inicial (OR3) e mesma RLS: quem não pode
  // ler recebe zero linhas do banco, nunca dado de terceiro. Erro de
  // leitura (grant/tabela/rede) é visível e não marca carregada;
  // parcial marca carregada com estado parcial declarado.
  const ensureCollections = useCallback<HubContextValue['ensureCollections']>(
    async (collections) => {
      const wanted = collections.filter((c) => isLazyCollection(c));
      if (mode === 'demo' || wanted.length === 0) return true;
      const supabase = getSupabaseBrowserClient();
      if (!supabase || !userRef.current) return false;
      const owner = userRef.current;
      const sessionToken = sessionGuardRef.current.tokenFor(owner);
      const sessionStale = () =>
        !sessionGuardRef.current.isCurrent(sessionToken)
        || userRef.current !== owner;
      const jobs = wanted.map((collection) => {
        if (loadedLazyRef.current.has(collection)) return Promise.resolve(true);
        const inFlight = lazyInFlightRef.current.get(collection);
        if (inFlight) return inFlight;
        const job = (async (): Promise<boolean> => {
          try {
            const { rows, info, error } = await fetchCollectionPaged(
              supabase, TABLE_OF[collection]!,
              columnsForTable(TABLE_OF[collection]!));
            if (sessionStale()) return false;
            if (error) {
              // Só o banner (loadError): toast duplicaria o mesmo erro.
              setLoadError(`Erro ao carregar ${collection}: ${error.message}`);
              markCollectionState(
                { [collection]: 'erro' }, { [collection]: info });
              return false;
            }
            applyData(normalizeData({
              ...dataRef.current,
              [collection]: rows as unknown[],
            } as HubData));
            markLazyLoaded([collection]);
            markCollectionState(
              { [collection]: info.state }, { [collection]: info });
            return true;
          } catch (err) {
            if (!sessionStale()) {
              setLoadError(`Erro ao carregar ${collection}: ${err instanceof Error ? err.message : 'Falha de leitura'}`);
              markCollectionState({ [collection]: 'erro' }, {
                [collection]: { state: 'erro', loaded: 0, total: null },
              });
            }
            return false;
          }
        })().finally(() => {
          // Uma promessa da conta anterior não pode desalojar a
          // leitura da conta atual (evita refetch e aplicação duplicada).
          if (lazyInFlightRef.current.get(collection) === job) {
            lazyInFlightRef.current.delete(collection);
          }
        });
        lazyInFlightRef.current.set(collection, job);
        return job;
      });
      const results = await Promise.all(jobs);
      return results.every(Boolean);
    }, [mode, applyData, markLazyLoaded, markCollectionState]);

  // ---- recarga escopada após escrita (OR4) ---------------------------------
  // Escrita pontual relê só o que tocou, em paralelo, em vez das
  // cerca de 48 requisições da recarga completa. Mesma proteção da
  // carga inicial: dono da sessão conferido antes de aplicar, estado
  // parcial e erro por coleção declarados, coleção que falha mantém
  // as linhas atuais em vez de virar vazia.
  const refreshCollections = useCallback<
    HubContextValue['refreshCollections']
  >(async (scopes) => {
    const wanted = [...new Set(scopes)];
    if (mode === 'demo' || wanted.length === 0) return true;
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !userRef.current) return false;
    const owner = userRef.current;
    const sessionToken = sessionGuardRef.current.tokenFor(owner);
    const sessionStale = () =>
      !sessionGuardRef.current.isCurrent(sessionToken)
      || userRef.current !== owner;

    const patch: Partial<HubData> = {};
    const loadState: Partial<Record<Collection, CollectionLoadState>> = {};
    const loadInfo: Partial<Record<Collection, CollectionLoadInfo>> = {};
    const errors: string[] = [];
    let hierarchyBundle: HierarchyBundle | null = null;
    let fenceState: ScopeFenceState | null = null;
    let roleRequestsState: RoleChangeRequestsState | null = null;
    let pendingRows: PendingRegistration[] | null = null;

    // Hierarquia buscada uma vez; membros pedidos junto esperam ela
    // para nascer com selo e núcleos novos, sem serializar o resto.
    const hierarchyPromise = wanted.includes('hierarchy')
      ? fetchHierarchyBundle(supabase).then((bundle) => {
        hierarchyBundle = bundle;
        return bundle;
      })
      : null;
    const jobs: Promise<void>[] = hierarchyPromise
      ? [hierarchyPromise.then(() => undefined)] : [];
    for (const scope of wanted) {
      if (scope === 'hierarchy') {
        continue;
      } else if (scope === 'scope_fence') {
        jobs.push((async () => {
          fenceState = await fetchScopeFenceState(supabase);
        })());
      } else if (scope === 'role_change_requests') {
        jobs.push((async () => {
          roleRequestsState =
            await fetchRoleChangeRequestsState(supabase);
        })());
      } else if (scope === 'pending_registrations') {
        jobs.push((async () => {
          const pending = await fetchCollectionPaged(
            supabase, 'pending_registrations',
            'id, full_name, email, created_at');
          if (pending.error) {
            errors.push(
              `Fila de cadastros pendentes: ${pending.error.message}`);
          } else {
            pendingRows =
              pending.rows as unknown as PendingRegistration[];
            if (pending.info.state === 'parcial') {
              errors.push(
                'Fila de cadastros pendentes parcial: mostrando '
                + `${pending.info.loaded}`
                + `${pending.info.total ? ` de ${pending.info.total}` : ''}.`);
            }
          }
        })());
      } else if (scope === 'finance_dashboard') {
        jobs.push((async () => {
          const year = new Date().getFullYear();
          const { data: dashboardRow, error: dashboardError } =
            await supabase.rpc('finance_dashboard', { p_year: year });
          if (dashboardError) {
            patch.finance_dashboard = null;
            patch.finance_dashboard_error =
              'Resumo financeiro indisponível agora. '
              + 'Nenhum valor foi estimado.';
          } else {
            patch.finance_dashboard = normalizeFinanceDashboard(
              dashboardRow, year);
            patch.finance_dashboard_error = patch.finance_dashboard
              ? null
              : 'Resumo financeiro indisponível agora. '
                + 'Nenhum valor foi estimado.';
          }
        })());
      } else if (scope === 'members') {
        jobs.push((async () => {
          if (hierarchyPromise) await hierarchyPromise;
          const [profilesResult, userRolesResult, subMembersResult] =
            await Promise.all([
              fetchDirectoryPaged(supabase),
              fetchLinksPaged(supabase, 'user_roles',
                'user_id, roles(slug)', ['user_id']),
              fetchLinksPaged(supabase, 'subsystem_members',
                'user_id, subsystem_id, is_primary',
                ['user_id', 'subsystem_id']),
            ]);
          const failed = profilesResult.error || userRolesResult.error
            || subMembersResult.error;
          loadState.members = failed
            ? 'erro'
            : profilesResult.info.state === 'parcial'
              || userRolesResult.info.state === 'parcial'
              || subMembersResult.info.state === 'parcial'
              ? 'parcial' : 'carregada';
          loadInfo.members = {
            state: loadState.members,
            loaded: profilesResult.rows.length,
            total: profilesResult.info.total,
          };
          if (failed) {
            errors.push(`Membros: ${failed.message}`);
            return;
          }
          // Hierarquia nova quando pedida junto; senão a vigente.
          const bundle = hierarchyBundle as HierarchyBundle | null;
          const hierarchy = bundle?.hierarchy
            ?? hierarchyRef.current;
          const nucleoRows = bundle?.nucleoRows
            ?? hierarchy.gestaoNucleos.map((n) => ({
              id: n.id, slug: n.slug,
            }));
          const ownEmail = dataRef.current.members
            .find((m) => m.id === owner)?.email ?? '';
          patch.members = buildMembersFromRows({
            profiles: profilesResult.rows,
            userRoles: userRolesResult.rows,
            subMembers: subMembersResult.rows,
            hierarchy, nucleoRows,
            subsystems: dataRef.current.subsystems,
            uid: owner, authEmail: ownEmail,
          });
        })());
      } else if (LAZY_SENSITIVE_COLLECTIONS.includes(scope)
        && scope !== 'sensitive_access_logs') {
        const category = SENSITIVE_COLLECTION_CATEGORY[scope];
        if (category) {
          jobs.push((async () => {
            const { data: row, error } = await rpcGetMemberSensitive(
              supabase, owner, category, null, 'consulta');
            loadState[scope] = error ? 'erro' : 'carregada';
            loadInfo[scope] = {
              state: loadState[scope],
              loaded: error ? 0 : 1,
              total: error ? null : 1,
            };
            if (error) {
              errors.push(`Seus dados (${category}): ${error.message}`);
            } else if (category === 'emergencia') {
              (patch[scope] as unknown[]) =
                Array.isArray(row) ? row : [];
            } else {
              const { row: clean } = splitLoginEmail(row);
              (patch[scope] as unknown[]) = clean ? [clean] : [];
            }
          })());
        }
      } else if (TABLE_OF[scope]) {
        // Preguiçosa ainda não aberta não entra: quem abrir busca
        // na hora com o dado já gravado, sem custo agora.
        if (isLazyCollection(scope)
          && !loadedLazyRef.current.has(scope)) continue;
        const collection = scope;
        const table = TABLE_OF[scope]!;
        jobs.push((async () => {
          const { rows, info, error } = await fetchCollectionPaged(
            supabase, table, columnsForTable(table));
          loadState[collection] = info.state;
          loadInfo[collection] = info;
          if (error) {
            errors.push(
              `Erro ao recarregar ${collection}: ${error.message}`);
            return;
          }
          (patch[collection] as unknown[]) = rows as unknown[];
          if (isLazyCollection(collection)) {
            markLazyLoaded([collection]);
          }
        })());
      }
    }
    await Promise.all(jobs);
    if (sessionStale()) return false;

    const bundle = hierarchyBundle as HierarchyBundle | null;
    if (bundle) {
      applyHierarchy(bundle.hierarchy);
      // Selo e núcleos vivem também nos membros em memória: sem
      // reler o diretório, atualiza só esses campos derivados.
      if (!patch.members) {
        const { hierarchy } = bundle;
        patch.members = dataRef.current.members.map((member) => {
          const links = hierarchy.nucleoMembers
            .filter((link) => link.user_id === member.id);
          return {
            ...member,
            is_system_admin: hierarchy.systemAdminIds.includes(member.id),
            isSystemAdmin: hierarchy.systemAdminIds.includes(member.id),
            nucleo_ids: links.map((link) => link.nucleo_id),
            primary_nucleo_id:
              links.find((link) => link.is_primary)?.nucleo_id,
            nucleo_leader_ids: nucleoLeaderIdsOf(
              member, hierarchy.gestaoNucleos, hierarchy.nucleoMembers,
              dataRef.current.subsystems),
          };
        });
      }
    }
    if (fenceState) applyScopeFence(fenceState);
    if (roleRequestsState) applyRoleChangeRequests(roleRequestsState);
    if (pendingRows) {
      const members = patch.members ?? dataRef.current.members;
      const actor = members.find((m) => m.id === owner) ?? null;
      setPendingRegistrations(
        can(actor, 'members.approve') ? pendingRows : []);
    }
    if (Object.keys(patch).length) {
      applyData(normalizeData({
        ...dataRef.current, ...patch,
      } as HubData));
    }
    if (Object.keys(loadState).length) {
      markCollectionState(loadState, loadInfo);
    }
    if (errors.length) setLoadError(errors.join(' | '));
    return errors.length === 0;
  }, [mode, applyData, markLazyLoaded, markCollectionState,
    applyHierarchy, applyScopeFence, applyRoleChangeRequests]);

  useEffect(() => {
    // Recorte de visualização (temporada/protótipo selecionados) com
    // dono: só restaura para a mesma conta que salvou. Preferência
    // antiga sem dono é descartada, nunca herdada por outra conta.
    try {
      const prefs = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as {
        userId?: string | null; seasonId?: string; prototypeId?: string;
      };
      if (prefs.userId) {
        pendingPrefsRef.current = {
          userId: prefs.userId,
          seasonId: prefs.seasonId ?? null,
          prototypeId: prefs.prototypeId ?? null,
        };
      }
    } catch { /* ignora */ }

    if (mode === 'demo') {
      // Seed [DEMO] por import dinâmico (Fase 10): produção nunca baixa
      // o seed; demo com dados salvos também não — só nasce na primeira
      // vez ou se o salvo estiver ilegível. `loading` segura a tela até lá.
      void (async () => {
        try {
          const raw = localStorage.getItem(DEMO_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as {
              data: HubData; userId: string | null; hierarchy?: HierarchyState;
              scopeFence?: ScopeFenceState;
              roleChangeRequests?: RoleChangeRequestsState;
            };
            setData(normalizeData(parsed.data));
            setCurrentUserId(parsed.userId ?? null);
            applyHierarchy(parsed.hierarchy ?? demoHierarchy());
            applyScopeFence(parsed.scopeFence ?? demoScopeFence());
            applyRoleChangeRequests(parsed.roleChangeRequests
              ?? { requests: [], available: true, notice: null });
          } else {
            const { buildDemoData } = await import('./demo-data');
            const seed = buildDemoData();
            const seedHierarchy = demoHierarchy();
            const seedFence = demoScopeFence();
            setData(seed);
            applyHierarchy(seedHierarchy);
            applyScopeFence(seedFence);
            const seedRequests: RoleChangeRequestsState = {
              requests: [], available: true, notice: null,
            };
            applyRoleChangeRequests(seedRequests);
            persistDemo(seed, null, seedHierarchy, seedFence, seedRequests);
          }
        } catch {
          const { buildDemoData } = await import('./demo-data');
          setData(buildDemoData());
          applyHierarchy(demoHierarchy());
          applyScopeFence(demoScopeFence());
          applyRoleChangeRequests(
            { requests: [], available: true, notice: null });
        } finally {
          setLoading(false);
        }
      })();
    } else {
      void loadSupabase();
      const supabase = getSupabaseBrowserClient();
      // Evento de auth não é ordem de recarregar: token renovado ao
      // voltar à aba e SIGNED_IN da mesma conta são ignorados, a
      // interface fica montada. Só entrada de verdade, troca de
      // conta e saída mexem nos dados (lib/session-refresh).
      const { data: sub } = supabase?.auth.onAuthStateChange(
        (event, session) => {
          const action = authEventAction(
            event, session?.user?.id ?? null, loadedOwnerRef.current);
          if (action === 'limpar') {
            loadGuardRef.current.invalidate();
            clearSessionState();
            setLoading(false);
          } else if (action === 'silencioso') {
            void loadSupabase({ silent: true });
          } else if (action === 'completo') {
            void loadSupabase();
          }
        }) ?? { data: null };
      // Frescor ao voltar: ausência longa ou rede de volta revalida
      // em silêncio, sem tela de carregamento. Troca rápida de aba
      // não busca nada.
      const revalidateIfStale = () => {
        const owner = loadedOwnerRef.current;
        if (owner && shouldRevalidateOnReturn({
          now: Date.now(),
          lastLoadedAt: lastLoadedAtRef.current,
          hasLoadedSession: loadedOwnerRef.current !== null
            && loadedOwnerRef.current === userRef.current,
        })) {
          void returnRefreshGateRef.current.run(owner, () => loadSupabase({ silent: true }));
        }
      };
      const onVisibility = () => {
        if (document.visibilityState === 'visible') revalidateIfStale();
      };
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('online', revalidateIfStale);
      return () => {
        sub?.subscription.unsubscribe();
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('online', revalidateIfStale);
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    if (!currentUserId) return;
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({
        userId: currentUserId,
        seasonId: selectedSeasonId, prototypeId: selectedPrototypeId,
      }));
    } catch { /* ignora */ }
  }, [currentUserId, selectedSeasonId, selectedPrototypeId]);

  // Restaura o recorte só para a conta dona e valida contra o
  // cadastro lido: id que não existe mais limpa a seleção com aviso,
  // igual em todas as telas, em vez de lista vazia contraditória.
  useEffect(() => {
    const pending = pendingPrefsRef.current;
    if (pending && currentUserId) {
      pendingPrefsRef.current = null;
      if (pending.userId === currentUserId) {
        setSelectedSeasonId(pending.seasonId);
        setSelectedPrototypeId(pending.prototypeId);
      }
    }
  }, [currentUserId]);
  useEffect(() => {
    if (loading) return;
    if (selectedSeasonId
      && collectionLoadState.seasons === 'carregada'
      && !data.seasons.some((season) => season.id === selectedSeasonId)) {
      setSelectedSeasonId(null);
      toast('A temporada do recorte salvo não existe mais. Recorte limpo.', 'erro');
    }
    if (selectedPrototypeId
      && collectionLoadState.prototypes === 'carregada'
      && !data.prototypes.some((proto) => proto.id === selectedPrototypeId)) {
      setSelectedPrototypeId(null);
    }
  }, [loading, data.seasons, data.prototypes, selectedSeasonId,
    selectedPrototypeId, collectionLoadState, toast]);

  const currentUser = useMemo<CurrentUser | null>(() => {
    const member = data.members.find((m) => m.id === currentUserId) ?? null;
    if (!member) return null;
    return {
      ...member,
      is_pilot: isPilot(member),
      finance_leader: financeLeaderOf(member, hierarchy, data.subsystems),
      rh_leader: rhLeaderOf(member, hierarchy, data.subsystems),
      is_system_admin: hierarchy.systemAdminIds.includes(member.id)
        || isSystemAdmin(member),
      isSystemAdmin: hierarchy.systemAdminIds.includes(member.id)
        || isSystemAdmin(member),
    };
  }, [data.members, data.subsystems, currentUserId, hierarchy]);

  // ---- guardas de membros/sensível (mesmas regras da RLS, também no demo) --
  const actorMember = useCallback((): CurrentUser | null => {
    const member = dataRef.current.members
      .find((m) => m.id === userRef.current) ?? null;
    if (!member) return null;
    return {
      ...member,
      is_pilot: isPilot(member),
      finance_leader: financeLeaderOf(member, hierarchyRef.current, dataRef.current.subsystems),
      rh_leader: rhLeaderOf(member, hierarchyRef.current, dataRef.current.subsystems),
      is_system_admin: hierarchyRef.current.systemAdminIds.includes(member.id)
        || isSystemAdmin(member),
      isSystemAdmin: hierarchyRef.current.systemAdminIds.includes(member.id)
        || isSystemAdmin(member),
    };
  }, []);

  // ---- cerca de escopo H3 ---------------------------------------------------
  // A interface declara escopo onde a pessoa escreve (ScopeNotice) e o
  // store espelha a mesma regra na escrita: em modo aviso a ação fora
  // de escopo continua e fica registrada (no demo, aqui; no Supabase,
  // pelo banco na mesma transação). Na trava dura a recusa chega em
  // português, sem nome de tabela, antes de qualquer escrita. Sem a
  // cerca neste ambiente, vale só a permissão do cargo.
  const scopeTargetFor = useCallback((
    collection: Collection,
    action: 'criar' | 'editar' | 'excluir',
    record: Record<string, unknown> | null,
    existing: Rec | null,
  ): ScopeTarget | null => {
    const area: Partial<Record<Collection, ScopeArea>> = {
      projects: 'projeto', tasks: 'tarefa',
      purchase_requests: 'compra', inventory_items: 'estoque',
      documents: 'engenharia', validation_records: 'engenharia',
      nonconformities: 'qualidade', members: 'membros',
      member_personal_data: 'membros', member_health_data: 'membros',
      member_emergency_contacts: 'membros', sponsors: 'patrocinio',
      sponsor_contacts: 'patrocinio',
      sponsorship_contributions: 'patrocinio',
      sponsorship_plans: 'patrocinio',
      sponsorship_plan_counterparties: 'patrocinio',
      sponsor_plan_counterparties: 'patrocinio',
      announcements: 'comunicado', knowledge_articles: 'conhecimento',
      financial_transactions: 'financeiro', tools: 'oficina',
      candidates: 'seletivo', recruitment_processes: 'seletivo',
      events: 'calendario', prototypes: 'prototipo',
    };
    const found = area[collection];
    if (!found) return null;
    const merged: Record<string, unknown> = { ...(existing ?? {}), ...(record ?? {}) };
    const dataNow = dataRef.current;
    const targetMember = collection.startsWith('member_')
      ? dataNow.members.find((m) => m.id === merged.member_id)
      : collection === 'members'
        ? dataNow.members.find((m) => m.id === (existing?.id ?? merged.id))
        : undefined;
    const linkedTask = typeof merged.task_id === 'string'
      ? dataNow.tasks.find((t) => t.id === merged.task_id)
      : undefined;
    const linkedProject = typeof merged.project_id === 'string'
      ? dataNow.projects.find((pr) => pr.id === merged.project_id)
      : undefined;
    const candidateSubsystem = typeof merged.subsystem_interest === 'string'
      ? dataNow.subsystems.find((sub) =>
        sub.name.toLowerCase() === String(merged.subsystem_interest).toLowerCase()
        || sub.slug === merged.subsystem_interest)?.id
      : undefined;
    return {
      area: found,
      action: collection === 'purchase_requests' && action === 'editar'
        && (merged.status === 'aprovada' || merged.status === 'rejeitada')
        && existing?.status !== merged.status
        ? 'aprovar'
        : action,
      subsystemId: (merged.subsystem_id as string | null | undefined)
        ?? candidateSubsystem
        ?? targetMember?.primary_subsystem_id
        ?? null,
      nucleoId: (merged.nucleo_id as string | null | undefined) ?? null,
      targetSubsystemIds: targetMember?.subsystem_ids
        ?? (Array.isArray(merged.subsystem_ids)
          ? merged.subsystem_ids as string[] : undefined),
      targetPrimarySubsystemId: targetMember
        ? primarySubsystemIdOf(targetMember)
        : typeof merged.primary_subsystem_id === 'string'
          ? merged.primary_subsystem_id : null,
      ownerId: (merged.owner_id as string | undefined)
        ?? (merged.author_id as string | undefined)
        ?? (merged.requested_by as string | undefined)
        ?? (merged.member_id as string | undefined)
        ?? (collection === 'members' ? existing?.id : undefined)
        ?? null,
      assigneeIds: Array.isArray(merged.assignee_ids)
        ? merged.assignee_ids as string[]
        : linkedTask?.assignee_ids,
      linkedSubsystemId: linkedTask?.subsystem_id
        ?? linkedProject?.subsystem_id ?? null,
    };
  }, []);

  const scopeEvaluationFor = useCallback((
    collection: Collection,
    action: 'criar' | 'editar' | 'excluir',
    record: Record<string, unknown> | null,
    existing: Rec | null,
  ) => {
    const target = scopeTargetFor(collection, action, record, existing);
    if (!target) return null;
    const evaluation = evaluateScope(actorMember(), target, {
      subsystems: dataRef.current.subsystems,
      nucleos: hierarchyRef.current.gestaoNucleos,
      nucleoMembers: hierarchyRef.current.nucleoMembers,
    });
    return { target, evaluation };
  }, [actorMember, scopeTargetFor]);

  /** Trava dura: recusa clara antes de escrever. Modo aviso e cerca
   *  ausente não bloqueiam nada aqui. */
  const guardScopeFence = useCallback((
    collection: Collection,
    action: 'criar' | 'editar' | 'excluir',
    record: Record<string, unknown> | null,
    existing: Rec | null,
  ): string | null => {
    const fence = scopeFenceRef.current;
    if (!fence.available || fence.mode !== 'trava') return null;
    const scoped = scopeEvaluationFor(collection, action, record, existing);
    if (!scoped || scoped.evaluation.inScope) return null;
    return scopeRefusalText(scoped.evaluation);
  }, [scopeEvaluationFor]);

  /** Depois da escrita fora de escopo em modo aviso: no demo o aviso
   *  nasce aqui, marcado; no Supabase quem grava é o banco e a lista
   *  da Administração recarrega na próxima carga. */
  const recordScopeWarning = useCallback((
    collection: Collection,
    action: 'criar' | 'editar' | 'excluir',
    record: Record<string, unknown> | null,
    existing: Rec | null,
  ) => {
    const fence = scopeFenceRef.current;
    if (mode !== 'demo' || !fence.available || fence.mode !== 'aviso') return;
    const scoped = scopeEvaluationFor(collection, action, record, existing);
    if (!scoped || scoped.evaluation.inScope) return;
    const label = record?.title ?? record?.name ?? record?.full_name
      ?? existing?.title ?? existing?.name ?? existing?.full_name;
    applyScopeFence({
      ...fence,
      warnings: [{
        id: uid('cerca'),
        actorId: userRef.current,
        area: scoped.target.area,
        action: scoped.target.action ?? action,
        recordId: (record?.id as string | undefined) ?? existing?.id ?? null,
        recordLabel: label ? `${String(label)} [DEMO]` : 'Registro [DEMO]',
        subsystemId: scoped.target.subsystemId ?? null,
        nucleoId: scoped.target.nucleoId ?? null,
        createdAt: new Date().toISOString(),
      }, ...fence.warnings],
    });
  }, [mode, scopeEvaluationFor, applyScopeFence]);

  const guardSensitiveWrite = useCallback(
    (collection: Collection, memberId: string | undefined): string | null => {
      const category = SENSITIVE_COLLECTION_CATEGORY[collection];
      if (!category) return null;
      const actor = actorMember();
      if (!actor) return 'Sessão necessária.';
      const allowed = canAccessCategory(
        memberPermissions(actor), category, actor.id === memberId, 'edit');
      return allowed ? null
        : 'Sem permissão para editar estes dados do membro.';
    }, [actorMember]);


  // CalangoGPT (0013) — guardas equivalentes à RLS, também no demo: conversa,
  // mensagem, memória individual, rascunho e prévia são do dono; auditoria
  // e uso são gerados pelo sistema (sem edição/exclusão manual); settings
  // exige ai.manage_settings; chunks exigem ai.manage_knowledge. Admin do
  // Control Center NÃO lê conversa privada alheia por aqui.
  const guardAiWrite = useCallback((
    collection: Collection,
    action: 'add' | 'update' | 'remove',
    record: Record<string, unknown> | null,
    existing: Rec | null,
  ): string | null => {
    const actor = actorMember();
    const me = userRef.current;
    if (collection === 'ai_audit_logs' || collection === 'ai_usage_records') {
      return action === 'add' ? null
        : 'Registro de auditoria/uso do CalangoGPT não é editável nem excluível manualmente.';
    }
    if (collection === 'ai_settings') {
      return can(actor, 'ai.manage_settings') ? null
        : 'Sem ai.manage_settings para alterar a configuração do CalangoGPT.';
    }
    if (collection === 'ai_knowledge_chunks'
      || collection === 'ai_knowledge_extractions') {
      return can(actor, 'ai.manage_knowledge') ? null
        : 'Sem ai.manage_knowledge para alterar a base indexada.';
    }
    const ownerCollections: Collection[] = [
      'ai_conversations', 'ai_messages', 'ai_drafts', 'ai_action_runs',
    ];
    if (ownerCollections.includes(collection)) {
      const owner = (existing?.owner_id ?? record?.owner_id) as string | undefined;
      if (owner && owner !== me) return 'Registro do CalangoGPT de outra pessoa.';
      return null;
    }
    if (collection === 'ai_memories') {
      const scope = String(existing?.scope ?? record?.scope ?? '');
      const owner = (existing?.owner_id ?? record?.owner_id) as string | undefined;
      if ((scope === 'individual' || scope === 'conversa') && owner && owner !== me) {
        return 'Memória individual de outra pessoa.';
      }
      const nextStatus = record?.status as string | undefined;
      if (action === 'update' && existing && nextStatus
        && nextStatus !== existing.status
        && (nextStatus === 'aprovada' || nextStatus === 'rejeitada')) {
        const ok = canApproveAiMemory(actor, {
          scope: scope as never, owner_id: owner ?? null,
          proposed_by: (existing.proposed_by as string | undefined) ?? null,
        });
        if (!ok) return 'Sem permissão para aprovar/rejeitar esta memória.';
      }
      return null;
    }
    return null;
  }, [actorMember]);

  // Participações, resultados e premiações (0039/0040): escrita é
  // competitions.manage na RLS, dos dois lados da tela; capa do carro
  // é prototypes.manage. Espelho no cliente e no demo, para a recusa
  // chegar em português antes da escrita. Leitura segue as view.
  const guardCompetitionWrite = useCallback((
    collection: Collection,
    record: Record<string, unknown> | null,
  ): string | null => {
    const actor = actorMember();
    if (collection === 'competition_entries'
      || collection === 'competition_results'
      || collection === 'competition_awards'
      || collection === 'competition_checklists'
      || collection === 'competition_participants') {
      return can(actor, 'competitions.manage') ? null
        : 'Sem competitions.manage para registrar participação, resultado, premiação, checklist de box ou participantes da etapa. Capitania, Vice-capitania e Gerente registram.';
    }
    if (collection === 'prototype_photos') {
      return can(actor, 'prototypes.manage') ? null
        : 'Sem prototypes.manage para alterar a galeria do carro.';
    }
    if (collection === 'prototypes' && record
      && ('cover_photo_path' in record || 'traction' in record
        || 'engine' in record || 'weight_kg' in record
        || 'dimensions' in record)) {
      return can(actor, 'prototypes.manage') ? null
        : 'Sem prototypes.manage para alterar capa ou especificações do carro.';
    }
    return null;
  }, [actorMember]);

  // ---- CRUD genérico -------------------------------------------------------
  // Efeitos automáticos de membros: histórico institucional (ingresso) e
  // auditoria de escrita sensível (categoria/ação, nunca o valor). No
  // Supabase os triggers da 0012 gravam o mesmo; aqui é o espelho local
  // imediato (recarregar substitui pelo que está no banco).
  const withMemberSideEffects = useCallback((
    next: HubData,
    collection: Collection,
    action: 'criacao' | 'alteracao' | 'exclusao',
    rec: Rec,
    before?: Rec | null,
  ): HubData => {
    let out = next;
    if (collection === 'member_personal_data') {
      // Espelho imediato da view member_birthdays (0026): salvar a data
      // de nascimento atualiza calendário/dashboard sem recarregar.
      // Só dia/mês entram aqui, nunca o ano.
      const memberId = rec.member_id as string;
      const entry = birthdayFromBirthDate(
        memberId, rec.birth_date as string | undefined);
      out = {
        ...out,
        member_birthdays: [
          ...out.member_birthdays.filter((b) => b.member_id !== memberId),
          ...(entry ? [entry] : []),
        ],
      };
    }
    const category = SENSITIVE_COLLECTION_CATEGORY[collection];
    if (category) {
      out = {
        ...out,
        sensitive_access_logs: [
          sensitiveLogRecord(userRef.current, rec.member_id as string, category, action),
          ...out.sensitive_access_logs,
        ],
      };
    }
    if (collection === 'members' && action === 'criacao') {
      out = {
        ...out,
        member_history: [
          memberHistoryRecord(rec.id, 'ingresso', 'Ingresso na equipe.', userRef.current),
          ...out.member_history,
        ],
      };
    }
    if (collection === 'members' && action === 'alteracao' && before
      && before.status !== rec.status) {
      const label = rec.status === 'arquivado' ? 'Inativo (arquivado)'
        : rec.status === 'ativo' ? 'Ativo' : 'Pendente';
      out = {
        ...out,
        member_history: [
          memberHistoryRecord(rec.id, 'situacao', `Situação alterada para ${label}.`, userRef.current),
          ...out.member_history,
        ],
      };
    }
    return out;
  }, []);

  const addRecordInternal = useCallback(async (collection: Collection, record: Record<string, unknown>): Promise<string | null> => {
    const input = record as Record<string, unknown>;
    if (collection === 'member_history' || collection === 'sensitive_access_logs'
      || collection === 'member_completeness'
      || collection === 'member_birthdays') {
      toast('Registro do sistema: sem cadastro manual.', 'erro');
      return null;
    }
    if (collection === 'seasons') {
      toast('Temporada se cria e edita pelo caminho oficial, com validação de nome e datas.', 'erro');
      return null;
    }
    if (collection === 'member_trajectory') {
      toast('Marco de trajetória se cadastra no perfil, pelo caminho oficial com auditoria.', 'erro');
      return null;
    }
    if (collection === 'members') {
      if (mode === 'supabase') {
        toast('Novo membro entra por convite e aguarda aprovação na Administração.', 'erro');
        return null;
      }
      if (!can(actorMember(), 'members.manage')) {
        toast('Sem permissão para cadastrar membros.', 'erro');
        return null;
      }
    }
    const sensitiveError = guardSensitiveWrite(
      collection, input.member_id as string | undefined);
    if (sensitiveError) { toast(sensitiveError, 'erro'); return null; }
    const aiError = guardAiWrite(collection, 'add', input, null);
    if (aiError) { toast(aiError, 'erro'); return null; }
    const competitionError = guardCompetitionWrite(collection, input);
    if (competitionError) { toast(competitionError, 'erro'); return null; }
    const scopeError = guardScopeFence(collection, 'criar', input, null);
    if (scopeError) { toast(scopeError, 'erro'); return null; }
    if (collection === 'member_data_requests') {
      const actor = actorMember();
      if (!actor || (input.member_id !== actor.id && !can(actor, 'members.manage'))) {
        toast('Solicitação só para o próprio cadastro ou para quem gerencia membros.', 'erro');
        return null;
      }
    }
    const rec = stripUndefined({
      id: uid(collection.slice(0, 4)),
      created_at: new Date().toISOString(),
      ...(record as Record<string, unknown>),
    }) as Rec;
    // Travas da 0030 espelhadas no cliente (o banco repete por trigger):
    // item nasce com saldo zero, compra avulsa nasce solicitada e
    // ferramenta fora de uso não guarda responsável.
    if (collection === 'inventory_items') rec.quantity = 0;
    if (collection === 'purchase_requests' && !rec.material_need_id) {
      rec.status = 'solicitada';
      delete rec.approved_by;
      delete rec.approved_at;
      delete rec.purchased_at;
    }
    if (collection === 'tools' && rec.status !== 'em_uso') {
      rec.responsible_id = null;
    }
    if (collection === 'ideas') {
      // Nº do RIC sequencial: demo atribui max+1 aqui; no Supabase quem
      // atribui é a sequence da migration 0007 (valor do cliente é ignorado).
      if (mode === 'demo' && typeof rec.ric_number !== 'number') {
        rec.ric_number = nextRicNumber(dataRef.current.ideas);
      }
      if (!rec.waiting_since) rec.waiting_since = rec.created_at;
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      if (collection === 'ai_audit_logs' || collection === 'ai_usage_records') {
        // 0028: auditoria e uso só o servidor grava, com ator da sessão
        // validada. O cliente nunca grava token, custo ou ação: a
        // consulta local e a de provedor já registram pela rota.
        toast('Auditoria e uso do CalangoGPT são gravados pelo servidor.', 'erro');
        return null;
      }
      const table = TABLE_OF[collection];
      if (!table) { toast('Coleção sem tabela correspondente.', 'erro'); return null; }
      // UUID e created_at vêm do banco (default), não do cliente.
      const { id: _id, created_at: _created, ric_number: _ric, ...dbRec } = rec;
      // Sensível (0048): returning só id e member_id, que é o select
      // que restou. Conteúdo não volta pela escrita nem entra no
      // estado global quando é de terceiro.
      const sensitiveCollection = Boolean(
        SENSITIVE_COLLECTION_CATEGORY[collection]);
      const insertReturning = (payload: Record<string, unknown>) =>
        sensitiveCollection
          ? supabase.from(table).insert(payload)
            .select('id, member_id').single()
          : supabase.from(table).insert(payload).select().single();
      let { data: insertedRow, error } = await insertReturning(dbRec);
      // Degradação declarada sem a 0032: identity_model ainda não tem
      // coluna; regrava sem ela e avisa, em vez de perder a ficha toda.
      if (error && collection === 'member_personal_data'
        && 'identity_model' in dbRec && isMissingIdentityModelColumn(error)) {
        ({ data: insertedRow, error } = await insertReturning(
          withoutIdentityModel(dbRec)));
        if (!error) toast(MISSING_0032_MESSAGE, 'erro');
      }
      const inserted = sensitiveCollection && insertedRow
        ? {
          ...dbRec,
          id: (insertedRow as Rec).id,
          member_id: (insertedRow as Rec).member_id,
          created_at: new Date().toISOString(),
        } as Rec
        : insertedRow as Rec;
      if (error) {
        toast(missingCompetitionMigrationMessage(collection, error, dbRec)
          ?? scopeFenceErrorText(error.message)
          ?? `Erro ao salvar: ${friendlyMemberSaveError(error.message)}`, 'erro');
        return null;
      }
      recordScopeWarning(collection, 'criar', inserted as Rec, null);
      // Sensível de terceiro não mora no estado global: quem editou
      // guarda local e limpa ao fechar. Própria linha continua.
      const keepInGlobal = !sensitiveCollection
        || (inserted as Rec).member_id === userRef.current;
      let next = keepInGlobal
        ? { ...dataRef.current, [collection]: [inserted as Rec, ...(dataRef.current[collection] as unknown as Rec[])] } as HubData
        : { ...dataRef.current } as HubData;
      if (collection === 'task_dependencies') {
        const dep = inserted as Rec;
        next = mirrorDependencyMembership(next, {
          add: {
            predecessorId: String(dep.predecessor_id),
            successorId: String(dep.successor_id),
          },
        });
      }
      next = withMemberSideEffects(next, collection, 'criacao', inserted as Rec);
      applyData(next);
      return String((inserted as Rec).id);
    }
    let next = { ...dataRef.current, [collection]: [rec, ...(dataRef.current[collection] as unknown as Rec[])] } as HubData;
    if (collection === 'task_dependencies') {
      next = mirrorDependencyMembership(next, {
        add: {
          predecessorId: String(rec.predecessor_id),
          successorId: String(rec.successor_id),
        },
      });
    }
    next = withMemberSideEffects(next, collection, 'criacao', rec);
    if (collection === 'sponsors') {
      if (rec.plan_id) {
        next = withSponsorPlanChange(
          next, rec.id, null, String(rec.plan_id), userRef.current);
      }
      next = {
        ...next,
        sponsor_status_history: [{
          id: uid('sponhist'), sponsor_id: rec.id,
          from_status: null,
          to_status: String(rec.status ?? 'negociacao'),
          changed_by: userRef.current,
          created_at: new Date().toISOString(),
        }, ...next.sponsor_status_history],
      };
    }
    if (collection === 'sponsorship_plan_counterparties'
      && rec.is_active !== false) {
      next = inheritPlanChecklist(
        next,
        next.sponsors
          .filter((sp) => sp.plan_id === rec.plan_id)
          .map((sp) => sp.id),
        rec.plan_id ? String(rec.plan_id) : null);
    }
    if (collection === 'ideas') {
      next = {
        ...next,
        idea_events: [{
          id: uid('iev'), idea_id: rec.id,
          actor_id: (rec.author_id as string | undefined) ?? userRef.current,
          event_type: 'submetida' as const,
          detail: 'Ideia submetida no Calangoverso.',
          created_at: String(rec.created_at ?? new Date().toISOString()),
        }, ...next.idea_events],
      };
    }
    recordScopeWarning(collection, 'criar', rec, null);
    applyData(withDemoHistory(next,
      demoHistoryEvents(collection, 'add', null, rec, userRef.current)));
    return rec.id;
  }, [mode, applyData, toast, actorMember, guardSensitiveWrite, guardAiWrite, guardCompetitionWrite, withMemberSideEffects, guardScopeFence, recordScopeWarning]);


  const addRecord = useCallback<HubContextValue['addRecord']>(
    async (collection, record) =>
      (await addRecordInternal(collection, record as Record<string, unknown>)) !== null,
    [addRecordInternal]);
  const addRecordReturning = useCallback<HubContextValue['addRecordReturning']>(
    async (collection, record) =>
      addRecordInternal(collection, record as Record<string, unknown>),
    [addRecordInternal]);

  const updateRecord = useCallback<HubContextValue['updateRecord']>(async (collection, id, patch) => {
    if (collection === 'seasons') {
      toast('Temporada se edita pelo caminho oficial, com validação de nome e datas.', 'erro');
      return false;
    }
    if (collection === 'member_trajectory') {
      toast('Marco de trajetória se edita no perfil, pelo caminho oficial com auditoria.', 'erro');
      return false;
    }
    if (collection === 'member_history' || collection === 'sensitive_access_logs'
      || collection === 'member_completeness'
      || collection === 'member_birthdays') {
      toast('Registro do sistema: sem edição manual.', 'erro');
      return false;
    }
    const existing = (dataRef.current[collection] as unknown as Rec[])
      .find((r) => r.id === id) ?? null;
    // Sensível de terceiro não está no estado global: o alvo vem do
    // patch quando quem edita informa member_id (formulário e perfil).
    const sensitiveError = guardSensitiveWrite(
      collection,
      (existing?.member_id
        ?? (patch as Record<string, unknown>).member_id) as
        string | undefined);
    if (sensitiveError) { toast(sensitiveError, 'erro'); return false; }
    const aiError = guardAiWrite(
      collection, 'update', patch as Record<string, unknown>, existing);
    if (aiError) { toast(aiError, 'erro'); return false; }
    const competitionError = guardCompetitionWrite(
      collection, patch as Record<string, unknown>);
    if (competitionError) { toast(competitionError, 'erro'); return false; }
    const scopeError = guardScopeFence(
      collection, 'editar', patch as Record<string, unknown>, existing);
    if (scopeError) { toast(scopeError, 'erro'); return false; }
    let clean = stripUndefined(patch as Record<string, unknown>);
    // Patch vazio (só undefined) não é sucesso com zero linhas: é
    // chamador sem campo para gravar, recusado de forma explícita.
    // Nenhum fluxo legítimo depende de atualizar sem campo algum.
    if (!Object.keys(clean).length) {
      toast('Nada para salvar: nenhum campo informado.', 'erro');
      return false;
    }
    if (mode === 'demo' && !existing) {
      toast('Registro não encontrado. Recarregue a página e tente de novo.', 'erro');
      return false;
    }
    // Ferramenta fora de uso limpa o responsável com null explícito
    // (0030; o trigger do banco repete).
    if (collection === 'tools' && typeof clean.status === 'string'
      && clean.status !== 'em_uso') {
      clean = { ...clean, responsible_id: null };
    }
    // Máquina de estados da compra (0030) no demo: compra ligada muda
    // pelo painel do fluxo, que já segue as transições; aqui a recusa
    // é para o CRUD genérico não saltar etapa nem reabrir compra.
    if (mode === 'demo' && collection === 'purchase_requests' && existing
      && typeof clean.status === 'string'
      && clean.status !== existing.status
      && !canTransitionPurchase(
        existing.status as PurchaseStatus, clean.status as PurchaseStatus)
      && !(existing.status === 'comprada' && clean.status === 'cancelada')) {
      toast(`Transição de compra inválida: ${String(existing.status)} para ${clean.status}. Siga o fluxo solicitada, aprovada, comprada, recebida.`, 'erro');
      return false;
    }
    if (collection === 'members' && !can(actorMember(), 'members.manage')) {
      // Autocadastro: só os próprios dados exibíveis, sem elevar privilégio
      // (cargo/subsistema/situação/e-mail de autenticação são removidos).
      if (userRef.current !== id) {
        toast('Sem permissão para editar outro membro.', 'erro');
        return false;
      }
      clean = sanitizeSelfMemberPatch(clean);
      if (!Object.keys(clean).length) {
        toast('Nenhum campo editável informado.', 'erro');
        return false;
      }
    }
    if (collection === 'members' && existing && typeof clean.status === 'string'
      && clean.status !== existing.status) {
      // Situação com trava de governança (0029), antes de qualquer
      // escrita: pendente é só cadastro aguardando aprovação (sem
      // perfil), ativo exige cargo e sair de ativo não zera gestor,
      // administrador nem capitania. O trigger do banco repete a
      // última parte; aqui a recusa chega antes e em português.
      if (clean.status === 'pendente') {
        toast('Situação Pendente é só para cadastro aguardando aprovação, sem perfil. Para tirar o acesso, arquive.', 'erro');
        return false;
      }
      if (clean.status === 'ativo'
        && !(existing.roles as RoleSlug[] | undefined)?.length) {
        toast('Membro ativo precisa de um cargo. Atribua o cargo antes de reativar.', 'erro');
        return false;
      }
      if (existing.status === 'ativo' && clean.status !== 'ativo') {
        const archiveError = validateMemberArchive({
          memberId: id,
          members: dataRef.current.members,
          managerRoles: MANAGER_ROLES,
        });
        if (archiveError) { toast(archiveError, 'erro'); return false; }
      }
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      // Falso sucesso sob RLS: update sem permissão ou sobre registro
      // excluído volta sem erro e com zero linhas. Só exatamente 1
      // linha confirmada (.select('id')) aplica estado local; zero
      // linhas é erro claro, sem toast de sucesso de quem chamou.
      if (collection === 'members') {
        // Cargos/subsistemas vão por assignRoles; aqui só campos do
        // perfil. Selo técnico mora em system_admins, nunca em
        // profiles; função Piloto só muda pelo comando
        // (setPilotFunction), não por patch genérico de ficha.
        const {
          roles: _r, subsystem_ids: _s, isSystemAdmin: _selo,
          is_system_admin: _selo2, ...restPatch
        } = clean;
        const profilePatch = isCommand(actorMember())
          ? restPatch
          : (({ is_pilot: _p, isPilot: _p2, ...semFuncao }) => semFuncao)(restPatch);
        if (!Object.keys(profilePatch).length) {
          toast('Nada para salvar no perfil: cargo e subsistema mudam pela atribuição de cargos.', 'erro');
          return false;
        }
        const { data: rows, error } = await supabase
          .from('profiles').update(profilePatch).eq('id', id).select('id');
        if (error) {
          toast(missingCompetitionMigrationMessage(collection, error, clean)
            ?? scopeFenceErrorText(error.message)
            ?? `Erro ao salvar: ${friendlyMemberSaveError(error.message)}`, 'erro');
          return false;
        }
        const zeroError = exactlyOneAffected(rows, 'salvar');
        if (zeroError) { toast(zeroError, 'erro'); return false; }
      } else {
        const table = TABLE_OF[collection];
        if (!table) return false;
        let { data: rows, error } = await supabase
          .from(table).update(clean).eq('id', id).select('id');
        // Degradação declarada sem a 0032 (ver insert): regrava sem
        // identity_model, tira do estado local e avisa.
        if (error && collection === 'member_personal_data'
          && 'identity_model' in clean
          && isMissingIdentityModelColumn(error)) {
          clean = withoutIdentityModel(clean);
          if (!Object.keys(clean).length) {
            toast(MISSING_0032_MESSAGE, 'erro');
            return false;
          }
          ({ data: rows, error } = await supabase
            .from(table).update(clean).eq('id', id).select('id'));
          if (!error) toast(MISSING_0032_MESSAGE, 'erro');
        }
        if (error) {
          toast(missingCompetitionMigrationMessage(collection, error, clean)
            ?? scopeFenceErrorText(error.message)
            ?? `Erro ao salvar: ${friendlyMemberSaveError(error.message)}`, 'erro');
          return false;
        }
        const zeroError = exactlyOneAffected(rows, 'salvar');
        if (zeroError) { toast(zeroError, 'erro'); return false; }
      }
    }
    const before = existing;
    const stamped = collection === 'members'
      || SENSITIVE_COLLECTION_CATEGORY[collection]
      ? { ...clean, updated_at: new Date().toISOString() }
      : clean;
    const list = (dataRef.current[collection] as unknown as Rec[]).map((r) => (r.id === id ? { ...r, ...stamped } : r));
    const after = list.find((r) => r.id === id) ?? null;
    let next = { ...dataRef.current, [collection]: list } as HubData;
    if (collection === 'task_dependencies' && before && after) {
      next = mirrorDependencyMembership(next, {
        remove: {
          predecessorId: String(before.predecessor_id),
          successorId: String(before.successor_id),
        },
        add: {
          predecessorId: String(after.predecessor_id),
          successorId: String(after.successor_id),
        },
      });
    }
    if (after) next = withMemberSideEffects(next, collection, 'alteracao', after, before);
    recordScopeWarning(
      collection, 'editar', patch as Record<string, unknown>, before);
    if (mode === 'demo' && collection === 'sponsors' && before && after
      && before.status !== after.status) {
      next = {
        ...next,
        sponsor_status_history: [{
          id: uid('sponhist'), sponsor_id: id,
          from_status: String(before.status ?? 'negociacao'),
          to_status: String(after.status ?? 'negociacao'),
          changed_by: userRef.current,
          created_at: new Date().toISOString(),
        }, ...next.sponsor_status_history],
      };
    }
    if (mode === 'demo' && collection === 'sponsors' && before && after
      && (before.plan_id ?? null) !== (after.plan_id ?? null)) {
      next = withSponsorPlanChange(
        next, id,
        before.plan_id ? String(before.plan_id) : null,
        after.plan_id ? String(after.plan_id) : null,
        userRef.current);
    }
    if (mode === 'demo' && collection === 'sponsorship_plan_counterparties'
      && after && after.is_active !== false) {
      next = inheritPlanChecklist(
        next,
        next.sponsors
          .filter((sp) => sp.plan_id === after.plan_id)
          .map((sp) => sp.id),
        after.plan_id ? String(after.plan_id) : null);
      if (before && before.title !== after.title) {
        next = { ...next, sponsor_plan_counterparties:
          next.sponsor_plan_counterparties.map((item) =>
            item.plan_counterparty_id === id
              ? { ...item, title: String(after.title) } : item) };
      }
    }
    // No Supabase o histórico é do trigger da 0009; aqui só o demo registra.
    applyData(mode === 'demo'
      ? withDemoHistory(next,
        demoHistoryEvents(collection, 'update', before, after, userRef.current))
      : next);
    return true;
  }, [mode, applyData, toast, actorMember, guardSensitiveWrite, guardAiWrite, guardCompetitionWrite, withMemberSideEffects, guardScopeFence, recordScopeWarning]);

  const removeRecord = useCallback(async (collection: Collection, id: string) => {
    if (collection === 'seasons') {
      toast('Temporada não é excluída: arquive para preservar o histórico.', 'erro');
      return false;
    }
    if (collection === 'members') {
      toast('Membro não é excluído: arquive para preservar o histórico.', 'erro');
      return false;
    }
    if (collection === 'member_trajectory') {
      toast('Marco de trajetória se exclui no perfil, pelo caminho oficial com auditoria.', 'erro');
      return false;
    }
    if (collection === 'member_history' || collection === 'sensitive_access_logs'
      || collection === 'member_completeness'
      || collection === 'member_birthdays') {
      toast('Registro do sistema: sem exclusão manual.', 'erro');
      return false;
    }
    const existingRec = (dataRef.current[collection] as unknown as Rec[])
      .find((r) => r.id === id) ?? null;
    const sensitiveError = guardSensitiveWrite(
      collection, existingRec?.member_id as string | undefined);
    if (sensitiveError) { toast(sensitiveError, 'erro'); return false; }
    const aiError = guardAiWrite(collection, 'remove', null, existingRec);
    if (aiError) { toast(aiError, 'erro'); return false; }
    const competitionError = guardCompetitionWrite(collection, null);
    if (competitionError) { toast(competitionError, 'erro'); return false; }
    // Protótipo com participação não some em silêncio (FK restrict da
    // 0039): histórico esportivo não é apagado junto com o carro.
    if (collection === 'prototypes'
      && dataRef.current.competition_entries
        .some((e) => e.prototype_id === id)) {
      toast('Este protótipo tem participação em competição registrada. Exclua as participações antes, ou aposente o carro para preservar o histórico.', 'erro');
      return false;
    }
    const scopeError = guardScopeFence(collection, 'excluir', null, existingRec);
    if (scopeError) { toast(scopeError, 'erro'); return false; }
    if (mode === 'demo' && !existingRec) {
      toast('Registro não encontrado. Recarregue a página e tente de novo.', 'erro');
      return false;
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      if (collection === 'tasks') {
        // Excluir tarefa é só pela RPC delete_task (0030), que recusa
        // com necessidade, reserva ou compra aberta ligada. Sem a
        // RPC, recusa declarada: nunca delete genérico de reserva.
        const { error } = await supabase.rpc('delete_task', { p_task_id: id });
        if (error) {
          toast(scopeFenceErrorText(error.message)
            ?? (isMissing0030Rpc(error)
              ? MISSING_0030_MESSAGE
              : `Erro ao excluir: ${error.message}`), 'erro');
          return false;
        }
      } else {
        const table = TABLE_OF[collection];
        if (!table) return false;
        // Mesmo falso sucesso do update: delete barrado pela RLS ou
        // sobre registro já excluído volta sem erro e zero linhas.
        const { data: rows, error } = await supabase
          .from(table).delete().eq('id', id).select('id');
        if (error) {
          toast(missingCompetitionMigrationMessage(collection, error)
            ?? scopeFenceErrorText(error.message)
            ?? `Erro ao excluir: ${error.message}`, 'erro');
          return false;
        }
        const zeroError = exactlyOneAffected(rows, 'excluir');
        if (zeroError) { toast(zeroError, 'erro'); return false; }
      }
    }
    const removed = (dataRef.current[collection] as unknown as Rec[])
      .find((r) => r.id === id) ?? null;
    let next = {
      ...dataRef.current,
      [collection]: (dataRef.current[collection] as unknown as Rec[]).filter((r) => r.id !== id),
    } as HubData;
    if (collection === 'tasks') {
      // Espelho das FKs cascade/set null do banco: comentários, checklist,
      // links e histórico somem com a tarefa; dependentes perdem a referência.
      next = {
        ...next,
        tasks: next.tasks.map((t) => ({
          ...t, depends_on_ids: t.depends_on_ids.filter((d) => d !== id),
        })),
        task_comments: next.task_comments.filter((c) => c.task_id !== id),
        task_checklist_items: next.task_checklist_items.filter((i) => i.task_id !== id),
        task_links: next.task_links.filter((l) => l.task_id !== id),
        task_history: next.task_history.filter((h) => h.task_id !== id),
      };
    }
    if (collection === 'projects') {
      // FK on delete set null: tarefas/compras/documentos são desvinculados,
      // nunca apagados junto com o projeto.
      next = {
        ...next,
        tasks: next.tasks.map((t) => (t.project_id === id ? { ...t, project_id: null } : t)),
        purchase_requests: next.purchase_requests.map((p) =>
          (p.project_id === id ? { ...p, project_id: null } : p)),
        documents: next.documents.map((d) =>
          (d.project_id === id ? { ...d, project_id: null } : d)),
      };
    }
    if (mode === 'demo' && removed
      && (collection === 'task_comments' || collection === 'task_checklist_items'
        || collection === 'task_links')) {
      next = withDemoHistory(next,
        demoHistoryEvents(collection, 'remove', removed, null, userRef.current));
    }
    if (collection === 'ideas') {
      next = { ...next, idea_votes: next.idea_votes.filter((v) => v.idea_id !== id) };
    }
    if (collection === 'sponsors' || collection === 'sponsorship_contributions') {
      const removedContributionIds = new Set(
        next.sponsorship_contributions
          .filter((c) => collection === 'sponsorship_contributions'
            ? c.id === id
            : c.sponsor_id === id)
          .map((c) => c.id));
      next = {
        ...next,
        sponsorship_contributions: next.sponsorship_contributions
          .filter((c) => !removedContributionIds.has(c.id)),
        sponsorship_financial_amounts: next.sponsorship_financial_amounts
          .filter((a) => !removedContributionIds.has(a.contribution_id)),
        financial_transactions: next.financial_transactions
          .filter((t) => !t.sponsorship_contribution_id
            || !removedContributionIds.has(t.sponsorship_contribution_id)),
        ...(collection === 'sponsors' ? {
          sponsor_contacts: next.sponsor_contacts
            .filter((c) => c.sponsor_id !== id),
          sponsor_status_history: next.sponsor_status_history
            .filter((h) => h.sponsor_id !== id),
          sponsor_plan_history: next.sponsor_plan_history
            .filter((h) => h.sponsor_id !== id),
          sponsor_plan_counterparties: next.sponsor_plan_counterparties
            .filter((item) => item.sponsor_id !== id),
        } : {}),
      };
    }
    // CP1/CP2: excluir competição apaga participações dela e, com
    // elas, resultados e premiações (cascade 0039/0040). Excluir a
    // participação apaga provas e prêmios dela. Protótipo com
    // participação é recusado antes (restrict), nunca cascata.
    if (collection === 'competitions') {
      next = {
        ...next,
        competition_checklists: next.competition_checklists
          .filter((i) => i.competition_id !== id),
        competition_participants: next.competition_participants
          .filter((i) => i.competition_id !== id),
      };
    }
    if (collection === 'prototypes') {
      next = {
        ...next,
        prototype_photos: next.prototype_photos
          .filter((photo) => photo.prototype_id !== id),
      };
    }
    if (collection === 'competitions' || collection === 'competition_entries') {
      const removedEntryIds = new Set(
        next.competition_entries
          .filter((e) => collection === 'competition_entries'
            ? e.id === id
            : e.competition_id === id)
          .map((e) => e.id));
      next = {
        ...next,
        competition_entries: next.competition_entries
          .filter((e) => !removedEntryIds.has(e.id)),
        competition_results: next.competition_results
          .filter((r) => !removedEntryIds.has(r.entry_id)),
        competition_awards: next.competition_awards
          .filter((a) => !removedEntryIds.has(a.entry_id)),
      };
    }
    if (collection === 'ai_conversations') {
      // Excluir conversa apaga as mensagens dela (LGPD; FK cascade no banco).
      next = {
        ...next,
        ai_messages: next.ai_messages.filter((m) => m.conversation_id !== id),
      };
    }
    // Mapa de Dependências: excluir entidade limpa relações manuais e
    // metadados temporais dela (espelho dos triggers/FKs da migration 0010;
    // relação órfã nunca vira nó fantasma).
    const graphTypes: Partial<Record<Collection, string[]>> = {
      prototypes: ['prototipo'], subsystems: ['subsistema'],
      projects: ['projeto'], tasks: ['tarefa', 'marco'],
      inventory_items: ['item_estoque'], documents: ['documento'],
      purchase_requests: ['compra'], members: ['membro'],
      competitions: ['competicao'], validation_records: ['validacao'],
    };
    const deletedTypes = graphTypes[collection];
    if (deletedTypes) {
      next = {
        ...next,
        entity_relationships: next.entity_relationships.filter((r) =>
          !(deletedTypes.includes(r.source_type) && r.source_id === id)
          && !(deletedTypes.includes(r.target_type) && r.target_id === id)),
        graph_node_positions: next.graph_node_positions.filter((pos) =>
          !(deletedTypes.includes(pos.entity_type) && pos.entity_id === id)),
      };
    }
    if (collection === 'tasks') {
      next = {
        ...next,
        task_dependencies: next.task_dependencies.filter(
          (d) => d.predecessor_id !== id && d.successor_id !== id),
      };
    }
    if (collection === 'graph_views') {
      next = {
        ...next,
        graph_node_positions: next.graph_node_positions.filter(
          (pos) => pos.view_id !== id),
      };
    }
    if (collection === 'task_dependencies' && removed) {
      next = mirrorDependencyMembership(next, {
        remove: {
          predecessorId: String(removed.predecessor_id),
          successorId: String(removed.successor_id),
        },
      });
    }
    if (removed) next = withMemberSideEffects(next, collection, 'exclusao', removed);
    recordScopeWarning(collection, 'excluir', null, removed);
    applyData(next);
    return true;
  }, [mode, applyData, toast, guardSensitiveWrite, guardAiWrite, guardCompetitionWrite, withMemberSideEffects, guardScopeFence, recordScopeWarning]);

  // ---- estoque: movimentação transacional, nunca negativa ------------------
  const inventoryMove = useCallback(async (
    itemId: string, type: InventoryMoveType, quantity: number, reason?: string,
  ): Promise<{ ok: boolean; message: string }> => {
    if (type === 'reserva') {
      return {
        ok: false,
        message: 'Reserva de estoque é pelo fluxo operacional (necessidade de material da atividade), não por movimentação avulsa.',
      };
    }
    if (!Number.isFinite(quantity) || quantity < 0 || (type !== 'ajuste' && quantity === 0)) {
      return { ok: false, message: 'Informe uma quantidade válida maior que zero.' };
    }
    // Cerca H3: retirada, devolução e entrada são livres entre
    // subsistemas. Ajuste de saldo segue o escopo do item.
    const moveItem = dataRef.current.inventory_items.find((i) => i.id === itemId);
    const fence = scopeFenceRef.current;
    if (fence.available && fence.mode === 'trava' && moveItem) {
      const evaluation = evaluateScope(actorMember(), {
        area: 'estoque', action: 'registrar',
        subsystemId: moveItem.subsystem_id ?? null,
        inventoryMoveType: type,
      }, {
        subsystems: dataRef.current.subsystems,
        nucleos: hierarchyRef.current.gestaoNucleos,
        nucleoMembers: hierarchyRef.current.nucleoMembers,
      });
      if (!evaluation.inScope) {
        return { ok: false, message: scopeRefusalText(evaluation) };
      }
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      // RPC transacional com lock: impede saldo negativo, grava a
      // transação com responsável e data do servidor e, desde a
      // 0030, aceita chave de idempotência. Uma chave nova por envio:
      // retry de rede da mesma chamada não duplica a movimentação.
      const { error } = await supabase.rpc('inventory_move', {
        p_item_id: itemId, p_type: type, p_quantity: quantity,
        p_reason: reason ?? null,
        p_idempotency_key: newIdempotencyKey(),
      });
      if (error) {
        return {
          ok: false,
          message: scopeFenceErrorText(error.message)
            ?? (isMissing0030Rpc(error) ? MISSING_0030_MESSAGE : error.message),
        };
      }
      await refreshCollections([
        'inventory_items', 'inventory_transactions',
      ]);
      return { ok: true, message: 'Movimentação registrada.' };
    }
    const item = dataRef.current.inventory_items.find((i) => i.id === itemId);
    if (!item) return { ok: false, message: 'Item não encontrado.' };
    let balance = item.quantity;
    if (type === 'entrada' || type === 'devolucao') balance += quantity;
    else if (type === 'retirada') balance -= quantity;
    else if (type === 'ajuste') balance = quantity;
    if (balance < 0) {
      return { ok: false, message: `Saldo insuficiente: há ${item.quantity} ${item.unit} em estoque.` };
    }
    const tx = {
      id: uid('tx'), item_id: itemId, type, quantity,
      balance_after: balance, reason, performed_by: userRef.current ?? undefined,
      created_at: new Date().toISOString(),
    };
    const next: HubData = {
      ...dataRef.current,
      inventory_items: dataRef.current.inventory_items.map((i) =>
        i.id === itemId ? { ...i, quantity: balance } : i),
      inventory_transactions: [tx, ...dataRef.current.inventory_transactions],
    };
    applyData(next);
    return { ok: true, message: 'Movimentação registrada.' };
  }, [mode, applyData, refreshCollections, actorMember]);

  // ---- estoque: excluir item (0025) ---------------------------------------
  const deleteInventoryItem = useCallback(async (
    itemId: string,
  ): Promise<{ ok: boolean; message: string }> => {
    const item = dataRef.current.inventory_items.find((i) => i.id === itemId);
    if (!item) return { ok: false, message: 'Item não encontrado (pode já ter sido excluído).' };
    const deleteScopeError = guardScopeFence(
      'inventory_items', 'excluir', null, item as unknown as Rec);
    if (deleteScopeError) return { ok: false, message: deleteScopeError };
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('delete_inventory_item', { p_item_id: itemId });
      if (error) {
        return {
          ok: false,
          message: scopeFenceErrorText(error.message)
            ?? (isMissingDeleteRpc(error)
              ? MISSING_0025_MESSAGE
              : `Erro ao excluir: ${error.message}`),
        };
      }
      await refreshCollections([
        'inventory_items', 'inventory_transactions',
        'purchase_requests',
      ]);
      return { ok: true, message: `Item "${item.name}" excluído com seu histórico.` };
    }
    if (mode === 'demo' && item.quantity > 0) {
      return {
        ok: false,
        message: `Item não pode ser excluído: há saldo de ${item.quantity} ${item.unit} em estoque. Zere o saldo por movimentação antes de excluir.`,
      };
    }
    // Demo: espelho das FKs, movimentações somem, compras desvinculam,
    // relações/posições do mapa somem (trigger da 0010 no banco).
    const next: HubData = {
      ...dataRef.current,
      inventory_items: dataRef.current.inventory_items.filter((i) => i.id !== itemId),
      inventory_transactions: dataRef.current.inventory_transactions
        .filter((tx) => tx.item_id !== itemId),
      purchase_requests: dataRef.current.purchase_requests.map((p) =>
        (p.inventory_item_id === itemId ? { ...p, inventory_item_id: null } : p)),
      entity_relationships: dataRef.current.entity_relationships.filter((r) =>
        !(r.source_type === 'item_estoque' && r.source_id === itemId)
        && !(r.target_type === 'item_estoque' && r.target_id === itemId)),
      graph_node_positions: dataRef.current.graph_node_positions.filter((pos) =>
        !(pos.entity_type === 'item_estoque' && pos.entity_id === itemId)),
    };
    applyData(next);
    // Fluxo operacional demo vive em localStorage próprio (painel da
    // 0020): reservas/recebimentos do item somem, necessidades e eventos
    // desvinculam — mesmo efeito das FKs no banco.
    try {
      const raw = localStorage.getItem('calangoverso-integracao-demo-v1');
      if (raw) {
        const ops = JSON.parse(raw) as {
          needs?: Array<Record<string, unknown>>;
          reservations?: Array<Record<string, unknown>>;
          receipts?: Array<Record<string, unknown>>;
          events?: Array<Record<string, unknown>>;
        };
        localStorage.setItem('calangoverso-integracao-demo-v1', JSON.stringify({
          ...ops,
          needs: (ops.needs ?? []).map((n) =>
            (n.inventory_item_id === itemId ? { ...n, inventory_item_id: null } : n)),
          reservations: (ops.reservations ?? []).filter((r) => r.item_id !== itemId),
          receipts: (ops.receipts ?? []).filter((r) => r.item_id !== itemId),
          events: (ops.events ?? []).map((e) =>
            (e.item_id === itemId ? { ...e, item_id: null } : e)),
        }));
      }
    } catch { /* estado demo do fluxo segue como está */ }
    return { ok: true, message: `Item "${item.name}" excluído com seu histórico.` };
  }, [mode, applyData, refreshCollections, guardScopeFence]);

  // ---- adoção de ideia do RIC ------------------------------------------------
  // Registra adotante (nome + cargo + data) e move para “Desenvolvimento”.
  // Demo: patch local (lib/ric.ts). Supabase: RPC adopt_idea (migration
  // 0007, security definer + is_member), pois quem adota em geral não é o
  // autor e a RLS de update de ideas é autor/knowledge.manage.
  const adoptIdea = useCallback(async (
    ideaId: string, adopterName?: string, adopterRole?: RicRole,
  ) => {
    const idea = dataRef.current.ideas.find((i) => i.id === ideaId);
    if (!idea) { toast('Ideia não encontrada.', 'erro'); return false; }
    if (!canAdoptRicIdea(idea)) {
      toast('Ideia indisponível para adoção: já adotada, em execução, implementada ou rejeitada.', 'erro');
      return false;
    }
    const actor = actorMember();
    if (!actor) { toast('É preciso estar logado para adotar.', 'erro'); return false; }
    const role = singleRoleOf(actor);
    const ricRole: RicRole = adopterRole ?? (
      role === 'capitania' || role === 'vice-capitania' ? 'capitao'
        : role === 'gerente' ? 'gerente'
          : role === 'lider_subsistema' ? 'lider'
            : role === 'trainee' ? 'trainee' : 'membro');
    let patch: ReturnType<typeof adoptRicIdeaPatch>;
    try {
      patch = adoptRicIdeaPatch(
        adopterName ?? actor.display_name ?? actor.full_name,
        ricRole, new Date(), actor.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Dados de adoção inválidos.', 'erro');
      return false;
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { data: updated, error } = await supabase.rpc('adopt_idea', {
        p_idea_id: ideaId,
        p_adopter_name: patch.adopter_name,
        p_adopter_role: patch.adopter_role,
      });
      if (error) { toast(`Erro ao adotar: ${error.message}`, 'erro'); return false; }
      const row = (Array.isArray(updated) ? updated[0] : updated) as Record<string, unknown> | null;
      const ideas = dataRef.current.ideas.map((i) =>
        i.id === ideaId ? { ...i, ...(row ?? patch) } : i);
      applyData({ ...dataRef.current, ideas });
      await refreshCollections(['idea_events', 'notifications']);
      return true;
    }
    const ideas = dataRef.current.ideas.map((i) => (i.id === ideaId ? { ...i, ...patch } : i));
    applyData({
      ...dataRef.current, ideas,
      idea_events: [...dataRef.current.idea_events, {
        id: uid('iev'), idea_id: ideaId, actor_id: actor.id,
        event_type: 'adotada' as const,
        detail: `Adotada por ${patch.adopter_name}: agora está em Desenvolvimento.`,
        created_at: new Date().toISOString(),
      }],
    });
    return true;
  }, [mode, applyData, toast, actorMember, refreshCollections]);

  // ---- RIC fonte única (0058): importação, decisão, pauta, feedback ----
  const importRicIdeas = useCallback(async (rows: RicImportRow[]) => {
    const actor = actorMember();
    if (!actor || !can(actor, 'knowledge.manage')) {
      toast('Importação do RIC é de quem modera (knowledge.manage), com prévia conferida.', 'erro');
      return null;
    }
    const valid = rows.filter((row) => !row.error);
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { data: result, error } = await supabase.rpc('import_ric_ideas', {
        p_rows: valid,
      });
      if (error) {
        toast(`Erro na importação: ${error.message}. Confira se a migration 0058 já foi aplicada.`, 'erro');
        return null;
      }
      await refreshCollections(['ideas', 'idea_events']);
      return result as { created: number; updated: number; skipped: number };
    }
    // Demo: mesmo espelho idempotente pelo número oficial e, sem
    // número, pela chave estável da linha.
    let created = 0; let updated = 0;
    const ideas = [...dataRef.current.ideas];
    const events = [...dataRef.current.idea_events];
    for (const row of valid) {
      const existing = row.ric_number !== null
        ? ideas.find((i) => i.ric_number === row.ric_number)
        : row.import_key
          ? ideas.find((i) => i.import_key === row.import_key)
          : undefined;
      if (existing) {
        Object.assign(existing, {
          title: row.title,
          description: row.description ?? existing.description,
          author_name: row.author_name ?? existing.author_name,
          author_role: row.author_role ?? existing.author_role,
          change_type: row.change_type ?? existing.change_type,
          impact_categories: row.impact_categories.length
            ? row.impact_categories : existing.impact_categories,
          estimated_cost: row.estimated_cost ?? existing.estimated_cost,
          status: row.status,
          adopter_name: row.adopter_name ?? existing.adopter_name,
          created_at: row.created_at ?? existing.created_at,
        });
        updated += 1;
        events.push({
          id: uid('iev'), idea_id: existing.id, actor_id: actor.id,
          event_type: 'importada',
          detail: 'Importada da planilha do RIC com prévia conferida.',
          created_at: new Date().toISOString(),
        });
      } else {
        const idea = {
          id: uid('idea'),
          ric_number: row.ric_number ?? nextRicNumber(ideas),
          title: row.title,
          description: row.description ?? undefined,
          author_name: row.author_name ?? undefined,
          author_role: row.author_role ?? undefined,
          change_type: row.change_type,
          impact_categories: row.impact_categories,
          estimated_cost: row.estimated_cost,
          import_key: row.import_key,
          status: row.status,
          adopter_name: row.adopter_name ?? undefined,
          adopter_role: row.adopter_name ? 'membro' as const : undefined,
          adopted_at: row.adopter_name ? new Date().toISOString() : undefined,
          waiting_since: row.created_at ?? new Date().toISOString(),
          created_at: row.created_at ?? new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        ideas.push(idea);
        created += 1;
        events.push({
          id: uid('iev'), idea_id: idea.id, actor_id: actor.id,
          event_type: 'importada',
          detail: 'Importada da planilha do RIC com prévia conferida.',
          created_at: new Date().toISOString(),
        });
      }
    }
    applyData({ ...dataRef.current, ideas, idea_events: events });
    return { created, updated, skipped: rows.length - valid.length };
  }, [mode, applyData, toast, actorMember, refreshCollections]);

  const recordRicDecision = useCallback(async (
    ideaId: string, decision: 'aprovada' | 'rejeitada' | 'ajustes',
    detail: string,
  ) => {
    const actor = actorMember();
    if (!actor) { toast('É preciso estar logado.', 'erro'); return false; }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('record_ric_decision', {
        p_idea_id: ideaId, p_decision: decision, p_detail: detail,
      });
      if (error) { toast(`Erro ao registrar decisão: ${error.message}`, 'erro'); return false; }
      await refreshCollections(['ideas', 'idea_events', 'notifications']);
      return true;
    }
    const status = decision === 'aprovada' ? 'execucao' as const
      : decision === 'rejeitada' ? 'rejeitada' as const
        : 'desenvolvimento' as const;
    applyData({
      ...dataRef.current,
      ideas: dataRef.current.ideas.map((i) =>
        i.id === ideaId ? { ...i, status } : i),
      idea_events: [...dataRef.current.idea_events, {
        id: uid('iev'), idea_id: ideaId, actor_id: actor.id,
        event_type: 'decisao' as const, decision, detail,
        created_at: new Date().toISOString(),
      }],
    });
    return true;
  }, [mode, applyData, toast, actorMember, refreshCollections]);

  const scheduleRicPresentation = useCallback(async (
    ideaId: string, startsAt: string, endsAt?: string | null,
    location?: string | null,
  ) => {
    const actor = actorMember();
    const idea = dataRef.current.ideas.find((i) => i.id === ideaId);
    if (!actor || !idea) { toast('Ideia não encontrada.', 'erro'); return false; }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('schedule_ric_presentation', {
        p_idea_id: ideaId, p_starts_at: startsAt,
        p_ends_at: endsAt ?? null, p_location: location ?? null,
      });
      if (error) { toast(`Erro ao reservar apresentação: ${error.message}`, 'erro'); return false; }
      await refreshCollections(['ideas', 'idea_events', 'events', 'notifications']);
      return true;
    }
    const eventId = uid('evt');
    applyData({
      ...dataRef.current,
      events: [...dataRef.current.events, {
        id: eventId,
        title: `Apresentação RIC nº ${idea.ric_number ?? 's/n'}: ${idea.title}`,
        description: 'Pauta do RIC gerada pelo Calangoverso.',
        category: 'Reunião', starts_at: startsAt,
        ends_at: endsAt ?? undefined, location: location ?? undefined,
        subsystem_id: idea.subsystem_id, created_by: actor.id,
        created_at: new Date().toISOString(),
      }],
      ideas: dataRef.current.ideas.map((i) =>
        i.id === ideaId ? { ...i, presentation_event_id: eventId } : i),
      idea_events: [...dataRef.current.idea_events, {
        id: uid('iev'), idea_id: ideaId, actor_id: actor.id,
        event_type: 'apresentacao' as const,
        detail: 'Apresentação reservada no Calendário.',
        created_at: new Date().toISOString(),
      }],
    });
    return true;
  }, [mode, applyData, toast, actorMember, refreshCollections]);

  const addRicFeedback = useCallback(async (ideaId: string, detail: string) => {
    const actor = actorMember();
    if (!actor) { toast('É preciso estar logado.', 'erro'); return false; }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('add_ric_feedback', {
        p_idea_id: ideaId, p_detail: detail,
      });
      if (error) { toast(`Erro ao registrar feedback: ${error.message}`, 'erro'); return false; }
      await refreshCollections(['idea_events']);
      return true;
    }
    applyData({
      ...dataRef.current,
      idea_events: [...dataRef.current.idea_events, {
        id: uid('iev'), idea_id: ideaId, actor_id: actor.id,
        event_type: 'feedback' as const, detail,
        created_at: new Date().toISOString(),
      }],
    });
    return true;
  }, [mode, applyData, toast, actorMember, refreshCollections]);

  const createProjectFromIdea = useCallback(async (
    ideaId: string,
    options?: { prototypeId?: string | null; chain?: boolean },
  ) => {
    const actor = actorMember();
    const idea = dataRef.current.ideas.find((i) => i.id === ideaId);
    if (!actor || !idea) { toast('Ideia não encontrada.', 'erro'); return null; }
    if (idea.project_id) {
      toast('Esta ideia já tem projeto de execução ligado.', 'erro');
      return idea.project_id;
    }
    if (idea.status !== 'execucao') {
      toast('Projeto nasce de ideia aprovada em Execução.', 'erro');
      return null;
    }
    const allowed = can(actor, 'projects.manage')
      || can(actor, 'knowledge.manage')
      || idea.adopter_id === actor.id || idea.author_id === actor.id;
    if (!allowed) {
      toast('Criar o projeto é de quem gerencia projetos, modera o RIC, adotou ou submeteu a ideia.', 'erro');
      return null;
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { data: projectId, error } = await supabase.rpc(
        'create_project_from_idea', {
          p_idea_id: ideaId,
          p_prototype_id: options?.prototypeId ?? null,
          p_chain: options?.chain ?? true,
        });
      if (error) {
        toast(`Erro ao criar projeto da ideia: ${error.message}. Confira se a migration 0060 já foi aplicada.`, 'erro');
        return null;
      }
      await refreshCollections(
        ['ideas', 'idea_events', 'projects', 'tasks', 'notifications']);
      return typeof projectId === 'string' ? projectId : null;
    }
    const projectId = uid('proj');
    const steps = parseActionSteps(idea.action_steps);
    let previousId: string | null = null;
    const draftTasks = steps.map((title) => {
      const id = uid('task');
      const task = {
        id, title, project_id: projectId,
        subsystem_id: idea.subsystem_id ?? null,
        status: 'backlog' as const, priority: 'media' as const,
        assignee_ids: [] as string[], due_at: null, starts_at: null,
        is_milestone: false,
        depends_on_ids: options?.chain === false || !previousId
          ? [] : [previousId],
        created_by: actor.id, created_at: new Date().toISOString(),
      };
      previousId = id;
      return task;
    });
    applyData({
      ...dataRef.current,
      projects: [...dataRef.current.projects, {
        id: projectId, name: ricProjectName(idea),
        description: idea.objective ?? idea.description ?? null,
        subsystem_id: idea.subsystem_id ?? null,
        prototype_id: options?.prototypeId ?? null,
        status: 'Planejado', owner_id: idea.adopter_id ?? null,
        starts_at: null,
        ends_at: idea.implementation_date
          ? `${idea.implementation_date}T12:00:00.000Z` : null,
        created_at: new Date().toISOString(),
      }],
      tasks: [...dataRef.current.tasks, ...draftTasks],
      ideas: dataRef.current.ideas.map((i) => (
        i.id === ideaId ? { ...i, project_id: projectId } : i)),
      idea_events: [...dataRef.current.idea_events, {
        id: uid('iev'), idea_id: ideaId, actor_id: actor.id,
        event_type: 'projeto' as const,
        detail: `Projeto de execução criado com ${draftTasks.length} tarefas rascunho dos passos do template.`,
        created_at: new Date().toISOString(),
      }],
    });
    return projectId;
  }, [mode, applyData, toast, actorMember, refreshCollections]);

  // ---- cargos/subsistemas de um membro --------------------------------------
  // Só members.manage (demo e Supabase). Hierarquia de cargo e último
  // gestor (0029) são validados aqui antes de gravar e repetidos no
  // servidor: no Supabase quem grava é a RPC transacional
  // assign_member_roles_subsystems, por diferença e com as travas no
  // banco. Sem a RPC (migration 0029 não aplicada) a alteração é
  // recusada com declaração, nunca volta a gravar direto nas tabelas.
  // Demo aplica a mesma validação pura e grava local. Mudanças geram
  // histórico institucional automático: no Supabase quem grava é o
  // trigger da 0012, aqui fica o espelho local imediato.
  const assignRoles = useCallback(async (
    memberId: string, rolesInput: RoleSlug[], subsystemIds: string[],
    primarySubsystemId?: string | null, nucleoId?: string | null,
  ) => {
    const actor = actorMember();
    // Só cargos da hierarquia nova são gravados: Administrador virou
    // selo, Piloto virou função e Conselheiro saiu. Slug antigo com
    // sublinhado é canonizado antes de qualquer comparação.
    const roles = [...new Set(rolesInput.map(normalizeRoleSlug))]
      .filter((role) => [
        'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
        'membro', 'trainee', 'orientador',
      ].includes(role)) as RoleSlug[];
    if (roles.length > 1) {
      toast('Cada pessoa tem apenas um cargo. Selecione um cargo só.', 'erro');
      return false;
    }
    // Administrador ativo (selo, 0037) edita o próprio cargo e outros
    // diretamente. Sem selo, vale a autoridade H2: comando conforme o
    // cargo, Gerente só Líder do subsistema dele. Quem não tem
    // autoridade direta solicita e aguarda um administrador autorizar.
    const actorIsAdmin = isActiveSystemAdmin(actor);
    if (!actorIsAdmin && !isCommand(actor)
      && singleRoleOf(actor) !== 'gerente') {
      toast('Sem autoridade direta para alterar cargos. Solicite a mudança na etapa Equipe da ficha e aguarde um administrador autorizar.', 'erro');
      return false;
    }
    const current = dataRef.current.members.find((m) => m.id === memberId);
    if (!current) {
      toast('Perfil do membro não encontrado. Cargo e subsistema só são definidos depois da aprovação do cadastro.', 'erro');
      return false;
    }
    const primary = primarySubsystemId === undefined
      ? (subsystemIds[0] ?? null)
      : primarySubsystemId;
    const governanceError = validateRoleGovernance({
      actorId: userRef.current,
      actorRoles: actor?.roles ?? [],
      memberId,
      currentRoles: current.roles,
      nextRoles: roles,
      nextStatus: current.status,
      // Selo e liderança de núcleo entram para as travas de último
      // administrador e de núcleo sem líder enxergarem a troca.
      members: dataRef.current.members.map((m) => ({
        ...m,
        is_system_admin: hierarchyRef.current.systemAdminIds.includes(m.id)
          || isSystemAdmin(m),
        nucleo_leader_ids: nucleoLeaderIdsOf(
          m, hierarchyRef.current.gestaoNucleos,
          hierarchyRef.current.nucleoMembers,
          dataRef.current.subsystems),
      })),
      managerRoles: MANAGER_ROLES,
      actorSubsystemIds: actor?.subsystem_ids ?? [],
      memberSubsystemIds: current.subsystem_ids,
      nextSubsystemIds: subsystemIds,
      actorPrimarySubsystemId: primarySubsystemIdOf(actor),
      memberPrimarySubsystemId: primarySubsystemIdOf(current),
      nextPrimarySubsystemId: primary,
      actorIsSystemAdmin: actorIsAdmin,
    });
    if (governanceError) { toast(governanceError, 'erro'); return false; }
    // Núcleo de Gestão: exigido de quem é de Gestão sem ser
    // Gerente, Capitania ou Vice-capitania. Sem seleção nova, o
    // vínculo principal atual conta; seleção nova precisa ser um dos
    // seis núcleos ativos do banco.
    const currentPrimaryNucleoId = hierarchyRef.current.nucleoMembers
      .find((link) => link.user_id === memberId && link.is_primary)
      ?.nucleo_id ?? current.primary_nucleo_id ?? null;
    const effectiveNucleoId = nucleoId ?? currentPrimaryNucleoId;
    const nucleoError = validateGestaoNucleoSelection({
      role: roles[0] ?? null,
      subsystemIds,
      subsystems: dataRef.current.subsystems,
      nucleoId: effectiveNucleoId,
      nucleos: hierarchyRef.current.gestaoNucleos.length
        ? hierarchyRef.current.gestaoNucleos : undefined,
    });
    if (nucleoError) { toast(nucleoError, 'erro'); return false; }
    // Sem mudança de cargo, subsistema, principal ou núcleo, nada é tocado:
    // salvar a ficha sem mexer nisso não depende da RPC nem da RLS.
    const memberNucleoLinks = hierarchyRef.current.nucleoMembers
      .filter((link) => link.user_id === memberId);
    const hasPrimaryLink = !effectiveNucleoId
      || (memberNucleoLinks.length === 1
        && memberNucleoLinks[0].nucleo_id === effectiveNucleoId
        && memberNucleoLinks[0].is_primary);
    const unchanged = diffAssignment(current.roles, roles).unchanged
      && diffAssignment(current.subsystem_ids, subsystemIds).unchanged
      && primary === (current.primary_subsystem_id ?? null)
      && effectiveNucleoId === currentPrimaryNucleoId
      && hasPrimaryLink;
    if (unchanged) return true;
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      // Contrato 0038: p_nucleo_id opcional no fim. Null quando não
      // exigido e sem seleção; nunca omitido, para a integração
      // conferir a assinatura exata.
      const { error } = await supabase.rpc(
        'assign_member_roles_subsystems', {
          p_member_id: memberId,
          p_role_slugs: roles,
          p_subsystem_ids: subsystemIds,
          p_primary_subsystem_id: primary,
          p_nucleo_id: effectiveNucleoId,
        });
      if (error) {
        toast(isMissingNucleoRpc(error)
          ? MISSING_0038_MESSAGE
          : isMissingGovernanceRpc(error)
            ? (actorIsAdmin ? MISSING_0037_MESSAGE : MISSING_0029_MESSAGE)
            : friendlyMemberSaveError(error.message), 'erro');
        return false;
      }
    }
    const before = dataRef.current.members.find((m) => m.id === memberId);
    const history: MemberHistoryEvent[] = [];
    if (before) {
      const beforeRole = singleRoleOf(before.roles);
      const nextRole = singleRoleOf(roles);
      if (beforeRole !== nextRole || before.roles.length > 1) {
        history.push(memberHistoryRecord(
          memberId, 'cargo',
          `Cargo alterado: de ${beforeRole ? roleLabel(beforeRole) : 'sem cargo'} `
          + `para ${nextRole ? roleLabel(nextRole) : 'sem cargo'}.`,
          userRef.current));
      }
      if (effectiveNucleoId
        && effectiveNucleoId !== currentPrimaryNucleoId) {
        const nucleoName = hierarchyRef.current.gestaoNucleos
          .find((n) => n.id === effectiveNucleoId)?.name ?? effectiveNucleoId;
        history.push(memberHistoryRecord(
          memberId, 'subsistema',
          `Núcleo de Gestão: ${nucleoName}.`, userRef.current));
      }
      const subName = (id: string) =>
        dataRef.current.subsystems.find((x) => x.id === id)?.name ?? id;
      for (const sid of subsystemIds.filter((x) => !before.subsystem_ids.includes(x))) {
        history.push(memberHistoryRecord(
          memberId, 'subsistema', `Entrou no subsistema ${subName(sid)}.`, userRef.current));
      }
      for (const sid of before.subsystem_ids.filter((x) => !subsystemIds.includes(x))) {
        history.push(memberHistoryRecord(
          memberId, 'subsistema', `Saiu do subsistema ${subName(sid)}.`, userRef.current));
      }
      if (primary && primary !== before.primary_subsystem_id
        && before.subsystem_ids.includes(primary)) {
        history.push(memberHistoryRecord(
          memberId, 'subsistema',
          `Subsistema principal: ${subName(primary)}.`, userRef.current));
      }
    }
    const nextNucleoLinks = effectiveNucleoId
      ? replacePrimaryNucleoLinks(
        hierarchyRef.current.nucleoMembers, memberId, effectiveNucleoId)
      : hierarchyRef.current.nucleoMembers;
    const members = dataRef.current.members.map((m) =>
      m.id === memberId
        ? {
          ...m, roles, subsystem_ids: subsystemIds,
          primary_subsystem_id: primary ?? undefined,
          primary_nucleo_id: effectiveNucleoId ?? undefined,
          nucleo_ids: nextNucleoLinks
            .filter((link) => link.user_id === memberId)
            .map((link) => link.nucleo_id),
          updated_at: new Date().toISOString(),
        }
        : m);
    applyData({
      ...dataRef.current, members,
      member_history: [...history, ...dataRef.current.member_history],
    });
    if (effectiveNucleoId) {
      applyHierarchy({
        ...hierarchyRef.current,
        nucleoMembers: nextNucleoLinks,
      });
    }
    return true;
  }, [mode, applyData, applyHierarchy, toast, actorMember]);

  // ---- solicitações de mudança de cargo (0037) ----------------------------
  // Não administrador sem autoridade direta solicita e aguarda um
  // administrador autorizar. A concessão direta H2 continua em
  // assignRoles. No Supabase quem decide é a RPC; no demo, o espelho
  // local aplica as mesmas recusas e notificações.
  const demoNotify = useCallback((
    userIds: string[], title: string, body: string, href: string,
  ) => {
    const at = new Date().toISOString();
    const rows = [...new Set(userIds)].filter(Boolean).map((userId) => ({
      id: uid('notif'), title, body, href, user_id: userId,
      is_read: false, created_at: at,
    }));
    if (rows.length) {
      applyData({
        ...dataRef.current,
        notifications: [...rows, ...dataRef.current.notifications],
      });
    }
  }, [applyData]);

  const requestRoleChange = useCallback(async (
    memberId: string, rolesInput: RoleSlug[],
    subsystemIds: string[] | null, primarySubsystemId: string | null,
    justification: string, nucleoId?: string | null,
  ): Promise<boolean> => {
    const actor = actorMember();
    const target = dataRef.current.members.find((m) => m.id === memberId);
    if (!actor || !target) {
      toast('Pessoa não encontrada. Recarregue a página.', 'erro');
      return false;
    }
    const roles = [...new Set(rolesInput.map(normalizeRoleSlug))]
      .filter((role) => [
        'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
        'membro', 'trainee', 'orientador',
      ].includes(role)) as RoleSlug[];
    const refusal = validateRoleChangeRequestInput({
      actor, target,
      currentRoles: target.roles, requestedRoles: roles,
      requestedSubsystemIds: subsystemIds,
      requestedPrimarySubsystemId: primarySubsystemId,
      requestedNucleoId: nucleoId ?? null,
      subsystems: dataRef.current.subsystems,
      nucleos: hierarchyRef.current.gestaoNucleos.length
        ? hierarchyRef.current.gestaoNucleos : undefined,
      currentSubsystemIds: target.subsystem_ids,
      currentPrimarySubsystemId: target.primary_subsystem_id ?? null,
      justification,
    });
    if (refusal) { toast(refusal, 'erro'); return false; }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      // Contrato 0038: p_nucleo_id opcional no fim, null sem seleção.
      const { error } = await supabase.rpc('request_role_change', {
        p_member_id: memberId,
        p_role_slugs: roles,
        p_subsystem_ids: subsystemIds,
        p_primary_subsystem_id: primarySubsystemId,
        p_justification: justification.trim(),
        p_nucleo_id: nucleoId ?? null,
      });
      if (error) {
        toast(isMissingNucleoRpc(error)
          ? MISSING_0038_MESSAGE
          : isMissingGovernanceRpc(error)
            ? MISSING_0037_MESSAGE
            : friendlyMemberSaveError(error.message), 'erro');
        return false;
      }
      await refreshCollections([
        'role_change_requests', 'notifications',
      ]);
    } else {
      const state = roleChangeRequestsRef.current;
      if (state.requests.some(
        (r) => r.member_id === memberId && r.status === 'pendente')) {
        toast('Já existe uma solicitação de cargo pendente para esta pessoa. Aguarde a decisão de um administrador ou cancele a anterior.', 'erro');
        return false;
      }
      const request: RoleChangeRequest = {
        id: uid('cargo-req'),
        member_id: memberId,
        requested_by: actor.id,
        current_role_slugs: [...target.roles],
        requested_role_slugs: roles,
        requested_subsystem_ids: subsystemIds,
        requested_primary_subsystem_id: primarySubsystemId,
        requested_nucleo_id: nucleoId ?? null,
        justification: justification.trim(),
        status: 'pendente',
        decided_by: null, decision_note: null,
        created_at: new Date().toISOString(), decided_at: null,
      };
      applyRoleChangeRequests({
        ...state, available: true, notice: null,
        requests: [request, ...state.requests],
      });
      const adminIds = hierarchyRef.current.systemAdminIds.filter((id) => {
        const m = dataRef.current.members.find((x) => x.id === id);
        return m && m.status === 'ativo' && singleRoleOf(m.roles) !== 'trainee'
          && id !== actor.id;
      });
      demoNotify(adminIds,
        'Solicitação de mudança de cargo aguardando autorização',
        `${actor.full_name} solicitou mudança de cargo de ${target.full_name}. ${roleChangeSummary(target.roles, roles).text}`,
        '/administracao?aba=administracao');
    }
    toast('Solicitação enviada. Um administrador precisa autorizar para o cargo mudar.');
    return true;
  }, [mode, actorMember, toast, refreshCollections, applyRoleChangeRequests, demoNotify]);

  const decideRoleChangeRequest = useCallback(async (
    requestId: string, approve: boolean, decisionNote = '',
  ): Promise<boolean> => {
    const actor = actorMember();
    if (!isActiveSystemAdmin(actor)) {
      toast('Só um administrador ativo autoriza ou recusa solicitação de cargo.', 'erro');
      return false;
    }
    if (!approve && !decisionNote.trim()) {
      toast('Recusa exige uma nota explicando o motivo.', 'erro');
      return false;
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('decide_role_change_request', {
        p_request_id: requestId,
        p_approve: approve,
        p_decision_note: decisionNote.trim() || null,
      });
      if (error) {
        toast(isMissingGovernanceRpc(error)
          ? MISSING_0037_MESSAGE
          : friendlyMemberSaveError(error.message), 'erro');
        return false;
      }
      await refreshCollections([
        'role_change_requests', 'members', 'hierarchy',
        'notifications', 'member_history', 'member_completeness',
      ]);
    } else {
      const state = roleChangeRequestsRef.current;
      const request = state.requests.find((r) => r.id === requestId);
      if (!request || request.status !== 'pendente') {
        toast('Solicitação não encontrada ou já decidida. Recarregue a página.', 'erro');
        return false;
      }
      if (request.requested_by === actor!.id || request.member_id === actor!.id) {
        toast('Você não decide a própria solicitação nem solicitação sobre você. Edite o cargo diretamente ou outro administrador decide.', 'erro');
        return false;
      }
      const target = dataRef.current.members
        .find((m) => m.id === request.member_id);
      if (!target) { toast('Pessoa da solicitação não encontrada.', 'erro'); return false; }
      if (approve) {
        const sameSnapshot = [...target.roles].sort().join(',')
          === [...request.current_role_slugs].sort().join(',');
        if (!sameSnapshot) {
          toast('Os cargos atuais mudaram desde a solicitação. Nada foi sobrescrito: recuse com nota ou peça uma nova solicitação.', 'erro');
          return false;
        }
        const nextRoles = request.requested_role_slugs as RoleSlug[];
        const nextSubsystems = request.requested_subsystem_ids
          ?? target.subsystem_ids;
        const nextPrimary = request.requested_subsystem_ids === null
          ? (target.primary_subsystem_id ?? null)
          : request.requested_primary_subsystem_id;
        const nucleoError = validateGestaoNucleoSelection({
          role: nextRoles[0] ?? null,
          subsystemIds: nextSubsystems,
          subsystems: dataRef.current.subsystems,
          nucleoId: request.requested_nucleo_id
            ?? target.primary_nucleo_id ?? null,
          nucleos: hierarchyRef.current.gestaoNucleos.length
            ? hierarchyRef.current.gestaoNucleos : undefined,
        });
        if (nucleoError) { toast(nucleoError, 'erro'); return false; }
        const governanceError = validateRoleGovernance({
          actorId: actor!.id,
          actorRoles: actor!.roles,
          memberId: target.id,
          currentRoles: target.roles,
          nextRoles,
          nextStatus: target.status,
          members: dataRef.current.members.map((m) => ({
            ...m,
            is_system_admin: hierarchyRef.current.systemAdminIds.includes(m.id)
              || isSystemAdmin(m),
            nucleo_leader_ids: nucleoLeaderIdsOf(
              m, hierarchyRef.current.gestaoNucleos,
              hierarchyRef.current.nucleoMembers,
              dataRef.current.subsystems),
          })),
          managerRoles: MANAGER_ROLES,
          actorSubsystemIds: actor!.subsystem_ids,
          memberSubsystemIds: target.subsystem_ids,
          nextSubsystemIds: nextSubsystems,
          actorPrimarySubsystemId: primarySubsystemIdOf(actor),
          memberPrimarySubsystemId: primarySubsystemIdOf(target),
          nextPrimarySubsystemId: nextPrimary,
          actorIsSystemAdmin: true,
        });
        if (governanceError) { toast(governanceError, 'erro'); return false; }
        const history: MemberHistoryEvent[] = [];
        const beforeRole = singleRoleOf(target.roles);
        const nextRole = singleRoleOf(nextRoles);
        if (beforeRole !== nextRole || target.roles.length > 1) {
          history.push(memberHistoryRecord(
            target.id, 'cargo',
            `Cargo alterado: de ${beforeRole ? roleLabel(beforeRole) : 'sem cargo'} `
            + `para ${nextRole ? roleLabel(nextRole) : 'sem cargo'}.`,
            actor!.id));
        }
        const requestedNucleoId = request.requested_nucleo_id ?? null;
        if (requestedNucleoId) {
          const nucleoName = hierarchyRef.current.gestaoNucleos
            .find((n) => n.id === requestedNucleoId)?.name
            ?? requestedNucleoId;
          history.push(memberHistoryRecord(
            target.id, 'subsistema',
            `Núcleo de Gestão: ${nucleoName}.`, actor!.id));
          applyHierarchy({
            ...hierarchyRef.current,
            nucleoMembers: replacePrimaryNucleoLinks(
              hierarchyRef.current.nucleoMembers, target.id,
              requestedNucleoId),
          });
        }
        applyData({
          ...dataRef.current,
          members: dataRef.current.members.map((m) => (m.id === target.id
            ? {
              ...m, roles: nextRoles, subsystem_ids: nextSubsystems,
              primary_subsystem_id: nextPrimary ?? undefined,
              primary_nucleo_id: requestedNucleoId
                ?? m.primary_nucleo_id,
              nucleo_ids: requestedNucleoId
                ? [requestedNucleoId]
                : singleNucleoLinks(hierarchyRef.current.nucleoMembers)
                  .filter((link) => link.user_id === m.id)
                  .map((link) => link.nucleo_id),
              updated_at: new Date().toISOString(),
            }
            : m)),
          member_history: [...history, ...dataRef.current.member_history],
        });
        if (nextRole === 'trainee'
          && hierarchyRef.current.systemAdminIds.includes(target.id)) {
          applyHierarchy({
            ...hierarchyRef.current,
            systemAdminIds: hierarchyRef.current.systemAdminIds
              .filter((id) => id !== target.id),
          });
        }
      }
      applyRoleChangeRequests({
        ...state,
        requests: state.requests.map((r) => (r.id === requestId
          ? {
            ...r,
            status: approve ? 'aprovada' as const : 'recusada' as const,
            decided_by: actor!.id,
            decision_note: decisionNote.trim() || null,
            decided_at: new Date().toISOString(),
          }
          : r)),
      });
      demoNotify([request.requested_by, request.member_id],
        approve
          ? 'Solicitação de cargo aprovada'
          : 'Solicitação de cargo recusada',
        approve
          ? `A mudança de cargo de ${target.full_name} foi autorizada e aplicada.`
          : `A mudança de cargo de ${target.full_name} foi recusada. Motivo: ${decisionNote.trim()}`,
        `/equipe/membros/${target.id}`);
    }
    toast(approve
      ? 'Solicitação aprovada e cargo aplicado.'
      : 'Solicitação recusada com nota registrada.');
    return true;
  }, [mode, actorMember, toast, refreshCollections, applyData, applyHierarchy,
    applyRoleChangeRequests, demoNotify]);

  const cancelRoleChangeRequest = useCallback(async (
    requestId: string,
  ): Promise<boolean> => {
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('cancel_role_change_request', {
        p_request_id: requestId,
      });
      if (error) {
        toast(isMissingGovernanceRpc(error)
          ? MISSING_0037_MESSAGE
          : friendlyMemberSaveError(error.message), 'erro');
        return false;
      }
      await refreshCollections(['role_change_requests']);
    } else {
      const state = roleChangeRequestsRef.current;
      const request = state.requests.find((r) => r.id === requestId);
      if (!request || request.status !== 'pendente'
        || request.requested_by !== userRef.current) {
        toast('Só quem solicitou cancela uma solicitação pendente.', 'erro');
        return false;
      }
      applyRoleChangeRequests({
        ...state,
        requests: state.requests.map((r) => (r.id === requestId
          ? {
            ...r, status: 'cancelada' as const,
            decided_by: userRef.current,
            decided_at: new Date().toISOString(),
          }
          : r)),
      });
    }
    toast('Solicitação de cargo cancelada.');
    return true;
  }, [mode, toast, refreshCollections, applyRoleChangeRequests]);


  // ---- ficha alheia parcial por administrador (0075) ----------------------
  const saveMemberRecordPartial = useCallback<
    HubContextValue['saveMemberRecordPartial']>(
    async (memberId, patch) => {
      const actor = actorMember();
      if (!actor || !isActiveSystemAdmin(actor)
        || actor.id === memberId) {
        toast('Só administrador preenche ficha alheia parcial.', 'erro');
        return false;
      }
      if (Object.keys(patch).length === 0) return true;
      if (mode === 'supabase') {
        const supabase = getSupabaseBrowserClient()!;
        const { error } = await supabase.rpc(
          'admin_save_member_record_partial',
          { p_member: memberId, p_patch: patch });
        if (error) {
          toast(/admin_save_member_record_partial|PGRST202/i
            .test(`${error.code ?? ''} ${error.message}`)
            ? 'Ficha parcial indisponível: falta aplicar a migration '
              + '0075 no Supabase. Nada foi gravado.'
            : error.message, 'erro');
          return false;
        }
        // Institucional aparece na hora; sensível nunca entra no
        // estado global por esta escrita.
        const institutional = ['full_name', 'display_name', 'photo_url',
          'course', 'skills'];
        applyData({
          ...dataRef.current,
          members: dataRef.current.members.map((m) => m.id === memberId
            ? { ...m, ...Object.fromEntries(Object.entries(patch)
              .filter(([k]) => institutional.includes(k))) }
            : m),
        });
        return true;
      }
      // Demo: mesmo desenho, com auditoria local por campo.
      const now = new Date().toISOString();
      const pick = (keys: string[]) => Object.fromEntries(
        Object.entries(patch).filter(([k]) => keys.includes(k)));
      const personalPatch = pick(['phone', 'cpf', 'rg', 'rg_issuer',
        'rg_uf', 'identity_model', 'birth_date', 'contact_email']);
      const healthPatch = pick(['blood_type', 'allergy_status',
        'allergy_description']);
      const emergencyPatch = pick(['emergency_name', 'emergency_phone',
        'emergency_relationship']);
      const upsert = <T extends { member_id: string }>(
        rows: T[], part: Record<string, unknown>, make: () => T,
      ): T[] => Object.keys(part).length === 0 ? rows
        : rows.some((r) => r.member_id === memberId)
          ? rows.map((r) => r.member_id === memberId
            ? { ...r, ...part } : r)
          : [...rows, { ...make(), ...part }];
      const logs = ([
        ['dados_pessoais', personalPatch],
        ['saude', healthPatch],
        ['emergencia', emergencyPatch],
      ] as const).filter(([, part]) => Object.keys(part).length > 0)
        .map(([category, part]) => ({
          ...sensitiveLogRecord(actor.id, memberId, category, 'alteracao'),
          changed_fields: Object.keys(part).sort(),
        }));
      const emergencyRows = dataRef.current.member_emergency_contacts;
      const primary = emergencyRows.find(
        (r) => r.member_id === memberId && r.is_primary);
      applyData({
        ...dataRef.current,
        members: dataRef.current.members.map((m) => m.id === memberId
          ? { ...m, ...pick(['full_name', 'display_name', 'photo_url',
            'course', 'skills']) } : m),
        member_personal_data: upsert(
          dataRef.current.member_personal_data, personalPatch,
          () => ({ id: `mpd-${memberId}`, member_id: memberId,
            created_at: now })),
        member_health_data: upsert(
          dataRef.current.member_health_data, healthPatch,
          () => ({ id: `mhd-${memberId}`, member_id: memberId,
            created_at: now })),
        member_emergency_contacts:
          Object.keys(emergencyPatch).length === 0 ? emergencyRows
            : primary
              ? emergencyRows.map((r) => r.id === primary.id ? {
                ...r,
                ...('emergency_name' in emergencyPatch
                  ? { name: emergencyPatch.emergency_name } : {}),
                ...('emergency_phone' in emergencyPatch
                  ? { phone: emergencyPatch.emergency_phone } : {}),
                ...('emergency_relationship' in emergencyPatch
                  ? { relationship: emergencyPatch.emergency_relationship }
                  : {}),
              } : r)
              : [...emergencyRows, {
                id: `mec-${memberId}`, member_id: memberId,
                name: emergencyPatch.emergency_name,
                phone: emergencyPatch.emergency_phone,
                relationship: emergencyPatch.emergency_relationship,
                is_primary: true, sort_order: 0, created_at: now,
              }],
        sensitive_access_logs: [
          ...logs, ...dataRef.current.sensitive_access_logs],
      } as HubData);
      return true;
    }, [mode, actorMember, toast, applyData]);

  // ---- auditoria de acesso sensível -----------------------------------------
  const logSensitiveAccess = useCallback<HubContextValue['logSensitiveAccess']>(
    async ({ targetMemberId, category, action, purpose, sensitiveExport }) => {
      if (mode === 'supabase') {
        const supabase = getSupabaseBrowserClient()!;
        // A RPC confere sessão e permissão no servidor e grava só
        // categoria, ação e finalidade, nunca o valor acessado. A
        // assinatura de 5 argumentos distingue exportação com e sem
        // campo sensível (0048); sem ela neste ambiente, a antiga de
        // 4 trata exportação como sensível, que era a regra anterior.
        let { error } = await supabase.rpc('log_sensitive_access', {
          p_target_member_id: targetMemberId ?? null,
          p_category: category, p_action: action,
          p_purpose: purpose ?? null,
          p_sensitive: sensitiveExport ?? true,
        });
        if (error && (error.code === 'PGRST202'
          || /log_sensitive_access|p_sensitive/i.test(error.message))) {
          ({ error } = await supabase.rpc('log_sensitive_access', {
            p_target_member_id: targetMemberId ?? null,
            p_category: category, p_action: action,
            p_purpose: purpose ?? null,
          }));
        }
        if (error) {
          toast(`Acesso não autorizado ou não auditável: ${error.message}`, 'erro');
          return false;
        }
      } else {
        const actor = actorMember();
        if (!actor) { toast('Sessão necessária.', 'erro'); return false; }
        const perms = memberPermissions(actor);
        const isSelf = actor.id === targetMemberId;
        // Espelho da 0048: exportação sensível só Capitania ou ficha
        // própria; institucional, Capitania e Vice (members.manage).
        const allowed = category === 'exportacao'
          ? (sensitiveExport ?? true)
            ? perms.has('members.export_sensitive_data') || isSelf
            : perms.has('members.manage') || isSelf
          : action === 'modo_emergencia'
            ? perms.has('members.view_health_data')
              && perms.has('members.view_emergency_contacts')
            : canAccessCategory(perms, category, isSelf, 'view');
        if (!allowed) {
          toast('Sem permissão para este acesso a dado sensível.', 'erro');
          return false;
        }
        if ((action === 'exportacao' || action === 'modo_emergencia'
          || action === 'revelacao') && !purpose?.trim()) {
          toast('Informe a finalidade do acesso.', 'erro');
          return false;
        }
      }
      // Espelho local do log para a tela de auditoria não esperar
      // recarga. Sem valor, só categoria, ação e finalidade.
      applyData({
        ...dataRef.current,
        sensitive_access_logs: [
          sensitiveLogRecord(userRef.current, targetMemberId, category, action, purpose),
          ...dataRef.current.sensitive_access_logs,
        ],
      });
      return true;
    }, [mode, applyData, toast, actorMember]);

  // ---- leitura sensível por alvo e categoria (0048) -------------------------
  // Fim da carga coletiva ao abrir Equipe: diretório só com dado
  // institucional. Documento, saúde e emergência são por alvo e
  // categoria, pela RPC auditada, para estado local de quem abriu.
  // Nada de terceiro entra no estado global persistente.
  const loadMemberSensitive = useCallback<
    HubContextValue['loadMemberSensitive']>(
    async (targetMemberId, categories, opts) => {
      const me = userRef.current;
      if (!me) return null;
      const perms = memberPermissions(actorMember());
      const isSelf = targetMemberId === me;
      const allowed = categories.filter((category) =>
        canAccessCategory(perms, category, isSelf, 'view'));
      if (mode === 'demo') {
        // Seed fictício em memória, mesma regra de categoria do real.
        const out: MemberSensitiveData = { memberId: targetMemberId };
        for (const category of allowed) {
          if (category === 'dados_pessoais') {
            out.personal = dataRef.current.member_personal_data
              .find((x) => x.member_id === targetMemberId) ?? null;
            out.loginEmail = dataRef.current.members
              .find((m) => m.id === targetMemberId)?.email;
          } else if (category === 'saude') {
            out.health = dataRef.current.member_health_data
              .find((x) => x.member_id === targetMemberId) ?? null;
          } else {
            out.emergency = dataRef.current.member_emergency_contacts
              .filter((x) => x.member_id === targetMemberId);
          }
        }
        return out;
      }
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return null;
      const token = sessionGuardRef.current.tokenFor(me);
      const stale = () => !sessionGuardRef.current.isCurrent(token)
        || userRef.current !== me;
      const purpose = opts?.purpose?.trim()
        || 'Consulta sob demanda (Equipe/perfil do membro)';
      const out: MemberSensitiveData = { memberId: targetMemberId };
      for (const category of allowed) {
        const { data: row, error } = await rpcGetMemberSensitive(
          supabase, targetMemberId, category,
          isSelf ? null : purpose, opts?.action ?? 'consulta');
        // Trocou de conta no meio: descarta, não mistura nem revela.
        if (stale()) return null;
        if (error) {
          setLoadError(
            `Erro ao carregar dados sensíveis (${category}): ${error.message}`);
          return null;
        }
        if (category === 'dados_pessoais') {
          const split = splitLoginEmail(row);
          out.personal = split.row as MemberPersonalData | null;
          out.loginEmail = split.loginEmail;
        } else if (category === 'saude') {
          out.health = (row ?? null) as MemberHealthData | null;
        } else {
          out.emergency = (Array.isArray(row) ? row : []) as
            MemberEmergencyContact[];
        }
      }
      return stale() ? null : out;
    }, [mode, actorMember]);

  const loadMembersSensitiveForExport = useCallback<
    HubContextValue['loadMembersSensitiveForExport']>(
    async (memberIds, categories, purpose) => {
      const me = userRef.current;
      if (!me) return null;
      if (mode === 'demo') {
        const actor = actorMember();
        const canSensitive = can(actor, 'members.export_sensitive_data')
          || (memberIds.length === 1 && memberIds[0] === me);
        if (!canSensitive) {
          toast('Exportação com campo sensível exige a permissão de exportação sensível.', 'erro');
          return null;
        }
        const out = new Map<string, MemberSensitiveData>();
        for (const memberId of memberIds) {
          const entry = await loadMemberSensitive(memberId, categories, {
            purpose,
          });
          if (!entry) return null;
          out.set(memberId, entry);
        }
        applyData({
          ...dataRef.current,
          sensitive_access_logs: [
            sensitiveLogRecord(
              me,
              memberIds.length === 1 ? memberIds[0] : undefined,
              'exportacao', 'exportacao', purpose),
            ...dataRef.current.sensitive_access_logs,
          ],
        });
        return out;
      }
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return null;
      const token = sessionGuardRef.current.tokenFor(me);
      const { data: rows, error } = await supabase.rpc(
        'get_members_sensitive_for_export', {
          p_member_ids: [...memberIds],
          p_categories: [...categories],
          p_purpose: purpose,
        });
      if (!sessionGuardRef.current.isCurrent(token)
        || userRef.current !== me) return null;
      if (error) {
        toast(error.code === 'PGRST202'
          || /get_members_sensitive_for_export/i.test(error.message)
          ? MISSING_0048_MESSAGE
          : `Exportação sensível recusada: ${error.message}`, 'erro');
        return null;
      }
      const out = new Map<string, MemberSensitiveData>();
      const byMember = (rows ?? {}) as Record<string, {
        dados_pessoais?: unknown; saude?: unknown; emergencia?: unknown;
      }>;
      for (const memberId of memberIds) {
        const entry = byMember[memberId] ?? {};
        const split = splitLoginEmail(entry.dados_pessoais);
        out.set(memberId, {
          memberId,
          personal: categories.includes('dados_pessoais')
            ? split.row as MemberPersonalData | null : undefined,
          loginEmail: split.loginEmail,
          health: categories.includes('saude')
            ? (entry.saude ?? null) as MemberHealthData | null : undefined,
          emergency: categories.includes('emergencia')
            ? (Array.isArray(entry.emergencia)
              ? entry.emergencia : []) as MemberEmergencyContact[]
            : undefined,
        });
      }
      return out;
    }, [mode, actorMember, loadMemberSensitive, applyData, toast]);

  const loadSensitiveAccessLogs = useCallback<
    HubContextValue['loadSensitiveAccessLogs']>(
    async (targetMemberId) => {
      const me = userRef.current;
      if (!me) return null;
      if (mode === 'demo') {
        return dataRef.current.sensitive_access_logs.filter(
          (log) => !targetMemberId
            || log.target_member_id === targetMemberId);
      }
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return null;
      const token = sessionGuardRef.current.tokenFor(me);
      // Paginado do mais recente (OR3): auditoria não para em 500
      // sem aviso. Parcial no teto de segurança é declarado no
      // banner, com a contagem.
      const { rows, info, error } =
        await fetchPagedRows<SensitiveAccessLog>(async (from, to) => {
          let query = supabase
            .from('sensitive_data_access_logs')
            .select('*', { count: 'exact' })
            .order('created_at', { ascending: false })
            .order('id', { ascending: false });
          if (targetMemberId) {
            query = query.eq('target_member_id', targetMemberId);
          }
          const page = await query.range(from, to);
          return {
            rows: (page.data ?? null) as SensitiveAccessLog[] | null,
            count: page.count ?? null, error: page.error,
          };
        });
      if (!sessionGuardRef.current.isCurrent(token)
        || userRef.current !== me) return null;
      if (error) {
        setLoadError(`Erro ao carregar logs de acesso sensível: ${error.message}`);
        return null;
      }
      if (info.state === 'parcial') {
        setLoadError(
          `Logs de acesso sensível parciais: mostrando os ${info.loaded} `
          + `mais recentes${info.total ? ` de ${info.total}` : ''}.`);
      }
      return rows;
    }, [mode]);

  const checkImportDuplicates = useCallback<
    HubContextValue['checkImportDuplicates']>(
    async (emails, cpfs) => {
      if (mode === 'demo') {
        const existingEmails = new Set(dataRef.current.members
          .map((m) => m.email.toLowerCase()).filter(Boolean));
        const existingCpfs = new Set(dataRef.current.member_personal_data
          .map((x) => x.cpf).filter(Boolean) as string[]);
        return {
          emails: new Set(emails.map((e) => e.trim().toLowerCase())
            .filter((e) => existingEmails.has(e))),
          cpfs: new Set(cpfs.map((c) => c.replace(/\D/g, ''))
            .filter((c) => existingCpfs.has(c))),
        };
      }
      const supabase = getSupabaseBrowserClient();
      const me = userRef.current;
      if (!supabase || !me) return null;
      const token = sessionGuardRef.current.tokenFor(me);
      const { data: rows, error } = await supabase.rpc(
        'check_member_import_duplicates', {
          p_emails: [...emails], p_cpfs: [...cpfs],
        });
      if (!sessionGuardRef.current.isCurrent(token)
        || userRef.current !== me) return null;
      if (error) return null; // quem chama declara a indisponibilidade
      const result = (rows ?? {}) as { emails?: string[]; cpfs?: string[] };
      return {
        emails: new Set(result.emails ?? []),
        cpfs: new Set(result.cpfs ?? []),
      };
    }, [mode]);


  // ---- hierarquia H1+H2: selo, função Piloto e núcleos ---------------------
  // A interface recusa antes com mensagem clara e o banco repete a
  // trava (RLS, trigger e auditoria da outra frente). Sem as
  // migrations novas, a escrita falha declarando a falta: nada de
  // fingir selo, função ou vínculo só na tela.
  const hierarchyWriteError = useCallback((message: string): string => {
    if (/system_admins|gestao_nucleos|nucleo_members|is_pilot|grant_system_admin|revoke_system_admin|set_member_pilot|set_nucleo|schema cache|does not exist|42P01|PGRST|Could not find the function/i.test(message)) {
      return HIERARCHY_MIGRATION_NOTICE;
    }
    return friendlyMemberSaveError(message);
  }, []);

  const enrichMember = useCallback((memberId: string, patch: Record<string, unknown>) => {
    applyData({
      ...dataRef.current,
      members: dataRef.current.members.map((m) => (m.id === memberId
        ? { ...m, ...patch } as Member
        : m)),
    });
  }, [applyData]);

  const setSystemAdmin = useCallback(async (
    memberId: string, grant: boolean,
  ): Promise<boolean> => {
    const actor = actorMember();
    const target = dataRef.current.members.find((m) => m.id === memberId);
    if (!target) { toast('Pessoa não encontrada.', 'erro'); return false; }
    const refusal = validateSystemAdminChange({
      actor,
      target: {
        ...target,
        isSystemAdmin: hierarchyRef.current.systemAdminIds.includes(memberId)
          || isSystemAdmin(target),
      },
      systemAdminIds: hierarchyRef.current.systemAdminIds,
      grant,
    });
    if (refusal) { toast(refusal, 'erro'); return false; }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      // RPC auditada da 0034: outro administrador aprova, trainee
      // recusado e último selo protegido no banco também.
      const { error } = await supabase.rpc(
        grant ? 'grant_system_admin' : 'revoke_system_admin',
        { p_user_id: memberId });
      if (error) { toast(hierarchyWriteError(error.message), 'erro'); return false; }
    }
    const systemAdminIds = grant
      ? [...new Set([...hierarchyRef.current.systemAdminIds, memberId])]
      : hierarchyRef.current.systemAdminIds.filter((id) => id !== memberId);
    applyHierarchy({ ...hierarchyRef.current, systemAdminIds });
    enrichMember(memberId, { isSystemAdmin: grant, is_system_admin: grant });
    toast(grant
      ? 'Selo de Administrador concedido. É poder técnico: não dá comando nem dado sensível.'
      : 'Selo de Administrador removido. O cargo da pessoa não muda.');
    return true;
  }, [mode, actorMember, toast, applyHierarchy, enrichMember, hierarchyWriteError]);

  const setPilotFunction = useCallback(async (
    memberId: string, grant: boolean,
  ): Promise<boolean> => {
    const target = dataRef.current.members.find((m) => m.id === memberId);
    if (!target) { toast('Pessoa não encontrada.', 'erro'); return false; }
    const refusal = validatePilotChange({ actor: actorMember(), target, grant });
    if (refusal) { toast(refusal, 'erro'); return false; }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('set_member_pilot', {
        p_user_id: memberId, p_is_pilot: grant,
      });
      if (error) { toast(hierarchyWriteError(error.message), 'erro'); return false; }
    }
    enrichMember(memberId, { is_pilot: grant });
    toast(grant
      ? 'Função Piloto concedida, somada ao cargo da pessoa.'
      : 'Função Piloto removida. O cargo da pessoa não muda.');
    return true;
  }, [mode, actorMember, toast, enrichMember, hierarchyWriteError]);


  const setMemberHidden = useCallback(async (
    memberId: string, hidden: boolean,
  ): Promise<boolean> => {
    const target = dataRef.current.members.find((m) => m.id === memberId);
    const refusal = validateHiddenChange({
      actor: actorMember(), target, hidden,
    });
    if (refusal) { toast(refusal, 'erro'); return false; }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      // RPC auditada da 0084: quem abre a Administração oculta ou
      // mostra, com histórico; acesso, cargo e dados não mudam.
      const { error } = await supabase.rpc('set_member_hidden', {
        p_user_id: memberId, p_hidden: hidden,
      });
      if (error) {
        toast(isMissingHiddenAccountRpc(error.message)
          ? MISSING_HIDDEN_ACCOUNT
          : friendlyMemberSaveError(error.message), 'erro');
        return false;
      }
    }
    enrichMember(memberId, { is_hidden: hidden });
    toast(hidden
      ? 'Conta oculta das listas da equipe. A pessoa continua acessando normalmente e a Administração continua vendo no bloco Contas ocultas.'
      : 'Conta visível de novo nas listas da equipe.');
    return true;
  }, [mode, actorMember, toast, enrichMember]);

  const setNucleoMembership = useCallback(async (
    memberId: string, nucleoId: string,
    patch: { member: boolean; isPrimary?: boolean; isLeader?: boolean },
  ): Promise<boolean> => {
    const actor = actorMember();
    if (!canManageNucleos(actor, dataRef.current.subsystems)) {
      toast('Vínculo de núcleo só é alterado pela Capitania, pela Vice-capitania ou pelo Gerente de Gestão.', 'erro');
      return false;
    }
    const nucleo = hierarchyRef.current.gestaoNucleos.find((n) => n.id === nucleoId);
    const target = dataRef.current.members.find((m) => m.id === memberId);
    if (!nucleo || !target) {
      toast('Núcleo ou pessoa não encontrada. Recarregue a página.', 'erro');
      return false;
    }
    if (patch.isLeader) {
      const gestao = dataRef.current.subsystems.find(isGestaoSubsystem);
      if (!gestao || !isPrimarySubsystem(target, gestao.id)
        || singleRoleOf(target) === 'trainee') {
        toast('Liderança de núcleo só para quem tem Gestão como subsistema principal e não é trainee. Participação em núcleo continua permitida.', 'erro');
        return false;
      }
    }
    const links = singleNucleoLinks(hierarchyRef.current.nucleoMembers);
    const existing = links.find(
      (link) => link.user_id === memberId && link.nucleo_id === nucleoId);
    const current = links.find((link) => link.user_id === memberId);
    // Um núcleo por pessoa: vincular a outro troca o vínculo. Se a
    // pessoa é a única liderança do núcleo atual, nomear a próxima
    // antes, para nenhum núcleo ficar sem líder na troca.
    if (patch.member && current && current.nucleo_id !== nucleoId
      && isNucleoLeader(target, current.nucleo_id, links,
        dataRef.current.subsystems)
      && !dataRef.current.members.some((m) => m.id !== memberId
        && isNucleoLeader(m, current.nucleo_id, links,
          dataRef.current.subsystems))) {
      const currentName = hierarchyRef.current.gestaoNucleos
        .find((n) => n.id === current.nucleo_id)?.name ?? 'atual';
      toast(`O núcleo ${currentName} ficaria sem liderança. Nomeie a próxima pessoa líder antes de trocar ${(target.display_name || target.full_name)} de núcleo.`, 'erro');
      return false;
    }
    if (isNucleoLeader(target, nucleoId, links,
        dataRef.current.subsystems)
      && !dataRef.current.members.some((m) => m.id !== memberId
        && isNucleoLeader(m, nucleoId, links,
          dataRef.current.subsystems))
      && (!patch.member || patch.isLeader === false)) {
      toast(`O núcleo ${nucleo.name} ficaria sem liderança. Nomeie a próxima pessoa líder antes de tirar a atual.`, 'erro');
      return false;
    }
    let nextLinks = links;
    if (!patch.member) {
      nextLinks = links.filter((link) => link !== existing);
    } else {
      nextLinks = replacePrimaryNucleoLinks(links, memberId, nucleoId)
        .map((link) => (link.user_id === memberId
          ? { ...link, is_leader: patch.isLeader ?? existing?.is_leader ?? false }
          : link));
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const next = nextLinks.find(
        (link) => link.user_id === memberId && link.nucleo_id === nucleoId);
      const { error } = await supabase.rpc('set_nucleo_member', {
        p_user_id: memberId,
        p_nucleo_id: nucleoId,
        p_is_member: patch.member,
        p_is_primary: next?.is_primary ?? false,
        p_is_leader: next?.is_leader ?? false,
      });
      if (error) { toast(hierarchyWriteError(error.message), 'erro'); return false; }
    }
    applyHierarchy({ ...hierarchyRef.current, nucleoMembers: nextLinks });
    toast(patch.member
      ? `Vínculo com o núcleo ${nucleo.name} salvo.`
      : `Vínculo com o núcleo ${nucleo.name} removido.`);
    return true;
  }, [mode, actorMember, toast, applyHierarchy, hierarchyWriteError]);

  const setNucleoLeader = useCallback(async (
    nucleoId: string, memberId: string,
  ): Promise<boolean> => {
    const actor = actorMember();
    if (!canManageNucleos(actor, dataRef.current.subsystems)) {
      toast('Liderança de núcleo só é nomeada pela Capitania, pela Vice-capitania ou pelo Gerente de Gestão.', 'erro');
      return false;
    }
    if (actor?.id === memberId) {
      toast('Você não pode se nomear líder de núcleo. Peça a Capitania, à Vice-capitania ou ao Gerente de Gestão.', 'erro');
      return false;
    }
    const nucleo = hierarchyRef.current.gestaoNucleos.find((n) => n.id === nucleoId);
    const target = dataRef.current.members.find((m) => m.id === memberId);
    if (!nucleo || !target || target.status !== 'ativo') {
      toast('Nomeie uma pessoa ativa da equipe para liderar o núcleo.', 'erro');
      return false;
    }
    const gestao = dataRef.current.subsystems.find(isGestaoSubsystem);
    if (!gestao || !isPrimarySubsystem(target, gestao.id)
      || singleRoleOf(target) === 'trainee') {
      toast('Liderança de núcleo só para quem tem Gestão como subsistema principal e não é trainee. Participação em núcleo continua permitida.', 'erro');
      return false;
    }
    const links = singleNucleoLinks(hierarchyRef.current.nucleoMembers);
    const current = links.find((link) => link.user_id === memberId);
    if (current && current.nucleo_id !== nucleoId
      && isNucleoLeader(target, current.nucleo_id, links,
        dataRef.current.subsystems)
      && !dataRef.current.members.some((m) => m.id !== memberId
        && isNucleoLeader(m, current.nucleo_id, links,
          dataRef.current.subsystems))) {
      const currentName = hierarchyRef.current.gestaoNucleos
        .find((n) => n.id === current.nucleo_id)?.name ?? 'atual';
      toast(`O núcleo ${currentName} ficaria sem liderança. Nomeie a próxima pessoa líder antes de mover ${(target.display_name || target.full_name)}.`, 'erro');
      return false;
    }
    // Nomear liderança move a pessoa para este núcleo, o único dela.
    // A liderança anterior deste núcleo sai do papel e continua nele.
    const nextLinks = replacePrimaryNucleoLinks(links, memberId, nucleoId)
      .map((link) => {
        if (link.user_id === memberId) return { ...link, is_leader: true };
        if (link.nucleo_id === nucleoId) return { ...link, is_leader: false };
        return link;
      });
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('set_nucleo_leader', {
        p_nucleo_id: nucleoId, p_user_id: memberId,
      });
      if (error) { toast(hierarchyWriteError(error.message), 'erro'); return false; }
    }
    applyHierarchy({ ...hierarchyRef.current, nucleoMembers: nextLinks });
    toast(`Liderança do núcleo ${nucleo.name} atualizada.`);
    return true;
  }, [mode, actorMember, toast, applyHierarchy, hierarchyWriteError]);


  const selectDemoProfile = useCallback((memberId: string) => {
    if (userRef.current !== memberId) {
      setSelectedSeasonId(null);
      setSelectedPrototypeId(null);
    }
    setCurrentUserId(memberId);
    if (mode === 'demo') persistDemo(dataRef.current, memberId);
  }, [mode, persistDemo]);

  const canManageSeasons = useCallback(() => (
    can(actorMember(), 'members.approve')
    || can(actorMember(), 'admin.access')
  ), [actorMember]);

  const saveSeason = useCallback(async (
    input: SeasonInput & { id?: string | null; archived?: boolean },
  ): Promise<string | null> => {
    if (!canManageSeasons()) {
      toast('Sem permissão para gerenciar temporadas. Temporadas são do comando e do selo técnico.', 'erro');
      return null;
    }
    const check = validateSeasonInput(dataRef.current.seasons, {
      name: input.name, year: input.year,
      startsAt: input.starts_at, endsAt: input.ends_at,
    }, input.id ?? null);
    if (!check.ok) { toast(check.error, 'erro'); return null; }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { data: row, error } = await supabase.rpc('save_season', {
        p_id: input.id ?? null,
        p_name: check.value.name,
        p_year: check.value.year,
        p_starts_at: check.value.starts_at,
        p_ends_at: check.value.ends_at,
        p_archived: Boolean(input.archived),
      });
      if (error) {
        toast(/save_season|schema cache|function/i.test(error.message)
          ? 'Temporadas oficiais exigem a migration 0052 neste ambiente. Nada foi gravado.'
          : friendlyMemberSaveError(error.message), 'erro');
        return null;
      }
      const saved = (Array.isArray(row) ? row[0] : row) as Rec;
      const seasons = dataRef.current.seasons.some((x) => x.id === saved.id)
        ? dataRef.current.seasons.map((x) => (
          x.id === saved.id ? { ...x, ...saved } : x))
        : [saved, ...dataRef.current.seasons];
      applyData({ ...dataRef.current, seasons } as HubData);
      return String(saved.id);
    }
    const existing = input.id
      ? dataRef.current.seasons.find((x) => x.id === input.id) : undefined;
    if (input.id && !existing) {
      toast('Temporada não encontrada.', 'erro');
      return null;
    }
    const saved = {
      ...(existing ?? { id: uid('seas'), is_current: false }),
      ...check.value,
      archived_at: input.archived
        ? existing?.archived_at ?? new Date().toISOString() : null,
      created_by: existing?.created_by ?? userRef.current,
      updated_at: new Date().toISOString(),
    };
    applyData({
      ...dataRef.current,
      seasons: existing
        ? dataRef.current.seasons.map((x) => (x.id === saved.id ? saved : x))
        : [saved, ...dataRef.current.seasons],
    } as HubData);
    return saved.id;
  }, [mode, applyData, toast, canManageSeasons]);

  const mergeSeasons = useCallback(async (
    keepId: string, mergeId: string,
  ): Promise<boolean> => {
    if (!canManageSeasons()) {
      toast('Sem permissão para gerenciar temporadas. Temporadas são do comando e do selo técnico.', 'erro');
      return false;
    }
    if (keepId === mergeId) {
      toast('Escolha duas temporadas diferentes para fundir.', 'erro');
      return false;
    }
    const keep = dataRef.current.seasons.find((x) => x.id === keepId);
    const merged = dataRef.current.seasons.find((x) => x.id === mergeId);
    if (!keep || !merged) {
      toast('Temporada não encontrada.', 'erro');
      return false;
    }
    if (keep.archived_at) {
      toast('A temporada que fica está arquivada. Desarquive antes de fundir.', 'erro');
      return false;
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('merge_seasons', {
        p_keep_id: keepId, p_merge_id: mergeId,
      });
      if (error) {
        toast(/merge_seasons|schema cache|function/i.test(error.message)
          ? 'Fusão de temporadas exige a migration 0052 neste ambiente. Nada foi movido.'
          : friendlyMemberSaveError(error.message), 'erro');
        return false;
      }
      await refreshCollections(['seasons', 'prototypes', 'members']);
      return true;
    }
    applyData({
      ...dataRef.current,
      prototypes: dataRef.current.prototypes.map((proto) => (
        proto.season_id === mergeId ? { ...proto, season_id: keepId } : proto)),
      members: dataRef.current.members.map((member) => (
        member.entry_season_id === mergeId
          ? { ...member, entry_season_id: keepId } : member)),
      seasons: dataRef.current.seasons.map((season) => (
        season.id === mergeId
          ? {
            ...season, is_current: false,
            archived_at: season.archived_at ?? new Date().toISOString(),
          }
          : season)),
    } as HubData);
    return true;
  }, [mode, applyData, toast, canManageSeasons, refreshCollections]);


  const saveTrajectoryEntry = useCallback(async (
    input: TrajectoryInput & { id?: string | null; member_id: string },
  ): Promise<string | null> => {
    if (!canEditTrajectory(actorMember(), input.member_id)) {
      toast('Trajetória é cadastrada pela própria pessoa. Capitania e Vice-capitania podem corrigir.', 'erro');
      return null;
    }
    const check = validateTrajectoryInput(input);
    if (check) { toast(check, 'erro'); return null; }
    const clean = {
      month: input.month,
      year: input.year,
      role_label: input.role_label.trim(),
      // Marco antigo só de Piloto segue Piloto mesmo sem a marca
      // vir do formulário, até a pessoa escolher o cargo da época.
      is_pilot: Boolean(input.is_pilot)
        || input.role_label.trim().toLowerCase() === 'piloto',
      subsystem_id: input.subsystem_id ?? null,
      nucleo_id: input.nucleo_id ?? null,
      description: input.description?.trim() || null,
      is_current: Boolean(input.is_current),
    };
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { data: row, error } = await supabase.rpc(
        'save_member_trajectory_entry', {
          p_id: input.id ?? null,
          p_member_id: input.member_id,
          p_month: clean.month,
          p_year: clean.year,
          p_role_label: clean.role_label,
          p_subsystem_id: clean.subsystem_id,
          p_nucleo_id: clean.nucleo_id,
          p_description: clean.description,
          p_is_current: clean.is_current,
          p_is_pilot: clean.is_pilot,
        });
      if (error) {
        toast(/save_member_trajectory_entry|schema cache|function|member_trajectory/i.test(error.message)
          ? MISSING_0059_MESSAGE
          : friendlyMemberSaveError(error.message), 'erro');
        return null;
      }
      const saved = (Array.isArray(row) ? row[0] : row) as Rec;
      // A RPC desmarca o atual anterior na mesma transação; o
      // espelho local repete para a tela não mostrar dois atuais.
      const entries = dataRef.current.member_trajectory
        .map((entry) => (clean.is_current
          && entry.member_id === input.member_id
          && entry.id !== saved.id
          ? { ...entry, is_current: false }
          : entry));
      const member_trajectory = entries.some((x) => x.id === saved.id)
        ? entries.map((x) => (x.id === saved.id ? { ...x, ...saved } : x))
        : [saved, ...entries];
      applyData({ ...dataRef.current, member_trajectory } as HubData);
      return String(saved.id);
    }
    const existing = input.id
      ? dataRef.current.member_trajectory.find((x) => x.id === input.id)
      : undefined;
    if (input.id && (!existing || existing.member_id !== input.member_id)) {
      toast('Marco de trajetória não encontrado.', 'erro');
      return null;
    }
    const now = new Date().toISOString();
    const saved = {
      ...(existing ?? {
        id: uid('traj'), member_id: input.member_id,
        created_by: userRef.current, created_at: now,
      }),
      ...clean,
      updated_by: userRef.current,
      updated_at: now,
    };
    applyData({
      ...dataRef.current,
      member_trajectory: dataRef.current.member_trajectory
        .map((entry) => (clean.is_current
          && entry.member_id === input.member_id
          && entry.id !== saved.id
          ? { ...entry, is_current: false }
          : entry))
        .filter((entry) => entry.id !== saved.id)
        .concat(saved),
    } as HubData);
    return saved.id;
  }, [mode, applyData, toast, actorMember]);

  const deleteTrajectoryEntry = useCallback(async (
    id: string,
  ): Promise<boolean> => {
    const existing = dataRef.current.member_trajectory
      .find((entry) => entry.id === id);
    if (mode === 'demo' && !existing) {
      toast('Marco de trajetória não encontrado.', 'erro');
      return false;
    }
    if (existing && !canEditTrajectory(actorMember(), existing.member_id)) {
      toast('Trajetória é cadastrada pela própria pessoa. Capitania e Vice-capitania podem corrigir.', 'erro');
      return false;
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc(
        'delete_member_trajectory_entry', { p_id: id });
      if (error) {
        toast(/delete_member_trajectory_entry|schema cache|function|member_trajectory/i.test(error.message)
          ? MISSING_0056_MESSAGE
          : friendlyMemberSaveError(error.message), 'erro');
        return false;
      }
    }
    applyData({
      ...dataRef.current,
      member_trajectory: dataRef.current.member_trajectory
        .filter((entry) => entry.id !== id),
    } as HubData);
    return true;
  }, [mode, applyData, toast, actorMember]);

  const approveRegistration = useCallback(async (
    userId: string, roleSlug: RoleSlug, subsystemId?: string | null,
    nucleoId?: string | null,
  ): Promise<boolean> => {
    if (mode !== 'supabase') {
      toast('Demo: aprovação exige Supabase conectado.', 'erro');
      return false;
    }
    // Aprovação é poder do comando (members.approve: Capitania e
    // Vice-capitania), nunca do selo técnico. A tela só oferece cargo
    // concedível e o servidor repete a trava na RPC.
    if (!can(actorMember(), 'members.approve')) {
      toast('Aprovar cadastro é poder da Capitania e da Vice-capitania. O selo de Administrador não aprova cadastro nem concede cargo.', 'erro');
      return false;
    }
    if (!canGrantRole(actorMember()?.roles ?? [], roleSlug)) {
      toast(grantRefusalMessage(roleSlug), 'erro');
      return false;
    }
    const nucleoError = validateGestaoNucleoSelection({
      role: roleSlug,
      subsystemIds: subsystemId ? [subsystemId] : [],
      subsystems: dataRef.current.subsystems,
      nucleoId: nucleoId ?? null,
      nucleos: hierarchyRef.current.gestaoNucleos.length
        ? hierarchyRef.current.gestaoNucleos : undefined,
    });
    if (nucleoError) { toast(nucleoError, 'erro'); return false; }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return false;
    // Contrato 0038: p_nucleo_id opcional no fim, null sem seleção.
    const { error } = await supabase.rpc('approve_registration', {
      p_user_id: userId, p_role_slug: normalizeRoleSlug(roleSlug),
      p_subsystem_id: subsystemId ?? null,
      p_nucleo_id: nucleoId ?? null,
    });
    if (error) {
      // Código e mensagem crus ficam no console para diagnóstico; a
      // tela mostra a recusa em português da RPC. Fila desatualizada
      // (conta já aprovada, recusada ou criada por administrador em
      // outra tela) atualiza a fila em vez de repetir o erro seco.
      console.error(
        `approve_registration: ${error.code ?? 'sem código'} ${error.message}`);
      if (/cadastro pendente não encontrado|já existe perfil/i
        .test(error.message)) {
        await refreshCollections([
          'members', 'hierarchy', 'pending_registrations',
        ]);
        toast('Este cadastro não está mais na fila: a conta já foi aprovada, recusada ou criada por um administrador. A fila foi atualizada, confira em Membros.', 'erro');
        return false;
      }
      toast(isMissingNucleoRpc(error)
        ? MISSING_0038_MESSAGE
        : `Erro ao aprovar: ${friendlyMemberSaveError(error.message)}`,
      'erro');
      return false;
    }
    toast('Cadastro aprovado: perfil criado.');
    await refreshCollections([
      'members', 'hierarchy', 'pending_registrations',
      'member_completeness', 'member_birthdays', 'notifications',
    ]);
    return true;
  }, [mode, toast, refreshCollections, actorMember]);

  const rejectRegistration = useCallback(async (userId: string): Promise<boolean> => {
    if (mode !== 'supabase') {
      toast('Demo: recusa exige Supabase conectado.', 'erro');
      return false;
    }
    if (!can(actorMember(), 'members.approve')) {
      toast('Recusar cadastro é poder da Capitania e da Vice-capitania. O selo de Administrador não decide entrada na equipe.', 'erro');
      return false;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return false;
    const { error } = await supabase.rpc('reject_registration', { p_user_id: userId });
    if (error) {
      console.error(
        `reject_registration: ${error.code ?? 'sem código'} ${error.message}`);
      if (/cadastro pendente não encontrado|já existe perfil/i
        .test(error.message)) {
        await refreshCollections([
          'members', 'hierarchy', 'pending_registrations',
        ]);
        toast('Este cadastro não está mais na fila: a conta já foi aprovada, recusada ou criada por um administrador. A fila foi atualizada, confira em Membros.', 'erro');
        return false;
      }
      toast(`Erro ao recusar: ${friendlyMemberSaveError(error.message)}`,
        'erro');
      return false;
    }
    toast('Cadastro recusado.');
    await refreshCollections(['pending_registrations']);
    return true;
  }, [mode, toast, refreshCollections, actorMember]);

  const signOut = useCallback(async () => {
    if (mode === 'supabase') {
      // Limpeza síncrona ANTES da rede: dado da sessão sai da memória
      // na hora e leitura em voo vence, mesmo se o signOut demorar.
      loadGuardRef.current.invalidate();
      clearSessionState();
      setLoading(false);
      await getSupabaseBrowserClient()?.auth.signOut();
    } else {
      setCurrentUserId(null);
      persistDemo(dataRef.current, null);
    }
  }, [mode, persistDemo, clearSessionState]);

  const resetDemo = useCallback(() => {
    // Seed por import dinâmico (Fase 10), como na primeira carga demo.
    void (async () => {
      const { buildDemoData } = await import('./demo-data');
      const seed = buildDemoData();
      const seedHierarchy = demoHierarchy();
      const seedFence = demoScopeFence();
      setCurrentUserId(null);
      setData(seed);
      applyHierarchy(seedHierarchy);
      applyScopeFence(seedFence);
      persistDemo(seed, null, seedHierarchy, seedFence);
      toast('Dados [DEMO] restaurados.');
    })();
  }, [persistDemo, toast, applyHierarchy, applyScopeFence]);

  // Troca do modo da cerca: só Capitania com selo técnico, confirmada
  // na tela com a consequência declarada. No Supabase quem grava é a
  // RPC do contrato, com auditoria; sem a RPC, recusa declarada.
  const setScopeFenceMode = useCallback(async (nextMode: ScopeFenceMode) => {
    const actor = actorMember();
    if (!canToggleScopeFence(actor)) {
      toast(scopeFenceToggleRefusal(actor), 'erro');
      return false;
    }
    const fence = scopeFenceRef.current;
    if (!fence.available || !fence.mode) {
      toast(SCOPE_FENCE_MISSING_NOTICE, 'erro');
      return false;
    }
    if (fence.mode === nextMode) return true;
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) { toast('Supabase indisponível.', 'erro'); return false; }
      const { error } = await supabase.rpc('set_scope_fence_mode', {
        p_mode: nextMode,
      });
      if (error) {
        toast(/set_scope_fence_mode|scope_fence|schema cache|does not exist|42P01|PGRST|Could not find the function/i.test(error.message)
          ? SCOPE_FENCE_MISSING_NOTICE
          : scopeFenceErrorText(error.message)
            ?? `Não foi possível trocar o modo da cerca: ${error.message}`, 'erro');
        return false;
      }
      await refreshCollections(['scope_fence']);
    } else {
      applyScopeFence({
        ...fence,
        mode: nextMode,
        updatedBy: userRef.current,
        updatedAt: new Date().toISOString(),
      });
    }
    toast(nextMode === 'trava'
      ? 'Trava dura ligada. Escrita fora de escopo passa a ser recusada.'
      : 'Modo aviso ligado. Escrita fora de escopo volta a ser aceita e registrada.');
    return true;
  }, [mode, toast, actorMember, refreshCollections, applyScopeFence]);

  // Contexto memoizado (OR4): identidade estável entre renders que
  // não mudam dado nem função, para os consumidores não
  // re-renderizarem por objeto novo a cada render do provider.
  const value = useMemo<HubContextValue>(() => ({
    mode, data, loading, loadError, currentUser,
    gestaoNucleos: hierarchy.gestaoNucleos,
    nucleoMembers: hierarchy.nucleoMembers,
    systemAdminIds: hierarchy.systemAdminIds,
    hierarchyAvailable: hierarchy.available,
    hierarchyNotice: hierarchy.notice,
    scopeFence, setScopeFenceMode,
    roleChangeRequests: roleChangeRequestsState.requests,
    roleChangeRequestsAvailable: roleChangeRequestsState.available,
    roleChangeRequestsNotice: roleChangeRequestsState.notice,
    requestRoleChange, decideRoleChangeRequest, cancelRoleChangeRequest,
    setSystemAdmin, setPilotFunction, setMemberHidden, setNucleoMembership, setNucleoLeader,
    authUserId: mode === 'supabase' ? currentUserId : null,
    pendingRegistrations, approveRegistration, rejectRegistration,
    selectedSeasonId, selectedPrototypeId,
    setSelectedSeasonId, setSelectedPrototypeId,
    selectDemoProfile, signOut, resetDemo,
    addRecord, addRecordReturning, updateRecord, removeRecord, inventoryMove, deleteInventoryItem, adoptIdea, importRicIdeas, recordRicDecision, scheduleRicPresentation, addRicFeedback, createProjectFromIdea, assignRoles, saveSeason, mergeSeasons, saveTrajectoryEntry, deleteTrajectoryEntry,
    saveMemberRecordPartial,
    logSensitiveAccess, loadMemberSensitive,
    loadMembersSensitiveForExport, loadSensitiveAccessLogs,
    checkImportDuplicates,
    toast, refresh: loadSupabase, refreshCollections,
    loadedCollections, ensureCollections, collectionLoadState,
    collectionLoadInfo,
  }), [
    mode, data, loading, loadError, currentUser, hierarchy, scopeFence,
    setScopeFenceMode, roleChangeRequestsState, requestRoleChange,
    decideRoleChangeRequest, cancelRoleChangeRequest, setSystemAdmin,
    setPilotFunction, setMemberHidden, setNucleoMembership, setNucleoLeader,
    currentUserId, pendingRegistrations, approveRegistration,
    rejectRegistration, selectedSeasonId, selectedPrototypeId,
    selectDemoProfile, signOut, resetDemo, addRecord,
    addRecordReturning, updateRecord, removeRecord, inventoryMove,
    deleteInventoryItem, adoptIdea, importRicIdeas, recordRicDecision, scheduleRicPresentation, addRicFeedback, createProjectFromIdea, assignRoles, saveSeason, mergeSeasons, saveTrajectoryEntry, deleteTrajectoryEntry,
    saveMemberRecordPartial, logSensitiveAccess, loadMemberSensitive,
    loadMembersSensitiveForExport, loadSensitiveAccessLogs,
    checkImportDuplicates, toast, loadSupabase, refreshCollections,
    loadedCollections, ensureCollections, collectionLoadState,
    collectionLoadInfo,
  ]);

  return (
    <HubContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-4 left-1/2 z-[90] flex w-full max-w-md -translate-x-1/2 flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'erro' ? 'alert' : 'status'}
            className={`pointer-events-auto w-full rounded-xl border px-4 py-3 text-sm shadow-lg ${
              t.kind === 'erro'
                ? 'border-red-500/50 bg-red-950 text-red-100'
                : 'border-calango/50 bg-carbon-850 text-neutral-100'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </HubContext.Provider>
  );
}
