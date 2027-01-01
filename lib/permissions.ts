import type { Member, Permission, RoleSlug } from './types';

// Matriz cargo -> permissões das ondas H1+H2 da hierarquia
// (migrations 0033/0034). É a MESMA matriz semeada no banco e aplicada
// por RLS + RPCs. A UI usa isto só para esconder/desabilitar; a decisão
// final é do servidor/banco.
//
// CARGOS (7): capitania, vice-capitania, gerente, lider_subsistema
// (rótulo Líder), membro, trainee, orientador. Administrador virou selo
// técnico independente de cargo (system_admins), Piloto virou função
// (profiles.is_pilot) e Conselheiro foi removido.
//
// SELO TÉCNICO: admin.access deriva SÓ do selo (Member.is_system_admin),
// nunca de cargo — nenhum cargo abaixo contém admin.access, e
// has_permission no banco faz a mesma derivação. settings.manage
// (configuração do sistema) segue a mesma derivação do selo. O selo dá
// configuração do sistema, status e logs; não dá comando, não aprova
// cadastro/cargo e não abre dado sensível (nem logs de acesso a dado
// sensível: members.view_access_logs é só Capitania/Vice). Temporadas
// são do comando (members.approve) ou do selo (admin.access), nas RPCs
// save_season e merge_seasons (0052); a atual é derivada do período. Qualquer pessoa
// designada exceto trainee pode receber o selo, aprovado por outro
// administrador (RPC na 0034).
//
// APROVAÇÃO: members.approve (fila de cadastro + concessão de cargo) e
// members.manage (ficha institucional, arquivamento, tratativa LGPD)
// ficam só com Capitania e Vice-capitania. Gerente perdeu os dois e o
// financeiro global (finance.view/manage); mantém purchases.approve do
// fluxo operacional.
//
// FINANCEIRO (0047): finance.view/manage são os lançamentos
// individuais, exclusivos de Capitania, Vice-capitania e liderança do
// núcleo Financeiro, Compras e Logística. A matriz por cargo só dá os
// dois ao comando; a liderança do núcleo entra por derivação em
// memberPermissions (Member.finance_leader, resolvido pelo store) e
// em has_permission no banco. Gerente de Gestão, Orientador, membro
// do núcleo sem liderança e selo técnico não ganham lançamento: para
// eles o Financeiro é dashboard agregado, sem linha individual. A cerca de escrita por subsistema/núcleo é a onda
// H3: até lá, permissão de escrita de Gerente/Líder vale sem cerca,
// como hoje — o que muda agora é QUEM tem a permissão.
//
// MEMBROS (0012) — mapeamento das permissões granulares:
//   members.view_directory        todos os cargos (diretório institucional)
//   members.approve               Capitania, Vice-capitania
//   members.manage                Capitania, Vice-capitania
//   members.view/edit_personal_data  Capitania, Vice, Gerente (documentos/contato)
//   members.view_health_data      Capitania, Vice, Orientador (consulta)
//   members.edit_health_data      Capitania (e a própria pessoa, sempre)
//   members.view_emergency_contacts  Capitania, Vice, Orientador (consulta)
//   members.edit_emergency_contacts  Capitania (e a própria pessoa)
//   members.export_sensitive_data Capitania
//   members.view_access_logs      Capitania, Vice-capitania
// Selo técnico NÃO recebe saúde/emergência/dados pessoais/exportação
// sensível: administrar o sistema ≠ acessar dado sensível das pessoas.
// A Capitania é a guardiã designada; a Vice consulta sensível para agir
// em emergência, sem exportar nem editar sensível de terceiros; o
// Orientador acompanha saúde/emergência em consulta. A própria pessoa
// sempre vê/edita os próprios dados, sem que isso conceda cargo,
// subsistema ou permissão (RLS por member_id).
const SENSITIVE_MEMBER_PERMISSIONS: Permission[] = [
  'members.view_personal_data', 'members.edit_personal_data',
  'members.view_health_data', 'members.edit_health_data',
  'members.view_emergency_contacts', 'members.edit_emergency_contacts',
  'members.export_sensitive_data',
];

