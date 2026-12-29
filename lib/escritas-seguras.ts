// Escritas seguras (frente cliente/CalangoGPT/mapa, 2026-12-25).
// Lógica pura compartilhada por store, mapa, CalangoGPT e CAD, sem
// dependência de React nem do Supabase, para ser testável em
// scripts/test-escritas-seguras.mjs.
//
// Problema que isto fecha: sob RLS, um update/delete sem permissão
// (ou sobre registro já excluído) volta SEM erro e com zero linhas
// afetadas. Tratar isso como sucesso mostrava toast de êxito e
// aplicava estado local que o banco nunca gravou. A regra aqui é
// exigir exatamente 1 linha confirmada pela resposta (.select('id'))
// antes de qualquer efeito local.

/** Mensagem única de zero linhas, em português e sem travessão. */
export function zeroRowsMessage(action: 'salvar' | 'excluir'): string {
  return action === 'excluir'
    ? 'Nada foi excluído: o banco não confirmou nenhuma linha. '
      + 'O registro pode já ter sido excluído ou você pode não ter '
      + 'permissão para excluí-lo. Recarregue a página e tente de novo.'
    : 'Nada foi gravado: o banco não confirmou nenhuma linha. '
      + 'O registro pode ter sido excluído ou você pode não ter '
      + 'permissão para alterá-lo. Recarregue a página e tente de novo.';
}

/** Confere a resposta de um update/delete com .select('id'): sucesso
 *  só com exatamente 1 linha. Devolve a mensagem de erro ou null. */
export function exactlyOneAffected(
  rows: readonly unknown[] | null | undefined,
  action: 'salvar' | 'excluir',
): string | null {
  if (Array.isArray(rows) && rows.length === 1) return null;
  if (Array.isArray(rows) && rows.length > 1) {
    return 'A escrita atingiu mais de um registro e foi tratada como '
      + 'falha. Recarregue a página e confira o estado antes de repetir.';
  }
  return zeroRowsMessage(action);
}

// ---------------------------------------------------------------------------
// Reindexação do conhecimento: inserir antes de apagar, nunca o contrário.
// Apagar primeiro deixava a base vazia ou parcial se a inserção falhasse
// no meio (a reindexação automática ao abrir a aba podia degradar o
// retrato sozinha). Aqui os chunks novos entram e são confirmados um a
// um; só com todos gravados os antigos substituídos saem. Falha em
// qualquer inserção para a remoção: o retrato anterior continua
// utilizável (pode coexistir com duplicados novos, que a próxima
// reindexação limpa pelo plano de diferença) e o resultado declara
// parcial em vez de fingir sincronização completa.
// ---------------------------------------------------------------------------

export interface ReindexOutcome {
  saved: number;
  removed: number;
  failedCreates: number;
  failedDeletes: number;
  /** true quando algo falhou: retrato anterior preservado ou duplicado
   *  temporário, nunca base degradada em silêncio. */
  partial: boolean;
  /** true quando as inserções falharam e nenhuma remoção foi tentada. */
  deletesSkipped: boolean;
}

export async function runKnowledgeReindex<T>(input: {
  toCreate: readonly T[];
  toDeleteIds: readonly string[];
  insert: (chunk: T) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
}): Promise<ReindexOutcome> {
  let saved = 0;
  let failedCreates = 0;
  for (const chunk of input.toCreate) {
    // Sequencial de propósito: cada inserção é confirmada antes da
    // próxima, e a contagem parcial é exata.
    if (await input.insert(chunk)) saved += 1;
    else failedCreates += 1;
  }
  if (failedCreates > 0) {
    return {
      saved, removed: 0, failedCreates, failedDeletes: 0,
      partial: true, deletesSkipped: input.toDeleteIds.length > 0,
    };
  }
  let removed = 0;
  let failedDeletes = 0;
  for (const id of input.toDeleteIds) {
    if (await input.remove(id)) removed += 1;
    else failedDeletes += 1;
  }
  return {
    saved, removed, failedCreates: 0, failedDeletes,
    partial: failedDeletes > 0, deletesSkipped: false,
  };
}

