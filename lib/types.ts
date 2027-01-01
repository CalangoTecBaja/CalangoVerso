// Tipos centrais do Calangoverso. Os campos usam snake_case de propósito: são os
// mesmos nomes das colunas do Postgres (supabase/migrations), o que permite ao
// modo Supabase ler/escrever nas tabelas sem camada de tradução.

/**
 * Cargos de HIERARQUIA da equipe (ondas H1+H2, migrations 0033/0034).
 * Administrador saiu de cargo e virou selo técnico independente
 * (Member.is_system_admin / public.system_admins); Piloto virou função
 * (Member.is_pilot / profiles.is_pilot); Conselheiro foi removido
 * (transição para Membro na 0033). O slug lider_subsistema é mantido de
 * propósito; só o rótulo encurtou para Líder.
 */
export type RoleSlug =
  | 'capitania'
  | 'vice-capitania'
  | 'gerente'
  | 'lider_subsistema'
  | 'membro'
  | 'trainee'
  | 'orientador';

export const ROLE_LABELS: Record<RoleSlug, string> = {
  capitania: 'Capitania',
  'vice-capitania': 'Vice-capitania',
  gerente: 'Gerente',
  lider_subsistema: 'Líder',
  membro: 'Membro',
  trainee: 'Trainee',
  orientador: 'Orientador',
};

export type Permission =
  | 'dashboard.view'
  | 'announcements.view' | 'announcements.manage'
  | 'calendar.view' | 'calendar.manage'
  | 'prototypes.view' | 'prototypes.manage'
  | 'subsystems.view' | 'subsystems.manage'
  | 'projects.view' | 'projects.manage' | 'tasks.manage'
  | 'engineering.view' | 'engineering.manage'
  | 'quality.view' | 'quality.manage'
  | 'workshop.view' | 'workshop.manage'
  | 'inventory.view' | 'inventory.move' | 'inventory.manage' | 'inventory.adjust'
  | 'tools.view' | 'tools.manage'
  | 'purchases.view' | 'purchases.request' | 'purchases.approve'
  | 'finance.view' | 'finance.manage'
  | 'sponsors.view' | 'sponsors.manage'
  | 'members.view' | 'members.manage'
  // Aprovação de cadastro e concessão de cargo (H1, migration 0033):
  // só Capitania e Vice-capitania. members.manage (ficha institucional,
  // arquivamento, tratativa LGPD) também fica só com Capitania/Vice.
  // Gerente perdeu os dois.
  | 'members.approve'
  // Membros (migration 0012): permissões granulares por categoria de dado.
  // Saúde/emergência NÃO derivam de admin.access — ver lib/permissions.ts.
  | 'members.view_directory' | 'members.view_personal_data'
  | 'members.edit_personal_data' | 'members.view_health_data'
  | 'members.edit_health_data' | 'members.view_emergency_contacts'
  | 'members.edit_emergency_contacts' | 'members.export_sensitive_data'
  | 'members.view_access_logs'
  | 'drivers.view' | 'drivers.manage'
  | 'recruitment.view' | 'recruitment.manage'
  | 'competitions.view' | 'competitions.manage'
  | 'knowledge.view' | 'knowledge.manage'
  | 'reports.view'
  | 'settings.manage'
  | 'admin.access'
  // CalangoGPT (migration 0013): assistente interno. Especialidade NUNCA amplia
  // acesso — cada ferramenta verifica também a permissão do módulo dono
  // (finance.view, drivers.view etc.). Ver lib/permissions.ts e lib/cali.ts.
  | 'ai.use' | 'ai.use_internal_tools' | 'ai.use_external_search'
  | 'ai.execute_actions' | 'ai.manage_knowledge' | 'ai.approve_memories'
  | 'ai.manage_models' | 'ai.view_usage' | 'ai.manage_settings'
  // Documentos e assinaturas (migration 0073): criar modelo e coleta,
  // acompanhar qualquer coleta (comando) e exportar estados com log.
  // Assinar a própria participação não é permissão de cargo. O selo
  // técnico não recebe nenhuma das três.
  | 'signatures.create' | 'signatures.manage_all' | 'signatures.export'
  // Formulários e pesquisas (migration 0085): criar formulário e
  // modelo, acompanhar qualquer formulário (comando) e exportar
  // respostas com registro. Responder não é permissão de cargo:
  // quem está no público responde. O selo técnico não recebe
  // nenhuma das três e não lê resposta por selo.
  | 'forms.create' | 'forms.manage_all' | 'forms.export';

export interface Member {
  id: string;
  full_name: string;
  /** Nome de exibição no diretório/cards/carteirinha (migration 0012). */
  display_name?: string;
  /** Foto (URL ou data URL no demo); sem foto, a UI usa as iniciais. */
  photo_url?: string;
  /** E-mail de AUTENTICAÇÃO (login). E-mail de contato vive em
   *  member_personal_data e nunca aparece no diretório sem permissão. */
  email: string;
  roles: RoleSlug[];
  /** Função Piloto (H2, profiles.is_pilot): atributo somado ao cargo,
   *  não degrau. Libera ver/editar a PRÓPRIA ficha de piloto
   *  (driver_records.member_id = id); a lista completa continua em
   *  drivers.view (Capitania, Vice-capitania e Orientador em consulta).
   *  Concedida/removida só por Capitania/Vice via RPC auditada. */
  is_pilot?: boolean;
  /** Selo técnico de Administrador do sistema (H2, public.system_admins):
   *  independente de cargo, qualquer pessoa designada exceto trainee,
   *  aprovado por outro administrador. É a ÚNICA fonte de admin.access;
   *  nenhum cargo concede admin.access. Não dá comando nem dado
   *  sensível. Cai se a pessoa virar trainee ou for arquivada. */
  is_system_admin?: boolean;
  /** Mesmo selo, no nome que o store expõe para a interface. */
  isSystemAdmin?: boolean;
  /** Conta criada por administrador ainda com a senha padrão inicial
   *  (0069). Não vem do diretório: só a própria sessão lê, pela RPC
   *  own_must_change_password. */
  must_change_password?: boolean;
  /** Administrador que criou a conta (0069), quando foi esse o caminho. */
  account_created_by?: string | null;
  /** Conta oculta das listas da equipe (0084): a pessoa acessa
   *  normalmente, com cargo e dados intactos, mas some de Equipe,
   *  cards, tabela, organograma, busca e demais listas para os
   *  outros. Só a própria pessoa e a Administração (bloco Contas
   *  ocultas) continuam vendo. Vem do diretório; para quem não abre
   *  a Administração, o servidor nem entrega a linha oculta. */
  is_hidden?: boolean;
  subsystem_ids: string[];
  /** Núcleo de Gestão da pessoa (public.nucleo_members): um por
   *  pessoa, sempre principal. Lista de um item ou vazia. */
  nucleo_ids?: string[];
  primary_nucleo_id?: string;
  /** Núcleos em que a pessoa é líder (nucleo_members.is_leader). */
  nucleo_leader_ids?: string[];
  /** Lidera o núcleo Financeiro, Compras e Logística (0047): com
   *  Capitania e Vice-capitania, é quem vê todos os lançamentos.
   *  Resolvido pelo store a partir do slug do núcleo. */
  finance_leader?: boolean;
  /** Liderança atual de Recursos Humanos (0055, 0076): responsável
   *  pelo NAAB. Liderança nomeada no núcleo ou cargo Líder com esse
   *  núcleo único. Capitania, Vice, Gerente e selo não leem
   *  registro do NAAB sem esta liderança. Resolvido pelo store. */
  rh_leader?: boolean;
  /** Subsistema principal (destaque no card/organograma); os demais de
   *  subsystem_ids são adicionais. */
  primary_subsystem_id?: string;
  status: 'ativo' | 'pendente' | 'arquivado';
  /** Curso no CIMATEC: um dos 8 nomes exatos de MEMBER_COURSES
   *  (lib/members.ts), obrigatório na ficha. Texto livre legado pode
   *  existir em cadastro antigo/demo; a completude só conta o nome
   *  exato da lista e a edição cobra a escolha no select. */
  course?: string;
  entry_year?: number;
  /** Data de ingresso na equipe (migration 0012). */
  entry_date?: string;
  /** Temporada de ingresso (seasons.id). */
  entry_season_id?: string;
  /** Competências declaradas (texto livre, sem dado sensível). */
  skills?: string[];
  phone?: string;
  created_at: string;
  updated_at?: string;
}

