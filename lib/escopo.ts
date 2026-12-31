// Cerca de escopo da hierarquia (onda H3): lógica pura da interface.
//
// A regra espelha a proposta aprovada: Capitania e Vice-capitania
// escrevem na equipe toda; Gerente e Líder comandam só o subsistema
// principal e participam dos secundários sem aprovar nem excluir
// como liderança; Membro escreve nos subsistemas dele e nas próprias
// tarefas; os núcleos de Gestão mandam nas áreas fechadas deles
// (Financeiro, Recursos Humanos, Patrocínios, Marketing, Planejamento
// e Qualidade); exceções são tarefa atribuída, compra ligada, situação
// de emergência, próprio registro e retirada ou devolução de estoque.
//
// Esta camada só declara escopo e traduz aviso e recusa. Quem grava o
// aviso e quem recusa na trava dura é o banco. Sem a tabela da cerca
// neste ambiente, a interface declara a falta e não promete registro
// que não existe. O núcleo dono da área fechada escreve também em
// registro ligado a outro subsistema (lançamento com subsistema de
// Freios pelo Financeiro, ficha de membro de Freios pelo RH), igual ao
// banco; a exceção parcial é criar compra para outro subsistema.
//
// Contrato com o banco (migrations 0035 e 0036):
// - scope_fence_settings: linha única legível por pessoa autenticada,
//   com mode em ('aviso', 'trava'), updated_by e updated_at.
// - scope_fence_warnings: id, actor_id, area, action, record_id,
//   record_label, subsystem_id, nucleo_id, created_at. Leitura só para
//   Capitania e Vice-capitania. Escrita só pelo banco, na mesma
//   transação da ação fora de escopo em modo aviso.
// - set_scope_fence_mode(p_mode text): troca o modo, só para quem é
//   Capitania e tem o selo técnico, com auditoria da troca.
// A leitura tolera nomes vizinhos de coluna para a interface não
// quebrar se a frente do banco escolher um sinônimo, mas o contrato
// acima é o que esta frente pede.

import {
  isCommand, isGestaoSubsystem, normalizedRoles, primarySubsystemIdOf, singleRoleOf,
} from './hierarquia';
import type { GestaoNucleo, NucleoMember, Subsystem } from './types';

export type ScopeArea =
  | 'projeto' | 'tarefa' | 'compra' | 'estoque' | 'engenharia'
  | 'qualidade' | 'membros' | 'patrocinio' | 'comunicado'
  | 'conhecimento' | 'financeiro' | 'oficina' | 'seletivo'
  | 'calendario' | 'prototipo';

export const SCOPE_AREA_LABELS: Record<ScopeArea, string> = {
  projeto: 'Projeto',
  tarefa: 'Tarefa',
  compra: 'Compra',
  estoque: 'Estoque',
  engenharia: 'Engenharia',
  qualidade: 'Qualidade',
  membros: 'Membros',
  patrocinio: 'Patrocínio',
  comunicado: 'Comunicado',
  conhecimento: 'Conhecimento',
  financeiro: 'Financeiro',
  oficina: 'Oficina e ferramentas',
  seletivo: 'Processo seletivo',
  calendario: 'Calendário',
  prototipo: 'Protótipo',
};

export type ScopeAction =
  | 'criar' | 'editar' | 'excluir' | 'mover' | 'aprovar' | 'registrar';

export type ScopeFenceMode = 'aviso' | 'trava';

export interface ScopeActor {
  id?: string;
  roles?: readonly string[] | null;
  status?: string;
  subsystem_ids?: readonly string[] | null;
  primary_subsystem_id?: string | null;
  nucleo_ids?: readonly string[] | null;
  primary_nucleo_id?: string | null;
  nucleo_leader_ids?: readonly string[] | null;
  isSystemAdmin?: boolean;
  is_system_admin?: boolean;
}

