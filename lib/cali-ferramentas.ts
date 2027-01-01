// Ferramentas de leitura do CalangoGPT (OR7: separado de
// lib/cali.ts): cada ferramenta confere a permissão do módulo dono
// antes de ler; modo local responde só com dado cadastrado.

import {
  financialTransactionTypeLabel, isIncomeTransaction,
  resolveFinanceDashboard,
} from './financeiro';
import { civilToday, fmtDate, fmtMoney } from './format';
import { subsystemSectionHref } from './subsistema-secoes';
import { cadIdentificationSummary, formatCadMeasure, isGenericCadPartName, normalizeCadUnit, CAD_UNNAMED_PART_LABEL, type CadPartNameStatus } from './cad';
import { ownReminders, reminderState, sortReminders, REMINDER_STATE_LABEL } from './lembretes';
import { regulationSource } from './regulamento';
import {
  isNucleoLeader, singleNucleoLink, singleNucleoLinks,
  subsystemLeadersOf,
} from './hierarquia';
import { currentSeasonResolution, seasonLabel, seasonPeriod, seasonStatus, SEASON_STATUS_LABELS, sortSeasons } from './seasons';
import { SUBSYSTEM_PAGE_TEMPLATES } from './subsystem-pages';
import { blockedNodes, bottleneckRadar, criticalPath, dependencies, dependents, getGraph, impactAnalysis, nodeId } from './graph';
import { displayName } from './members';
import { visibleMembers } from './conta-oculta';
import { contributionStatusLabel, planOfSponsor, sponsorStatus, sponsorStatusLabel, sponsorTypeLabel, sponsorTypes, sponsorshipKindLabel, sponsorshipPlanSummaries, sponsorshipSummary } from './patrocinios';
import { derivedProjectStatus, projectProgress } from './projects';
import { baselineExpected, baselineStatus, BASELINE_READING_LABELS, macroSummary, purchaseRisk, scheduleConfig, subsystemWipLimit, weekSummary } from './cronogramas';
import { effectiveRicStatus, ricAging, ricChecklist, RIC_CHANGE_TYPE_LABELS, RIC_BENEFIT_LABELS, RIC_ROLE_LABELS, RIC_STATUS_LABELS } from './ric';
import { bestByEvent, bestOverall, displayEventName, groupEntryResults } from './provas-competicao';
import { dependencyState, isTaskOverdue } from './schedule';
import { TASK_STATUS_LABELS, type AiCard, type AiCitation, type AiKnowledgeChunk, type AiSpecialty, type HubData, type Permission, type Task } from './types';
import { CALI_LIMITS, CaliActor, CaliContextRef, classifySpecialty, contextCutNote, contextProjectIds, contextPrototypeIds, contextSeasonIds, contextSubsystemIds, detectInjection, directoryEntry, normalizeText, redactSensitive, resolveContextRefs, specialtyDef } from './cali-base';
import { ANNOUNCEMENT_DRAFT_CATEGORY, DOCUMENT_PUBLISHED_STATUS, annotateCitations, knowledgeSourceHref, numberCitations } from './cali-apresentacao';
import { conversationalCaliReply } from './cali-visual';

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
  { name: 'membros_diretorio', label: 'Membros (diretório)', kind: 'leitura', permission: 'members.view_directory', specialties: ['geral', 'gestao'], description: 'Diretório: exibição, cargo, subsistema, núcleo de Gestão, competências, trajetória, aniversário dia e mês e ano de ingresso. Nunca dado sensível.' },
  { name: 'projetos', label: 'Projetos e progresso', kind: 'leitura', permission: 'projects.view', specialties: ['gestao', 'dados', 'geral'], description: 'Projetos com progresso derivado das tarefas, busca e filtro por ano ou temporada.' },
  { name: 'tarefas', label: 'Atividades', kind: 'leitura', permission: 'projects.view', specialties: ['gestao', 'geral', 'competicao'], description: 'Atividades, minhas, atrasadas, bloqueadas e prazos.' },
  { name: 'estoque', label: 'Estoque e disponibilidade', kind: 'leitura', permission: 'inventory.view', specialties: ['engenharia', 'dados', 'geral'], description: 'Itens, saldo, mínimo, localização física, itens baixos e movimentações: retiradas, devoluções e quem está com o quê.' },
  { name: 'financeiro', label: 'Financeiro', kind: 'leitura', permission: 'dashboard.view', specialties: ['financeiro'], description: 'Agregados para a equipe por ano, com arrecadação separada de receita e da verba de patrocínio. Busca e lançamento individual só com finance.view, de Capitania, Vice-capitania ou liderança do núcleo Financeiro.' },
  { name: 'patrocinios', label: 'Patrocínios da Gestão', kind: 'leitura', permission: 'dashboard.view', specialties: ['gestao', 'financeiro'], description: 'Busca por empresa, plano Diamante a Bronze com Platina, status e histórico, tipos de apoio, contrapartidas e recorte por ano. Contato nunca; valor só com finance.view.' },
  { name: 'compras', label: 'Compras e aprovações', kind: 'leitura', permission: 'purchases.view', specialties: ['financeiro', 'gestao'], description: 'Solicitações com datas de necessidade e entrega, risco, fornecedor, quantidade, vínculo e aprovação. Comparação de cotações sem coleção é declarada.' },
  { name: 'documentos', label: 'Documentos e revisões', kind: 'leitura', permission: 'engineering.view', specialties: ['engenharia', 'academy'], description: 'Documentos técnicos, versão e status.' },
  { name: 'competicoes', label: 'Competições e prazos', kind: 'leitura', permission: 'competitions.view', specialties: ['competicao', 'geral'], description: 'Busca e recorte por ano e tipo: etapas, participações, colocações, provas, premiações, fontes, itens do checklist de box e notas cadastradas.' },
  { name: 'calendario', label: 'Calendário e eventos', kind: 'leitura', permission: 'calendar.view', specialties: ['geral', 'competicao', 'gestao'], description: 'Calendário unificado: eventos, tarefas com prazo e marcos, com busca e recorte por ano.' },
  { name: 'comunicados', label: 'Comunicados', kind: 'leitura', permission: 'announcements.view', specialties: ['geral'], description: 'Avisos oficiais publicados.' },
  { name: 'mapa', label: 'Mapa de Dependências', kind: 'leitura', permission: 'engineering.view', specialties: ['engenharia', 'dados', 'gestao'], description: 'O que trava o carro, quem espera quem, impacto de atraso e a sequência que não pode atrasar.' },
  { name: 'conhecimento', label: 'Base de conhecimento (RAG)', kind: 'leitura', permission: 'knowledge.view', specialties: ['academy', 'engenharia', 'inovacao', 'geral'], description: 'Busca nos trechos indexados autorizados, com citação de documento/seção.' },
  { name: 'ideias', label: 'Repositório de Ideias (RIC)', kind: 'leitura', permission: 'dashboard.view', specialties: ['inovacao', 'geral'], description: 'RIC completo de leitura: autor, adotante, descrição, template, checklist do avaliador, pauta, decisão e feedback, histórico, materiais, votos e projeto de execução.' },
  { name: 'cronogramas', label: 'Cronogramas micro e macro', kind: 'leitura', permission: 'projects.view', specialties: ['gestao', 'geral', 'competicao'], description: 'C1 a C5: vínculo RIC e projeto, data alvo e origem, catálogo e marcos, linha de base e escorregamento, semana, WIP, capacidade e risco de compra.' },
  { name: 'lembretes', label: 'Meus lembretes', kind: 'leitura', permission: 'dashboard.view', specialties: ['geral', 'gestao'], description: 'Só os lembretes de quem pergunta: vencidos, de hoje, futuros e feitos. Lembrete alheio nunca entra.' },
  { name: 'regulamento', label: 'Regulamento', kind: 'leitura', permission: 'dashboard.view', specialties: ['geral', 'competicao', 'engenharia'], description: 'Metadados, versão, tópicos por subsistema e trecho só de extração conferida do PDF, para todo membro aprovado. Sem extração conferida, declara a falta e nunca inventa regra.' },
  { name: 'temporadas', label: 'Temporadas e ano', kind: 'leitura', permission: 'dashboard.view', specialties: ['geral', 'gestao', 'competicao'], description: 'Temporada atual, período, próxima, última, pendência de datas e carros por ano.' },
  { name: 'cad', label: 'Modelo CAD', kind: 'leitura', permission: 'engineering.view', specialties: ['engenharia', 'dados'], description: 'Metadados e versões do modelo, unidade, peças na cena do arquivo com nomeadas, genéricas e sem nome, peças associadas a registros e associações. Cena ainda não contada é declarada, nunca zero.' },
  { name: 'oficina', label: 'Oficina e ferramentas', kind: 'leitura', permission: 'workshop.view', specialties: ['engenharia', 'geral'], description: 'Ferramental: situação, responsável, localização, manutenção e ferramentas com quem pergunta.' },
  { name: 'testes', label: 'Testes e validações', kind: 'leitura', permission: 'quality.view', specialties: ['engenharia', 'competicao'], description: 'Validações e não conformidades por subsistema, protótipo, resultado e gravidade. Requisitos sem coleção são declarados.' },
  { name: 'prototipos', label: 'Protótipos e subsistemas', kind: 'leitura', permission: 'subsystems.view', specialties: ['engenharia', 'gestao', 'geral'], description: 'Carro como entidade: status, temporada, especificações do legado, fotos e participações. Subsistema: descrição, liderança, núcleos de Gestão e membros.' },
  { name: 'administracao', label: 'Administração agregada', kind: 'leitura', permission: 'members.approve', specialties: ['gestao', 'dados'], description: 'Só contagem e estado para quem já abre a Administração: cadastros aguardando, solicitações de cargo, temporadas e status. Nunca dado pessoal.' },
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
  { name: 'criar_lembrete', label: 'Criar lembrete próprio', kind: 'escrita', permission: 'dashboard.view', specialties: ['geral', 'gestao'], description: 'Lembrete só de quem confirma, com prévia e data obrigatória. Lembrete alheio nunca é criado nem lido.' },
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
  criar_lembrete: ['title', 'description', 'due_at'],
};

/** Fontes ainda sem leitura completa depois da G2, exibidas no
 *  Control Center. Área coberta sai daqui no mesmo ato em que a
 *  ferramenta nasce; NAAB, pilotos, candidatos e dado sensível são
 *  fora por desenho, em qualquer onda. */
export const PENDING_SOURCES = [
  'Texto do PDF do Regulamento: só trecho de extração cadastrada e conferida por outra pessoa entra na base. Sem extração conferida sobre o tema, o assistente lê metadados, versão e tópicos cadastrados e declara a falta, nunca resume regra que não leu.',
  'Peças do arquivo CAD: a contagem da cena grava no registro quando quem gerencia abre a prévia ou envia o modelo; modelo ainda não contado declara a falta e peça associada nunca se passa pelo total.',
  'Requisitos de testes: sem coleção hoje; validações e não conformidades são lidas, requisito não é inventado.',
  'Cotações comparadas de compra: sem coleção hoje; datas, risco, fornecedor, quantidade, vínculo e aprovação da solicitação são lidos.',
  'Atas de reunião: sem coleção hoje.',
  'Notificações: sem ferramenta; o que chegou para a pessoa fica no sino do cabeçalho.',
  'Artigos não publicados: fora da base indexada até revisão humana publicar.',
  'Escrita de estoque: retirada e devolução ainda não são criadas pelo assistente; a leitura de movimentações existe e a escrita continua na aba Estoque, com a cerca de saldo nunca negativo.',
  'NAAB (fora por desenho): sem ferramenta, sem dica e sem contexto; registro do NAAB nunca entra no assistente.',
  'Pilotos (restrito, fora por desenho): sem ferramenta; habilitação, aptidão e treinos não são lidos.',
  'Candidatos de seletivo (fora por desenho): sem ferramenta; dado pessoal de terceiros não é lido.',
  'Dado sensível de membro (fora por desenho): saúde, emergência, documentos pessoais e contato de patrocinador nunca entram.',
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

export const cite = (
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
  'cada', 'quem', 'todo', 'toda', 'todos', 'todas', 'faz', 'fazem',
  'foi', 'foram', 'sao', 'ser', 'ter', 'preciso', 'quero', 'sob', 'esse', 'essa', 'isso', 'meu', 'minha', 'meus', 'minhas', 'mais', 'menos', 'muito', 'ele', 'ela', 'eles', 'elas', 'dele', 'dela', 'busca', 'buscar',
  'procura', 'procurar', 'encontra', 'encontrar',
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

/** Ano citado na pergunta (2024 a 2099) ou o ano da temporada do
 *  contexto selecionado. Null sem recorte: filtro por ano nunca é
 *  presumido do ano corrente. */
export function questionYear(
  q: string, data?: HubData, refs: CaliContextRef[] = [],
): number | null {
  const match = q.match(/\b(20\d{2})\b/);
  if (match) return Number(match[1]);
  const seasonRef = refs.find((r) => r.kind === 'temporada' && r.id);
  if (seasonRef && data) {
    return data.seasons.find((s) => s.id === seasonRef.id)?.year ?? null;
  }
  return null;
}

/** Recorte de tela resolvido (G3): ids por tipo de referência já
 *  autorizada. Ferramenta filtra onde o registro tem o vínculo;
 *  registro sem vínculo fica fora do recorte, nunca entra por omissão. */
interface ContextCut {
  subIds: string[] | null;
  projIds: string[] | null;
  protoIds: string[] | null;
  seasonIds: string[] | null;
}

function contextCut(actor: CaliActor, refs: CaliContextRef[]): ContextCut {
  return {
    subIds: contextSubsystemIds(actor, refs),
    projIds: contextProjectIds(refs),
    protoIds: contextPrototypeIds(refs),
    seasonIds: contextSeasonIds(refs),
  };
}

/** Projeto dentro do recorte de subsistema, protótipo e temporada. */
function projectInCut(
  data: HubData,
  project: HubData['projects'][number] | undefined,
  cut: ContextCut,
): boolean {
  if (!cut.protoIds && !cut.seasonIds) return true;
  if (!project?.prototype_id) return false;
  if (cut.protoIds && !cut.protoIds.includes(project.prototype_id)) {
    return false;
  }
  if (cut.seasonIds) {
    const proto = data.prototypes
      .find((x) => x.id === project.prototype_id);
    if (!proto?.season_id || !cut.seasonIds.includes(proto.season_id)) {
      return false;
    }
  }
  return true;
}

function yearOfDate(value?: string | null): number | null {
  const match = String(value ?? '').match(/^(20\d{2})-/);
  return match ? Number(match[1]) : null;
}

function memberName(data: HubData, id?: string | null): string | null {
  if (!id) return null;
  const member = data.members.find((m) => m.id === id);
  return member ? displayName(member) : null;
}

function subsystemName(
  data: HubData, id?: string | null,
): string | null {
  if (!id) return null;
  return data.subsystems.find((s) => s.id === id)?.name ?? null;
}

function nucleoName(data: HubData, id?: string | null): string | null {
  if (!id) return null;
  return (data.gestao_nucleos ?? []).find((n) => n.id === id)?.name ?? null;
}

/** Núcleo de Gestão da pessoa, um só: vínculo carregado manda e
 *  resíduo resolve pelo principal; sem a coleção, o retrato do
 *  membro resolve o nome. */
function memberNucleos(
  data: HubData, memberId: string,
): { name: string; leader: boolean; primary: boolean }[] {
  const member = data.members.find((m) => m.id === memberId);
  const chosen = singleNucleoLink(data.nucleo_members ?? [], memberId);
  const links = chosen ? [chosen] : [];
  if (links.length) {
    return links.flatMap((link) => {
      const name = nucleoName(data, link.nucleo_id);
      return name
        ? [{
          name,
          leader: Boolean(member && isNucleoLeader(
            member, link.nucleo_id, data.nucleo_members ?? [],
            data.subsystems)),
          primary: link.is_primary,
        }]
        : [];
    });
  }
  const declared = member?.primary_nucleo_id
    ? [member.primary_nucleo_id] : (member?.nucleo_ids ?? []).slice(0, 1);
  return declared.flatMap((id) => {
    const name = nucleoName(data, id);
    return name ? [{
      name,
      leader: Boolean(member && (data.nucleo_members ?? []).length
        ? isNucleoLeader(member, id, data.nucleo_members ?? [],
          data.subsystems)
        : (member?.nucleo_leader_ids ?? []).includes(id)),
      primary: member?.primary_nucleo_id === id,
    }] : [];
  });
}

function snippet(text?: string | null, max = 220): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}...` : clean;
}

function cutNote(shown: number, total: number, label: string): string {
  return total > shown
    ? `\n\nMostrando ${shown} de ${total} ${label}.` : '';
}

export function taskLine(data: HubData, t: Task, actor?: CaliActor): string {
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
  const cut = contextCut(actor, refs);
  const activityIds = refs.filter((r) => r.kind === 'atividade' && r.id)
    .map((r) => r.id!);
  let tasks = data.tasks.filter((t) =>
    (!cut.subIds || (t.subsystem_id && cut.subIds.includes(t.subsystem_id)))
    && (!cut.projIds || (t.project_id && cut.projIds.includes(t.project_id)))
    && (!activityIds.length || activityIds.includes(t.id))
    && projectInCut(data,
      data.projects.find((x) => x.id === t.project_id), cut));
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

function toolProjetos(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const cut = contextCut(actor, refs);
  const projIds = cut.projIds;
  const year = questionYear(q, data, refs);
  const terms = searchTerms(q, [
    'projeto', 'projetos', 'progresso', 'andamento', 'temporada',
    'ano', year ? String(year) : 'ano',
  ]);
  const projects = data.projects.filter((project) => {
    if (projIds && !projIds.includes(project.id)) return false;
    if (cut.subIds && !(project.subsystem_id
      && cut.subIds.includes(project.subsystem_id))) return false;
    if (!projectInCut(data, project, cut)) return false;
    if (terms.length && !matchesTerms(
      `${project.name} ${project.description ?? ''} `
      + `${subsystemName(data, project.subsystem_id) ?? ''}`, terms)) {
      return false;
    }
    if (year) {
      const prototype = data.prototypes
        .find((proto) => proto.id === project.prototype_id);
      const seasonYear = prototype?.season_id
        ? data.seasons.find((season) => season.id === prototype.season_id)?.year
        : null;
      const years = [seasonYear, yearOfDate(project.starts_at),
        yearOfDate(project.ends_at), yearOfDate(project.created_at)];
      if (!years.includes(year)) return false;
    }
    return true;
  });
  const title = year ? `Projetos de ${year}` : 'Projetos';
  if (!projects.length) {
    return {
      tool: 'projetos',
      markdown: `### ${title}\n\nNenhum projeto cadastrado neste recorte.`
        + (year
          ? ' O recorte por ano usa a temporada do protótipo ligado ou as datas do projeto.'
          : ''),
      cards: [], citations: [],
    };
  }
  const shown = projects.slice(0, 14);
  const lines = shown.map((project) => {
    const prog = projectProgress(project.id, data.tasks);
    const status = derivedProjectStatus(project, data.tasks).status;
    const prototype = data.prototypes
      .find((proto) => proto.id === project.prototype_id);
    const idea = data.ideas.find((i) => i.project_id === project.id);
    return `- **${project.name}**: ${status}; ${prog.done}/${prog.total} atividades concluídas`
      + `${prog.total ? ` (${Math.round(prog.ratio * 100)}% derivado das atividades)` : ' (sem atividades cadastradas)'}`
      + `${subsystemName(data, project.subsystem_id) ? ` · ${subsystemName(data, project.subsystem_id)}` : ''}`
      + `${prototype ? ` · protótipo ${prototype.name}` : ''}`
      + `${idea ? ` · nasceu da ideia RIC nº ${idea.ric_number ?? 's/n'}` : ''}`
      + `${project.ends_at ? ` · prazo ${fmtDate(project.ends_at)}` : ''}`;
  });
  return {
    tool: 'projetos',
    markdown: `### ${title} (${projects.length})\n\n${lines.join('\n')}`
      + cutNote(shown.length, projects.length, 'projetos no recorte')
      + capNote(data.projects.length, 'projetos'),
    cards: [],
    citations: shown.slice(0, 5).map((project) =>
      cite(project.name, `/projetos/${project.id}`)),
  };
}

