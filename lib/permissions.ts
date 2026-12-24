import type { Member, Permission, RoleSlug } from './types';

// Matriz cargo -> permissões. É a MESMA matriz semeada no banco
// (supabase/migrations/0002_rbac_seed.sql + 0012 para membros) e aplicada
// por RLS + server actions. A UI usa isto só para esconder/desabilitar; a
// decisão final é do servidor/banco.
//
// MEMBROS (0012) — mapeamento documentado das permissões granulares:
//   members.view_directory        todos os cargos (diretório institucional)
//   members.manage                Administrador, Capitania, Gerente
//   members.view/edit_personal_data  Capitania, Gerente (documentos/contato)
//   members.view_health_data      Capitania, Orientador (designados)
//   members.edit_health_data      Capitania (e a própria pessoa, sempre)
//   members.view_emergency_contacts  Capitania, Orientador
//   members.edit_emergency_contacts  Capitania (e a própria pessoa)
//   members.export_sensitive_data Capitania
//   members.view_access_logs      Administrador, Capitania
// Administrador geral NÃO recebe saúde/emergência/dados pessoais/exportação
// sensível por ser administrador: administrar o sistema ≠ acessar dado
// sensível das pessoas. A Capitania é a guardiã designada (responsável pela
// equipe em competição/viagem); o Orientador acompanha saúde/emergência em
// modo de consulta. A própria pessoa sempre vê/edita os próprios dados,
// sem que isso conceda cargo, subsistema ou permissão (RLS por member_id).
const SENSITIVE_MEMBER_PERMISSIONS: Permission[] = [
  'members.view_personal_data', 'members.edit_personal_data',
  'members.view_health_data', 'members.edit_health_data',
  'members.view_emergency_contacts', 'members.edit_emergency_contacts',
  'members.export_sensitive_data',
];

// CalangoGPT (0013) — mapeamento documentado das 9 permissões ai.*:
//   ai.use                    todos os cargos ativos (inclusive trainee)
//   ai.use_internal_tools     todos os cargos ativos — a ferramenta ainda
//                             verifica a permissão do módulo dono, então
//                             trainee não lê financeiro/pilotos pela CalangoGPT
//   ai.execute_actions        administrador, capitania, gerente, líder,
//                             membro, piloto (quem já escreve nos módulos;
//                             trainee/conselheiro/orientador só consultam)
//   ai.use_external_search    administrador, capitania, gerente, líder
//                             (e ainda exige configuração ligada no servidor)
//   ai.manage_knowledge       administrador, capitania, gerente, líder
//                             (indexação/base; artigo comum segue knowledge.manage)
//   ai.approve_memories       administrador, capitania, gerente, líder
//                             (institucional: só capitania/administrador,
//                             regra em lib/cali.ts)
//   ai.view_usage             administrador, capitania, gerente
//   ai.manage_models          administrador, capitania
//   ai.manage_settings        administrador, capitania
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
  'members.manage', 'members.view_directory', 'members.view_access_logs',
  ...SENSITIVE_MEMBER_PERMISSIONS,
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

export const ROLE_PERMISSIONS: Record<RoleSlug, Permission[]> = {
  // Sem as permissões sensíveis de membros: ver o comentário no topo.
  administrador: ALL.filter((p) => !SENSITIVE_MEMBER_PERMISSIONS.includes(p)),
  // Guardiã designada dos dados sensíveis; só não tem admin.access.
  capitania: ALL.filter((p) => p !== 'admin.access'),
  gerente: [
    ...BASE_VIEW, 'announcements.manage', 'calendar.manage', 'prototypes.manage',
    'subsystems.manage', 'projects.manage', 'tasks.manage', 'engineering.manage',
    'quality.manage', 'workshop.manage', 'inventory.move', 'inventory.manage',
    'inventory.adjust', 'tools.manage', 'purchases.view', 'purchases.request',
    'purchases.approve', 'finance.view', 'finance.manage', 'sponsors.view',
    'sponsors.manage', 'members.manage', 'members.view_personal_data',
    'members.edit_personal_data', 'recruitment.view', 'recruitment.manage',
    'competitions.manage', 'knowledge.manage', 'reports.view',
    'ai.execute_actions', 'ai.use_external_search', 'ai.manage_knowledge',
    'ai.approve_memories', 'ai.view_usage',
  ],
  lider_subsistema: [
    ...BASE_VIEW, 'announcements.manage', 'calendar.manage', 'projects.manage',
    'tasks.manage', 'engineering.manage', 'quality.manage', 'workshop.manage',
    'inventory.move', 'inventory.manage', 'tools.manage', 'purchases.view',
    'purchases.request', 'sponsors.view', 'recruitment.view', 'knowledge.manage',
    'reports.view', 'ai.execute_actions', 'ai.use_external_search',
    'ai.manage_knowledge', 'ai.approve_memories',
  ],
  membro: [
    ...BASE_VIEW, 'tasks.manage', 'inventory.move', 'purchases.request', 'knowledge.manage',
    'ai.execute_actions',
  ],
  piloto: [...BASE_VIEW, 'tasks.manage', 'drivers.view', 'ai.execute_actions'],
  orientador: [
    ...BASE_VIEW, 'announcements.manage', 'calendar.manage', 'reports.view',
    'finance.view', 'sponsors.view', 'purchases.view', 'recruitment.view',
    // Consulta designada de saúde/emergência (sem edição de terceiros).
    'members.view_health_data', 'members.view_emergency_contacts',
  ],
  conselheiro: [...BASE_VIEW, 'reports.view'],
  trainee: [
    'dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view',
    'subsystems.view', 'projects.view', 'members.view', 'members.view_directory',
    'knowledge.view', 'competitions.view',
    'ai.use', 'ai.use_internal_tools',
  ],
};

export function memberPermissions(member: Member | null): Set<Permission> {
  const set = new Set<Permission>();
  if (!member || member.status !== 'ativo') return set;
  for (const role of member.roles) {
    for (const p of ROLE_PERMISSIONS[role] ?? []) set.add(p);
  }
  return set;
}

export function can(member: Member | null, permission: Permission): boolean {
  return memberPermissions(member).has(permission);
}
