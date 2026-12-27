// Ferramentas de leitura do CalangoGPT (OR7: separado de
// lib/cali.ts): cada ferramenta confere a permissão do módulo dono
// antes de ler; modo local responde só com dado cadastrado.

import {
  financialTransactionTypeLabel, isIncomeTransaction,
  resolveFinanceDashboard,
} from './financeiro';
import { fmtDate, fmtMoney } from './format';
import { blockedNodes, bottleneckRadar, criticalPath, dependencies, dependents, getGraph, impactAnalysis, nodeId } from './graph';
import { displayName } from './members';
import { contributionStatusLabel, planOfSponsor, sponsorStatus, sponsorStatusLabel, sponsorTypeLabel, sponsorTypes, sponsorshipKindLabel, sponsorshipPlanSummaries, sponsorshipSummary } from './patrocinios';
import { derivedProjectStatus, projectProgress } from './projects';
import { macroSummary, weekSummary } from './cronogramas';
import { effectiveRicStatus, ricAging, RIC_CHANGE_TYPE_LABELS, RIC_IMPACT_LABELS, RIC_STATUS_LABELS } from './ric';
import { bestByEvent, bestOverall, displayEventName, groupEntryResults } from './provas-competicao';
import { dependencyState, isTaskOverdue } from './schedule';
import { TASK_STATUS_LABELS, type AiCard, type AiCitation, type AiKnowledgeChunk, type AiSpecialty, type HubData, type Permission, type Task } from './types';
import { CALI_LIMITS, CaliActor, CaliContextRef, authorizedContext, classifySpecialty, contextProjectIds, contextSubsystemIds, detectInjection, directoryEntry, normalizeText, redactSensitive, specialtyDef } from './cali-base';
import { ANNOUNCEMENT_DRAFT_CATEGORY, DOCUMENT_PUBLISHED_STATUS, annotateCitations, numberCitations } from './cali-apresentacao';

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
  { name: 'financeiro', label: 'Financeiro', kind: 'leitura', permission: 'dashboard.view', specialties: ['financeiro'], description: 'Agregados para a equipe, com arrecadação separada de receita e da verba de patrocínio. Lançamento individual só com finance.view, de Capitania, Vice-capitania ou liderança do núcleo Financeiro.' },
  { name: 'patrocinios', label: 'Patrocínios da Gestão', kind: 'leitura', permission: 'dashboard.view', specialties: ['gestao', 'financeiro'], description: 'Empresas, plano Diamante a Bronze com Platina, status, tipos de patrocínio fornecidos e contrapartidas. Contato nunca; valor só com finance.view.' },
  { name: 'compras', label: 'Compras e aprovações', kind: 'leitura', permission: 'purchases.view', specialties: ['financeiro', 'gestao'], description: 'Solicitações, status e cotações em andamento.' },
  { name: 'documentos', label: 'Documentos e revisões', kind: 'leitura', permission: 'engineering.view', specialties: ['engenharia', 'academy'], description: 'Documentos técnicos, versão e status.' },
  { name: 'competicoes', label: 'Competições e prazos', kind: 'leitura', permission: 'competitions.view', specialties: ['competicao', 'geral'], description: 'Etapas, datas, participações, colocações, provas, premiações, fontes e checklist de box cadastrados.' },
  { name: 'calendario', label: 'Calendário e eventos', kind: 'leitura', permission: 'calendar.view', specialties: ['geral', 'competicao', 'gestao'], description: 'Eventos e reuniões cadastrados.' },
  { name: 'comunicados', label: 'Comunicados', kind: 'leitura', permission: 'announcements.view', specialties: ['geral'], description: 'Avisos oficiais publicados.' },
  { name: 'mapa', label: 'Mapa de Dependências', kind: 'leitura', permission: 'engineering.view', specialties: ['engenharia', 'dados', 'gestao'], description: 'O que trava o carro, quem espera quem, impacto de atraso e a sequência que não pode atrasar.' },
  { name: 'conhecimento', label: 'Base de conhecimento (RAG)', kind: 'leitura', permission: 'knowledge.view', specialties: ['academy', 'engenharia', 'inovacao', 'geral'], description: 'Busca nos trechos indexados autorizados, com citação de documento/seção.' },
  { name: 'ideias', label: 'Repositório de Ideias (RIC)', kind: 'leitura', permission: 'dashboard.view', specialties: ['inovacao', 'geral'], description: 'Ideias do RIC por status, tipo da alteração, impacto, custo estimado e envelhecimento.' },
  { name: 'cronogramas', label: 'Cronogramas micro e macro', kind: 'leitura', permission: 'projects.view', specialties: ['gestao', 'geral', 'competicao'], description: 'Data alvo do carro, próximo marco de integração, frentes atrasadas, folga e semana: compromisso, bloqueadas e sem responsável.' },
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

