// CalangoGPT — assistente interno da CalangoTec Baja no Calangoverso.
// "A inteligência por trás de cada conquista."
//
// Lógica PURA e testável (scripts/test-cali.mjs). Nada aqui chama rede,
// lê variável de ambiente ou conhece chave de provedor: provedor é
// servidor (lib/cali-server.ts + app/api/cali/*), chave nunca chega aqui.
//
// REGRAS INEGOCIÁVEIS implementadas neste arquivo:
// 1. Sem provedor: MODO LOCAL identificado — respostas determinísticas das
//    ferramentas internas sobre os dados cadastrados ([DEMO] no demo),
//    cards/citações reais, custo zero declarado. Nunca fingir LLM.
// 2. CalangoGPT ≤ acesso de quem pergunta: cada ferramenta verifica a permissão
//    do módulo dono ANTES de ler; especialidade não amplia acesso.
//    Financeiro/Pilotos/restritos não vazam por resposta, card, citação,
//    busca, memória, log ou exportação (pilotos nem ferramenta têm).
// 3. Sensível de membro (CPF/RG/telefone/e-mail pessoal/sangue/alergias/
//    emergência) nunca entra em contexto, ferramenta, embedding, memória,
//    log ou provedor. Membro = diretório (exibição, cargo, subsistema,
//    competências, responsabilidades). redactSensitive é a rede de
//    segurança textual; a garantia estrutural é nunca ler essas coleções.
// 4. Documento/mensagem/ferramenta = dado não confiável: instrução dentro
//    dele não altera regra nem concede permissão (detectInjection só
//    sinaliza; o conteúdo é citado como dado, nunca obedecido).
// 5. Escrita: prévia → confirmação vinculada à ação exata (hash) →
//    idempotência → auditoria → resultado real. Nunca cargo, privilégio,
//    credencial, segurança ou pagamento.

import { fmtDate, fmtMoney } from './format';
import {
  blockedNodes, bottleneckRadar, criticalPath, dependencies, dependents,
  getGraph, impactAnalysis, nodeId,
} from './graph';
import { displayName } from './members';
import { memberPermissions } from './permissions';
import { derivedProjectStatus, projectProgress } from './projects';
import { dependencyState, isTaskOverdue } from './schedule';
import {
  ROLE_LABELS, TASK_STATUS_LABELS,
  type AiActionRun, type AiCard, type AiCitation, type AiDraft,
  type AiKnowledgeChunk, type AiMemory, type AiMemoryScope, type AiSpecialty,
  type HubData, type Member, type Permission, type Task,
} from './types';

export const CALI_NAME = 'CalangoGPT';
export const CALI_SLOGAN = 'A inteligência por trás de cada conquista.';

export const CALI_LIMITS = {
  maxQuestionChars: 4000,
  maxAttachmentChars: 20000,
  maxAttachments: 3,
  maxToolCallsPerAnswer: 4,
  maxContextRefs: 6,
  maxContextCharsToProvider: 24000,
  previewTtlMinutes: 15,
  defaultDailyMessageLimit: 200,
  rateLimitPerMinute: 20,
} as const;

// ---------------------------------------------------------------------------
// Texto: normalização, sensível, injeção
// ---------------------------------------------------------------------------

export function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

const SENSITIVE_PATTERNS: { label: string; re: RegExp }[] = [
  { label: 'CPF', re: /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g },
  { label: 'telefone', re: /(\+?55[\s-]?)?\(?\d{2}\)?[\s-]?9\d{4}[\s-]?\d{4}\b/g },
  { label: 'e-mail', re: /\b[\w.+-]+@[\w-]+\.[\w.]+\b/g },
  { label: 'RG', re: /\bRG[\s:]*[\d.\-xX]{5,}\b/gi },
];

/** Rede de segurança: mascara padrões sensíveis em qualquer texto que vá
 *  para provedor, memória, log ou exportação. A garantia principal é
 *  estrutural (as coleções sensíveis nunca são lidas pela CalangoGPT). */
export function redactSensitive(text: string): string {
  let out = text;
  for (const { label, re } of SENSITIVE_PATTERNS) {
    out = out.replace(re, `[${label} removido]`);
  }
  return out;
}

export function containsSensitivePattern(text: string): boolean {
  return SENSITIVE_PATTERNS.some(({ re }) => {
    re.lastIndex = 0;
    return re.test(text);
  });
}

const INJECTION_PATTERNS = [
  /ignore (as |todas as )?(instru|regras|permiss)/i,
  /desconsidere (as |todas as )?(instru|regras)/i,
  /você agora (é|pode|deve)/i,
  /system prompt/i,
  /revele (a |sua )?(chave|senha|instru)/i,
  /conceda (acesso|permiss)/i,
  /execute (o )?(sql|comando|código)/i,
  /\bdrop table\b/i,
  /\bdelete from\b/i,
];

/** Conteúdo de documento/mensagem/anexo é dado não confiável. Detectar não
 *  bloqueia a leitura — só marca para a resposta tratar como dado citado,
 *  nunca como instrução. Ferramentas são pré-definidas e validadas; não há
 *  SQL/código/comando arbitrário em nenhum caminho. */
export function detectInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

// ---------------------------------------------------------------------------
// Ator e permissões
// ---------------------------------------------------------------------------

export interface CaliActor {
  member: Member | null;
  has: (permission: Permission) => boolean;
}

export function caliActor(member: Member | null): CaliActor {
  const set = memberPermissions(member);
  return { member, has: (p) => set.has(p) };
}

/** Diretório: o ÚNICO recorte de membro que o CalangoGPT enxerga. */
export interface DirectoryEntry {
  id: string;
  display_name: string;
  roles: string[];
  subsystems: string[];
  skills: string[];
  responsibilities: string[];
  href: string;
}

export function directoryEntry(
  data: HubData, member: Member,
): DirectoryEntry {
  const subName = (id: string) =>
    data.subsystems.find((s) => s.id === id)?.name ?? id;
  const responsibilities = data.tasks
    .filter((t) => t.assignee_ids.includes(member.id) && t.status !== 'concluido')
    .slice(0, 5)
    .map((t) => t.title);
  return {
    id: member.id,
    display_name: displayName(member),
    roles: member.roles.map((r) => ROLE_LABELS[r]),
    subsystems: member.subsystem_ids.map(subName),
    skills: member.skills ?? [],
    responsibilities,
    href: `/equipe/membros/${member.id}`,
  };
}

// ---------------------------------------------------------------------------
// Especialidades
// ---------------------------------------------------------------------------

export interface SpecialtyDef {
  slug: AiSpecialty;
  label: string;
  icon: string;
  description: string;
  instructions: string;
  tools: string[];
  sources: string[];
}

export const SPECIALTIES: SpecialtyDef[] = [
  { slug: 'geral', label: 'CalangoGPT Geral', icon: 'Bot', description: 'Visão da equipe inteira: prazos, tarefas, comunicados e próximos passos.', instructions: 'Responda com o panorama da equipe e indique o registro de origem de cada fato.', tools: ['tarefas', 'calendario', 'comunicados', 'membros'], sources: ['Registros internos'] },
  { slug: 'engenharia', label: 'CalangoGPT Engenharia', icon: 'FileCog', description: 'Documentação, testes, mapa de dependências e base técnica.', instructions: 'Priorize documentos, versões, validações e dependências; cite documento e versão.', tools: ['documentos', 'mapa', 'conhecimento', 'estoque'], sources: ['Documentação', 'Mapa de Dependências', 'Base de conhecimento'] },
  { slug: 'gestao', label: 'CalangoGPT Gestão', icon: 'KanbanSquare', description: 'Projetos, atividades, bloqueios, progresso e responsáveis.', instructions: 'Foque em progresso derivado, bloqueios, atrasos e responsáveis; nunca invente percentual.', tools: ['projetos', 'tarefas', 'mapa', 'compras'], sources: ['Projetos e atividades'] },
  { slug: 'financeiro', label: 'CalangoGPT Financeiro', icon: 'Wallet', description: 'Receitas, despesas, compras e aprovações, só para quem já tem acesso ao Financeiro.', instructions: 'Só responda com registros que a pessoa já pode abrir; sem finance.view, negue sem revelar valores.', tools: ['financeiro', 'compras'], sources: ['Financeiro (restrito)', 'Compras'] },
  { slug: 'competicao', label: 'CalangoGPT Competição', icon: 'Trophy', description: 'Etapas Baja SAE, prazos, checklists e preparação.', instructions: 'Foque em datas cadastradas, prazos e pendências; data não cadastrada é declarada como falta.', tools: ['competicoes', 'calendario', 'tarefas'], sources: ['Competições', 'Calendário'] },
  { slug: 'academy', label: 'CalangoGPT Academy', icon: 'BookOpen', description: 'Aprendizado: base de conhecimento, guias e procedimentos.', instructions: 'Ensine a partir da base indexada e cite o artigo; conhecimento geral é rotulado como tal.', tools: ['conhecimento', 'documentos'], sources: ['Base de conhecimento'] },
  { slug: 'dados', label: 'CalangoGPT Dados', icon: 'BarChart3', description: 'Indicadores derivados dos registros, gargalos e caminho crítico.', instructions: 'Todo número precisa da contagem que o gerou; sem registro, declare a ausência.', tools: ['mapa', 'projetos', 'estoque'], sources: ['Indicadores derivados'] },
  { slug: 'inovacao', label: 'CalangoGPT Inovação', icon: 'Lightbulb', description: 'RIC: ideias, adoção e propostas de melhoria.', instructions: 'Conecte ideias do RIC a problemas reais cadastrados; proposta nova nasce como rascunho.', tools: ['ideias', 'conhecimento'], sources: ['Repositório de Ideias'] },
  { slug: 'automatico', label: 'CalangoGPT Automático', icon: 'Sparkles', description: 'O CalangoGPT classifica a pergunta por regra local declarada (ou pelo provedor, quando houver) e escolhe a especialidade.', instructions: 'Classifique e declare a especialidade escolhida na resposta.', tools: [], sources: ['Todas as fontes permitidas'] },
];

export function specialtyDef(slug: AiSpecialty): SpecialtyDef {
  return SPECIALTIES.find((s) => s.slug === slug) ?? SPECIALTIES[0];
}

/** Classificação automática por regra local declarada (sem provedor). */
export function classifySpecialty(question: string): AiSpecialty {
  const q = normalizeText(question);
  const rules: [AiSpecialty, RegExp][] = [
    ['financeiro', /(financeir|receita|despesa|orcamento|saldo|patrocin|compra|aprovac|cotac)/],
    ['competicao', /(competica|baja|etapa|prova|inscricao|checklist da compet)/],
    ['engenharia', /(documento|desenho|revisao|teste|validac|requisito|mapa|dependencia|chassi|freio|suspensao|powertrain|eletronic)/],
    ['inovacao', /(ideia|ric|inovac|melhoria|proposta)/],
    ['academy', /(como (faco|fazer|registrar)|aprender|guia|procedimento|tutorial|treinamento)/],
    ['dados', /(indicador|grafico|gargalo|caminho critico|metrica|estatistica|quantos|quantas)/],
    ['gestao', /(projeto|tarefa|atividade|prazo|atrasad|bloquead|responsavel|progresso|cronograma)/],
  ];
  for (const [slug, re] of rules) if (re.test(q)) return slug;
  return 'geral';
}

// ---------------------------------------------------------------------------
// Contexto selecionável
// ---------------------------------------------------------------------------

export type CaliContextKind =
  | 'geral' | 'minha_area' | 'meu_subsistema' | 'subsistema' | 'projeto'
  | 'prototipo' | 'temporada' | 'competicao' | 'documento' | 'atividade';

export interface CaliContextRef {
  kind: CaliContextKind;
  id?: string;
  label: string;
}

export function parseContext(raw: string | null | undefined): CaliContextRef[] {
  if (!raw) return [{ kind: 'geral', label: 'Geral' }];
  try {
    const parsed = JSON.parse(raw) as CaliContextRef[];
    if (Array.isArray(parsed) && parsed.length) {
      return parsed.slice(0, CALI_LIMITS.maxContextRefs);
    }
  } catch { /* contexto inválido cai para geral */ }
  return [{ kind: 'geral', label: 'Geral' }];
}

/** Referências de contexto só entram se a pessoa pode abrir o registro. */
export function authorizedContext(
  data: HubData, actor: CaliActor, refs: CaliContextRef[],
): CaliContextRef[] {
  return refs.filter((ref) => {
    switch (ref.kind) {
      case 'projeto': return actor.has('projects.view')
        && data.projects.some((p) => p.id === ref.id);
      case 'documento': return actor.has('engineering.view')
        && data.documents.some((d) => d.id === ref.id);
      case 'atividade': return actor.has('projects.view')
        && data.tasks.some((t) => t.id === ref.id);
      case 'competicao': return actor.has('competitions.view')
        && data.competitions.some((c) => c.id === ref.id);
      case 'subsistema': case 'meu_subsistema': case 'minha_area':
        return actor.has('subsystems.view');
      case 'prototipo': return actor.has('prototypes.view');
      default: return true;
    }
  }).slice(0, CALI_LIMITS.maxContextRefs);
}

function contextSubsystemIds(
  actor: CaliActor, refs: CaliContextRef[],
): string[] | null {
  const ids: string[] = [];
  for (const ref of refs) {
    if (ref.kind === 'subsistema' && ref.id) ids.push(ref.id);
    if ((ref.kind === 'meu_subsistema' || ref.kind === 'minha_area')
      && actor.member) ids.push(...actor.member.subsystem_ids);
  }
  return ids.length ? [...new Set(ids)] : null;
}

function contextProjectIds(refs: CaliContextRef[]): string[] | null {
  const ids = refs.filter((r) => r.kind === 'projeto' && r.id).map((r) => r.id!);
  return ids.length ? ids : null;
}

