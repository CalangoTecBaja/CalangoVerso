// Modelo CAD (aba /modelo-cad, pedido de Marcelo em 2026-12-23).
// Lógica PURA, sem three.js e sem React: agrupamento de peças por nome de
// objeto/grupo, eixos de explosão, cotas da caixa envolvente, projeções 2D
// e classificação de formatos. É exercitada por `npm run test:cad`
// (scripts/test-cad.mjs), no mesmo padrão do RIC (lib/ric.ts).
//
// Honestidade do módulo: não existe CAD oficial da equipe neste pacote. A aba
// nasce com um modelo demo procedural [DEMO] (montagem esquemática tipo Baja
// de primitivas, NÃO é o carro oficial) e o fluxo real é o upload do modelo
// atual pela equipe. STEP/STP e outros formatos CAD são armazenados para
// download, sem pré-visualização fingida no navegador.

import { fmtNumber } from './format';

export type CadSubsystemSlug =
  | 'powertrain'
  | 'suspensao-direcao'
  | 'freios'
  | 'eletronica'
  | 'estrutura'
  | 'calculo-estrutural'
  | 'gestao';

export interface CadSubsystem {
  slug: CadSubsystemSlug;
  name: string;
  /** Cor fixa do subsistema (mesmas de lib/schedule.ts / cronograma). */
  color: string;
  /**
   * Eixo de explosão (vetor unitário aprox.): para onde o grupo se afasta do
   * centro na vista explodida. Convenção do modelo: X = largura, Y = altura,
   * Z = comprimento (frente do carro em -Z).
   */
  explodeAxis: { x: number; y: number; z: number };
  /** Nomes/termos que identificam peças deste subsistema no arquivo CAD. */
  aliases: string[];
}

// Os 7 subsistemas com cor fixa. Gestão não tem peça física: no demo ela
// aparece declarada como "sem peça no modelo", nunca com geometria inventada.
export const CAD_SUBSYSTEMS: CadSubsystem[] = [
  {
    slug: 'powertrain', name: 'Powertrain', color: '#F97316',
    explodeAxis: { x: 0, y: 0.35, z: 1 },
    aliases: [
      'powertrain', 'power train', 'motor', 'engine', 'cvt', 'transmissao',
      'transmission', 'drivetrain', 'reducao', 'caixa de reducao', 'diferencial',
      'differential', 'eixo traseiro', 'cardan', 'escapamento', 'exhaust',
      'tanque', 'fuel tank', 'combustivel',
    ],
  },
  {
    slug: 'suspensao-direcao', name: 'Suspensão e Direção', color: '#3B82F6',
    explodeAxis: { x: 0, y: -0.55, z: -0.35 },
    aliases: [
      'suspensao e direcao', 'suspensao-direcao', 'suspensao', 'suspension',
      'direcao', 'steering', 'bandeja', 'control arm', 'amortecedor', 'shock',
      'mola', 'spring', 'roda', 'wheel', 'pneu', 'tire', 'tyre', 'manga de eixo',
      'upright', 'barra de direcao', 'tie rod', 'caixa de direcao',
      'cremalheira', 'rack', 'pivo', 'ball joint', 'cubo de roda', 'hub',
    ],
  },
  {
    slug: 'freios', name: 'Freios', color: '#EC4899',
    explodeAxis: { x: 1, y: 0.1, z: 0 },
    aliases: [
      'freios', 'freio', 'brakes', 'brake', 'pinca', 'caliper',
      'disco de freio', 'brake disc', 'brake rotor', 'pastilha', 'brake pad',
      'cilindro mestre', 'master cylinder', 'linha de freio', 'brake line',
      'pedal de freio',
    ],
  },
  {
    slug: 'eletronica', name: 'Eletrônica', color: '#06B6D4',
    explodeAxis: { x: -1, y: 0.45, z: -0.2 },
    aliases: [
      'eletronica', 'electronics', 'eletrica', 'electrical', 'bateria',
      'battery', 'farol', 'headlight', 'lanterna', 'ecu', 'sensor', 'chicote',
      'wiring', 'harness', 'painel eletrico', 'caixa eletrica', 'datalogger',
      'telemetria', 'kill switch', 'chave geral',
    ],
  },
  {
    slug: 'estrutura', name: 'Estrutura', color: '#22C55E',
    explodeAxis: { x: 0, y: 1, z: 0 },
    aliases: [
      'estrutura', 'structure', 'chassi', 'chassis', 'gaiola', 'roll cage',
      'rollcage', 'frame', 'tubo', 'tube', 'quadro', 'carenagem', 'bodywork',
      'assoalho', 'floor pan', 'firewall', 'parede corta fogo', 'corta fogo',
    ],
  },
  {
    // Correção de Marcelo (2026-12-24): a equipe não tem Ergonomia; tem
    // Cálculo Estrutural, que herda o roxo #A855F7. Os aliases antigos
    // (ergonomia, banco, volante etc.) continuam reconhecendo peças de
    // arquivos CAD nomeados antes da troca, agrupando em Cálculo Estrutural.
    slug: 'calculo-estrutural', name: 'Cálculo Estrutural', color: '#A855F7',
    explodeAxis: { x: 0, y: 0.75, z: 0.45 },
    aliases: [
      'calculo estrutural', 'calculo', 'structural calculation',
      'analise estrutural', 'simulacao estrutural', 'fea',
      'ergonomia', 'ergonomics', 'banco', 'seat', 'volante', 'steering wheel',
      'cinto', 'harness belt', 'seat belt', 'pedal', 'pedaleira', 'cockpit',
      'encosto', 'headrest', 'apoio de cabeca',
    ],
  },
  {
    slug: 'gestao', name: 'Gestão', color: '#FFCC00',
    explodeAxis: { x: 0, y: 1.2, z: 0 },
    aliases: ['gestao', 'management', 'administrativo'],
  },
];