function toolCronogramas(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const cut = contextCut(actor, refs);
  const active = data.prototypes.filter((proto) =>
    proto.status !== 'Aposentado'
    && (!cut.protoIds || cut.protoIds.includes(proto.id))
    && (!cut.seasonIds || (proto.season_id
      && cut.seasonIds.includes(proto.season_id))));
  const week = weekSummary({
    tasks: data.tasks, settings: data.schedule_settings,
    wipLimits: data.subsystem_wip_limits,
  });
  const config = scheduleConfig(data.schedule_settings);
  const unassigned = data.tasks.filter(
    (t) => t.status !== 'concluido' && t.assignee_ids.length === 0);
  const catalog = [...data.schedule_milestone_catalog]
    .filter((item) => item.is_active)
    .sort((a, b) => a.sort_order - b.sort_order);
  const lines: string[] = [];
  const citations: AiCitation[] = [
    cite('Cronograma macro', '/projetos?visao=macro'),
    cite('Quadro da semana', '/projetos?visao=semana'),
  ];
  for (const prototype of active) {
    const macro = macroSummary({
      prototype, projects: data.projects, tasks: data.tasks,
    });
    const origin = macro.targetSource === 'competicao'
      ? 'origem: competição ligada e confirmada'
      : macro.targetSource === 'manual'
        ? 'origem: data manual confirmada'
        : 'origem não declarada';
    lines.push(
      `- **${prototype.name}**: data alvo ${macro.targetDate ? fmtDate(macro.targetDate) : 'não confirmada'}`
      + `${macro.daysToTarget !== null ? ` (${macro.daysToTarget} dias)` : ''}, ${origin}`
      + `; próximo marco ${macro.nextMilestone ? `${macro.nextMilestone.title} em ${fmtDate(macro.nextMilestone.due_at)}` : 'sem marco datado'}`
      + `; marcos de integração ${macro.milestonesOnTime}/${macro.milestonesTotal} no prazo ou concluídos`
      + `; ${macro.lateFronts} frente(s) atrasada(s) de ${macro.fronts.length}`
      + `; folga ${macro.slackDays === null ? 'sem cálculo, falta data' : `${macro.slackDays} dias`}`
      + `${macro.undatedFronts ? `; ${macro.undatedFronts} frente(s) sem datas, fora do cálculo` : ''}.`);
    const fronts = cut.subIds
      ? macro.fronts.filter((front) => front.project.subsystem_id
        && cut.subIds!.includes(front.project.subsystem_id))
      : macro.fronts;
    for (const front of fronts.slice(0, 8)) {
      const idea = data.ideas.find((i) => i.project_id === front.project.id);
      const baselines = data.project_baselines
        .filter((b) => b.project_id === front.project.id)
        .sort((a, b) => b.approved_at.localeCompare(a.approved_at));
      const baseline = baselineStatus({
        baseline: baselines[0] ?? null, project: front.project,
        tasks: data.tasks,
      });
      const expected = baselineExpected(front.project, data.ideas);
      lines.push(
        `  - Frente **${front.project.name}**: ${front.bar.start ? `${fmtDate(front.bar.start)} a ${fmtDate(front.bar.end)}` : 'sem datas cadastradas'}`
        + `; progresso ponderado ${Math.round(front.progress.ratio * 100)}%`
        + ` (${front.progress.done}/${front.progress.total} atividades, ${front.progress.datedTasks} datadas)`
        + `; ${front.overdue} atrasada(s), ${front.blocked} bloqueada(s)`
        + `${idea ? `; nasceu da ideia RIC nº ${idea.ric_number ?? 's/n'} ${idea.title}` : ''}`
        + (baselines.length
          ? `; linha de base ${baselines[0].label} de ${fmtDate(baselines[0].approved_at)}: ${BASELINE_READING_LABELS[baseline.reading].toLowerCase()}`
            + `${baseline.slipDays ? `, escorregamento de ${baseline.slipDays} dia(s)` : ', sem escorregamento de prazo'}`
            + `${baseline.slippedTasks.length ? ` (${baseline.slippedTasks.slice(0, 3).map((t) => `${t.title} ${t.days > 0 ? '+' : ''}${t.days}d`).join(', ')})` : ''}`
          : expected
            ? '; sem linha de base aprovada, leitura de escorregamento indisponível'
            : '; linha de base não esperada para projeto menor sem protótipo nem RIC')
        + '.');
    }
    if (fronts.length > 8) {
      lines.push(`  - Mostrando 8 de ${fronts.length} frentes deste protótipo no recorte.`);
    }
    if (macro.integrationMilestones.length) {
      lines.push('  - Marcos de integração: '
        + macro.integrationMilestones.slice(0, 8).map((t) => {
          const label = catalog.find((item) => item.key === t.integration_key)?.label
            ?? t.title;
          return `${label} (${TASK_STATUS_LABELS[t.status]}${t.due_at ? `, ${fmtDate(t.due_at)}` : ', sem data'})`;
        }).join('; ') + '.');
    }
  }
  if (!active.length) lines.push('- Nenhum protótipo ativo com cronograma macro.');
  lines.push(catalog.length
    ? `- **Catálogo de marcos de integração** (${catalog.length} ativos): ${catalog.map((item) => item.label).join(', ')}.`
    : '- **Catálogo de marcos de integração**: nenhum item ativo carregado; total de marcos não é presumido.');
  const ricProjects = data.ideas.filter((idea) => idea.project_id);
  lines.push(`- **Vínculo RIC e projeto (C1)**: ${ricProjects.length} ideia(s) com projeto de execução ligado`
    + (ricProjects.length
      ? `: ${ricProjects.slice(0, 5).map((idea) => `RIC nº ${idea.ric_number ?? 's/n'} para ${data.projects.find((project) => project.id === idea.project_id)?.name ?? 'projeto não encontrado'}`).join('; ')}.`
      : '.'));
  lines.push(
    `- **Semana** (${fmtDate(week.window.start)} a ${fmtDate(week.window.end)}): `
    + `${week.committed.length} no compromisso, `
    + `${week.blocked.length} bloqueada(s), `
    + `${week.dueThisWeek.length} vencendo na semana fora do compromisso, `
    + `${week.doneThisWeek.length} concluída(s) na semana, `
    + `${unassigned.length} aberta(s) sem responsável.`);
  if (week.committed.length) {
    lines.push('  - Compromisso da semana: '
      + week.committed.slice(0, 8).map((t) => t.title).join('; ')
      + (week.committed.length > 8 ? `; e mais ${week.committed.length - 8}` : '') + '.');
  }
  const overWip = week.wip.filter((row) => row.over);
  lines.push('- **WIP por subsistema**: '
    + (week.wip.length
      ? week.wip.slice(0, 8).map((row) => `${subsystemName(data, row.subsystemId) ?? 'Sem subsistema'} ${row.doing}/${row.limit}${row.over ? ' (acima do limite, aviso sem trava)' : ''}`).join('; ')
      : 'nenhuma atividade em andamento')
    + `. Limite por pessoa: ${config.personWipLimit} em andamento.`);
  const overCapacity = week.capacity.filter((row) => row.overPersonLimit);
  if (actor.has('members.view_directory')) {
    lines.push('- **Capacidade**: '
      + (overCapacity.length
        ? `${overCapacity.length} pessoa(s) acima do limite de em andamento: ${overCapacity.slice(0, 5).map((row) => `${memberName(data, row.memberId) ?? 'Pessoa não encontrada'} (${row.doing} em andamento, ${row.open} abertas, ${row.dueThisWeek} vencendo na semana)`).join('; ')}.`
        : 'ninguém acima do limite de em andamento por pessoa.'));
  } else {
    lines.push(`- **Capacidade**: ${overCapacity.length} pessoa(s) acima do limite de em andamento; nomes exigem o diretório.`);
  }
  // Risco de compra (C5) só para quem abre Compras; quem só solicita
  // vê as próprias, como na ferramenta de compras.
  const canPurchases = actor.has('purchases.view')
    || actor.has('purchases.approve');
  const canOwnPurchases = canPurchases || actor.has('purchases.request');
  if (canOwnPurchases) {
    const purchases = data.purchase_requests.filter((purchase) =>
      canPurchases || purchase.requested_by === actor.member?.id);
    const risks = purchases.map((purchase) => ({
      purchase,
      risk: purchaseRisk(purchase, data.tasks, data.projects),
    }));
    const late = risks.filter((row) => row.risk.late);
    const undated = risks.filter((row) => row.risk.undated);
    lines.push(`- **Compras no cronograma (C5)**: ${late.length} com entrega prevista depois da referência, ${undated.length} sem data completa, fora do cálculo e nunca como no prazo.`
      + (late.length
        ? ' ' + late.slice(0, 5).map((row) => `${row.purchase.title}: entrega ${fmtDate(row.purchase.expected_delivery_at)}, ${row.risk.daysLate} dia(s) depois de ${row.risk.referenceLabel ?? 'referência'} (${fmtDate(row.risk.referenceDate)})`).join('; ') + '.'
        : ''));
  } else {
    lines.push('- **Compras no cronograma (C5)**: sem permissão de Compras, risco de compra não foi lido.');
  }
  void q;
  return {
    tool: 'cronogramas',
    markdown: `### Cronogramas micro e macro (C1 a C5)\n\n${lines.join('\n')}`
      + capNote(data.tasks.length, 'atividades'),
    cards: [],
    citations,
  };
}

function toolEstoque(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const cut = contextCut(actor, refs);
  const low = /(baixo|abaixo|minimo|faltando|acabando|zerad)/.test(q);
  // Busca por nome: termo da pergunta filtra nome, código, categoria e
  // localização ANTES de cortar. Sem correspondência, nenhum resultado
  // honesto (nunca a lista genérica como se fosse a busca).
  const terms = searchTerms(q, [
    'estoque', 'item', 'itens', 'peca', 'pecas', 'baixo', 'abaixo',
    'minimo', 'faltando', 'acabando', 'zerado', 'zerada', 'saldo',
    'disponivel', 'disponiveis', 'quantidade', 'localizacao', 'guardado',
    'guardada', 'oficina', 'movimentacao', 'movimentacoes', 'retirada',
    'retiradas', 'devolucao', 'devolucoes', 'retirei', 'devolvi',
    'recente', 'recentes', 'ainda', 'quem', 'esta', 'comigo',
  ]);
  const items = data.inventory_items.filter((i) => i.is_active
    && (!cut.subIds || (i.subsystem_id
      && cut.subIds.includes(i.subsystem_id))));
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
      + (/(movimentac|retirad|devoluc|retirei|devolvi|quem esta com)/.test(q)
        ? `\n${stockMovementsMarkdown(data, actor, q, refs)}` : '')
      + capNote(data.inventory_items.length, 'itens de estoque'),
    cards: shown.length ? [{
      kind: 'tabela', title: low && !terms.length ? 'Estoque baixo' : 'Estoque', href: '/oficina-e-estoque?aba=estoque',
      table: { headers: ['Item', 'Saldo', 'Mínimo', 'Localização', 'Situação'], rows },
    }] : [],
    citations: shown.slice(0, 5).map((i) =>
      cite(i.name, '/oficina-e-estoque?aba=estoque', `${i.quantity} ${i.unit} · ${i.location}`)),
  };
}

const MOVE_LABELS: Record<string, string> = {
  entrada: 'entrada', retirada: 'retirada', devolucao: 'devolução',
  reserva: 'reserva', ajuste: 'ajuste',
};

/** Movimentações de estoque: histórico e saldo com quem está. Quem
 *  está com o quê é derivado de retirada menos devolução por pessoa
 *  e item, nunca de saldo presumido. Nome de pessoa só com o
 *  diretório; sem ele, a contagem sai sem identificar. */
