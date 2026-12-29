// Apresentação e limites do CalangoGPT (OR7: separado de
// lib/cali.ts): markdown seguro, custo honesto, citações, limites,
// estado da base indexada e sugestões contextuais.

import { type AiCitation, type AiDraft, type AiKnowledgeChunk, type AiSpecialty, type HubData, type Permission } from './types';
import { CaliActor, normalizeText, redactSensitive } from './cali-base';
import { buildKnowledgeIndex } from './cali-ferramentas';


// ---------------------------------------------------------------------------
// Markdown seguro (sem HTML/JS do modelo): parse para blocos renderizáveis
// ---------------------------------------------------------------------------

export type MarkdownBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: { text: string; level: number }[]; ordered: boolean }
  | { type: 'quote'; text: string }
  | { type: 'code'; text: string; language?: string }
  | { type: 'table'; headers: string[]; rows: string[][] };

/** Remove HTML bruto: o renderizador só cria elementos próprios a partir
 *  destes blocos, então <script>/<img onerror> do modelo viram texto.
 *  Só tag de verdade sai: comparação matemática legítima como
 *  "massa < 10 kg e folga > 2 mm" continua texto (G1). */
export function stripRawHtml(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^>]*)?\/?>/g, '');
}

export function parseMarkdownSafe(source: string): MarkdownBlock[] {
  // Imagem e nota de rodapé (G6): imagem do modelo nunca carrega
  // arquivo externo na conversa; vira texto com o alternativo
  // declarado. Nota vira texto comum, sem âncora inventada.
  const normalized = stripRawHtml(source)
    .replace(/!\[([^\]]*)\]\([^)]+\)/g,
      (_m, alt: string) => `[imagem não carregada${alt ? `: ${alt}` : ''}]`)
    .replace(/^\[\^[^\]]+\]:\s*/gm, 'Nota: ')
    .replace(/\[\^[^\]]+\]/g, '');
  const lines = normalized.split('\n');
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
      const items: { text: string; level: number }[] = [];
      while (i < lines.length
        && (/^\s*[-*]\s+/.test(lines[i]) || /^\s*\d+\.\s+/.test(lines[i]))) {
        const indent = lines[i].match(/^\s*/)?.[0].length ?? 0;
        items.push({
          text: lines[i].replace(/^\s*(?:[-*]|\d+\.)\s+/, ''),
          level: Math.min(3, Math.floor(indent / 2)),
        });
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
  /** 'nao-verificado' (G1): a leitura do status falhou no cliente.
   *  Não é modo local confirmado nem custo zero declarado: é falta
   *  de verificação, e a interface declara assim. */
  mode: 'local' | 'provedor' | 'nao-verificado';
  provider?: CaliProviderSlug;
  model?: string;
  /** Pesquisa externa pronta para uso: ligada no servidor, com chave
   *  e preço próprio. Sem preço, desligada de forma declarada (G4). */
  externalSearchConfigured: boolean;
  /** Embeddings prontos para uso: modelo e preço próprio. Sem preço,
   *  desligados de forma declarada e a busca textual segue (G4). */
  embeddingsConfigured: boolean;
  /** Preço do provedor principal configurado. Sem preço, o provedor
   *  bloqueia na reserva e o modo local segue (fail-closed). */
  providerPriceConfigured?: boolean;
  /** Fallbacks autorizados com preço próprio, elegíveis na reserva.
   *  Fallback sem preço próprio nunca é usado. */
  fallbackConfigured?: number;
  /** Fallbacks autorizados mas sem preço próprio: declarados e fora
   *  de uso até a equipe configurar a tarifa deles. */
  fallbackWithoutPrice?: number;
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
  'Provedor ligado: a pergunta que você digita e o anexo que você '
  + 'cola vão como você escreveu para o provedor configurado pela '
  + 'equipe, junto dos registros necessários já filtrados pela sua '
  + 'permissão e sem dado sensível de membros. Não cole dado '
  + 'sensível na pergunta nem no anexo. A pergunta também fica no '
  + 'seu histórico. Conversas e memórias podem ser excluídas (LGPD).';

/** Declaração do estado de hoje, sem provedor (G4): a interface diz
 *  que nada sai e o que muda quando a equipe ligar um provedor. */
export const LOCAL_PROCESSING_NOTICE =
  'Hoje o modo é local: nenhuma pergunta, anexo ou registro sai do '
  + 'Calangoverso e o custo é zero. Se a equipe ligar um provedor, '
  + 'a pergunta digitada e o anexo colado passam a ir para esse '
  + 'provedor, e esta tela declara isso antes do envio.';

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
  // Extração tem permissão própria gravada na fonte e no trecho
  // (0065): este mapa não fixa uma para ela.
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
    case 'extracao': return source.status === 'conferida';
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
  extracao: '/cali?aba=base-indexada',
};

/** Aba da fonte indexada, para resultado de busca sempre linkar a
 *  origem (G1). Tipo desconhecido cai na própria base. */
export function knowledgeSourceHref(sourceType: string): string {
  return KNOWLEDGE_HREF[sourceType] ?? '/cali?aba=base-indexada';
}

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

