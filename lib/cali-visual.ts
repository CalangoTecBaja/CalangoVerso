// CalangoGPT, forma e fluidez (V1 a V4, 2027-01-01): regra de forma
// da resposta, teto de saída proporcional, nome de área em linguagem
// da equipe, cartão só acionável ou com número pedido diferente de
// zero, espera nomeada, chips de continuação e abertura agrupada.
// Módulo puro: nada aqui lê banco, provedor ou permissão nova. Quem
// decide acesso continua sendo a ferramenta e a RLS de quem pergunta;
// aqui só se decide como o que já foi autorizado aparece.

import type { AiCard } from './types';

/** Minúsculas sem acento, para casar pergunta e rótulo. Local de
 *  propósito: este módulo não arrasta a base do CalangoGPT. */
function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// ---------------------------------------------------------------------------
// V1: forma da resposta (entra no prompt ao lado da segurança, sem tocar nela)
// ---------------------------------------------------------------------------

/** Regra de forma do prompt de sistema. Brevidade é o padrão e detalhe
 *  vem sob pedido: análise pedida continua longa. Nome interno de
 *  bloco, ferramenta e tabela nunca aparece no texto. */
export const CALI_FORM_RULES = [
  'Forma da resposta (brevidade padrão, detalhe sob pedido):',
  '- Responda primeiro o que foi perguntado, na primeira frase. Sem '
    + 'saudação, sem apresentação, sem repetir a pergunta e sem explicar '
    + 'as regras internas, salvo quando uma regra bloqueia o pedido.',
  '- Pergunta de navegação (onde fica, onde vejo, como chego): responda '
    + 'o caminho na interface, o que há lá para a pessoa agora e o link '
    + 'quando existir, em duas a quatro linhas.',
  '- Pergunta de dado: responda o número e o recorte, com lista curta '
    + 'só dos itens que importam. Detalhe completo mora no cartão e na '
    + 'aba de origem, não no texto.',
  '- Falta de dado em uma frase, com o próximo passo quando existe. '
    + 'Regra interna só aparece quando ela bloqueia o pedido, em uma frase.',
  '- Nome de bloco de dados, ferramenta, tabela e campo nunca aparece '
    + 'no texto. Fonte citada em linguagem da equipe, como Formulários, '
    + 'Projetos e Financeiro.',
  '- Lista só com três itens ou mais. Título só em resposta longa de '
    + 'verdade. Negrito só no dado que decide.',
  '- Análise, comparação, explicação detalhada ou texto pedido recebem '
    + 'resposta completa no tamanho que o pedido exige. Fora isso, '
    + 'calibre o tamanho pelo tipo da pergunta e pare ao responder.',
  '- Saudação, agradecimento ou despedida sem pedido junto recebe '
    + 'resposta social curta, sem panorama da equipe, sem dado e sem '
    + 'citação. Panorama só entra quando a pessoa pede o panorama.',
] as const;

/** Conversa social sem pedido: saudação, agradecimento, despedida,
 *  confirmação curta ou pergunta de identidade, e nada além disso.
 *  Devolve a resposta curta pronta, ou null quando há pedido de
 *  verdade junto. Quem chama não roda ferramenta, não lê registro e
 *  não cita fonte para conversa social: um "Oi" não é pedido de
 *  panorama da equipe. */