function toolCronogramas(data: HubData): ToolResult {
  const active = data.prototypes.filter((p) => p.status !== 'Aposentado');
  const week = weekSummary({
    tasks: data.tasks, settings: data.schedule_settings,
    wipLimits: data.subsystem_wip_limits,
  });
  const unassigned = data.tasks.filter(
    (t) => t.status !== 'concluido' && t.assignee_ids.length === 0);
  const lines: string[] = [];
  for (const prototype of active) {
    const macro = macroSummary({
      prototype, projects: data.projects, tasks: data.tasks,
    });
    lines.push(
      `- **${prototype.name}**: data alvo ${macro.targetDate ? fmtDate(macro.targetDate) : 'não confirmada'}`
      + `${macro.daysToTarget !== null ? ` (${macro.daysToTarget} dias)` : ''}`
      + `; próximo marco ${macro.nextMilestone ? `${macro.nextMilestone.title} em ${fmtDate(macro.nextMilestone.due_at)}` : 'sem marco datado'}`
      + `; ${macro.lateFronts} frente(s) atrasada(s) de ${macro.fronts.length}`
      + `; folga ${macro.slackDays === null ? 'sem cálculo, falta data' : `${macro.slackDays} dias`}.`);
  }
  if (!active.length) lines.push('- Nenhum protótipo ativo com cronograma macro.');
  lines.push(
    `- **Semana**: ${week.committed.length} no compromisso, `
    + `${week.blocked.length} bloqueada(s), `
    + `${week.dueThisWeek.length} vencendo na semana, `
    + `${unassigned.length} aberta(s) sem responsável.`);
  return {
    tool: 'cronogramas',
    markdown: `### Cronogramas micro e macro\n\n${lines.join('\n')}`,
    cards: [],
    citations: [cite('Cronograma macro', '/projetos?visao=macro'),
      cite('Quadro da semana', '/projetos?visao=semana')],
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
    ? `Meta de arrecadação do mês sem definição; arrecadado ${fmtMoney(dashboard.goal.captured)}.`
    : `Meta de arrecadação do mês: ${fmtMoney(dashboard.goal.captured)} de `
      + `${fmtMoney(dashboard.goal.amount)} `
      + `(${Math.round((dashboard.goal.progress ?? 0) * 100)}%).`;
  const spending = dashboard.subsystem_spending.slice(0, 7)
    .map((row) => `- ${row.subsystem_name}: ${fmtMoney(row.total)} `
      + `acumulado em ${dashboard.year}`)
    .join('\n');
  const fundraising = (dashboard.subsystem_fundraising ?? []).slice(0, 7)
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
    + (spending ? `\n\nGastos por subsistema:\n${spending}` : '')
    + (fundraising
      ? `\n\nArrecadação por subsistema:\n${fundraising}` : '');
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
  const recent = [...tx].sort((a, b) =>
    b.created_at.localeCompare(a.created_at)).slice(0, 8);
  return {
    tool: 'financeiro',
    markdown: aggregate + capNote(tx.length, 'lançamentos financeiros'),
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
    const types = sponsorTypes(
      sponsor, data.sponsorship_contributions ?? [])
      .map((t) => sponsorTypeLabel(t));
    const plan = planOfSponsor(sponsor, data.sponsorship_plans ?? []);
    const checklist = (data.sponsor_plan_counterparties ?? [])
      .filter((item) => item.sponsor_id === sponsor.id);
    const pending = checklist.filter(
      (item) => item.status === 'pendente').length;
    return `- **${sponsor.name}**: ${sponsorStatusLabel(sponsorStatus(sponsor))}`
      + (plan ? ` · Plano ${plan.name}` : ' · sem plano vinculado')
      + (types.length
        ? ` · fornece ${types.join(', ').toLowerCase()}`
        : ' · tipos de patrocínio não informados')
      + (kinds.length ? ` · apoios: ${kinds.join(', ')}` : ' · apoio não registrado')
      + (checklist.length
        ? ` · contrapartidas do plano: ${pending} pendentes de ${checklist.length}`
        : '');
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
      + `${summary.contrapartidasEntregues} entregues.`
      + ' Planos: ' + sponsorshipPlanSummaries({
        plans: data.sponsorship_plans ?? [],
        sponsors: data.sponsors,
        checklist: data.sponsor_plan_counterparties ?? [],
      }).map((row) => `${row.plan.name} ${row.empresas}`).join(', ')
      + ' empresas.' + valueLine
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
  for (const i of data.ideas) {
    const status = effectiveRicStatus(i);
    byStatus.set(status, (byStatus.get(status) ?? 0) + 1);
  }
  const shown = [...data.ideas]
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 8);
  const describe = (i: HubData['ideas'][number]) => {
    const parts = [RIC_STATUS_LABELS[effectiveRicStatus(i)]];
    if (i.change_type) parts.push(RIC_CHANGE_TYPE_LABELS[i.change_type]);
    if ((i.impact_categories ?? []).length) {
      parts.push(i.impact_categories!
        .map((impact) => RIC_IMPACT_LABELS[impact]).join(', '));
    }
    if (i.estimated_cost != null) {
      parts.push(`custo estimado R$ ${i.estimated_cost}`);
    }
    if (ricAging(i) === 'aviso') parts.push('perto de virar velha');
    return parts.join(' · ');
  };
  return {
    tool: 'ideias',
    markdown: (data.ideas.length
      ? `### Repositório de Ideias (${data.ideas.length})\n\n`
        + [...byStatus.entries()]
          .map(([s, n]) => `- ${RIC_STATUS_LABELS[s as keyof typeof RIC_STATUS_LABELS] ?? s}: ${n}`)
          .join('\n')
        + '\n\n' + shown.map((i) => `- **#${i.ric_number ?? 's/n'} ${i.title}**: ${describe(i)}`).join('\n')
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
  { tool: 'financeiro', re: /(financeir|receita|arrecadac|despesa|saldo|orcamento)/ },
  { tool: 'compras', re: /(compra|solicitac|aprovac|cotac)/ },
  { tool: 'estoque', re: /(estoque|peca|item|parafuso|rolamento|pastilha|tubo|disponivel|saldo de)/ },
  { tool: 'mapa', re: /(mapa|dependencia|dependente|gargalo|caminho critico|impacto|bloqueia|quem trava|travando o carro|nao pode atrasar)/ },
  { tool: 'tarefas', re: /(tarefa|atividade|minhas|atrasad|bloquead|prazo|pendencia|o que falta)/ },
  { tool: 'cronogramas', re: /(cronograma|data alvo|marco de integracao|folga|frente atrasada|compromisso da semana|sem responsavel|carro fica pronto)/ },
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
  cronogramas: (d) => toolCronogramas(d),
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
