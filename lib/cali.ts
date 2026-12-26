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

import { resolveFinanceDashboard } from './financeiro';
import { fmtDate, fmtDateTime, fmtMoney } from './format';
import {
  blockedNodes, bottleneckRadar, criticalPath, dependencies, dependents,
  getGraph, impactAnalysis, nodeId,
} from './graph';
import { displayName } from './members';
import {
  contributionStatusLabel, sponsorStatus, sponsorStatusLabel,
  sponsorshipKindLabel, sponsorshipSummary,
} from './patrocinios';
import { memberPermissions, singleRoleSlug } from './permissions';
import { derivedProjectStatus, projectProgress } from './projects';
import {
  bestByEvent, bestOverall, displayEventName, groupEntryResults,
} from './provas-competicao';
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
    roles: (() => {
      const role = singleRoleSlug(member.roles);
      return [
        ...(role ? [ROLE_LABELS[role]] : []),
        ...(member.is_pilot ? ['Piloto (função)'] : []),
        ...(member.is_system_admin
          ? ['Administrador (selo técnico)'] : []),
      ];
    })(),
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
  { slug: 'gestao', label: 'CalangoGPT Gestão', icon: 'KanbanSquare', description: 'Projetos, atividades, bloqueios, progresso e responsáveis.', instructions: 'Foque em progresso derivado, bloqueios, atrasos e responsáveis; nunca invente percentual.', tools: ['projetos', 'tarefas', 'mapa', 'compras', 'patrocinios'], sources: ['Projetos e atividades', 'Patrocínios'] },
  { slug: 'financeiro', label: 'CalangoGPT Financeiro', icon: 'Wallet', description: 'Saldo, meta do mês, contas a pagar e gastos por subsistema. Lançamento individual só com acesso completo.', instructions: 'Sem finance.view, responda só com agregados do dashboard, sem descrição, categoria ou credor de lançamento. Com finance.view, pode detalhar.', tools: ['financeiro', 'compras', 'patrocinios'], sources: ['Financeiro (agregado ou completo)', 'Compras', 'Patrocínios'] },
  { slug: 'competicao', label: 'CalangoGPT Competição', icon: 'Trophy', description: 'Etapas Baja SAE, prazos, checklists e preparação.', instructions: 'Foque em datas cadastradas, prazos e pendências; data não cadastrada é declarada como falta.', tools: ['competicoes', 'calendario', 'tarefas'], sources: ['Competições', 'Calendário'] },
  { slug: 'academy', label: 'CalangoGPT Academy', icon: 'BookOpen', description: 'Aprendizado: base de conhecimento, guias e procedimentos.', instructions: 'Ensine a partir da base indexada e cite o artigo; conhecimento geral é rotulado como tal.', tools: ['conhecimento', 'documentos'], sources: ['Base de conhecimento'] },
  { slug: 'dados', label: 'CalangoGPT Dados', icon: 'BarChart3', description: 'Indicadores derivados dos registros, quem trava quem e a sequência que não pode atrasar.', instructions: 'Todo número precisa da contagem que o gerou; sem registro, declare a ausência.', tools: ['mapa', 'projetos', 'estoque'], sources: ['Indicadores derivados'] },
  { slug: 'inovacao', label: 'CalangoGPT Inovação', icon: 'Lightbulb', description: 'RIC: ideias, adoção e propostas de melhoria.', instructions: 'Conecte ideias do RIC a problemas reais cadastrados; proposta nova nasce como rascunho.', tools: ['ideias', 'conhecimento'], sources: ['Repositório de Ideias'] },
  { slug: 'automatico', label: 'CalangoGPT Automático', icon: 'Sparkles', description: 'Classifica a pergunta e escolhe a especialidade.', instructions: 'Classifique e declare a especialidade escolhida na resposta.', tools: [], sources: ['Todas as fontes permitidas'] },
];

export function specialtyDef(slug: AiSpecialty): SpecialtyDef {
  return SPECIALTIES.find((s) => s.slug === slug) ?? SPECIALTIES[0];
}

/** Classificação automática por regra local declarada (sem provedor). */
export function classifySpecialty(question: string): AiSpecialty {
  const q = normalizeText(question);
  const rules: [AiSpecialty, RegExp][] = [
    ['gestao', /(patrocin|parceria|contrapartida)/],
    ['financeiro', /(financeir|receita|despesa|orcamento|saldo|compra|aprovac|cotac)/],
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

/** Resolve referências tipadas contra os registros reais: o rótulo
 *  exibido nasce do registro, nunca do texto livre de quem chamou
 *  (botão Perguntar, dica do mascote ou URL). Referência de registro
 *  inexistente ou sem permissão do módulo dono é descartada. */
export function resolveContextRefs(
  data: HubData, actor: CaliActor, refs: CaliContextRef[],
): CaliContextRef[] {
  const out: CaliContextRef[] = [];
  for (const ref of refs.slice(0, CALI_LIMITS.maxContextRefs)) {
    switch (ref.kind) {
      case 'geral':
        out.push({ kind: 'geral', label: 'Geral' });
        break;
      case 'minha_area':
        out.push({ kind: 'minha_area', label: 'Minha área' });
        break;
      case 'meu_subsistema':
        out.push({ kind: 'meu_subsistema', label: 'Meu subsistema' });
        break;
      case 'subsistema': {
        const sub = actor.has('subsystems.view')
          ? data.subsystems.find((x) => x.id === ref.id) : undefined;
        if (sub) out.push({ kind: 'subsistema', id: sub.id, label: `Subsistema: ${sub.name}` });
        break;
      }
      case 'projeto': {
        const project = actor.has('projects.view')
          ? data.projects.find((x) => x.id === ref.id) : undefined;
        if (project) out.push({ kind: 'projeto', id: project.id, label: `Projeto: ${project.name}` });
        break;
      }
      case 'prototipo': {
        const proto = actor.has('prototypes.view')
          ? data.prototypes.find((x) => x.id === ref.id) : undefined;
        if (proto) out.push({ kind: 'prototipo', id: proto.id, label: `Protótipo: ${proto.name}` });
        break;
      }
      case 'temporada': {
        const season = data.seasons.find((x) => x.id === ref.id);
        if (season) out.push({ kind: 'temporada', id: season.id, label: `Temporada: ${season.name}` });
        break;
      }
      case 'competicao': {
        const comp = actor.has('competitions.view')
          ? data.competitions.find((x) => x.id === ref.id) : undefined;
        if (comp) out.push({ kind: 'competicao', id: comp.id, label: `Competição: ${comp.name}` });
        break;
      }
      case 'documento': {
        const doc = actor.has('engineering.view')
          ? data.documents.find((x) => x.id === ref.id) : undefined;
        if (doc) out.push({ kind: 'documento', id: doc.id, label: `Documento: ${doc.title}` });
        break;
      }
      case 'atividade': {
        const task = actor.has('projects.view')
          ? data.tasks.find((x) => x.id === ref.id) : undefined;
        if (task) out.push({ kind: 'atividade', id: task.id, label: `Atividade: ${task.title}` });
        break;
      }
      default:
        break;
    }
  }
  return out.length ? out : [{ kind: 'geral', label: 'Geral' }];
}

// ---------------------------------------------------------------------------
// Pergunta pronta (dica do mascote -> CalangoGPT): contrato entre frentes
// ---------------------------------------------------------------------------
//
// Quem produz (mascote companheiro, fora deste arquivo):
//   sessionStorage.setItem('calango:pergunta-pronta', JSON.stringify({
//     question: 'Pergunta fixa de catálogo, sem nome de registro',
//     specialty: 'gestao',            // opcional, slug de AiSpecialty
//     contextRefs: [{ kind: 'projeto', id: '<uuid>' }], // opcional, só
//                                     // kind + id; rótulo é resolvido
//                                     // aqui contra o registro real
//     autoSend: false,                // opcional; só true quando o botão
//                                     // da dica diz que envia ao clicar
//   }));
//   window.dispatchEvent(new Event('calango:abrir-cali'));
//   e navega para /cali?aba=conversa (se já estiver em /cali, o evento
//   basta: a conversa consome na hora).
// Quem consome (components/cali/cali-chat.tsx): lê uma única vez,
// remove a chave, preenche o campo e NÃO envia, salvo autoSend true
// explícito. Sem autoSend, o envio é o clique em Perguntar, declarado
// na tela. Título ou detalhe da dica nunca viram pergunta: eles carregam
// nome de tarefa, item e pessoa.

export const CALI_READY_QUESTION_KEY = 'calango:pergunta-pronta';
export const CALI_OPEN_EVENT = 'calango:abrir-cali';

export interface CaliReadyQuestion {
  question: string;
  specialty?: AiSpecialty;
  contextRefs?: CaliContextRef[];
  autoSend?: boolean;
}

const CONTEXT_KINDS: CaliContextKind[] = [
  'geral', 'minha_area', 'meu_subsistema', 'subsistema', 'projeto',
  'prototipo', 'temporada', 'competicao', 'documento', 'atividade',
];

/** Valida a pergunta pronta vinda do sessionStorage/evento. Qualquer
 *  campo fora do contrato é descartado; pergunta vazia ou longa demais
 *  invalida o pacote inteiro. Rótulo de referência é ignorado aqui e
 *  resolvido depois contra o registro (resolveContextRefs). */
export function parseReadyQuestion(
  raw: string | null | undefined,
): CaliReadyQuestion | null {
  if (!raw) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  const question = typeof obj.question === 'string'
    ? obj.question.trim() : '';
  if (!question || question.length > CALI_LIMITS.maxQuestionChars) {
    return null;
  }
  const specialty = SPECIALTIES.some((x) => x.slug === obj.specialty)
    ? obj.specialty as AiSpecialty : undefined;
  const contextRefs = Array.isArray(obj.contextRefs)
    ? obj.contextRefs
      .filter((r): r is Record<string, unknown> =>
        Boolean(r) && typeof r === 'object')
      .filter((r) => CONTEXT_KINDS.includes(r.kind as CaliContextKind))
      .slice(0, CALI_LIMITS.maxContextRefs)
      .map((r) => ({
        kind: r.kind as CaliContextKind,
        id: typeof r.id === 'string' ? r.id : undefined,
        label: '',
      }))
    : undefined;
  return {
    question,
    specialty,
    contextRefs: contextRefs?.length ? contextRefs : undefined,
    autoSend: obj.autoSend === true,
  };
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
  { name: 'financeiro', label: 'Financeiro', kind: 'leitura', permission: 'dashboard.view', specialties: ['financeiro'], description: 'Agregados para a equipe. Lançamento individual só com finance.view, de Capitania, Vice-capitania ou liderança do núcleo Financeiro.' },
  { name: 'patrocinios', label: 'Patrocínios da Gestão', kind: 'leitura', permission: 'dashboard.view', specialties: ['gestao', 'financeiro'], description: 'Empresas, status, tipos de apoio e contrapartidas. Contato nunca; valor só com finance.view.' },
  { name: 'compras', label: 'Compras e aprovações', kind: 'leitura', permission: 'purchases.view', specialties: ['financeiro', 'gestao'], description: 'Solicitações, status e cotações em andamento.' },
  { name: 'documentos', label: 'Documentos e revisões', kind: 'leitura', permission: 'engineering.view', specialties: ['engenharia', 'academy'], description: 'Documentos técnicos, versão e status.' },
  { name: 'competicoes', label: 'Competições e prazos', kind: 'leitura', permission: 'competitions.view', specialties: ['competicao', 'geral'], description: 'Etapas, datas, participações, colocações, provas, premiações, fontes e checklist de box cadastrados.' },
  { name: 'calendario', label: 'Calendário e eventos', kind: 'leitura', permission: 'calendar.view', specialties: ['geral', 'competicao', 'gestao'], description: 'Eventos e reuniões cadastrados.' },
  { name: 'comunicados', label: 'Comunicados', kind: 'leitura', permission: 'announcements.view', specialties: ['geral'], description: 'Avisos oficiais publicados.' },
  { name: 'mapa', label: 'Mapa de Dependências', kind: 'leitura', permission: 'engineering.view', specialties: ['engenharia', 'dados', 'gestao'], description: 'O que trava o carro, quem espera quem, impacto de atraso e a sequência que não pode atrasar.' },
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
  'Pilotos (restrito): sem ferramenta; habilitação, aptidão e treinos não são lidos.',
  'Requisitos e conformidade: sem coleção hoje.',
  'Atas de reunião: sem coleção hoje.',
  'Checklist de competição: sem tela ou coleção hoje.',
  'Cotações detalhadas: só o status da solicitação de compra.',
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

/** Teto de segurança da leitura paginada (OR3): store e servidor
 *  paginam até esgotar ou bater em 5000 linhas por coleção, com
 *  estado parcial declarado. Contagem que bate no teto pode ter
 *  registro fora da leitura, então o número não é total. */
export const COLLECTION_READ_CAP = 5000;

export function capNote(count: number, label: string): string {
  return count >= COLLECTION_READ_CAP
    ? `\n\nLeitura parcial: ${label} parou no teto de segurança de `
      + `${COLLECTION_READ_CAP} registros; pode haver mais fora dela `
      + 'e esta contagem não é o total.'
    : '';
}

const SEARCH_STOPWORDS = new Set([
  'a', 'o', 'e', 'de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'nos',
  'nas', 'para', 'por', 'com', 'sem', 'que', 'qual', 'quais', 'quanto',
  'quantos', 'quantas', 'tem', 'ha', 'existe', 'existem', 'esta', 'estao',
  'onde', 'como', 'me', 'mostra', 'mostrar', 'lista', 'listar', 'ver',
  'sobre', 'algum', 'alguma', 'alguns', 'algumas', 'hoje', 'agora',
  'cada', 'quem', 'todo', 'toda', 'todos', 'todas', 'esse', 'essa', 'isso',
]);

/** Termos de busca por nome extraídos da pergunta já normalizada,
 *  removendo palavras genéricas da ferramenta. Termo restante é busca
 *  real: sem correspondência, o resultado honesto é nenhum. */
export function searchTerms(q: string, generic: string[] = []): string[] {
  const stop = new Set([...SEARCH_STOPWORDS, ...generic]);
  return [...new Set(q.split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !stop.has(w))
    // Plural simples: parafusos casa com parafuso, freios com freio.
    .map((w) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w)))];
}

function matchesTerms(haystack: string, terms: string[]): boolean {
  const hay = normalizeText(haystack);
  return terms.every((t) => hay.includes(t));
}

function taskLine(data: HubData, t: Task, actor?: CaliActor): string {
  // Nome de subsistema e de responsável só com a permissão do módulo
  // dono: projects.view sozinho não libera diretório nem subsistemas.
  const sub = !actor || actor.has('subsystems.view')
    ? data.subsystems.find((s) => s.id === t.subsystem_id)?.name : undefined;
  const who = !actor || actor.has('members.view_directory')
    ? t.assignee_ids
      .map((id) => data.members.find((m) => m.id === id))
      .filter(Boolean).map((m) => displayName(m!)).join(', ')
    : '';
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
  const md = (shown.length
    ? `### ${label} (${open.length} de ${tasks.length} no recorte)\n\n`
      + shown.map((t) => taskLine(data, t, actor)).join('\n')
      + (open.length > shown.length
        ? `\n\nMostrando ${shown.length} de ${open.length} abertas no recorte.`
        : '')
    : `### ${label}\n\nNenhuma atividade encontrada neste recorte nos registros cadastrados.`)
    + capNote(data.tasks.length, 'atividades');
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
    markdown: `### Projetos (${projects.length})\n\n${lines.join('\n')}`
      + capNote(data.projects.length, 'projetos'),
    // Sem cards: repetiriam a lista acima (e só os 6 primeiros).
    cards: [],
    citations: projects.slice(0, 5).map((p) => cite(p.name, `/projetos/${p.id}`)),
  };
}