export const CAD_SUBSYSTEM_BY_SLUG: Record<CadSubsystemSlug, CadSubsystem> =
  Object.fromEntries(CAD_SUBSYSTEMS.map((s) => [s.slug, s])) as
    Record<CadSubsystemSlug, CadSubsystem>;

/** Grupo das peças sem subsistema reconhecível ("modelo completo"). */
export const CAD_UNGROUPED = 'completo' as const;
export type CadGroupKey = CadSubsystemSlug | typeof CAD_UNGROUPED;
export const CAD_UNGROUPED_LABEL = 'Sem subsistema reconhecido';
/** Cinza neutro: amarelo é a cor da Gestão, não do "sem subsistema". */
export const CAD_UNGROUPED_COLOR = '#A3A3A3';

// ---------------------------------------------------------------------------
// Normalização e agrupamento por nome
// ---------------------------------------------------------------------------

/**
 * Normaliza um nome de objeto/grupo do CAD para comparação: separa camelCase,
 * remove acentos, baixa a caixa e troca qualquer separador (_ - . / etc.)
 * por espaço. "Suspensão_Dianteira" e "suspensao dianteira" viram o mesmo.
 */
export function normalizeCadName(name: string): string {
  return (name ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Subsistema de um nome de peça/grupo, ou null se nada reconhecível.
 * Vence o termo mais longo que casar como palavra(s) inteira(s):
 * "steering wheel" é Cálculo Estrutural pelo alias antigo (volante), não Suspensão ("steering");
 * "disco de freio" é Freios. Sem casamento, NÃO inventa agrupamento.
 */
export function matchCadSubsystem(name: string): CadSubsystemSlug | null {
  const normalized = ` ${normalizeCadName(name)} `;
  if (normalized.trim() === '') return null;
  let best: { slug: CadSubsystemSlug; length: number } | null = null;
  for (const subsystem of CAD_SUBSYSTEMS) {
    for (const alias of subsystem.aliases) {
      const needle = ` ${normalizeCadName(alias)} `;
      if (normalized.includes(needle) && (!best || needle.length > best.length)) {
        best = { slug: subsystem.slug, length: needle.length };
      }
    }
  }
  return best?.slug ?? null;
}

/**
 * Resolve o subsistema de uma peça a partir da cadeia de nomes dela e dos
 * grupos ancestrais (do mais específico para o mais geral): peça "tubo 12"
 * dentro do grupo "Estrutura" é Estrutura; peça "Freio dianteiro" dentro de
 * "Suspensão" é Freios, porque o nome da própria peça vem primeiro.
 */
export function resolveCadSubsystem(
  namesFromSpecificToGeneral: string[],
): CadSubsystemSlug | null {
  for (const name of namesFromSpecificToGeneral) {
    const hit = matchCadSubsystem(name);
    if (hit) return hit;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Identificação da peça (ondas N1 a N3, revisão de peças sem nome)
// ---------------------------------------------------------------------------
//
// Nome sintético do carregador (mesh_37) e nome genérico do exportador
// (Body1, Solid1, Part1) NÃO são identificação: a peça aparece declarada
// como sem nome, com o texto original só em detalhe secundário. Nome de
// conjunto ancestral também não vira nome da peça. Material é pista
// declarada, nunca nome.

export const CAD_UNNAMED_PART_LABEL = 'Peça sem nome no arquivo';

export type CadPartNameStatus = 'nomeada' | 'generica' | 'sem-nome';
export type CadPartNameSource = 'no' | 'malha' | 'extras' | 'arquivo';

const GENERIC_PART_WORDS = new Set([
  'mesh', 'object', 'body', 'solid', 'part', 'component', 'node', 'group',
  'malha', 'objeto', 'corpo', 'solido', 'peca', 'componente', 'grupo',
  'default', 'unnamed', 'untitled', 'sem nome', 'semnome', 'material',
]);

/** true para nome sintético ou genérico de corpo, com número e sufixo de
 *  unicidade opcionais: mesh_37, Mesh, Object_12, Body1, Solid1_2,
 *  Peça 12. Nome com informação além da palavra genérica não é genérico:
 *  "Corpo da borboleta" e "Part number 123" ficam. */
export function isGenericCadPartName(name: string | null | undefined): boolean {
  const normalized = normalizeCadName(name ?? '');
  if (!normalized) return false;
  if (GENERIC_PART_WORDS.has(normalized)) return true;
  const tokens = normalized.split(' ');
  // Palavra genérica colada no número: body1, solid42, mesh0042.
  const glued = /^([a-z]+)(\d+)$/.exec(tokens[0]);
  const head = glued ? glued[1] : tokens[0];
  if (!GENERIC_PART_WORDS.has(head)) return false;
  const rest = glued ? tokens.slice(1) : tokens.slice(1);
  // Depois da palavra genérica só pode vir número (índice e sufixo de
  // unicidade do carregador). Qualquer palavra a mais é informação real.
  return rest.every((token) => /^\d+$/.test(token));
}

export interface CadPartIdentity {
  /** Nome de exibição: o nome real, ou o rótulo declarado de sem nome. */
  name: string;
  status: CadPartNameStatus;
  /** true quando nenhuma fonte trouxe nome útil (genérico ou ausente). */
  unnamed: boolean;
  /** Texto genérico original do arquivo, só para detalhe secundário. */
  genericName: string | null;
  /** Fonte do nome útil, quando existe. */
  nameSource: CadPartNameSource | null;
  /** Nome do material como pista declarada, nunca como nome da peça. */
  materialHint: string | null;
}

export interface CadPartNameCandidate {
  name: string | null | undefined;
  source: CadPartNameSource;
}

/**
 * Resolve a identidade da peça a partir das fontes do arquivo, na ordem
 * recebida (nó original, malha, extras). A primeira fonte com nome útil
 * vence; fonte genérica é guardada como detalhe e a busca continua, para
 * nome bom na malha não se perder atrás de nó genérico. Sem nome útil, a
 * peça é declarada sem nome: nenhum ancestral é promovido a nome dela.
 */
export function resolveCadPartIdentity(
  candidates: CadPartNameCandidate[],
  materialNames: (string | null | undefined)[] = [],
): CadPartIdentity {
  let genericName: string | null = null;
  for (const candidate of candidates) {
    const name = (candidate.name ?? '').trim();
    if (!name) continue;
    if (isGenericCadPartName(name)) {
      genericName = genericName ?? name;
      continue;
    }
    return {
      name,
      status: 'nomeada',
      unnamed: false,
      genericName,
      nameSource: candidate.source,
      materialHint: cadMaterialHint(materialNames),
    };
  }
  return {
    name: CAD_UNNAMED_PART_LABEL,
    status: genericName ? 'generica' : 'sem-nome',
    unnamed: true,
    genericName,
    nameSource: null,
    materialHint: cadMaterialHint(materialNames),
  };
}

/** Pista de material: primeiro nome de material não genérico, ou null. */
export function cadMaterialHint(
  materialNames: (string | null | undefined)[],
): string | null {
  for (const raw of materialNames) {
    const name = (raw ?? '').trim();
    if (name && !isGenericCadPartName(name)) return name;
  }
  return null;
}

/**
 * Nome guardado nos extras do glTF (código e descrição que alguns
 * exportadores gravam), ou null. Código e descrição juntos aparecem
 * ligados por ponto médio, sem virar segmento de conjunto.
 */
export function cadExtrasName(extras: unknown): string | null {
  if (!extras || typeof extras !== 'object') return null;
  const record = extras as Record<string, unknown>;
  const pick = (keys: string[]): string | null => {
    for (const key of keys) {
      const value = record[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    }
    return null;
  };
  const code = pick([
    'code', 'codigo', 'partNumber', 'part_number', 'sku', 'id',
  ]);
  const description = pick([
    'description', 'descricao', 'name', 'nome', 'title', 'titulo',
  ]);
  if (code && description && normalizeCadName(code) !== normalizeCadName(description)) {
    return `${code} · ${description}`;
  }
  return description ?? code;
}

export interface CadIdentificationSummary {
  total: number;
  named: number;
  generic: number;
  unnamed: number;
  /** Genéricas mais sem nome: o que a tela declara como sem nome. */
  withoutName: number;
}

/** Contagem declarada de identificação, sem fingir nome onde não há. */
export function cadIdentificationSummary(
  statuses: CadPartNameStatus[],
): CadIdentificationSummary {
  const summary: CadIdentificationSummary = {
    total: statuses.length, named: 0, generic: 0, unnamed: 0, withoutName: 0,
  };
  for (const status of statuses) {
    if (status === 'nomeada') summary.named += 1;
    else if (status === 'generica') summary.generic += 1;
    else summary.unnamed += 1;
  }
  summary.withoutName = summary.generic + summary.unnamed;
  return summary;
}

/**
 * A otimização reduziu a identificação? Nomeada a menos, sem nome a mais
 * ou peça a menos na prévia contam como redução e pedem aviso no upload.
 */
export function cadIdentificationReduced(
  original: CadIdentificationSummary,
  optimized: CadIdentificationSummary,
): boolean {
  return optimized.named < original.named
    || optimized.withoutName > original.withoutName
    || optimized.total < original.total;
}

export interface CadGrouping {
  /** slug (ou 'completo') de cada nome de entrada, na mesma ordem. */
  assignments: CadGroupKey[];
  /** Peças por grupo (só grupos com pelo menos uma peça). */
  counts: Partial<Record<CadGroupKey, number>>;
  /** true se ao menos uma peça foi reconhecida em algum subsistema. */
  grouped: boolean;
  /** Subsistemas com pelo menos uma peça reconhecida. */
  presentSlugs: CadSubsystemSlug[];
}

/** Agrupa uma lista de nomes de peças. Sem nomes reconhecíveis, tudo cai em
 *  'completo' e `grouped` é false — a UI declara a separação indisponível. */
export function groupCadPartNames(names: string[]): CadGrouping {
  const assignments = names.map(
    (name) => (matchCadSubsystem(name) ?? CAD_UNGROUPED) as CadGroupKey,
  );
  const counts: Partial<Record<CadGroupKey, number>> = {};
  for (const key of assignments) counts[key] = (counts[key] ?? 0) + 1;
  const presentSlugs = CAD_SUBSYSTEMS
    .map((s) => s.slug)
    .filter((slug) => (counts[slug] ?? 0) > 0);
  return { assignments, counts, grouped: presentSlugs.length > 0, presentSlugs };
}

// ---------------------------------------------------------------------------
// Explosão e cotas (puros)
// ---------------------------------------------------------------------------

/** Distância de explosão de um grupo: eixo do subsistema × fator (0–1) ×
 *  escala do modelo. Fator fora de 0–1 é limitado; 'completo' não se move. */
export function explodeOffset(
  key: CadGroupKey,
  factor: number,
  scale: number,
): { x: number; y: number; z: number } {
  const f = Math.min(1, Math.max(0, Number.isFinite(factor) ? factor : 0));
  if (key === CAD_UNGROUPED || f === 0 || !(scale > 0)) return { x: 0, y: 0, z: 0 };
  const axis = CAD_SUBSYSTEM_BY_SLUG[key].explodeAxis;
  return { x: axis.x * f * scale, y: axis.y * f * scale, z: axis.z * f * scale };
}

export interface CadBounds {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

export interface CadDimensions {
  /** Largura (X), altura (Y) e comprimento (Z) da caixa envolvente. */
  width: number;
  height: number;
  length: number;
  center: { x: number; y: number; z: number };
  /** Maior dimensão (base da escala de exibição/explosão). */
  maxDimension: number;
}

export function cadDimensions(bounds: CadBounds): CadDimensions {
  const width = Math.abs(bounds.max.x - bounds.min.x);
  const height = Math.abs(bounds.max.y - bounds.min.y);
  const length = Math.abs(bounds.max.z - bounds.min.z);
  return {
    width,
    height,
    length,
    center: {
      x: (bounds.min.x + bounds.max.x) / 2,
      y: (bounds.min.y + bounds.max.y) / 2,
      z: (bounds.min.z + bounds.max.z) / 2,
    },
    maxDimension: Math.max(width, height, length),
  };
}

export type CadView = '3d' | 'frente' | 'topo' | 'lateral';

/** Cotas exibidas em cada vista 2D ortográfica (derivadas da caixa envolvente). */
export function cadViewDimensions(
  view: Exclude<CadView, '3d'>,
  dims: CadDimensions,
): { horizontalLabel: string; horizontal: number; verticalLabel: string; vertical: number } {
  switch (view) {
    case 'frente':
      return {
        horizontalLabel: 'Largura', horizontal: dims.width,
        verticalLabel: 'Altura', vertical: dims.height,
      };
    case 'topo':
      return {
        horizontalLabel: 'Largura', horizontal: dims.width,
        verticalLabel: 'Comprimento', vertical: dims.length,
      };
    case 'lateral':
      return {
        horizontalLabel: 'Comprimento', horizontal: dims.length,
        verticalLabel: 'Altura', vertical: dims.height,
      };
  }
}

/** Formata uma cota sem fingir precisão: até 3 casas, vírgula decimal. */
export function formatCadDimension(value: number): string {
  if (!Number.isFinite(value)) return '–';
  const rounded = Math.round(value * 1000) / 1000;
  return fmtNumber(rounded, { maximumFractionDigits: 3 });
}

// ---------------------------------------------------------------------------
// Unidade original do modelo (migration 0019: cad_models.unit)
// ---------------------------------------------------------------------------
//
// O arquivo CAD carrega números sem unidade confiável em vários formatos
// (STL/OBJ não declaram unidade; GLB segue a especificação em metros, mas
// exportadores variam). Por isso a unidade é DECLARADA por quem envia
// (mm/cm/m/polegadas) ou fica 'desconhecida' — e medida com unidade
// desconhecida NUNCA é apresentada como dimensão física confiável.
// A escala original é preservada: a normalização visual do viewer não
// altera os números daqui, e nenhuma medida da tela é certificação técnica.

export type CadUnit = 'mm' | 'cm' | 'm' | 'in' | 'desconhecida';

export const CAD_UNITS: { unit: CadUnit; label: string; symbol: string }[] = [
  { unit: 'mm', label: 'mm', symbol: 'mm' },
  { unit: 'cm', label: 'cm', symbol: 'cm' },
  { unit: 'm', label: 'm', symbol: 'm' },
  { unit: 'in', label: 'in', symbol: 'in' },
  { unit: 'desconhecida', label: 'Desconhecida', symbol: '' },
];

/** Fator para milímetros; null = unidade desconhecida, sem conversão. */
const CAD_UNIT_TO_MM: Record<CadUnit, number | null> = {
  mm: 1, cm: 10, m: 1000, in: 25.4, desconhecida: null,
};

export function isCadUnit(value: unknown): value is CadUnit {
  return value === 'mm' || value === 'cm' || value === 'm'
    || value === 'in' || value === 'desconhecida';
}

/** Normaliza o valor vindo do banco/formulário; qualquer outra coisa (null,
 *  coluna ainda inexistente, texto livre) vira 'desconhecida' declarada. */
export function normalizeCadUnit(value: unknown): CadUnit {
  return isCadUnit(value) ? value : 'desconhecida';
}

export function cadUnitSymbol(unit: CadUnit): string {
  return CAD_UNITS.find((u) => u.unit === unit)?.symbol ?? '';
}

export function cadUnitLabel(unit: CadUnit): string {
  return CAD_UNITS.find((u) => u.unit === unit)?.label ?? 'Desconhecida';
}

/** Converte um valor entre unidades declaradas; null se alguma é
 *  desconhecida (nunca inventa conversão). */
export function convertCadValue(
  value: number, from: CadUnit, to: CadUnit,
): number | null {
  const fromMm = CAD_UNIT_TO_MM[from];
  const toMm = CAD_UNIT_TO_MM[to];
  if (fromMm == null || toMm == null || !Number.isFinite(value)) return null;
  return (value * fromMm) / toMm;
}

/** Medida com unidade explícita. Desconhecida sai rotulada como tal —
 *  número pelado nunca se passa por dimensão física. */
export function formatCadMeasure(value: number, unit: CadUnit): string {
  if (unit === 'desconhecida') {
    return `${formatCadDimension(value)} (unidade desconhecida)`;
  }
  return `${formatCadDimension(value)} ${cadUnitSymbol(unit)}`;
}

export interface CadDimensionReadings {
  /** Caixa envolvente nos números originais do arquivo. */
  original: { width: number; height: number; length: number; unit: CadUnit };
  /** Mesma caixa convertida para mm/cm/m conforme a leitura, ou null
   *  quando a unidade é desconhecida (sem conversão fingida). */
  converted: { width: number; height: number; length: number; unit: 'mm' | 'cm' | 'm' } | null;
  /** true = exibir o aviso explícito de unidade desconhecida. */
  unitUnknown: boolean;
}

/** Leituras diferenciadas da caixa envolvente: original × convertida.
 *  A convertida escolhe mm/cm/m pela maior dimensão (>= 1 m lê em m,
 *  >= 10 cm lê em cm, abaixo lê em mm). */
export function cadDimensionReadings(
  dims: CadDimensions, unit: CadUnit,
): CadDimensionReadings {
  const original = {
    width: dims.width, height: dims.height, length: dims.length, unit,
  };
  if (unit === 'desconhecida') {
    return { original, converted: null, unitUnknown: true };
  }
  const maxMm = convertCadValue(dims.maxDimension, unit, 'mm') ?? 0;
  const target: 'mm' | 'cm' | 'm' = maxMm >= 1000 ? 'm' : maxMm >= 100 ? 'cm' : 'mm';
  return {
    original,
    converted: {
      width: convertCadValue(dims.width, unit, target) ?? 0,
      height: convertCadValue(dims.height, unit, target) ?? 0,
      length: convertCadValue(dims.length, unit, target) ?? 0,
      unit: target,
    },
    unitUnknown: false,
  };
}

// ---------------------------------------------------------------------------
// Perfis de qualidade do visualizador (preferência memorizada na tela)
// ---------------------------------------------------------------------------

export type CadQualityProfile = 'automatico' | 'economico' | 'equilibrado' | 'alta';

export const CAD_QUALITY_PROFILES: { profile: CadQualityProfile; label: string }[] = [
  { profile: 'automatico', label: 'Automático' },
  { profile: 'economico', label: 'Econômico' },
  { profile: 'equilibrado', label: 'Equilibrado' },
  { profile: 'alta', label: 'Alta' },
];

export function isCadQualityProfile(value: unknown): value is CadQualityProfile {
  return value === 'automatico' || value === 'economico'
    || value === 'equilibrado' || value === 'alta';
}

export interface CadQualitySettings {
  /** Teto do pixel ratio aplicado ao renderer. */
  pixelRatio: number;
  antialias: boolean;
  shadows: boolean;
}

/** Resolve o perfil em ajustes concretos. 'automatico' decide pelo aparelho:
 *  poucos núcleos/memória ou tela densa de celular cai para econômico/
 *  equilibrado; máquina folgada sobe para alta. Sem sinal, equilibrado. */
export function resolveCadQuality(
  profile: CadQualityProfile,
  device: {
    devicePixelRatio?: number;
    hardwareConcurrency?: number;
    deviceMemoryGb?: number;
  } = {},
): CadQualitySettings {
  const dpr = Number.isFinite(device.devicePixelRatio)
    ? Math.max(1, device.devicePixelRatio as number) : 1;
  switch (profile) {
    case 'economico':
      return { pixelRatio: 1, antialias: false, shadows: false };
    case 'equilibrado':
      return { pixelRatio: Math.min(dpr, 1.5), antialias: true, shadows: false };
    case 'alta':
      return { pixelRatio: Math.min(dpr, 2), antialias: true, shadows: true };
    case 'automatico': {
      const cores = device.hardwareConcurrency;
      const memory = device.deviceMemoryGb;
      const weak = (cores != null && cores <= 4) || (memory != null && memory <= 2);
      if (weak) return resolveCadQuality('economico', device);
      const strong = cores != null && cores >= 8 && (memory == null || memory >= 4);
      return resolveCadQuality(strong ? 'alta' : 'equilibrado', device);
    }
  }
}

/** Progresso de download do modelo: percentual só com total conhecido;
 *  sem Content-Length, null (a tela mostra bytes/indeterminado, não %). */
export function cadLoadProgress(
  receivedBytes: number, totalBytes: number | null,
): number | null {
  if (totalBytes == null || !(totalBytes > 0)) return null;
  return Math.min(100, Math.max(0, Math.round((receivedBytes / totalBytes) * 100)));
}

/** Mensagem clara (com saída) para falha de leitura do modelo. */
export function cadLoadErrorMessage(error: unknown, format?: string): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (/HTTP \d+/.test(raw) || /failed to fetch|network/i.test(raw)) {
    return `Não baixou o modelo (${raw}). Confira a conexão e tente de novo.`;
  }
  if (/não contém malhas|sem malhas/i.test(raw)) {
    return 'Sem peças reconhecíveis. Reexporte com os sólidos e reenvie.';
  }
  if (/não tem pré-visualização/i.test(raw)) return raw;
  return `Arquivo ilegível${format ? ` (.${format})` : ''}. Exporte GLB, STL `
    + 'ou OBJ e envie; o atual segue para download.';
}

// ---------------------------------------------------------------------------
// Formatos de arquivo
// ---------------------------------------------------------------------------

/** Formatos com pré-visualização no navegador (loaders do three/examples). */
export const CAD_PREVIEW_FORMATS = ['glb', 'gltf', 'stl', 'obj'] as const;

/**
 * Formatos CAD aceitos para armazenar/baixar SEM pré-visualização no
 * navegador (STEP/STP incluídos): o aviso honesto na UI é exportar
 * GLB/STL/OBJ do software CAD para ver no site.
 */
export const CAD_STORAGE_ONLY_FORMATS = [
  'step', 'stp', 'iges', 'igs', 'sldprt', 'sldasm', 'ipt', 'iam',
  'catpart', 'catproduct', 'prt', 'x_t', 'x_b', 'f3d', '3mf', 'ply',
  'dae', 'fbx',
] as const;

export const CAD_ACCEPTED_FORMATS: string[] = [
  ...CAD_PREVIEW_FORMATS,
  ...CAD_STORAGE_ONLY_FORMATS,
];

/** Limite de tamanho do upload (declarado na UI e no README). */
export const CAD_MAX_UPLOAD_BYTES = 150 * 1024 * 1024; // 150 MB

export function cadFileFormat(filename: string): string {
  const match = /\.([a-z0-9_]+)$/i.exec((filename ?? '').trim());
  return match ? match[1].toLowerCase() : '';
}

export type CadFormatKind = 'preview' | 'storage-only' | 'unsupported';

export function cadFormatKind(formatOrFilename: string): CadFormatKind {
  const format = formatOrFilename.includes('.')
    ? cadFileFormat(formatOrFilename)
    : formatOrFilename.toLowerCase();
  if ((CAD_PREVIEW_FORMATS as readonly string[]).includes(format)) return 'preview';
  if ((CAD_STORAGE_ONLY_FORMATS as readonly string[]).includes(format)) return 'storage-only';
  return 'unsupported';
}

export function formatCadBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '–';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = units[0];
  for (let i = 1; i < units.length && value >= 1024; i += 1) {
    value /= 1024;
    unit = units[i];
  }
  return `${fmtNumber(value, { maximumFractionDigits: 1 })} ${unit}`;
}

/** Nome do STL gerado a partir da cena demo (nunca se passa por oficial). */
export const CAD_DEMO_STL_FILENAME = 'calangoverso-modelo-cad-DEMO.stl';
export const CAD_DEMO_LABEL = 'Modelo demo procedural [DEMO]';

/** Teto do Storage no Supabase Free: arquivo acima disso é recusado pelo
 *  servidor ("The object exceeded the maximum allowed size"). */
export const CAD_STORAGE_MAX_BYTES = 50 * 1024 * 1024; // 50 MB
/** Meta da otimização automática de GLB no navegador (folga sob o teto). */
export const CAD_OPTIMIZE_TARGET_BYTES = 45 * 1024 * 1024; // 45 MB

/** Link do arquivo completo: só https do Google Drive/Docs. */
export function isValidCadExternalUrl(value: string): boolean {
  try {
    const url = new URL((value ?? '').trim());
    return url.protocol === 'https:'
      && (url.hostname === 'drive.google.com' || url.hostname === 'docs.google.com');
  } catch {
    return false;
  }
}