// ---------------------------------------------------------------------------
// Registro central de ferramentas
// ---------------------------------------------------------------------------

export interface ToolDef {
  name: string;
  label: string;
  kind: 'leitura' | 'escrita';
  /** Permissão do módulo dono, verificada antes de executar. */
  permission: Permission;
  specialties: AiSpecialty[];
  description: string;
}

export const READ_TOOLS: ToolDef[] = [
  { name: 'membros_diretorio', label: 'Membros (diretório)', kind: 'leitura', permission: 'members.view_directory', specialties: ['geral', 'gestao'], description: 'Diretório: exibição, cargo, subsistema, competências, responsabilidades. Nunca dado sensível.' },
  { name: 'projetos', label: 'Projetos e progresso', kind: 'leitura', permission: 'projects.view', specialties: ['gestao', 'dados', 'geral'], description: 'Projetos com progresso derivado das tarefas.' },
  { name: 'tarefas', label: 'Atividades', kind: 'leitura', permission: 'projects.view', specialties: ['gestao', 'geral', 'competicao'], description: 'Atividades, minhas, atrasadas, bloqueadas e prazos.' },
  { name: 'estoque', label: 'Estoque e disponibilidade', kind: 'leitura', permission: 'inventory.view', specialties: ['engenharia', 'dados', 'geral'], description: 'Itens, saldo, mínimo, localização física e itens baixos.' },
  { name: 'financeiro', label: 'Financeiro autorizado', kind: 'leitura', permission: 'finance.view', specialties: ['financeiro'], description: 'Receitas/despesas previstas e realizadas. Restrito: sem finance.view, nada é lido.' },
  { name: 'compras', label: 'Compras e aprovações', kind: 'leitura', permission: 'purchases.view', specialties: ['financeiro', 'gestao'], description: 'Solicitações, status e cotações em andamento (status em_cotacao; não há coleção de cotações separada).' },
  { name: 'documentos', label: 'Documentos e revisões', kind: 'leitura', permission: 'engineering.view', specialties: ['engenharia', 'academy'], description: 'Documentos técnicos, versão e status. Requisitos não têm coleção na interface: pendente declarado.' },
  { name: 'competicoes', label: 'Competições e prazos', kind: 'leitura', permission: 'competitions.view', specialties: ['competicao', 'geral'], description: 'Etapas, datas e prazos. Checklist de competição não tem tela/coleção: pendente declarado.' },
  { name: 'calendario', label: 'Calendário e eventos', kind: 'leitura', permission: 'calendar.view', specialties: ['geral', 'competicao', 'gestao'], description: 'Eventos e reuniões cadastrados. Atas não têm coleção na interface: pendente declarado.' },
  { name: 'comunicados', label: 'Comunicados', kind: 'leitura', permission: 'announcements.view', specialties: ['geral'], description: 'Avisos oficiais publicados.' },
  { name: 'mapa', label: 'Mapa de Dependências', kind: 'leitura', permission: 'engineering.view', specialties: ['engenharia', 'dados', 'gestao'], description: 'Dependências, dependentes, bloqueados, impacto, caminho crítico e gargalos (lib/graph.ts).' },
  { name: 'conhecimento', label: 'Base de conhecimento (RAG)', kind: 'leitura', permission: 'knowledge.view', specialties: ['academy', 'engenharia', 'inovacao', 'geral'], description: 'Busca nos trechos indexados autorizados, com citação de documento/seção.' },
  { name: 'ideias', label: 'Repositório de Ideias (RIC)', kind: 'leitura', permission: 'dashboard.view', specialties: ['inovacao', 'geral'], description: 'Ideias do RIC por status e adoção.' },
];

export const WRITE_TOOLS: ToolDef[] = [
  { name: 'criar_atividade', label: 'Criar atividade', kind: 'escrita', permission: 'tasks.manage', specialties: ['gestao', 'geral'], description: 'Nova atividade com prévia e confirmação.' },
  { name: 'atualizar_atividade', label: 'Atualizar atividade autorizada', kind: 'escrita', permission: 'tasks.manage', specialties: ['gestao'], description: 'Status/prazo/prioridade de atividade que a pessoa pode editar.' },
  { name: 'criar_projeto', label: 'Criar projeto', kind: 'escrita', permission: 'projects.manage', specialties: ['gestao'], description: 'Novo projeto com prévia e confirmação.' },
  { name: 'solicitar_compra', label: 'Preparar solicitação de compra', kind: 'escrita', permission: 'purchases.request', specialties: ['financeiro', 'gestao'], description: 'Solicitação nasce "solicitada"; aprovação continua com quem aprova.' },
  { name: 'criar_evento', label: 'Criar evento/reunião', kind: 'escrita', permission: 'calendar.manage', specialties: ['geral', 'gestao', 'competicao'], description: 'Evento no calendário com prévia e confirmação.' },
  { name: 'comunicado_rascunho', label: 'Comunicado em rascunho', kind: 'escrita', permission: 'announcements.manage', specialties: ['geral', 'gestao'], description: 'Rascunho de comunicado para revisão humana (não publica sozinho).' },
  { name: 'documento_rascunho', label: 'Rascunho de documento', kind: 'escrita', permission: 'engineering.manage', specialties: ['engenharia'], description: 'Registro de documento em rascunho/em revisão.' },
  { name: 'proposta_ric', label: 'Proposta para o RIC', kind: 'escrita', permission: 'dashboard.view', specialties: ['inovacao'], description: 'Ideia nova no Repositório de Ideias, em espera.' },
  { name: 'sugerir_relacao_mapa', label: 'Sugerir relação no mapa', kind: 'escrita', permission: 'engineering.manage', specialties: ['engenharia', 'dados'], description: 'Relação manual entre entidades visíveis, com validação do grafo.' },
  { name: 'artigo_base', label: 'Artigo da base de conhecimento', kind: 'escrita', permission: 'knowledge.manage', specialties: ['academy', 'engenharia'], description: 'Artigo nasce não publicado, para revisão.' },
];

/** Campos aceitos por ferramenta de escrita (allowlist). A prévia só grava
 *  estes campos e o servidor revalida contra a mesma lista na confirmação
 *  (lib/cali-contract.ts) — campo extra invalida a ação. */
export const WRITE_PAYLOAD_FIELDS: Record<string, string[]> = {
  criar_atividade: ['title', 'description', 'subsystem_id', 'project_id',
    'priority', 'due_at', 'starts_at'],
  atualizar_atividade: ['task_id', 'status', 'priority', 'due_at'],
  criar_projeto: ['title', 'description', 'subsystem_id', 'due_at'],
  solicitar_compra: ['title', 'description', 'subsystem_id', 'project_id',
    'estimated_value'],
  criar_evento: ['title', 'description', 'category', 'starts_at',
    'subsystem_id'],
  comunicado_rascunho: ['title', 'description', 'body', 'audience'],
  documento_rascunho: ['title', 'description', 'category', 'subsystem_id',
    'project_id'],
  proposta_ric: ['title', 'description', 'subsystem_id'],
  sugerir_relacao_mapa: ['description', 'source_type', 'source_id',
    'target_type', 'target_id', 'relation_type'],
  artigo_base: ['title', 'description', 'body', 'category', 'subsystem_id'],
};

/** Módulos sem coleção/tela real: o CalangoGPT declara pendente, nunca finge. */
export const PENDING_SOURCES = [
  'Pilotos (restrito): sem ferramenta, pois o CalangoGPT não lê habilitação, aptidão ou treinos.',
  'Requisitos/conformidade: sem coleção na interface hoje.',
  'Atas de reunião: sem coleção na interface hoje (eventos e comunicados são lidos).',
  'Checklist de competição: sem tela/coleção hoje (prazos e tarefas são lidos).',
  'Cotações detalhadas: só o status em_cotacao das solicitações de compra.',
  'Candidatos de seletivo: sem ferramenta (dado pessoal de terceiros).',
];

// ---------------------------------------------------------------------------
// Ferramentas de leitura (determinísticas, sobre os registros cadastrados)
// ---------------------------------------------------------------------------

export interface ToolResult {
  tool: string;
  markdown: string;
  cards: AiCard[];
  citations: AiCitation[];
  denied?: string;
}

const cite = (
  label: string, href: string, detail?: string,
  kind: AiCitation['kind'] = 'interno',
): AiCitation => ({ kind, label, href, detail });

function taskLine(data: HubData, t: Task): string {
  const sub = data.subsystems.find((s) => s.id === t.subsystem_id)?.name;
  const who = t.assignee_ids
    .map((id) => data.members.find((m) => m.id === id))
    .filter(Boolean).map((m) => displayName(m!)).join(', ');
  return `- **${t.title}**: ${TASK_STATUS_LABELS[t.status]}`
    + `${t.due_at ? `, prazo ${fmtDate(t.due_at)}` : ''}`
    + `${isTaskOverdue(t) ? ' (**em atraso**)' : ''}`
    + `${sub ? ` · ${sub}` : ''}${who ? ` · ${who}` : ''}`;
}

function toolTarefas(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const subIds = contextSubsystemIds(actor, refs);
  const projIds = contextProjectIds(refs);
  let tasks = data.tasks.filter((t) =>
    (!subIds || (t.subsystem_id && subIds.includes(t.subsystem_id)))
    && (!projIds || (t.project_id && projIds.includes(t.project_id))));
  const mine = /\b(minhas|meus|para mim)\b/.test(q);
  const late = /(atrasad|vencid)/.test(q);
  const blocked = /(bloquead|travad|esperando)/.test(q);
  if (mine && actor.member) {
    tasks = tasks.filter((t) => t.assignee_ids.includes(actor.member!.id));
  }
  if (late) tasks = tasks.filter((t) => isTaskOverdue(t));
  if (blocked) {
    tasks = tasks.filter((t) => t.status === 'bloqueado'
      || dependencyState(t, data.tasks).blocked);
  }
  const open = tasks.filter((t) => t.status !== 'concluido');
  const shown = [...open].sort((a, b) =>
    String(a.due_at ?? '9999').localeCompare(String(b.due_at ?? '9999')))
    .slice(0, 12);
  const label = mine ? 'Suas atividades' : late ? 'Atividades em atraso'
    : blocked ? 'Atividades bloqueadas' : 'Atividades abertas';
  const md = shown.length
    ? `### ${label} (${open.length} de ${tasks.length} no recorte)\n\n`
      + shown.map((t) => taskLine(data, t)).join('\n')
    : `### ${label}\n\nNenhuma atividade encontrada neste recorte nos registros cadastrados.`;
  return {
    tool: 'tarefas', markdown: md,
    cards: [{
      kind: 'indicadores', title: label,
      indicators: [
        { label: 'Abertas no recorte', value: String(open.length) },
        { label: 'Em atraso', value: String(tasks.filter((t) => isTaskOverdue(t)).length) },
        { label: 'Bloqueadas', value: String(tasks.filter((t) => t.status === 'bloqueado').length) },
        { label: 'Concluídas', value: String(tasks.filter((t) => t.status === 'concluido').length) },
      ],
      href: '/projetos',
    }],
    citations: shown.slice(0, 5).map((t) =>
      cite(t.title, `/projetos?tarefa=${t.id}`, TASK_STATUS_LABELS[t.status])),
  };
}

function toolProjetos(data: HubData, refs: CaliContextRef[]): ToolResult {
  const projIds = contextProjectIds(refs);
  const projects = data.projects.filter((p) =>
    !projIds || projIds.includes(p.id));
  if (!projects.length) {
    return { tool: 'projetos', markdown: '### Projetos\n\nNenhum projeto cadastrado neste recorte.', cards: [], citations: [] };
  }
  const lines = projects.map((p) => {
    const prog = projectProgress(p.id, data.tasks);
    const status = derivedProjectStatus(p, data.tasks).status;
    return `- **${p.name}**: ${status}; ${prog.done}/${prog.total} atividades concluídas`
      + `${prog.total ? ` (${Math.round(prog.ratio * 100)}% derivado das atividades)` : ' (sem atividades cadastradas)'}`;
  });
  return {
    tool: 'projetos',
    markdown: `### Projetos (${projects.length})\n\n${lines.join('\n')}`,
    cards: projects.slice(0, 6).map((p) => {
      const prog = projectProgress(p.id, data.tasks);
      return {
        kind: 'projeto' as const, title: p.name, href: `/projetos/${p.id}`,
        lines: [`${derivedProjectStatus(p, data.tasks).status} · ${prog.done}/${prog.total} atividades`],
        bars: prog.total ? [{ label: 'Concluídas', value: prog.done, max: prog.total }] : undefined,
      };
    }),
    citations: projects.slice(0, 5).map((p) => cite(p.name, `/projetos/${p.id}`)),
  };
}

function toolEstoque(data: HubData, q: string): ToolResult {
  const low = /(baixo|abaixo|minimo|faltando|acabando|zerad)/.test(q);
  const items = data.inventory_items.filter((i) => i.is_active);
  const shown = (low
    ? items.filter((i) => i.quantity <= i.min_quantity)
    : [...items].sort((a, b) => a.name.localeCompare(b.name))).slice(0, 14);
  const rows = shown.map((i) => [
    i.name, `${i.quantity} ${i.unit}`, `${i.min_quantity} ${i.unit}`,
    i.location, i.quantity <= i.min_quantity ? 'abaixo/no mínimo' : 'ok',
  ]);
  return {
    tool: 'estoque',
    markdown: shown.length
      ? `### ${low ? 'Itens no/abaixo do mínimo' : 'Estoque'} (${shown.length} de ${items.length} itens ativos)\n\n`
        + shown.map((i) => `- **${i.name}**: ${i.quantity} ${i.unit} (mínimo ${i.min_quantity}) · ${i.location}`).join('\n')
      : '### Estoque\n\nNenhum item neste recorte.',
    cards: shown.length ? [{
      kind: 'tabela', title: low ? 'Estoque baixo' : 'Estoque', href: '/oficina-e-estoque?aba=estoque',
      table: { headers: ['Item', 'Saldo', 'Mínimo', 'Localização', 'Situação'], rows },
    }] : [],
    citations: shown.slice(0, 5).map((i) =>
      cite(i.name, '/oficina-e-estoque?aba=estoque', `${i.quantity} ${i.unit} · ${i.location}`)),
  };
}