function toolEstoque(data: HubData, q: string): ToolResult {
  const low = /(baixo|abaixo|minimo|faltando|acabando|zerad)/.test(q);
  // Busca por nome: termo da pergunta filtra nome, código, categoria e
  // localização ANTES de cortar. Sem correspondência, nenhum resultado
  // honesto (nunca a lista genérica como se fosse a busca).
  const terms = searchTerms(q, [
    'estoque', 'item', 'itens', 'peca', 'pecas', 'baixo', 'abaixo',
    'minimo', 'faltando', 'acabando', 'zerado', 'zerada', 'saldo',
    'disponivel', 'disponiveis', 'quantidade', 'localizacao', 'guardado',
    'guardada', 'oficina',
  ]);
  const items = data.inventory_items.filter((i) => i.is_active);
  const matched = items.filter((i) =>
    (!low || i.quantity <= i.min_quantity)
    && (!terms.length || matchesTerms(
      `${i.name} ${i.sku ?? ''} ${i.category} ${i.location}`, terms)));
  const shown = [...matched]
    .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 14);
  const rows = shown.map((i) => [
    i.name, `${i.quantity} ${i.unit}`, `${i.min_quantity} ${i.unit}`,
    i.location, i.quantity <= i.min_quantity ? 'abaixo/no mínimo' : 'ok',
  ]);
  const title = terms.length
    ? `Estoque: busca por "${terms.join(' ')}"`
    : low ? 'Itens no/abaixo do mínimo' : 'Estoque';
  return {
    tool: 'estoque',
    markdown: (shown.length
      ? `### ${title} (${matched.length} de ${items.length} itens ativos)\n\n`
        + shown.slice(0, 5).map((i) => `**${i.name}**`).join(', ')
        + (shown.length > 5 ? ` e mais ${shown.length - 5} na tabela.` : '.')
        + (matched.length > shown.length
          ? ` Mostrando ${shown.length} de ${matched.length} correspondências.`
          : '')
      : `### ${title}\n\nNenhum item corresponde a esta busca `
        + 'nos registros cadastrados.')
      + capNote(data.inventory_items.length, 'itens de estoque'),
    cards: shown.length ? [{
      kind: 'tabela', title: low && !terms.length ? 'Estoque baixo' : 'Estoque', href: '/oficina-e-estoque?aba=estoque',
      table: { headers: ['Item', 'Saldo', 'Mínimo', 'Localização', 'Situação'], rows },
    }] : [],
    citations: shown.slice(0, 5).map((i) =>
      cite(i.name, '/oficina-e-estoque?aba=estoque', `${i.quantity} ${i.unit} · ${i.location}`)),
  };
}

function toolFinanceiro(data: HubData, actor: CaliActor): ToolResult {
  const full = actor.has('finance.view');
  // Fonte única (OR3): agregado da RPC ou indisponível declarado.
  // Quem só tem agregado nunca recebe zero calculado de coleção
  // vazia por restrição, e erro da RPC nunca vira zero. Cálculo
  // local só no demo, com o seed fictício em memória.
  const resolved = resolveFinanceDashboard({
    dashboard: data.finance_dashboard,
    dashboardError: data.finance_dashboard_error,
    demoTransactions: !data.finance_dashboard
      && !data.finance_dashboard_error
      && (full || data.financial_transactions.length > 0)
      ? data.financial_transactions : undefined,
    subsystems: data.subsystems,
    goals: data.finance_goals ?? [],
    fullAccess: full,
  });
  const dashboard = resolved.dashboard;
  if (!dashboard) {
    return {
      tool: 'financeiro',
      markdown: '### Financeiro\n\nResumo financeiro indisponível '
        + 'agora. Nenhum valor foi estimado e nenhum zero aqui é '
        + 'fato: tente de novo em instantes ou abra a aba Financeiro.',
      cards: [],
      citations: [],
    };
  }
  const goalLine = dashboard.goal.amount === null
    ? `Meta do mês sem definição; captado ${fmtMoney(dashboard.goal.captured)}.`
    : `Meta do mês: ${fmtMoney(dashboard.goal.captured)} de `
      + `${fmtMoney(dashboard.goal.amount)} `
      + `(${Math.round((dashboard.goal.progress ?? 0) * 100)}%).`;
  const spending = dashboard.subsystem_spending.slice(0, 7)
    .map((row) => `- ${row.subsystem_name}: ${fmtMoney(row.total)} `
      + `acumulado em ${dashboard.year}`)
    .join('\n');
  const aggregate = '### Financeiro\n\n'
    + `Saldo atual em caixa: **${fmtMoney(dashboard.balance)}**. `
    + `${goalLine} Despesas da semana: `
    + `**${fmtMoney(dashboard.week_expenses.total)}**. Contas a pagar: `
    + `**${fmtMoney(dashboard.payables.total)}** `
    + `(${dashboard.payables.count} em aberto, `
    + `${fmtMoney(dashboard.payables.overdue_total)} vencidas).`
    + (spending ? `\n\nGastos por subsistema:\n${spending}` : '');
  if (!full) {
    // Sem acesso completo: só agregado, sem linha, descrição,
    // categoria, credor ou citação de lançamento individual.
    return {
      tool: 'financeiro',
      markdown: aggregate
        + '\n\nLançamentos individuais são restritos a Capitania, '
        + 'Vice-capitania e liderança do núcleo Financeiro.',
      cards: [{
        kind: 'financeiro', title: 'Resumo financeiro',
        href: '/financeiro?aba=financeiro',
        indicators: [
          { label: 'Saldo atual em caixa', value: fmtMoney(dashboard.balance) },
          {
            label: 'Meta do mês',
            value: dashboard.goal.amount === null
              ? 'Sem meta definida' : fmtMoney(dashboard.goal.amount),
          },
          { label: 'Captado no mês', value: fmtMoney(dashboard.goal.captured) },
          { label: 'Despesas da semana', value: fmtMoney(dashboard.week_expenses.total) },
          { label: 'Contas a pagar', value: fmtMoney(dashboard.payables.total) },
        ],
        lines: [],
      }],
      citations: [],
    };
  }
  const tx = data.financial_transactions;
  // Totais do agregado (0049), não soma da coleção em memória.
  const totals = dashboard.totals;
  const recent = [...tx].sort((a, b) =>
    b.created_at.localeCompare(a.created_at)).slice(0, 8);
  return {
    tool: 'financeiro',
    markdown: aggregate + capNote(tx.length, 'lançamentos financeiros'),
    cards: [{
      kind: 'financeiro', title: 'Resumo financeiro', href: '/financeiro?aba=financeiro',
      indicators: totals ? [
        { label: 'Receitas realizadas', value: fmtMoney(totals.receitas_realizadas) },
        { label: 'Despesas realizadas', value: fmtMoney(totals.despesas_realizadas) },
        { label: 'Saldo realizado', value: fmtMoney(dashboard.balance) },
        { label: 'Receitas previstas', value: fmtMoney(totals.previstos_receitas) },
        { label: 'Despesas previstas', value: fmtMoney(totals.previstos_despesas) },
      ] : [
        { label: 'Saldo realizado', value: fmtMoney(dashboard.balance) },
        { label: 'Receitas e despesas', value: 'indisponível neste ambiente' },
      ],
      lines: recent.map((t) => `${t.type === 'receita' ? '+' : '-'} ${fmtMoney(t.amount)}: ${t.description} (${t.status})`),
    }],
    citations: recent.slice(0, 5).map((t) =>
      cite(t.description, '/financeiro?aba=financeiro', fmtMoney(t.amount))),
  };
}