export const SUGGESTION_CATALOG: SuggestionDef[] = [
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
  { question: 'Quem está em cada subsistema?', permission: 'members.view_directory', generic: 12,
    modules: { equipe: { specialty: 'geral', order: 0 } } },
  { question: 'Como está o cronograma macro e a semana?', permission: 'projects.view',
    modules: { projetos: { specialty: 'gestao', order: 5 } } },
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
  { question: 'Quais lembretes meus estão vencidos?', permission: 'dashboard.view',
    modules: { inicio: { specialty: 'gestao', order: 5 }, lembretes: { specialty: 'gestao', order: 0 } } },
  { question: 'Qual é a versão do regulamento e os tópicos por subsistema?', permission: 'dashboard.view',
    modules: { regulamento: { specialty: 'competicao', order: 0 }, competicoes: { specialty: 'competicao', order: 3 } } },
  { question: 'Qual é a temporada atual, a próxima e as datas pendentes?', permission: 'dashboard.view',
    modules: { prototipos: { specialty: 'gestao', order: 0 }, competicoes: { specialty: 'competicao', order: 4 }, administracao: { specialty: 'gestao', order: 1 } } },
  { question: 'Quantas peças associadas do CAD estão nomeadas, genéricas e sem nome?', permission: 'engineering.view',
    modules: { cad: { specialty: 'engenharia', order: 0 }, documentacao: { specialty: 'engenharia', order: 3 } } },
  { question: 'Quais ferramentas estão em manutenção ou comigo?', permission: 'workshop.view',
    modules: { oficina: { specialty: 'engenharia', order: 0 }, estoque: { specialty: 'engenharia', order: 4 } } },
  { question: 'Quais validações estão pendentes e quais não conformidades estão abertas?', permission: 'quality.view',
    modules: { testes: { specialty: 'engenharia', order: 0 } } },
  { question: 'Quem lidera cada subsistema e quais estão sem líder?', permission: 'subsystems.view',
    modules: { equipe: { specialty: 'gestao', order: 1 }, prototipos: { specialty: 'gestao', order: 1 } } },
  { question: 'Qual é o protótipo mais recente, status e especificações?', permission: 'prototypes.view',
    modules: { prototipos: { specialty: 'engenharia', order: 2 } } },
  { question: 'O que eu retirei do estoque e ainda não devolvi?', permission: 'inventory.view',
    modules: { estoque: { specialty: 'engenharia', order: 5 }, inicio: { specialty: 'geral', order: 6 } } },
  { question: 'Quais compras têm risco de entrega ou estão sem data?', permission: 'purchases.view',
    modules: { financeiro: { specialty: 'financeiro', order: 3 }, projetos: { specialty: 'gestao', order: 6 } } },
  { question: 'Como está o cronograma C1 a C5, com linha de base e WIP?', permission: 'projects.view',
    modules: { projetos: { specialty: 'gestao', order: 7 } } },
  { question: 'Quem faz aniversário nos próximos 7 dias?', permission: 'members.view_directory',
    modules: { equipe: { specialty: 'geral', order: 3 }, inicio: { specialty: 'geral', order: 7 } } },
  { question: 'Quantos cadastros e solicitações de cargo aguardam na administração?', permission: 'members.approve',
    modules: { administracao: { specialty: 'gestao', order: 0 } } },
  { question: 'Quais ideias do RIC estão velhas e o que falta no checklist?', permission: 'dashboard.view',
    modules: { ideias: { specialty: 'inovacao', order: 1 } } },
  { question: 'Quais eventos, tarefas com prazo e marcos vêm aí?', permission: 'calendar.view',
    modules: { inicio: { specialty: 'competicao', order: 8 }, competicoes: { specialty: 'competicao', order: 5 } } },
  { question: 'Quais patrocínios estão em negociação e quais contrapartidas vencem?', permission: 'dashboard.view',
    modules: { patrocinios: { specialty: 'gestao', order: 0 }, financeiro: { specialty: 'financeiro', order: 4 } } },
  { question: 'Quais patrocínios estão ativos, por plano e tipo de apoio?', permission: 'dashboard.view',
    modules: { patrocinios: { specialty: 'gestao', order: 1 } } },
];

/** Rótulo de tela ou pathname -> chave de módulo das sugestões. Só texto
 *  genérico da tela; nenhum dado de registro entra na sugestão. */
export function caliModuleKey(hint: string | null | undefined): string | null {
  if (!hint) return null;
  const h = normalizeText(hint);
  // Fora por desenho (G6): tela sem sugestão declarada em
  // lib/cali-cobertura.ts resolve para nenhuma sugestão, em vez de
  // herdar a do hub vizinho. Base indexada vem antes: ela tem
  // sugestão própria pelo módulo de documentação.
  if (/(base indexada)/.test(h)) return 'documentacao';
  if (/(piloto|seletivo|candidato|\bnaab\b|configurac|calangogpt|assinatura|para assinar|meus documentos|coletas|modelos)/.test(h)) {
    return null;
  }
  const rules: [string, RegExp][] = [
    ['regulamento', /(regulamento)/],
    ['lembretes', /(lembrete)/],
    ['cad', /(modelo cad|\bcad\b)/],
    ['testes', /(testes|validac|nao conformidade)/],
    ['oficina', /(ferramenta|oficina\s*$)/],
    ['administracao', /(administracao|status da plataforma)/],
    ['financeiro', /(financeir|compras)/],
    ['patrocinios', /(patrocinio)/],
    ['estoque', /(estoque)/],
    ['oficina', /(oficina)/],
    ['mapa', /(mapa|dependencia)/],
    ['prototipos', /(prototipo|subsistema)/],
    ['documentacao', /(document|engenharia|conhecimento|academy|base indexada)/],
    ['competicoes', /(competic|temporada)/],
    ['projetos', /(projeto|cronograma|atividade|minha area|meu subsistema)/],
    ['ideias', /(ideia|ric)/],
    ['equipe', /(equipe|membro)/],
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