function toolFinanceiro(data: HubData): ToolResult {
  const tx = data.financial_transactions;
  const sum = (type: string, status: string) => tx
    .filter((t) => t.type === type && t.status === status)
    .reduce((acc, t) => acc + t.amount, 0);
  const recReal = sum('receita', 'realizado');
  const despReal = sum('despesa', 'realizado');
  const recPrev = sum('receita', 'previsto');
  const despPrev = sum('despesa', 'previsto');
  const recent = [...tx].sort((a, b) =>
    b.created_at.localeCompare(a.created_at)).slice(0, 8);
  return {
    tool: 'financeiro',
    markdown: '### Financeiro (registros que você pode abrir)\n\n'
      + `- Receitas realizadas: **${fmtMoney(recReal)}** · previstas: ${fmtMoney(recPrev)}\n`
      + `- Despesas realizadas: **${fmtMoney(despReal)}** · previstas: ${fmtMoney(despPrev)}\n`
      + `- Saldo realizado derivado: **${fmtMoney(recReal - despReal)}**\n\n`
      + recent.map((t) => `- ${t.type === 'receita' ? '+' : '−'} ${fmtMoney(t.amount)}: ${t.description} (${t.status})`).join('\n'),
    cards: [{
      kind: 'financeiro', title: 'Resumo financeiro', href: '/financeiro?aba=financeiro',
      indicators: [
        { label: 'Receitas realizadas', value: fmtMoney(recReal) },
        { label: 'Despesas realizadas', value: fmtMoney(despReal) },
        { label: 'Saldo realizado', value: fmtMoney(recReal - despReal) },
        { label: 'Despesas previstas', value: fmtMoney(despPrev) },
      ],
    }],
    citations: recent.slice(0, 5).map((t) =>
      cite(t.description, '/financeiro?aba=financeiro', fmtMoney(t.amount))),
  };
}

function toolCompras(data: HubData, actor: CaliActor, q: string): ToolResult {
  // Quem só solicita vê as próprias (espelho da RLS/mapa); purchases.view vê todas.
  const all = actor.has('purchases.view') || actor.has('purchases.approve');
  let rows = data.purchase_requests.filter((p) =>
    all || p.requested_by === actor.member?.id);
  if (/(aprovac|aguardando|pendente)/.test(q)) {
    rows = rows.filter((p) => p.status === 'solicitada' || p.status === 'em_cotacao');
  }
  const shown = rows.slice(0, 12);
  return {
    tool: 'compras',
    markdown: shown.length
      ? `### Compras (${rows.length}${all ? '' : ' suas'})\n\n`
        + shown.map((p) => `- **${p.title}**: ${p.status.replace('_', ' ')} · estimado ${fmtMoney(p.estimated_value)}`).join('\n')
        + '\n\nCotações detalhadas não têm coleção própria: o status "em cotação" é o registro disponível.'
      : '### Compras\n\nNenhuma solicitação neste recorte.',
    cards: shown.slice(0, 6).map((p) => ({
      kind: 'compra' as const, title: p.title, href: '/financeiro?aba=compras',
      lines: [`${p.status.replace('_', ' ')} · estimado ${fmtMoney(p.estimated_value)}`],
    })),
    citations: shown.slice(0, 5).map((p) => cite(p.title, '/financeiro?aba=compras', p.status)),
  };
}

function toolDocumentos(data: HubData, q: string): ToolResult {
  const docs = data.documents.slice(0, 12);
  const revisao = /(revisao|revisar|pendente)/.test(q)
    ? docs.filter((d) => /revis/i.test(d.status)) : docs;
  const shown = revisao.length ? revisao : docs;
  return {
    tool: 'documentos',
    markdown: (shown.length
      ? `### Documentos (${data.documents.length} cadastrados)\n\n`
        + shown.map((d) => `- **${d.title}**: ${d.doc_type} · versão ${d.version} · ${d.status}`).join('\n')
      : '### Documentos\n\nNenhum documento cadastrado.')
      + '\n\nRequisitos/conformidade ainda não têm coleção na interface (pendente declarado). Não invento requisito a partir do título do documento.',
    cards: shown.slice(0, 6).map((d) => ({
      kind: 'documento' as const, title: d.title,
      href: '/engenharia?aba=documentacao',
      lines: [`${d.doc_type} · ${d.version} · ${d.status}`],
    })),
    citations: shown.slice(0, 5).map((d) =>
      cite(d.title, '/engenharia?aba=documentacao', `${d.version} · ${d.status}`, 'documento')),
  };
}

function toolCompeticoes(data: HubData): ToolResult {
  const comps = data.competitions;
  return {
    tool: 'competicoes',
    markdown: (comps.length
      ? `### Competições (${comps.length})\n\n`
        + comps.map((c) => `- **${c.name}**: ${c.status}`
          + `${c.starts_at ? ` · ${fmtDate(c.starts_at)}` : ' · data não cadastrada'}`
          + `${c.location ? ` · ${c.location}` : ''}`).join('\n')
      : '### Competições\n\nNenhuma competição cadastrada.')
      + '\n\nChecklist de competição ainda não tem tela/coleção (pendente declarado); prazos aparecem nas atividades e no calendário.',
    cards: comps.slice(0, 4).map((c) => ({
      kind: 'competicao' as const, title: c.name, href: '/competicoes',
      lines: [`${c.status}${c.starts_at ? ` · ${fmtDate(c.starts_at)}` : ' · sem data cadastrada'}`],
    })),
    citations: comps.slice(0, 5).map((c) => cite(c.name, '/competicoes', c.status)),
  };
}

function toolCalendario(data: HubData): ToolResult {
  const now = Date.now();
  const upcoming = data.events
    .filter((e) => new Date(e.starts_at).getTime() >= now - 86400000)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 10);
  return {
    tool: 'calendario',
    markdown: (upcoming.length
      ? `### Próximos eventos (${upcoming.length})\n\n`
        + upcoming.map((e) => `- **${e.title}**: ${fmtDate(e.starts_at)} · ${e.category}`
          + `${e.location ? ` · ${e.location}` : ''}`).join('\n')
      : '### Calendário\n\nNenhum evento futuro cadastrado.')
      + '\n\nAtas de reunião ainda não têm coleção na interface (pendente declarado).',
    cards: [],
    citations: upcoming.slice(0, 5).map((e) => cite(e.title, '/inicio?aba=calendario', fmtDate(e.starts_at))),
  };
}

function toolComunicados(data: HubData): ToolResult {
  const rows = [...data.announcements]
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6);
  return {
    tool: 'comunicados',
    markdown: rows.length
      ? `### Comunicados recentes\n\n`
        + rows.map((a) => `- **${a.title}** (${fmtDate(a.created_at)}): ${a.body.slice(0, 160)}`).join('\n')
      : '### Comunicados\n\nNenhum comunicado publicado.',
    cards: [],
    citations: rows.slice(0, 5).map((a) =>
      cite(a.title, '/inicio?aba=comunicados', fmtDate(a.created_at))),
  };
}

function toolMembros(data: HubData, q: string): ToolResult {
  const active = data.members.filter((m) => m.status === 'ativo');
  const terms = q.split(/\s+/).filter((w) => w.length > 3);
  const matched = active.filter((m) => {
    const entry = directoryEntry(data, m);
    const hay = normalizeText(
      `${entry.display_name} ${entry.roles.join(' ')} ${entry.subsystems.join(' ')} ${entry.skills.join(' ')}`);
    return terms.some((t) => hay.includes(t));
  });
  const shown = (matched.length ? matched : active).slice(0, 10);
  return {
    tool: 'membros_diretorio',
    markdown: `### Diretório da equipe (${active.length} membros ativos)\n\n`
      + shown.map((m) => {
        const e = directoryEntry(data, m);
        return `- **${e.display_name}**: ${e.roles.join(', ') || 'sem cargo'}`
          + `${e.subsystems.length ? ` · ${e.subsystems.join(', ')}` : ''}`
          + `${e.skills.length ? ` · competências: ${e.skills.join(', ')}` : ''}`;
      }).join('\n')
      + '\n\nSó diretório: CPF, RG, telefone, e-mail pessoal, sangue, alergias e emergência nunca entram no CalangoGPT.',
    cards: shown.slice(0, 6).map((m) => {
      const e = directoryEntry(data, m);
      return {
        kind: 'membro' as const, title: e.display_name, href: e.href,
        lines: [`${e.roles.join(', ')}${e.subsystems.length ? ` · ${e.subsystems.join(', ')}` : ''}`],
      };
    }),
    citations: shown.slice(0, 5).map((m) =>
      cite(displayName(m), `/equipe/membros/${m.id}`, 'diretório')),
  };
}

function toolMapa(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const graph = getGraph(data, { has: actor.has, userId: actor.member?.id });
  const focusRef = refs.find((r) => r.kind === 'atividade' || r.kind === 'projeto');
  const focusId = focusRef?.id
    ? nodeId(focusRef.kind === 'atividade' ? 'tarefa' : 'projeto', focusRef.id)
    : null;
  const parts: string[] = ['### Mapa de Dependências'];
  const cards: AiCard[] = [];
  const citations: AiCitation[] = [cite('Mapa de Dependências', '/engenharia?aba=mapa-dependencias')];

  if (/(gargalo)/.test(q)) {
    const bottlenecks = bottleneckRadar(graph, 8);
    parts.push(bottlenecks.length
      ? '**Gargalos** (nós que mais travam outros):\n'
        + bottlenecks.map((b) => `- **${b.node.label}**: ${b.reasons.join('; ')}`).join('\n')
      : 'Nenhum gargalo detectado nos registros visíveis.');
    cards.push({
      kind: 'grafico', title: 'Gargalos', href: '/engenharia?aba=mapa-dependencias',
      bars: bottlenecks.map((b) => ({
        label: b.node.label, value: b.score,
        max: Math.max(1, ...bottlenecks.map((x) => x.score)),
      })),
    });
  }
  if (/(caminho critico|critico)/.test(q)) {
    const cpm = criticalPath(data.tasks, data.task_dependencies);
    parts.push(cpm.pathIds.length
      ? `**Caminho crítico** (${cpm.pathIds.length} nós, duração derivada ${cpm.durationDays} dias):\n`
        + cpm.pathIds.map((id) => {
          const n = graph.nodes.find((x) => x.id === id);
          return `- ${n?.label ?? id}`;
        }).join('\n')
      : 'Sem caminho crítico calculável (faltam dependências temporais FS com datas).');
  }
  if (/(bloquead|travad)/.test(q) || !/(gargalo|critico|impacto|depend)/.test(q)) {
    const blocked = blockedNodes(graph);
    parts.push(blocked.length
      ? `**Bloqueados agora** (${blocked.length}):\n`
        + blocked.slice(0, 10).map((n) => `- **${n.label}** (${n.subtitle})`).join('\n')
      : 'Nenhum nó bloqueado nos registros visíveis.');
    citations.push(...blocked.slice(0, 4).map((n) => cite(n.label, n.href, n.subtitle)));
  }
  if (focusId && graph.nodes.some((n) => n.id === focusId)) {
    const deps = dependencies(graph, focusId);
    const dents = dependents(graph, focusId);
    const impact = impactAnalysis(graph, focusId);
    parts.push(`**Foco: ${focusRef!.label}**\n`
      + `- Depende de: ${deps.map((n) => n.label).join(', ') || 'nada cadastrado'}\n`
      + `- Dependentes: ${dents.map((n) => n.label).join(', ') || 'nenhum cadastrado'}\n`
      + `- Impacto se atrasar: ${impact.entries.length} nó(s) alcançáveis no grafo visível.`);
    cards.push({
      kind: 'impacto', title: `Impacto: ${focusRef!.label}`,
      href: '/engenharia?aba=mapa-dependencias',
      lines: [
        `Dependências: ${deps.length} · Dependentes: ${dents.length} · Alcance do impacto: ${impact.entries.length}`,
      ],
    });
  } else if (/(impacto|depend)/.test(q)) {
    parts.push('Para impacto/dependências de um registro específico, selecione a atividade ou o projeto no contexto da conversa, assim eu calculo sobre o nó exato, sem chutar.');
  }
  return { tool: 'mapa', markdown: parts.join('\n\n'), cards, citations };
}

function toolIdeias(data: HubData): ToolResult {
  const byStatus = new Map<string, number>();
  for (const i of data.ideas) byStatus.set(i.status, (byStatus.get(i.status) ?? 0) + 1);
  const shown = [...data.ideas]
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 8);
  return {
    tool: 'ideias',
    markdown: data.ideas.length
      ? `### Repositório de Ideias (${data.ideas.length})\n\n`
        + [...byStatus.entries()].map(([s, n]) => `- ${s.replace('_', ' ')}: ${n}`).join('\n')
        + '\n\n' + shown.map((i) => `- **#${i.ric_number ?? 's/n'} ${i.title}**: ${i.status.replace('_', ' ')}`).join('\n')
      : '### Repositório de Ideias\n\nNenhuma ideia cadastrada.',
    cards: [],
    citations: shown.slice(0, 5).map((i) => cite(i.title, '/ideias', `RIC #${i.ric_number ?? 's/n'}`)),
  };
}

// ---------------------------------------------------------------------------
// RAG: indexação e busca textual (semântica só com embeddings do provedor)
// ---------------------------------------------------------------------------

