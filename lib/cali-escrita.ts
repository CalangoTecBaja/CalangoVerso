// Escrita, memória e rascunhos do CalangoGPT (OR7: separado de
// lib/cali.ts): prévia, confirmação por hash, idempotência, memória
// com aprovação humana e briefings para revisão.

import { resolveFinanceDashboard } from './financeiro';
import { fmtDate, fmtDateTime, fmtMoney } from './format';
import { displayName } from './members';
import { visibleMembers } from './conta-oculta';
import { singleRoleSlug } from './permissions';
import { derivedProjectStatus, projectProgress } from './projects';
import { groupEntryResults } from './provas-competicao';
import {
  currentSeasonResolution, prototypeSeasonLabel, seasonLabel,
} from './seasons';
import { regulationSource } from './regulamento';
import { dependencyState, isTaskOverdue } from './schedule';
import { TASK_STATUS_LABELS, type AiActionRun, type AiCard, type AiMemory, type AiMemoryScope, type HubData, type Permission, type Task } from './types';
import { CALI_LIMITS, CaliActor, CaliContextRef, containsSensitivePattern, contextProjectIds, contextSubsystemIds, normalizeText, redactSensitive } from './cali-base';
import { WRITE_TOOLS, capNote, taskLine } from './cali-ferramentas';
import { SUGGESTION_CATALOG, contextualSuggestions } from './cali-apresentacao';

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

/** Tipos de entidade que o contrato da relação do mapa promete
 *  (lib/cali-contract.ts) e a permissão do módulo dono de cada um.
 *  Relação só nasce entre registros que quem confirma pode abrir:
 *  existência e nome de registro fora do acesso não vazam pela prévia. */
export const RELATION_ENTITY_TYPES: {
  type: string; label: string; permission: Permission;
}[] = [
  { type: 'prototipo', label: 'Protótipo', permission: 'prototypes.view' },
  { type: 'subsistema', label: 'Subsistema', permission: 'subsystems.view' },
  { type: 'projeto', label: 'Projeto', permission: 'projects.view' },
  { type: 'tarefa', label: 'Atividade', permission: 'projects.view' },
  { type: 'marco', label: 'Marco', permission: 'projects.view' },
  { type: 'item_estoque', label: 'Item de estoque', permission: 'inventory.view' },
  { type: 'documento', label: 'Documento', permission: 'engineering.view' },
  { type: 'compra', label: 'Compra', permission: 'purchases.view' },
  { type: 'membro', label: 'Membro (diretório)', permission: 'members.view_directory' },
  { type: 'competicao', label: 'Competição', permission: 'competitions.view' },
  { type: 'validacao', label: 'Validação', permission: 'quality.view' },
];

export function relationEntityPermission(
  type: string | undefined,
): Permission | null {
  return RELATION_ENTITY_TYPES.find((x) => x.type === type)?.permission
    ?? null;
}

/** Nome real da entidade de uma relação do mapa, ou null se o tipo não
 *  é suportado ou o registro não existe. Cobre todos os tipos do
 *  contrato (G3): marco é atividade marcada como marco, membro é só
 *  nome de exibição do diretório, nunca dado sensível. */