// ---------------------------------------------------------------------------
// Membros — dados por categoria (migration 0012, lib/members.ts).
// PRIVACIDADE: CPF/RG/saúde/emergência NUNCA entram em diretório, cards,
// tabela, busca global, notificações ou logs de acesso (o log guarda só
// categoria/ação/finalidade, nunca o valor). Cada categoria tem permissão
// própria verificada por RLS; a própria pessoa sempre acessa os seus dados.
// ---------------------------------------------------------------------------

/** Tipo sanguíneo AUTODECLARADO (não validado clinicamente). A ficha
 *  exige resposta (inclui 'nao_sei'); 'prefiro_nao_informar' é legado:
 *  continua legível/exibível, mas não conta como saúde respondida. */
export type BloodType =
  | 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-'
  | 'nao_sei' | 'prefiro_nao_informar';

/** Alergias: "não sabe" NUNCA vira "não possui" — são estados distintos.
 *  'prefere_nao_informar' é legado, como no tipo sanguíneo. */
export type AllergyStatus =
  | 'possui' | 'nao_possui_conhecidas' | 'nao_sabe' | 'prefere_nao_informar';

/** Modelo do documento de identidade (migration 0032). 'novo' = CIN,
 *  em que o número do RG é o próprio CPF; 'antigo' = RG estadual com
 *  número próprio. Ausente/null em ficha antiga: só se infere 'novo'
 *  quando o RG gravado é igual ao CPF (lib/members.ts). */
export type IdentityModel = 'novo' | 'antigo';

export interface MemberPersonalData {
  id: string;
  member_id: string;
  /** Modelo de identidade declarado (0032). Null/ausente = ficha
   *  anterior à coluna ou ainda não declarado; nunca presumido. */
  identity_model?: IdentityModel | null;
  rg?: string;
  rg_issuer?: string;
  rg_uf?: string;
  /** CPF normalizado: só os 11 dígitos (máscara é só exibição). */
  cpf?: string;
  /** Telefone de contato normalizado (+55DDD9XXXXXXXX). */
  phone?: string;
  /** E-mail de contato, distinto do e-mail de autenticação. */
  contact_email?: string;
  /** Data de nascimento completa (AAAA-MM-DD, migration 0026). Dado
   *  pessoal: só própria pessoa, Capitania e Gerente leem. Calendário e
   *  dashboard usam a view member_birthdays (dia/mês, nunca o ano). */
  birth_date?: string;
  updated_at?: string;
  updated_by?: string;
  created_at: string;
}

/** Aniversário exposto ao diretório (view member_birthdays, 0026): só
 *  dia e mês, NUNCA o ano de nascimento. Leitura exige
 *  members.view_directory (ou ser a própria pessoa). */
export interface MemberBirthday {
  member_id: string;
  birth_day: number;
  birth_month: number;
}

export interface MemberHealthData {
  id: string;
  member_id: string;
  blood_type?: BloodType;
  allergy_status?: AllergyStatus;
  /** Obrigatória só quando allergy_status = 'possui'; proibida nos demais. */
  allergy_description?: string;
  updated_at?: string;
  updated_by?: string;
  created_at: string;
}

export interface MemberEmergencyContact {
  id: string;
  member_id: string;
  /** Parcial desde a 0075: administrador pode gravar só o que tem. */
  name?: string;
  phone?: string;
  relationship?: string;
  is_primary: boolean;
  sort_order: number;
  updated_at?: string;
  created_at: string;
}

export type MemberHistoryEventType =
  | 'ingresso' | 'cargo' | 'subsistema' | 'situacao' | 'cadastro' | 'projeto'
  | 'competicao' | 'treinamento' | 'contribuicao';

/** Histórico institucional do membro (sem nenhum dado sensível no detail).
 *  É o histórico do site, gravado por gatilho para auditoria. Desde a
 *  0056 ele não aparece no perfil: lá vive a trajetória cadastrada
 *  pela pessoa (MemberTrajectoryEntry). */
export interface MemberHistoryEvent {
  id: string;
  member_id: string;
  event_type: MemberHistoryEventType;
  detail: string;
  actor_id?: string;
  created_at: string;
}

/** Marco da trajetória na equipe (0056, Piloto na 0059): linha do
 *  tempo cadastrada pela própria pessoa, com mês e ano, cargo,
 *  Piloto como função separada combinável ao cargo, subsistema ou
 *  núcleo de Gestão (um dos dois, ou nenhum) e descrição curta
 *  opcional. No máximo um marco atual por pessoa. Capitania e
 *  Vice-capitania corrigem com auditoria; escrita só pela RPC. */
export interface MemberTrajectoryEntry {
  id: string;
  member_id: string;
  month: number;
  year: number;
  role_label: string;
  /** Função de Piloto neste marco, somada ao cargo. Ausente em
   *  leitura anterior à 0059; marco antigo só de Piloto conta
   *  como Piloto pela leitura em lib/trajetoria.ts. */
  is_pilot?: boolean;
  subsystem_id?: string | null;
  nucleo_id?: string | null;
  description?: string | null;
  is_current: boolean;
  created_by?: string | null;
  updated_by?: string | null;
  created_at: string;
  updated_at?: string;
}

export type SensitiveCategory =
  | 'dados_pessoais' | 'saude' | 'emergencia' | 'exportacao';

export type SensitiveAction =
  | 'consulta' | 'revelacao' | 'criacao' | 'alteracao' | 'exclusao'
  | 'exportacao' | 'modo_emergencia';

/** Auditoria de acesso a dado sensível: categoria/ação/finalidade — o VALOR
 *  acessado nunca é gravado aqui. */
export interface SensitiveAccessLog {
  id: string;
  actor_id?: string;
  target_member_id?: string;
  category: SensitiveCategory;
  action: SensitiveAction;
  purpose?: string;
  /** Nomes dos campos alterados (0075), nunca valor sensível. */
  changed_fields?: string[];
  created_at: string;
}

/** Solicitação de atualização/correção/exclusão de cadastro (LGPD). */
export interface MemberDataRequest {
  id: string;
  member_id: string;
  requested_by?: string;
  kind: 'atualizacao' | 'correcao' | 'exclusao';
  message?: string;
  status: 'aberta' | 'em_analise' | 'atendida' | 'recusada';
  decision_note?: string | null;
  decided_by?: string | null;
  decided_at?: string | null;
  created_at: string;
  updated_at?: string;
}

export type CompletenessStatus =
  | 'completo' | 'parcial' | 'atualizacao_necessaria' | 'aguardando';

/** Completude derivada (view no Supabase; lib/members.ts no demo). Só
 *  percentual/status/categorias genéricas — nunca revela dado de saúde. */
export interface MemberCompleteness {
  id: string; // = member_id
  member_id: string;
  percent: number;
  status: CompletenessStatus;
  missing_categories: string[];
  last_updated_at?: string;
  created_at: string;
}

/** Temporada oficial (T2, 0052): período civil podendo cruzar o
 *  ano, arquivamento e autoria. Status e atual são derivados do
 *  período em America/Bahia (lib/seasons.ts); is_current é legado
 *  que só segura temporada ainda sem período preenchido. */