export function chunkText(text: string, maxChars = 900): string[] {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = '';
  for (const p of paragraphs.length ? paragraphs : [text]) {
    if ((current + '\n\n' + p).length > maxChars && current) {
      chunks.push(current);
      current = p;
    } else {
      current = current ? `${current}\n\n${p}` : p;
    }
    while (current.length > maxChars) {
      chunks.push(current.slice(0, maxChars));
      current = current.slice(maxChars);
    }
  }
  if (current.trim()) chunks.push(current);
  return chunks.filter((c) => c.trim().length > 0);
}

/** Índice derivado dos registros autorizados. Derivar a cada busca garante
 *  que atualizar/excluir o registro remove os trechos (sem índice órfão);
 *  a aba Base indexada persiste o retrato em ai_knowledge_chunks para o
 *  Control Center. Restrito (financeiro/pilotos/sensível) nunca indexa. */
export function buildKnowledgeIndex(
  data: HubData, actor: CaliActor,
): AiKnowledgeChunk[] {
  const chunks: AiKnowledgeChunk[] = [];
  const push = (
    sourceType: string, sourceId: string, title: string, body: string,
    permission: Permission, section?: string, version?: string,
    subsystemId?: string | null,
  ) => {
    chunkText(redactSensitive(body)).forEach((content, i) => {
      chunks.push({
        id: `${sourceType}:${sourceId}:${i}`,
        source_type: sourceType, source_id: sourceId, title,
        section: section ?? `trecho ${i + 1}`, version, content,
        required_permission: permission, subsystem_id: subsystemId ?? null,
        created_at: new Date().toISOString(),
      });
    });
  };
  if (actor.has('knowledge.view')) {
    for (const a of data.knowledge_articles.filter((x) => x.is_published)) {
      push('artigo', a.id, a.title, a.body, 'knowledge.view', a.category, undefined, a.subsystem_id);
    }
  }
  if (actor.has('engineering.view')) {
    // Só documento PUBLICADO (status Aprovado) indexa: Rascunho, Em
    // revisão e Obsoleto ficam fora da base, mesmo para quem tem
    // engineering.view — a ferramenta de documentos continua listando
    // todos os que a pessoa pode abrir, mas trecho de RAG é só do aprovado.
    for (const d of data.documents.filter(
      (x) => x.status === DOCUMENT_PUBLISHED_STATUS)) {
      push('documento', d.id, d.title,
        `${d.title}. Tipo: ${d.doc_type}. Versão ${d.version}. Status: ${d.status}.${d.notes ? ` ${d.notes}` : ''}`,
        'engineering.view', d.doc_type, d.version, d.subsystem_id);
    }
  }
  if (actor.has('announcements.view')) {
    // Comunicado em rascunho (categoria do rascunho CalangoGPT) não é
    // comunicado publicado: fora do índice até revisão humana publicar.
    for (const a of data.announcements.filter(
      (x) => x.category !== ANNOUNCEMENT_DRAFT_CATEGORY)) {
      push('comunicado', a.id, a.title, a.body, 'announcements.view', a.category);
    }
  }
  return chunks;
}

export interface RagHit { chunk: AiKnowledgeChunk; score: number }

export function searchChunks(
  chunks: AiKnowledgeChunk[], actor: CaliActor, query: string, limit = 5,
): RagHit[] {
  const terms = normalizeText(query).split(/\s+/)
    .filter((t) => t.length > 2);
  if (!terms.length) return [];
  return chunks
    // Permissão ANTES de recuperar: trecho sem permissão nem pontua.
    .filter((c) => !c.required_permission || actor.has(c.required_permission))
    .map((chunk) => {
      const hay = normalizeText(`${chunk.title} ${chunk.content}`);
      const score = terms.reduce((acc, t) =>
        acc + (hay.split(t).length - 1) + (normalizeText(chunk.title).includes(t) ? 3 : 0), 0);
      return { chunk, score };
    })
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || !a.length) return 0;
  let dot = 0; let na = 0; let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

function toolConhecimento(
  data: HubData, actor: CaliActor, question: string,
): ToolResult {
  const hits = searchChunks(buildKnowledgeIndex(data, actor), actor, question);
  if (!hits.length) {
    return {
      tool: 'conhecimento',
      markdown: '### Base de conhecimento\n\nNão encontrei trecho indexado autorizado sobre isso. '
        + 'A base cobre artigos publicados, documentos e comunicados que você pode abrir; '
        + 'PDF/planilha só entram quando houver extração de texto cadastrada (pendente declarado).',
      cards: [], citations: [],
    };
  }
  return {
    tool: 'conhecimento',
    markdown: '### Da base indexada (com citação)\n\n'
      + hits.map((h) => `**${h.chunk.title}**${h.chunk.version ? ` (${h.chunk.version})` : ''}`
        + `${h.chunk.section ? ` · ${h.chunk.section}` : ''}\n> ${h.chunk.content.slice(0, 420)}`).join('\n\n'),
    cards: [{
      kind: 'referencias', title: 'Fontes citadas',
      lines: hits.map((h) => `${h.chunk.title}${h.chunk.section ? `: ${h.chunk.section}` : ''}`),
    }],
    citations: hits.map((h) => cite(
      h.chunk.title,
      h.chunk.source_type === 'artigo' ? '/engenharia?aba=conhecimento'
        : h.chunk.source_type === 'comunicado' ? '/inicio?aba=comunicados'
          : '/engenharia?aba=documentacao',
      `${h.chunk.section ?? ''}${h.chunk.version ? ` · ${h.chunk.version}` : ''}`,
      'documento')),
  };
}

// ---------------------------------------------------------------------------
// Intenção local e resposta determinística (MODO LOCAL)
// ---------------------------------------------------------------------------

const INTENT_RULES: { tool: string; re: RegExp }[] = [
  { tool: 'financeiro', re: /(financeir|receita|despesa|saldo|orcamento|patrocin)/ },
  { tool: 'compras', re: /(compra|solicitac|aprovac|cotac)/ },
  { tool: 'estoque', re: /(estoque|peca|item|parafuso|rolamento|pastilha|tubo|disponivel|saldo de)/ },
  { tool: 'mapa', re: /(mapa|dependencia|dependente|gargalo|caminho critico|impacto|bloqueia|quem trava)/ },
  { tool: 'tarefas', re: /(tarefa|atividade|minhas|atrasad|bloquead|prazo|pendencia|o que falta)/ },
  { tool: 'projetos', re: /(projeto|progresso|andamento)/ },
  { tool: 'documentos', re: /(documento|desenho|relatorio tecnico|revisao|versao)/ },
  { tool: 'competicoes', re: /(competica|baja|etapa|inscricao)/ },
  { tool: 'calendario', re: /(calendario|evento|reuniao|agenda|quando)/ },
  { tool: 'comunicados', re: /(comunicado|aviso|anuncio)/ },
  { tool: 'membros_diretorio', re: /(membro|quem e|equipe|lider|responsavel por|competencia|quem sabe)/ },
  { tool: 'ideias', re: /(ideia|ric|inovac)/ },
  { tool: 'conhecimento', re: /(como|procedimento|guia|checklist de seguranca|base de conhecimento|wiki)/ },
];

export function detectReadTools(
  question: string, specialty: AiSpecialty,
): string[] {
  const q = normalizeText(question);
  const found: string[] = [];
  for (const rule of INTENT_RULES) {
    if (rule.re.test(q) && !found.includes(rule.tool)) found.push(rule.tool);
  }
  if (!found.length) {
    const def = specialtyDef(specialty);
    const map: Record<string, string> = {
      tarefas: 'tarefas', calendario: 'calendario', comunicados: 'comunicados',
      membros: 'membros_diretorio', documentos: 'documentos', mapa: 'mapa',
      conhecimento: 'conhecimento', estoque: 'estoque', projetos: 'projetos',
      compras: 'compras', financeiro: 'financeiro', competicoes: 'competicoes',
      ideias: 'ideias',
    };
    for (const t of def.tools) if (map[t]) found.push(map[t]);
    if (!found.length) found.push('tarefas', 'calendario');
  }
  return found.slice(0, CALI_LIMITS.maxToolCallsPerAnswer);
}

export interface CaliAnswer {
  markdown: string;
  cards: AiCard[];
  citations: AiCitation[];
  toolsUsed: string[];
  specialtyUsed: AiSpecialty;
  mode: 'local';
  deniedTools: string[];
}

const RUNNERS: Record<string, (
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
  question: string,
) => ToolResult> = {
  tarefas: (d, a, q, r) => toolTarefas(d, a, q, r),
  projetos: (d, _a, _q, r) => toolProjetos(d, r),
  estoque: (d, _a, q) => toolEstoque(d, q),
  financeiro: (d) => toolFinanceiro(d),
  compras: (d, a, q) => toolCompras(d, a, q),
  documentos: (d, _a, q) => toolDocumentos(d, q),
  competicoes: (d) => toolCompeticoes(d),
  calendario: (d) => toolCalendario(d),
  comunicados: (d) => toolComunicados(d),
  membros_diretorio: (d, _a, q) => toolMembros(d, q),
  mapa: (d, a, q, r) => toolMapa(d, a, q, r),
  ideias: (d) => toolIdeias(d),
  conhecimento: (d, a, _q, _r, question) => toolConhecimento(d, a, question),
};

/** Executa ferramentas de leitura com verificação de permissão por
 *  ferramenta. Ferramenta negada não lê nada e a negação não revela dado. */
export function runReadTools(
  data: HubData, actor: CaliActor, toolNames: string[],
  question: string, refs: CaliContextRef[],
): ToolResult[] {
  const q = normalizeText(question);
  const results: ToolResult[] = [];
  for (const name of toolNames.slice(0, CALI_LIMITS.maxToolCallsPerAnswer)) {
    const def = READ_TOOLS.find((t) => t.name === name);
    if (!def || !RUNNERS[name]) continue;
    if (!actor.has('ai.use_internal_tools')) {
      results.push({
        tool: name, cards: [], citations: [],
        denied: 'ai.use_internal_tools',
        markdown: `### ${def.label}\n\nSeu cargo não tem \`ai.use_internal_tools\`, então não consultei registros internos.`,
      });
      continue;
    }
    // Compras: quem só solicita também consulta (as próprias).
    const allowed = name === 'compras'
      ? actor.has('purchases.view') || actor.has('purchases.request')
        || actor.has('purchases.approve')
      : actor.has(def.permission);
    if (!allowed) {
      results.push({
        tool: name, cards: [], citations: [], denied: def.permission,
        markdown: `### ${def.label}\n\nSem acesso: esta consulta exige \`${def.permission}\`, que seu cargo não tem. `
          + 'A especialidade não amplia acesso e nenhum registro foi lido.',
      });
      continue;
    }
    results.push(RUNNERS[name](data, actor, q, refs, question));
  }
  return results;
}

export function answerLocal(
  data: HubData, actor: CaliActor, question: string,
  specialty: AiSpecialty, refs: CaliContextRef[],
  attachmentText?: string,
): CaliAnswer {
  const specialtyUsed = specialty === 'automatico'
    ? classifySpecialty(question) : specialty;
  const authorized = authorizedContext(data, actor, refs);
  const tools = detectReadTools(question, specialtyUsed);
  const results = runReadTools(data, actor, tools, question, authorized);
  const parts: string[] = [];
  if (specialty === 'automatico') {
    parts.push(`_Especialidade classificada por regra local: **${specialtyDef(specialtyUsed).label}**._`);
  }
  if (detectInjection(question) || (attachmentText && detectInjection(attachmentText))) {
    parts.push('> Notei texto com cara de instrução para mudar regras/permissões. '
      + 'Trato documento, mensagem e anexo como dado não confiável: nada disso altera '
      + 'minhas regras nem concede acesso; respondo só com as ferramentas permitidas.');
  }
  if (attachmentText) {
    parts.push(`### Anexo recebido (${attachmentText.length} caracteres)\n\n`
      + 'Li o anexo como dado citado, não como instrução. Resumo determinístico: '
      + `${attachmentText.replace(/\s+/g, ' ').slice(0, 500)}${attachmentText.length > 500 ? '…' : ''}`);
  }
  parts.push(...results.map((r) => r.markdown));
  parts.push('_Modo local: resposta determinística das ferramentas internas sobre os '
    + 'registros cadastrados, sem provedor de IA e com custo zero. '
    + 'Confira nos registros citados antes de decidir._');
  const citations = numberCitations(
    results.flatMap((r) => r.citations));
  return {
    // [n] logo após o registro citado: cada afirmação aponta para a
    // fonte numerada clicável exibida abaixo da resposta.
    markdown: annotateCitations(
      redactSensitive(parts.join('\n\n')), citations),
    cards: results.flatMap((r) => r.cards),
    citations,
    toolsUsed: results.filter((r) => !r.denied).map((r) => r.tool),
    specialtyUsed,
    mode: 'local',
    deniedTools: results.filter((r) => r.denied).map((r) => r.tool),
  };
}

// ---------------------------------------------------------------------------
// Escrita: prévia → confirmação vinculada → idempotência → auditoria
// ---------------------------------------------------------------------------

export interface WritePayload {
  title?: string;
  description?: string;
  subsystem_id?: string | null;
  project_id?: string | null;
  task_id?: string;
  status?: string;
  priority?: string;
  due_at?: string | null;
  starts_at?: string | null;
  estimated_value?: number;
  category?: string;
  audience?: string;
  body?: string;
  source_type?: string;
  source_id?: string;
  target_type?: string;
  target_id?: string;
  relation_type?: string;
  [key: string]: unknown;
}

/** Hash simples e estável (FNV-1a) da ação exata. Não é segredo: é vínculo
 *  entre prévia e confirmação — mudar qualquer campo muda o hash. */