function stockMovementsMarkdown(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[] = [],
): string {
  const cut = contextCut(actor, refs);
  const itemInCut = (itemId: string) => !cut.subIds
    || data.inventory_items.some((i) => i.id === itemId
      && i.subsystem_id && cut.subIds!.includes(i.subsystem_id));
  const mine = /(minhas|meus|eu retirei|ainda nao devolvi|comigo)/.test(q);
  const moves = [...data.inventory_transactions]
    .filter((move) => itemInCut(move.item_id))
    .filter((move) => !mine || move.performed_by === actor.member?.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const outstanding = new Map<string, {
    itemId: string; memberId: string; quantity: number;
  }>();
  for (const move of data.inventory_transactions) {
    if (!itemInCut(move.item_id)) continue;
    if (!move.performed_by) continue;
    if (move.type !== 'retirada' && move.type !== 'devolucao') continue;
    if (mine && move.performed_by !== actor.member?.id) continue;
    const key = `${move.item_id}:${move.performed_by}`;
    const row = outstanding.get(key) ?? {
      itemId: move.item_id, memberId: move.performed_by, quantity: 0,
    };
    row.quantity += move.type === 'retirada' ? move.quantity : -move.quantity;
    outstanding.set(key, row);
  }
  const withPeople = [...outstanding.values()]
    .filter((row) => row.quantity > 0)
    .sort((a, b) => b.quantity - a.quantity);
  const canName = actor.has('members.view_directory');
  const lines = [
    '',
    `### Movimentações de estoque${mine ? ' (suas)' : ''} (${moves.length})`,
    '',
    ...(moves.length
      ? moves.slice(0, 12).map((move) => {
        const item = data.inventory_items.find((i) => i.id === move.item_id);
        const who = canName ? memberName(data, move.performed_by) : null;
        return `- ${fmtDate(move.created_at)}: ${MOVE_LABELS[move.type] ?? move.type} de ${move.quantity} ${item?.unit ?? ''} de **${item?.name ?? 'item não encontrado'}**`
          + `${who ? ` por ${who}` : ''}; saldo depois ${move.balance_after}`
          + `${move.reason ? `; motivo: ${snippet(move.reason, 120)}` : ''}.`;
      })
      : ['Nenhuma movimentação registrada neste recorte.']),
    ...(moves.length > 12
      ? [`Mostrando 12 de ${moves.length} movimentações.`] : []),
    '',
    withPeople.length
      ? `**Quem está com o quê** (retirada menos devolução): ${withPeople.slice(0, 10).map((row) => {
        const item = data.inventory_items.find((i) => i.id === row.itemId);
        const who = canName
          ? memberName(data, row.memberId) ?? 'Pessoa não encontrada'
          : 'pessoa da equipe';
        return `${who} com ${row.quantity} ${item?.unit ?? ''} de ${item?.name ?? 'item não encontrado'}`;
      }).join('; ')}${withPeople.length > 10 ? `; e mais ${withPeople.length - 10} recortes` : ''}.`
      : '**Quem está com o quê**: nenhuma retirada em aberto derivada do histórico.',
  ];
  return lines.join('\n');
}

function toolFinanceiro(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const full = actor.has('finance.view');
  const cut = contextCut(actor, refs);
  const year = questionYear(q, data, refs);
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
    year: year ?? undefined,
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
    ? `Meta de arrecadação do mês sem definição; arrecadado ${fmtMoney(dashboard.goal.captured)}.`
    : `Meta de arrecadação do mês: ${fmtMoney(dashboard.goal.captured)} de `
      + `${fmtMoney(dashboard.goal.amount)} `
      + `(${Math.round((dashboard.goal.progress ?? 0) * 100)}%).`;
  const spending = dashboard.subsystem_spending
    .filter((row) => !cut.subIds || (row.subsystem_id
      && cut.subIds.includes(row.subsystem_id)))
    .slice(0, 7)
    .map((row) => `- ${row.subsystem_name}: ${fmtMoney(row.total)} `
      + `acumulado em ${dashboard.year}`)
    .join('\n');
  // Sem recorte de subsistema, a parcela sem subsistema é
  // declarada fora do ranking para o total do ano bater.
  const withoutLine = !cut.subIds
    && dashboard.subsystem_spending_without_subsystem_total > 0
    ? `- Sem subsistema, fora do ranking: `
      + `${fmtMoney(dashboard.subsystem_spending_without_subsystem_total)} `
      + `de ${fmtMoney(dashboard.subsystem_spending_total)} `
      + `de despesas em ${dashboard.year}`
    : '';
  const aggregate = `### Financeiro${year ? ` em ${year}` : ''}\n\n`
    + (year && dashboard.year !== year
      ? `Agregado de ${year} indisponível neste ambiente; o resumo abaixo é de ${dashboard.year}, sem trocar o ano em silêncio. `
      : '')
    + `Saldo atual em caixa: **${fmtMoney(dashboard.balance)}**. `
    + `${goalLine} Despesas da semana: `
    + `**${fmtMoney(dashboard.week_expenses.total)}**. Contas a pagar: `
    + `**${fmtMoney(dashboard.payables.total)}** `
    + `(${dashboard.payables.count} em aberto, `
    + `${fmtMoney(dashboard.payables.overdue_total)} vencidas).`
    + (spending || withoutLine
      ? `\n\nGastos por subsistema:\n`
        + [spending, withoutLine].filter(Boolean).join('\n')
      : '')
    + (cut.subIds
      ? '\n\nSaldo, meta, arrecadação e contas a pagar são da '
        + 'equipe inteira; o recorte de subsistema filtra os '
        + 'gastos e, com acesso completo, os lançamentos.'
      : '');
  if (!full) {
    // Sem acesso completo: só agregado, sem linha, descrição,
    // categoria, credor ou citação de lançamento individual.
    return {
      tool: 'financeiro',
      markdown: aggregate
        + '\n\nLançamentos individuais são restritos a Capitania, '
        + 'Vice-capitania e liderança do núcleo Financeiro.'
        + (/(busca|procura|descricao|categoria|credor|previstos vencidos)/.test(q)
          ? ' Busca por lançamento, categoria ou credor também é restrita: sem acesso completo, só o agregado acima.'
          : '')
        + (dashboard.years?.length
          ? ` Anos com registro no agregado: ${dashboard.years.join(', ')}.`
          : ''),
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
          { label: 'Arrecadado no mês', value: fmtMoney(dashboard.goal.captured) },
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
  const typeFilter = /arrecadac/.test(q) ? 'arrecadacao'
    : /despesa/.test(q) ? 'despesa'
      : /receita/.test(q) ? 'receita' : null;
  const statusFilter = /previsto/.test(q) ? 'previsto'
    : /realizado/.test(q) ? 'realizado'
      : /cancelado/.test(q) ? 'cancelado' : null;
  const overdueOnly = /(vencid|atrasad)/.test(q);
  const terms = searchTerms(q, [
    'financeiro', 'receita', 'receitas', 'arrecadacao', 'arrecadacoes',
    'despesa', 'despesas', 'saldo', 'orcamento', 'lancamento',
    'lancamentos', 'previsto', 'previstos', 'realizado', 'realizados',
    'cancelado', 'vencido', 'vencidos', 'contas', 'pagar', 'busca',
    'buscar', 'categoria', 'ano', 'temporada', year ? String(year) : 'ano',
  ]);
  const today = civilToday();
  const filtered = tx.filter((t) => {
    if (cut.subIds && !(t.subsystem_id
      && cut.subIds.includes(t.subsystem_id))) return false;
    if (typeFilter && t.type !== typeFilter) return false;
    if (statusFilter && t.status !== statusFilter) return false;
    if (overdueOnly && !(t.status === 'previsto' && t.due_at
      && t.due_at.slice(0, 10) < today)) return false;
    if (year) {
      const years = [yearOfDate(t.paid_at), yearOfDate(t.due_at),
        yearOfDate(t.created_at)];
      if (!years.includes(year)) return false;
    }
    if (terms.length && !matchesTerms(
      `${t.description} ${t.category} `
      + `${subsystemName(data, t.subsystem_id) ?? ''}`, terms)) return false;
    return true;
  }).sort((a, b) => String(b.paid_at ?? b.due_at ?? b.created_at)
    .localeCompare(String(a.paid_at ?? a.due_at ?? a.created_at)));
  const searching = Boolean(typeFilter || statusFilter || overdueOnly
    || terms.length || year);
  const shownTx = (searching ? filtered : [...tx]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))).slice(0, 10);
  const goalHistory = [...(data.finance_goal_history ?? [])]
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);
  const searchSection = searching
    ? `\n\n**Busca de lançamentos** (${filtered.length} no recorte`
      + `${typeFilter ? `, tipo ${financialTransactionTypeLabel(typeFilter as never).toLowerCase()}` : ''}`
      + `${statusFilter ? `, status ${statusFilter}` : ''}`
      + `${overdueOnly ? ', previstos vencidos' : ''}`
      + `${year ? `, ano ${year}` : ''}`
      + `${terms.length ? `, termo "${terms.join(' ')}"` : ''}):\n`
      + (shownTx.length
        ? shownTx.map((t) => `- ${isIncomeTransaction(t.type) ? '+' : '-'} ${fmtMoney(t.amount)}: ${t.description} (${financialTransactionTypeLabel(t.type).toLowerCase()}, ${t.status}, ${t.category}`
          + `${t.paid_at ? `, pago em ${fmtDate(t.paid_at)}` : t.due_at ? `, vence em ${fmtDate(t.due_at)}` : ''}`
          + `${subsystemName(data, t.subsystem_id) ? `, ${subsystemName(data, t.subsystem_id)}` : ''})`).join('\n')
          + cutNote(shownTx.length, filtered.length, 'lançamentos no recorte')
        : 'Nenhum lançamento corresponde a esta busca.')
    : '';
  const goalSection = /meta/.test(q) && goalHistory.length
    ? `\n\n**Histórico da meta de arrecadação**: ${goalHistory.map((row) => `${row.month.slice(0, 7)}: ${fmtMoney(row.amount)}${row.previous_amount != null ? ` (antes ${fmtMoney(row.previous_amount)})` : ''}`).join('; ')}.`
    : '';
  const recent = shownTx.slice(0, 8);
  return {
    tool: 'financeiro',
    markdown: aggregate + searchSection + goalSection
      + capNote(tx.length, 'lançamentos financeiros'),
    cards: [{
      kind: 'financeiro', title: 'Resumo financeiro', href: '/financeiro?aba=financeiro',
      indicators: totals ? [
        { label: 'Receitas realizadas', value: fmtMoney(totals.receitas_realizadas) },
        { label: 'Arrecadações realizadas', value: fmtMoney(totals.arrecadacoes_realizadas) },
        { label: 'Despesas realizadas', value: fmtMoney(totals.despesas_realizadas) },
        { label: 'Saldo realizado', value: fmtMoney(dashboard.balance) },
        { label: 'Receitas previstas', value: fmtMoney(totals.previstos_receitas) },
        { label: 'Arrecadações previstas', value: fmtMoney(totals.previstos_arrecadacoes) },
        { label: 'Despesas previstas', value: fmtMoney(totals.previstos_despesas) },
      ] : [
        { label: 'Saldo realizado', value: fmtMoney(dashboard.balance) },
        { label: 'Receitas e despesas', value: 'indisponível neste ambiente' },
      ],
      lines: recent.map((t) => `${isIncomeTransaction(t.type) ? '+' : '-'} ${fmtMoney(t.amount)}: ${t.description} (${financialTransactionTypeLabel(t.type).toLowerCase()}, ${t.status})`),
    }],
    citations: recent.slice(0, 5).map((t) =>
      cite(t.description, '/financeiro?aba=financeiro', fmtMoney(t.amount))),
  };
}