export function relationEntityName(
  data: HubData, type: string | undefined, id: string | undefined,
): string | null {
  if (!type || !id) return null;
  switch (type) {
    case 'tarefa': return data.tasks.find((t) => t.id === id)?.title ?? null;
    case 'marco': return data.tasks
      .find((t) => t.id === id && t.is_milestone)?.title ?? null;
    case 'projeto': return data.projects.find((x) => x.id === id)?.name ?? null;
    case 'documento': return data.documents.find((x) => x.id === id)?.title ?? null;
    case 'subsistema': return data.subsystems.find((x) => x.id === id)?.name ?? null;
    case 'prototipo': return data.prototypes.find((x) => x.id === id)?.name ?? null;
    case 'competicao': return data.competitions.find((x) => x.id === id)?.name ?? null;
    case 'item_estoque': return data.inventory_items
      .find((x) => x.id === id)?.name ?? null;
    case 'compra': return data.purchase_requests
      .find((x) => x.id === id)?.title ?? null;
    case 'validacao': return data.validation_records
      .find((x) => x.id === id)?.title ?? null;
    case 'membro': {
      const member = data.members.find((x) => x.id === id);
      return member ? displayName(member) : null;
    }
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
      const permission = relationEntityPermission(type);
      // Compra: quem só solicita também abre as próprias no módulo;
      // a relação exige a leitura ampla, sem expor compra alheia.
      if (!permission || !actor.has(permission)
        || !relationEntityName(data, type, id)) {
        return 'Entidade da relação não encontrada, tipo não suportado '
          + 'ou fora do seu acesso.';
      }
    }
    if (payload.source_type === payload.target_type
      && payload.source_id === payload.target_id) {
      return 'Relação de uma entidade com ela mesma não faz sentido.';
    }
  }
  if (tool === 'criar_lembrete' && !payload.due_at) {
    // Lembrete sem data não nasce hoje em silêncio, como o evento.
    return 'Informe a data e a hora do lembrete. Sem data, nenhum '
      + 'lembrete é criado: ele não nasce hoje automaticamente.';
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
    if (tool === 'criar_lembrete') {
      lines.push('Dono: só você. Lembrete é individual: ninguém mais '
        + 'lê, nem Capitania, Vice-capitania ou selo de administrador.');
    } else if ('subsystem_id' in payload || tool !== 'comunicado_rascunho') {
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
    case 'criar_lembrete':
      lines.push(
        `Vence em: ${payload.due_at ? fmtDateTime(String(payload.due_at)) : 'sem data'}`,
        'Situação inicial: pendente.',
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
    | 'knowledge_articles' | 'reminders';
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
        href: '/projetos?aba=mapa-dependencias',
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
    case 'criar_lembrete': {
      if (!payload.due_at
        || Number.isNaN(new Date(String(payload.due_at)).getTime())) {
        throw new Error(
          'Lembrete sem data e hora: nada foi criado. Gere uma nova prévia com a data.');
      }
      return {
        collection: 'reminders', kind: 'add',
        href: '/inicio?aba=lembretes',
        // Resumo sem o título: lembrete é individual e o resumo vai
        // para auditoria e mensagem, sem conteúdo do lembrete.
        summary: 'Lembrete próprio criado.',
        record: {
          title: payload.title,
          notes: payload.description ?? undefined,
          due_at: payload.due_at,
          owner_id: me ?? undefined,
          assignee_id: me ?? undefined,
          created_by: me ?? undefined,
          is_done: false,
        },
      };
    }
    default:
      throw new Error(`Ferramenta de escrita desconhecida: ${tool}`);
  }
}

/** Intenção de escrita na pergunta (modo local, G3): cobre as 11
 *  ferramentas de escrita por frase. Só extrai título e, quando a
 *  frase declara, status, prioridade ou o outro lado da relação; o
 *  resto é preenchido e conferido na prévia. Nunca executa direto da
 *  frase, nunca presume data, valor ou registro: alvo ambíguo ou
 *  campo obrigatório faltando abre o formulário Pedir ação declarado. */
export interface WriteIntent {
  tool: string;
  title: string;
  /** Atualizar atividade: status declarado na frase. */
  status?: string;
  /** Atualizar atividade: prioridade declarada na frase. */
  priority?: string;
  /** Relação do mapa: nome do outro lado, para resolver na conversa. */
  targetTitle?: string;
}

export function detectWriteIntent(question: string): WriteIntent | null {
  const q = normalizeText(question);
  const grab = (re: RegExp) => {
    const m = question.match(re);
    return m?.[1]?.trim().replace(/[."]+$/, '') ?? '';
  };
  // Relação do mapa: "relacionar X com Y no mapa", "ligar X a Y".
  if (/(relacionar|ligar|conectar|sugerir relacao|criar relacao)/.test(q)
    && /(mapa|relacao|dependencia)/.test(q)) {
    const m = question.match(
      /(?:relacionar|ligar|conectar)\s+(.+?)\s+(?:com|a|ao|à)\s+(.+?)(?:\s+no mapa|\s+na relacao)?[.]?$/i);
    return {
      tool: 'sugerir_relacao_mapa',
      title: m?.[1]?.trim() ?? '',
      targetTitle: m?.[2]?.trim().replace(/[."]+$/, '') ?? '',
    };
  }
  // Atualizar atividade: concluir, reabrir, bloquear, prioridade.
  const statusByPhrase: [RegExp, string][] = [
    [/(concluir|como concluida|como concluido|dar como feita|finalizar)/, 'concluido'],
    [/(reabrir|voltar para a fazer)/, 'a_fazer'],
    [/(bloquear|como bloqueada|como bloqueado)/, 'bloqueado'],
    [/(comecar|iniciar|em andamento)/, 'em_andamento'],
    [/(mandar para revisao|em revisao)/, 'em_revisao'],
  ];
  const priorityMatch = q.match(
    /prioridade (baixa|media|alta|critica)/);
  if (/(atualizar|alterar|mudar|concluir|reabrir|bloquear|finalizar|comecar|iniciar|marcar|colocar|mandar)/.test(q)
    && /(atividade|tarefa)/.test(q)
    && (statusByPhrase.some(([re]) => re.test(q)) || priorityMatch
      || /(atualizar|alterar|mudar)/.test(q))) {
    const status = statusByPhrase.find(([re]) => re.test(q))?.[1];
    const title = grab(
      /(?:atividade|tarefa)\s+(?:para\s+|de\s+|:)?(.+?)(?:\s+como\s+|\s+para\s+(?:concluida|bloqueada|em andamento|em revisao|a fazer)|\s+com prioridade|\s+prioridade|$)/i)
      || grab(/(?:concluir|reabrir|bloquear|finalizar)\s+(?:a\s+)?(.+)$/i);
    return {
      tool: 'atualizar_atividade',
      title: title.replace(/^(a|o)\s+/i, ''),
      ...(status ? { status } : {}),
      ...(priorityMatch ? { priority: priorityMatch[1] } : {}),
    };
  }
  if (/(criar|adicionar|novo|nova) (um |uma )?(lembrete)/.test(q)
    || /^me lembre\b/.test(q) || /\bme lembra de\b/.test(q)) {
    return {
      tool: 'criar_lembrete',
      title: grab(/(?:lembrete(?:\s+para|\s+de|:)?|me lembre(?:\s+de)?|me lembra de)\s+(.+)/i),
    };
  }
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
  if (/(criar|escrever|rascunho de|novo) (um )?(comunicado)/.test(q)
    || /comunicado (sobre|de|para)/.test(q)) {
    return {
      tool: 'comunicado_rascunho',
      title: grab(/comunicado(?:\s+sobre|\s+de|\s+para|:)?\s+(.+)/i),
    };
  }
  if (/(criar|escrever|rascunho de|novo) (um )?(documento)/.test(q)) {
    return {
      tool: 'documento_rascunho',
      title: grab(/documento(?:\s+sobre|\s+de|\s+para|:)?\s+(.+)/i),
    };
  }
  if (/(criar|escrever|novo) (um )?artigo/.test(q)
    || /artigo (na base|de conhecimento|sobre)/.test(q)) {
    return {
      tool: 'artigo_base',
      title: grab(/artigo(?:\s+na base(?:\s+de conhecimento)?|\s+de conhecimento|\s+sobre|\s+de|:)?\s+(.+)/i),
    };
  }
  if (/(proposta|ideia) (para o ric|no ric|de melhoria)/.test(q)
    || /(criar|adicionar|nova) (uma )?(ideia|proposta)/.test(q)) {
    return { tool: 'proposta_ric', title: grab(/(?:proposta|ideia)(?:\s+para o ric|\s+no ric)?(?:\s+de|:)?\s+(.+)/i) };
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
/** Desarquivar e reabrir segundo a 0067: só quem propôs, de
 *  arquivada ou rejeitada, com motivo, voltando a pendente para nova
 *  aprovação de outra pessoa. Nunca direto para aprovada. */
export function canReopenMemory(
  actor: CaliActor,
  memory: Pick<AiMemory, 'owner_id' | 'status'>,
): boolean {
  const me = actor.member?.id;
  return Boolean(me && memory.owner_id === me
    && (memory.status === 'arquivada' || memory.status === 'rejeitada'));
}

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

export interface DraftGenerationOptions {
  /** Coleções preguiçosas já carregadas na sessão. Sem a lista, o
   *  chamador declara que o dado em memória é o retrato completo
   *  (demo e teste); com a lista, seção cuja coleção não carregou
   *  declara a falta em vez de contar vazio como zero (G6). */
  loadedCollections?: readonly string[];
}

function draftSections(
  data: HubData, actor: CaliActor, scope: DraftScope, missing: string[],
  opts: { periodDays?: number; now?: number } & DraftGenerationOptions = {},
): string[] {
  const loaded = opts.loadedCollections
    ? new Set(opts.loadedCollections) : null;
  const notLoaded = (collection: string, title: string): string | null => {
    if (!loaded || loaded.has(collection)) return null;
    missing.push(`${title} não incluído: coleção ${collection} `
      + 'ainda não carregada nesta sessão.');
    return `## ${title}\nNão incluído: os registros desta seção `
      + 'ainda não foram carregados nesta sessão. Abra a aba dona '
      + 'e gere de novo; vazio aqui não significa zero.';
  };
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
    const without = dashboard
      .subsystem_spending_without_subsystem_total > 0
      ? `; sem subsistema, fora do ranking, `
        + fmtMoney(dashboard
          .subsystem_spending_without_subsystem_total)
        + ` de ${fmtMoney(dashboard.subsystem_spending_total)} `
        + 'de despesas no ano'
      : '';
    return `- Saldo em caixa ${fmtMoney(dashboard.balance)}; `
      + `meta de arrecadação do mês ${dashboard.goal.amount === null
        ? 'sem definição' : fmtMoney(dashboard.goal.amount)} `
      + `(arrecadado ${fmtMoney(dashboard.goal.captured)}); `
      + `despesas da semana ${fmtMoney(dashboard.week_expenses.total)}; `
      + `contas a pagar ${fmtMoney(dashboard.payables.total)}`
      + (spending || without
        ? `\n- Gastos por subsistema em ${dashboard.year}: `
          + `${spending || 'nenhum com subsistema'}${without}`
        : '')
      + (actor.has('finance.view')
        ? capNote(data.financial_transactions.length, 'lançamentos financeiros')
        : '\n- Lançamentos individuais restritos: só agregados acima.');
  }));
  sections.push(gatedSection(
    actor, missing, 'Membros', 'members.view_directory', () => {
      const active = visibleMembers(data.members, actor.member?.id)
        .filter((m) => m.status === 'ativo'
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
  // Áreas novas no briefing e no relatório (G6): a revisão apontou
  // rascunho sem mapa, cronogramas, RIC, regulamento, lembretes,
  // CAD e patrocínios. Cada seção tem a permissão do módulo dono,
  // declara coleção não carregada e nunca lê contato, valor sem
  // acesso completo, lembrete alheio ou regra do PDF sem extração.
  sections.push(gatedSection(actor, missing, 'Cronogramas', 'projects.view', () => {
    const marcos = data.schedule_milestone_catalog ?? [];
    const baselines = data.project_baselines ?? [];
    const wip = data.subsystem_wip_limits ?? [];
    return `- Marcos de integração no catálogo: ${marcos.length}\n`
      + `- Linhas de base registradas: ${baselines.length}\n`
      + `- Limites de WIP por subsistema: ${wip.length}\n`
      + '- Detalhe C1 a C5, escorregamento e risco de compra ficam '
      + 'na ferramenta de cronogramas e na aba Projetos.';
  }));
  sections.push(gatedSection(actor, missing, 'Mapa de Dependências',
    'engineering.view', () => {
      const relations = data.entity_relationships ?? [];
      return `- Relações cadastradas: ${relations.length} `
        + '(sem recorte de subsistema nesta contagem)\n'
        + '- Gargalo e sequência que não pode atrasar ficam na '
        + 'ferramenta do mapa, derivados das dependências.';
    }));
  sections.push(gatedSection(actor, missing, 'RIC', 'dashboard.view', () => {
    const ideas = data.ideas.filter((x) => inScope(scope, x));
    const waiting = ideas.filter((x) => x.status === 'em_espera');
    const old = ideas.filter((x) => x.status === 'velha'
      || (x.waiting_since
        && now - new Date(x.waiting_since).getTime() > 30 * 86400000));
    return `- Ideias no escopo: ${ideas.length}; em espera: `
      + `${waiting.length}; velhas: ${old.length}`
      + (waiting.length
        ? `\n${waiting.slice(0, 5).map((x) => `- #${x.ric_number ?? 's/n'} ${x.title}`).join('\n')}`
        : '\n- Nenhuma ideia em espera neste escopo.')
      + capNote(data.ideas.length, 'ideias do RIC');
  }));
  sections.push(notLoaded('sponsors', 'Patrocínios')
    ?? gatedSection(actor, missing, 'Patrocínios', 'dashboard.view', () => {
      const active = data.sponsors.filter((x) => (x.status ?? x.stage) === 'ativo'
        || x.stage === 'fechado');
      const negotiating = data.sponsors.filter(
        (x) => (x.status ?? x.stage) === 'negociacao');
      const pendingCounterparts = (data.sponsor_plan_counterparties ?? [])
        .filter((x) => x.status === 'pendente').length;
      return `- Ativos: ${active.length}; em negociação: `
        + `${negotiating.length}; contrapartidas pendentes: `
        + `${pendingCounterparts}`
        + (negotiating.length
          ? `\n${negotiating.slice(0, 5).map((x) => `- ${x.name}: em negociação`).join('\n')}`
          : '')
        + '\n- Contato nunca entra; valor só com acesso completo '
        + 'ao Financeiro, na ferramenta de patrocínios.';
    }));
  sections.push(gatedSection(actor, missing, 'Regulamento', 'dashboard.view', () => {
    const source = regulationSource(data.documents);
    return `- Fonte: ${source.title}`
      + `${source.version ? `, versão ${source.version}` : ''}`
      + `${source.hosted ? ', PDF hospedado no site' : ', falta hospedar o PDF no site'}\n`
      + '- Regra do PDF só por extração conferida na Base '
      + 'indexada; sem extração sobre o tema, a falta é declarada '
      + 'e nenhuma regra é resumida daqui.';
  }));
  sections.push(gatedSection(actor, missing, 'Meus lembretes', 'dashboard.view', () => {
    const mine = data.reminders.filter((r) => actor.member
      && (r.owner_id === actor.member.id
        || r.assignee_id === actor.member.id
        || r.created_by === actor.member.id));
    const openMine = mine.filter((r) => !r.is_done && !r.archived_at);
    const overdueMine = openMine.filter(
      (r) => new Date(r.due_at).getTime() < now);
    return `- Seus lembretes abertos: ${openMine.length}; `
      + `vencidos: ${overdueMine.length}. Só contagem, sem título, `
      + 'e lembrete alheio nunca entra.';
  }));
  sections.push(gatedSection(actor, missing, 'Modelo CAD', 'engineering.view', () => {
    if (!data.cad_models) {
      missing.push('Modelo CAD não incluído: coleção do modelo '
        + 'ainda não carregada nesta sessão.');
      return '- Não incluído: o modelo CAD ainda não foi '
        + 'carregado nesta sessão. Abra Engenharia, Modelo CAD, '
        + 'e gere de novo; vazio aqui não significa zero.';
    }
    const current = data.cad_models.filter((m) => m.is_current);
    const links = data.cad_component_links ?? [];
    return `- Modelos cadastrados: ${data.cad_models.length}; `
      + `atuais: ${current.length}; peças associadas: ${links.length}\n`
      + '- Nomeadas, genéricas e sem nome ficam na ferramenta do '
      + 'CAD; a contagem da cena do modelo atual fica na ferramenta do CAD.';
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
  options: DraftGenerationOptions = {},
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
          () => `- Membros ativos: ${visibleMembers(data.members, actor.member?.id)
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
        loadedCollections: options.loadedCollections,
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
  options: DraftGenerationOptions = {},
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
    // T1: verdade de escopo. O recorte por temporada ainda não é
    // aplicado às seções gerais (isso é o T5 da revisão). Este
    // briefing lista só o inventário de temporadas e protótipos e
    // declara o limite, em vez de resumir o período inteiro como se
    // fosse da temporada.
    const resolution = currentSeasonResolution(data.seasons);
    sections.push('## Escopo\n'
      + 'Escopo de temporada ainda não aplicado: este rascunho lista '
      + 'o inventário de temporadas e protótipos, sem filtrar tarefas, '
      + 'financeiro ou competições por temporada. Não leia os números '
      + 'gerais do Calangoverso como números desta temporada.\n'
      + (resolution.season
        ? `Temporada atual: ${seasonLabel(resolution.season)}.`
        : 'Sem temporada atual hoje.'));
    sections.push(gatedSection(actor, missing, 'Temporadas',
      'dashboard.view', () => data.seasons.length
        ? data.seasons.map((x) => `- ${seasonLabel(x)}`).join('\n')
        : '- Nenhuma temporada cadastrada.'));
    sections.push(gatedSection(actor, missing, 'Protótipos por temporada',
      'prototypes.view', () => data.prototypes.length
        ? data.prototypes.map(
            (x) => `- ${prototypeSeasonLabel(x, data.seasons)}: ${x.status}`,
          ).join('\n')
        : '- Nenhum protótipo cadastrado.'));
  } else {
    // Subsistema, projeto e competição: seções completas já filtradas
    // pelo escopo real (competições entram na seção própria).
    sections.push(...draftSections(data, actor, scope, missing, {
      now, loadedCollections: options.loadedCollections,
    }));
  }
  if (scopeKind === 'diario' || scopeKind === 'semanal') {
    sections.push(...draftSections(data, actor, scope, missing, {
      now, loadedCollections: options.loadedCollections,
    }));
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