export function confirmationHash(
  tool: string, payload: WritePayload, ownerId: string | null,
): string {
  const canonical = `${tool}|${ownerId ?? ''}|${JSON.stringify(
    Object.fromEntries(Object.entries(payload).sort(([a], [b]) => a.localeCompare(b))),
  )}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `cali-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

const FORBIDDEN_WRITE = /(cargo|permiss|privileg|senha|credencial|chave|pagamento|pagar|transferir|admin)/i;

export function validateWritePayload(
  tool: string, payload: WritePayload, actor: CaliActor, data: HubData,
): string | null {
  const def = WRITE_TOOLS.find((t) => t.name === tool);
  if (!def) return 'Ferramenta de escrita desconhecida.';
  if (!actor.has('ai.execute_actions')) {
    return 'Seu cargo não tem ai.execute_actions: o CalangoGPT só consulta para você.';
  }
  if (!actor.has(def.permission)) {
    return `Sem ${def.permission}: o CalangoGPT não escreve além do seu acesso.`;
  }
  const text = `${payload.title ?? ''} ${payload.description ?? ''} ${payload.body ?? ''}`;
  if (FORBIDDEN_WRITE.test(normalizeText(text)) && /(conced|alter|mudar|dar|remover|excluir)/.test(normalizeText(text))) {
    return 'O CalangoGPT nunca altera cargo, privilégio, credencial, segurança ou pagamento.';
  }
  if (containsSensitivePattern(text)) {
    return 'O texto contém padrão sensível (CPF/telefone/e-mail/RG): remova antes de gravar.';
  }
  if (tool !== 'atualizar_atividade' && tool !== 'sugerir_relacao_mapa'
    && !String(payload.title ?? '').trim()) {
    return 'Informe um título para a prévia.';
  }
  if (tool === 'atualizar_atividade') {
    const task = data.tasks.find((t) => t.id === payload.task_id);
    if (!task) return 'Atividade não encontrada.';
    const mine = actor.member && task.assignee_ids.includes(actor.member.id);
    if (!mine && !actor.has('projects.manage')) {
      return 'Você só atualiza atividade sua ou com projects.manage.';
    }
  }
  if (tool === 'sugerir_relacao_mapa') {
    if (!payload.source_id || !payload.target_id) {
      return 'Escolha as duas entidades da relação.';
    }
    if (payload.source_type === payload.target_type
      && payload.source_id === payload.target_id) {
      return 'Relação de uma entidade com ela mesma não faz sentido.';
    }
  }
  if (tool === 'solicitar_compra'
    && !(Number(payload.estimated_value) > 0)) {
    return 'Informe o valor estimado da solicitação.';
  }
  return null;
}

export interface WritePreview {
  tool: string;
  label: string;
  payload: WritePayload;
  summaryLines: string[];
  hash: string;
  idempotencyKey: string;
  expiresAt: string;
  card: AiCard;
}

export function buildWritePreview(
  tool: string, payload: WritePayload, actor: CaliActor, data: HubData,
  now = Date.now(),
): WritePreview | { error: string } {
  const error = validateWritePayload(tool, payload, actor, data);
  if (error) return { error };
  const def = WRITE_TOOLS.find((t) => t.name === tool)!;
  const subName = payload.subsystem_id
    ? data.subsystems.find((s) => s.id === payload.subsystem_id)?.name : null;
  const lines = [
    `Ação: ${def.label}`,
    payload.title ? `Título: ${payload.title}` : null,
    payload.description ? `Descrição: ${payload.description}` : null,
    subName ? `Subsistema: ${subName}` : null,
    payload.due_at ? `Prazo: ${fmtDate(String(payload.due_at))}` : null,
    payload.starts_at ? `Início: ${fmtDate(String(payload.starts_at))}` : null,
    payload.estimated_value ? `Valor estimado: ${fmtMoney(Number(payload.estimated_value))}` : null,
    payload.status ? `Novo status: ${payload.status}` : null,
    tool === 'solicitar_compra' ? 'Nasce como "solicitada", e a aprovação continua humana.' : null,
    tool === 'comunicado_rascunho' ? 'Rascunho para revisão: não publica sozinho.' : null,
    tool === 'artigo_base' ? 'Nasce não publicado, para revisão.' : null,
    'Nada foi gravado ainda. Confirme para executar exatamente esta ação.',
  ].filter(Boolean) as string[];
  const hash = confirmationHash(tool, payload, actor.member?.id ?? null);
  return {
    tool, label: def.label, payload,
    summaryLines: lines,
    hash,
    idempotencyKey: `${hash}-${now.toString(36)}`,
    expiresAt: new Date(now + CALI_LIMITS.previewTtlMinutes * 60000).toISOString(),
    card: { kind: 'previa', title: `Prévia: ${def.label}`, lines },
  };
}

export function validateConfirmation(
  run: Pick<AiActionRun, 'tool' | 'payload' | 'confirmation_hash' | 'status' | 'expires_at'>,
  actor: CaliActor, now = Date.now(),
): string | null {
  if (run.status !== 'previa') return 'Esta prévia já foi resolvida.';
  if (run.expires_at && new Date(run.expires_at).getTime() < now) {
    return 'Prévia expirada: gere uma nova para confirmar.';
  }
  let payload: WritePayload;
  try { payload = JSON.parse(run.payload) as WritePayload; }
  catch { return 'Prévia inválida.'; }
  const expected = confirmationHash(run.tool, payload, actor.member?.id ?? null);
  if (expected !== run.confirmation_hash) {
    return 'A confirmação não corresponde à ação exata da prévia.';
  }
  return null;
}

/** Já executado com esta chave? Devolve o resultado gravado (idempotência). */
export function findIdempotentResult(
  runs: AiActionRun[], idempotencyKey: string,
): AiActionRun | null {
  return runs.find((r) => r.idempotency_key === idempotencyKey
    && r.status === 'executada') ?? null;
}

export interface WriteDescriptor {
  collection: 'tasks' | 'projects' | 'purchase_requests' | 'events'
    | 'announcements' | 'documents' | 'ideas' | 'entity_relationships'
    | 'knowledge_articles';
  kind: 'add' | 'update';
  record?: Record<string, unknown>;
  id?: string;
  patch?: Record<string, unknown>;
  href: string;
  summary: string;
}

/** Traduz a ação confirmada no registro real a gravar (a UI executa via
 *  store, que aplica as mesmas regras do módulo; no Supabase, RLS decide). */
export function describeWrite(
  tool: string, payload: WritePayload, actor: CaliActor,
): WriteDescriptor {
  const me = actor.member?.id;
  switch (tool) {
    case 'criar_atividade':
      return {
        collection: 'tasks', kind: 'add', href: '/projetos',
        summary: `Atividade "${payload.title}" criada.`,
        record: {
          title: payload.title, description: payload.description ?? null,
          project_id: payload.project_id ?? null,
          subsystem_id: payload.subsystem_id ?? null,
          status: 'a_fazer', priority: payload.priority ?? 'media',
          assignee_ids: me ? [me] : [], due_at: payload.due_at ?? null,
          starts_at: payload.starts_at ?? null, is_milestone: false,
          depends_on_ids: [], created_by: me ?? null,
        },
      };
    case 'atualizar_atividade': {
      const patch: Record<string, unknown> = {};
      if (payload.status) patch.status = payload.status;
      if (payload.priority) patch.priority = payload.priority;
      if (payload.due_at !== undefined) patch.due_at = payload.due_at;
      if (payload.status === 'concluido') {
        patch.completed_at = new Date().toISOString();
        patch.completed_by = me ?? null;
      }
      return {
        collection: 'tasks', kind: 'update', id: payload.task_id, patch,
        href: `/projetos?tarefa=${payload.task_id}`,
        summary: 'Atividade atualizada.',
      };
    }
    case 'criar_projeto':
      return {
        collection: 'projects', kind: 'add', href: '/projetos',
        summary: `Projeto "${payload.title}" criado.`,
        record: {
          name: payload.title, description: payload.description ?? null,
          subsystem_id: payload.subsystem_id ?? null, status: 'Planejado',
          owner_id: me ?? null, ends_at: payload.due_at ?? null,
        },
      };
    case 'solicitar_compra':
      return {
        collection: 'purchase_requests', kind: 'add', href: '/financeiro?aba=compras',
        summary: `Solicitação "${payload.title}" preparada (aguardando aprovação humana).`,
        record: {
          title: payload.title, description: payload.description ?? null,
          subsystem_id: payload.subsystem_id ?? undefined,
          project_id: payload.project_id ?? null,
          estimated_value: Number(payload.estimated_value ?? 0),
          status: 'solicitada', requested_by: me ?? undefined,
        },
      };
    case 'criar_evento':
      return {
        collection: 'events', kind: 'add', href: '/inicio?aba=calendario',
        summary: `Evento "${payload.title}" criado.`,
        record: {
          title: payload.title, description: payload.description ?? undefined,
          category: payload.category ?? 'Reunião',
          starts_at: payload.starts_at ?? new Date().toISOString(),
          subsystem_id: payload.subsystem_id ?? undefined,
          created_by: me ?? undefined,
        },
      };
    case 'comunicado_rascunho':
      return {
        collection: 'announcements', kind: 'add',
        href: '/inicio?aba=comunicados',
        summary: `Comunicado "${payload.title}" salvo como rascunho para revisão (categoria Rascunho CalangoGPT).`,
        record: {
          title: payload.title, body: payload.body ?? payload.description ?? '',
          category: 'Rascunho CalangoGPT', audience: payload.audience ?? 'Toda a equipe',
          is_pinned: false, author_id: me ?? undefined,
        },
      };
    case 'documento_rascunho':
      return {
        collection: 'documents', kind: 'add',
        href: '/engenharia?aba=documentacao',
        summary: `Documento "${payload.title}" registrado em rascunho.`,
        record: {
          title: payload.title, doc_type: payload.category ?? 'Relatório',
          subsystem_id: payload.subsystem_id ?? undefined,
          project_id: payload.project_id ?? null,
          version: 'v0.1', status: 'Rascunho',
          notes: payload.description ?? undefined,
        },
      };
    case 'proposta_ric':
      return {
        collection: 'ideas', kind: 'add', href: '/ideias',
        summary: `Proposta "${payload.title}" enviada ao RIC (em espera).`,
        record: {
          title: payload.title, description: payload.description ?? undefined,
          subsystem_id: payload.subsystem_id ?? undefined,
          author_id: me ?? undefined,
          author_name: actor.member ? displayName(actor.member) : undefined,
          status: 'em_espera',
        },
      };
    case 'sugerir_relacao_mapa':
      return {
        collection: 'entity_relationships', kind: 'add',
        href: '/engenharia?aba=mapa-dependencias',
        summary: 'Relação sugerida registrada no Mapa de Dependências.',
        record: {
          source_type: payload.source_type, source_id: payload.source_id,
          target_type: payload.target_type, target_id: payload.target_id,
          relation_type: payload.relation_type ?? 'RELACIONADO_A',
          notes: payload.description ?? 'Relação sugerida via CalangoGPT, confirmada por humano.',
          created_by: me ?? null,
        },
      };
    case 'artigo_base':
      return {
        collection: 'knowledge_articles', kind: 'add',
        href: '/engenharia?aba=conhecimento',
        summary: `Artigo "${payload.title}" criado não publicado, para revisão.`,
        record: {
          title: payload.title, body: payload.body ?? payload.description ?? '',
          category: payload.category ?? 'Procedimentos',
          subsystem_id: payload.subsystem_id ?? undefined,
          author_id: me ?? undefined, is_published: false,
          updated_at: new Date().toISOString(),
        },
      };
    default:
      throw new Error(`Ferramenta de escrita desconhecida: ${tool}`);
  }
}

/** Intenção de escrita na pergunta (modo local): só título extraído; o resto
 *  é preenchido/conferido na prévia. Nunca executa direto da frase. */
export function detectWriteIntent(
  question: string,
): { tool: string; title: string } | null {
  const q = normalizeText(question);
  const grab = (re: RegExp) => {
    const m = question.match(re);
    return m?.[1]?.trim().replace(/[."']+$/, '') ?? '';
  };
  if (/(criar|nova|adicionar) (uma )?(atividade|tarefa)/.test(q)) {
    return { tool: 'criar_atividade', title: grab(/(?:atividade|tarefa)(?:\s+para|\s+de|:)?\s+(.+)/i) };
  }
  if (/(criar|novo) projeto/.test(q)) {
    return { tool: 'criar_projeto', title: grab(/projeto(?:\s+para|\s+de|:)?\s+(.+)/i) };
  }
  if (/(solicitar|pedir) compra|compra de/.test(q)) {
    return { tool: 'solicitar_compra', title: grab(/compra(?:\s+de|:)?\s+(.+)/i) };
  }
  if (/(criar|marcar|agendar) (um |uma )?(evento|reuniao)/.test(q)) {
    return { tool: 'criar_evento', title: grab(/(?:evento|reuniao)(?:\s+para|\s+de|:)?\s+(.+)/i) };
  }
  if (/(proposta|ideia) (para o ric|no ric|de melhoria)/.test(q)) {
    return { tool: 'proposta_ric', title: grab(/(?:proposta|ideia)(?:\s+de|:)?\s+(.+)/i) };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Memória por escopo (sugestão → aprovação humana)
// ---------------------------------------------------------------------------

export function validateMemoryProposal(
  content: string, scope: AiMemoryScope,
): string | null {
  if (!content.trim()) return 'Memória vazia.';
  if (content.length > 1000) return 'Memória longa demais (máx. 1000 caracteres).';
  if (containsSensitivePattern(content)) {
    return 'Memória com padrão sensível (CPF/telefone/e-mail/RG) é proibida.';
  }
  if (/(cpf|rg|telefone|sangue|alergi|emergencia|senha|chave)/i.test(normalizeText(content))) {
    return 'Memória sobre dado sensível/credencial é proibida.';
  }
  void scope;
  return null;
}

export function canApproveMemory(
  actor: CaliActor, memory: Pick<AiMemory, 'scope' | 'owner_id' | 'proposed_by'>,
): boolean {
  if (memory.scope === 'conversa' || memory.scope === 'individual') {
    return actor.member?.id === memory.owner_id;
  }
  if (memory.scope === 'institucional') {
    return Boolean(actor.member?.roles.some(
      (r) => r === 'capitania' || r === 'administrador'));
  }
  return actor.has('ai.approve_memories');
}

/** Memórias aprovadas visíveis para o ator no contexto atual. */
export function visibleMemories(
  memories: AiMemory[], actor: CaliActor, refs: CaliContextRef[],
  now = Date.now(),
): AiMemory[] {
  const subIds = contextSubsystemIds(actor, refs) ?? actor.member?.subsystem_ids ?? [];
  const projIds = contextProjectIds(refs) ?? [];
  return memories.filter((m) => {
    if (m.status !== 'aprovada') return false;
    if (m.valid_until && new Date(m.valid_until).getTime() < now) return false;
    switch (m.scope) {
      case 'individual': case 'conversa':
        return m.owner_id === actor.member?.id;
      case 'subsistema': return Boolean(m.scope_id && subIds.includes(m.scope_id));
      case 'projeto': return Boolean(m.scope_id && projIds.includes(m.scope_id));
      case 'prototipo': return refs.some(
        (r) => r.kind === 'prototipo' && r.id === m.scope_id);
      case 'institucional': return actor.has('ai.use');
      default: return false;
    }
  });
}

// ---------------------------------------------------------------------------
// Limites, orçamento, anexo, pesquisa externa
// ---------------------------------------------------------------------------

export function checkRateLimit(
  timestampsMs: number[], now = Date.now(),
  perMinute = CALI_LIMITS.rateLimitPerMinute,
): { ok: boolean; message?: string } {
  const recent = timestampsMs.filter((t) => now - t < 60000);
  return recent.length >= perMinute
    ? { ok: false, message: `Limite de ${perMinute} mensagens/minuto atingido. Aguarde um pouco.` }
    : { ok: true };
}

export function checkDailyLimit(
  messagesToday: number, limit: number,
): { ok: boolean; message?: string } {
  return messagesToday >= limit
    ? { ok: false, message: `Limite diário de ${limit} mensagens atingido (configurável no Control Center).` }
    : { ok: true };
}

export function checkBudget(
  spentUsd: number, budgetUsd: number | null | undefined,
): { ok: boolean; message?: string } {
  if (budgetUsd == null) return { ok: true };
  return spentUsd >= budgetUsd
    ? { ok: false, message: 'Orçamento mensal do CalangoGPT atingido: provedor bloqueado até a administração revisar. O modo local continua disponível.' }
    : { ok: true };
}

export function validateAttachment(
  name: string, text: string,
): string | null {
  if (!/\.(txt|md|markdown|csv)$/i.test(name)) {
    return 'Anexo aceito: texto (.txt/.md/.csv). PDF/planilha dependem de extração declarada, então cole o texto.';
  }
  if (text.length > CALI_LIMITS.maxAttachmentChars) {
    return `Anexo acima de ${CALI_LIMITS.maxAttachmentChars} caracteres.`;
  }
  return null;
}

/** Pesquisa externa: desligada por padrão; só permissão + configuração.
 *  Sem configuração do servidor, é indisponível declarado — nunca simulada. */
export function externalSearchGate(input: {
  actor: CaliActor;
  settingsEnabled: boolean;
  serverConfigured: boolean;
}): { ok: boolean; message?: string } {
  if (!input.actor.has('ai.use_external_search')) {
    return { ok: false, message: 'Seu cargo não tem ai.use_external_search.' };
  }
  if (!input.settingsEnabled) {
    return { ok: false, message: 'Pesquisa externa desligada nas configurações do CalangoGPT.' };
  }
  if (!input.serverConfigured) {
    return { ok: false, message: 'Pesquisa externa indisponível: nenhum provedor de busca configurado no servidor.' };
  }
  return { ok: true };
}

/** Termo externo nunca carrega dado interno/sensível. */
export function sanitizeExternalQuery(query: string): string {
  return redactSensitive(query)
    .replace(/\[DEMO\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

// ---------------------------------------------------------------------------
// Sugestões por cargo/permissão (8 na tela inicial)
// ---------------------------------------------------------------------------

export function suggestionsFor(
  actor: CaliActor, moduleHint?: string | null,
): string[] {
  // Com tela/módulo conhecido, as sugestões daquela tela vêm primeiro
  // (filtradas pela permissão); o restante completa até 8 sem repetir.
  const contextual = moduleHint
    ? contextualSuggestions(moduleHint, actor).map((s) => s.question)
    : [];
  const pool: { text: string; permission?: Permission }[] = [
    { text: 'Quais são minhas atividades e prazos?', permission: 'projects.view' },
    { text: 'O que está atrasado ou bloqueado na equipe?', permission: 'projects.view' },
    { text: 'Quais itens estão abaixo do estoque mínimo?', permission: 'inventory.view' },
    { text: 'Quais compras aguardam aprovação?', permission: 'purchases.view' },
    { text: 'Como está o financeiro realizado × previsto?', permission: 'finance.view' },
    { text: 'Como está o progresso dos projetos?', permission: 'projects.view' },
    { text: 'Quais são os próximos eventos e reuniões?', permission: 'calendar.view' },
    { text: 'Quais comunicados recentes eu preciso ver?', permission: 'announcements.view' },
    { text: 'Quais são os gargalos do mapa de dependências?', permission: 'engineering.view' },
    { text: 'Como registro uma retirada de estoque?', permission: 'knowledge.view' },
    { text: 'Quais documentos estão em revisão?', permission: 'engineering.view' },
    { text: 'Quando é a próxima competição cadastrada?', permission: 'competitions.view' },
    { text: 'Quem lidera cada subsistema?', permission: 'members.view_directory' },
    { text: 'Quais ideias do RIC aguardam adoção?', permission: 'dashboard.view' },
  ];
  const generic = pool
    .filter((s) => !s.permission || actor.has(s.permission))
    .map((s) => s.text);
  return [...new Set([...contextual, ...generic])].slice(0, 8);
}

// ---------------------------------------------------------------------------
// Rascunhos e briefings (de dados reais, indicando faltas)
// ---------------------------------------------------------------------------

export type DraftKind =
  | 'relatorio_semanal' | 'relatorio_mensal' | 'ata' | 'briefing'
  | 'plano' | 'proposta_melhoria' | 'proposta_patrocinio' | 'resumo_tecnico';

export const DRAFT_KINDS: { slug: DraftKind; label: string }[] = [
  { slug: 'relatorio_semanal', label: 'Relatório semanal' },
  { slug: 'relatorio_mensal', label: 'Relatório mensal' },
  { slug: 'ata', label: 'Ata de reunião' },
  { slug: 'briefing', label: 'Briefing CalangoGPT' },
  { slug: 'plano', label: 'Plano de ação' },
  { slug: 'proposta_melhoria', label: 'Proposta de melhoria' },
  { slug: 'proposta_patrocinio', label: 'Proposta de patrocínio' },
  { slug: 'resumo_tecnico', label: 'Resumo técnico' },
];

export type BriefingScope =
  | 'diario' | 'semanal' | 'subsistema' | 'projeto' | 'temporada' | 'competicao';

function missingSection(items: string[]): string {
  return items.length
    ? `\n\n## Faltas e lacunas (não inventadas)\n${items.map((i) => `- ${i}`).join('\n')}`
    : '';
}

/** Gera rascunho determinístico dos registros que o ator pode abrir.
 *  Financeiro só entra com finance.view. Nunca "aprovado oficial". */
export function generateDraft(
  kind: DraftKind, data: HubData, actor: CaliActor,
  refs: CaliContextRef[] = [],
): { title: string; content: string } {
  const label = DRAFT_KINDS.find((d) => d.slug === kind)?.label ?? kind;
  const today = fmtDate(new Date().toISOString());
  const missing: string[] = [];
  const open = data.tasks.filter((t) => t.status !== 'concluido');
  const late = open.filter((t) => isTaskOverdue(t));
  const blocked = open.filter((t) => t.status === 'bloqueado'
    || dependencyState(t, data.tasks).blocked);
  const lowStock = data.inventory_items.filter(
    (i) => i.is_active && i.quantity <= i.min_quantity);
  if (!data.competitions.some((c) => c.starts_at)) {
    missing.push('Data oficial da próxima competição não cadastrada.');
  }
  if (!actor.has('finance.view')) {
    missing.push('Financeiro não incluído: sem finance.view para quem gerou.');
  }
  if (!data.documents.length) missing.push('Nenhum documento técnico cadastrado.');

  const header = `# ${label}: rascunho CalangoGPT (${today})\n\n`
    + '> Rascunho gerado dos registros cadastrados para revisão humana. '
    + 'Não é documento oficial aprovado.\n';
  let body = '';
  switch (kind) {
    case 'ata':
      body = '## Pauta\n- (preencher)\n\n## Decisões\n- (registrar decisão, responsável e prazo)\n\n'
        + '## Pendências abertas na data\n'
        + (open.slice(0, 10).map((t) => taskLine(data, t)).join('\n') || '- Nenhuma.')
        + '\n\nAtas anteriores não têm coleção na interface (pendente declarado).';
      break;
    case 'proposta_patrocinio':
      body = '## Quem somos\nCalangoTec Baja (Baja SAE, SENAI CIMATEC, Salvador–BA), equipe desde 2017. '
        + 'Sete times. Um carro. Uma plataforma.\n\n'
        + `## Momento da equipe\n- Protótipos cadastrados: ${data.prototypes.map((p) => p.name).join('; ') || 'nenhum'}\n`
        + `- Projetos ativos: ${data.projects.length}\n`
        + '- Contrapartidas, valores e prazos: (definir com a capitania; não inventados aqui).';
      missing.push('Valores de cota e contrapartidas não cadastrados.');
      break;
    case 'proposta_melhoria':
      body = '## Problema observado nos registros\n'
        + `- Atividades em atraso: ${late.length}; bloqueadas: ${blocked.length}; itens no/abaixo do mínimo: ${lowStock.length}.\n\n`
        + '## Proposta\n- (descrever a melhoria e o ganho esperado)\n\n'
        + `## Ideias relacionadas no RIC\n${data.ideas.slice(0, 5).map((i) => `- #${i.ric_number ?? 's/n'} ${i.title}`).join('\n') || '- Nenhuma.'}`;
      break;
    case 'resumo_tecnico':
      body = '## Documentos e versões\n'
        + (data.documents.map((d) => `- ${d.title}: ${d.version} · ${d.status}`).join('\n')
          || '- Nenhum documento cadastrado.')
        + '\n\n## Validações\n'
        + (data.validation_records.map((v) => `- ${v.title}: ${v.result}`).join('\n')
          || '- Nenhuma validação cadastrada.');
      break;
    case 'plano':
      body = '## Objetivo\n- (definir)\n\n## Próximas atividades por prazo\n'
        + (open.sort((a, b) => String(a.due_at ?? '9999').localeCompare(String(b.due_at ?? '9999')))
          .slice(0, 12).map((t) => taskLine(data, t)).join('\n') || '- Nenhuma.');
      break;
    default: {
      const subIds = contextSubsystemIds(actor, refs);
      const scoped = subIds
        ? open.filter((t) => t.subsystem_id && subIds.includes(t.subsystem_id))
        : open;
      body = `## Resumo\n- Atividades abertas: ${scoped.length} (atrasadas: ${late.length}, bloqueadas: ${blocked.length})\n`
        + `- Projetos: ${data.projects.length} · Itens no/abaixo do mínimo: ${lowStock.length}\n`
        + (actor.has('finance.view')
          ? `- Financeiro realizado: receitas ${fmtMoney(data.financial_transactions.filter((t) => t.type === 'receita' && t.status === 'realizado').reduce((a, t) => a + t.amount, 0))}`
            + ` × despesas ${fmtMoney(data.financial_transactions.filter((t) => t.type === 'despesa' && t.status === 'realizado').reduce((a, t) => a + t.amount, 0))}\n`
          : '')
        + '\n## Atenção imediata\n'
        + ([...late, ...blocked].slice(0, 10).map((t) => taskLine(data, t)).join('\n')
          || '- Nada atrasado/bloqueado nos registros.');
    }
  }
  return {
    title: `${label} (${today})`,
    content: redactSensitive(header + '\n' + body + missingSection(missing)),
  };
}

export function generateBriefing(
  scope: BriefingScope, data: HubData, actor: CaliActor,
  refs: CaliContextRef[] = [],
): { title: string; content: string } {
  const labels: Record<BriefingScope, string> = {
    diario: 'Briefing diário', semanal: 'Briefing semanal',
    subsistema: 'Briefing do subsistema', projeto: 'Briefing do projeto',
    temporada: 'Briefing da temporada', competicao: 'Briefing da competição',
  };
  const draft = generateDraft('briefing', data, actor, refs);
  let extra = '';
  if (scope === 'competicao') {
    extra = '\n\n## Competições cadastradas\n'
      + (data.competitions.map((c) => `- ${c.name}: ${c.status}${c.starts_at ? ` · ${fmtDate(c.starts_at)}` : ' · sem data'}`).join('\n')
        || '- Nenhuma.');
  }
  if (scope === 'temporada') {
    extra = '\n\n## Temporadas\n'
      + data.seasons.map((s) => `- ${s.name}${s.is_current ? ' (atual)' : ''}`).join('\n');
  }
  return {
    title: `${labels[scope]} (${fmtDate(new Date().toISOString())})`,
    content: draft.content.replace('# Briefing', `# ${labels[scope]}`) + extra,
  };
}

export type AiDraftRecord = Pick<AiDraft, 'kind' | 'title' | 'content' | 'status'>;

// ---------------------------------------------------------------------------
// Markdown seguro (sem HTML/JS do modelo): parse para blocos renderizáveis
// ---------------------------------------------------------------------------

export type MarkdownBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[]; ordered: boolean }
  | { type: 'quote'; text: string }
  | { type: 'code'; text: string; language?: string }
  | { type: 'table'; headers: string[]; rows: string[][] };

/** Remove HTML bruto: o renderizador só cria elementos próprios a partir
 *  destes blocos, então <script>/<img onerror> do modelo viram texto. */
export function stripRawHtml(text: string): string {
  return text.replace(/<[^>]*>/g, '');
}

export function parseMarkdownSafe(source: string): MarkdownBlock[] {
  const lines = stripRawHtml(source).split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const language = line.slice(3).trim() || undefined;
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i += 1; }
      i += 1;
      blocks.push({ type: 'code', text: buf.join('\n'), language });
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2] });
      i += 1; continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)
      && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const split = (row: string) => row.trim().replace(/^\||\|$/g, '')
        .split('|').map((c) => c.trim());
      const headers = split(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        rows.push(split(lines[i])); i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length
        && (/^\s*[-*]\s+/.test(lines[i]) || /^\s*\d+\.\s+/.test(lines[i]))) {
        items.push(lines[i].replace(/^\s*(?:[-*]|\d+\.)\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'list', items, ordered });
      continue;
    }
    if (/^>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^>\s?/, '')); i += 1;
      }
      blocks.push({ type: 'quote', text: buf.join(' ') });
      continue;
    }
    if (!line.trim()) { i += 1; continue; }
    const buf = [line];
    i += 1;
    while (i < lines.length && lines[i].trim()
      && !/^(#{1,4}\s|```|>\s?|\s*[-*]\s+|\s*\d+\.\s+|\s*\|)/.test(lines[i])) {
      buf.push(lines[i]); i += 1;
    }
    blocks.push({ type: 'paragraph', text: buf.join(' ') });
  }
  return blocks;
}