export interface ScopeTarget {
  area: ScopeArea;
  action?: ScopeAction;
  /** Subsistema do registro. Ausente ou null é registro da equipe. */
  subsystemId?: string | null;
  /** Núcleo de Gestão do registro, quando o registro tiver núcleo. */
  nucleoId?: string | null;
  /** Subsistemas da pessoa alvo, na área de membros. */
  targetSubsystemIds?: readonly string[];
  /** Subsistema principal da pessoa alvo, na área de membros. */
  targetPrimarySubsystemId?: string | null;
  /** Dono do registro: autor, solicitante ou a própria ficha. */
  ownerId?: string | null;
  /** Responsáveis da tarefa ligada ao registro. */
  assigneeIds?: readonly string[];
  /** Subsistema da tarefa ou do projeto ligado, na compra ligada. */
  linkedSubsystemId?: string | null;
  /** Situação de emergência declarada na tela. */
  emergency?: boolean;
  /** Tipo da movimentação de estoque, quando a área é estoque. */
  inventoryMoveType?: string | null;
}

export interface ScopeContext {
  subsystems?: readonly Subsystem[];
  nucleos?: readonly GestaoNucleo[];
  nucleoMembers?: readonly NucleoMember[];
}

export type ScopeReason =
  | 'comando'
  | 'proprio_subsistema'
  | 'participacao_subsistema'
  | 'proprio_nucleo'
  | 'nucleo_da_area'
  | 'gerente_de_gestao'
  | 'equipe'
  | 'tarefa_atribuida'
  | 'compra_ligada'
  | 'emergencia'
  | 'proprio_registro'
  | 'retirada_estoque'
  | 'fora_de_escopo';

export interface ScopeEvaluation {
  inScope: boolean;
  reason: ScopeReason;
  /** De quem é o registro: subsistema, núcleo ou equipe toda. */
  scopeLabel: string;
  /** Escopo de escrita da pessoa, em texto curto. */
  actorScopeLabel: string;
}

export interface ScopeFenceWarning {
  id: string;
  actorId: string | null;
  area: string;
  action: string | null;
  recordId: string | null;
  recordLabel: string | null;
  subsystemId: string | null;
  nucleoId: string | null;
  createdAt: string | null;
}

export interface ScopeFenceState {
  /** null quando a cerca ainda não existe neste ambiente. */
  mode: ScopeFenceMode | null;
  available: boolean;
  notice: string | null;
  warnings: ScopeFenceWarning[];
  updatedBy: string | null;
  updatedAt: string | null;
}

export const SCOPE_FENCE_MISSING_NOTICE =
  'A cerca de escopo ainda não está ativa neste ambiente. Vale a permissão do seu cargo e nenhuma ação fica registrada como aviso de cerca até a ativação.';

export const EMPTY_SCOPE_FENCE: ScopeFenceState = {
  mode: null,
  available: false,
  notice: SCOPE_FENCE_MISSING_NOTICE,
  warnings: [],
  updatedBy: null,
  updatedAt: null,
};

// ---------------------------------------------------------------------------
// Núcleos de Gestão por área fechada.
// ---------------------------------------------------------------------------

export type NucleoKind =
  | 'recursos_humanos' | 'patrocinios' | 'marketing' | 'financeiro'
  | 'planejamento' | 'qualidade';

export const NUCLEO_KIND_LABELS: Record<NucleoKind, string> = {
  recursos_humanos: 'Recursos Humanos',
  patrocinios: 'Patrocínios e Parcerias',
  marketing: 'Marketing, Comunicação e Eventos',
  financeiro: 'Financeiro, Compras e Logística',
  planejamento: 'Planejamento Estratégico e Gestão de Projetos',
  qualidade: 'Qualidade, Processos e Gestão do Conhecimento',
};

/** Área fechada de cada núcleo. Fora destas áreas vale o cargo normal. */
const AREA_NUCLEO: Partial<Record<ScopeArea, NucleoKind>> = {
  financeiro: 'financeiro',
  compra: 'financeiro',
  patrocinio: 'patrocinios',
  comunicado: 'marketing',
  calendario: 'marketing',
  membros: 'recursos_humanos',
  seletivo: 'recursos_humanos',
  conhecimento: 'qualidade',
  qualidade: 'qualidade',
};