export function conversationalCaliReply(question: string): string | null {
  const q = normalizeText(question)
    .replace(/[!?.…,;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!q) return null;
  if (/^(oi|ola|opa|eai|eae|salve|fala|hey|hello|bom dia|boa tarde|boa noite)( calangogpt| calango| pessoal| equipe)?( tudo bem| como vai| como voce esta| beleza)?$/.test(q)) {
    return 'Oi! Pergunte o que quiser sobre a equipe, ou peça um caminho '
      + 'no sistema, que eu respondo direto.';
  }
  if (/^(tudo bem|como vai|como voce esta|beleza)$/.test(q)) {
    return 'Tudo bem por aqui. O que você quer conferir?';
  }
  if (/^(obrigado|obrigada|valeu|agradeco|muito obrigado|muito obrigada)( calangogpt| calango)?$/.test(q)) {
    return 'Por nada. Se precisar de outra coisa, é só chamar.';
  }
  if (/^(tchau|ate mais|ate logo|fui|falou)( calangogpt| calango)?$/.test(q)) {
    return 'Até mais!';
  }
  if (/^(ok|entendi|perfeito|combinado|certo|show|otimo|boa)$/.test(q)) {
    return 'Combinado.';
  }
  if (/^(quem e voce|o que voce faz|o que voce pode fazer|como voce funciona|para que voce serve)$/.test(q)) {
    return 'Sou o CalangoGPT, assistente interno da CalangoTec Baja. '
      + 'Respondo com os registros que você pode abrir, mostro o '
      + 'caminho nas abas e preparo ações como prévia para você '
      + 'confirmar. Pergunte, por exemplo, pelas suas atividades '
      + 'em atraso.';
  }
  return null;
}

export type CaliQuestionKind = 'navegacao' | 'dado' | 'analise' | 'geral';

const ANALYSIS_RE = /(analis|detalh|explique|explicar|por ?que|compar|relatorio|resumo completo|passo a passo|liste (todos|todas|tudo)|tudo sobre|aprofund|elabor|redija|escreva|texto sobre|justifique|avalie|diagnostico|plano de)/;
const NAVIGATION_RE = /(^|\b)(onde|em qual (aba|tela|pagina)|qual (aba|tela|pagina)|como (chego|acesso|abro|entro)|caminho para|link para)\b/;
const DATA_RE = /(quant|numero|total|saldo|valor|meta|arrecad|despesa|receita|contas a pagar|atrasad|bloquead|pendent|abaixo do|estoque|financeiro|atividades|tarefas|projetos|compras|documentos|eventos|prazo)/;

/** Tipo da pergunta para calibrar brevidade e teto de saída. Análise
 *  pedida nunca é encurtada pelo teto proporcional. */
export function classifyCaliQuestion(question: string): CaliQuestionKind {
  const q = normalizeText(question);
  if (ANALYSIS_RE.test(q)) return 'analise';
  if (NAVIGATION_RE.test(q)) return 'navegacao';
  if (DATA_RE.test(q)) return 'dado';
  return 'geral';
}

/** Teto de saída proporcional ao tipo da pergunta, nunca acima do teto
 *  configurado no servidor. Análise pedida e anexo para analisar usam
 *  o teto configurado inteiro; navegação e dado curto não convidam
 *  resposta longa. A reserva de orçamento usa o mesmo teto, então o
 *  pior caso reservado continua sendo o pior caso real. */
export function caliOutputTokenCap(input: {
  question: string;
  configuredMax: number;
  attachmentChars?: number;
}): number {
  const configured = Math.max(1, Math.floor(input.configuredMax) || 1);
  // Conversa social sem anexo: resposta curta, teto curto.
  if (!(input.attachmentChars ?? 0)
    && conversationalCaliReply(input.question)) {
    return Math.min(configured, 160);
  }
  const kind = classifyCaliQuestion(input.question);
  if (kind === 'analise') return configured;
  if ((input.attachmentChars ?? 0) > 0) {
    return Math.min(configured, 1024);
  }
  if (kind === 'navegacao') return Math.min(configured, 384);
  if (kind === 'dado') return Math.min(configured, 640);
  return Math.min(configured, 1024);
}

// ---------------------------------------------------------------------------
// Nome da área em linguagem da equipe (ferramenta interna nunca aparece)
// ---------------------------------------------------------------------------

/** Ferramenta interna para nome da área. Ferramenta fora do mapa some
 *  da origem e da espera: nome interno não vaza por falta de rótulo. */
export const CALI_TOOL_AREA_LABELS: Record<string, string> = {
  membros_diretorio: 'Equipe',
  projetos: 'Projetos',
  tarefas: 'Atividades',
  estoque: 'Estoque',
  financeiro: 'Financeiro',
  patrocinios: 'Patrocínios',
  compras: 'Compras',
  documentos: 'Documentos',
  competicoes: 'Competições',
  calendario: 'Calendário',
  comunicados: 'Comunicados',
  mapa: 'Mapa de dependências',
  conhecimento: 'Base de conhecimento',
  busca_semantica: 'Base de conhecimento',
  ideias: 'Ideias do RIC',
  cronogramas: 'Cronogramas',
  lembretes: 'Meus lembretes',
  regulamento: 'Regulamento',
  temporadas: 'Temporadas',
  cad: 'Modelo CAD',
  oficina: 'Oficina',
  testes: 'Testes e validações',
  prototipos: 'Protótipos e subsistemas',
  administracao: 'Administração',
  formularios: 'Formulários',
  pesquisa_externa: 'Pesquisa externa',
  criar_atividade: 'Atividades',
  atualizar_atividade: 'Atividades',
  criar_projeto: 'Projetos',
  solicitar_compra: 'Compras',
  criar_evento: 'Calendário',
  comunicado_rascunho: 'Comunicados',
  documento_rascunho: 'Documentos',
  proposta_ric: 'Ideias do RIC',
  sugerir_relacao_mapa: 'Mapa de dependências',
  artigo_base: 'Base de conhecimento',
  criar_lembrete: 'Meus lembretes',
};

/** Áreas consultadas, sem repetir e sem nome interno. */
export function caliToolAreaLabels(tools: string[]): string[] {
  const labels: string[] = [];
  for (const tool of tools) {
    const label = CALI_TOOL_AREA_LABELS[tool];
    if (label && !labels.includes(label)) labels.push(label);
  }
  return labels;
}

// ---------------------------------------------------------------------------
// V3: espera nomeada por etapa, a partir das ferramentas já escolhidas
// ---------------------------------------------------------------------------

const WAITING_BY_TOOL: Record<string, string> = {
  membros_diretorio: 'Conferindo a equipe',
  projetos: 'Lendo seus projetos',
  tarefas: 'Conferindo suas atividades',
  estoque: 'Conferindo o estoque',
  financeiro: 'Conferindo o financeiro',
  patrocinios: 'Conferindo os patrocínios',
  compras: 'Conferindo as compras',
  documentos: 'Lendo os documentos',
  competicoes: 'Conferindo as competições',
  calendario: 'Conferindo o calendário',
  comunicados: 'Lendo os comunicados',
  mapa: 'Lendo o mapa de dependências',
  conhecimento: 'Buscando na base de conhecimento',
  busca_semantica: 'Buscando na base de conhecimento',
  ideias: 'Lendo as ideias do RIC',
  cronogramas: 'Conferindo os cronogramas',
  lembretes: 'Conferindo seus lembretes',
  regulamento: 'Lendo o regulamento',
  temporadas: 'Conferindo as temporadas',
  cad: 'Lendo o modelo CAD',
  oficina: 'Conferindo a oficina',
  testes: 'Conferindo testes e validações',
  prototipos: 'Conferindo protótipos e subsistemas',
  administracao: 'Conferindo a administração',
  formularios: 'Conferindo os formulários',
};

/** Etapa da espera em linguagem da equipe. A ferramenta escolhida já
 *  passou pela permissão de quem pergunta; o rótulo só nomeia a área,
 *  sem dado de registro e sem nome interno. */
export function caliWaitingLabel(input: {
  tools?: string[];
  phase?: 'consultando' | 'escrevendo' | 'externo';
}): string {
  if (input.phase === 'escrevendo') return 'Escrevendo';
  if (input.phase === 'externo') return 'Buscando fora do Calangoverso';
  const known = (input.tools ?? []).filter((t) => WAITING_BY_TOOL[t]);
  if (!known.length) return 'Consultando os registros';
  const first = WAITING_BY_TOOL[known[0]];
  const areas = caliToolAreaLabels(known);
  return areas.length > 1 ? `${first} e outras áreas` : first;
}

// ---------------------------------------------------------------------------
// V2: cartão só acionável ou com número pedido diferente de zero
// ---------------------------------------------------------------------------

/** Número de um indicador exibido ("R$ 1.234,56", "0", "3 un", "0%").
 *  Sem número legível, null: texto como "Sem meta definida" não é zero
 *  nem número pedido, e não sustenta cartão sozinho. */
export function caliIndicatorNumber(value: string): number | null {
  const match = String(value).replace(/\s/g, '')
    .match(/-?\d[\d.]*(?:,\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0].replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

function questionAsksCardNumber(question: string, card: AiCard): boolean {
  const q = normalizeText(question);
  if (/(quant|numero|total|saldo|valor|meta|arrecad|despesa|receita|contas a pagar|como esta|resumo)/.test(q)) {
    return true;
  }
  // A pergunta nomeia a área do cartão (atividades, financeiro,
  // estoque): o número dela foi pedido, mesmo sem a palavra quantos.
  const titleWords = normalizeText(card.title)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3
      && !['suas', 'seus', 'resumo', 'abertas', 'recorte'].includes(w));
  return titleWords.some((w) => q.includes(w));
}

/** Cartões que merecem faixa na resposta. Zero some: indicador zero e
 *  barra zerada saem do cartão, e cartão só de zeros não aparece nem
 *  quando o número foi pedido, porque o texto já diz o zero em uma
 *  frase. Item acionável (linha, tabela, barra com valor) sempre
 *  aparece; número diferente de zero aparece quando a pergunta pediu
 *  aquele número ou nomeou a área. */
export function visibleCaliCards(
  cards: AiCard[], question: string,
): AiCard[] {
  const visible: AiCard[] = [];
  for (const card of cards) {
    const indicators = (card.indicators ?? []).filter((ind) => {
      const n = caliIndicatorNumber(ind.value);
      return n !== null && n !== 0;
    });
    const bars = (card.bars ?? []).filter((bar) => bar.value > 0);
    const lines = (card.lines ?? []).filter((line) => line.trim());
    const table = card.table && card.table.rows.length
      ? card.table : undefined;
    const actionable = lines.length > 0 || bars.length > 0
      || Boolean(table);
    const askedNumber = indicators.length > 0
      && questionAsksCardNumber(question, card);
    if (!actionable && !askedNumber) continue;
    visible.push({
      ...card,
      indicators: indicators.length ? indicators : undefined,
      bars: bars.length ? bars : undefined,
      lines: lines.length ? lines : undefined,
      table,
    });
  }
  return visible;
}

/** Resposta longa recolhe com Mostrar tudo. O corte é de leitura, não
 *  de conteúdo: o texto inteiro continua na conversa e na exportação. */
export const CALI_LONG_ANSWER_CHARS = 1800;
export function isLongCaliAnswer(content: string): boolean {
  return content.length > CALI_LONG_ANSWER_CHARS
    || content.split('\n').length > 32;
}

// ---------------------------------------------------------------------------
// V3: chips de continuação (máx. 3, nunca após prévia ou recusa)
// ---------------------------------------------------------------------------

const CONTINUATION_BY_TOOL: Record<string, string[]> = {
  tarefas: [
    'Quais atividades estão atrasadas?',
    'Quais atividades estão bloqueadas e por quê?',
    'O que vence esta semana?',
  ],
  projetos: [
    'Quais projetos estão atrasados?',
    'Progresso dos projetos?',
    'Quais atividades estão bloqueadas e por quê?',
  ],
  financeiro: [
    'Como está a meta do mês?',
    'Quais contas a pagar vencem em breve?',
    'Como está o financeiro da equipe?',
  ],
  estoque: [
    'Itens abaixo do estoque mínimo?',
    'O que eu retirei do estoque e ainda não devolvi?',
  ],
  calendario: ['Próximos eventos?', 'O que vence esta semana?'],
  documentos: ['Documentos em revisão?'],
  compras: ['Compras aguardam aprovação?'],
  competicoes: ['Próxima competição?'],
  comunicados: ['Comunicados recentes?'],
  ideias: ['Ideias do RIC aguardam adoção?'],
  lembretes: ['Quais lembretes meus estão vencidos?'],
  patrocinios: ['Quais patrocínios estão em negociação?'],
  mapa: ['O que está travando o carro?'],
  conhecimento: ['Como registro retirada de estoque?'],
  membros_diretorio: ['Quem está em cada subsistema?'],
  formularios: [
    'Onde respondo um formulário aberto para mim?',
    'Como crio um formulário novo?',
  ],
};

const REFUSAL_RE = /(sem acesso|nao posso|nao consigo|nao foi possivel|recusad|nada foi gravado|para gerar a previa|sem permissao|nao autorizado)/;

/** Chips de continuação do contexto e do cargo: nascem das áreas já
 *  consultadas nesta resposta (acesso já conferido pela ferramenta) e
 *  do conjunto de sugestões filtrado pela permissão de quem pergunta.
 *  Nunca após prévia de escrita nem recusa, no máximo três, e tocar
 *  pergunta na hora. Chip de escrita só para quem pode pedir ação. */
export function caliContinuationSuggestions(input: {
  question: string;
  answer: string;
  tools?: string[];
  pool?: string[];
  canWrite?: boolean;
  previewOpen?: boolean;
}): string[] {
  if (input.previewOpen) return [];
  const answer = normalizeText(input.answer);
  if (REFUSAL_RE.test(answer)) return [];
  const asked = normalizeText(input.question);
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (candidate: string) => {
    const key = normalizeText(candidate);
    if (!key || seen.has(key) || out.length >= 3) return;
    // Não repete a pergunta que acabou de ser feita.
    if (asked.includes(key.replace(/\?$/, ''))
      || key.replace(/\?$/, '').includes(asked.replace(/\?$/, ''))) return;
    seen.add(key);
    out.push(candidate);
  };
  const tools = [...(input.tools ?? [])];
  if (/formulario/.test(asked) && !tools.includes('formularios')) {
    tools.unshift('formularios');
  }
  for (const tool of tools) {
    for (const candidate of CONTINUATION_BY_TOOL[tool] ?? []) {
      push(candidate);
    }
  }
  for (const candidate of input.pool ?? []) push(candidate);
  if (input.canWrite) push('Quero criar uma atividade');
  return out.slice(0, 3);
}

// ---------------------------------------------------------------------------
// V4: abertura com sugestões agrupadas por intenção
// ---------------------------------------------------------------------------

export interface CaliOpeningGroup {
  label: 'Navegar' | 'Conferir' | 'Pedir';
  items: string[];
}

const OPENING_NAVIGATE = [
  'Onde vejo os formulários abertos para mim?',
  'Onde ficam minhas atividades?',
  'Onde vejo o calendário da equipe?',
];

/** Abertura agrupada em Navegar, Conferir e Pedir. Conferir vem do
 *  conjunto já filtrado pela permissão e pelo cargo; Navegar é caminho
 *  na interface, sem dado; Pedir só aparece para quem pode pedir ação
 *  com prévia. Grupo vazio não aparece. */
export function caliOpeningGroups(input: {
  pool: string[];
  canWrite?: boolean;
}): CaliOpeningGroup[] {
  const howTo = input.pool.filter((s) => /^como\b/i.test(s.trim()));
  const check = input.pool.filter((s) => !howTo.includes(s));
  const groups: CaliOpeningGroup[] = [
    {
      label: 'Navegar',
      items: [...OPENING_NAVIGATE, ...howTo].slice(0, 3),
    },
    { label: 'Conferir', items: check.slice(0, 4) },
  ];
  if (input.canWrite) {
    groups.push({
      label: 'Pedir',
      items: [
        'Quero criar uma atividade',
        'Quero criar um lembrete',
      ],
    });
  }
  return groups.filter((group) => group.items.length > 0);
}