/** Nota da reindexação para a tela, honesta sobre parcial. */
export function reindexNote(
  origin: 'manual' | 'automatica',
  outcome: ReindexOutcome,
  unchanged: number,
  preserved: number,
): string {
  const base = `Reindexação ${origin}: ${outcome.saved} gravados, `
    + `${outcome.removed} removidos, ${unchanged} já certos`
    + `${preserved ? `, ${preserved} preservados sem sua permissão` : ''}.`;
  if (!outcome.partial) return base;
  if (outcome.failedCreates > 0) {
    return `${base} Parcial: ${outcome.failedCreates} trecho(s) não `
      + 'gravaram e nenhum trecho antigo foi removido, para o retrato '
      + 'anterior seguir utilizável. Rode a reindexação de novo.';
  }
  return `${base} Parcial: ${outcome.failedDeletes} trecho(s) antigos `
    + 'não saíram e coexistem com os novos. Rode a reindexação de novo '
    + 'para limpar os duplicados.';
}

// ---------------------------------------------------------------------------
// Prévia do CalangoGPT presa em "confirmada" (claim feito, fechamento
// não gravado: queda do servidor, rede ou erro na escrita final).
// Recuperação segura: prévia antiga NUNCA reexecuta. A reconciliação
// procura a evidência da execução (targetId gravado no resultado
// intermediário, alvo da atualização já com os valores da prévia ou
// registro criado depois do claim com os campos exatos) e só fecha
// como executada com evidência única. Sem evidência única, o estado é
// indeterminado, declarado, com caminho manual e sem duplicar.
// ---------------------------------------------------------------------------

/** Tempo mínimo em "confirmada" para tratar como presa. A confirmação
 *  normal fecha em segundos; 2 minutos separa corrida legítima de
 *  fechamento perdido sem deixar a pessoa esperando demais. */
export const CONFIRMADA_LEASE_MS = 2 * 60 * 1000;

export type ConfirmadaState = 'recente' | 'antiga';

export function confirmadaState(
  updatedAt: string | null | undefined,
  now = Date.now(),
  leaseMs = CONFIRMADA_LEASE_MS,
): ConfirmadaState {
  const at = updatedAt ? new Date(updatedAt).getTime() : NaN;
  // Sem carimbo legível não dá para provar que é recente: trata como
  // antiga e reconcilia (reconciliar nunca reexecuta, é o lado seguro).
  if (Number.isNaN(at)) return 'antiga';
  return now - at >= leaseMs ? 'antiga' : 'recente';
}

export const CONFIRMADA_RECENTE_MESSAGE =
  'Esta prévia está sendo confirmada agora. Aguarde alguns instantes e '
  + 'confira o estado de novo. Não gere outra prévia igual: isso pode '
  + 'duplicar a ação.';

export function confirmadaIndeterminadaMessage(href: string): string {
  return 'Estado indeterminado: esta prévia foi confirmada, mas o '
    + 'fechamento não foi gravado e não foi possível provar se a ação '
    + 'executou. Nada foi reexecutado, para não duplicar. Confira o '
    + `registro no módulo (${href}): se a ação já estiver lá, ignore `
    + 'esta prévia; se não estiver, faça a ação manualmente pelo '
    + 'módulo em vez de confirmar de novo.';
}

// Campos voláteis fora da comparação de evidência: carimbos gerados na
// hora da descrição/execução nunca batem com o registro gravado.
const VOLATILE_FIELDS = new Set(['updated_at', 'completed_at', 'created_at']);

function fieldMatches(expected: unknown, actual: unknown): boolean {
  if (expected === undefined) return true;
  if (expected === null || actual === null || actual === undefined) {
    return expected === (actual ?? null);
  }
  if (Array.isArray(expected) || Array.isArray(actual)) {
    return JSON.stringify(expected) === JSON.stringify(actual);
  }
  if (typeof expected === 'number' || typeof actual === 'number') {
    return Number(expected) === Number(actual);
  }
  // Datas: mesmo instante, grafias diferentes contam como iguais.
  const expectedTime = typeof expected === 'string'
    ? new Date(expected).getTime() : NaN;
  const actualTime = typeof actual === 'string'
    ? new Date(actual).getTime() : NaN;
  if (!Number.isNaN(expectedTime) && !Number.isNaN(actualTime)
    && /^\d{4}-\d{2}-\d{2}/.test(String(expected))) {
    return expectedTime === actualTime;
  }
  return String(expected) === String(actual);
}

/** O registro gravado carrega todos os campos esperados da prévia?
 *  Usado para o alvo de atualização e para candidatos de criação. */