function toolPatrocinios(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const year = questionYear(q, data, refs);
  const terms = searchTerms(q, [
    'patrocinio', 'patrocinios', 'patrocinador', 'patrocinadores',
    'parceria', 'parcerias', 'contrapartida', 'contrapartidas',
    'empresa', 'empresas', 'plano', 'planos', 'status', 'negociacao',
    'ativo', 'ativos', 'encerrado', 'encerrados', 'recusado',
    'recusados', 'renovacao', 'ano', 'temporada',
    year ? String(year) : 'ano',
  ]);
  const statusFilter = /negociacao/.test(q) ? 'negociacao'
    : /nao renovaram|nao renovou/.test(q) ? 'nao_renovou'
      : /encerrad/.test(q) ? 'encerrado'
        : /recusad/.test(q) ? 'recusado'
          : /\bativos?\b/.test(q) ? 'ativo' : null;
  const contributionsOf = (sponsorId: string) =>
    (data.sponsorship_contributions ?? [])
      .filter((c) => c.sponsor_id === sponsorId);
  const matched = data.sponsors.filter((sponsor) => {
    if (statusFilter && sponsorStatus(sponsor) !== statusFilter) return false;
    if (year) {
      const years = [
        yearOfDate(sponsor.starts_at), yearOfDate(sponsor.ends_at),
        yearOfDate(sponsor.renewal_at), yearOfDate(sponsor.created_at),
        ...contributionsOf(sponsor.id).flatMap((c) => [
          yearOfDate(c.starts_at), yearOfDate(c.ends_at),
          yearOfDate(c.received_at), yearOfDate(c.created_at),
        ]),
        ...(data.sponsor_status_history ?? [])
          .filter((h) => h.sponsor_id === sponsor.id)
          .map((h) => yearOfDate(h.created_at)),
      ];
      if (!years.includes(year)) return false;
    }
    if (terms.length) {
      const plan = planOfSponsor(sponsor, data.sponsorship_plans ?? []);
      const haystack = `${sponsor.name} ${sponsor.segment ?? ''} `
        + `${plan?.name ?? ''} ${sponsorStatusLabel(sponsorStatus(sponsor))} `
        + `${sponsorTypes(sponsor, data.sponsorship_contributions ?? []).map((t) => sponsorTypeLabel(t)).join(' ')} `
        + `${contributionsOf(sponsor.id).map((c) => `${sponsorshipKindLabel(c.kind)} ${c.description ?? ''}`).join(' ')}`;
      if (!matchesTerms(haystack, terms)) return false;
    }
    return true;
  });
  const summary = sponsorshipSummary({
    sponsors: matched,
    contributions: (data.sponsorship_contributions ?? [])
      .filter((c) => matched.some((sponsor) => sponsor.id === c.sponsor_id)),
    financialAmounts: data.sponsorship_financial_amounts ?? [],
    transactions: data.financial_transactions.filter((t) =>
      !t.sponsorship_contribution_id
      || contributionsOf(t.sponsor_id ?? '').some(
        (c) => c.id === t.sponsorship_contribution_id)
      || matched.some((sponsor) => sponsor.id === t.sponsor_id)),
  });
  const shown = [...matched]
    .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 12);
  const lines = shown.map((sponsor) => {
    const kinds = [...new Set(contributionsOf(sponsor.id)
      .map((c) => `${sponsorshipKindLabel(c.kind)} (${contributionStatusLabel(c.status).toLowerCase()})`))];
    const types = sponsorTypes(
      sponsor, data.sponsorship_contributions ?? [])
      .map((t) => sponsorTypeLabel(t));
    const plan = planOfSponsor(sponsor, data.sponsorship_plans ?? []);
    const checklist = (data.sponsor_plan_counterparties ?? [])
      .filter((item) => item.sponsor_id === sponsor.id);
    const pending = checklist.filter(
      (item) => item.status === 'pendente');
    const history = (data.sponsor_status_history ?? [])
      .filter((h) => h.sponsor_id === sponsor.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const planHistory = (data.sponsor_plan_history ?? [])
      .filter((h) => h.sponsor_id === sponsor.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return `- **${sponsor.name}**: ${sponsorStatusLabel(sponsorStatus(sponsor))}`
      + (sponsor.segment ? ` · ${sponsor.segment}` : '')
      + (plan ? ` · Plano ${plan.name}` : ' · sem plano vinculado')
      + (types.length
        ? ` · fornece ${types.join(', ').toLowerCase()}`
        : ' · tipos de patrocínio não informados')
      + (kinds.length ? ` · apoios: ${kinds.join(', ')}` : ' · apoio não registrado')
      + (sponsor.starts_at ? ` · desde ${fmtDate(sponsor.starts_at)}` : '')
      + (sponsor.renewal_at ? ` · renovação ${fmtDate(sponsor.renewal_at)}` : '')
      + (checklist.length
        ? ` · contrapartidas do plano: ${pending.length} pendentes de ${checklist.length}`
          + (pending.length
            ? ` (${pending.slice(0, 3).map((item) => `${item.title}${item.due_at ? ` até ${fmtDate(item.due_at)}` : ''}`).join('; ')})`
            : '')
        : '')
      + (history.length
        ? ` · histórico de status: ${history.slice(0, 3).map((h) => `${h.from_status ? `${h.from_status} para ` : ''}${h.to_status} em ${fmtDate(h.created_at)}`).join('; ')}`
        : '')
      + (planHistory.length
        ? ` · trocas de plano registradas: ${planHistory.length}, última em ${fmtDate(planHistory[0].created_at)}`
        : '');
  });
  const valueLine = actor.has('finance.view')
    ? ` Verba recebida no recorte: **${fmtMoney(summary.verbaRecebida)}**; confirmada a receber: **${fmtMoney(summary.verbaConfirmada)}**.`
    : ' Valor financeiro só com acesso ao Financeiro.';
  const title = terms.length
    ? `Patrocínios: busca por "${terms.join(' ')}"`
    : year ? `Patrocínios de ${year}` : 'Patrocínios';
  return {
    tool: 'patrocinios',
    markdown: `### ${title}\n\n`
      + `${matched.length} de ${data.sponsors.length} patrocinadores no recorte: `
      + `${summary.ativos} ativos, ${summary.negociacao} em negociação, `
      + `${summary.naoRenovaram} não renovaram, ${summary.encerrados} encerrados `
      + `e ${summary.recusados} recusados. Contrapartidas: `
      + `${summary.contrapartidasPendentes} pendentes e `
      + `${summary.contrapartidasEntregues} entregues.`
      + ' Planos: ' + sponsorshipPlanSummaries({
        plans: data.sponsorship_plans ?? [],
        sponsors: matched,
        checklist: data.sponsor_plan_counterparties ?? [],
      }).map((row) => `${row.plan.name} ${row.empresas}`).join(', ')
      + ' empresas.' + valueLine
      + (lines.length ? `\n\n${lines.join('\n')}` : '\n\nNenhum patrocinador corresponde a este recorte.')
      + cutNote(shown.length, matched.length, 'patrocinadores no recorte')
      + '\n\nContato de patrocinador nunca entra no CalangoGPT.'
      + capNote(data.sponsors.length, 'patrocinadores'),
    cards: [],
    citations: shown.slice(0, 5).map((sponsor) => cite(
      sponsor.name, '/patrocinios',
      sponsorStatusLabel(sponsorStatus(sponsor)))),
  };
}

const PURCHASE_STATUS_LABELS: Record<string, string> = {
  rascunho: 'rascunho em revisão', solicitada: 'solicitada', em_cotacao: 'em cotação',
  aprovada: 'aprovada', rejeitada: 'rejeitada', comprada: 'comprada',
  recebida: 'recebida', cancelada: 'cancelada',
};

function toolCompras(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const cut = contextCut(actor, refs);
  // Quem só solicita vê as próprias (espelho da RLS/mapa); purchases.view vê todas.
  const all = actor.has('purchases.view') || actor.has('purchases.approve');
  const mine = /(minhas|meus|eu solicitei)/.test(q);
  let rows = data.purchase_requests.filter((purchase) =>
    ((all && !mine) || purchase.requested_by === actor.member?.id)
    && (!cut.subIds || (purchase.subsystem_id
      && cut.subIds.includes(purchase.subsystem_id)))
    && (!cut.projIds || (purchase.project_id
      && cut.projIds.includes(purchase.project_id)))
    && projectInCut(data,
      data.projects.find((x) => x.id === purchase.project_id), cut));
  if (/(aprovac|aguardando|pendente|decisao)/.test(q)
    && !/aprovad[ao]s?\b/.test(q.replace('aguardando aprovacao', ''))) {
    rows = rows.filter((purchase) => purchase.status === 'solicitada'
      || purchase.status === 'em_cotacao');
  }
  if (/\baprovadas?\b/.test(q) && !/aguardando/.test(q)) {
    rows = rows.filter((purchase) => purchase.status === 'aprovada');
  }
  if (/(risco|atrasad|entrega)/.test(q)) {
    rows = rows.filter((purchase) =>
      purchaseRisk(purchase, data.tasks, data.projects).late
      || /(entrega)/.test(q));
  }
  const terms = searchTerms(q, [
    'compra', 'compras', 'solicitacao', 'solicitacoes', 'aprovacao',
    'aguardando', 'pendente', 'pendentes', 'cotacao', 'cotacoes',
    'risco', 'atrasada', 'atrasadas', 'entrega', 'fornecedor',
    'quantidade', 'minhas', 'aberto', 'decisao',
  ]);
  if (terms.length) {
    rows = rows.filter((purchase) => matchesTerms(
      `${purchase.title} ${purchase.description ?? ''} `
      + `${purchase.supplier_name ?? ''} `
      + `${subsystemName(data, purchase.subsystem_id) ?? ''}`, terms));
  }
  const sorted = [...rows].sort((a, b) =>
    String(a.needed_by ?? '9999').localeCompare(String(b.needed_by ?? '9999'))
    || b.created_at.localeCompare(a.created_at));
  const shown = sorted.slice(0, 12);
  const canName = actor.has('members.view_directory');
  const lines = shown.map((purchase) => {
    const risk = purchaseRisk(purchase, data.tasks, data.projects);
    const project = data.projects.find((x) => x.id === purchase.project_id);
    const task = data.tasks.find((x) => x.id === purchase.task_id);
    const item = data.inventory_items
      .find((x) => x.id === purchase.inventory_item_id);
    return `- **${purchase.title}**: ${PURCHASE_STATUS_LABELS[purchase.status] ?? purchase.status}`
      + ` · estimado ${fmtMoney(purchase.estimated_value)}`
      + `${purchase.quantity_requested ? ` · quantidade ${purchase.quantity_requested} ${purchase.unit ?? ''}` : ' · quantidade não informada'}`
      + `${purchase.supplier_name ? ` · fornecedor ${purchase.supplier_name}` : ' · fornecedor não informado'}`
      + `${purchase.needed_by ? ` · necessidade ${fmtDate(purchase.needed_by)}` : ' · sem data de necessidade'}`
      + `${purchase.expected_delivery_at ? ` · entrega prevista ${fmtDate(purchase.expected_delivery_at)}` : ' · sem entrega prevista'}`
      + (risk.late
        ? ` · **risco: entrega ${risk.daysLate} dia(s) depois de ${risk.referenceLabel ?? 'referência'} (${fmtDate(risk.referenceDate)})**`
        : risk.undated
          ? ' · risco fora do cálculo por falta de data, nunca como no prazo'
          : ' · sem risco de entrega contra a referência')
      + `${subsystemName(data, purchase.subsystem_id) ? ` · ${subsystemName(data, purchase.subsystem_id)}` : ''}`
      + `${project ? ` · projeto ${project.name}` : ''}`
      + `${task ? ` · tarefa ${task.title}` : ''}`
      + `${item ? ` · item de estoque ${item.name}` : ''}`
      + `${canName && memberName(data, purchase.requested_by) ? ` · solicitada por ${memberName(data, purchase.requested_by)}` : ''}`
      + (purchase.approved_at
        ? ` · aprovada em ${fmtDate(purchase.approved_at)}${canName && memberName(data, purchase.approved_by) ? ` por ${memberName(data, purchase.approved_by)}` : ''}`
        : purchase.status === 'solicitada' || purchase.status === 'em_cotacao'
          ? ' · aprovação pendente'
          : '')
      + `${purchase.purchased_at ? ` · comprada em ${fmtDate(purchase.purchased_at)}` : ''}.`;
  });
  return {
    tool: 'compras',
    markdown: (shown.length
      ? `### Compras (${rows.length}${all && !mine ? '' : ' suas'})\n\n`
        + lines.join('\n')
        + cutNote(shown.length, rows.length, 'solicitações no recorte')
      : '### Compras\n\nNenhuma solicitação neste recorte.')
      + (/cotac/.test(q)
        ? '\n\nComparação de cotações: sem coleção hoje. Vale fornecedor, valor estimado e status da solicitação, sem cotação inventada.'
        : '')
      + capNote(data.purchase_requests.length, 'solicitações de compra'),
    cards: [],
    citations: shown.slice(0, 5).map((purchase) => cite(
      purchase.title, '/financeiro?aba=compras',
      PURCHASE_STATUS_LABELS[purchase.status] ?? purchase.status)),
  };
}

function toolDocumentos(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const cut = contextCut(actor, refs);
  const docIds = refs.filter((r) => r.kind === 'documento' && r.id)
    .map((r) => r.id!);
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
    (!docIds.length || docIds.includes(d.id))
    && (!cut.subIds || (d.subsystem_id
      && cut.subIds.includes(d.subsystem_id)))
    && (!cut.protoIds || (d.prototype_id
      && cut.protoIds.includes(d.prototype_id)))
    && (!cut.projIds || (d.project_id
      && cut.projIds.includes(d.project_id)))
    && (!revisao || /revis/i.test(d.status))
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
      + (/requisito|conformidade/.test(q)
        ? '\n\nRequisitos: sem coleção hoje. Validações e não conformidades ficam na ferramenta de Testes.'
        : '')
      + capNote(data.documents.length, 'documentos'),
    cards: [],
    citations: shown.slice(0, 5).map((d) =>
      cite(d.title, '/engenharia?aba=documentacao', `${d.version} · ${d.status}`, 'documento')),
  };
}

function toolCompeticoes(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const cut = contextCut(actor, refs);
  const refCompIds = refs.filter((r) => r.kind === 'competicao' && r.id)
    .map((r) => r.id!);
  const year = questionYear(q, data, refs);
  const nextOnly = /(proxima|proximo|futuras?)/.test(q);
  const terms = searchTerms(q, [
    'competicao', 'competicoes', 'baja', 'etapa', 'etapas',
    'inscricao', 'proxima', 'proximo', 'checklist', 'box', 'falta',
    'pendente', 'pendentes', 'nota', 'notas', 'ano', 'temporada',
    'tipo', 'resultado', 'resultados', 'colocacao', 'prova', 'provas',
    year ? String(year) : 'ano',
  ]);
  const allComps = [...data.competitions].sort(
    (a, b) => (b.starts_at ?? '').localeCompare(a.starts_at ?? ''));
  const comps = allComps.filter((competition) => {
    if (refCompIds.length && !refCompIds.includes(competition.id)) return false;
    if (cut.protoIds && !(data.competition_entries ?? []).some(
      (entry) => entry.competition_id === competition.id
        && cut.protoIds!.includes(entry.prototype_id))) return false;
    if (year && yearOfDate(competition.starts_at) !== year
      && yearOfDate(competition.ends_at) !== year) return false;
    if (nextOnly && !(competition.starts_at
      && competition.starts_at.slice(0, 10) >= civilToday())) return false;
    if (terms.length) {
      const entries = (data.competition_entries ?? [])
        .filter((entry) => entry.competition_id === competition.id);
      const haystack = `${competition.name} ${competition.location ?? ''} `
        + `${competition.status} `
        + `${entries.map((entry) => `${entry.category ?? ''} ${entry.status} ${data.prototypes.find((proto) => proto.id === entry.prototype_id)?.name ?? ''}`).join(' ')} `
        + `${(data.competition_results ?? []).filter((r) => entries.some((entry) => entry.id === r.entry_id)).map((r) => `${r.event_name} ${r.event_kind}`).join(' ')}`;
      if (!matchesTerms(haystack, terms)) return false;
    }
    return true;
  }).sort((a, b) => nextOnly
    ? String(a.starts_at ?? '').localeCompare(String(b.starts_at ?? ''))
    : String(b.starts_at ?? '').localeCompare(String(a.starts_at ?? '')));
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
  const compIds = new Set(comps.map((c) => c.id));
  const scopedEntries = entries.filter(
    (entry) => compIds.has(entry.competition_id));
  const scopedEntryIds = new Set(scopedEntries.map((entry) => entry.id));
  const scopedResults = results.filter((r) => scopedEntryIds.has(r.entry_id));
  const scopedAwards = awards.filter((a) => scopedEntryIds.has(a.entry_id));
  const disputed = scopedEntries.filter((entry) => entry.status === 'Competiu');
  const overall = bestOverall(scopedEntries);
  const bestEvents = bestByEvent(scopedEntries, scopedResults)
    .filter((row) => row.bestPosition !== null)
    .map((row) => `${row.event.name} ${row.bestPosition}º`)
    .join(', ');
  return {
    tool: 'competicoes',
    markdown: (comps.length
      ? `### Competições e resultados cadastrados (${comps.length} de ${allComps.length}${year ? ` em ${year}` : ''}${terms.length ? `, busca por "${terms.join(' ')}"` : ''})\n\n`
        + lines.join('\n')
        + `\n\nResumo do cadastro: ${disputed.length} participações disputadas`
        + `${overall.bestPosition ? `, melhor colocação geral ${overall.bestPosition}º` : ', sem colocação geral cadastrada'}`
        + `${bestEvents ? `. Melhor colocação por prova: ${bestEvents}` : '. Sem colocação por prova cadastrada'}`
        + `. ${scopedAwards.length} premiações e ${scopedResults.length} resultados registrados no recorte.`
      : `### Competições${year ? ` em ${year}` : ''}\n\nNenhuma competição corresponde a este recorte nos registros cadastrados.`)
      + (/checklist|box|falta|pendente/.test(q)
        ? (() => {
          const scopedBox = checklist.filter(
            (item) => compIds.has(item.competition_id));
          const pendingBox = scopedBox.filter((item) => !item.is_done);
          return `\n\nChecklist de box no recorte: ${scopedBox.filter((i) => i.is_done).length}/${scopedBox.length} itens concluídos.`
            + (pendingBox.length
              ? ` Pendentes: ${pendingBox.slice(0, 10).map((item) => `${item.title}${item.category ? ` (${item.category})` : ''}${item.due_at ? ` até ${fmtDate(item.due_at)}` : ''}${item.notes ? `: ${snippet(item.notes, 100)}` : ''}`).join('; ')}${pendingBox.length > 10 ? `; e mais ${pendingBox.length - 10}` : ''}.`
              : ' Nenhum item pendente no recorte.');
        })()
        : '')
      + (/nota|observac/.test(q)
        ? (() => {
          const notes = [
            ...comps.filter((c) => c.notes)
              .map((c) => `${c.name}: ${snippet(c.notes, 180)}`),
            ...scopedEntries.filter((entry) => entry.notes)
              .map((entry) => `Participação: ${snippet(entry.notes, 180)}`),
            ...scopedResults.filter((r) => r.notes)
              .map((r) => `${displayEventName(r)}: ${snippet(r.notes, 180)}`),
          ];
          return notes.length
            ? `\n\nNotas cadastradas: ${notes.slice(0, 8).join('; ')}${notes.length > 8 ? `; e mais ${notes.length - 8}` : ''}.`
            : '\n\nNenhuma nota cadastrada neste recorte.';
        })()
        : '')
      + capNote(data.competitions.length, 'competições'),
    cards: [],
    citations: comps.slice(0, 5).map((c) => cite(
      c.name, '/competicoes',
      c.source_label || c.status)),
  };
}

