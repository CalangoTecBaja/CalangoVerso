// Base do CalangoGPT (OR7: separado de lib/cali.ts): nome, limites,
// redação de sensível, injeção, ator, diretório seguro, especialidades
// e contexto de tela. Sensível de membro nunca entra aqui.

import { foldText } from './text';
import { displayName } from './members';
import { seasonLabel } from './seasons';
import { memberPermissions, singleRoleSlug } from './permissions';
import { ROLE_LABELS, type AiSpecialty, type HubData, type Member, type Permission } from './types';
import { cite } from './cali-ferramentas';
import { isNucleoLeader, singleNucleoLink } from './hierarquia';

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
  return foldText(value);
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
  /** Núcleos de Gestão com liderança marcada (G2). */
  nucleos: string[];
  /** Aniversário só dia e mês, nunca ano de nascimento. */
  birthday: string | null;
  entryYear: number | null;
  /** Marco atual da trajetória cadastrada pela pessoa. */
  trajectoryCurrent: string | null;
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
    nucleos: (() => {
      const chosen = singleNucleoLink(
        data.nucleo_members ?? [], member.id);
      const links = chosen ? [chosen] : [];
      const ids = links.length
        ? links.map((link) => link.nucleo_id)
        : member.primary_nucleo_id
          ? [member.primary_nucleo_id]
          : (member.nucleo_ids ?? []).slice(0, 1);
      return ids.flatMap((id) => {
        const name = (data.gestao_nucleos ?? [])
          .find((nucleo) => nucleo.id === id)?.name;
        if (!name) return [];
        const leader = links.length
          ? isNucleoLeader(member, id, data.nucleo_members ?? [],
            data.subsystems)
          : (member.nucleo_leader_ids ?? []).includes(id);
        return [leader ? `${name} (liderança)` : name];
      });
    })(),
    birthday: (() => {
      const row = data.member_birthdays
        .find((b) => b.member_id === member.id);
      return row
        ? `${String(row.birth_day).padStart(2, '0')}/${String(row.birth_month).padStart(2, '0')}`
        : null;
    })(),
    entryYear: member.entry_year
      ?? (member.entry_date
        ? Number(member.entry_date.slice(0, 4)) || null : null)
      ?? (member.entry_season_id
        ? data.seasons.find(
          (season) => season.id === member.entry_season_id)?.year ?? null
        : null),
    trajectoryCurrent: (() => {
      const current = data.member_trajectory
        .find((entry) => entry.member_id === member.id && entry.is_current);
      return current
        ? `${current.role_label}${current.is_pilot ? ' + Piloto (função)' : ''}`
        : null;
    })(),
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
  { slug: 'geral', label: 'CalangoGPT Geral', icon: 'Bot', description: 'Visão da equipe inteira: prazos, tarefas, comunicados e próximos passos.', instructions: 'Responda com o panorama da equipe e indique o registro de origem de cada fato.', tools: ['tarefas', 'calendario', 'comunicados', 'membros', 'lembretes', 'regulamento', 'temporadas'], sources: ['Registros internos'] },
  { slug: 'engenharia', label: 'CalangoGPT Engenharia', icon: 'FileCog', description: 'Documentação, testes, mapa de dependências e base técnica.', instructions: 'Priorize documentos, versões, validações e dependências; cite documento e versão.', tools: ['documentos', 'mapa', 'conhecimento', 'estoque', 'cad', 'oficina', 'testes', 'prototipos', 'regulamento'], sources: ['Documentação', 'Mapa de Dependências', 'Base de conhecimento'] },
  { slug: 'gestao', label: 'CalangoGPT Gestão', icon: 'KanbanSquare', description: 'Projetos, atividades, bloqueios, progresso e responsáveis.', instructions: 'Foque em progresso derivado, bloqueios, atrasos e responsáveis; nunca invente percentual.', tools: ['projetos', 'tarefas', 'mapa', 'compras', 'patrocinios', 'cronogramas', 'temporadas', 'administracao', 'lembretes'], sources: ['Projetos e atividades', 'Patrocínios'] },
  { slug: 'financeiro', label: 'CalangoGPT Financeiro', icon: 'Wallet', description: 'Saldo, meta de arrecadação do mês, contas a pagar, gastos por subsistema. Lançamento individual só com acesso completo.', instructions: 'Sem finance.view, responda só com agregados do dashboard, sem descrição, categoria ou credor de lançamento. Com finance.view, pode detalhar.', tools: ['financeiro', 'compras', 'patrocinios'], sources: ['Financeiro (agregado ou completo)', 'Compras', 'Patrocínios'] },
  { slug: 'competicao', label: 'CalangoGPT Competição', icon: 'Trophy', description: 'Etapas Baja SAE, prazos, checklists e preparação.', instructions: 'Foque em datas cadastradas, prazos e pendências; data não cadastrada é declarada como falta.', tools: ['competicoes', 'calendario', 'tarefas', 'regulamento', 'temporadas', 'testes'], sources: ['Competições', 'Calendário'] },
  { slug: 'academy', label: 'CalangoGPT Academy', icon: 'BookOpen', description: 'Aprendizado: base de conhecimento, guias e procedimentos.', instructions: 'Ensine a partir da base indexada e cite o artigo; conhecimento geral é rotulado como tal.', tools: ['conhecimento', 'documentos', 'regulamento'], sources: ['Base de conhecimento'] },
  { slug: 'dados', label: 'CalangoGPT Dados', icon: 'BarChart3', description: 'Indicadores derivados dos registros, quem trava quem e a sequência que não pode atrasar.', instructions: 'Todo número precisa da contagem que o gerou; sem registro, declare a ausência.', tools: ['mapa', 'projetos', 'estoque', 'cad', 'administracao', 'temporadas'], sources: ['Indicadores derivados'] },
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
    ['competicao', /(regulamento|temporada)/],
    ['engenharia', /(\bcad\b|modelo 3d|oficina|ferramenta|ferramental|nao conformidade|validacao)/],
    ['gestao', /(lembrete|administracao|cadastros aguardando|solicitacoes de cargo)/],
    ['gestao', /(patrocin|parceria|contrapartida)/],
    ['financeiro', /(financeir|receita|arrecadac|despesa|orcamento|saldo|compra|aprovac|cotac)/],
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