function toolPatrocinios(data: HubData, actor: CaliActor): ToolResult {
  const summary = sponsorshipSummary({
    sponsors: data.sponsors,
    contributions: data.sponsorship_contributions ?? [],
    financialAmounts: data.sponsorship_financial_amounts ?? [],
    transactions: data.financial_transactions,
  });
  const shown = [...data.sponsors]
    .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 12);
  const lines = shown.map((sponsor) => {
    const kinds = [...new Set((data.sponsorship_contributions ?? [])
      .filter((c) => c.sponsor_id === sponsor.id)
      .map((c) => `${sponsorshipKindLabel(c.kind)} (${contributionStatusLabel(c.status).toLowerCase()})`))];
    return `- **${sponsor.name}**: ${sponsorStatusLabel(sponsorStatus(sponsor))}`
      + (kinds.length ? ` · ${kinds.join(', ')}` : ' · apoio não registrado');
  });
  const valueLine = actor.has('finance.view')
    ? ` Verba recebida: **${fmtMoney(summary.verbaRecebida)}**; confirmada a receber: **${fmtMoney(summary.verbaConfirmada)}**.`
    : ' Valor financeiro só com acesso ao Financeiro.';
  return {
    tool: 'patrocinios',
    markdown: '### Patrocínios\n\n'
      + `${summary.ativos} ativos, ${summary.negociacao} em negociação, `
      + `${summary.naoRenovaram} não renovaram, ${summary.encerrados} encerrados `
      + `e ${summary.recusados} recusados. Contrapartidas: `
      + `${summary.contrapartidasPendentes} pendentes e `
      + `${summary.contrapartidasEntregues} entregues.` + valueLine
      + (lines.length ? `\n\n${lines.join('\n')}` : '\n\nNenhum patrocinador cadastrado.')
      + capNote(data.sponsors.length, 'patrocinadores'),
    cards: [],
    citations: shown.slice(0, 5).map((sponsor) => cite(
      sponsor.name, '/patrocinios',
      sponsorStatusLabel(sponsorStatus(sponsor)))),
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
    markdown: (shown.length
      ? `### Compras (${rows.length}${all ? '' : ' suas'})\n\n`
        + shown.map((p) => `- **${p.title}**: ${p.status.replace('_', ' ')} · estimado ${fmtMoney(p.estimated_value)}`).join('\n')
        + (/cotac|falta|pendente/.test(q)
          ? '\n\nCotações detalhadas: pendente. Vale o status da solicitação.'
          : '')
      : '### Compras\n\nNenhuma solicitação neste recorte.')
      + capNote(data.purchase_requests.length, 'solicitações de compra'),
    cards: [],
    citations: shown.slice(0, 5).map((p) => cite(p.title, '/financeiro?aba=compras', p.status)),
  };
}

function toolDocumentos(data: HubData, q: string): ToolResult {
  const revisao = /(revisao|revisar|pendente)/.test(q);
  // Filtra por termo e por revisão ANTES de cortar: documento além dos
  // 12 primeiros continua encontrável pelo nome. Sem correspondência,
  // nenhum resultado honesto (nunca cai para a lista genérica).
  const terms = searchTerms(q, [
    'documento', 'documentos', 'desenho', 'desenhos', 'relatorio',
    'tecnico', 'tecnica', 'revisao', 'revisar', 'pendente', 'pendentes',
    'versao', 'versoes', 'cadastrado', 'cadastrados', 'requisito',
    'requisitos', 'conformidade', 'falta', 'faltam',
  ]);
  const matched = data.documents.filter((d) =>
    (!revisao || /revis/i.test(d.status))
    && (!terms.length || matchesTerms(
      `${d.title} ${d.doc_type} ${d.status} ${d.version}`, terms)));
  const shown = matched.slice(0, 12);
  const title = terms.length
    ? `Documentos: busca por "${terms.join(' ')}"`
    : revisao ? 'Documentos em revisão' : 'Documentos';
  return {
    tool: 'documentos',
    markdown: (shown.length
      ? `### ${title} (${matched.length} de ${data.documents.length} cadastrados)\n\n`
        + shown.map((d) => `- **${d.title}**: ${d.doc_type} · versão ${d.version} · ${d.status}`).join('\n')
        + (matched.length > shown.length
          ? `\n\nMostrando ${shown.length} de ${matched.length} correspondências.`
          : '')
      : `### ${title}\n\nNenhum documento corresponde a esta busca `
        + 'nos registros cadastrados.')
      + (/requisito|conformidade|falta|pendente/.test(q)
        ? '\n\nRequisitos e conformidade: pendente, sem coleção hoje.'
        : '')
      + capNote(data.documents.length, 'documentos'),
    cards: [],
    citations: shown.slice(0, 5).map((d) =>
      cite(d.title, '/engenharia?aba=documentacao', `${d.version} · ${d.status}`, 'documento')),
  };
}

function toolCompeticoes(data: HubData, q: string): ToolResult {
  const comps = [...data.competitions].sort(
    (a, b) => (b.starts_at ?? '').localeCompare(a.starts_at ?? ''));
  const entries = data.competition_entries ?? [];
  const results = data.competition_results ?? [];
  const awards = data.competition_awards ?? [];
  const checklist = data.competition_checklists ?? [];
  const participants = data.competition_participants ?? [];
  const lines = comps.map((competition) => {
    const compEntries = entries.filter(
      (entry) => entry.competition_id === competition.id);
    const entryText = compEntries.map((entry) => {
      const prototype = data.prototypes.find((p) => p.id === entry.prototype_id);
      const entryResults = results.filter((r) => r.entry_id === entry.id);
      const entryAwards = awards.filter((a) => a.entry_id === entry.id);
      const grouped = groupEntryResults(entryResults);
      const catalogText = grouped.catalog
        .filter((row) => row.result)
        .map(({ event, result }) =>
          `${event.name}${result?.position ? ` ${result.position}º` : ''}`
          + `${result?.points !== null && result?.points !== undefined ? ` (${result.points} pontos)` : ''}`
          + `${result?.measure ? ` (${result.measure})` : ''}`
          + `${result && result.status !== 'Pontuou' ? ` (${result.status})` : ''}`)
        .join(', ');
      const extrasText = grouped.extras
        .map((r) => `${displayEventName(r)}${r.position ? ` ${r.position}º` : ''}`)
        .join(', ');
      return `  - ${prototype?.name ?? 'Protótipo não encontrado'}: ${entry.status}`
        + `${entry.overall_position ? ` · colocação geral ${entry.overall_position}º${entry.teams_count ? ` de ${entry.teams_count}` : ''}` : ' · colocação geral não cadastrada'}`
        + `${entry.total_points !== null && entry.total_points !== undefined ? ` · ${entry.total_points} pontos no total` : ''}`
        + `${catalogText ? ` · provas: ${catalogText}` : ' · sem colocação nas sete provas cadastrada'}`
        + `${extrasText ? ` · outros registros preservados: ${extrasText}` : ''}`
        + `${entryAwards.length ? ` · premiações: ${entryAwards.map((a) => a.title).join(', ')}` : ''}`;
    });
    const box = checklist.filter((item) => item.competition_id === competition.id);
    const people = participants
      .filter((item) => item.competition_id === competition.id)
      .map((item) => {
        const member = data.members.find((m) => m.id === item.member_id);
        return `${member?.display_name?.trim() || member?.full_name || 'Pessoa não encontrada'} (${item.role})`;
      });
    return `- **${competition.name}**: ${competition.status}`
      + `${competition.starts_at ? ` · ${fmtDate(competition.starts_at)}` : ' · data não cadastrada'}`
      + `${competition.location ? ` · ${competition.location}` : ''}`
      + `${competition.source_url ? ` · fonte: ${competition.source_label || competition.source_url}` : ' · fonte não cadastrada'}`
      + `${box.length ? ` · checklist de box ${box.filter((i) => i.is_done).length}/${box.length}` : ''}`
      + `${people.length ? ` · participantes: ${people.join(', ')}` : ''}`
      + `${entryText.length ? `\n${entryText.join('\n')}` : '\n  - Sem participação cadastrada.'}`;
  });
  const disputed = entries.filter((entry) => entry.status === 'Competiu');
  const overall = bestOverall(entries);
  const bestEvents = bestByEvent(entries, results)
    .filter((row) => row.bestPosition !== null)
    .map((row) => `${row.event.name} ${row.bestPosition}º`)
    .join(', ');
  return {
    tool: 'competicoes',
    markdown: (comps.length
      ? `### Competições e resultados cadastrados (${comps.length})\n\n`
        + lines.join('\n')
        + `\n\nResumo do cadastro: ${disputed.length} participações disputadas`
        + `${overall.bestPosition ? `, melhor colocação geral ${overall.bestPosition}º` : ', sem colocação geral cadastrada'}`
        + `${bestEvents ? `. Melhor colocação por prova: ${bestEvents}` : '. Sem colocação por prova cadastrada'}`
        + `. ${awards.length} premiações e ${results.length} resultados registrados.`
      : '### Competições\n\nNenhuma competição cadastrada.')
      + (/checklist|box|falta|pendente/.test(q)
        ? `\n\nChecklist de box cadastrado: ${checklist.filter((i) => i.is_done).length}/${checklist.length} itens concluídos.`
        : '')
      + capNote(data.competitions.length, 'competições'),
    cards: [],
    citations: comps.slice(0, 5).map((c) => cite(
      c.name, '/competicoes',
      c.source_label || c.status)),
  };
}

function toolCalendario(data: HubData, q: string): ToolResult {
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
      + (/ata|falta|pendente/.test(q)
        ? '\n\nAtas de reunião: pendente, sem coleção hoje.'
        : '')
      + capNote(data.events.length, 'eventos'),
    cards: [],
    citations: upcoming.slice(0, 5).map((e) => cite(e.title, '/inicio?aba=calendario', fmtDate(e.starts_at))),
  };
}

function toolComunicados(data: HubData): ToolResult {
  // Só publicados: comunicado em rascunho (categoria do rascunho
  // CalangoGPT) nunca aparece aqui como publicado, nem para quem tem
  // announcements.view. A base indexada já excluía; a ferramenta também.
  const published = data.announcements.filter(
    (a) => a.category !== ANNOUNCEMENT_DRAFT_CATEGORY);
  const rows = [...published]
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6);
  return {
    tool: 'comunicados',
    markdown: (rows.length
      ? `### Comunicados publicados recentes (${published.length} no total)\n\n`
        + rows.map((a) => `- **${a.title}** (${fmtDate(a.created_at)}): ${a.body.slice(0, 160)}`).join('\n')
        + (published.length > rows.length
          ? `\n\nMostrando ${rows.length} de ${published.length} publicados.`
          : '')
      : '### Comunicados\n\nNenhum comunicado publicado.')
      + capNote(data.announcements.length, 'comunicados'),
    cards: [],
    citations: rows.slice(0, 5).map((a) =>
      cite(a.title, '/inicio?aba=comunicados', fmtDate(a.created_at))),
  };
}