function fold(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function nucleoKindOf(
  nucleo: { name?: string; slug?: string } | null | undefined,
): NucleoKind | null {
  if (!nucleo) return null;
  const text = fold(`${nucleo.slug ?? ''} ${nucleo.name ?? ''}`);
  if (/recursos humanos|rh\b/.test(text)) return 'recursos_humanos';
  if (/patrocin|parceria/.test(text)) return 'patrocinios';
  if (/marketing|comunicacao|eventos/.test(text)) return 'marketing';
  if (/financeiro|compras|logistica/.test(text)) return 'financeiro';
  if (/planejamento|gestao de projetos/.test(text)) return 'planejamento';
  if (/qualidade|processos|conhecimento/.test(text)) return 'qualidade';
  return null;
}

function actorNucleoIds(
  actor: ScopeActor | null | undefined,
  ctx: ScopeContext,
): string[] {
  // Um núcleo por pessoa (0079): resíduo antigo não abre área do
  // núcleo secundário. Vínculo do banco manda; sem ele, o principal
  // declarado, depois o primeiro da lista.
  if (actor?.id) {
    const links = (ctx.nucleoMembers ?? [])
      .filter((link) => link.user_id === actor.id)
      .sort((a, b) => Number(b.is_primary) - Number(a.is_primary)
        || Number(b.is_leader) - Number(a.is_leader)
        || a.nucleo_id.localeCompare(b.nucleo_id));
    if (links.length) return [links[0].nucleo_id];
  }
  const declared = actor?.primary_nucleo_id ?? actor?.nucleo_ids?.[0];
  return declared ? [declared] : [];
}

function actorNucleoKinds(
  actor: ScopeActor | null | undefined,
  ctx: ScopeContext,
): NucleoKind[] {
  const ids = new Set(actorNucleoIds(actor, ctx));
  const kinds: NucleoKind[] = [];
  for (const nucleo of ctx.nucleos ?? []) {
    // Núcleo inativo não dá escrita de área, igual ao banco.
    if (!ids.has(nucleo.id) || nucleo.is_active === false) continue;
    const kind = nucleoKindOf(nucleo);
    if (kind && !kinds.includes(kind)) kinds.push(kind);
  }
  return kinds;
}

function gestaoSubsystemId(ctx: ScopeContext): string | null {
  return (ctx.subsystems ?? []).find(isGestaoSubsystem)?.id ?? null;
}

function subsystemName(
  id: string | null | undefined,
  ctx: ScopeContext,
): string | null {
  if (!id) return null;
  return (ctx.subsystems ?? []).find((s) => s.id === id)?.name ?? null;
}

function nucleoName(
  id: string | null | undefined,
  ctx: ScopeContext,
): string | null {
  if (!id) return null;
  return (ctx.nucleos ?? []).find((n) => n.id === id)?.name ?? null;
}

/** Escopo de escrita da pessoa, para a tela declarar dos dois lados. */
export function actorScopeLabel(
  actor: ScopeActor | null | undefined,
  ctx: ScopeContext = {},
): string {
  if (!actor) return 'sem sessão';
  const single = singleRoleOf(actor);
  const roles: string[] = single ? [single] : normalizedRoles(actor);
  if (isCommand(actor)) return 'equipe toda';
  const primaryId = primarySubsystemIdOf(actor);
  const names = (actor.subsystem_ids ?? []).map((id) => {
    const name = subsystemName(id, ctx);
    if (!name) return null;
    return id === primaryId ? name : `${name} (participação)`;
  }).filter((name): name is string => Boolean(name));
  const nucleoNames = actorNucleoKinds(actor, ctx)
    .map((kind) => NUCLEO_KIND_LABELS[kind]);
  const parts = [...new Set([...names, ...nucleoNames])];
  if (parts.length) return parts.join(', ');
  if (roles.includes('orientador')) return 'consulta e orientação';
  if (roles.includes('trainee')) return 'aprendizagem, sem escrita operacional';
  return 'sem subsistema vinculado';
}

function scopeLabelOf(target: ScopeTarget, ctx: ScopeContext): string {
  const nucleo = nucleoName(target.nucleoId, ctx);
  if (nucleo) return `núcleo ${nucleo}`;
  const subsystem = subsystemName(target.subsystemId, ctx);
  if (subsystem) return subsystem;
  if (target.targetSubsystemIds?.length) {
    const names = target.targetSubsystemIds
      .map((id) => subsystemName(id, ctx))
      .filter((name): name is string => Boolean(name));
    if (names.length) return names.join(', ');
  }
  if (target.subsystemId) return 'subsistema do registro';
  const kind = AREA_NUCLEO[target.area];
  if (kind) return `equipe toda, área do núcleo ${NUCLEO_KIND_LABELS[kind]}`;
  return 'equipe toda';
}

/**
 * Avalia se a escrita está dentro do escopo da pessoa. Permissão do
 * cargo é outra camada (lib/permissions.ts): aqui só entra a cerca.
 * Trainee e Orientador não ganham escrita operacional pela cerca,
 * exceto comunicado do Orientador e o próprio registro.
 */
export function evaluateScope(
  actor: ScopeActor | null | undefined,
  target: ScopeTarget,
  ctx: ScopeContext = {},
): ScopeEvaluation {
  const scopeLabel = scopeLabelOf(target, ctx);
  const mine = actorScopeLabel(actor, ctx);
  const done = (inScope: boolean, reason: ScopeReason): ScopeEvaluation => ({
    inScope, reason, scopeLabel, actorScopeLabel: mine,
  });
  if (!actor || (actor.status && actor.status !== 'ativo')) {
    return done(false, 'fora_de_escopo');
  }
  const single = singleRoleOf(actor);
  const roles: string[] = single ? [single] : normalizedRoles(actor);
  const action = target.action ?? 'editar';
  const ownSubsystems = new Set(actor.subsystem_ids ?? []);
  const primaryId = primarySubsystemIdOf(actor);
  const leadershipRole = roles.includes('gerente')
    || roles.includes('lider_subsistema');
  const gestaoId = gestaoSubsystemId(ctx);
  const isGestaoMember = Boolean(gestaoId && ownSubsystems.has(gestaoId));
  // Trainee nunca escreve por núcleo, mesmo vinculado para treinar,
  // igual ao actor_in_nucleo do banco.
  const nucleoKinds = roles.includes('trainee')
    ? [] : actorNucleoKinds(actor, ctx);
  const areaKind = AREA_NUCLEO[target.area];

  // Comando escreve na equipe toda, em qualquer área.
  if (isCommand(actor)) return done(true, 'comando');

  // Emergência declarada: agir primeiro, conferir depois.
  if (target.emergency) return done(true, 'emergencia');

  // Próprio registro: a própria ficha, o próprio artigo, a própria
  // solicitação já criada. Criar registro novo em outro subsistema
  // não vira próprio só porque a pessoa é a autora.
  if (target.ownerId && actor.id && target.ownerId === actor.id
    && action !== 'criar') {
    return done(true, 'proprio_registro');
  }
  if (target.area === 'membros' && target.ownerId
    && actor.id && target.ownerId === actor.id) {
    return done(true, 'proprio_registro');
  }

  const operational = roles.some((role) => [
    'gerente', 'lider_subsistema', 'membro',
  ].includes(role));

  // Retirada, devolução e entrada de estoque são livres entre
  // subsistemas para quem movimenta. Cadastro, ajuste e exclusão de
  // item seguem a cerca normal abaixo.
  if (target.area === 'estoque' && operational
    && ['retirada', 'devolucao', 'entrada', 'reserva']
      .includes(target.inventoryMoveType ?? '')) {
    return done(true, 'retirada_estoque');
  }

  // Tarefa atribuída à pessoa, mesmo de outro subsistema: mover e
  // concluir a própria tarefa é exceção. Criar tarefa nova em outro
  // subsistema se atribuindo não é.
  if (target.area === 'tarefa' && operational && action !== 'criar'
    && actor.id && (target.assigneeIds ?? []).includes(actor.id)) {
    return done(true, 'tarefa_atribuida');
  }

  // Compra ligada: compra da tarefa ou do projeto do subsistema da
  // pessoa, ou da tarefa atribuída a ela, acompanha o trabalho dela.
  if (target.area === 'compra' && operational) {
    const linkedOwn = Boolean(target.linkedSubsystemId
      && ownSubsystems.has(target.linkedSubsystemId));
    const assigned = Boolean(actor.id
      && (target.assigneeIds ?? []).includes(actor.id));
    if ((linkedOwn || assigned) && action !== 'aprovar') {
      return done(true, 'compra_ligada');
    }
  }

  // Orientador publica comunicado e calendário, sem escrita
  // operacional. Trainee aprende e não escreve nestas áreas.
  if (roles.includes('orientador')
    && (target.area === 'comunicado' || target.area === 'calendario')) {
    return done(true, 'equipe');
  }
  if (!operational) return done(false, 'fora_de_escopo');

  // Gerente de Gestão comanda os seis núcleos: área fechada de Gestão
  // e registro do subsistema Gestão ou de qualquer núcleo estão no
  // escopo dele. Registro de outro subsistema, não.
  const isGestaoGerente = roles.includes('gerente') && primaryId === gestaoId;
  if (isGestaoGerente && (areaKind
    || (gestaoId && target.subsystemId === gestaoId)
    || target.nucleoId)) {
    return done(true, 'gerente_de_gestao');
  }

  // Núcleo da área fechada: Financeiro lança e aprova, Recursos
  // Humanos cuida de pessoas e seletivos, Patrocínios cuida de
  // patrocínio, Marketing publica, Qualidade cuida de qualidade e
  // conhecimento. A área é da equipe: vale também para registro
  // ligado a outro subsistema, porque quem cuida da área é o núcleo.
  // Compra é a exceção parcial: o núcleo Financeiro aprova e
  // acompanha compra de qualquer subsistema; pedir compra continua
  // sendo do subsistema que pede.
  if (areaKind && nucleoKinds.includes(areaKind)
    && !(target.area === 'compra' && action === 'criar'
      && target.subsystemId
      && !ownSubsystems.has(target.subsystemId))) {
    return done(true, 'nucleo_da_area');
  }

  // Marketing aberto: comunicado e calendário da equipe também são de
  // qualquer pessoa de Gestão, não só do núcleo de Marketing.
  if ((target.area === 'comunicado' || target.area === 'calendario')
    && isGestaoMember) {
    return done(true, 'equipe');
  }

  // Planejamento organiza projeto e tarefa de integração: registro
  // sem subsistema ou de Gestão. Apagar projeto de outro subsistema
  // continua fora.
  if ((target.area === 'projeto' || target.area === 'tarefa')
    && nucleoKinds.includes('planejamento')
    && action !== 'excluir'
    && (!target.subsystemId
      || (gestaoId && target.subsystemId === gestaoId))) {
    return done(true, 'nucleo_da_area');
  }

  // Registro ligado a núcleo: quem é do núcleo escreve nele.
  if (target.nucleoId && !roles.includes('trainee')
    && actorNucleoIds(actor, ctx).includes(target.nucleoId)) {
    return done(true, 'proprio_nucleo');
  }

  // Conhecimento é escrita da equipe para quem já escreve: artigo de
  // outro subsistema continua aberto, como a proposta prevê.
  if (target.area === 'conhecimento') return done(true, 'equipe');

  // Oficina sem subsistema do item fica fora da cerca.
  if (target.area === 'oficina' && !target.subsystemId) {
    return done(true, 'equipe');
  }

  // Subsistema principal é o único de comando. Secundário é
  // participação: trabalho comum continua dentro, aprovar e excluir
  // como Gerente ou Líder ficam fora. Membro participa de todos os
  // vínculos sem essa distinção de comando.
  if (target.subsystemId && ownSubsystems.has(target.subsystemId)) {
    if (target.subsystemId === primaryId || !leadershipRole) {
      return done(true, 'proprio_subsistema');
    }
    if (action === 'aprovar' || action === 'excluir') {
      return done(false, 'fora_de_escopo');
    }
    return done(true, 'participacao_subsistema');
  }
  if (target.area === 'membros') {
    const targetPrimary = target.targetPrimarySubsystemId
      ?? target.subsystemId
      ?? target.targetSubsystemIds?.[0] ?? null;
    if (leadershipRole) {
      if (targetPrimary && targetPrimary === primaryId) {
        return done(true, 'proprio_subsistema');
      }
    } else if (target.targetSubsystemIds?.some(
      (id) => ownSubsystems.has(id))) {
      return done(true, 'proprio_subsistema');
    }
  }

  return done(false, 'fora_de_escopo');
}

const REASON_TEXT: Partial<Record<ScopeReason, string>> = {
  comando: 'Capitania e Vice-capitania escrevem na equipe toda.',
  proprio_subsistema: 'Dentro do seu escopo.',
  participacao_subsistema: 'Participação neste subsistema. Liderança vale só no principal.',
  proprio_nucleo: 'Dentro do seu núcleo.',
  nucleo_da_area: 'Área do seu núcleo de Gestão.',
  gerente_de_gestao: 'Gerente de Gestão comanda os núcleos.',
  equipe: 'Escrita aberta para o seu cargo.',
  tarefa_atribuida: 'Tarefa atribuída a você, exceção da cerca.',
  compra_ligada: 'Compra ligada ao seu trabalho, exceção da cerca.',
  emergencia: 'Situação de emergência, exceção da cerca.',
  proprio_registro: 'Seu próprio registro, exceção da cerca.',
  retirada_estoque: 'Movimentação de estoque é livre entre subsistemas.',
};

/**
 * Texto curto que a tela mostra onde a pessoa escreve: de quem é o
 * registro, se está fora do escopo dela e o que acontece se continuar.
 * Em modo aviso a ação continua possível e fica registrada. Na trava
 * dura a ação será recusada. Sem a cerca neste ambiente, o texto diz
 * isso em vez de prometer registro.
 */
export function scopeNoticeText(
  evaluation: ScopeEvaluation,
  fence: Pick<ScopeFenceState, 'mode' | 'available'>,
  compact = false,
): string {
  const head = `Escopo: ${evaluation.scopeLabel}.`;
  if (evaluation.inScope) {
    // Compacto (formulário do Financeiro, L3): uma linha curta. Fora
    // de escopo o compacto encurta a frase, nunca a consequência.
    return compact
      ? `${head} Dentro do seu escopo.`
      : `${head} ${REASON_TEXT[evaluation.reason] ?? 'Dentro do seu escopo.'}`;
  }
  const outside = `${head} Fora do seu escopo (${evaluation.actorScopeLabel}).`;
  if (!fence.available || !fence.mode) {
    return compact
      ? `${outside} Cerca ainda não ativa neste ambiente: vale a permissão do cargo, sem registro de aviso.`
      : `${outside} A cerca ainda não está ativa neste ambiente, então vale a permissão do seu cargo e nada fica registrado como aviso.`;
  }
  if (fence.mode === 'trava') {
    return compact
      ? `${outside} Trava dura ativa: será recusada. Peça a quem é do subsistema ou à Capitania.`
      : `${outside} Com a trava dura ativa, esta ação será recusada. Peça a quem é do subsistema ou à Capitania.`;
  }
  return compact
    ? `${outside} Você pode continuar; fica registrado para a Capitania e a Vice-capitania.`
    : `${outside} Você pode continuar. A ação fica registrada para conferência da Capitania e da Vice-capitania.`;
}

/** Recusa da trava dura, em português e sem nome de tabela. */
export function scopeRefusalText(evaluation: ScopeEvaluation): string {
  return `Ação recusada pela cerca de escopo: este registro é de ${evaluation.scopeLabel}, fora do seu escopo (${evaluation.actorScopeLabel}). Peça a quem é do subsistema ou à Capitania.`;
}

/**
 * Traduz erro do banco quando ele é recusa da cerca. Devolve null
 * quando o erro é de outra coisa, para quem chama manter a mensagem
 * própria. Nunca devolve nome de tabela nem código interno.
 */
export function scopeFenceErrorText(raw: string | null | undefined): string | null {
  const text = fold(String(raw ?? ''));
  if (!text) return null;
  const fence = /cerca|escopo|scope_fence|fora do seu subsistema|fora do escopo/.test(text);
  if (!fence) return null;
  return 'Ação recusada pela cerca de escopo: este registro está fora do seu escopo. Peça a quem é do subsistema ou à Capitania.';
}

/** Quem vê os avisos de cerca: Capitania e Vice-capitania. */
export function canViewScopeWarnings(
  actor: ScopeActor | null | undefined,
): boolean {
  return isCommand(actor);
}

/**
 * Quem troca o modo da cerca: só Capitania com o selo técnico. A
 * troca é decisão de comando e de manutenção do sistema ao mesmo
 * tempo, por isso pede os dois. Vice-capitania confere os avisos,
 * mas não liga a trava dura.
 */
export function canToggleScopeFence(
  actor: ScopeActor | null | undefined,
): boolean {
  if (!actor) return false;
  const selo = Boolean(actor.isSystemAdmin || actor.is_system_admin)
    && !normalizedRoles(actor).includes('trainee');
  return normalizedRoles(actor).includes('capitania') && selo;
}

export function scopeFenceToggleRefusal(
  actor: ScopeActor | null | undefined,
): string {
  if (!actor) return 'Sessão necessária para trocar o modo da cerca.';
  if (!normalizedRoles(actor).includes('capitania')) {
    return 'Só a Capitania troca o modo da cerca, e ainda precisa do selo técnico de Administrador.';
  }
  return 'A Capitania precisa também do selo técnico de Administrador para trocar o modo da cerca. Peça o selo a quem já é administrador.';
}

/** Consequência declarada antes de confirmar a troca de modo. */
export function scopeFenceModeConsequence(mode: ScopeFenceMode): string {
  return mode === 'trava'
    ? 'Com a trava dura, escrita fora do escopo passa a ser recusada na hora, com mensagem para a pessoa. As exceções continuam valendo: tarefa atribuída, compra ligada, emergência, próprio registro e movimentação de estoque.'
    : 'Voltando ao modo aviso, escrita fora do escopo volta a ser aceita e fica registrada para conferência da Capitania e da Vice-capitania. Nenhum aviso antigo é apagado.';
}

export function normalizeScopeFenceMode(raw: unknown): ScopeFenceMode | null {
  const text = fold(String(raw ?? ''));
  if (/trava|dura|hard|bloqueio|recusa/.test(text)) return 'trava';
  if (/aviso|alerta|warn|registro/.test(text)) return 'aviso';
  return null;
}

function str(row: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'string' && value) return value;
    if (typeof value === 'number') return String(value);
  }
  return null;
}