// CalangoGPT (0013) — mapeamento das 9 permissões ai.* na hierarquia:
//   ai.use                    todos os cargos ativos (inclusive trainee)
//   ai.use_internal_tools     todos os cargos ativos — a ferramenta ainda
//                             verifica a permissão do módulo dono, então
//                             trainee não lê financeiro/pilotos pela CalangoGPT
//   ai.execute_actions        capitania, vice, gerente, líder, membro
//                             (quem já escreve nos módulos; trainee e
//                             orientador só consultam)
//   ai.use_external_search    capitania, vice, gerente, líder
//                             (e ainda exige configuração ligada no servidor)
//   ai.manage_knowledge       capitania, vice, gerente, líder
//                             (indexação/base; artigo comum segue knowledge.manage)
//   ai.approve_memories       capitania, vice, gerente, líder
//                             (institucional: só Capitania, regra no
//                             guard_ai_memory da 0033 e em lib/cali-guard.ts)
//   ai.view_usage             capitania, vice, gerente (vice só leitura
//                             de modelo/limites/custo, sem gerenciar)
//   ai.manage_models          capitania
//   ai.manage_settings        capitania
// Especialidade (Financeiro, Engenharia…) NUNCA amplia acesso: ela só
// escolhe instruções/ferramentas; quem decide é a permissão de quem pergunta.
const AI_ALL: Permission[] = [
  'ai.use', 'ai.use_internal_tools', 'ai.use_external_search',
  'ai.execute_actions', 'ai.manage_knowledge', 'ai.approve_memories',
  'ai.manage_models', 'ai.view_usage', 'ai.manage_settings',
];

const ALL: Permission[] = [
  'dashboard.view', 'announcements.view', 'announcements.manage', 'calendar.view',
  'calendar.manage', 'prototypes.view', 'prototypes.manage', 'subsystems.view',
  'subsystems.manage', 'projects.view', 'projects.manage', 'tasks.manage',
  'engineering.view', 'engineering.manage', 'quality.view', 'quality.manage',
  'workshop.view', 'workshop.manage', 'inventory.view', 'inventory.move',
  'inventory.manage', 'inventory.adjust', 'tools.view', 'tools.manage',
  'purchases.view', 'purchases.request', 'purchases.approve', 'finance.view',
  'finance.manage', 'sponsors.view', 'sponsors.manage', 'members.view',
  'members.manage', 'members.approve', 'members.view_directory',
  'members.view_access_logs',
  ...SENSITIVE_MEMBER_PERMISSIONS,
  'signatures.create', 'signatures.manage_all', 'signatures.export',
  'forms.create', 'forms.manage_all', 'forms.export',
  'drivers.view', 'drivers.manage', 'recruitment.view',
  'recruitment.manage', 'competitions.view', 'competitions.manage',
  'knowledge.view', 'knowledge.manage', 'reports.view', 'settings.manage', 'admin.access',
  ...AI_ALL,
];

const BASE_VIEW: Permission[] = [
  'dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view',
  'subsystems.view', 'projects.view', 'engineering.view', 'quality.view',
  'workshop.view', 'inventory.view', 'tools.view', 'members.view',
  'members.view_directory', 'competitions.view', 'knowledge.view',
  'ai.use', 'ai.use_internal_tools',
];

// O que a Vice-capitania NÃO tem em relação à Capitania: exportar dado
// sensível, editar saúde/emergência de terceiros, gerenciar modelo e
// limites do CalangoGPT (só leitura via ai.view_usage) e — fora da
// matriz, na governança da 0034 — conceder Capitania, Vice-capitania e
// Orientador e aprovar memória institucional. admin.access nenhuma das
// duas tem por cargo: é do selo técnico.
const VICE_EXCLUSIONS: Permission[] = [
  'members.export_sensitive_data',
  'members.edit_health_data', 'members.edit_emergency_contacts',
  'ai.manage_models', 'ai.manage_settings',
];