export interface Season {
  id: string; name: string; year: number; is_current: boolean;
  starts_at?: string | null;
  ends_at?: string | null;
  archived_at?: string | null;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface Prototype {
  id: string; name: string; season_id?: string; status: string;
  description?: string; started_at?: string; created_at: string;
  /** Caminho da capa no bucket privado `prototipos` (0039, CP1):
   * `<prototype_id>/capa.<ext>`. Nulo/ausente = sem capa cadastrada. */
  cover_photo_path?: string | null;
  /** Especificações mínimas do legado (0043, CP3), opcionais. */
  traction?: string | null;
  engine?: string | null;
  weight_kg?: number | null;
  dimensions?: string | null;
  /** Data alvo do cronograma macro (0061, C2): confirmada por pessoa,
   *  vinda da competição ligada ou manual declarada. Nunca derivada
   *  em silêncio: a sugestão aparece e a pessoa confirma. */
  target_date?: string | null;
  target_competition_id?: string | null;
  target_source?: 'competicao' | 'manual' | null;
}

export interface PrototypePhoto {
  id: string; prototype_id: string; photo_path: string;
  caption?: string | null; taken_at?: string | null;
  sort_order: number; created_at: string;
}

export interface Subsystem {
  id: string; name: string; slug: string;
  description?: string | null;
  leader_id?: string | null; color?: string; sort_order: number; is_active: boolean;
}

/**
 * Núcleo de Gestão (H1+H2, migration 0033): subdivisão do subsistema
 * Gestão, não subsistema novo. Seis núcleos semeados; o gerente de
 * Gestão comanda todos e cada núcleo tem seu líder. A cerca de escrita
 * por núcleo é da onda H3 — aqui só existem tabela, vínculo e liderança.
 */
export interface GestaoNucleo {
  id: string; slug: string; name: string;
  sort_order: number; is_active: boolean;
}

/** Vínculo pessoa × núcleo (public.nucleo_members, PK composta). */
export interface NucleoMember {
  user_id: string; nucleo_id: string;
  is_primary: boolean; is_leader: boolean;
}

/** Selo técnico de Administrador (public.system_admins). granted_by é
 *  quem designou e approved_by quem aprovou (outro administrador);
 *  na transição da 0033 approved_by pode ser null (selo herdado do
 *  cargo Administrador, sem aprovação nova inventada). */
export interface SystemAdmin {
  user_id: string;
  granted_by?: string | null;
  approved_by?: string | null;
  created_at: string;
}

export interface Project {
  id: string; name: string; description?: string | null;
  subsystem_id?: string | null; prototype_id?: string | null;
  /**
   * Status GRAVADO: só 'Pausado' e 'Arquivado' são decisões manuais que
   * vencem a derivação. Os demais valores legados ('Planejado',
   * 'Em andamento'...) são ignorados na exibição — o status mostrado é
   * DERIVADO das tarefas (lib/projects.ts, derivedProjectStatus).
   */
  status: string; owner_id?: string | null;
  starts_at?: string | null; ends_at?: string | null;
  /** Preenchido ao arquivar (migration 0009); arquivar não apaga nada. */
  archived_at?: string | null;
  created_at: string;
}

export type TaskStatus = 'backlog' | 'a_fazer' | 'em_andamento' | 'em_revisao' | 'bloqueado' | 'concluido';
export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  backlog: 'Backlog', a_fazer: 'A fazer', em_andamento: 'Em andamento',
  em_revisao: 'Em revisão', bloqueado: 'Bloqueado', concluido: 'Concluído',
};

export interface Task {
  id: string; title: string; description?: string | null;
  project_id?: string | null; subsystem_id?: string | null;
  status: TaskStatus; priority: 'baixa' | 'media' | 'alta' | 'critica';
  assignee_ids: string[]; due_at?: string | null; created_by?: string | null;
  created_at: string;
  /**
   * Conclusão auditável (P1/P2, migration 0009): concluir grava quando e
   * quem; REABRIR limpa os dois com null EXPLÍCITO no update (undefined
   * seria removido pelo store e não limparia nada).
   */
  completed_at?: string | null;
  completed_by?: string | null;
  // Cronograma (migration 0006): início p/ Gantt, marco que libera
  // dependentes e dependências (inclusive de outro subsistema). O estado
  // liberado/bloqueado e o atraso são DERIVADOS (lib/schedule.ts), nunca
  // status manual.
  starts_at?: string | null;
  is_milestone: boolean;
  depends_on_ids: string[];
  /** Marco de integração do macro (0061, C2): chave do catálogo
   *  schedule_milestone_catalog. Só em tarefa marco. */
  integration_key?: string | null;
  /** Compromisso da semana (0063, C4): segunda civil da semana do
   *  ciclo escolhida na reunião. Null = fora do compromisso. */
  committed_week_start?: string | null;
}


/** Comentário de tarefa (tabela task_comments desde a 0001; tela no P2). */
export interface TaskComment {
  id: string; task_id: string; author_id?: string | null;
  body: string; created_at: string;
}

/**
 * Item de checklist da tarefa (migration 0009). Decisão P2: checklist
 * estruturado em vez de subtarefa — item simples, marcável, com quem/quando
 * concluiu; subtarefa de verdade (responsável/prazo próprios) fica para
 * evolução futura se a equipe pedir.
 */
export interface TaskChecklistItem {
  id: string; task_id: string; title: string; is_done: boolean;
  done_by?: string | null; done_at?: string | null;
  sort_order: number; created_by?: string | null; created_at: string;
}

/**
 * Link de evidência da tarefa (migration 0009): rótulo + URL http(s)
 * validada. Upload de arquivo NÃO entra aqui: o padrão existente de upload
 * é o bucket privado do Modelo CAD/documentos, sem tela genérica de anexo
 * de tarefa — limite declarado no README.
 */
export interface TaskLink {
  id: string; task_id: string; label: string; url: string;
  created_by?: string | null; created_at: string;
}

export type TaskHistoryEventType =
  | 'criada' | 'status' | 'concluida' | 'reaberta' | 'editada'
  | 'comentario' | 'checklist' | 'link';

/**
 * Histórico auditável da tarefa (migration 0009): gravado por trigger no
 * Supabase (sem insert direto do cliente) e pelo store no demo. Começa a
 * registrar a partir da 0009 — passado anterior NÃO é inventado; o detalhe
 * mostra criação/conclusão dos campos que já existiam como fatos derivados.
 */
export interface TaskHistoryEvent {
  id: string; task_id: string; actor_id?: string | null;
  event_type: TaskHistoryEventType; detail: string; created_at: string;
}

/**
 * Status do Repositório de Ideias (RIC), substituindo os genéricos da
 * migration 0006 (nova/em_analise/aprovada/arquivada — mapeamento em
 * lib/ric.ts e na migration 0007). “Velha” é DERIVADA na exibição: ideia
 * gravada como em_espera há 30 dias ou mais (ver effectiveRicStatus).
 */
export type IdeaStatus =
  | 'em_espera' | 'desenvolvimento' | 'execucao' | 'velha' | 'implementada'
  | 'rejeitada';

/** Cargos dos formulários do RIC (autor e adotante). */
export type RicRole = 'trainee' | 'membro' | 'lider' | 'gerente' | 'capitao';

/** Tipo da ideia (0071, T1 da revisão de tipos): o que a ideia entrega,
 *  escolha única. Substitui os quatro tipos do formulário antigo
 *  (design_projeto, processo, ferramenta_dispositivo e
 *  politica_estatuto), que a importação e o banco ainda traduzem. */
export type RicChangeType =
  | 'carro' | 'oficina' | 'processo_gestao' | 'conhecimento'
  | 'pessoas_regras' | 'comunidade';

/** Benefício esperado (0071): por que vale fazer, opcional e com teto
 *  de 2 marcações. Ocupa a coluna impact_categories da 0058, cujo eixo
 *  antigo (marketing, manufatura e organizacional) foi convertido na
 *  migration: marketing virou visibilidade, organizacional virou tempo
 *  e manufatura saiu, porque virou o tipo Oficina. Qualidade inclui
 *  segurança e confiabilidade. */
export type RicBenefit =
  | 'performance' | 'custo' | 'qualidade' | 'tempo' | 'formacao'
  | 'visibilidade';

/** Nome antigo do eixo, mantido para quem ainda lê impact_categories. */
export type RicImpact = RicBenefit;

/** Repositório de Ideias (RIC): hub em /ideias (lib/ric.ts). Desde a
 *  0058 o Calangoverso é a fonte única: autor e adotante vinculados ao
 *  membro (nome/cargo são o retrato histórico, inclusive da importação),
 *  categorias em dois eixos, custo estimado e os campos do template. */
export interface Idea {
  id: string;
  /** Nº do RIC sequencial e visível (sequence no Supabase; demo: max+1).
   *  Importação preserva o número oficial da planilha. */
  ric_number?: number;
  title: string; description?: string; subsystem_id?: string;
  author_id?: string;
  /** Nome/cargo do autor: retrato do perfil na submissão ou texto
   *  histórico da planilha importada, nunca redigitado na submissão. */
  author_name?: string; author_role?: RicRole;
  change_type?: RicChangeType | null;
  /** Benefício esperado, no máximo 2 (coluna da 0058, eixo da 0071). */
  impact_categories?: RicBenefit[];
  /** Ideias relacionadas, vínculo manual (0071): ids de outras ideias
   *  do RIC, sem repetir e sem a própria ideia. O vínculo gravado é de
   *  um lado só; a leitura junta os dois lados (ricRelatedIdeas). */
  related_idea_ids?: string[];
  /** Custo estimado em reais e links do que precisa comprar (ideia 29). */
  estimated_cost?: number | null;
  cost_links?: string | null;
  status: IdeaStatus;
  /** Desde quando está em “Em espera” (base da regra dos 30 dias). */
  waiting_since?: string;
  /** Adoção vinculada ao membro; nome/cargo são o retrato histórico. */
  adopter_id?: string | null;
  adopter_name?: string; adopter_role?: RicRole; adopted_at?: string;
  /** Campos do template de apresentação (0058, R2). */
  objective?: string | null;
  next_steps?: string | null;
  assistance_needed?: string | null;
  implementation_date?: string | null;
  /** Mapeamento da ação em passos, um por linha. */
  action_steps?: string | null;
  /** Evento de apresentação reservado no Calendário (0058, R2). */
  presentation_event_id?: string | null;
  /** Chave estável da linha sem número na importação conferida (0058):
   *  reimportar a mesma linha atualiza, nunca duplica. */
  import_key?: string | null;
  /** Projeto de execução nascido da ideia (0060, C1): vínculo único,
   *  criado só com confirmação humana. O RIC é dono da ideia,
   *  Projetos é dono da execução. */
  project_id?: string | null;
  created_at: string; updated_at?: string;
}