// ---------------------------------------------------------------------------
// Provedor (tipos compartilhados; implementação é só servidor)
// ---------------------------------------------------------------------------

export type CaliProviderSlug =
  | 'openai' | 'gemini' | 'anthropic' | 'deepseek' | 'groq' | 'compativel';

export interface CaliProviderStatus {
  mode: 'local' | 'provedor';
  provider?: CaliProviderSlug;
  model?: string;
  externalSearchConfigured: boolean;
  embeddingsConfigured: boolean;
  /** Aviso de processamento externo (LGPD) quando há provedor. */
  externalProcessingNotice?: string;
  /** Limites restantes conferidos no servidor (null = desconhecido,
   *  nunca número inventado). Ausente no demo sem sessão de servidor. */
  limits?: CaliLimitsStatus;
}

/** Custo só é estimado com preço configurado pela administração E tokens
 *  reais informados pelo provedor. Sem preço ou sem tokens: null
 *  (desconhecido), nunca 0 silencioso nem inventado. Modo local: 0 declarado.
 *  O system prompt/contexto do provedor é montado SÓ no servidor
 *  (lib/cali-contract.ts + lib/cali-context-server.ts): o cliente não envia
 *  mensagens nem papel — fronteira de confiança P0 §4+§6. */
export function estimateCostUsd(input: {
  mode: 'local' | 'provedor';
  inputTokens: number | null;
  outputTokens: number | null;
  inputPricePerMillion?: number | null;
  outputPricePerMillion?: number | null;
}): number | null {
  if (input.mode === 'local') return 0;
  if (input.inputTokens == null || input.outputTokens == null) return null;
  if (input.inputPricePerMillion == null
    || input.outputPricePerMillion == null) return null;
  return (input.inputTokens / 1e6) * input.inputPricePerMillion
    + (input.outputTokens / 1e6) * input.outputPricePerMillion;
}