/** Referências de contexto só entram se a pessoa pode abrir o registro
 *  E o registro existe nos dados visíveis (G3): temporada, protótipo e
 *  subsistema também resolvem contra o registro real, no servidor e no
 *  cliente. Referência inventada, de outra equipe ou fora da permissão
 *  cai aqui e nunca amplia acesso nem vira instrução. Sem id, a
 *  referência de entidade não resolve: recorte sem registro não existe. */
export function authorizedContext(
  data: HubData, actor: CaliActor, refs: CaliContextRef[],
): CaliContextRef[] {
  return refs.filter((ref) => {
    switch (ref.kind) {
      case 'geral': return true;
      case 'projeto': return actor.has('projects.view')
        && data.projects.some((p) => p.id === ref.id);
      case 'documento': return actor.has('engineering.view')
        && data.documents.some((d) => d.id === ref.id);
      case 'atividade': return actor.has('projects.view')
        && data.tasks.some((t) => t.id === ref.id);
      case 'competicao': return actor.has('competitions.view')
        && data.competitions.some((c) => c.id === ref.id);
      case 'subsistema': return actor.has('subsystems.view')
        && data.subsystems.some((x) => x.id === ref.id);
      case 'prototipo': return actor.has('prototypes.view')
        && data.prototypes.some((x) => x.id === ref.id);
      case 'temporada': return actor.has('dashboard.view')
        && data.seasons.some((x) => x.id === ref.id);
      case 'meu_subsistema': case 'minha_area':
        return actor.has('subsystems.view')
          && Boolean(actor.member?.subsystem_ids.length);
      default: return false;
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
        if (actor.has('subsystems.view')
          && actor.member?.subsystem_ids.length) {
          out.push({ kind: 'minha_area', label: 'Minha área' });
        }
        break;
      case 'meu_subsistema':
        if (actor.has('subsystems.view')
          && actor.member?.subsystem_ids.length) {
          out.push({ kind: 'meu_subsistema', label: 'Meu subsistema' });
        }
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
        // Mesmo recorte da leitura de temporadas na tela. Sem a
        // permissão ou sem o registro, a referência não resolve e
        // nenhuma existência é afirmada.
        const season = actor.has('dashboard.view')
          ? data.seasons.find((x) => x.id === ref.id) : undefined;
        if (season) out.push({
          kind: 'temporada', id: season.id,
          label: seasonLabel(season),
        });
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

export function contextSubsystemIds(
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

export function contextProjectIds(refs: CaliContextRef[]): string[] | null {
  const ids = refs.filter((r) => r.kind === 'projeto' && r.id).map((r) => r.id!);
  return ids.length ? ids : null;
}

export function contextPrototypeIds(
  refs: CaliContextRef[],
): string[] | null {
  const ids = refs.filter((r) => r.kind === 'prototipo' && r.id)
    .map((r) => r.id!);
  return ids.length ? [...new Set(ids)] : null;
}

export function contextSeasonIds(refs: CaliContextRef[]): string[] | null {
  const ids = refs.filter((r) => r.kind === 'temporada' && r.id)
    .map((r) => r.id!);
  return ids.length ? [...new Set(ids)] : null;
}

/** Declaração do recorte aplicado, para a resposta nunca fingir filtro
 *  que não houve (G3). Rótulos vêm de referências já resolvidas contra
 *  o registro (resolveContextRefs), nunca do texto do cliente.
 *  Referência pedida que não resolveu é declarada de forma genérica,
 *  sem confirmar existência de registro fora do acesso. */
export function contextCutNote(
  requested: CaliContextRef[], resolved: CaliContextRef[],
): string | null {
  const applied = resolved.filter((r) => r.kind !== 'geral');
  const dropped = requested.some((ref) => ref.kind !== 'geral'
    && !resolved.some((r) => r.kind === ref.kind && r.id === ref.id));
  const parts: string[] = [];
  if (applied.length) {
    parts.push(`Recorte de tela aplicado: ${applied.map((r) => r.label).join('; ')}. `
      + 'Ferramenta cujo registro não tem esse vínculo não é filtrada por ele.');
  }
  if (dropped) {
    parts.push('Referência de tela fora do seu acesso ou inexistente foi '
      + 'ignorada: a resposta não usa esse recorte e referência nunca '
      + 'amplia acesso.');
  }
  return parts.length ? parts.join(' ') : null;
}

// ---------------------------------------------------------------------------
// Registro central de ferramentas
// ---------------------------------------------------------------------------