export interface IdeaVote {
  id: string; idea_id: string; user_id: string; created_at: string;
}

export type IdeaEventType =
  | 'submetida' | 'adotada' | 'status' | 'decisao' | 'feedback'
  | 'apresentacao' | 'importada' | 'reativada' | 'projeto'
  | 'classificacao';

/** Histórico da ideia (0058): decisão e feedbacks da reunião vivem aqui,
 *  não em planilha de ata. Escrita só por RPC ou gatilho. */
export interface IdeaEvent {
  id: string; idea_id: string; actor_id?: string | null;
  event_type: IdeaEventType;
  /** Decisão registrada: aprovada, rejeitada ou ajustes. */
  decision?: 'aprovada' | 'rejeitada' | 'ajustes' | null;
  detail: string;
  created_at: string;
}

export type IdeaAttachmentKind =
  | 'apresentacao' | 'foto' | 'video' | 'cad' | 'referencia'
  | 'documento_final';

/** Material da ideia (0058): arquivo no bucket privado ric-materiais,
 *  ligado à ideia no lugar das pastas numeradas do Drive. */
export interface IdeaAttachment {
  id: string; idea_id: string; kind: IdeaAttachmentKind;
  file_name: string; storage_path: string;
  mime_type?: string | null; size_bytes?: number | null;
  uploaded_by?: string | null;
  created_at: string;
}

/** Lembrete individual (0054): só o dono vê, nem Capitania nem selo.
 *  owner_id é a credencial; assignee_id espelha o dono e created_by
 *  é só histórico. Sem dono, archived_at marca o órfão preservado e
 *  visível para ninguém. Ligação opcional a tarefa/competição. */
export interface Reminder {
  id: string; title: string; notes?: string; due_at: string;
  owner_id?: string; archived_at?: string | null;
  assignee_id?: string; created_by?: string;
  task_id?: string; competition_id?: string;
  is_done: boolean; done_at?: string | null; created_at: string;
}

export interface Announcement {
  id: string; title: string; body: string; category: string;
  audience: string; is_pinned: boolean; author_id?: string; created_at: string;
}

export interface CalendarEvent {
  id: string; title: string; description?: string; category: string;
  starts_at: string; ends_at?: string; location?: string;
  subsystem_id?: string; created_by?: string; created_at: string;
}

export const INVENTORY_CATEGORIES = [
  'Fixadores', 'Rolamentos', 'Transmissão', 'Freios', 'Suspensão', 'Direção',
  'Motor e powertrain', 'Eletrônica', 'Elétrica', 'Pneus e rodas', 'Estrutura',
  'Cálculo Estrutural', 'Consumíveis', 'Ferramentas de medição', 'Segurança', 'Outros',
] as const;

export interface InventoryItem {
  id: string; name: string; sku?: string; category: string; unit: string;
  quantity: number; min_quantity: number; location: string;
  subsystem_id?: string; notes?: string; is_active: boolean; created_at: string;
}

export type InventoryMoveType = 'entrada' | 'retirada' | 'devolucao' | 'reserva' | 'ajuste';
export interface InventoryTransaction {
  id: string; item_id: string; type: InventoryMoveType; quantity: number;
  balance_after: number; reason?: string; performed_by?: string; created_at: string;
  /** Necessidade atendida pela movimentação (migration 0020). */
  material_need_id?: string | null;
}

export interface Tool {
  id: string; name: string; category: string; location: string;
  status: 'disponivel' | 'em_uso' | 'manutencao' | 'indisponivel';
  responsible_id?: string | null; notes?: string; created_at: string;
}

export interface PurchaseRequest {
  id: string; title: string; description?: string; subsystem_id?: string;
  /** Projeto ligado (migration 0009): alimenta a página do projeto. */
  project_id?: string | null;
  estimated_value: number; supplier_name?: string;
  /** Rascunho (0090, M3): lista de compra gerada de formulário,
   *  em revisão por quem pediu, ainda não é pedido. */
  status: 'rascunho' | 'solicitada' | 'em_cotacao' | 'aprovada' | 'rejeitada' | 'comprada' | 'recebida' | 'cancelada';
  requested_by?: string; created_at: string;
  // Integração operacional (migration 0020): ligação atividade/necessidade/
  // item e quantidade pedida (base do recebimento parcial derivado).
  task_id?: string | null; material_need_id?: string | null;
  inventory_item_id?: string | null; quantity_requested?: number | null;
  unit?: string | null; approved_by?: string | null;
  approved_at?: string | null; purchased_at?: string | null;
  /** Cronograma da compra (0064, C5): quando o material é necessário
   *  e quando a entrega é prevista. Sem data, fora do cálculo,
   *  declarado como buraco, nunca como no prazo. */
  needed_by?: string | null;
  expected_delivery_at?: string | null;
}

/** Tipo do lançamento (0053): receita é outra entrada, arrecadação
 *  é captação da equipe e alimenta a meta do mês, despesa é saída.
 *  Patrocínio não é tipo: a verba nasce na Gestão e projeta como
 *  receita ligada. */
export type FinancialTransactionType =
  'receita' | 'arrecadacao' | 'despesa';

export interface FinancialTransaction {
  id: string; description: string; category: string;
  type: FinancialTransactionType; amount: number; status: 'previsto' | 'realizado' | 'cancelado';
  due_at?: string; paid_at?: string; subsystem_id?: string; created_at: string;
  /** Compra que gerou o lançamento (migration 0020; um por compra). */
  purchase_request_id?: string | null;
  /** Patrocínio que gerou o lançamento (0046): projeção da
   *  contribuição financeira da Gestão, um por contribuição. Lançamento
   *  ligado não edita nem exclui no Financeiro. */
  sponsor_id?: string | null;
  sponsorship_contribution_id?: string | null;
}

/** Meta de arrecadação do mês (0047, alimentada só por arrecadação
 *  realizada desde a 0053). Leitura da tabela só com acesso
 *  completo; o dashboard geral recebe meta e progresso agregados
 *  pela RPC finance_dashboard. */
export interface FinanceGoal {
  id: string;
  /** Mês da meta, primeiro dia (AAAA-MM-01). */
  month: string;
  amount: number;
  updated_by?: string | null;
  created_at: string;
  updated_at?: string;
}

/** Histórico de troca da meta (0047), só acesso completo. */
export interface FinanceGoalHistory {
  id: string;
  month: string;
  previous_amount?: number | null;
  amount: number;
  changed_by?: string | null;
  created_at: string;
}

export interface SubsystemSpending {
  subsystem_id: string | null;
  subsystem_name: string;
  /** Total realizado no ano do tipo agregado (despesa ou arrecadação). */
  total: number;
  /** Participação no total do ano, 0 a 1. */
  share: number;
  /** Acumulado mês a mês, janeiro a dezembro. */
  cumulative_by_month: number[];
}