export function recordMatchesExpected(
  expected: Record<string, unknown>,
  actual: Record<string, unknown> | null | undefined,
): boolean {
  if (!actual) return false;
  return Object.entries(expected)
    .filter(([key, value]) => value !== undefined && !VOLATILE_FIELDS.has(key))
    .every(([key, value]) => fieldMatches(value, actual[key]));
}

/** Candidatos de uma criação presa: registros com os campos exatos da
 *  prévia, criados a partir do claim (com folga de relógio). Só um
 *  candidato único é evidência; zero ou vários é indeterminado. */
export function creationCandidates(
  expected: Record<string, unknown>,
  rows: readonly Record<string, unknown>[],
  claimedAt: string | null | undefined,
): Record<string, unknown>[] {
  const claimTime = claimedAt ? new Date(claimedAt).getTime() : NaN;
  const floor = Number.isNaN(claimTime) ? null : claimTime - 5000;
  return rows.filter((row) => {
    if (floor !== null) {
      const created = row.created_at
        ? new Date(String(row.created_at)).getTime() : NaN;
      if (Number.isNaN(created) || created < floor) return false;
    }
    return recordMatchesExpected(expected, row);
  });
}

/** Extrai o targetId do resultado gravado (intermediário ou final). */
export function resultTargetId(result: string | null | undefined): string | null {
  if (!result) return null;
  try {
    const parsed = JSON.parse(result) as { targetId?: unknown };
    return typeof parsed.targetId === 'string' && parsed.targetId
      ? parsed.targetId : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Limpeza de campo com null explícito: undefined é removido pelo store
// (campo não tocado) e nunca limpa vínculo. Quem limpa manda null.
// ---------------------------------------------------------------------------

/** Subsistema: descrição e líder vazios viram null (colunas anuláveis
 *  na migration 0001). Cor inválida não toca o campo. */
export function subsystemEditPatch(form: {
  name: string; description: string; leader_id: string; color: string;
}): {
  name: string; description: string | null;
  leader_id: string | null; color?: string;
} {
  return {
    name: form.name,
    description: form.description.trim() ? form.description : null,
    leader_id: form.leader_id ? form.leader_id : null,
    color: /^#[0-9a-fA-F]{6}$/.test(form.color) ? form.color : undefined,
  };
}

/** Ferramenta: fora de uso limpa o responsável com null; em uso sem
 *  responsável informado também manda null explícito em vez de manter
 *  um responsável antigo invisível. */
export function toolStatusPatch<S extends string>(
  status: S,
  responsibleId: string | null | undefined,
): { status: S; responsible_id: string | null } {
  return {
    status,
    responsible_id: status === 'em_uso' ? (responsibleId ?? null) : null,
  };
}

/** Lembrete: reabrir limpa done_at com null explícito; concluir grava
 *  o carimbo. */
export function reminderDonePatch(
  isDone: boolean,
  nowIso: string,
): { is_done: boolean; done_at: string | null } {
  return { is_done: isDone, done_at: isDone ? nowIso : null };
}

// ---------------------------------------------------------------------------
// Nome do registro para confirmação de exclusão: primeira coluna com
// valor legível ou campos de nome conhecidos. Sem nome, devolve null e
// o modal usa o texto genérico declarado.
// ---------------------------------------------------------------------------

const NAME_FIELDS = [
  'title', 'name', 'full_name', 'label', 'description', 'content',
];

const INTERNAL_VALUE = /^(data:|https?:\/\/|\/|.*\.(webp|png|jpe?g|gif|svg|pdf)$)/i;
const UUID_VALUE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Valor interno (caminho de arquivo, UUID, URL, data URL) nunca é
 *  nome de registro: a auditoria de 2026-12-28 viu botão de foto de
 *  protótipo anunciado pelo nome do arquivo da capa. */
function isHumanName(value: string): boolean {
  return !INTERNAL_VALUE.test(value) && !UUID_VALUE.test(value)
    && !value.includes('/');
}

export function recordDisplayName(
  row: Record<string, unknown> | null | undefined,
  preferredKey?: string,
): string | null {
  if (!row) return null;
  // Nome conhecido primeiro; a coluna preferida só entra se for
  // texto humano, nunca caminho de foto ou id interno.
  const keys = [...NAME_FIELDS, ...(preferredKey ? [preferredKey] : [])];
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'string' && value.trim()
      && isHumanName(value.trim())) {
      const trimmed = value.trim();
      return trimmed.length > 90 ? `${trimmed.slice(0, 87)}...` : trimmed;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
  }
  return null;
}