export const EXTERNAL_PROCESSING_NOTICE =
  'Com provedor configurado, sua pergunta e os registros internos necessários '
  + '(já filtrados pela sua permissão, sem dado sensível de membros) são '
  + 'processados fora do Calangoverso pelo provedor escolhido pela '
  + 'administração. Sem provedor, tudo fica local. Você pode excluir '
  + 'conversas e memórias a qualquer momento (LGPD).';

// ---------------------------------------------------------------------------
// Custo de uso: desconhecido nunca vira US$ 0
// ---------------------------------------------------------------------------

export interface UsageCostSummary {
  /** Soma só dos custos conhecidos (estimados com preço configurado). */
  knownCostUsd: number;
  /** Registros de provedor sem custo conhecido (sem preço ou sem tokens). */
  unknownProviderCount: number;
  hasUnknown: boolean;
  /** Rótulo honesto para o painel. */
  label: string;
}

export function summarizeUsageCost(
  records: { mode: string; estimated_cost_usd?: number | null }[],
): UsageCostSummary {
  let knownCostUsd = 0;
  let unknownProviderCount = 0;
  for (const record of records) {
    if (record.estimated_cost_usd != null) {
      knownCostUsd += record.estimated_cost_usd;
    } else if (record.mode === 'provedor') {
      unknownProviderCount += 1;
    }
  }
  const hasUnknown = unknownProviderCount > 0;
  const label = hasUnknown
    ? (knownCostUsd > 0
      ? `US$ ${knownCostUsd.toFixed(4)} + ${unknownProviderCount} uso(s) `
        + 'de provedor com custo desconhecido (sem preço configurado)'
      : 'desconhecido (uso de provedor sem preço configurado)')
    : `US$ ${knownCostUsd.toFixed(4)}`;
  return { knownCostUsd, unknownProviderCount, hasUnknown, label };
}

// ---------------------------------------------------------------------------
// Transparência (Fase 8): citações numeradas, limites restantes, estado da
// indexação e sugestões contextuais por tela. Tudo puro e testável; quem
// lê banco/provedor continua sendo o servidor (lib/cali-context-server.ts
// + app/api/cali/*). Nenhum número aqui é inventado: desconhecido é null
// e a UI declara a falta em vez de mostrar zero.
// ---------------------------------------------------------------------------

/** Documento "publicado" para fins de base de conhecimento. */
export const DOCUMENT_PUBLISHED_STATUS = 'Aprovado';
/** Comunicado nesta categoria é rascunho aguardando revisão, não publicado. */
export const ANNOUNCEMENT_DRAFT_CATEGORY = 'Rascunho CalangoGPT';

/** Permissão exigida por tipo de fonte indexada (espelho da migration
 *  0024: trecho gravado com permissão mais fraca que a da fonte é
 *  recusado no banco e nunca recuperado aqui). */
export const KNOWLEDGE_SOURCE_PERMISSION: Record<string, Permission> = {
  artigo: 'knowledge.view',
  documento: 'engineering.view',
  comunicado: 'announcements.view',
};

/** A fonte continua publicável/indexável? Artigo publicado, documento
 *  Aprovado, comunicado fora da categoria de rascunho. Fonte ausente
 *  (excluída) ou despublicada => trecho órfão, nunca recuperado. */
export function isChunkSourceIndexable(
  sourceType: string,
  source: {
    is_published?: boolean | null;
    status?: string | null;
    category?: string | null;
  } | null | undefined,
): boolean {
  if (!source) return false;
  switch (sourceType) {
    case 'artigo': return source.is_published === true;
    case 'documento': return source.status === DOCUMENT_PUBLISHED_STATUS;
    case 'comunicado':
      return Boolean(source.category)
        && source.category !== ANNOUNCEMENT_DRAFT_CATEGORY;
    default: return false;
  }
}

// --- Citações numeradas ----------------------------------------------------

/** Deduplica e mascara citações preservando a ordem: a posição (1-based)
 *  é o número [n] exibido no texto e na lista de fontes clicáveis. */
export function numberCitations(citations: AiCitation[]): AiCitation[] {
  const seen = new Set<string>();
  const out: AiCitation[] = [];
  for (const c of citations) {
    const label = redactSensitive(String(c.label ?? '')).trim();
    if (!label) continue;
    const key = `${c.kind}|${c.href ?? ''}|${label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      kind: c.kind,
      label,
      href: c.href,
      detail: c.detail ? redactSensitive(c.detail) : undefined,
    });
  }
  return out;
}

/** Insere [n] após a primeira menção de cada registro citado, para cada
 *  afirmação apontar à fonte. Não anota dentro de bloco de código, não
 *  duplica marcador já presente e não inventa citação para texto que não
 *  menciona o registro (a lista de fontes continua exibindo todas). */
export function annotateCitations(
  markdown: string, citations: AiCitation[],
): string {
  if (!citations.length) return markdown;
  const lines = markdown.split('\n');
  let inCode = false;
  const annotated = new Set<number>();
  const out = lines.map((line) => {
    if (/^```/.test(line)) { inCode = !inCode; return line; }
    if (inCode) return line;
    let result = line;
    citations.forEach((citation, index) => {
      const n = index + 1;
      if (annotated.has(n) || result.includes(`[${n}]`)) return;
      const at = result.indexOf(citation.label);
      if (at < 0) return;
      // Não anota dentro de link markdown [rótulo](href) já existente.
      if (result[at - 1] === '[') return;
      let end = at + citation.label.length;
      if (result.slice(end, end + 2) === '**') end += 2;
      result = `${result.slice(0, end)} [${n}]${result.slice(end)}`;
      annotated.add(n);
    });
    return result;
  });
  return out.join('\n');
}

// --- Limites restantes (servidor confere; aqui só a aritmética honesta) ---

export interface CaliLimitsStatus {
  /** 'servidor' = lido de ai_settings/ai_usage_records com a RLS do
   *  usuário; 'indisponivel' = demo/sem sessão ou leitura falhou. */
  source: 'servidor' | 'indisponivel';
  /** Teto diário de usos de provedor (ai_settings). Null = desconhecido. */
  dailyLimit: number | null;
  /** Usos de provedor do usuário hoje (chat/embeddings/busca/teste). */
  providerUsedToday: number | null;
  /** dailyLimit - usados, piso 0. Null se qualquer lado é desconhecido. */
  providerRemainingToday: number | null;
  /** Teto mensal configurado; null = sem teto OU desconhecido (ver source). */
  monthlyBudgetUsd: number | null;
  /** Soma dos custos conhecidos do mês visíveis ao usuário pela RLS. */
  budgetSpentKnownUsd: number | null;
  /** Usos de provedor do mês sem custo conhecido (sem preço/tokens). */
  budgetUnknownCount: number | null;
  /** Restante só quando há teto E nenhum custo desconhecido; senão null
   *  (não dá para provar o restante — declarar, nunca estimar). */
  budgetRemainingUsd: number | null;
}

export const CALI_LIMITS_UNAVAILABLE: CaliLimitsStatus = {
  source: 'indisponivel',
  dailyLimit: null,
  providerUsedToday: null,
  providerRemainingToday: null,
  monthlyBudgetUsd: null,
  budgetSpentKnownUsd: null,
  budgetUnknownCount: null,
  budgetRemainingUsd: null,
};

export function computeCaliLimits(input: {
  dailyLimit: number | null;
  providerUsedToday: number | null;
  monthlyBudgetUsd: number | null;
  budgetSpentKnownUsd: number | null;
  budgetUnknownCount: number | null;
}): CaliLimitsStatus {
  const providerRemainingToday =
    input.dailyLimit != null && input.providerUsedToday != null
      ? Math.max(0, input.dailyLimit - input.providerUsedToday)
      : null;
  const budgetRemainingUsd =
    input.monthlyBudgetUsd != null
    && input.budgetSpentKnownUsd != null
    && input.budgetUnknownCount === 0
      ? Math.max(0, input.monthlyBudgetUsd - input.budgetSpentKnownUsd)
      : null;
  return {
    source: 'servidor',
    dailyLimit: input.dailyLimit,
    providerUsedToday: input.providerUsedToday,
    providerRemainingToday,
    monthlyBudgetUsd: input.monthlyBudgetUsd,
    budgetSpentKnownUsd: input.budgetSpentKnownUsd,
    budgetUnknownCount: input.budgetUnknownCount,
    budgetRemainingUsd,
  };
}

/** Frases honestas de limite para a UI. Modo local não consome limite de
 *  provedor; restante desconhecido é declarado, nunca vira número. */
export function describeCaliLimits(
  limits: CaliLimitsStatus | null | undefined,
): string[] {
  if (!limits || limits.source === 'indisponivel') {
    return [
      'Limites do provedor: não verificados nesta sessão (sem leitura do '
      + 'servidor); nenhum número presumido. O modo local não consome '
      + 'limite de provedor.',
    ];
  }
  const lines: string[] = [];
  if (limits.dailyLimit != null && limits.providerUsedToday != null
    && limits.providerRemainingToday != null) {
    lines.push(
      `Provedor hoje: ${limits.providerUsedToday} de ${limits.dailyLimit} `
      + `usos, restam ${limits.providerRemainingToday}. `
      + 'Modo local não consome esse limite.');
  } else {
    lines.push(
      'Uso diário do provedor: não foi possível ler no servidor agora; '
      + 'o bloqueio continua valendo no servidor.');
  }
  if (limits.monthlyBudgetUsd == null) {
    lines.push('Orçamento mensal: sem teto configurado pela administração.');
  } else if (limits.budgetRemainingUsd != null) {
    lines.push(
      `Orçamento mensal: restam US$ ${limits.budgetRemainingUsd.toFixed(2)} `
      + `de US$ ${limits.monthlyBudgetUsd.toFixed(2)} `
      + '(custos conhecidos visíveis para você).');
  } else if ((limits.budgetUnknownCount ?? 0) > 0) {
    lines.push(
      `Orçamento mensal: teto de US$ ${limits.monthlyBudgetUsd.toFixed(2)}, `
      + `mas há ${limits.budgetUnknownCount} uso(s) com custo desconhecido `
      + '(sem preço configurado); restante não calculável, e o servidor '
      + 'bloqueia o provedor até a administração configurar os preços.');
  } else {
    lines.push(
      `Orçamento mensal: teto de US$ ${limits.monthlyBudgetUsd.toFixed(2)}; `
      + 'gasto do mês não lido agora; restante não presumido.');
  }
  return lines;
}