export interface FinanceDashboard {
  /** true quando quem lê tem acesso completo aos lançamentos. */
  full_access: boolean;
  year: number;
  /** Saldo em caixa: receitas e arrecadações realizadas menos
   *  despesas realizadas. */
  balance: number;
  goal: {
    month: string;
    amount: number | null;
    /** Arrecadações realizadas no mês da meta (0053). Receita e
     *  patrocínio não alimentam a meta de arrecadação. */
    captured: number;
    /** 0 a 1, null sem meta definida ou meta zero. */
    progress: number | null;
  };
  week_expenses: {
    /** Segunda a domingo da semana corrente. */
    starts_at: string;
    ends_at: string;
    total: number;
  };
  payables: {
    /** Despesas previstas em aberto, todas. */
    total: number;
    count: number;
    overdue_total: number;
    overdue_count: number;
    /** Próximos 30 dias, incluindo hoje, sem as vencidas. */
    next_30_total: number;
    next_30_count: number;
    /** Vencimento futuro mais próximo, agregado do dia. Sem credor. */
    next_due_at: string | null;
    next_due_total: number;
    /** Previstas sem vencimento cadastrado (0070). Null quando a RPC
     *  antiga não separa: a tela declara a falta, nunca estima. */
    no_due_total: number | null;
    no_due_count: number | null;
  };
  /** Gastos realizados por subsistema no ano, só linhas com
   *  subsistema: despesa sem subsistema não é gasto de subsistema
   *  nenhum e fica fora do ranking. O share de cada linha é sobre
   *  o total com subsistema, base declarada na tela. */
  subsystem_spending: SubsystemSpending[];
  /** Total de despesas realizadas do ano, com e sem subsistema:
   *  a parcela sem subsistema não some do total. */
  subsystem_spending_total: number;
  /** Parcela do total do ano sem subsistema, fora do ranking. */
  subsystem_spending_without_subsystem_total: number;
  /** Anos com lançamento, do agregado (0049): o seletor de ano do
   *  Financeiro não depende de enxergar lançamento individual.
   *  Ausente em resposta antiga da RPC, antes da 0049. */
  years?: number[];
  /** Totais do detalhe, do mesmo agregado (0049): Financeiro,
   *  Início, Relatórios e CalangoGPT leem daqui, nunca somam a
   *  coleção paginada em memória. Ausente antes da 0049. */
  totals?: {
    /** Só receita genérica, sem arrecadação (0053). */
    receitas_realizadas: number;
    arrecadacoes_realizadas: number;
    despesas_realizadas: number;
    previstos_count: number;
    previstos_receitas: number;
    previstos_arrecadacoes: number;
    previstos_despesas: number;
    /** Previsto líquido, fora do saldo. */
    previstos_net: number;
    lancamentos_count: number;
  };
}

export interface Sponsor {
  id: string; name: string; segment?: string | null;
  /** Etapa legada do funil, sincronizada a partir de status (0046). */
  stage: 'prospecto' | 'contato' | 'proposta' | 'negociacao' | 'fechado' | 'encerrado';
  /** Status canônico na Gestão (0046). */
  status?: 'ativo' | 'negociacao' | 'nao_renovou' | 'encerrado' | 'recusado';
  starts_at?: string | null; ends_at?: string | null;
  renewal_at?: string | null;
  /** Plano aderido (0051 e 0057): Diamante, Platina, Ouro, Prata
   *  ou Bronze, do melhor para o pior na tela. */
  plan_id?: string | null;
  /** Tipos de patrocínio que a empresa fornece (0057), seleção
   *  múltipla. Ausente em ambiente anterior à 0057. */
  sponsorship_types?: string[];
  owner_id?: string | null;
  notes?: string | null; created_at: string; updated_at?: string;
}

/** Contato da empresa (0046): leitura só de quem gerencia patrocínio,
 *  do núcleo Patrocínios e Parcerias ou do Financeiro. Nunca entra no
 *  CalangoGPT. */
export interface SponsorContact {
  id: string; sponsor_id: string;
  contact_name?: string | null; contact_email?: string | null;
  contact_phone?: string | null; private_notes?: string | null;
  created_at: string; updated_at?: string;
}

/** O que a empresa patrocinou (0046): uma linha por tipo de apoio.
 *  Valor financeiro não mora aqui: fica em
 *  SponsorshipFinancialAmount, com a permissão do Financeiro. */
export interface SponsorshipContribution {
  id: string; sponsor_id: string;
  kind: 'financeiro' | 'materiais' | 'licencas' | 'mentoria'
    | 'servicos' | 'equipamentos' | 'outro';
  description?: string | null;
  /** Valor estimado só de apoio não financeiro. */
  estimated_value?: number | null;
  status: 'previsto' | 'confirmado' | 'entregue' | 'cancelado';
  starts_at?: string | null; ends_at?: string | null;
  received_at?: string | null;
  counterparty_promised?: string | null;
  counterparty_status?: 'nao_aplica' | 'pendente' | 'entregue';
  counterparty_due_at?: string | null;
  counterparty_delivered_at?: string | null;
  created_at: string; updated_at?: string;
}

/** Valor da contribuição financeira (0046), leitura com
 *  finance.view, sponsors.manage ou núcleo de Patrocínios. */
export interface SponsorshipFinancialAmount {
  id: string; contribution_id: string; amount: number;
  created_at: string; updated_at?: string;
}

/** Histórico de mudança de status do patrocinador (0046), gravado
 *  pelo banco a cada troca. */
export interface SponsorStatusHistory {
  id: string; sponsor_id: string;
  from_status?: string | null; to_status: string;
  note?: string | null; changed_by?: string | null;
  created_at: string;
}

/** Plano de patrocínio (0051 e 0057): catálogo fixo Diamante,
 *  Platina, Ouro, Prata e Bronze na tela, editável por quem gerencia
 *  patrocínios. Nível esperado
 *  em texto qualitativo; valor esperado em dinheiro mora em
 *  SponsorshipPlanAmount, restrito, nunca nesta linha pública. */
export interface SponsorshipPlan {
  id: string;
  slug: 'bronze' | 'prata' | 'ouro' | 'platina' | 'diamante';
  name: string; sort_order: number; color: string;
  contribution_description?: string | null;
  is_active?: boolean;
  created_at: string; updated_at?: string;
}

/** Valor esperado do plano (0051), leitura com finance.view,
 *  sponsors.manage ou núcleo de Patrocínios. Não projeta lançamento:
 *  verba continua nascendo da contribuição financeira (0046). */
export interface SponsorshipPlanAmount {
  id: string; plan_id: string; expected_amount: number;
  created_at: string; updated_at?: string;
}

/** Contrapartida do plano (0051), herdada como checklist da empresa
 *  vinculada. Desativada sai do plano vigente sem apagar checklist. */
export interface SponsorshipPlanCounterparty {
  id: string; plan_id: string; title: string;
  description?: string | null; sort_order?: number;
  is_active?: boolean;
  created_at: string; updated_at?: string;
}

/** Histórico de troca de plano (0051), gravado pelo banco. */
export interface SponsorPlanHistory {
  id: string; sponsor_id: string;
  from_plan_id?: string | null; to_plan_id?: string | null;
  note?: string | null; changed_by?: string | null;
  created_at: string;
}

/** Item do checklist herdado do plano (0051), título em retrato.
 *  Contrapartida própria das contribuições fica onde estava. */
export interface SponsorPlanCounterparty {
  id: string; sponsor_id: string;
  plan_counterparty_id?: string | null;
  title: string;
  status: 'pendente' | 'entregue' | 'nao_aplica';
  due_at?: string | null; delivered_at?: string | null;
  notes?: string | null;
  created_at: string; updated_at?: string;
}

export interface Competition {
  id: string; name: string; location?: string; starts_at?: string; ends_at?: string;
  status: string; notes?: string; created_at: string;
  /** Fonte oficial do resultado (0043, PT2). Vazio nunca é sobrescrito. */
  source_url?: string | null; source_label?: string | null;
}

export interface CompetitionChecklistItem {
  id: string; competition_id: string; title: string;
  category?: string | null; is_done: boolean;
  responsible_id?: string | null; due_at?: string | null;
  template_key?: string | null; subsystem_id?: string | null;
  sort_order?: number; notes?: string | null;
  completed_at?: string | null; completed_by?: string | null;
  created_at: string; updated_at?: string;
}

/**
 * Participação de um protótipo numa competição (0039, CP1): muitos
 * para muitos, único por par. Colocação, pontos e equipes são o
 * resultado oficial como publicado, nulos enquanto não saiu.
 * status: 'Inscrita' | 'Confirmada' | 'Competiu' | 'Não compareceu' |
 * 'Desclassificada' (valores em lib/prototypes.ts).
 */
export interface CompetitionEntry {
  id: string; competition_id: string; prototype_id: string;
  car_number?: string | null; category?: string | null;
  overall_position?: number | null; total_points?: number | null;
  teams_count?: number | null; status: string;
  notes?: string | null; created_at: string; updated_at?: string;
  source_url?: string | null; source_label?: string | null;
}

/**
 * Resultado por prova de uma participação (0040, CP2).
 * event_kind: 'Estática' | 'Dinâmica' | 'Apresentação' | 'Inspeção' |
 * 'Geral'. status: 'Pontuou' | 'Não pontuou' | 'Não participou' |
 * 'Desclassificado' (valores em lib/prototypes.ts).
 * event_key (0044): chave do catálogo fixo das sete provas
 * (lib/provas-competicao.ts), nula em registro fora do catálogo
 * preservado. A colocação geral mora na participação, nunca aqui.
 */