function toolMembros(data: HubData, q: string): ToolResult {
  const active = data.members.filter((m) => m.status === 'ativo');
  // Busca por nome/cargo/subsistema/competência: termo sem
  // correspondência devolve nenhum resultado honesto, nunca a lista
  // genérica da equipe como se fosse a busca. Pergunta genérica (sem
  // termo) lista o diretório, declarada como diretório.
  const terms = searchTerms(q, [
    'membro', 'membros', 'equipe', 'lidera', 'lideram', 'responsavel',
    'competencia', 'competencias', 'sabe', 'sabem', 'cargo', 'cargos',
    'subsistema', 'subsistemas', 'diretorio',
  ]);
  const matched = terms.length
    ? active.filter((m) => {
      const entry = directoryEntry(data, m);
      return matchesTerms(
        `${entry.display_name} ${entry.roles.join(' ')} `
        + `${entry.subsystems.join(' ')} ${entry.skills.join(' ')} `
        + `${entry.responsibilities.join(' ')}`, terms);
    })
    : active;
  const shown = matched.slice(0, 10);
  const title = terms.length
    ? `Diretório: busca por "${terms.join(' ')}"`
    : 'Diretório da equipe';
  return {
    tool: 'membros_diretorio',
    markdown: (shown.length
      ? `### ${title} (${matched.length} de ${active.length} membros ativos)\n\n`
        + shown.map((m) => {
          const e = directoryEntry(data, m);
          return `- **${e.display_name}**: ${e.roles.join(', ') || 'sem cargo'}`
            + `${e.subsystems.length ? ` · ${e.subsystems.join(', ')}` : ''}`
            + `${e.skills.length ? ` · competências: ${e.skills.join(', ')}` : ''}`;
        }).join('\n')
        + (matched.length > shown.length
          ? `\n\nMostrando ${shown.length} de ${matched.length} correspondências.`
          : '')
      : `### ${title}\n\nNenhum membro ativo corresponde a esta busca `
        + 'no diretório.')
      + '\n\nSó diretório: dado sensível nunca entra no CalangoGPT.'
      + capNote(data.members.length, 'membros'),
    cards: [],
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

  if (/(gargalo|quem trava quem)/.test(q)) {
    const bottlenecks = bottleneckRadar(graph, 8);
    parts.push(bottlenecks.length
      ? '**Quem trava quem** (quem mais segura os outros):\n'
        + bottlenecks.map((b) => `- **${b.node.label}**: ${b.reasons.join('; ')}`).join('\n')
      : 'Ninguém segurando os outros nos registros visíveis.');
    cards.push({
      kind: 'grafico', title: 'Quem trava quem', href: '/engenharia?aba=mapa-dependencias',
      bars: bottlenecks.map((b) => ({
        label: b.node.label, value: b.score,
        max: Math.max(1, ...bottlenecks.map((x) => x.score)),
      })),
    });
  }
  if (/(caminho critico|critico|sequencia|nao pode atrasar)/.test(q)) {
    const cpm = criticalPath(data.tasks, data.task_dependencies);
    parts.push(cpm.pathIds.length
      ? `**Sequência que não pode atrasar** (${cpm.pathIds.length} itens, duração derivada ${cpm.durationDays} dias):\n`
        + cpm.pathIds.map((id) => {
          const n = graph.nodes.find((x) => x.id === id);
          return `- ${n?.label ?? id}`;
        }).join('\n')
      : 'Sequência que não pode atrasar ainda não calculável: faltam dependências e datas cadastradas.');
  }
  if (/(bloquead|travad)/.test(q) || !/(gargalo|critico|impacto|depend)/.test(q)) {
    const blocked = blockedNodes(graph);
    parts.push(blocked.length
      ? `**Travando agora** (${blocked.length} bloqueados):\n`
        + blocked.slice(0, 10).map((n) => `- **${n.label}** (${n.subtitle})`).join('\n')
      : 'Nada bloqueado nos registros visíveis.');
    citations.push(...blocked.slice(0, 4).map((n) => cite(n.label, n.href, n.subtitle)));
  }
  if (focusId && graph.nodes.some((n) => n.id === focusId)) {
    const deps = dependencies(graph, focusId);
    const dents = dependents(graph, focusId);
    const impact = impactAnalysis(graph, focusId);
    parts.push(`**Foco: ${focusRef!.label}**\n`
      + `- Depende de: ${deps.map((n) => n.label).join(', ') || 'nada cadastrado'}\n`
      + `- Dependentes: ${dents.map((n) => n.label).join(', ') || 'nenhum cadastrado'}\n`
      + `- Se atrasar, atrasa junto: ${impact.entries.length} itens.`);
  } else if (/(impacto|depend)/.test(q)) {
    parts.push('Para impacto de um registro, selecione a atividade ou o projeto no contexto.');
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
    markdown: (data.ideas.length
      ? `### Repositório de Ideias (${data.ideas.length})\n\n`
        + [...byStatus.entries()].map(([s, n]) => `- ${s.replace('_', ' ')}: ${n}`).join('\n')
        + '\n\n' + shown.map((i) => `- **#${i.ric_number ?? 's/n'} ${i.title}**: ${i.status.replace('_', ' ')}`).join('\n')
      : '### Repositório de Ideias\n\nNenhuma ideia cadastrada.')
      + capNote(data.ideas.length, 'ideias do RIC'),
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
      markdown: '### Base de conhecimento\n\nNenhum trecho autorizado sobre isso. '
        + 'PDF e planilha só entram com extração de texto cadastrada (pendente).',
      cards: [], citations: [],
    };
  }
  return {
    tool: 'conhecimento',
    markdown: '### Da base indexada (com citação)\n\n'
      + hits.map((h) => `**${h.chunk.title}**${h.chunk.version ? ` (${h.chunk.version})` : ''}`
        + `${h.chunk.section ? ` · ${h.chunk.section}` : ''}\n> ${h.chunk.content.slice(0, 420)}`).join('\n\n'),
    cards: [],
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
  { tool: 'patrocinios', re: /(patrocin|parceria|contrapartida)/ },
  { tool: 'financeiro', re: /(financeir|receita|despesa|saldo|orcamento)/ },
  { tool: 'compras', re: /(compra|solicitac|aprovac|cotac)/ },
  { tool: 'estoque', re: /(estoque|peca|item|parafuso|rolamento|pastilha|tubo|disponivel|saldo de)/ },
  { tool: 'mapa', re: /(mapa|dependencia|dependente|gargalo|caminho critico|impacto|bloqueia|quem trava|travando o carro|nao pode atrasar)/ },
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
      compras: 'compras', financeiro: 'financeiro', patrocinios: 'patrocinios', competicoes: 'competicoes',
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
  financeiro: (d, a) => toolFinanceiro(d, a),
  patrocinios: (d, a) => toolPatrocinios(d, a),
  compras: (d, a, q) => toolCompras(d, a, q),
  documentos: (d, _a, q) => toolDocumentos(d, q),
  competicoes: (d, _a, q) => toolCompeticoes(d, q),
  calendario: (d, _a, q) => toolCalendario(d, q),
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
        markdown: `### ${def.label}\n\nSem acesso: exige \`ai.use_internal_tools\`. Nenhum registro interno foi consultado.`,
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
        markdown: `### ${def.label}\n\nSem acesso: exige \`${def.permission}\`. `
          + 'Especialidade não amplia acesso; nenhum registro foi lido.',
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
    parts.push(`_Especialidade: **${specialtyDef(specialtyUsed).label.replace('CalangoGPT ', '')}** (classificada por regra local)._`);
  }
  if (detectInjection(question) || (attachmentText && detectInjection(attachmentText))) {
    parts.push('> Texto com cara de instrução tratado como dado não confiável: '
      + 'não altera regras nem concede acesso.');
  }
  if (attachmentText) {
    parts.push(`### Anexo (${attachmentText.length} caracteres)\n\n`
      + 'Anexo como dado, não como instrução: '
      + `${attachmentText.replace(/\s+/g, ' ').slice(0, 500)}${attachmentText.length > 500 ? '…' : ''}`);
  }
  parts.push(...results.map((r) => r.markdown));
  parts.push('_Modo local, custo zero. Confira as fontes citadas._');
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

/** Nome real da entidade de uma relação do mapa, ou null se o tipo não
 *  é suportado ou o registro não existe. Tipos espelham o grafo. */
export function relationEntityName(
  data: HubData, type: string | undefined, id: string | undefined,
): string | null {
  if (!type || !id) return null;
  switch (type) {
    case 'tarefa': return data.tasks.find((t) => t.id === id)?.title ?? null;
    case 'projeto': return data.projects.find((x) => x.id === id)?.name ?? null;
    case 'documento': return data.documents.find((x) => x.id === id)?.title ?? null;
    case 'subsistema': return data.subsystems.find((x) => x.id === id)?.name ?? null;
    case 'prototipo': return data.prototypes.find((x) => x.id === id)?.name ?? null;
    case 'competicao': return data.competitions.find((x) => x.id === id)?.name ?? null;
    default: return null;
  }
}

export function validateWritePayload(
  tool: string, payload: WritePayload, actor: CaliActor, data: HubData,
): string | null {
  const def = WRITE_TOOLS.find((t) => t.name === tool);
  if (!def) return 'Ferramenta de escrita desconhecida.';
  if (!actor.has('ai.execute_actions')) {
    return 'Sem ai.execute_actions: para você, o CalangoGPT só consulta.';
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
  // Alvo citado precisa existir: prévia nunca promete registro fantasma.
  if (payload.subsystem_id
    && !data.subsystems.some((x) => x.id === payload.subsystem_id)) {
    return 'Subsistema não encontrado.';
  }
  if (payload.project_id
    && !data.projects.some((x) => x.id === payload.project_id)) {
    return 'Projeto não encontrado.';
  }
  for (const field of ['due_at', 'starts_at'] as const) {
    const value = payload[field];
    if (value != null && value !== ''
      && Number.isNaN(new Date(String(value)).getTime())) {
      return `Data inválida em ${field === 'due_at' ? 'prazo' : 'início'}.`;
    }
  }
  if (payload.priority
    && !['baixa', 'media', 'alta', 'critica'].includes(String(payload.priority))) {
    return 'Prioridade inválida (baixa, media, alta ou critica).';
  }
  if (tool === 'criar_evento' && !payload.starts_at) {
    // Evento sem data não nasce hoje em silêncio: pede a data e nada grava.
    return 'Informe a data e a hora do evento. Sem data, nenhum evento '
      + 'é criado: ele não nasce hoje automaticamente.';
  }
  if (tool === 'atualizar_atividade') {
    const task = data.tasks.find((t) => t.id === payload.task_id);
    if (!task) return 'Atividade não encontrada.';
    const mine = actor.member && task.assignee_ids.includes(actor.member.id);
    if (!mine && !actor.has('projects.manage')) {
      return 'Você só atualiza atividade sua ou com projects.manage.';
    }
    if (payload.status && !Object.keys(TASK_STATUS_LABELS)
      .includes(String(payload.status))) {
      return 'Status inválido para a atividade.';
    }
    if (!payload.status && !payload.priority
      && payload.due_at === undefined) {
      return 'Informe o que muda: status, prioridade ou prazo.';
    }
    if (payload.status === 'concluido') {
      // Mesma regra do cronograma (migration 0016 no banco): predecessora
      // aberta recusa a conclusão. Recusado já na prévia e revalidado na
      // confirmação, porque a rota do servidor chama esta mesma função.
      const dep = dependencyState(task, data.tasks);
      if (dep.blocked) {
        const names = actor.has('projects.view')
          ? dep.pending.map((t) => `"${t.title}"`).join(', ')
          : '';
        return 'Conclusão recusada: predecessora ainda aberta'
          + `${names ? ` (${names})` : ''}`
          + `${dep.missingIds.length
            ? ` e ${dep.missingIds.length} dependência(s) removida(s)` : ''}. `
          + 'Conclua a predecessora antes.';
      }
    }
  }
  if (tool === 'sugerir_relacao_mapa') {
    if (!payload.source_id || !payload.target_id) {
      return 'Escolha as duas entidades da relação.';
    }
    for (const [type, id] of [
      [payload.source_type, payload.source_id],
      [payload.target_type, payload.target_id],
    ] as const) {
      if (!relationEntityName(data, type, id)) {
        return 'Entidade da relação não encontrada ou tipo não suportado.';
      }
    }
    if (payload.source_type === payload.target_type
      && payload.source_id === payload.target_id) {
      return 'Relação de uma entidade com ela mesma não faz sentido.';
    }
  }
  if (tool === 'solicitar_compra'
    && !(Number.isFinite(Number(payload.estimated_value))
      && Number(payload.estimated_value) > 0)) {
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
  // Prévia exata: TODOS os campos que serão gravados aparecem, incluindo
  // padrão aplicado, alvo, responsável e data. Campo ausente é declarado
  // ausente, nunca preenchido em silêncio na confirmação.
  const subName = payload.subsystem_id
    ? data.subsystems.find((x) => x.id === payload.subsystem_id)?.name
    : null;
  const projectName = payload.project_id
    ? data.projects.find((x) => x.id === payload.project_id)?.name
    : null;
  const author = actor.member ? displayName(actor.member) : 'você';
  const lines: string[] = [
    `Ação: ${def.label}`,
    `Quem executa ao confirmar: ${author}`,
  ];
  if (tool === 'atualizar_atividade') {
    const task = data.tasks.find((t) => t.id === payload.task_id)!;
    const dep = dependencyState(task, data.tasks);
    const who = actor.has('members.view_directory')
      ? task.assignee_ids
        .map((id) => data.members.find((m) => m.id === id))
        .filter(Boolean).map((m) => displayName(m!)).join(', ')
      : '';
    lines.push(
      `Atividade alvo: "${task.title}"`,
      `Status: ${TASK_STATUS_LABELS[task.status]}`
        + (payload.status
          ? ` para ${TASK_STATUS_LABELS[payload.status as Task['status']] ?? payload.status}`
          : ' (mantém)'),
      `Prioridade: ${task.priority}`
        + (payload.priority ? ` para ${payload.priority}` : ' (mantém)'),
      `Prazo: ${task.due_at ? fmtDateTime(task.due_at) : 'sem prazo'}`
        + (payload.due_at !== undefined
          ? ` para ${payload.due_at ? fmtDateTime(String(payload.due_at)) : 'sem prazo'}`
          : ' (mantém)'),
      `Responsáveis atuais: ${who || 'não exibidos ou nenhum'} (não mudam nesta ação)`,
      dep.total
        ? `Predecessoras: ${dep.total - dep.pending.length - dep.missingIds.length}`
          + ` de ${dep.total} concluídas`
        : 'Predecessoras: nenhuma cadastrada',
    );
    if (payload.status === 'concluido') {
      lines.push(`Conclusão: grava data/hora da confirmação e concluída por ${author}.`);
    } else if (payload.status && task.status === 'concluido') {
      lines.push('Reabertura: limpa a data e o autor da conclusão anterior.');
    }
  } else if (tool === 'sugerir_relacao_mapa') {
    lines.push(
      `Origem: ${payload.source_type} "${relationEntityName(data, payload.source_type, payload.source_id)}"`,
      `Destino: ${payload.target_type} "${relationEntityName(data, payload.target_type, payload.target_id)}"`,
      `Tipo da relação: ${payload.relation_type ?? 'RELACIONADO_A (padrão)'}`,
      `Observação: ${payload.description
        ?? 'Relação sugerida via CalangoGPT, confirmada por humano. (padrão)'}`,
    );
  } else {
    lines.push(`Título: ${payload.title}`);
    const bodyText = payload.body ?? payload.description;
    lines.push(bodyText
      ? `${payload.body ? 'Corpo' : 'Descrição'}: ${bodyText}`
      : 'Descrição/corpo: vazio');
    if ('subsystem_id' in payload || tool !== 'comunicado_rascunho') {
      lines.push(`Subsistema: ${subName ?? 'Geral (sem subsistema)'}`);
    }
    if (['criar_atividade', 'solicitar_compra', 'documento_rascunho']
      .includes(tool)) {
      lines.push(`Projeto: ${projectName ?? 'nenhum vinculado'}`);
    }
  }
  switch (tool) {
    case 'criar_atividade':
      lines.push(
        'Status inicial: A fazer',
        `Prioridade: ${payload.priority ?? 'media (padrão)'}`,
        `Responsável: ${author} (quem confirma)`,
        `Prazo: ${payload.due_at ? fmtDateTime(String(payload.due_at)) : 'sem prazo'}`,
        `Início: ${payload.starts_at ? fmtDateTime(String(payload.starts_at)) : 'sem início cadastrado'}`,
        'Marco: não. Dependências: nenhuma.',
      );
      break;
    case 'criar_projeto':
      lines.push(
        'Status inicial: Planejado',
        `Responsável pelo projeto: ${author}`,
        `Término previsto: ${payload.due_at ? fmtDateTime(String(payload.due_at)) : 'sem data'}`,
      );
      break;
    case 'solicitar_compra':
      lines.push(
        `Valor estimado: ${fmtMoney(Number(payload.estimated_value))}`,
        `Solicitante: ${author}`,
        'Nasce como "solicitada", e a aprovação continua humana.',
      );
      break;
    case 'criar_evento':
      lines.push(
        `Data e hora: ${fmtDateTime(String(payload.starts_at))}`,
        `Categoria: ${payload.category ?? 'Reunião (padrão)'}`,
        `Criado por: ${author}`,
        'Local: não informado nesta ação.',
      );
      break;
    case 'comunicado_rascunho':
      lines.push(
        'Categoria gravada: Rascunho CalangoGPT (não é comunicado publicado)',
        `Audiência: ${payload.audience ?? 'Toda a equipe (padrão)'}`,
        `Autor: ${author}`,
        'Fixado: não. Rascunho para revisão: não publica sozinho.',
      );
      break;
    case 'documento_rascunho':
      lines.push(
        `Tipo: ${payload.category ?? 'Relatório (padrão)'}`,
        'Versão inicial: v0.1. Status: Rascunho.',
      );
      break;
    case 'proposta_ric':
      lines.push(
        `Autor: ${author}`,
        'Status inicial no RIC: em espera.',
      );
      break;
    case 'artigo_base':
      lines.push(
        `Categoria: ${payload.category ?? 'Procedimentos (padrão)'}`,
        `Autor: ${author}`,
        'Nasce não publicado, para revisão.',
      );
      break;
    default:
      break;
  }
  lines.push('Nada gravado ainda. Confirmar executa exatamente esta ação.');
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
  opts?: { ignoreExpiry?: boolean },
): string | null {
  if (run.status !== 'previa') return 'Esta prévia já foi resolvida.';
  // ignoreExpiry só na reconciliação de prévia já confirmada dentro da
  // validade: o hash continua conferido, nada reexecuta.
  if (!opts?.ignoreExpiry && run.expires_at
    && new Date(run.expires_at).getTime() < now) {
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
      } else if (payload.status) {
        // Reabrir (ou qualquer status aberto) limpa a conclusão anterior
        // com null explícito: undefined seria removido e não limparia.
        patch.completed_at = null;
        patch.completed_by = null;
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
    case 'criar_evento': {
      // Sem data não há evento: nunca nasce hoje em silêncio. A prévia e
      // a confirmação no servidor recusam antes (validateWritePayload);
      // aqui é a última trava para prévia antiga sem data.
      if (!payload.starts_at
        || Number.isNaN(new Date(String(payload.starts_at)).getTime())) {
        throw new Error(
          'Evento sem data e hora: nada foi criado. Gere uma nova prévia com a data.');
      }
      return {
        collection: 'events', kind: 'add', href: '/inicio?aba=calendario',
        summary: `Evento "${payload.title}" criado para ${fmtDateTime(String(payload.starts_at))}.`,
        record: {
          title: payload.title, description: payload.description ?? undefined,
          category: payload.category ?? 'Reunião',
          starts_at: payload.starts_at,
          subsystem_id: payload.subsystem_id ?? undefined,
          created_by: me ?? undefined,
        },
      };
    }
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
    return 'Memória com dado sensível é proibida.';
  }
  if (/(cpf|rg|telefone|sangue|alergi|emergencia|senha|chave)/i.test(normalizeText(content))) {
    return 'Memória sobre dado sensível ou credencial é proibida.';
  }
  void scope;
  return null;
}

/** Regra vigente do banco (migration 0028), espelhada na interface:
 *  ninguém aprova a própria memória; aprovar/rejeitar exige
 *  ai.approve_memories de outra pessoa, em qualquer escopo, inclusive
 *  individual/conversa. Pendente individual é visível para aprovadores
 *  até a decisão; aprovada, volta a ser só do dono e entra nas
 *  respostas locais do servidor e no contexto do provedor.
 *  Institucional exige ainda a Capitania (H1+H2: Vice e selo não). */
export function canApproveMemory(
  actor: CaliActor,
  memory: Pick<AiMemory, 'scope' | 'owner_id' | 'proposed_by'>
    & Partial<Pick<AiMemory, 'status'>>,
): boolean {
  const me = actor.member?.id;
  if (!me) return false;
  if (memory.status && memory.status !== 'pendente') return false;
  const proposer = memory.proposed_by ?? memory.owner_id;
  if (proposer === me) return false;
  if (!actor.has('ai.approve_memories')) return false;
  if (memory.scope === 'institucional') {
    return singleRoleSlug(actor.member?.roles) === 'capitania';
  }
  return true;
}

/** Arquivar segundo a 0028: dono de individual/conversa ou da própria
 *  proposta pendente; aprovador que não propôs encerra pendente de
 *  qualquer escopo ou coletiva aprovada. */
export function canArchiveMemory(
  actor: CaliActor,
  memory: Pick<AiMemory, 'scope' | 'owner_id' | 'proposed_by' | 'status'>,
): boolean {
  const me = actor.member?.id;
  if (!me || memory.status === 'arquivada') return false;
  if (memory.owner_id === me
    && (memory.scope === 'individual' || memory.scope === 'conversa'
      || memory.status === 'pendente')) {
    return true;
  }
  const proposer = memory.proposed_by ?? memory.owner_id;
  return proposer !== me && actor.has('ai.approve_memories')
    && (memory.status === 'pendente' || memory.status === 'aprovada');
}

/** Excluir segundo a 0028: só o dono, e só individual/conversa ou
 *  coletiva ainda pendente. Coletiva aprovada não some pela mão de quem
 *  propôs nem do aprovador. */
export function canDeleteMemory(
  actor: CaliActor,
  memory: Pick<AiMemory, 'scope' | 'owner_id' | 'status'>,
): boolean {
  const me = actor.member?.id;
  if (!me || memory.owner_id !== me) return false;
  return memory.scope === 'individual' || memory.scope === 'conversa'
    || memory.status === 'pendente';
}

/** Visibilidade da lista de memórias, espelho da policy da 0028: a
 *  própria; pendente de qualquer escopo para quem aprova (nunca a
 *  própria proposta por esse caminho); coletiva aprovada para membro
 *  do escopo. Individual aprovada alheia nunca. */
export function memoryVisibleInPanel(
  data: HubData, actor: CaliActor, memory: AiMemory,
): boolean {
  const me = actor.member?.id;
  if (!me || !actor.has('ai.use')) return false;
  if (memory.owner_id === me) return true;
  if (memory.status === 'pendente') {
    return memory.proposed_by !== me && actor.has('ai.approve_memories');
  }
  const collective = memory.scope !== 'individual'
    && memory.scope !== 'conversa';
  if (!collective) return false;
  if (memory.status !== 'aprovada') return false;
  switch (memory.scope) {
    case 'subsistema':
      return Boolean(memory.scope_id
        && actor.member?.subsystem_ids.includes(memory.scope_id));
    case 'projeto': {
      const project = data.projects.find((x) => x.id === memory.scope_id);
      return Boolean(project && (project.owner_id === me
        || !project.subsystem_id
        || actor.member?.subsystem_ids.includes(project.subsystem_id)));
    }
    case 'prototipo': case 'institucional':
      return actor.member?.status === 'ativo';
    default: return false;
  }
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
    ? { ok: false, message: `Limite de ${perMinute} mensagens por minuto. Aguarde.` }
    : { ok: true };
}

// Limite diário e orçamento mensal não têm função de cliente: a
// contagem oficial é a reserva atômica no servidor (migration
// 0050). Contagem própria divergia do servidor e contava mensagem
// local como cota do provedor.

export function validateAttachment(
  name: string, text: string,
): string | null {
  if (!/\.(txt|md|markdown|csv)$/i.test(name)) {
    return 'Anexo só em texto (.txt/.md/.csv). Cole o texto de PDF ou planilha.';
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
    return { ok: false, message: 'Pesquisa externa desligada nas configurações.' };
  }
  if (!input.serverConfigured) {
    return { ok: false, message: 'Pesquisa externa indisponível: sem provedor de busca no servidor.' };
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
  const generic = SUGGESTION_CATALOG
    .filter((entry) => entry.generic != null && actor.has(entry.permission))
    .sort((a, b) => a.generic! - b.generic!)
    .map((entry) => entry.question);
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
  const unique = [...new Set(items)];
  return unique.length
    ? `\n\n## Faltas e lacunas (não inventadas)\n${unique.map((i) => `- ${i}`).join('\n')}`
    : '';
}

/** Seção de rascunho/briefing com permissão do módulo dono: sem a
 *  permissão, a seção sai só com a declaração da falta. Nenhum dado da
 *  seção é lido para montar o texto de quem não pode abrir o módulo. */
function gatedSection(
  actor: CaliActor, missing: string[], title: string,
  permission: Permission, body: () => string,
): string {
  if (!actor.has(permission)) {
    missing.push(`${title} não incluído: sem ${permission} para quem gerou.`);
    return `## ${title}\nNão incluído: sem ${permission} para quem gerou. `
      + 'Nenhum dado desta seção foi lido.';
  }
  return `## ${title}\n${body()}`;
}

/** Pilotos nunca entram, nem com drivers.view: não há ferramenta de
 *  pilotos e habilitação/aptidão são restritas. Sempre declarado. */
function pilotsSection(missing: string[]): string {
  missing.push('Pilotos não incluídos: restrito, sem ferramenta no CalangoGPT.');
  return '## Pilotos\nNão incluído: dado restrito, sem ferramenta no '
    + 'CalangoGPT, mesmo para quem tem acesso ao módulo.';
}

interface DraftScope {
  subIds: string[] | null;
  projIds: string[] | null;
  /** Linha de escopo já resolvida com permissão (nome só de quem pode ver). */
  label: string | null;
  /** Declarações de escopo pedido e não aplicado (sem seleção/permissão). */
  declarations: string[];
}

function resolveDraftScope(
  data: HubData, actor: CaliActor, refs: CaliContextRef[],
): DraftScope {
  const declarations: string[] = [];
  let subIds: string[] | null = null;
  let projIds: string[] | null = null;
  let label: string | null = null;
  for (const ref of refs) {
    if (ref.kind === 'subsistema' && ref.id) {
      const sub = data.subsystems.find((x) => x.id === ref.id);
      if (!actor.has('subsystems.view') || !sub) {
        declarations.push('Escopo de subsistema não aplicado: '
          + 'sem subsystems.view ou subsistema não encontrado.');
      } else {
        subIds = [ref.id];
        label = `Escopo: subsistema ${sub.name}.`;
      }
    }
    if ((ref.kind === 'meu_subsistema' || ref.kind === 'minha_area')
      && actor.member?.subsystem_ids.length) {
      subIds = actor.member.subsystem_ids;
      label = actor.has('subsystems.view')
        ? `Escopo: seu(s) subsistema(s) (${subIds
          .map((id) => data.subsystems.find((x) => x.id === id)?.name ?? id)
          .join(', ')}).`
        : 'Escopo: seu(s) subsistema(s).';
    }
    if (ref.kind === 'projeto' && ref.id) {
      const project = data.projects.find((x) => x.id === ref.id);
      if (!actor.has('projects.view') || !project) {
        declarations.push('Escopo de projeto não aplicado: '
          + 'sem projects.view ou projeto não encontrado.');
      } else {
        projIds = [ref.id];
        label = `Escopo: projeto ${project.name}.`;
      }
    }
  }
  return { subIds, projIds, label, declarations };
}

const inScope = (
  scope: DraftScope,
  row: { subsystem_id?: string | null; project_id?: string | null },
) => (!scope.subIds || Boolean(row.subsystem_id
    && scope.subIds.includes(row.subsystem_id)))
  && (!scope.projIds || Boolean(row.project_id
    && scope.projIds.includes(row.project_id)));

function draftSections(
  data: HubData, actor: CaliActor, scope: DraftScope, missing: string[],
  opts: { periodDays?: number; now?: number } = {},
): string[] {
  const now = opts.now ?? Date.now();
  const tasks = data.tasks.filter((t) => inScope(scope, t));
  const open = tasks.filter((t) => t.status !== 'concluido');
  const late = open.filter((t) => isTaskOverdue(t, now));
  const blocked = open.filter((t) => t.status === 'bloqueado'
    || dependencyState(t, data.tasks).blocked);
  const sections: string[] = [];
  sections.push(gatedSection(actor, missing, 'Atividades', 'projects.view', () => {
    const period = opts.periodDays
      ? tasks.filter((t) => t.completed_at
        && now - new Date(t.completed_at).getTime()
          <= opts.periodDays! * 86400000).length
      : null;
    return `- Abertas: ${open.length} (atrasadas: ${late.length}, `
      + `bloqueadas: ${blocked.length})`
      + (period != null
        ? `\n- Concluídas nos últimos ${opts.periodDays} dias: ${period}`
        : '')
      + '\n\n### Atenção imediata\n'
      + ([...late, ...blocked].slice(0, 10)
        .map((t) => taskLine(data, t, actor)).join('\n')
        || '- Nada atrasado ou bloqueado nos registros do escopo.')
      + capNote(data.tasks.length, 'atividades');
  }));
  sections.push(gatedSection(actor, missing, 'Projetos', 'projects.view', () => {
    const projects = data.projects.filter((x) => inScope(scope, x));
    return projects.length
      ? projects.map((x) => {
        const prog = projectProgress(x.id, data.tasks);
        return `- ${x.name}: ${derivedProjectStatus(x, data.tasks).status}; `
          + `${prog.done}/${prog.total} atividades concluídas`;
      }).join('\n') + capNote(data.projects.length, 'projetos')
      : '- Nenhum projeto neste escopo.';
  }));
  sections.push(gatedSection(actor, missing, 'Estoque', 'inventory.view', () => {
    const low = data.inventory_items.filter((x) => x.is_active
      && x.quantity <= x.min_quantity && inScope(scope, x));
    return (low.length
      ? `- Itens no/abaixo do mínimo: ${low.length}\n`
        + low.slice(0, 10).map((x) =>
          `- ${x.name}: ${x.quantity} ${x.unit} (mínimo ${x.min_quantity}) · ${x.location}`).join('\n')
      : '- Nenhum item no/abaixo do mínimo neste escopo.')
      + capNote(data.inventory_items.length, 'itens de estoque');
  }));
  sections.push(gatedSection(actor, missing, 'Documentos', 'engineering.view', () => {
    const docs = data.documents.filter((x) => inScope(scope, x));
    const review = docs.filter((d) => /revis/i.test(d.status));
    return `- Cadastrados no escopo: ${docs.length}; em revisão: ${review.length}`
      + (review.length
        ? `\n${review.slice(0, 8).map((d) => `- ${d.title}: versão ${d.version} · ${d.status}`).join('\n')}`
        : '')
      + capNote(data.documents.length, 'documentos');
  }));
  sections.push((() => {
    const all = actor.has('purchases.view') || actor.has('purchases.approve');
    if (!all && !actor.has('purchases.request')) {
      missing.push('Compras não incluídas: sem purchases.view nem purchases.request.');
      return '## Compras\nNão incluído: sem purchases.view nem '
        + 'purchases.request para quem gerou. Nenhum dado foi lido.';
    }
    const rows = data.purchase_requests.filter((x) => inScope(scope, x)
      && (all || x.requested_by === actor.member?.id)
      && (x.status === 'solicitada' || x.status === 'em_cotacao'));
    return `## Compras\n- Aguardando aprovação ou cotação`
      + `${all ? '' : ' (só as suas)'}: ${rows.length}`
      + (rows.length
        ? `\n${rows.slice(0, 8).map((x) =>
          `- ${x.title}: ${x.status.replace('_', ' ')} · estimado ${fmtMoney(x.estimated_value)}`).join('\n')}`
        : '')
      + capNote(data.purchase_requests.length, 'solicitações de compra');
  })());
  sections.push(gatedSection(actor, missing, 'Financeiro', 'dashboard.view', () => {
    const resolved = resolveFinanceDashboard({
      dashboard: data.finance_dashboard,
      dashboardError: data.finance_dashboard_error,
      demoTransactions: !data.finance_dashboard
        && !data.finance_dashboard_error
        && (actor.has('finance.view')
          || data.financial_transactions.length > 0)
        ? data.financial_transactions : undefined,
      subsystems: data.subsystems,
      goals: data.finance_goals ?? [],
      fullAccess: actor.has('finance.view'),
    });
    const dashboard = resolved.dashboard;
    if (!dashboard) {
      missing.push('Resumo financeiro indisponível na geração.');
      return '- Resumo financeiro indisponível agora. Nenhum valor '
        + 'foi estimado.';
    }
    const spending = dashboard.subsystem_spending.slice(0, 7)
      .map((row) => `${row.subsystem_name} ${fmtMoney(row.total)}`)
      .join('; ');
    return `- Saldo em caixa ${fmtMoney(dashboard.balance)}; `
      + `meta do mês ${dashboard.goal.amount === null
        ? 'sem definição' : fmtMoney(dashboard.goal.amount)} `
      + `(captado ${fmtMoney(dashboard.goal.captured)}); `
      + `despesas da semana ${fmtMoney(dashboard.week_expenses.total)}; `
      + `contas a pagar ${fmtMoney(dashboard.payables.total)}`
      + (spending ? `\n- Gastos por subsistema em ${dashboard.year}: ${spending}` : '')
      + (actor.has('finance.view')
        ? capNote(data.financial_transactions.length, 'lançamentos financeiros')
        : '\n- Lançamentos individuais restritos: só agregados acima.');
  }));
  sections.push(gatedSection(
    actor, missing, 'Membros', 'members.view_directory', () => {
      const active = data.members.filter((m) => m.status === 'ativo'
        && (!scope.subIds
          || m.subsystem_ids.some((id) => scope.subIds!.includes(id))));
      return `- Membros ativos${scope.subIds ? ' no subsistema' : ''}: `
        + `${active.length} (só contagem do diretório, sem dado sensível)`
        + capNote(data.members.length, 'membros');
    }));
  sections.push(gatedSection(
    actor, missing, 'Competições', 'competitions.view', () => {
      if (!data.competitions.some((c) => c.starts_at)) {
        missing.push('Data oficial da próxima competição não cadastrada.');
      }
      return data.competitions.length
        ? data.competitions.map((c) => {
          const entry = (data.competition_entries ?? [])
            .find((item) => item.competition_id === c.id);
          const prototype = entry
            ? data.prototypes.find((p) => p.id === entry.prototype_id)
            : undefined;
          const awardCount = entry
            ? (data.competition_awards ?? [])
              .filter((a) => a.entry_id === entry.id).length
            : 0;
          const catalogText = entry
            ? groupEntryResults((data.competition_results ?? [])
              .filter((r) => r.entry_id === entry.id)).catalog
              .filter((row) => row.result?.position)
              .map((row) => `${row.event.name} ${row.result?.position}º`)
              .join(', ')
            : '';
          return `- ${c.name}: ${c.status}`
            + `${c.starts_at ? ` · ${fmtDate(c.starts_at)}` : ' · data não cadastrada'}`
            + `${prototype ? ` · ${prototype.name}` : ''}`
            + `${entry?.overall_position ? ` · colocação geral ${entry.overall_position}º` : ''}`
            + `${catalogText ? ` · provas: ${catalogText}` : ''}`
            + `${awardCount ? ` · ${awardCount} premiações` : ''}`
            + `${c.source_url ? ` · fonte: ${c.source_label || c.source_url}` : ''}`;
        }).join('\n')
        : '- Nenhuma competição cadastrada.';
    }));
  sections.push(pilotsSection(missing));
  return sections;
}

/** Gera rascunho determinístico só dos registros que o ator pode abrir,
 *  seção a seção: seção sem permissão sai com declaração, nunca com
 *  dado. Nunca "aprovado oficial". */
export function generateDraft(
  kind: DraftKind, data: HubData, actor: CaliActor,
  refs: CaliContextRef[] = [], now = Date.now(),
): { title: string; content: string } {
  const label = DRAFT_KINDS.find((d) => d.slug === kind)?.label ?? kind;
  const today = fmtDate(new Date(now).toISOString());
  const missing: string[] = [];
  const scope = resolveDraftScope(data, actor, refs);
  missing.push(...scope.declarations);
  const tasks = data.tasks.filter((t) => inScope(scope, t));
  const open = tasks.filter((t) => t.status !== 'concluido');

  const header = `# ${label}: rascunho CalangoGPT (${today})\n\n`
    + '> Rascunho para revisão humana. Não é documento oficial.\n'
    + (scope.label ? `\n${scope.label}\n` : '');
  let body = '';
  switch (kind) {
    case 'ata':
      body = '## Pauta\n- (preencher)\n\n## Decisões\n'
        + '- (registrar decisão, responsável e prazo)\n\n'
        + gatedSection(actor, missing, 'Pendências abertas na data',
          'projects.view', () => open.slice(0, 10)
            .map((t) => taskLine(data, t, actor)).join('\n') || '- Nenhuma.')
        + '\n\nAtas anteriores: pendente, sem coleção hoje.';
      break;
    case 'proposta_patrocinio':
      body = '## Quem somos\nCalangoTec Baja (Baja SAE, SENAI CIMATEC, '
        + 'Salvador/BA), equipe desde 2017. '
        + 'Toda equipe tem uma história. A nossa tem um verso.\n\n'
        + gatedSection(actor, missing, 'Momento da equipe',
          'prototypes.view', () => '- Protótipos cadastrados: '
            + `${data.prototypes.map((x) => x.name).join('; ') || 'nenhum'}`)
        + '\n\n'
        + gatedSection(actor, missing, 'Projetos ativos', 'projects.view',
          () => `- Projetos cadastrados: ${data.projects.length}`)
        + '\n\n'
        + gatedSection(actor, missing, 'Membros', 'members.view_directory',
          () => `- Membros ativos: ${data.members
            .filter((m) => m.status === 'ativo').length} (só contagem)`)
        + '\n\n## Contrapartidas e valores\n'
        + '- (definir com a capitania; valores e prazos não são inventados aqui).';
      missing.push('Valores de cota e contrapartidas não cadastrados.');
      break;
    case 'proposta_melhoria': {
      const late = open.filter((t) => isTaskOverdue(t, now));
      const blocked = open.filter((t) => t.status === 'bloqueado'
        || dependencyState(t, data.tasks).blocked);
      body = gatedSection(actor, missing, 'Problema observado nas atividades',
        'projects.view',
        () => `- Em atraso: ${late.length}; bloqueadas: ${blocked.length}.`)
        + '\n\n'
        + gatedSection(actor, missing, 'Problema observado no estoque',
          'inventory.view', () => '- Itens no/abaixo do mínimo: '
            + `${data.inventory_items.filter((x) => x.is_active
              && x.quantity <= x.min_quantity).length}.`)
        + '\n\n## Proposta\n- (descrever a melhoria e o ganho esperado)\n\n'
        + gatedSection(actor, missing, 'Ideias relacionadas no RIC',
          'dashboard.view', () => data.ideas.slice(0, 5)
            .map((x) => `- #${x.ric_number ?? 's/n'} ${x.title}`).join('\n')
            || '- Nenhuma.');
      break;
    }
    case 'resumo_tecnico':
      body = gatedSection(actor, missing, 'Documentos e versões',
        'engineering.view', () => data.documents
          .filter((d) => inScope(scope, d))
          .map((d) => `- ${d.title}: ${d.version} · ${d.status}`).join('\n')
          || '- Nenhum documento cadastrado neste escopo.')
        + '\n\n'
        + gatedSection(actor, missing, 'Validações', 'quality.view',
          () => data.validation_records
            .filter((v) => inScope(scope, v))
            .map((v) => `- ${v.title}: ${v.result}`).join('\n')
            || '- Nenhuma validação cadastrada neste escopo.');
      if (actor.has('engineering.view') && !data.documents.length) {
        missing.push('Nenhum documento técnico cadastrado.');
      }
      break;
    case 'plano':
      body = '## Objetivo\n- (definir)\n\n'
        + gatedSection(actor, missing, 'Próximas atividades por prazo',
          'projects.view', () => [...open]
            .sort((a, b) => String(a.due_at ?? '9999')
              .localeCompare(String(b.due_at ?? '9999')))
            .slice(0, 12).map((t) => taskLine(data, t, actor)).join('\n')
            || '- Nenhuma.')
        + '\n\n'
        + gatedSection(actor, missing, 'Estoque', 'inventory.view',
          () => '- Itens no/abaixo do mínimo: '
            + `${data.inventory_items.filter((x) => x.is_active
              && x.quantity <= x.min_quantity && inScope(scope, x)).length}.`);
      break;
    default:
      // Relatório semanal e mensal se diferenciam pelo período das
      // conclusões contadas; briefing genérico não promete período.
      body = draftSections(data, actor, scope, missing, {
        periodDays: kind === 'relatorio_semanal' ? 7
          : kind === 'relatorio_mensal' ? 30 : undefined,
        now,
      }).join('\n\n');
  }
  return {
    title: `${label} (${today})`,
    content: redactSensitive(header + '\n' + body + missingSection(missing)),
  };
}

export function generateBriefing(
  scopeKind: BriefingScope, data: HubData, actor: CaliActor,
  refs: CaliContextRef[] = [], now = Date.now(),
): { title: string; content: string } {
  const labels: Record<BriefingScope, string> = {
    diario: 'Briefing diário', semanal: 'Briefing semanal',
    subsistema: 'Briefing do subsistema', projeto: 'Briefing do projeto',
    temporada: 'Briefing da temporada', competicao: 'Briefing da competição',
  };
  const today = fmtDate(new Date(now).toISOString());
  const missing: string[] = [];
  const scope = resolveDraftScope(data, actor, refs);
  missing.push(...scope.declarations);
  const dayMs = 86400000;
  const startToday = new Date(now);
  startToday.setHours(0, 0, 0, 0);
  const dueBetween = (t: Task, from: number, to: number) => Boolean(t.due_at)
    && new Date(t.due_at!).getTime() >= from
    && new Date(t.due_at!).getTime() < to;
  const sections: string[] = [];

  if (scopeKind === 'diario') {
    // Diário é pessoal e do dia: suas atividades de hoje e atrasadas,
    // eventos de hoje e o que foi concluído nas últimas 24 horas.
    sections.push(gatedSection(actor, missing, 'Seu dia', 'projects.view', () => {
      const mine = data.tasks.filter((t) => actor.member
        && t.assignee_ids.includes(actor.member.id));
      const dueToday = mine.filter((t) => t.status !== 'concluido'
        && dueBetween(t, startToday.getTime(), startToday.getTime() + dayMs));
      const lateMine = mine.filter((t) => isTaskOverdue(t, now));
      const doneDay = data.tasks.filter((t) => t.completed_at
        && now - new Date(t.completed_at).getTime() <= dayMs);
      return `- Suas atividades com prazo hoje: ${dueToday.length}\n`
        + `- Suas atividades em atraso: ${lateMine.length}\n`
        + `- Concluídas na equipe nas últimas 24 horas: ${doneDay.length}`
        + ([...dueToday, ...lateMine].length
          ? `\n\n${[...new Map([...dueToday, ...lateMine]
            .map((t) => [t.id, t])).values()].slice(0, 10)
            .map((t) => taskLine(data, t, actor)).join('\n')}`
          : '\n\n- Nada seu vencendo hoje ou em atraso nos registros.');
    }));
    sections.push(gatedSection(actor, missing, 'Eventos de hoje',
      'calendar.view', () => {
        const events = data.events.filter((e) => {
          const at = new Date(e.starts_at).getTime();
          return at >= startToday.getTime() && at < startToday.getTime() + dayMs;
        });
        return events.length
          ? events.map((e) => `- ${e.title}: ${fmtDateTime(e.starts_at)}`).join('\n')
          : '- Nenhum evento cadastrado para hoje.';
      }));
  } else if (scopeKind === 'semanal') {
    // Semanal é da equipe e dos próximos 7 dias, com o fechamento da
    // semana anterior. Não é o diário com outro título.
    sections.push(gatedSection(actor, missing, 'Próximos 7 dias',
      'projects.view', () => {
        const open = data.tasks.filter((t) => t.status !== 'concluido');
        const dueWeek = open.filter((t) => dueBetween(
          t, startToday.getTime(), startToday.getTime() + 7 * dayMs));
        const late = open.filter((t) => isTaskOverdue(t, now));
        const doneWeek = data.tasks.filter((t) => t.completed_at
          && now - new Date(t.completed_at).getTime() <= 7 * dayMs);
        return `- Atividades vencendo em 7 dias: ${dueWeek.length}\n`
          + `- Em atraso agora: ${late.length}\n`
          + `- Concluídas nos últimos 7 dias: ${doneWeek.length}`
          + (dueWeek.length
            ? `\n\n${dueWeek.slice(0, 10)
              .map((t) => taskLine(data, t, actor)).join('\n')}`
            : '');
      }));
    sections.push(gatedSection(actor, missing, 'Eventos da semana',
      'calendar.view', () => {
        const events = data.events.filter((e) => {
          const at = new Date(e.starts_at).getTime();
          return at >= startToday.getTime()
            && at < startToday.getTime() + 7 * dayMs;
        }).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
        return events.length
          ? events.slice(0, 10)
            .map((e) => `- ${e.title}: ${fmtDateTime(e.starts_at)}`).join('\n')
          : '- Nenhum evento cadastrado nos próximos 7 dias.';
      }));
  } else if (scopeKind === 'subsistema' && !scope.subIds) {
    missing.push('Nenhum subsistema selecionado: briefing de subsistema '
      + 'exige escolher o subsistema no seletor.');
    sections.push('## Escopo\nNenhum subsistema selecionado. Escolha o '
      + 'subsistema no seletor para gerar este briefing com escopo real; '
      + 'sem seleção, nenhum dado de subsistema é resumido como se fosse dele.');
  } else if (scopeKind === 'projeto' && !scope.projIds) {
    missing.push('Nenhum projeto selecionado: briefing de projeto exige '
      + 'escolher o projeto no seletor.');
    sections.push('## Escopo\nNenhum projeto selecionado. Escolha o '
      + 'projeto no seletor para gerar este briefing com escopo real; '
      + 'sem seleção, nenhum dado de projeto é resumido como se fosse dele.');
  } else if (scopeKind === 'temporada') {
    sections.push(gatedSection(actor, missing, 'Temporadas',
      'competitions.view', () => data.seasons.length
        ? data.seasons.map((x) => `- ${x.name}${x.is_current ? ' (atual)' : ''}`).join('\n')
        : '- Nenhuma temporada cadastrada.'));
    sections.push(gatedSection(actor, missing, 'Protótipos',
      'prototypes.view', () => data.prototypes.length
        ? data.prototypes.map((x) => `- ${x.name}: ${x.status}`).join('\n')
        : '- Nenhum protótipo cadastrado.'));
    sections.push(...draftSections(data, actor, scope, missing, { now }));
  } else {
    // Subsistema, projeto e competição: seções completas já filtradas
    // pelo escopo real (competições entram na seção própria).
    sections.push(...draftSections(data, actor, scope, missing, { now }));
  }
  if (scopeKind === 'diario' || scopeKind === 'semanal') {
    sections.push(...draftSections(data, actor, scope, missing, { now }));
  }

  const header = `# ${labels[scopeKind]}: rascunho CalangoGPT (${today})\n\n`
    + '> Rascunho para revisão humana. Não é documento oficial.\n'
    + (scope.label ? `\n${scope.label}\n` : '');
  return {
    title: `${labels[scopeKind]} (${today})`,
    content: redactSensitive(
      header + '\n' + sections.join('\n\n') + missingSection(missing)),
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
  'Com provedor, sua pergunta e os registros necessários, já filtrados '
  + 'pela sua permissão e sem dado sensível de membros, são processados '
  + 'fora do Calangoverso pelo provedor da administração. Sem provedor, '
  + 'tudo fica local. Conversas e memórias podem ser excluídas (LGPD).';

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
      ? `US$ ${knownCostUsd.toFixed(4)} + ${unknownProviderCount} usos `
        + 'com custo desconhecido (sem preço configurado)'
      : 'desconhecido (sem preço configurado)')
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
      'Limites do provedor não verificados nesta sessão. '
      + 'Modo local não consome limite.',
    ];
  }
  const lines: string[] = [];
  if (limits.dailyLimit != null && limits.providerUsedToday != null
    && limits.providerRemainingToday != null) {
    lines.push(
      `Provedor hoje: ${limits.providerUsedToday}/${limits.dailyLimit}, `
      + `restam ${limits.providerRemainingToday}. `
      + 'Modo local não consome limite.');
  } else {
    lines.push(
      'Uso diário do provedor não lido agora; o bloqueio segue no servidor.');
  }
  if (limits.monthlyBudgetUsd == null) {
    lines.push('Orçamento mensal sem teto configurado.');
  } else if (limits.budgetRemainingUsd != null) {
    lines.push(
      `Orçamento mensal: restam US$ ${limits.budgetRemainingUsd.toFixed(2)} `
      + `de US$ ${limits.monthlyBudgetUsd.toFixed(2)}.`);
  } else if ((limits.budgetUnknownCount ?? 0) > 0) {
    lines.push(
      `Orçamento mensal: teto de US$ ${limits.monthlyBudgetUsd.toFixed(2)} `
      + `com ${limits.budgetUnknownCount} usos de custo desconhecido; `
      + 'restante não calculável. Provedor bloqueado até configurar preços.');
  } else {
    lines.push(
      `Orçamento mensal: teto de US$ ${limits.monthlyBudgetUsd.toFixed(2)}; `
      + 'gasto não lido agora, restante não presumido.');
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
      title: `${hiddenOrphans} ${hiddenOrphans === 1 ? 'trecho órfão' : 'trechos órfãos'} `
        + 'de fonte despublicada ou removida (não recuperados)',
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

// Tabela única de sugestões: pergunta curta, permissão exigida, ordem na
// grade genérica (generic) e telas onde aparece (modules, com a
// especialidade e a ordem naquela tela). Nenhuma carrega dado de registro.
interface SuggestionDef {
  question: string;
  permission: Permission;
  generic?: number;
  modules?: Partial<Record<string, { specialty: AiSpecialty; order: number }>>;
}

const SUGGESTION_CATALOG: SuggestionDef[] = [
  { question: 'Minhas atividades e prazos?', permission: 'projects.view', generic: 0,
    modules: { inicio: { specialty: 'geral', order: 1 }, projetos: { specialty: 'gestao', order: 3 } } },
  { question: 'Atrasado ou bloqueado na equipe?', permission: 'projects.view', generic: 1,
    modules: { inicio: { specialty: 'gestao', order: 0 } } },
  { question: 'Itens abaixo do estoque mínimo?', permission: 'inventory.view', generic: 2,
    modules: { estoque: { specialty: 'engenharia', order: 0 }, financeiro: { specialty: 'engenharia', order: 2 } } },
  { question: 'Compras aguardam aprovação?', permission: 'purchases.view', generic: 3,
    modules: { estoque: { specialty: 'financeiro', order: 2 }, financeiro: { specialty: 'financeiro', order: 1 } } },
  { question: 'Como está o financeiro da equipe?', permission: 'dashboard.view', generic: 4,
    modules: { financeiro: { specialty: 'financeiro', order: 0 } } },
  { question: 'Progresso dos projetos?', permission: 'projects.view', generic: 5,
    modules: { projetos: { specialty: 'gestao', order: 0 } } },
  { question: 'Próximos eventos?', permission: 'calendar.view', generic: 6,
    modules: { inicio: { specialty: 'geral', order: 3 }, competicoes: { specialty: 'competicao', order: 2 } } },
  { question: 'Comunicados recentes?', permission: 'announcements.view', generic: 7,
    modules: { inicio: { specialty: 'geral', order: 2 }, equipe: { specialty: 'geral', order: 2 } } },
  { question: 'O que está travando o carro?', permission: 'engineering.view', generic: 8,
    modules: { projetos: { specialty: 'dados', order: 4 }, documentacao: { specialty: 'dados', order: 3 }, mapa: { specialty: 'dados', order: 0 } } },
  { question: 'Como registro retirada de estoque?', permission: 'knowledge.view', generic: 9,
    modules: { estoque: { specialty: 'academy', order: 1 }, documentacao: { specialty: 'academy', order: 2 }, conhecimento: { specialty: 'academy', order: 0 } } },
  { question: 'Documentos em revisão?', permission: 'engineering.view', generic: 10,
    modules: { documentacao: { specialty: 'engenharia', order: 0 }, conhecimento: { specialty: 'engenharia', order: 1 } } },
  { question: 'Próxima competição?', permission: 'competitions.view', generic: 11,
    modules: { inicio: { specialty: 'competicao', order: 4 }, competicoes: { specialty: 'competicao', order: 0 } } },
  { question: 'Quem lidera cada subsistema?', permission: 'members.view_directory', generic: 12,
    modules: { equipe: { specialty: 'geral', order: 0 } } },
  { question: 'Ideias do RIC aguardam adoção?', permission: 'dashboard.view', generic: 13,
    modules: { ideias: { specialty: 'inovacao', order: 0 } } },
  { question: 'Atividades atrasadas?', permission: 'projects.view',
    modules: { projetos: { specialty: 'gestao', order: 1 }, competicoes: { specialty: 'gestao', order: 1 } } },
  { question: 'Atividades bloqueadas e por quê?', permission: 'projects.view',
    modules: { projetos: { specialty: 'gestao', order: 2 } } },
  { question: 'Atividades bloqueadas?', permission: 'projects.view',
    modules: { estoque: { specialty: 'gestao', order: 3 }, mapa: { specialty: 'gestao', order: 2 }, ideias: { specialty: 'gestao', order: 1 } } },
  { question: 'Documentos cadastrados e versão?', permission: 'engineering.view',
    modules: { documentacao: { specialty: 'engenharia', order: 1 } } },
  { question: 'Qual sequência não pode atrasar?', permission: 'engineering.view',
    modules: { mapa: { specialty: 'dados', order: 1 } } },
];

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
  return SUGGESTION_CATALOG
    .filter((entry) => entry.modules?.[key] && actor.has(entry.permission))
    .sort((a, b) => a.modules![key]!.order - b.modules![key]!.order)
    .map((entry) => ({
      question: entry.question,
      specialty: entry.modules![key]!.specialty,
      permission: entry.permission,
    }))
    .slice(0, limit);
}