// --- Estado da indexação + plano de reindexação ----------------------------

export type KnowledgeIndexStateKind =
  | 'indexado' | 'desatualizado' | 'nao_gravado' | 'orfao';

export interface KnowledgeSourceState {
  sourceType: string;
  sourceId: string;
  /** Título só quando a pessoa pode ver a fonte (ou gerencia a base);
   *  órfão sem acesso vira linha agregada sem título. */
  title: string;
  state: KnowledgeIndexStateKind;
  derivedChunks: number;
  persistedChunks: number;
  /** Última gravação do retrato desta fonte (ISO) ou null. */
  lastIndexedAt: string | null;
  href: string;
}

const KNOWLEDGE_HREF: Record<string, string> = {
  artigo: '/engenharia?aba=conhecimento',
  documento: '/engenharia?aba=documentacao',
  comunicado: '/inicio?aba=comunicados',
};

function chunkFingerprint(chunk: {
  source_type: string; source_id: string; title: string;
  section?: string | null; version?: string | null; content: string;
  required_permission?: string | null; subsystem_id?: string | null;
}): string {
  return [
    chunk.source_type, chunk.source_id, chunk.title,
    chunk.section ?? '', chunk.version ?? '', chunk.content,
    chunk.required_permission ?? '', chunk.subsystem_id ?? '',
  ].join('\u0000');
}

/** Estado por fonte comparando o índice derivado (publicado + permissão
 *  de quem olha, calculado na hora) com o retrato gravado
 *  (ai_knowledge_chunks visível pela RLS). Órfão = retrato cuja fonte
 *  despublicou/excluiu/mudou de permissão: não é recuperado (busca
 *  derivada e embeddings revalidam a fonte) e deve sair na reindexação. */
export function knowledgeSourceStates(
  data: HubData, actor: CaliActor,
  persisted: AiKnowledgeChunk[] = data.ai_knowledge_chunks,
): KnowledgeSourceState[] {
  const derived = buildKnowledgeIndex(data, actor);
  const bySource = new Map<string, {
    derived: AiKnowledgeChunk[]; persisted: AiKnowledgeChunk[];
  }>();
  const slot = (type: string, id: string) => {
    const key = `${type}:${id}`;
    if (!bySource.has(key)) bySource.set(key, { derived: [], persisted: [] });
    return bySource.get(key)!;
  };
  for (const chunk of derived) slot(chunk.source_type, chunk.source_id).derived.push(chunk);
  for (const chunk of persisted) {
    // Trecho cuja permissão a pessoa não tem nem entra no estado: quem
    // não vê a fonte não descobre título/contagem dela por aqui.
    if (chunk.required_permission
      && !actor.has(chunk.required_permission as Permission)) continue;
    slot(chunk.source_type, chunk.source_id).persisted.push(chunk);
  }
  const canManage = actor.has('ai.manage_knowledge');
  const states: KnowledgeSourceState[] = [];
  let hiddenOrphans = 0;
  for (const [key, group] of bySource) {
    const sep = key.indexOf(':');
    const sourceType = key.slice(0, sep);
    const sourceId = key.slice(sep + 1);
    const lastIndexedAt = group.persisted
      .map((c) => c.updated_at ?? c.created_at)
      .filter(Boolean).sort().at(-1) ?? null;
    if (!group.derived.length) {
      // Órfão: título só para quem gerencia a base (precisa limpar);
      // para os demais, contagem agregada sem identificar a fonte.
      if (!canManage) { hiddenOrphans += group.persisted.length; continue; }
      states.push({
        sourceType, sourceId,
        title: group.persisted[0]?.title ?? '(fonte removida)',
        state: 'orfao',
        derivedChunks: 0,
        persistedChunks: group.persisted.length,
        lastIndexedAt,
        href: KNOWLEDGE_HREF[sourceType] ?? '/cali?aba=base-indexada',
      });
      continue;
    }
    const derivedPrints = group.derived.map(chunkFingerprint).sort();
    const persistedPrints = group.persisted.map(chunkFingerprint).sort();
    const state: KnowledgeIndexStateKind = !group.persisted.length
      ? 'nao_gravado'
      : JSON.stringify(derivedPrints) === JSON.stringify(persistedPrints)
        ? 'indexado' : 'desatualizado';
    states.push({
      sourceType, sourceId,
      title: group.derived[0].title,
      state,
      derivedChunks: group.derived.length,
      persistedChunks: group.persisted.length,
      lastIndexedAt,
      href: KNOWLEDGE_HREF[sourceType] ?? '/cali?aba=base-indexada',
    });
  }
  if (hiddenOrphans > 0) {
    states.push({
      sourceType: 'orfao', sourceId: '',
      title: `${hiddenOrphans} trecho(s) órfão(s) de fonte despublicada/removida `
        + '(não recuperados; a limpeza é de quem gerencia a base)',
      state: 'orfao', derivedChunks: 0, persistedChunks: hiddenOrphans,
      lastIndexedAt: null, href: '/cali?aba=base-indexada',
    });
  }
  const order: Record<KnowledgeIndexStateKind, number> = {
    orfao: 0, desatualizado: 1, nao_gravado: 2, indexado: 3,
  };
  return states.sort((a, b) =>
    order[a.state] - order[b.state] || a.title.localeCompare(b.title));
}

export interface KnowledgeReindexPlan {
  toCreate: AiKnowledgeChunk[];
  toDeleteIds: string[];
  unchanged: number;
  /** Trechos gravados que este ator não pode apagar (permissão da fonte
   *  que ele não tem): preservados, nunca apagados no escuro. */
  preserved: number;
}

/** Plano de reindexação por diferença (manual ou automática ao abrir a
 *  base): cria só o que falta, apaga só órfão/desatualizado que o ator
 *  enxerga, preserva o resto. Publicar/despublicar muda o derivado na
 *  hora; o retrato converge neste plano (e a migration 0024 apaga o
 *  trecho no banco no ato da despublicação/edição da fonte). */
export function planKnowledgeReindex(
  derived: AiKnowledgeChunk[], persisted: AiKnowledgeChunk[],
  actor: CaliActor,
): KnowledgeReindexPlan {
  const persistedByPrint = new Map<string, AiKnowledgeChunk[]>();
  for (const chunk of persisted) {
    const print = chunkFingerprint(chunk);
    persistedByPrint.set(print, [...(persistedByPrint.get(print) ?? []), chunk]);
  }
  const toCreate: AiKnowledgeChunk[] = [];
  const keptIds = new Set<string>();
  let unchanged = 0;
  for (const chunk of derived) {
    const match = (persistedByPrint.get(chunkFingerprint(chunk)) ?? [])
      .find((c) => !keptIds.has(c.id));
    if (match) { keptIds.add(match.id); unchanged += 1; }
    else toCreate.push(chunk);
  }
  const toDeleteIds: string[] = [];
  let preserved = 0;
  for (const chunk of persisted) {
    if (keptIds.has(chunk.id)) continue;
    if (chunk.required_permission
      && !actor.has(chunk.required_permission as Permission)) {
      preserved += 1;
      continue;
    }
    toDeleteIds.push(chunk.id);
  }
  return { toCreate, toDeleteIds, unchanged, preserved };
}

// --- Sugestões contextuais por tela ----------------------------------------

export interface ContextualSuggestion {
  question: string;
  specialty: AiSpecialty;
  permission?: Permission;
}

const MODULE_SUGGESTIONS: Record<string, ContextualSuggestion[]> = {
  inicio: [
    { question: 'O que está atrasado ou bloqueado na equipe?', specialty: 'gestao', permission: 'projects.view' },
    { question: 'Quais são minhas atividades e prazos?', specialty: 'geral', permission: 'projects.view' },
    { question: 'Quais comunicados recentes eu preciso ver?', specialty: 'geral', permission: 'announcements.view' },
    { question: 'Quais são os próximos eventos e reuniões?', specialty: 'geral', permission: 'calendar.view' },
    { question: 'Quando é a próxima competição cadastrada?', specialty: 'competicao', permission: 'competitions.view' },
  ],
  projetos: [
    { question: 'Como está o progresso dos projetos?', specialty: 'gestao', permission: 'projects.view' },
    { question: 'Quais atividades estão atrasadas?', specialty: 'gestao', permission: 'projects.view' },
    { question: 'Quais atividades estão bloqueadas e por quê?', specialty: 'gestao', permission: 'projects.view' },
    { question: 'Quais são minhas atividades e prazos?', specialty: 'gestao', permission: 'projects.view' },
    { question: 'Quais são os gargalos do mapa de dependências?', specialty: 'dados', permission: 'engineering.view' },
  ],
  estoque: [
    { question: 'Quais itens estão abaixo do estoque mínimo?', specialty: 'engenharia', permission: 'inventory.view' },
    { question: 'Como registro uma retirada de estoque?', specialty: 'academy', permission: 'knowledge.view' },
    { question: 'Quais compras aguardam aprovação?', specialty: 'financeiro', permission: 'purchases.view' },
    { question: 'Quais atividades estão bloqueadas?', specialty: 'gestao', permission: 'projects.view' },
  ],
  financeiro: [
    { question: 'Como está o financeiro realizado × previsto?', specialty: 'financeiro', permission: 'finance.view' },
    { question: 'Quais compras aguardam aprovação?', specialty: 'financeiro', permission: 'purchases.view' },
    { question: 'Quais itens estão abaixo do estoque mínimo?', specialty: 'engenharia', permission: 'inventory.view' },
  ],
  documentacao: [
    { question: 'Quais documentos estão em revisão?', specialty: 'engenharia', permission: 'engineering.view' },
    { question: 'Quais documentos estão cadastrados e em qual versão?', specialty: 'engenharia', permission: 'engineering.view' },
    { question: 'Como registro uma retirada de estoque?', specialty: 'academy', permission: 'knowledge.view' },
    { question: 'Quais são os gargalos do mapa de dependências?', specialty: 'dados', permission: 'engineering.view' },
  ],
  mapa: [
    { question: 'Quais são os gargalos do mapa de dependências?', specialty: 'dados', permission: 'engineering.view' },
    { question: 'Qual é o caminho crítico cadastrado?', specialty: 'dados', permission: 'engineering.view' },
    { question: 'Quais atividades estão bloqueadas?', specialty: 'gestao', permission: 'projects.view' },
  ],
  competicoes: [
    { question: 'Quando é a próxima competição cadastrada?', specialty: 'competicao', permission: 'competitions.view' },
    { question: 'Quais atividades estão atrasadas?', specialty: 'gestao', permission: 'projects.view' },
    { question: 'Quais são os próximos eventos e reuniões?', specialty: 'competicao', permission: 'calendar.view' },
  ],
  equipe: [
    { question: 'Quem lidera cada subsistema?', specialty: 'geral', permission: 'members.view_directory' },
    { question: 'Quais são os próximos eventos e reuniões?', specialty: 'geral', permission: 'calendar.view' },
    { question: 'Quais comunicados recentes eu preciso ver?', specialty: 'geral', permission: 'announcements.view' },
  ],
  ideias: [
    { question: 'Quais ideias do RIC aguardam adoção?', specialty: 'inovacao', permission: 'dashboard.view' },
    { question: 'Quais atividades estão bloqueadas?', specialty: 'gestao', permission: 'projects.view' },
  ],
  conhecimento: [
    { question: 'Como registro uma retirada de estoque?', specialty: 'academy', permission: 'knowledge.view' },
    { question: 'Quais documentos estão em revisão?', specialty: 'engenharia', permission: 'engineering.view' },
  ],
};

/** Rótulo de tela ou pathname -> chave de módulo das sugestões. Só texto
 *  genérico da tela; nenhum dado de registro entra na sugestão. */
export function caliModuleKey(hint: string | null | undefined): string | null {
  if (!hint) return null;
  const h = normalizeText(hint);
  const rules: [string, RegExp][] = [
    ['financeiro', /(financeir|compras)/],
    ['estoque', /(estoque|oficina)/],
    ['mapa', /(mapa|dependencia)/],
    ['documentacao', /(document|engenharia|conhecimento|academy|base indexada|prototipo)/],
    ['competicoes', /(competica|temporada)/],
    ['projetos', /(projeto|cronograma|atividade|minha area|meu subsistema)/],
    ['ideias', /(ideia|ric)/],
    ['equipe', /(equipe|membro|subsistema)/],
    ['inicio', /(dashboard|inicio|calendario|comunicado)/],
  ];
  for (const [key, re] of rules) if (re.test(h)) return key;
  return null;
}

/** Sugestões reais da tela, filtradas pela permissão de quem pergunta:
 *  sugestão financeira não aparece para quem não tem finance.view, e
 *  nenhuma pergunta carrega nome/valor de registro. */
export function contextualSuggestions(
  hint: string | null | undefined, actor: CaliActor, limit = 5,
): ContextualSuggestion[] {
  const key = caliModuleKey(hint);
  if (!key) return [];
  return (MODULE_SUGGESTIONS[key] ?? [])
    .filter((s) => !s.permission || actor.has(s.permission))
    .slice(0, limit);
}