export interface CompetitionResult {
  id: string; entry_id: string; event_name: string; event_kind: string;
  event_key?: string | null;
  position?: number | null; points?: number | null;
  measure?: string | null; status: string;
  notes?: string | null; created_at: string;
  /** Gráfico do subsistema como dado (0043, PT2). */
  measure_value?: number | null; measure_unit?: string | null;
  source_url?: string | null; source_label?: string | null;
}

/**
 * Premiação de uma participação (0040, CP2). photo_path é o caminho no
 * bucket privado `competicoes`, prefixo `premiacoes/<competition_id>/`.
 * award_type: 'Troféu' | 'Medalha' | 'Certificado' | 'Menção' |
 * 'Prêmio' | 'Outro' (valores em lib/prototypes.ts).
 */
export interface CompetitionAward {
  id: string; entry_id: string; title: string; award_type: string;
  category?: string | null; position?: number | null;
  photo_path?: string | null; received_at?: string | null;
  notes?: string | null; created_at: string;
}

/**
 * Pessoa da equipe presente numa etapa (0045, R4). Liga membro e
 * função na competição para história, certificado e currículo
 * interno. Observação é interna e nunca entra na exportação.
 */
export interface CompetitionParticipant {
  id: string; competition_id: string; member_id: string;
  role: string; notes?: string | null;
  created_at: string; updated_at?: string;
}

export interface DriverRecord {
  id: string; member_id?: string; name: string; license_category?: string;
  license_expires_at?: string; medical_clearance_at?: string;
  training_hours: number; notes?: string; created_at: string;
}

export interface RecruitmentProcess {
  id: string; name: string; status: string; opens_at?: string; closes_at?: string;
  description?: string; created_at: string;
}

export interface Candidate {
  id: string; process_id?: string; name: string; email?: string; course?: string;
  subsystem_interest?: string;
  stage: 'inscrito' | 'triagem' | 'entrevista' | 'dinamica' | 'aprovado' | 'reprovado';
  notes?: string; created_at: string;
}

export interface KnowledgeArticle {
  id: string; title: string; body: string; category: string;
  subsystem_id?: string; author_id?: string; is_published: boolean;
  /** Link externo do acervo (migration 0042): índice da biblioteca. */
  external_url?: string | null;
  created_at: string; updated_at: string;
}

/** Fornecedor recomendado (public.suppliers, subsystem_id na 0042). */
export interface Supplier {
  id: string; name: string; segment?: string | null;
  contact_name?: string | null; email?: string | null;
  phone?: string | null; notes?: string | null;
  subsystem_id?: string | null; website_url?: string | null;
  is_active: boolean; created_at: string; updated_at?: string;
}

export interface EngDocument {
  id: string; title: string; doc_type: string; subsystem_id?: string;
  prototype_id?: string;
  /** Projeto ligado (migration 0009): alimenta a página do projeto. */
  project_id?: string | null;
  version: string; status: string; notes?: string; created_at: string;
  /** Última atualização registrada; base da idade de revisão. */
  updated_at?: string | null;
  /** Link externo oficial ou de acervo (migration 0042). */
  external_url?: string | null;
  /** Arquivo no bucket privado documentos (0003; prefixo manuais na 0043). */
  storage_path?: string | null;
}

export interface ValidationRecord {
  id: string; title: string; subsystem_id?: string; prototype_id?: string;
  result: 'pendente' | 'aprovado' | 'reprovado' | 'parcial';
  scheduled_at?: string; notes?: string; created_at: string;
}

export interface Nonconformity {
  id: string; title: string; subsystem_id?: string; severity: 'baixa' | 'media' | 'alta' | 'critica';
  status: 'aberta' | 'em_tratamento' | 'fechada'; description?: string; created_at: string;
}

export interface Notification {
  id: string; title: string; body?: string; href?: string;
  /** Destinatário (null = aviso geral). Título/corpo NUNCA carregam dado
   *  sensível (CPF/RG/saúde/emergência). */
  user_id?: string;
  is_read: boolean; created_at: string;
}

// ---------------------------------------------------------------------------
// Mapa de Dependências (migration 0010, lib/graph.ts)
// ---------------------------------------------------------------------------

/** Tipos de entidade que viram nó no mapa. Financeiro/pilotos/patrocínios
 *  NÃO são nós (restrito não vaza pelo grafo); requisitos não têm coleção
 *  na interface hoje, então também não viram nó inventado. */
export type GraphEntityType =
  | 'prototipo' | 'subsistema' | 'projeto' | 'tarefa' | 'marco'
  | 'item_estoque' | 'documento' | 'compra' | 'membro' | 'competicao'
  | 'validacao';

export type RelationType =
  | 'PERTENCE_A' | 'CONTEM' | 'DEPENDE_DE' | 'BLOQUEIA' | 'RELACIONADO_A'
  | 'UTILIZA' | 'REQUER' | 'DOCUMENTADO_POR' | 'VALIDADO_POR'
  | 'RESPONSAVEL_POR' | 'FORNECIDO_POR' | 'FINANCIADO_POR' | 'SUBSTITUI'
  | 'REVISA' | 'ASSOCIADO_A' | 'AFETADO_POR';

/** Relação manual entre entidades (tabela entity_relationships). Relações
 *  derivadas de FK/depends_on_ids NÃO são recadastradas aqui. Exclusão é
 *  lógica (deleted_at/deleted_by) e auditada — nunca some sem registro. */
export interface EntityRelationship {
  id: string;
  source_type: GraphEntityType; source_id: string;
  target_type: GraphEntityType; target_id: string;
  relation_type: RelationType;
  notes?: string | null;
  created_by?: string | null; created_at: string;
  updated_at?: string;
  deleted_at?: string | null; deleted_by?: string | null;
}

export type TemporalDependencyType = 'FS' | 'SS' | 'FF' | 'SF';

/**
 * Metadados da dependência temporal entre tarefas (task_dependencies).
 * Fonte da verdade da MEMBRESIA continua sendo tasks.depends_on_ids (0006):
 * esta tabela guarda tipo FS/SS/FF/SF, lag, justificativa e criticidade do
 * par predecessora→sucessora, e o trigger da 0010 sincroniza depends_on_ids
 * (inserir aqui adiciona o id; excluir aqui remove). Par presente só em
 * depends_on_ids aparece no mapa como FS sem metadados, sem duplicar aresta.
 */
export interface TaskDependency {
  id: string;
  predecessor_id: string; successor_id: string;
  dependency_type: TemporalDependencyType;
  lag_days: number;
  justification?: string | null;
  criticality: 'baixa' | 'media' | 'alta' | 'critica';
  created_by?: string | null; created_at: string; updated_at?: string;
}

/** Visualização salva do mapa (graph_views): filtros, visão, viewport e
 *  posições/fixados. Escopo pessoal = só o dono; equipe = engineering.view
 *  lê, dono edita/exclui, criar de equipe exige engineering.manage
 *  (migration 0011, RLS). */
export interface GraphView {
  id: string;
  owner_id?: string | null;
  scope?: 'pessoal' | 'equipe' | null;
  name: string;
  /** JSON serializado: { filters, viewMode, viewport, positions, pinned } */
  config: string;
  created_at: string; updated_at?: string;
}

/** Posição manual de um nó numa visão salva (graph_node_positions). */
export interface GraphNodePosition {
  id: string;
  view_id: string;
  entity_type: GraphEntityType; entity_id: string;
  x: number; y: number; pinned: boolean;
  created_at: string;
}

/** Simulação What If? salva (impact_simulations) — registro isolado,
 *  nunca aplicado ao dado oficial sem confirmação explícita e permissão. */
export interface ImpactSimulation {
  id: string;
  owner_id?: string | null;
  name: string;
  /** JSON serializado do cenário + resultado resumido. */
  scenario: string;
  created_at: string;
}

// ---------------------------------------------------------------------------
// CalangoGPT (migration 0013, lib/cali.ts) — assistente interno da CalangoTec.
// "A inteligência por trás de cada conquista."
//
// REGRAS QUE ESTES TIPOS CARREGAM:
// * O CalangoGPT nunca acessa mais do que quem pergunta: ferramenta verifica a
//   permissão do módulo dono antes de ler, e o resultado só contém o que a
//   pessoa já poderia abrir na tela do módulo.
// * Dado sensível de membro (CPF/RG/telefone/e-mail pessoal/sangue/alergias/
//   emergência) NUNCA entra em conversa, contexto, ferramenta, embedding,
//   memória, log ou provedor. Membro, para o CalangoGPT, é só diretório:
//   exibição, cargo, subsistema, competências e responsabilidades.
// * Sem provedor configurado no servidor, o CalangoGPT roda em MODO LOCAL
//   identificado: respostas determinísticas das ferramentas internas sobre
//   os dados cadastrados, custo zero declarado, nunca fingindo ser um LLM.
// * Escrita só com prévia → confirmação vinculada à ação exata →
//   idempotência → auditoria → resultado real (AiActionRun).
// ---------------------------------------------------------------------------