export function normalizeScopeFenceSettings(
  row: Record<string, unknown> | null | undefined,
): Pick<ScopeFenceState, 'mode' | 'updatedBy' | 'updatedAt'> {
  if (!row) return { mode: null, updatedBy: null, updatedAt: null };
  return {
    mode: normalizeScopeFenceMode(row.mode ?? row.modo ?? row.value ?? row.valor),
    updatedBy: str(row, ['updated_by', 'changed_by', 'actor_id']),
    updatedAt: str(row, ['updated_at', 'changed_at', 'created_at']),
  };
}

export function normalizeScopeFenceWarning(
  row: Record<string, unknown>,
): ScopeFenceWarning {
  return {
    id: str(row, ['id']) ?? '',
    actorId: str(row, ['actor_id', 'user_id', 'member_id', 'profile_id']),
    area: str(row, ['area', 'module', 'modulo', 'collection']) ?? 'registro',
    action: str(row, ['action', 'acao', 'operation', 'operacao']),
    recordId: str(row, ['record_id', 'entity_id', 'target_id']),
    recordLabel: str(row, ['record_label', 'label', 'title', 'record_title']),
    subsystemId: str(row, ['subsystem_id']),
    nucleoId: str(row, ['nucleo_id']),
    createdAt: str(row, ['created_at', 'occurred_at']),
  };
}

export function scopeAreaLabel(area: string): string {
  return SCOPE_AREA_LABELS[area as ScopeArea] ?? area;
}