export const ROLE_PERMISSIONS: Record<RoleSlug, Permission[]> = {
  // Guardiã designada dos dados sensíveis; só não tem admin.access
  // (selo técnico, escolha separada e registrada).
  capitania: ALL.filter((p) => p !== 'admin.access' && p !== 'settings.manage'),
  // Capitania no dia a dia, menos as exclusivas acima.
  'vice-capitania': ALL.filter(
    (p) => p !== 'admin.access' && p !== 'settings.manage'
      && !VICE_EXCLUSIONS.includes(p)),
  // Autoridade do próprio subsistema (cerca de escrita na H3). Sem
  // members.approve/manage e sem financeiro global; aprova compra do
  // fluxo (purchases.approve) e vê documentos/contato do time dele.
  gerente: [
    ...BASE_VIEW, 'announcements.manage', 'calendar.manage', 'prototypes.manage',
    'subsystems.manage', 'projects.manage', 'tasks.manage', 'engineering.manage',
    'quality.manage', 'workshop.manage', 'inventory.move', 'inventory.manage',
    'inventory.adjust', 'tools.manage', 'purchases.view', 'purchases.request',
    'purchases.approve', 'sponsors.view',
    'sponsors.manage', 'members.view_personal_data',
    'members.edit_personal_data', 'recruitment.view', 'recruitment.manage',
    'competitions.manage', 'knowledge.manage', 'reports.view',
    'ai.execute_actions', 'ai.use_external_search', 'ai.manage_knowledge',
    'ai.approve_memories', 'ai.view_usage',
    // Assinaturas (0073): gerente cria modelo e coleta no próprio
    // escopo; acompanhar todas e exportar é do comando.
    'signatures.create',
    // Formulários (0085): mesmo desenho, criar no próprio escopo.
    'forms.create',
  ],
  // Segundo do subsistema: move tarefa e estoque, pede compra, sem
  // aprovar compra/dinheiro/cargo (sem purchases.approve, finance.*,
  // members.manage/approve).
  lider_subsistema: [
    ...BASE_VIEW, 'announcements.manage', 'calendar.manage', 'projects.manage',
    'tasks.manage', 'engineering.manage', 'quality.manage', 'workshop.manage',
    'inventory.move', 'inventory.manage', 'tools.manage', 'purchases.view',
    'purchases.request', 'sponsors.view', 'recruitment.view', 'knowledge.manage',
    'reports.view', 'ai.execute_actions', 'ai.use_external_search',
    'ai.manage_knowledge', 'ai.approve_memories',
    // Assinaturas (0073): líder cria no próprio escopo, como o gerente.
    'signatures.create',
    'forms.create',
  ],
  // Executa como antes da hierarquia, sem ampliação.
  membro: [
    ...BASE_VIEW, 'tasks.manage', 'inventory.move', 'purchases.request', 'knowledge.manage',
    'ai.execute_actions',
  ],
  // Consulta e orientação: saúde/emergência e lista de pilotos em
  // consulta, publica comunicado/calendário e relatórios, sem
  // lançamento financeiro individual (0047: só o dashboard agregado)
  // e sem escrita operacional (sem tasks/inventory/purchases
  // request/knowledge manage/ai execute).
  orientador: [
    ...BASE_VIEW, 'announcements.manage', 'calendar.manage', 'reports.view',
    'sponsors.view', 'purchases.view', 'recruitment.view',
    'drivers.view',
    // Consulta designada de saúde/emergência (sem edição de terceiros).
    'members.view_health_data', 'members.view_emergency_contacts',
  ],
  // Aprende: leitura do andamento, base de conhecimento e RIC (a RLS de
  // ideas é por membro ativo). Sem escrita operacional, sem mover
  // tarefa, sem financeiro e sem dado sensível de terceiros.
  trainee: [
    'dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view',
    'subsystems.view', 'projects.view', 'members.view', 'members.view_directory',
    'knowledge.view', 'competitions.view',
    'ai.use', 'ai.use_internal_tools',
  ],
};

/** Rank do cargo único, espelho de ROLE_RANK em lib/hierarquia.ts
 *  (duplicado aqui para não criar ciclo de importação). */
const SINGLE_ROLE_ORDER: RoleSlug[] = [
  'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
  'orientador', 'membro', 'trainee',
];

/** O cargo único: com cargos acumulados legados, só o maior vale. */
export function singleRoleSlug(
  roles: readonly string[] | null | undefined,
): RoleSlug | null {
  return SINGLE_ROLE_ORDER.find((role) => (roles ?? []).includes(role)) ?? null;
}

export function memberPermissions(member: Member | null): Set<Permission> {
  const set = new Set<Permission>();
  if (!member || member.status !== 'ativo') return set;
  // Cargo único: permissão é a do maior cargo, nunca a soma de cargos
  // acumulados legados.
  const role = singleRoleSlug(member.roles);
  if (role) {
    for (const p of ROLE_PERMISSIONS[role] ?? []) set.add(p);
  }
  // Financeiro completo (0047): liderança do núcleo Financeiro,
  // Compras e Logística soma finance.view/manage ao cargo que tiver,
  // exceto trainee. Capitania e Vice já têm os dois pela matriz.
  // Gerente de Gestão sem essa liderança não entra.
  if (member.finance_leader && role !== 'trainee') {
    set.add('finance.view');
    set.add('finance.manage');
  }
  // Selo técnico: única fonte de admin.access, espelho do has_permission
  // do banco. Trainee nunca sustenta o selo (ele cai na concessão do
  // cargo trainee e no arquivamento, migration 0034); a checagem aqui é
  // rede de segurança para dado local/demo desatualizado.
  if ((member.is_system_admin || member.isSystemAdmin)
    && singleRoleSlug(member.roles) !== 'trainee') {
    set.add('admin.access');
    set.add('settings.manage');
  }
  return set;
}

export function can(member: Member | null, permission: Permission): boolean {
  return memberPermissions(member).has(permission);
}