export type AiSpecialty =
  | 'geral' | 'engenharia' | 'gestao' | 'financeiro' | 'competicao'
  | 'academy' | 'dados' | 'inovacao' | 'automatico';

/** Origem de cada afirmação/fonte exibida — nunca misturar sem rótulo. */
export type AiSourceKind =
  | 'interno' | 'documento' | 'conhecimento_geral' | 'externo' | 'inferencia';

export interface AiCitation {
  kind: AiSourceKind;
  label: string;
  /** Rota interna do registro citado (citação clicável). */
  href?: string;
  detail?: string;
}

/** Card estruturado seguro (nunca HTML do modelo). */
export interface AiCard {
  kind: 'tarefa' | 'projeto' | 'estoque' | 'financeiro' | 'compra'
    | 'documento' | 'competicao' | 'membro' | 'tabela' | 'grafico'
    | 'indicadores' | 'referencias' | 'previa' | 'impacto' | 'aviso';
  title: string;
  lines?: string[];
  href?: string;
  table?: { headers: string[]; rows: string[][] };
  /** Barras simples derivadas de contagens explícitas (sem percentual inventado). */
  bars?: { label: string; value: number; max: number }[];
  indicators?: { label: string; value: string }[];
}

export interface AiConversation {
  id: string;
  owner_id?: string | null;
  title: string;
  specialty: AiSpecialty;
  /** JSON serializado do contexto selecionado (referências autorizadas). */
  context: string;
  is_archived: boolean;
  is_favorite: boolean;
  created_at: string;
  updated_at?: string;
}

export interface AiMessage {
  id: string;
  conversation_id: string;
  owner_id?: string | null;
  role: 'user' | 'assistant' | 'system';
  content: string;
  specialty?: AiSpecialty;
  /** 'local' = ferramenta interna determinística; 'provedor' = LLM real. */
  mode?: 'local' | 'provedor';
  provider?: string;
  model?: string;
  /** JSON serializado: AiCitation[] (só registros que a pessoa pode abrir). */
  citations?: string;
  /** JSON serializado: AiCard[]. */
  cards?: string;
  /** JSON serializado: nomes das ferramentas executadas nesta resposta. */
  tools_used?: string;
  feedback?: 'util' | 'nao_util' | null;
  created_at: string;
}

export type AiMemoryScope =
  | 'conversa' | 'individual' | 'subsistema' | 'projeto' | 'prototipo'
  | 'institucional';

export interface AiMemory {
  id: string;
  scope: AiMemoryScope;
  scope_id?: string | null;
  content: string;
  /** Nada vira memória permanente sozinho: sugestão → aprovação humana. */
  status: 'pendente' | 'aprovada' | 'rejeitada' | 'arquivada';
  origin: string;
  owner_id?: string | null;
  proposed_by?: string | null;
  approved_by?: string | null;
  valid_until?: string | null;
  /** Motivo da rejeição, registrado por quem decidiu (0067). */
  decision_reason?: string | null;
  decided_by?: string | null;
  decided_at?: string | null;
  /** Motivo de desarquivar ou reabrir, de quem propôs (0067). */
  reopen_reason?: string | null;
  reopened_by?: string | null;
  reopened_at?: string | null;
  created_at: string;
  updated_at?: string;
}

export type AiActionStatus =
  | 'previa' | 'confirmada' | 'executada' | 'recusada' | 'expirada' | 'falhou';

/** Prévia de escrita + confirmação vinculada + idempotência + auditoria. */
export interface AiActionRun {
  id: string;
  owner_id?: string | null;
  conversation_id?: string | null;
  tool: string;
  /** JSON serializado dos parâmetros validados (sem dado sensível). */
  payload: string;
  /** Hash da ação exata (ferramenta + payload + dono): confirmação só vale
   *  para esta prévia; mudar qualquer campo invalida a confirmação. */
  confirmation_hash: string;
  idempotency_key: string;
  status: AiActionStatus;
  /** JSON serializado do resultado real (id/rota do registro criado). */
  result?: string | null;
  expires_at?: string | null;
  created_at: string;
  updated_at?: string;
}

/** Auditoria do CalangoGPT: ação/ferramenta/resultado — nunca conteúdo sensível,
 *  nunca o texto integral da conversa de outra pessoa. */
export interface AiAuditLog {
  id: string;
  actor_id?: string | null;
  action: string;
  tool?: string | null;
  detail?: string;
  created_at: string;
}

/** Uso gravado pelo SERVIDOR (rotas /api/cali/*). Tokens são os reais
 *  informados pelo provedor; quando o provedor não informa, null
 *  (desconhecido) — nunca 0 silencioso. Modo local: 0 declarado.
 *  Estimativa de custo só com preço configurado. */
export interface AiUsageRecord {
  id: string;
  actor_id?: string | null;
  mode: 'local' | 'provedor';
  provider?: string | null;
  model?: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  /** Estimativa rotulada; null = sem preço configurado (não inventar). */
  estimated_cost_usd?: number | null;
  /** Origem dos tokens (0018): 'real' | 'estimado' | 'desconhecido' |
   *  'local'. Com 'desconhecido', tokens gravados 0 NÃO são medição. */
  usage_source?: 'real' | 'estimado' | 'desconhecido' | 'local';
  created_at: string;
}

/** Trecho indexado para RAG. Permissão exigida gravada no trecho e
 *  verificada ANTES de recuperar/enviar; restrito não indexa sem autorização. */
export interface AiKnowledgeChunk {
  id: string;
  source_type: string;
  source_id: string;
  title: string;
  section?: string;
  version?: string;
  content: string;
  required_permission?: Permission | null;
  subsystem_id?: string | null;
  /** Legado da 0013, sem uso novo desde a 0065. */
  embedding?: string | null;
  /** Vetor persistido (0065). Nunca desce para o navegador: a carga
   *  da coleção lê colunas nomeadas sem o vetor. */
  embedding_values?: number[] | null;
  embedding_model?: string | null;
  embedding_dimensions?: number | null;
  embedding_content_hash?: string | null;
  embedded_at?: string | null;
  created_at: string;
  updated_at?: string;
}

/** Extração de PDF ou planilha cadastrada e conferida (0065): só
 *  conferida por outra pessoa indexa, com a permissão da fonte.
 *  Regulamento sem extração conferida não é lido pelo assistente. */
export interface AiKnowledgeExtraction {
  id: string;
  kind: 'pdf' | 'planilha';
  is_regulamento: boolean;
  document_id?: string | null;
  source_title: string;
  source_url?: string | null;
  source_version?: string | null;
  section?: string | null;
  page_label?: string | null;
  extracted_text: string;
  required_permission: Permission;
  subsystem_id?: string | null;
  status: 'pendente' | 'conferida' | 'rejeitada' | 'arquivada';
  created_by?: string | null;
  checked_by?: string | null;
  checked_at?: string | null;
  check_note?: string | null;
  created_at: string;
  updated_at?: string;
}

/** Rascunho gerado pela CalangoGPT (relatório/ata/briefing/plano/proposta/resumo).
 *  Nasce rascunho, exige revisão humana e nunca é "aprovado oficial". */
export interface AiDraft {
  id: string;
  owner_id?: string | null;
  kind: string;
  title: string;
  content: string;
  status: 'rascunho' | 'em_revisao' | 'descartado';
  created_at: string;
  updated_at?: string;
}

/** Configuração operacional do CalangoGPT (linha única; provedor/modelo/chave são
 *  SÓ do servidor via variáveis de ambiente — nunca nesta tabela). */
export interface AiSettings {
  id: string;
  external_search_enabled: boolean;
  daily_message_limit: number;
  monthly_budget_usd?: number | null;
  retention_days: number;
  retention_last_run_at?: string | null;
  retention_last_deleted?: number | null;
  created_at: string;
  updated_at?: string;
}

/** Estado completo da aplicação (demo: localStorage; Supabase: tabelas). */
/** Catálogo de marcos de integração do macro (0061, C2): escada fixa
 *  da equipe, editável pela Capitania. Marco de integração é tarefa
 *  marco com integration_key apontando para uma chave daqui. */
export interface ScheduleMilestoneCatalogItem {
  id: string; key: string; label: string;
  sort_order: number; is_active: boolean;
  created_at?: string; updated_at?: string;
}