function toolCalendario(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const year = questionYear(q, data, refs);
  const terms = searchTerms(q, [
    'calendario', 'evento', 'eventos', 'reuniao', 'reunioes',
    'agenda', 'quando', 'proximo', 'proximos', 'tarefa', 'tarefas',
    'prazo', 'prazos', 'marco', 'marcos', 'ano', 'temporada', 'vem',
    'venha', 'chegando', 'unificado', 'unificada', 'ata', 'atas',
    year ? String(year) : 'ano',
  ]);
  const today = civilToday();
  interface CalendarRow {
    date: string; kind: 'evento' | 'tarefa' | 'marco';
    title: string; detail: string; href: string;
  }
  const cut = contextCut(actor, refs);
  const rows: CalendarRow[] = [];
  for (const event of data.events) {
    if (cut.subIds && !(event.subsystem_id
      && cut.subIds.includes(event.subsystem_id))) continue;
    const date = event.starts_at?.slice(0, 10);
    if (!date) continue;
    if (!year && date < today) continue;
    if (year && yearOfDate(date) !== year) continue;
    rows.push({
      date, kind: 'evento', title: event.title,
      detail: `${event.category}${event.location ? ` · ${event.location}` : ''}`,
      href: '/inicio?aba=calendario',
    });
  }
  const canTasks = actor.has('projects.view');
  if (canTasks) {
    for (const task of data.tasks) {
      if (task.status === 'concluido' || !task.due_at) continue;
      if (cut.subIds && !(task.subsystem_id
        && cut.subIds.includes(task.subsystem_id))) continue;
      if (cut.projIds && !(task.project_id
        && cut.projIds.includes(task.project_id))) continue;
      if (!projectInCut(data,
        data.projects.find((x) => x.id === task.project_id), cut)) {
        continue;
      }
      const date = task.due_at.slice(0, 10);
      if (!year && date < today && !/atrasad|vencid/.test(q)) continue;
      if (year && yearOfDate(date) !== year) continue;
      rows.push({
        date, kind: task.is_milestone ? 'marco' : 'tarefa',
        title: task.title,
        detail: `${TASK_STATUS_LABELS[task.status]}${date < today ? ' · em atraso' : ''}`
          + `${subsystemName(data, task.subsystem_id) ? ` · ${subsystemName(data, task.subsystem_id)}` : ''}`,
        href: `/projetos?tarefa=${task.id}`,
      });
    }
  }
  const matched = rows.filter((row) => !terms.length
    || matchesTerms(`${row.title} ${row.detail} ${row.kind}`, terms))
    .sort((a, b) => a.date.localeCompare(b.date)
      || a.title.localeCompare(b.title));
  const shown = matched.slice(0, 14);
  const counts = {
    evento: matched.filter((row) => row.kind === 'evento').length,
    tarefa: matched.filter((row) => row.kind === 'tarefa').length,
    marco: matched.filter((row) => row.kind === 'marco').length,
  };
  return {
    tool: 'calendario',
    markdown: (shown.length
      ? `### Calendário unificado${year ? ` de ${year}` : ''} (${matched.length}: ${counts.evento} eventos, ${counts.tarefa} tarefas com prazo, ${counts.marco} marcos)\n\n`
        + shown.map((row) => `- ${fmtDate(row.date)} · ${row.kind}: **${row.title}** · ${row.detail}`).join('\n')
        + cutNote(shown.length, matched.length, 'itens no recorte')
      : `### Calendário unificado${year ? ` de ${year}` : ''}\n\nNenhum evento, tarefa com prazo ou marco neste recorte.`)
      + (canTasks ? '' : '\n\nTarefas e marcos não foram lidos: sem projects.view.')
      + (/ata/.test(q)
        ? '\n\nAtas de reunião: sem coleção hoje.'
        : '')
      + capNote(data.events.length, 'eventos'),
    cards: [],
    citations: shown.slice(0, 5).map((row) =>
      cite(row.title, row.href, `${row.kind} · ${fmtDate(row.date)}`)),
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

const MONTH_NAMES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
  'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

function toolMembros(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const cut = contextCut(actor, refs);
  const active = data.members.filter((m) => m.status === 'ativo');
  const birthdayOf = (memberId: string) => data.member_birthdays
    .find((b) => b.member_id === memberId);
  const trajectoryOf = (memberId: string) => data.member_trajectory
    .filter((entry) => entry.member_id === memberId)
    .sort((a, b) => Number(b.is_current) - Number(a.is_current)
      || b.year - a.year || b.month - a.month);
  const entryYearOf = (member: HubData['members'][number]) =>
    member.entry_year ?? yearOfDate(member.entry_date)
    ?? (member.entry_season_id
      ? data.seasons.find((season) => season.id === member.entry_season_id)?.year
      : null) ?? null;
  const withoutSubsystem = /sem subsistema/.test(q);
  const birthdayAsk = /aniversario/.test(q);
  const todayParts = civilToday().split('-').map(Number);
  const inBirthdayWindow = (memberId: string) => {
    const birthday = birthdayOf(memberId);
    if (!birthday) return false;
    if (/hoje/.test(q)) {
      return birthday.birth_day === todayParts[2]
        && birthday.birth_month === todayParts[1];
    }
    if (/(semana|7 dias|proximos dias)/.test(q)) {
      for (let offset = 0; offset <= 7; offset += 1) {
        const date = new Date(Date.UTC(
          todayParts[0], todayParts[1] - 1, todayParts[2] + offset));
        if (birthday.birth_day === date.getUTCDate()
          && birthday.birth_month === date.getUTCMonth() + 1) return true;
      }
      return false;
    }
    if (/(mes|este mes)/.test(q)) {
      return birthday.birth_month === todayParts[1];
    }
    return true;
  };
  const terms = searchTerms(q, [
    'membro', 'membros', 'equipe', 'lidera', 'lideram', 'responsavel',
    'competencia', 'competencias', 'sabe', 'sabem', 'cargo', 'cargos',
    'subsistema', 'subsistemas', 'diretorio', 'trajetoria',
    'aniversario', 'aniversarios', 'hoje', 'semana', 'nucleo',
    'nucleos', 'gestao', 'ingresso', 'entrou', 'ingressou', 'ano',
    'ativos', 'ativa', 'quantos', 'sem',
  ]);
  const matched = active.filter((member) => {
    if (cut.subIds && !member.subsystem_ids
      .some((id) => cut.subIds!.includes(id))) return false;
    if (cut.seasonIds && !(member.entry_season_id
      && cut.seasonIds.includes(member.entry_season_id))) return false;
    if (withoutSubsystem && member.subsystem_ids.length) return false;
    if (birthdayAsk && !inBirthdayWindow(member.id)) return false;
    if (!terms.length) return true;
    const entry = directoryEntry(data, member);
    const trajectory = trajectoryOf(member.id)
      .map((item) => `${item.role_label} ${item.description ?? ''}`).join(' ');
    const nucleos = memberNucleos(data, member.id)
      .map((nucleo) => nucleo.name).join(' ');
    return matchesTerms(
      `${entry.display_name} ${entry.roles.join(' ')} `
      + `${entry.subsystems.join(' ')} ${entry.skills.join(' ')} `
      + `${entry.responsibilities.join(' ')} ${trajectory} ${nucleos} `
      + `${entryYearOf(member) ?? ''}`, terms);
  });
  const shown = matched.slice(0, 10);
  const title = withoutSubsystem
    ? 'Membros ativos sem subsistema'
    : birthdayAsk
      ? /hoje/.test(q) ? 'Aniversário hoje'
        : /(semana|7 dias)/.test(q) ? 'Aniversários nos próximos 7 dias'
          : 'Aniversários da equipe (dia e mês)'
      : terms.length
        ? `Diretório: busca por "${terms.join(' ')}"`
        : 'Diretório da equipe';
  const detailTrajectory = /trajetoria/.test(q) || terms.length > 0;
  const lines = shown.map((member) => {
    const entry = directoryEntry(data, member);
    const birthday = birthdayOf(member.id);
    const nucleos = memberNucleos(data, member.id);
    const entryYear = entryYearOf(member);
    const completeness = data.member_completeness
      .find((row) => row.member_id === member.id);
    let line = `- **${entry.display_name}**: ${entry.roles.join(', ') || 'sem cargo'}`
      + `${entry.subsystems.length ? ` · ${entry.subsystems.join(', ')}` : ' · sem subsistema'}`
      + `${nucleos.length ? ` · núcleo ${nucleos.map((n) => `${n.name}${n.leader ? ' (liderança)' : ''}`).join(', ')}` : ''}`
      + `${entry.skills.length ? ` · competências: ${entry.skills.join(', ')}` : ''}`
      + `${birthday ? ` · aniversário ${String(birthday.birth_day).padStart(2, '0')}/${String(birthday.birth_month).padStart(2, '0')}` : ''}`
      + `${entryYear ? ` · ingresso ${entryYear}` : ''}`
      + `${completeness ? ` · ficha ${completeness.percent}% (${completeness.status})` : ''}`;
    if (detailTrajectory) {
      const trajectory = trajectoryOf(member.id);
      line += trajectory.length
        ? `\n  - Trajetória: ${trajectory.slice(0, 6).map((item) => `${MONTH_NAMES[item.month - 1] ?? item.month}/${item.year} ${item.role_label}${item.is_pilot ? ' + Piloto (função)' : ''}${subsystemName(data, item.subsystem_id) ? ` em ${subsystemName(data, item.subsystem_id)}` : nucleoName(data, item.nucleo_id) ? ` no núcleo ${nucleoName(data, item.nucleo_id)}` : ''}${item.is_current ? ' (atual)' : ''}${item.description ? `: ${snippet(item.description, 120)}` : ''}`).join('; ')}${trajectory.length > 6 ? `; e mais ${trajectory.length - 6} marcos` : ''}.`
        : '\n  - Trajetória: nenhum marco cadastrado pela pessoa.';
    }
    return line;
  });
  return {
    tool: 'membros_diretorio',
    markdown: (shown.length
      ? `### ${title} (${matched.length} de ${active.length} membros ativos)\n\n`
        + lines.join('\n')
        + cutNote(shown.length, matched.length, 'correspondências')
      : `### ${title}\n\nNenhum membro ativo corresponde a este recorte no diretório.`)
      + '\n\nSó diretório: aniversário é dia e mês, sem ano de nascimento. Dado sensível nunca entra no CalangoGPT.'
      + capNote(data.members.length, 'membros'),
    cards: [],
    citations: shown.slice(0, 5).map((member) =>
      cite(displayName(member), `/equipe/membros/${member.id}`, 'diretório')),
  };
}

function toolMapa(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const graph = getGraph(data, { has: actor.has, userId: actor.member?.id });
  const focusKinds: Record<string, string> = {
    atividade: 'tarefa', projeto: 'projeto', subsistema: 'subsistema',
    prototipo: 'prototipo', competicao: 'competicao',
    documento: 'documento',
  };
  const focusRef = refs.find((r) => r.id && focusKinds[r.kind]);
  const focusId = focusRef?.id
    ? nodeId(focusKinds[focusRef.kind] as never, focusRef.id)
    : null;
  const parts: string[] = ['### Mapa de Dependências'];
  const cards: AiCard[] = [];
  const citations: AiCitation[] = [cite('Mapa de Dependências', '/projetos?aba=mapa-dependencias')];

  if (/(gargalo|quem trava quem)/.test(q)) {
    const bottlenecks = bottleneckRadar(graph, 8);
    parts.push(bottlenecks.length
      ? '**Quem trava quem** (quem mais segura os outros):\n'
        + bottlenecks.map((b) => `- **${b.node.label}**: ${b.reasons.join('; ')}`).join('\n')
      : 'Ninguém segurando os outros nos registros visíveis.');
    cards.push({
      kind: 'grafico', title: 'Quem trava quem', href: '/projetos?aba=mapa-dependencias',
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
    parts.push('Para impacto de um registro, selecione atividade, projeto, subsistema, protótipo, competição ou documento no contexto.');
  }
  return { tool: 'mapa', markdown: parts.join('\n\n'), cards, citations };
}

function toolIdeias(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const cut = contextCut(actor, refs);
  const mine = /(minhas|meus|eu submeti|eu adotei)/.test(q);
  const waiting = /(aguardam|aguardando|espera|adocao|adotar)/.test(q);
  const old = /(velha|velhas|envelhec)/.test(q);
  const numberMatch = q.match(/(?:ric|ideia)\s*(?:n[ºo.]?\s*)?(\d{1,4})\b/);
  const terms = searchTerms(q, [
    'ideia', 'ideias', 'ric', 'inovacao', 'aguardam', 'aguardando',
    'espera', 'adocao', 'adotar', 'minhas', 'velha', 'velhas',
    'autor', 'adotante', 'decisao', 'feedback', 'historico',
    'material', 'materiais', 'voto', 'votos', 'pauta', 'checklist',
    'template', 'projeto', 'execucao', 'importada', 'exportacao',
    'planilha', 'detalhe', 'detalha', 'detalhar', 'andamento',
    numberMatch ? numberMatch[1] : 'numero',
  ]);
  const matched = data.ideas.filter((idea) => {
    if (cut.subIds && !(idea.subsystem_id
      && cut.subIds.includes(idea.subsystem_id))) return false;
    if (cut.projIds && !(idea.project_id
      && cut.projIds.includes(idea.project_id))) return false;
    if (mine && idea.author_id !== actor.member?.id
      && idea.adopter_id !== actor.member?.id) return false;
    if (waiting && effectiveRicStatus(idea) !== 'em_espera') return false;
    if (old && ricAging(idea) !== 'velha') return false;
    if (numberMatch && idea.ric_number !== Number(numberMatch[1])) {
      return false;
    }
    if (terms.length && !matchesTerms(
      `${idea.title} ${idea.description ?? ''} ${idea.author_name ?? ''} `
      + `${idea.adopter_name ?? ''} ${subsystemName(data, idea.subsystem_id) ?? ''} `
      + `${RIC_STATUS_LABELS[effectiveRicStatus(idea)]} `
      + `${idea.change_type ? RIC_CHANGE_TYPE_LABELS[idea.change_type] : ''} `
      + `${(idea.impact_categories ?? [])
        .map((benefit) => RIC_BENEFIT_LABELS[benefit]).join(' ')}`,
      terms)) return false;
    return true;
  });
  const byStatus = new Map<string, number>();
  for (const idea of matched) {
    const status = effectiveRicStatus(idea);
    byStatus.set(status, (byStatus.get(status) ?? 0) + 1);
  }
  const shown = [...matched]
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 8);
  const detail = Boolean(numberMatch || terms.length
    || /(autor|adotante|decisao|feedback|historico|material|voto|pauta|checklist|template|descricao)/.test(q));
  const describe = (idea: HubData['ideas'][number]) => {
    const parts = [RIC_STATUS_LABELS[effectiveRicStatus(idea)]];
    if (idea.change_type) {
      parts.push(`tipo ${RIC_CHANGE_TYPE_LABELS[idea.change_type]}`);
    }
    if ((idea.impact_categories ?? []).length) {
      parts.push(`benefício esperado ${idea.impact_categories!
        .map((benefit) => RIC_BENEFIT_LABELS[benefit]).join(', ')}`);
    }
    if (idea.estimated_cost != null) {
      parts.push(`custo estimado ${fmtMoney(idea.estimated_cost)}`);
    }
    if (ricAging(idea) === 'aviso') parts.push('perto de virar velha');
    if (ricAging(idea) === 'velha') parts.push('velha, em espera há 30 dias ou mais');
    return parts.join(' · ');
  };
  const lines = shown.map((idea) => {
    let line = `- **#${idea.ric_number ?? 's/n'} ${idea.title}**: ${describe(idea)}`
      + `${subsystemName(data, idea.subsystem_id) ? ` · ${subsystemName(data, idea.subsystem_id)}` : ''}`;
    if (!detail) return line;
    const author = idea.author_name
      ?? memberName(data, idea.author_id) ?? 'autor não registrado';
    const adopter = idea.adopter_name
      ?? memberName(data, idea.adopter_id);
    const events = data.idea_events
      .filter((event) => event.idea_id === idea.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const decision = events.find((event) => event.event_type === 'decisao');
    const feedback = events.filter((event) => event.event_type === 'feedback');
    const materials = data.idea_attachments
      .filter((item) => item.idea_id === idea.id);
    const votes = data.idea_votes.filter((vote) => vote.idea_id === idea.id);
    const checklist = ricChecklist(idea, data.idea_attachments);
    const checklistDone = checklist.filter((item) => item.done);
    const pauta = idea.presentation_event_id
      ? data.events.find((event) => event.id === idea.presentation_event_id)
      : null;
    const project = idea.project_id
      ? data.projects.find((x) => x.id === idea.project_id) : null;
    line += `\n  - Autor: ${author}${idea.author_role ? ` (${RIC_ROLE_LABELS[idea.author_role] ?? idea.author_role})` : ''}`
      + `; adotante: ${adopter ?? 'sem adoção registrada'}${idea.adopter_role ? ` (${RIC_ROLE_LABELS[idea.adopter_role] ?? idea.adopter_role})` : ''}${idea.adopted_at ? ` em ${fmtDate(idea.adopted_at)}` : ''}`
      + `; votos: ${votes.length}`
      + `${idea.import_key ? '; origem: importação conferida da planilha, número oficial preservado' : ''}.`;
    if (idea.description) {
      line += `\n  - Descrição: ${snippet(idea.description, 260)}`;
    }
    const template = [
      idea.objective ? `objetivo: ${snippet(idea.objective, 160)}` : null,
      idea.action_steps ? `passos: ${snippet(idea.action_steps, 200)}` : null,
      idea.next_steps ? `próximos passos: ${snippet(idea.next_steps, 160)}` : null,
      idea.assistance_needed
        ? `assistência necessária: ${snippet(idea.assistance_needed, 120)}` : null,
      idea.implementation_date
        ? `implementação pretendida: ${fmtDate(idea.implementation_date)}` : null,
      idea.cost_links ? `links de custo: ${snippet(idea.cost_links, 160)}` : null,
    ].filter(Boolean);
    line += template.length
      ? `\n  - Template: ${template.join('; ')}.`
      : '\n  - Template: campos de apresentação ainda vazios.';
    line += `\n  - Checklist do avaliador: ${checklistDone.length}/${checklist.length} prontos`
      + (checklistDone.length < checklist.length
        ? `; falta ${checklist.filter((item) => !item.done).map((item) => item.label.toLowerCase()).join(', ')}`
        : '; completo')
      + '.';
    line += pauta
      ? `\n  - Pauta de apresentação: ${pauta.title} em ${fmtDate(pauta.starts_at)}.`
      : '\n  - Pauta de apresentação: sem evento reservado no Calendário.';
    line += decision
      ? `\n  - Decisão: ${decision.decision ?? 'registrada'} em ${fmtDate(decision.created_at)}: ${snippet(decision.detail, 220)}`
      : '\n  - Decisão: nenhuma decisão registrada no histórico.';
    if (feedback.length) {
      line += `\n  - Feedback: ${feedback.slice(0, 3).map((event) => `${fmtDate(event.created_at)}: ${snippet(event.detail, 160)}`).join('; ')}.`;
    }
    line += events.length
      ? `\n  - Histórico: ${events.length} evento(s); recentes: ${events.slice(0, 4).map((event) => `${event.event_type} em ${fmtDate(event.created_at)}`).join(', ')}.`
      : '\n  - Histórico: nenhum evento registrado.';
    line += materials.length
      ? `\n  - Materiais: ${materials.slice(0, 6).map((item) => `${item.file_name} (${item.kind})`).join('; ')}${materials.length > 6 ? `; e mais ${materials.length - 6}` : ''}. Arquivo abre na aba do RIC, caminho interno não é exposto.`
      : '\n  - Materiais: nenhum material anexado.';
    line += project
      ? `\n  - Projeto de execução: ${project.name}.`
      : '\n  - Projeto de execução: sem projeto ligado.';
    return line;
  });
  return {
    tool: 'ideias',
    markdown: (matched.length
      ? `### Repositório de Ideias (${matched.length} de ${data.ideas.length} no recorte)\n\n`
        + [...byStatus.entries()]
          .map(([status, count]) => `- ${RIC_STATUS_LABELS[status as keyof typeof RIC_STATUS_LABELS] ?? status}: ${count}`)
          .join('\n')
        + '\n\n' + lines.join('\n')
        + cutNote(shown.length, matched.length, 'ideias no recorte')
      : '### Repositório de Ideias\n\nNenhuma ideia corresponde a este recorte.')
      + (/export|planilha/.test(q)
        ? '\n\nExportação: a planilha do RIC é gerada na aba, no menu Planilha, com os dados vivos no molde de cinco abas. O assistente lê os registros e não gera arquivo aqui.'
        : '')
      + capNote(data.ideas.length, 'ideias do RIC'),
    cards: [],
    citations: shown.slice(0, 5).map((idea) =>
      cite(idea.title, '/ideias', `RIC #${idea.ric_number ?? 's/n'}`)),
  };
}

// ---------------------------------------------------------------------------
// Ferramentas das áreas novas (G2): mesma cerca, permissão do módulo
// dono conferida antes de ler, ausência declarada sem número inventado.
// ---------------------------------------------------------------------------

function toolLembretes(
  data: HubData, actor: CaliActor, q: string,
): ToolResult {
  // Lembrete é individual: o recorte repete aqui mesmo com a RLS e o
  // filtro do servidor. Sem ator identificado, nenhum lembrete sai.
  const own = sortReminders(ownReminders(
    data.reminders, actor.member?.id ?? null));
  const stateFilter = /vencid/.test(q) ? 'vencido'
    : /hoje/.test(q) ? 'hoje'
      : /(semana|7 dias|proximos)/.test(q) ? 'semana'
        : /(feito|feitos|concluid)/.test(q) ? 'feito' : null;
  const terms = searchTerms(q, [
    'lembrete', 'lembretes', 'meus', 'minhas', 'vencido', 'vencidos',
    'hoje', 'semana', 'feito', 'feitos',
  ]);
  const weekEnd = new Date(`${civilToday()}T12:00:00Z`);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
  const matched = own.filter((reminder) => {
    if (reminder.archived_at) return false;
    const state = reminderState(reminder);
    if (stateFilter === 'semana') {
      const due = reminder.due_at.slice(0, 10);
      if (reminder.is_done || due > weekEnd.toISOString().slice(0, 10)) {
        return false;
      }
    } else if (stateFilter && state !== stateFilter) return false;
    if (terms.length && !matchesTerms(
      `${reminder.title} ${reminder.notes ?? ''}`, terms)) return false;
    return true;
  });
  const counts = {
    vencido: own.filter((r) => reminderState(r) === 'vencido').length,
    hoje: own.filter((r) => reminderState(r) === 'hoje').length,
    futuro: own.filter((r) => reminderState(r) === 'futuro').length,
    feito: own.filter((r) => reminderState(r) === 'feito').length,
  };
  const shown = matched.slice(0, 12);
  return {
    tool: 'lembretes',
    markdown: (shown.length
      ? `### Meus lembretes (${matched.length} no recorte; ${counts.vencido} vencidos, ${counts.hoje} de hoje, ${counts.futuro} futuros, ${counts.feito} feitos)\n\n`
        + shown.map((reminder) => {
          const task = reminder.task_id
            ? data.tasks.find((t) => t.id === reminder.task_id) : null;
          const competition = reminder.competition_id
            ? data.competitions.find((c) => c.id === reminder.competition_id)
            : null;
          return `- **${reminder.title}**: ${REMINDER_STATE_LABEL[reminderState(reminder)].toLowerCase()}, vencimento ${fmtDate(reminder.due_at)}`
            + `${reminder.notes ? `; ${snippet(reminder.notes, 140)}` : ''}`
            + `${task ? `; ligado à tarefa ${task.title}` : ''}`
            + `${competition ? `; ligado à competição ${competition.name}` : ''}.`;
        }).join('\n')
        + cutNote(shown.length, matched.length, 'lembretes no recorte')
      : '### Meus lembretes\n\nNenhum lembrete seu neste recorte.')
      + '\n\nLembrete é individual: só os seus entram aqui, nem Capitania nem selo leem lembrete alheio.'
      + capNote(data.reminders.length, 'lembretes'),
    cards: [],
    citations: [cite('Meus lembretes', '/inicio?aba=lembretes')],
  };
}

function toolRegulamento(
  data: HubData, actor: CaliActor, q: string,
): ToolResult {
  const source = regulationSource(data.documents);
  const topics = Object.values(SUBSYSTEM_PAGE_TEMPLATES)
    .flatMap((template) => template.regulationTopics
      .map((topic) => ({ slug: template.slug, topic })));
  const terms = searchTerms(q, [
    'regulamento', 'regra', 'regras', 'diz', 'sobre', 'versao',
    'topico', 'topicos', 'trecho', 'trechos', 'pdf', 'download',
    'link', 'subsistema',
  ]);
  const matchedTopics = terms.length
    ? topics.filter((row) => matchesTerms(
      `${row.slug} ${row.topic}`, terms))
    : topics;
  const shownTopics = matchedTopics.slice(0, 10);
  // Trecho do PDF só de extração conferida (G5): busca textual nos
  // trechos do Regulamento já conferidos por outra pessoa. Sem
  // extração sobre o tema, a falta é declarada e nenhuma regra é
  // resumida de memória.
  const extractionChunks = buildKnowledgeIndex(data, actor)
    .filter((chunk) => chunk.source_type === 'extracao'
      && (data.ai_knowledge_extractions ?? []).some(
        (extraction) => extraction.id === chunk.source_id
          && extraction.is_regulamento
          && extraction.status === 'conferida'));
  const extractionHits = searchChunks(extractionChunks, actor, q, 3);
  const hasCheckedExtraction = (data.ai_knowledge_extractions ?? [])
    .some((extraction) => extraction.is_regulamento
      && extraction.status === 'conferida');
  return {
    tool: 'regulamento',
    markdown: '### Regulamento\n\n'
      + `- Documento: **${source.title}**\n`
      + `- Versão: ${source.version ?? 'não informada no cadastro'}\n`
      + `- Fonte: ${source.hosted
        ? 'PDF hospedado no site, no bucket privado da equipe'
        : 'falta hospedar o PDF da versão cadastrada no site; a aba mostra a emenda oficial conhecida declarada, servida pelo próprio site'}\n`
      + (source.notes ? `- Observação do cadastro: ${snippet(source.notes, 200)}\n` : '')
      + '- Leitura online e download: no hub Regulamento, aberto para todo membro aprovado.\n'
      + (shownTopics.length
        ? `\n**Tópicos por subsistema já cadastrados** (${matchedTopics.length}):\n`
          + shownTopics.map((row) => `- ${row.slug}: ${row.topic}`).join('\n')
          + cutNote(shownTopics.length, matchedTopics.length, 'tópicos')
          + '\n'
        : '\nNenhum tópico cadastrado corresponde a esta busca.\n')
      + (extractionHits.length
        ? '\n**Trechos de extração conferida do Regulamento:**\n\n'
          + extractionHits.map((hit) =>
            `**${hit.chunk.title}**`
            + `${hit.chunk.version ? ` (${hit.chunk.version})` : ''}`
            + `${hit.chunk.section ? ` · ${hit.chunk.section}` : ''}\n`
            + `> ${hit.chunk.content.slice(0, 420)}`).join('\n\n')
          + '\n\nTrecho conferido contra o PDF por outra pessoa. '
          + 'Para a regra exata e o contexto inteiro, abra o hub '
          + 'Regulamento e confira o artigo no documento.'
        : hasCheckedExtraction
          ? '\nHá extração conferida do Regulamento na base, mas '
            + 'nenhum trecho dela corresponde a esta busca. Sem '
            + 'trecho conferido sobre o tema, eu não resumo a regra: '
            + 'abra o hub Regulamento e confira o artigo no documento.'
          : '\nNenhuma extração conferida do Regulamento está '
            + 'cadastrada ainda: o texto do PDF oficial não é lido '
            + 'nem resumido pelo assistente. Metadado, versão e '
            + 'tópico cadastrado são o que existe aqui, sem regra '
            + 'inventada. Para a regra exata, abra o hub Regulamento '
            + 'e confira o artigo no documento.'),
    cards: [],
    citations: [
      cite(source.title, '/regulamento',
        source.version ?? 'hub Regulamento', 'documento'),
      ...extractionHits.map((hit) => cite(
        hit.chunk.title, '/regulamento',
        hit.chunk.section ?? 'extração conferida', 'documento')),
    ],
  };
}

function toolTemporadas(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const cut = contextCut(actor, refs);
  const year = questionYear(q, data, refs);
  const resolution = currentSeasonResolution(data.seasons);
  const seasons = sortSeasons(data.seasons)
    .filter((season) => !cut.seasonIds
      || cut.seasonIds.includes(season.id))
    .filter((season) => !year || season.year === year);
  const line = (season: HubData['seasons'][number]) => {
    const period = seasonPeriod(season);
    const cars = data.prototypes
      .filter((proto) => proto.season_id === season.id);
    return `- **${seasonLabel(season)}**: ${SEASON_STATUS_LABELS[seasonStatus(season)]}`
      + `${period ? `, período ${fmtDate(period.startsAt)} a ${fmtDate(period.endsAt)}` : ', datas a preencher, período não inventado'}`
      + `${cars.length ? `; carros: ${cars.map((car) => `${car.name} (${car.status})`).join(', ')}` : '; nenhum carro ligado'}`
      + '.';
  };
  const current = resolution.season;
  return {
    tool: 'temporadas',
    markdown: `### Temporadas${year ? ` de ${year}` : ''}\n\n`
      + (current
        ? `Temporada atual: **${seasonLabel(current)}**`
          + `${seasonPeriod(current) ? `, período ${fmtDate(seasonPeriod(current)!.startsAt)} a ${fmtDate(seasonPeriod(current)!.endsAt)}` : ', ainda sem datas preenchidas'}`
          + `${resolution.source === 'legado' ? ' (marcação antiga segurando temporada sem datas)' : ' (derivada do período em America/Bahia)'}. `
        : 'Nenhuma temporada atual resolvida para hoje nos registros. ')
      + (resolution.ambiguous.length
        ? `Atenção: ${resolution.ambiguous.length} períodos cobrem hoje; a escolhida é a de início mais recente e a sobreposição pede conferência na Administração. `
        : '')
      + (resolution.next
        ? `Próxima: **${seasonLabel(resolution.next)}** a partir de ${fmtDate(resolution.next.starts_at)}. `
        : 'Sem próxima temporada planejada com datas. ')
      + (resolution.lastEnded
        ? `Última encerrada: **${seasonLabel(resolution.lastEnded)}**. `
        : '')
      + (resolution.successorMissing
        ? 'A atual não tem sucessora começando depois dela. '
        : '')
      + (resolution.pendingPeriod.length
        ? `${resolution.pendingPeriod.length} temporada(s) com datas a preencher: ${resolution.pendingPeriod.map((season) => seasonLabel(season)).join(', ')}.`
        : 'Nenhuma temporada ativa com datas pendentes.')
      + (seasons.length
        ? `\n\n${seasons.slice(0, 12).map(line).join('\n')}`
          + cutNote(Math.min(12, seasons.length), seasons.length, 'temporadas')
        : `\n\nNenhuma temporada cadastrada${year ? ` para ${year}` : ''}.`)
      + '\n\nFiltro por ano nas outras áreas usa este ano: peça projetos, competições, financeiro ou patrocínios do ano desejado.'
      + capNote(data.seasons.length, 'temporadas'),
    cards: [],
    citations: [cite('Protótipos por temporada', '/prototipos'),
      cite('Administração de temporadas', '/administracao')],
  };
}

function cadPartStatus(name: string): CadPartNameStatus {
  if (!name.trim() || name.trim() === CAD_UNNAMED_PART_LABEL) {
    return 'sem-nome';
  }
  return isGenericCadPartName(name) ? 'generica' : 'nomeada';
}

function toolCad(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const cut = contextCut(actor, refs);
  const models = (data.cad_models ?? []).filter((model) =>
    (!cut.subIds || (model.subsystem_id
      && cut.subIds.includes(model.subsystem_id)))
    && (!cut.protoIds || (model.prototype_id
      && cut.protoIds.includes(model.prototype_id))));
  const links = data.cad_component_links ?? [];
  if (!models.length && !links.length) {
    return {
      tool: 'cad',
      markdown: '### Modelo CAD\n\nNenhum metadado de modelo CAD '
        + 'carregado para esta leitura. Isso não afirma que não '
        + 'existe modelo: abra a aba Modelo CAD para conferir '
        + 'versões e o arquivo. Peça de estoque não substitui peça '
        + 'do modelo.',
      cards: [],
      citations: [cite('Modelo CAD', '/engenharia?aba=modelo-cad')],
    };
  }
  const current = models.find((model) => model.is_current)
    ?? [...models].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const terms = searchTerms(q, [
    'cad', 'modelo', 'modelos', 'peca', 'pecas', 'nome', 'nomeada',
    'nomeadas', 'generica', 'genericas', 'sem', 'arquivo', 'versao',
    'versoes', 'unidade', 'associacao', 'associacoes', 'conjunto',
    'conjuntos', 'arvore', 'atual', 'quantas', 'quantos', 'total',
    'cena', 'tem', 'comprimento', 'largura', 'altura', 'medida',
    'medidas', 'dimensao', 'dimensoes',
  ]);
  const currentLinks = (current
    ? links.filter((link) => link.cad_model_id === current.id) : links)
    .filter((link) => !cut.subIds || (link.subsystem_id
      && cut.subIds.includes(link.subsystem_id)));
  const matchedLinks = currentLinks.filter((link) => !terms.length
    || matchesTerms(
      `${link.component_name} ${link.component_key} `
      + `${link.subsystem_slug ?? ''} ${link.link_type}`, terms));
  const summary = cadIdentificationSummary(
    currentLinks.map((link) => cadPartStatus(link.component_name)));
  const byType = new Map<string, number>();
  for (const link of currentLinks) {
    byType.set(link.link_type, (byType.get(link.link_type) ?? 0) + 1);
  }
  const modelLines = [...models]
    .sort((a, b) => Number(b.is_current) - Number(a.is_current)
      || b.created_at.localeCompare(a.created_at))
    .slice(0, 8)
    .map((model) => `- **${model.name}**${model.is_current ? ' (atual)' : ''}: `
      + `${model.format.toUpperCase()}`
      + `${model.size_bytes ? `, ${(model.size_bytes / 1048576).toFixed(1)} MB` : ''}`
      + `${model.part_count != null ? `, ${model.part_count} peças na cena` : ', cena ainda não contada'}`
      + `, unidade ${model.unit && model.unit !== 'desconhecida' ? model.unit : 'desconhecida, medida sem unidade confiável'}`
      + `${subsystemName(data, model.subsystem_id) ? `, subsistema ${subsystemName(data, model.subsystem_id)}` : ', modelo completo ou sem subsistema declarado'}`
      + `${model.prototype_id ? `, protótipo ${data.prototypes.find((proto) => proto.id === model.prototype_id)?.name ?? 'não encontrado'}` : ''}`
      + `, enviado em ${fmtDate(model.created_at)}`
      + `${memberName(data, model.uploaded_by) ? ` por ${memberName(data, model.uploaded_by)}` : ''}`
      + `${model.notes ? `; ${snippet(model.notes, 140)}` : ''}.`);
  return {
    tool: 'cad',
    markdown: '### Modelo CAD\n\n'
      + (modelLines.length
        ? `Versões cadastradas (${models.length}):\n${modelLines.join('\n')}\n\n`
        : 'Nenhuma versão cadastrada nos metadados carregados.\n\n')
      // Total da cena primeiro e separado das associadas: peça
      // associada é só a ligada a registro da plataforma e nunca
      // se passa pelo total do modelo. Cena sem contagem gravada
      // declara a falta, nunca vira zero.
      + (current && current.part_count != null
        ? `**Peças na cena do modelo atual**: ${current.part_count} no total`
          + (current.parts_named != null
            ? `, ${current.parts_named} nomeadas, `
              + `${current.parts_generic ?? 0} genéricas e `
              + `${current.parts_unnamed ?? 0} sem nome`
            : '')
          + (current.bbox_length != null
            ? `. Caixa envolvente, largura por altura por comprimento: `
              + `${formatCadMeasure(current.bbox_width ?? 0, normalizeCadUnit(current.unit))} por `
              + `${formatCadMeasure(current.bbox_height ?? 0, normalizeCadUnit(current.unit))} por `
              + `${formatCadMeasure(current.bbox_length, normalizeCadUnit(current.unit))}`
            : '')
          + '.\n\n'
        : '**Peças na cena do modelo atual**: ainda não contadas no '
          + 'registro. Quem gerencia o modelo abre a prévia na aba '
          + 'Modelo CAD e a contagem grava; até lá, o total do arquivo '
          + 'não é conhecido aqui e não é zero.\n\n')
      + `**Peças associadas a registros da plataforma**: ${summary.total}, `
      + `${summary.named} nomeadas, ${summary.generic} genéricas e `
      + `${summary.unnamed} sem nome (${summary.withoutName} sem nome útil). `
      + 'Associada é só a peça ligada a um registro da plataforma, '
      + 'não o total de peças do modelo.\n'
      + (byType.size
        ? `\nAssociações por tipo: ${[...byType.entries()].map(([type, count]) => `${type} ${count}`).join(', ')}.\n`
        : '\nNenhuma associação de componente cadastrada para o modelo atual.\n')
      + (matchedLinks.length
        ? `\nPeças associadas${terms.length ? ` na busca por "${terms.join(' ')}"` : ''} (${matchedLinks.length}):\n`
          + matchedLinks.slice(0, 12).map((link) => {
            const status = cadPartStatus(link.component_name);
            const label = status === 'nomeada'
              ? link.component_name : CAD_UNNAMED_PART_LABEL;
            return `- **${label}**: ${status === 'nomeada' ? 'nomeada' : status === 'generica' ? `genérica no arquivo (${link.component_name})` : 'sem nome no arquivo'}`
              + `${link.subsystem_slug ? ` · ${link.subsystem_slug}` : ''}`
              + ` · associada a ${link.link_type}.`;
          }).join('\n')
          + cutNote(Math.min(12, matchedLinks.length), matchedLinks.length, 'peças associadas')
        : terms.length
          ? `\nNenhuma peça associada corresponde à busca por "${terms.join(' ')}".`
          : '')
      + capNote(models.length, 'versões do CAD'),
    cards: [],
    citations: [cite('Modelo CAD', '/engenharia?aba=modelo-cad',
      current ? `${current.name}${current.is_current ? ' (atual)' : ''}` : undefined)],
  };
}

function toolOficina(
  data: HubData, actor: CaliActor, q: string,
): ToolResult {
  const mine = /(comigo|minha responsabilidade|sob minha)/.test(q);
  const maintenance = /(manutencao|indisponiv)/.test(q);
  const terms = searchTerms(q, [
    'oficina', 'ferramenta', 'ferramentas', 'ferramental',
    'manutencao', 'indisponivel', 'indisponiveis', 'situacao',
    'responsavel', 'responsabilidade', 'comigo', 'disponivel',
    'disponiveis', 'uso',
  ]);
  const matched = data.tools.filter((tool) => {
    if (mine && tool.responsible_id !== actor.member?.id) return false;
    if (maintenance && tool.status !== 'manutencao'
      && tool.status !== 'indisponivel') return false;
    if (terms.length && !matchesTerms(
      `${tool.name} ${tool.category} ${tool.location} ${tool.status}`, terms)) {
      return false;
    }
    return true;
  });
  const counts = {
    disponivel: data.tools.filter((t) => t.status === 'disponivel').length,
    em_uso: data.tools.filter((t) => t.status === 'em_uso').length,
    manutencao: data.tools.filter((t) => t.status === 'manutencao').length,
    indisponivel: data.tools.filter((t) => t.status === 'indisponivel').length,
  };
  const statusLabels: Record<string, string> = {
    disponivel: 'disponível', em_uso: 'em uso',
    manutencao: 'em manutenção', indisponivel: 'indisponível',
  };
  const shown = matched.slice(0, 14);
  const canName = actor.has('members.view_directory');
  return {
    tool: 'oficina',
    markdown: (shown.length
      ? `### Oficina e ferramentas (${matched.length} de ${data.tools.length}; ${counts.disponivel} disponíveis, ${counts.em_uso} em uso, ${counts.manutencao} em manutenção, ${counts.indisponivel} indisponíveis)\n\n`
        + shown.map((tool) => `- **${tool.name}**: ${statusLabels[tool.status] ?? tool.status} · ${tool.category} · ${tool.location}`
          + `${canName && memberName(data, tool.responsible_id) ? ` · responsável ${memberName(data, tool.responsible_id)}` : tool.responsible_id ? ' · com responsável cadastrado' : ' · sem responsável cadastrado'}`
          + `${tool.notes ? `; ${snippet(tool.notes, 140)}` : ''}.`).join('\n')
        + cutNote(shown.length, matched.length, 'ferramentas no recorte')
      : '### Oficina e ferramentas\n\nNenhuma ferramenta corresponde a este recorte.')
      + '\n\nSem rotina de bancadas ou reservas: isso não existe na plataforma.'
      + capNote(data.tools.length, 'ferramentas'),
    cards: [],
    citations: shown.slice(0, 5).map((tool) => cite(
      tool.name, '/oficina-e-estoque?aba=oficina',
      statusLabels[tool.status] ?? tool.status)),
  };
}

function toolTestes(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const cut = contextCut(actor, refs);
  const terms = searchTerms(q, [
    'teste', 'testes', 'validacao', 'validacoes', 'conformidade',
    'nao', 'requisito', 'requisitos', 'pendente', 'pendentes',
    'pendencia', 'pendencias', 'qualidade',
  ]);
  const validations = data.validation_records.filter((record) =>
    (!cut.subIds || (record.subsystem_id
      && cut.subIds.includes(record.subsystem_id)))
    && (!cut.protoIds || (record.prototype_id
      && cut.protoIds.includes(record.prototype_id)))
    && (!terms.length || matchesTerms(
      `${record.title} ${record.result} ${record.notes ?? ''} `
      + `${subsystemName(data, record.subsystem_id) ?? ''}`, terms)));
  const nonconformities = data.nonconformities.filter((item) =>
    (!cut.subIds || (item.subsystem_id
      && cut.subIds.includes(item.subsystem_id)))
    && (!terms.length || matchesTerms(
      `${item.title} ${item.severity} ${item.status} `
      + `${item.description ?? ''} ${subsystemName(data, item.subsystem_id) ?? ''}`,
      terms)));
  const resultLabels: Record<string, string> = {
    pendente: 'pendente', aprovado: 'aprovado',
    reprovado: 'reprovado', parcial: 'parcial',
  };
  const shownValidations = validations.slice(0, 10);
  const shownNc = nonconformities.slice(0, 10);
  return {
    tool: 'testes',
    markdown: '### Testes e validações\n\n'
      + `Validações no recorte: ${validations.length} de ${data.validation_records.length} `
      + `(${data.validation_records.filter((r) => r.result === 'pendente').length} pendentes, `
      + `${data.validation_records.filter((r) => r.result === 'aprovado').length} aprovadas, `
      + `${data.validation_records.filter((r) => r.result === 'parcial').length} parciais, `
      + `${data.validation_records.filter((r) => r.result === 'reprovado').length} reprovadas). `
      + `Não conformidades no recorte: ${nonconformities.length} de ${data.nonconformities.length} `
      + `(${data.nonconformities.filter((item) => item.status !== 'fechada').length} abertas ou em tratamento).\n`
      + (shownValidations.length
        ? `\n**Validações**:\n${shownValidations.map((record) => `- **${record.title}**: ${resultLabels[record.result] ?? record.result}`
          + `${subsystemName(data, record.subsystem_id) ? ` · ${subsystemName(data, record.subsystem_id)}` : ''}`
          + `${record.prototype_id ? ` · ${data.prototypes.find((proto) => proto.id === record.prototype_id)?.name ?? 'protótipo não encontrado'}` : ''}`
          + `${record.scheduled_at ? ` · ${fmtDate(record.scheduled_at)}` : ' · sem data'}`
          + `${record.notes ? `; ${snippet(record.notes, 160)}` : ''}.`).join('\n')}`
          + cutNote(shownValidations.length, validations.length, 'validações')
        : '\nNenhuma validação corresponde a este recorte.')
      + (shownNc.length
        ? `\n\n**Não conformidades**:\n${shownNc.map((item) => `- **${item.title}**: gravidade ${item.severity}, ${item.status.replace('_', ' ')}`
          + `${subsystemName(data, item.subsystem_id) ? ` · ${subsystemName(data, item.subsystem_id)}` : ''}`
          + `${item.description ? `; ${snippet(item.description, 180)}` : ''}.`).join('\n')}`
          + cutNote(shownNc.length, nonconformities.length, 'não conformidades')
        : '\n\nNenhuma não conformidade corresponde a este recorte.')
      + '\n\nRequisitos: sem coleção hoje, nenhum requisito é inventado a partir de validação ou documento.'
      + capNote(data.validation_records.length, 'validações'),
    cards: [],
    citations: [cite('Testes', '/engenharia?aba=testes')],
  };
}

function toolPrototipos(
  data: HubData, actor: CaliActor, q: string, refs: CaliContextRef[],
): ToolResult {
  const year = questionYear(q, data, refs);
  const terms = searchTerms(q, [
    'prototipo', 'prototipos', 'carro', 'carros', 'subsistema',
    'subsistemas', 'lidera', 'lideram', 'lideranca', 'sem', 'lider',
    'recente', 'status', 'especificacoes', 'legado', 'atual', 'ano',
    'temporada', year ? String(year) : 'ano',
  ]);
  const cut = contextCut(actor, refs);
  const canPrototypes = actor.has('prototypes.view');
  const canSubsystems = actor.has('subsystems.view');
  const parts: string[] = ['### Protótipos e subsistemas'];
  const citations: AiCitation[] = [];
  if (canPrototypes) {
    const prototypes = data.prototypes.filter((proto) => {
      if (cut.protoIds && !cut.protoIds.includes(proto.id)) return false;
      if (cut.seasonIds && !(proto.season_id
        && cut.seasonIds.includes(proto.season_id))) return false;
      const season = data.seasons.find((s) => s.id === proto.season_id);
      if (year && season?.year !== year) return false;
      if (terms.length && !matchesTerms(
        `${proto.name} ${proto.status} ${proto.description ?? ''} `
        + `${season ? seasonLabel(season) : ''} ${proto.traction ?? ''} `
        + `${proto.engine ?? ''}`, terms)) return false;
      return true;
    }).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const shown = prototypes.slice(0, 8);
    parts.push(shown.length
      ? `**Protótipos** (${prototypes.length} no recorte):\n`
        + shown.map((proto) => {
          const season = data.seasons.find((s) => s.id === proto.season_id);
          const entries = (data.competition_entries ?? [])
            .filter((entry) => entry.prototype_id === proto.id);
          const photos = data.prototype_photos
            .filter((photo) => photo.prototype_id === proto.id);
          const specs = [
            proto.traction ? `tração ${proto.traction}` : null,
            proto.engine ? `motor ${proto.engine}` : null,
            proto.weight_kg ? `peso ${proto.weight_kg} kg` : null,
            proto.dimensions ? `dimensões ${proto.dimensions}` : null,
          ].filter(Boolean);
          return `- **${proto.name}**: ${proto.status}`
            + `${season ? ` · ${seasonLabel(season)}` : ' · sem temporada ligada'}`
            + `${proto.description ? `; ${snippet(proto.description, 180)}` : ''}`
            + `${specs.length ? `; especificações do legado: ${specs.join(', ')}` : '; especificações do legado não cadastradas'}`
            + `; fotos cadastradas: ${photos.length}${proto.cover_photo_path ? ', com capa' : ', sem capa'}`
            + `; participações em competição: ${entries.length}`
            + `${entries.length ? ` (${entries.map((entry) => {
              const competition = data.competitions
                .find((c) => c.id === entry.competition_id);
              return `${competition?.name ?? 'competição não encontrada'}: ${entry.status}${entry.overall_position ? `, geral ${entry.overall_position}º` : ''}`;
            }).join('; ')})` : ''}.`;
        }).join('\n')
        + cutNote(shown.length, prototypes.length, 'protótipos no recorte')
      : 'Nenhum protótipo corresponde a este recorte.');
    citations.push(...shown.slice(0, 4).map((proto) =>
      cite(proto.name, '/prototipos', proto.status)));
  } else {
    parts.push('Protótipos não foram lidos: sem prototypes.view.');
  }
  if (canSubsystems) {
    const withoutLeader = /sem lider/.test(q);
    const subsystems = data.subsystems.filter((sub) => sub.is_active
      && (!cut.subIds || cut.subIds.includes(sub.id)))
      .filter((sub) => !withoutLeader
        || !subsystemLeadersOf(sub, data.members).length)
      .filter((sub) => !terms.length || matchesTerms(
        `${sub.name} ${sub.description ?? ''} `
        + `${subsystemLeadersOf(sub, data.members)
          .map((m) => memberName(data, m.id) ?? '').join(' ')}`, terms)
        || /lider|subsistema/.test(q));
    const canName = actor.has('members.view_directory');
    parts.push(subsystems.length
      ? `**Subsistemas** (${subsystems.length} no recorte):\n`
        + subsystems.slice(0, 10).map((sub) => {
          const members = data.members.filter((member) =>
            member.status === 'ativo'
            && member.subsystem_ids.includes(sub.id));
          return `- **${sub.name}**: ${sub.description ? snippet(sub.description, 160) : 'sem descrição cadastrada'}`
            + `; liderança: ${subsystemLeadersOf(sub, data.members).length
              ? canName
                ? subsystemLeadersOf(sub, data.members)
                  .map((m) => memberName(data, m.id) ?? 'pessoa não encontrada')
                  .join(', ')
                : 'cadastrada'
              : 'sem líder cadastrado'}`
            + `; membros ativos ligados: ${members.length}.`;
        }).join('\n')
      : 'Nenhum subsistema corresponde a este recorte.');
    const nucleos = (data.gestao_nucleos ?? []).filter((n) => n.is_active);
    if (nucleos.length && /(nucleo|gestao|lider)/.test(q)) {
      parts.push('**Núcleos de Gestão**:\n'
        + nucleos.sort((a, b) => a.sort_order - b.sort_order)
          .map((nucleo) => {
            const links = singleNucleoLinks(data.nucleo_members ?? [])
              .filter((link) => link.nucleo_id === nucleo.id);
            const leaders = data.members.filter((member) => isNucleoLeader(
              member, nucleo.id, data.nucleo_members ?? [],
              data.subsystems));
            return `- **${nucleo.name}**: ${links.length} vínculo(s)`
              + `; liderança: ${leaders.length
                ? canName
                  ? leaders.map((member) => memberName(data, member.id) ?? 'pessoa não encontrada').join(', ')
                  : 'cadastrada'
                : 'sem líder cadastrado'}.`;
          }).join('\n'));
    }
    // S3: citação cai na janela do subsistema; Freios ganha também
    // a aba Dimensionamento, dona da calculadora.
    citations.push(...subsystems.slice(0, 4).map((sub) =>
      cite(sub.name, subsystemSectionHref(sub.id, 'visao-geral'))));
    const freios = subsystems.find((sub) => sub.slug === 'freios');
    if (freios) {
      citations.push(cite('Dimensionamento de freios',
        subsystemSectionHref(freios.id, 'dimensionamento')));
    }
  } else {
    parts.push('Subsistemas não foram lidos: sem subsystems.view.');
  }
  return {
    tool: 'prototipos', markdown: parts.join('\n\n'),
    cards: [], citations,
  };
}

function toolAdministracao(data: HubData, actor: CaliActor): ToolResult {
  // Só contagem e estado: nome de cadastro pendente, justificativa de
  // solicitação e qualquer dado pessoal ficam fora, mesmo para quem
  // abre a Administração.
  const pending = data.members.filter((m) => m.status === 'pendente').length;
  const archived = data.members.filter((m) => m.status === 'arquivado').length;
  const active = data.members.filter((m) => m.status === 'ativo').length;
  const requests = data.role_change_requests ?? [];
  const byStatus = (status: string) =>
    requests.filter((request) => request.status === status).length;
  const resolution = currentSeasonResolution(data.seasons);
  const admins = (data.system_admins ?? []).length;
  return {
    tool: 'administracao',
    markdown: '### Administração agregada\n\n'
      + `- Cadastros aguardando aprovação: **${pending}**.\n`
      + `- Membros ativos: ${active}; arquivados: ${archived}.\n`
      + (requests.length || data.role_change_requests
        ? `- Solicitações de cargo visíveis para você: ${byStatus('pendente')} pendentes, ${byStatus('aprovada')} aprovadas, ${byStatus('recusada')} recusadas, ${byStatus('cancelada')} canceladas.\n`
        : '- Solicitações de cargo: coleção não carregada nesta leitura, contagem não presumida.\n')
      + `- Temporada atual: ${resolution.season ? seasonLabel(resolution.season) : 'nenhuma resolvida'}; `
      + `${resolution.pendingPeriod.length} temporada(s) com datas a preencher`
      + `${resolution.successorMissing ? '; atual sem sucessora planejada' : ''}.\n`
      + (data.system_admins
        ? `- Selos de administrador ativos no registro: ${admins}. Selo é técnico e não concede permissão do assistente.\n`
        : '- Selos de administrador: coleção não carregada nesta leitura.\n')
      + '- Status da plataforma e logs ficam na aba Administração e Status, sem leitura de log pelo assistente.\n'
      + '\nSó contagem e estado: nenhum nome de cadastro pendente, '
      + 'justificativa ou dado pessoal entra nesta resposta.'
      + (actor.has('admin.access') && !actor.has('members.approve')
        ? '\n\nSeu acesso aqui é pelo selo técnico: aprovação de cadastro e cargo continua do comando.'
        : ''),
    cards: [],
    citations: [cite('Administração', '/administracao')],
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
  // Extração de PDF ou planilha só conferida por outra pessoa (G5),
  // com a permissão gravada nela. Pendente, rejeitada e arquivada
  // nunca indexam. Regulamento é extração com dashboard.view.
  for (const extraction of data.ai_knowledge_extractions ?? []) {
    if (extraction.status !== 'conferida') continue;
    if (!actor.has(extraction.required_permission)) continue;
    const section = [extraction.section, extraction.page_label]
      .filter(Boolean).join(' · ') || undefined;
    push('extracao', extraction.id, extraction.source_title,
      extraction.extracted_text, extraction.required_permission,
      section, extraction.source_version ?? undefined,
      extraction.subsystem_id);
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
    .filter((c) => Boolean(c.required_permission)
      && actor.has(c.required_permission as Permission))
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
  refs: CaliContextRef[] = [],
): ToolResult {
  const cut = contextCut(actor, refs);
  const chunks = buildKnowledgeIndex(data, actor).filter((chunk) =>
    !cut.subIds || (chunk.subsystem_id
      && cut.subIds.includes(chunk.subsystem_id)));
  const hits = searchChunks(chunks, actor, question);
  if (!hits.length) {
    return {
      tool: 'conhecimento',
      markdown: '### Base de conhecimento\n\nNenhum trecho autorizado sobre isso. '
        + 'PDF e planilha só entram com extração cadastrada e conferida '
        + 'por outra pessoa na aba Base indexada.',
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
      knowledgeSourceHref(h.chunk.source_type),
      `${h.chunk.section ?? ''}${h.chunk.version ? ` · ${h.chunk.version}` : ''}`,
      'documento')),
  };
}

// ---------------------------------------------------------------------------
// Intenção local e resposta determinística (MODO LOCAL)
// ---------------------------------------------------------------------------

/** Área fora por desenho ou ainda sem leitura depois da G2.
 *  Pergunta sobre ela recebe a declaração da falta com o caminho da
 *  aba, nunca a resposta de outra área com cara de completa. A regra
 *  casa sobre a pergunta normalizada (sem acento, minúscula). */
export interface MissingArea {
  area: string;
  label: string;
  /** true quando é cerca permanente, não lacuna de cobertura. */
  excluded: boolean;
  message: string;
  href?: string;
  hrefLabel?: string;
}

const MISSING_AREA_RULES: { re: RegExp; area: MissingArea }[] = [
  {
    re: /\bnaab\b|nucleo de apoio e acolhimento/,
    area: {
      area: 'naab', label: 'NAAB', excluded: true,
      message: 'O NAAB é área excluída do CalangoGPT por desenho: '
        + 'nenhum registro dele entra em contexto, ferramenta, memória '
        + 'ou log, para nenhum cargo. Quem enviou e a liderança atual '
        + 'de RH leem o registro na própria aba.',
      href: '/naab', hrefLabel: 'Abrir o NAAB',
    },
  },
  {
    re: /\bpilotos?\b|habilitacao de piloto|aptidao de piloto/,
    area: {
      area: 'pilotos', label: 'Pilotos', excluded: true,
      message: 'Pilotos são área restrita e fora do CalangoGPT por '
        + 'desenho: habilitação, aptidão e treinos não são lidos pelo '
        + 'assistente, para nenhum cargo.',
      href: '/equipe?aba=pilotos', hrefLabel: 'Abrir Pilotos',
    },
  },
  {
    re: /\bcandidatos?\b|processo seletivo|seletivo (fechando|aberto)|triagem de candidatos/,
    area: {
      area: 'candidatos', label: 'Candidatos de seletivo', excluded: true,
      message: 'Candidatos de seletivo são dado pessoal de terceiros e '
        + 'ficam fora do CalangoGPT por desenho: nenhuma ferramenta lê '
        + 'candidato, etapa ou triagem.',
      href: '/equipe?aba=processos-seletivos', hrefLabel: 'Abrir Seletivos',
    },
  },
  {
    re: /solicitacoes de dados|solicitacao de dados de membro/,
    area: {
      area: 'solicitacoes-dados', label: 'Solicitações de dados de membro',
      excluded: true,
      message: 'Solicitação de dados de membro trata de dado pessoal e '
        + 'fica fora do CalangoGPT: o assistente não lê essas '
        + 'solicitações nem o dado pedido.',
    },
  },
  {
    re: /minha ficha|ficha de membro|completar (a )?(minha )?ficha/,
    area: {
      area: 'ficha', label: 'Ficha de membro', excluded: true,
      message: 'A ficha de membro guarda dado pessoal e fica fora do '
        + 'CalangoGPT: eu não leio nem completo ficha de ninguém. A '
        + 'sua ficha fica nas suas configurações e no seu perfil.',
      href: '/administracao?aba=configuracoes',
      hrefLabel: 'Abrir Configurações',
    },
  },
  {
    re: /\bnotificacoes\b/,
    area: {
      area: 'notificacoes', label: 'Notificações', excluded: false,
      message: 'Ainda não leio notificações: o que chegou para você '
        + 'fica no sino do cabeçalho, fora das minhas ferramentas.',
    },
  },
  {
    re: /artigos? (meus|nao publicados|em rascunho)|artigo de conhecimento atualizado/,
    area: {
      area: 'artigos-rascunho', label: 'Artigos não publicados',
      excluded: false,
      message: 'Artigo não publicado não entra na base que eu leio: '
        + 'só artigo publicado, documento aprovado e comunicado '
        + 'publicado são indexados. Seus rascunhos ficam em '
        + 'Conhecimento.',
      href: '/engenharia?aba=conhecimento', hrefLabel: 'Abrir Conhecimento',
    },
  },
  {
    re: /memorias (do calangogpt )?(aguardam|pendentes)|rascunhos meus do calangogpt/,
    area: {
      area: 'assistente-interno', label: 'Memória e rascunhos do assistente',
      excluded: false,
      message: 'Memória pendente e rascunho do próprio assistente não '
        + 'são ferramenta de leitura: eles ficam nas abas Memória e '
        + 'Rascunhos do hub CalangoGPT.',
      href: '/cali?aba=memoria', hrefLabel: 'Abrir Memória',
    },
  },
];

/** Áreas sem ferramenta citadas na pergunta, na ordem das regras. */
export function detectMissingAreas(question: string): MissingArea[] {
  const q = normalizeText(question);
  const found: MissingArea[] = [];
  for (const rule of MISSING_AREA_RULES) {
    if (rule.re.test(q) && !found.some((a) => a.area === rule.area.area)) {
      found.push(rule.area);
    }
  }
  return found;
}

/** Declaração da falta em markdown, com link da aba quando existe.
 *  É a resposta honesta da área sem ferramenta, no local e como nota
 *  para o provedor declarar igual. */
export function missingAreasMarkdown(areas: MissingArea[]): string {
  if (!areas.length) return '';
  return areas.map((a) => `### ${a.label}: ${a.excluded
    ? 'fora do CalangoGPT por desenho' : 'ainda sem leitura no CalangoGPT'}`
    + `\n\n${a.message}`
    + (a.href ? `\n\n[${a.hrefLabel ?? 'Abrir a aba'}](${a.href})` : ''))
    .join('\n\n');
}

const INTENT_RULES: { tool: string; re: RegExp }[] = [
  { tool: 'regulamento', re: /\bregulamento\b/ },
  { tool: 'lembretes', re: /\blembretes?\b/ },
  { tool: 'temporadas', re: /\btemporadas?\b/ },
  { tool: 'cad', re: /\bcad\b|modelo 3d|pecas? sem nome|pecas? do modelo|pecas? na cena|arvore do modelo|modelo cad/ },
  { tool: 'oficina', re: /\boficina\b|\bferramentas?\b|ferramental/ },
  { tool: 'testes', re: /\btestes\b|validacoes|nao conformidades?|requisitos e conformidade/ },
  { tool: 'administracao', re: /\badministracao\b|cadastros? aguardando|aguardam aprovacao|solicitacoes de cargo|aprovacoes do comando|status da plataforma|logs do sistema/ },
  { tool: 'patrocinios', re: /(patrocin|parceria|contrapartida)/ },
  { tool: 'financeiro', re: /(financeir|receita|arrecadac|despesa|saldo|orcamento|lancamento|previsto|contas a pagar|meta de arrecadacao)/ },
  { tool: 'compras', re: /(compra|cotac)/ },
  { tool: 'estoque', re: /(estoque|peca|item|parafuso|rolamento|pastilha|tubo|disponivel|saldo de|movimentac|retirad|devoluc)/ },
  { tool: 'mapa', re: /(mapa|dependencia|dependente|gargalo|caminho critico|impacto|bloqueia|quem trava|travando o carro|nao pode atrasar)/ },
  { tool: 'cronogramas', re: /(cronograma|data alvo|marco de integracao|folga|frente atrasada|compromisso da semana|sem responsavel|carro fica pronto|linha de base|escorregamento|\bwip\b|capacidade da semana)/ },
  { tool: 'tarefas', re: /(tarefa|atividade|minhas|atrasad|bloquead|prazo|pendencia|o que falta)/ },
  { tool: 'projetos', re: /(projeto|progresso)/ },
  { tool: 'prototipos', re: /(prototipo|subsistema|carro atual|quem lidera|lideranca)/ },
  { tool: 'documentos', re: /(documento|desenho|relatorio tecnico|revisao|versao)/ },
  { tool: 'competicoes', re: /(competi|baja|etapa|inscricao|checklist de box)/ },
  { tool: 'calendario', re: /(calendario|evento|reuniao|agenda|quando|proximo marco)/ },
  { tool: 'comunicados', re: /(comunicado|aviso|anuncio)/ },
  { tool: 'membros_diretorio', re: /(membro|quem e|equipe|lider|responsavel por|competencia|quem sabe|trajetoria|aniversario|ano de ingresso|nucleo de gestao)/ },
  { tool: 'ideias', re: /(ideia|ric|inovac)/ },
  { tool: 'conhecimento', re: /(como|procedimento|guia|checklist de seguranca|base de conhecimento|wiki)/ },
];

/** A pergunta casa com alguma regra de intenção de ferramenta, sem
 *  contar o fallback de especialidade? Trava de cruzamento da G1:
 *  dica e sugestão precisam cair em ferramenta ou em declaração de
 *  falta, nunca no fallback genérico com cara de resposta. */
export function hasReadIntent(question: string): boolean {
  const q = normalizeText(question);
  return INTENT_RULES.some((rule) => rule.re.test(q));
}

export function detectReadTools(
  question: string, specialty: AiSpecialty,
): string[] {
  // Conversa social sem pedido não roda ferramenta: sem isso, um
  // "Oi" caía no fallback da especialidade e virava panorama da
  // equipe com citações que ninguém pediu.
  if (conversationalCaliReply(question)) return [];
  const q = normalizeText(question);
  // Área sem ferramenta (G1): a declaração da falta é a resposta dela.
  // Ferramenta de outra área só entra se outra parte da pergunta, sem
  // a área que falta, pedir essa área de verdade. Sem isso, pergunta
  // de lembrete vencido não vira resposta de tarefas e pergunta de
  // regulamento não vira lista de documentos.
  const missing = detectMissingAreas(question);
  if (missing.length) {
    const clauses = q.split(/\s+e\s+|;|\bmas\b/)
      .filter((clause) => clause.trim()
        && !detectMissingAreas(clause).length);
    const found: string[] = [];
    for (const clause of clauses) {
      for (const rule of INTENT_RULES) {
        if (rule.re.test(clause) && !found.includes(rule.tool)) {
          found.push(rule.tool);
        }
      }
    }
    return found.slice(0, CALI_LIMITS.maxToolCallsPerAnswer);
  }
  let found: string[] = [];
  for (const rule of INTENT_RULES) {
    if (rule.re.test(q) && !found.includes(rule.tool)) found.push(rule.tool);
  }
  // Peça do CAD não é peça de estoque: "quantas peças tem o CAD"
  // casava as duas regras e a resposta misturava as contagens.
  // Estoque só fica com palavra própria de estoque na pergunta.
  if (found.includes('cad') && found.includes('estoque')
    && !/(estoque|saldo de|movimentac|retirad|devoluc|disponivel)/.test(q)) {
    found = found.filter((tool) => tool !== 'estoque');
  }
  if (!found.length) {
    const def = specialtyDef(specialty);
    const map: Record<string, string> = {
      tarefas: 'tarefas', calendario: 'calendario', comunicados: 'comunicados',
      membros: 'membros_diretorio', documentos: 'documentos', mapa: 'mapa',
      conhecimento: 'conhecimento', estoque: 'estoque', projetos: 'projetos',
      compras: 'compras', financeiro: 'financeiro', patrocinios: 'patrocinios', competicoes: 'competicoes',
      ideias: 'ideias', lembretes: 'lembretes',
      regulamento: 'regulamento', temporadas: 'temporadas', cad: 'cad',
      oficina: 'oficina', testes: 'testes', prototipos: 'prototipos',
      administracao: 'administracao', cronogramas: 'cronogramas',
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
  projetos: (d, a, q, r) => toolProjetos(d, a, q, r),
  estoque: (d, a, q, r) => toolEstoque(d, a, q, r),
  financeiro: (d, a, q, r) => toolFinanceiro(d, a, q, r),
  patrocinios: (d, a, q, r) => toolPatrocinios(d, a, q, r),
  compras: (d, a, q, r) => toolCompras(d, a, q, r),
  documentos: (d, a, q, r) => toolDocumentos(d, a, q, r),
  competicoes: (d, a, q, r) => toolCompeticoes(d, a, q, r),
  calendario: (d, a, q, r) => toolCalendario(d, a, q, r),
  comunicados: (d) => toolComunicados(d),
  membros_diretorio: (d, a, q, r) => toolMembros(d, a, q, r),
  mapa: (d, a, q, r) => toolMapa(d, a, q, r),
  ideias: (d, a, q, r) => toolIdeias(d, a, q, r),
  cronogramas: (d, a, q, r) => toolCronogramas(d, a, q, r),
  conhecimento: (d, a, _q, r, question) => toolConhecimento(d, a, question, r),
  lembretes: (d, a, q) => toolLembretes(d, a, q),
  regulamento: (d, a, q) => toolRegulamento(d, a, q),
  temporadas: (d, a, q, r) => toolTemporadas(d, a, q, r),
  cad: (d, a, q, r) => toolCad(d, a, q, r),
  oficina: (d, a, q) => toolOficina(d, a, q),
  testes: (d, a, q, r) => toolTestes(d, a, q, r),
  prototipos: (d, a, q, r) => toolPrototipos(d, a, q, r),
  administracao: (d, a) => toolAdministracao(d, a),
};

/** Executa ferramentas de leitura com verificação de permissão por
 *  ferramenta. Ferramenta negada não lê nada e a negação não revela dado. */
export function runReadTools(
  data: HubData, actor: CaliActor, toolNames: string[],
  question: string, refs: CaliContextRef[],
): ToolResult[] {
  const q = normalizeText(question);
  // Conta oculta (0084) não aparece para os outros nem no
  // CalangoGPT, inclusive comando e selo: as ferramentas leem a
  // equipe visível para quem pergunta, a própria pessoa incluída.
  data = { ...data, members: visibleMembers(data.members, actor.member?.id) };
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
    // Oficina abre com workshop.view ou tools.view, Protótipos e
    // subsistemas com qualquer uma das duas leituras e Administração
    // com comando ou selo, como nas abas. A ferramenta ainda recorta
    // cada seção pela permissão dela.
    const allowed = name === 'compras'
      ? actor.has('purchases.view') || actor.has('purchases.request')
        || actor.has('purchases.approve')
      : name === 'oficina'
        ? actor.has('workshop.view') || actor.has('tools.view')
        : name === 'prototipos'
          ? actor.has('prototypes.view') || actor.has('subsystems.view')
          : name === 'administracao'
            ? actor.has('members.approve') || actor.has('admin.access')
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
  // Conversa social sem anexo: resposta curta, sem ferramenta,
  // sem cartão e sem citação.
  const social = attachmentText ? null : conversationalCaliReply(question);
  if (social) {
    return {
      markdown: social,
      cards: [],
      citations: [],
      toolsUsed: [],
      specialtyUsed,
      mode: 'local',
      deniedTools: [],
    };
  }
  // Referência resolve contra o registro real: rótulo nasce do dado,
  // fora do acesso ou inexistente cai e é declarado sem confirmar
  // existência (G3). Recorte nunca amplia acesso.
  const authorized = resolveContextRefs(data, actor, refs)
    .filter((r) => r.kind !== 'geral');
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
  const missing = detectMissingAreas(question);
  if (missing.length) parts.push(missingAreasMarkdown(missing));
  const cutNoteText = contextCutNote(refs, authorized);
  if (cutNoteText) parts.push(`_${cutNoteText}_`);
  parts.push(...results.map((r) => r.markdown));
  parts.push('_Modo local, custo zero. Confira as fontes citadas._');
  const citations = numberCitations([
    ...missing.filter((a) => a.href)
      .map((a) => cite(a.label, a.href!, a.excluded
        ? 'fora do CalangoGPT por desenho' : 'ainda sem leitura')),
    ...results.flatMap((r) => r.citations),
  ]);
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