/** Foto do plano aprovado (0062, C3): linha de base imutável do
 *  projeto, com prazos de projeto, marcos e tarefas no snapshot.
 *  Replanejar cria outra; a anterior nunca é apagada nem editada. */
export interface ProjectBaseline {
  id: string; project_id: string; label: string;
  approved_by?: string | null; approved_at: string;
  snapshot: {
    project: { starts_at?: string | null; ends_at?: string | null };
    tasks: {
      id: string; title: string;
      starts_at?: string | null; due_at?: string | null;
      is_milestone: boolean;
    }[];
  };
  created_at: string;
}

/** Limite de trabalho em andamento por subsistema (0063, C4):
 *  configurável pela liderança, aviso sem trava. Sem linha, vale o
 *  padrão conservador declarado em lib/cronogramas.ts. */
export interface SubsystemWipLimit {
  id: string; subsystem_id: string; wip_limit: number;
  updated_by?: string | null; updated_at?: string;
}

/** Configuração da cadência semanal (0063, C4): dia de virada do
 *  ciclo da reunião e limite de em andamento por pessoa. Linha única. */
export interface ScheduleSettings {
  id: string; week_start_day: number; person_wip_limit: number;
  updated_by?: string | null; updated_at?: string;
}

/** Metadados de uma versão do Modelo CAD (0008, 0017, 0019, 0093).
 *  A lista de peças do arquivo não mora no banco, mas a contagem da
 *  cena mora desde a 0093: part_count e a identificação gravam
 *  quando quem tem engineering.manage abre a prévia ou envia o
 *  modelo. Null é modelo ainda não contado, nunca zero. Peça
 *  associada (CadComponentLink) é outra contagem, a das peças
 *  ligadas a registros da plataforma. storage_path nunca é exposto
 *  em leitura do CalangoGPT, só metadado. */
export interface CadModelRecord {
  id: string; name: string; original_filename?: string;
  format: string; size_bytes?: number;
  subsystem_id?: string | null; prototype_id?: string | null;
  is_current: boolean; uploaded_by?: string | null;
  notes?: string | null; unit?: string | null;
  external_url?: string | null; original_size_bytes?: number | null;
  part_count?: number | null;
  parts_named?: number | null;
  parts_generic?: number | null;
  parts_unnamed?: number | null;
  bbox_width?: number | null;
  bbox_height?: number | null;
  bbox_length?: number | null;
  scene_counted_at?: string | null;
  created_at: string; updated_at?: string;
}

/** Associação de componente do CAD a registro da plataforma (0021).
 *  component_name é o retrato do rótulo da peça no vínculo. */
export interface CadComponentLink {
  id: string; cad_model_id: string; component_key: string;
  component_name: string; subsystem_slug?: string | null;
  link_type: string;
  task_id?: string | null; purchase_request_id?: string | null;
  document_id?: string | null; inventory_item_id?: string | null;
  subsystem_id?: string | null;
  created_by?: string | null; created_at: string;
}

/** Solicitação de cargo como o banco entrega (0037), recorte de
 *  contagem para a Administração agregada do CalangoGPT: nenhum
 *  campo pessoal é exibido, só status contado. */
export interface RoleChangeRequestRecord {
  id: string; member_id: string; requested_by: string;
  status: string; created_at: string; decided_at?: string | null;
}

export interface HubData {
  seasons: Season[];
  members: Member[];
  prototypes: Prototype[];
  subsystems: Subsystem[];
  // Hierarquia H1+H2 (0033): núcleos de Gestão, vínculos e selos
  // técnicos vivem fora do HubData (estado próprio no store, lido de
  // gestao_nucleos/nucleo_members/system_admins); os tipos são
  // GestaoNucleo/NucleoMember/SystemAdmin acima.
  projects: Project[];
  tasks: Task[];
  task_comments: TaskComment[];
  task_checklist_items: TaskChecklistItem[];
  task_links: TaskLink[];
  task_history: TaskHistoryEvent[];
  announcements: Announcement[];
  events: CalendarEvent[];
  inventory_items: InventoryItem[];
  inventory_transactions: InventoryTransaction[];
  tools: Tool[];
  purchase_requests: PurchaseRequest[];
  financial_transactions: FinancialTransaction[];
  finance_goals: FinanceGoal[];
  finance_goal_history: FinanceGoalHistory[];
  /** Agregados da RPC finance_dashboard (0047, fonte única desde a
   *  OR3): a carga inicial injeta para Financeiro, Início,
   *  Relatórios e CalangoGPT local; o servidor injeta nas
   *  ferramentas. Null com finance_dashboard_error preenchido é
   *  indisponível declarado, nunca zero. Ausente só no demo, onde o
   *  mesmo cálculo roda sobre o seed fictício. */
  finance_dashboard?: FinanceDashboard | null;
  finance_dashboard_error?: string | null;
  sponsors: Sponsor[];
  sponsor_contacts: SponsorContact[];
  sponsorship_contributions: SponsorshipContribution[];
  sponsorship_financial_amounts: SponsorshipFinancialAmount[];
  sponsor_status_history: SponsorStatusHistory[];
  sponsorship_plans: SponsorshipPlan[];
  sponsorship_plan_amounts: SponsorshipPlanAmount[];
  sponsorship_plan_counterparties: SponsorshipPlanCounterparty[];
  sponsor_plan_history: SponsorPlanHistory[];
  sponsor_plan_counterparties: SponsorPlanCounterparty[];
  competitions: Competition[];
  // Participações, resultados por prova e premiações (0039/0040, CP1+CP2)
  competition_entries: CompetitionEntry[];
  competition_results: CompetitionResult[];
  competition_awards: CompetitionAward[];
  prototype_photos: PrototypePhoto[];
  competition_checklists: CompetitionChecklistItem[];
  competition_participants: CompetitionParticipant[];
  driver_records: DriverRecord[];
  recruitment_processes: RecruitmentProcess[];
  candidates: Candidate[];
  knowledge_articles: KnowledgeArticle[];
  documents: EngDocument[];
  suppliers: Supplier[];
  validation_records: ValidationRecord[];
  nonconformities: Nonconformity[];
  notifications: Notification[];
  ideas: Idea[];
  schedule_milestone_catalog: ScheduleMilestoneCatalogItem[];
  project_baselines: ProjectBaseline[];
  subsystem_wip_limits: SubsystemWipLimit[];
  schedule_settings: ScheduleSettings[];
  idea_votes: IdeaVote[];
  idea_events: IdeaEvent[];
  idea_attachments: IdeaAttachment[];
  reminders: Reminder[];
  entity_relationships: EntityRelationship[];
  task_dependencies: TaskDependency[];
  graph_views: GraphView[];
  graph_node_positions: GraphNodePosition[];
  impact_simulations: ImpactSimulation[];
  member_personal_data: MemberPersonalData[];
  member_health_data: MemberHealthData[];
  member_emergency_contacts: MemberEmergencyContact[];
  member_history: MemberHistoryEvent[];
  member_trajectory: MemberTrajectoryEntry[];
  sensitive_access_logs: SensitiveAccessLog[];
  member_data_requests: MemberDataRequest[];
  member_completeness: MemberCompleteness[];
  member_birthdays: MemberBirthday[];
  // CalangoGPT (0013)
  ai_conversations: AiConversation[];
  ai_messages: AiMessage[];
  ai_memories: AiMemory[];
  ai_action_runs: AiActionRun[];
  ai_audit_logs: AiAuditLog[];
  ai_usage_records: AiUsageRecord[];
  ai_knowledge_chunks: AiKnowledgeChunk[];
  ai_knowledge_extractions: AiKnowledgeExtraction[];
  ai_drafts: AiDraft[];
  ai_settings: AiSettings[];
  // Leitura do CalangoGPT (G2): coleções fora do store principal,
  // carregadas pelo servidor com a RLS de quem pergunta e semeadas
  // no demo. Opcionais porque a tela de cada área lê a sua tabela
  // direto; ausência aqui é declarada, nunca vira zero inventado.
  cad_models?: CadModelRecord[];
  cad_component_links?: CadComponentLink[];
  gestao_nucleos?: GestaoNucleo[];
  nucleo_members?: NucleoMember[];
  system_admins?: SystemAdmin[];
  role_change_requests?: RoleChangeRequestRecord[];
}

export type Collection = Exclude<
  keyof HubData, 'finance_dashboard' | 'finance_dashboard_error'
  | 'cad_models' | 'cad_component_links' | 'gestao_nucleos'
  | 'nucleo_members' | 'system_admins' | 'role_change_requests'>;
