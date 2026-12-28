// Árvore de montagem e associações do Modelo CAD (Fase 4 restante, P2).
// Lógica PURA, sem three.js e sem React: monta a hierarquia
// subsistema › conjunto › peça a partir do inventário de componentes que o
// viewer extrai do modelo carregado, busca componente por texto e define os
// modos visuais (sólido/transparente/raio-x/arame). Exercitada por
// `npm run test:cad-tree` (scripts/test-cad-tree.mjs).
//
// Honestidade do agrupamento: o conjunto vem, nesta ordem, da hierarquia
// real do arquivo (nós ancestrais da peça) ou de segmentos do nome
// ("Conjunto - peça" / "Subsistema — Conjunto — peça"). Sem nenhum dos
// dois, a peça cai no conjunto declarado "Conjunto não nomeado no
// arquivo" — nenhum conjunto é inventado a partir de heurística de palavra.

import {
  CAD_SUBSYSTEMS, CAD_SUBSYSTEM_BY_SLUG, CAD_UNGROUPED, CAD_UNGROUPED_COLOR,
  CAD_UNGROUPED_LABEL, isGenericCadPartName, normalizeCadName,
  type CadGroupKey, type CadPartNameSource, type CadPartNameStatus,
} from './cad';

/** Componente (peça) do modelo carregado, como o viewer o inventaria.
 *  Primitivas da mesma malha são uma peça só, com primitiveCount
 *  declarado; conjunto de instâncias é uma peça com instanceCount. */
export interface CadComponent {
  /** Identidade estável dentro do modelo (chave de associação, 0021). */
  id: string;
  /** Nome real da peça, ou o rótulo declarado de peça sem nome. */
  name: string;
  groupKey: CadGroupKey;
  /** Conjuntos ancestrais no arquivo, do mais externo ao mais interno. */
  assemblyPath: string[];
  /** Caixa envolvente nas unidades originais do arquivo (aproximada). */
  dimensions: { width: number; height: number; length: number } | null;
  /** Estado da identificação no arquivo (ondas N1 a N3). */
  nameStatus?: CadPartNameStatus;
  /** Texto genérico original, só detalhe secundário, nunca título. */
  genericName?: string | null;
  /** Fonte do nome útil (nó, malha, extras ou arquivo). */
  nameSource?: CadPartNameSource | null;
  /** Nome do material como pista declarada, nunca como nome. */
  materialHint?: string | null;
  /** Primitivas da malha que formam esta peça (1 no caso comum). */
  primitiveCount?: number;
  /** Instâncias do conjunto instanciado, quando o arquivo usa instancing. */
  instanceCount?: number;
}

export const CAD_UNNAMED_ASSEMBLY = 'Conjunto sem nome';

/** Segmentos de caminho que não são conjunto: raiz genérica do exportador,
 *  nome do subsistema (já é o nível de cima) e repetição do nome da peça. */
const GENERIC_PATH_SEGMENTS = new Set([
  'scene', 'root', 'modelo completo', 'model', 'assembly', 'montagem',
]);

function cleanAssemblyPath(component: {
  name: string;
  groupKey: CadGroupKey;
  assemblyPath: string[];
}): string[] {
  const pieceName = normalizeCadName(component.name);
  const subsystemName = component.groupKey === CAD_UNGROUPED
    ? null
    : normalizeCadName(CAD_SUBSYSTEM_BY_SLUG[component.groupKey].name);
  const subsystemSlug = component.groupKey === CAD_UNGROUPED
    ? null
    : normalizeCadName(component.groupKey);
  const cleaned: string[] = [];
  for (const segment of component.assemblyPath) {
    const label = (segment ?? '').trim();
    if (!label) continue;
    const normalized = normalizeCadName(label);
    if (!normalized || GENERIC_PATH_SEGMENTS.has(normalized)) continue;
    // Conjunto com nome genérico de corpo não identifica nada: sai do
    // caminho e a peça cai no conjunto declarado sem nome, se nada restar.
    if (isGenericCadPartName(label)) continue;
    // Segmento que só repete o subsistema ("Estrutura" dentro de Estrutura)
    // não é conjunto; segmento com mais informação ("Estrutura dianteira",
    // "Freios dianteiros") é conjunto e fica.
    if (normalized === pieceName || normalized === subsystemName
      || normalized === subsystemSlug) continue;
    if (cleaned.length > 0
      && normalizeCadName(cleaned[cleaned.length - 1]) === normalized) continue;
    cleaned.push(label);
  }
  return cleaned;
}

/**
 * Conjuntos derivados dos segmentos do nome da peça, quando o arquivo não
 * traz hierarquia: "Motor - bloco" → ["Motor"];
 * "Powertrain — Motor — bloco" → ["Motor"] (o 1º segmento é o subsistema);
 * "Motor — Bloco — tampa" → ["Motor", "Bloco"]. Nome de dois segmentos
 * com o subsistema na frente ("Estrutura — tubo lateral") NÃO deriva
 * conjunto: [].
 */
export function assemblyPathFromName(name: string): string[] {
  const segments = (name ?? '')
    .replace(/\[demo\]/gi, '')
    .split(/\s+(?:—|–|-|\/)\s+/)
    .map((segment) => segment.trim())
    .filter(Boolean);
  if (segments.length < 2) return [];
  // Só o NOME do subsistema como 1º segmento é prefixo de subsistema
  // ("Freios — pinça"); "Motor — bloco" e "Caixa de redução — carcaça"
  // têm conjunto no 1º segmento, mesmo casando com alias de subsistema.
  const firstIsSubsystem = CAD_SUBSYSTEMS.some(
    (subsystem) => normalizeCadName(subsystem.name)
      === normalizeCadName(segments[0]),
  );
  const path = firstIsSubsystem ? segments.slice(1, -1) : segments.slice(0, -1);
  return path;
}

/** Caminho de conjuntos efetivo da peça (hierarquia do arquivo primeiro). */
export function componentAssemblyPath(component: {
  name: string;
  groupKey: CadGroupKey;
  assemblyPath: string[];
}): string[] {
  const fromFile = cleanAssemblyPath(component);
  if (fromFile.length > 0) return fromFile;
  const fromName = assemblyPathFromName(component.name);
  return fromName.length > 0 ? fromName : [CAD_UNNAMED_ASSEMBLY];
}

/**
 * Chave estável do componente para associação persistida (migration 0021):
 * caminho normalizado + nome normalizado + ocorrência entre duplicados
 * idênticos. Sobrevive a reabrir o mesmo arquivo; trocar o modelo por uma
 * versão com peças renomeadas gera chaves novas (a associação antiga fica
 * na versão antiga, sem ser reapontada por adivinhação).
 */
export function cadComponentKey(
  component: {
    name: string; groupKey: CadGroupKey; assemblyPath: string[];
    genericName?: string | null;
  },
  occurrence = 1,
): string {
  const path = componentAssemblyPath(component)
    .map((segment) => normalizeCadName(segment))
    .join('/');
  // Peça sem nome: a chave usa o texto genérico original quando existe,
  // para peças sem nome distintas não colidirem além da ocorrência. O
  // rótulo declarado nunca vira identidade fingida na tela.
  const keyName = component.genericName?.trim()
    ? component.genericName
    : component.name;
  let base = `${component.groupKey}:${path}:${normalizeCadName(keyName)}`;
  // Teto da coluna component_key (0021: 500): nome/caminho muito longo é
  // truncado com hash determinístico do inteiro, sem colidir com o vizinho.
  if (base.length > 480) {
    let hash = 5381;
    for (let i = 0; i < base.length; i += 1) {
      hash = ((hash * 33) ^ base.charCodeAt(i)) >>> 0;
    }
    base = `${base.slice(0, 460)}#h${hash.toString(16)}`;
  }
  return occurrence > 1 ? `${base}#${occurrence}` : base;
}

/** Atribui ids únicos (chave + ocorrência) a um inventário bruto. */
export function assignCadComponentIds(
  raw: Omit<CadComponent, 'id'>[],
): CadComponent[] {
  const seen = new Map<string, number>();
  return raw.map((component) => {
    const base = cadComponentKey(component);
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    return {
      ...component,
      id: occurrence > 1 ? `${base}#${occurrence}` : base,
    };
  });
}

// ---------------------------------------------------------------------------
// Árvore subsistema › conjunto › peça
// ---------------------------------------------------------------------------

export type CadTreeNodeKind = 'subsistema' | 'conjunto' | 'peca';

export interface CadTreeNode {
  /** Id do nó na árvore (subsistema/conjunto) ou do componente (peça). */
  id: string;
  kind: CadTreeNodeKind;
  label: string;
  groupKey: CadGroupKey;
  /** Cor fixa do subsistema (cinza no sem-subsistema). */
  color: string;
  /** Peças sob este nó (1 na própria peça). */
  partCount: number;
  children: CadTreeNode[];
  /** Só na peça: o componente inventariado. */
  component?: CadComponent;
}

function subsystemLabel(key: CadGroupKey): string {
  return key === CAD_UNGROUPED
    ? CAD_UNGROUPED_LABEL
    : CAD_SUBSYSTEM_BY_SLUG[key].name;
}

function subsystemColor(key: CadGroupKey): string {
  return key === CAD_UNGROUPED
    ? CAD_UNGROUPED_COLOR
    : CAD_SUBSYSTEM_BY_SLUG[key].color;
}

/**
 * Monta a árvore a partir do inventário. Ordem: subsistemas na ordem fixa
 * do spec (sem-subsistema por último), conjuntos e peças em ordem
 * alfabética pt-BR. Subsistema sem peça não entra (a tela já declara
 * "sem peça neste modelo" na lista de subsistemas).
 */
export function buildCadTree(components: CadComponent[]): CadTreeNode[] {
  const order: CadGroupKey[] = [
    ...CAD_SUBSYSTEMS.map((subsystem) => subsystem.slug),
    CAD_UNGROUPED,
  ];
  const roots: CadTreeNode[] = [];
  for (const key of order) {
    const parts = components.filter((component) => component.groupKey === key);
    if (parts.length === 0) continue;
    const root: CadTreeNode = {
      id: `sub:${key}`,
      kind: 'subsistema',
      label: subsystemLabel(key),
      groupKey: key,
      color: subsystemColor(key),
      partCount: parts.length,
      children: [],
    };
    for (const component of parts) {
      let parent = root;
      const path = componentAssemblyPath(component);
      path.forEach((segment, depth) => {
        const nodeId = `conj:${key}:${path.slice(0, depth + 1)
          .map((part) => normalizeCadName(part)).join('/')}`;
        let node = parent.children.find((child) => child.id === nodeId);
        if (!node) {
          node = {
            id: nodeId,
            kind: 'conjunto',
            label: segment,
            groupKey: key,
            color: subsystemColor(key),
            partCount: 0,
            children: [],
          };
          parent.children.push(node);
        }
        node.partCount += 1;
        parent = node;
      });
      parent.children.push({
        id: component.id,
        kind: 'peca',
        label: component.name,
        groupKey: key,
        color: subsystemColor(key),
        partCount: 1,
        children: [],
        component,
      });
    }
    const sortNode = (node: CadTreeNode) => {
      node.children.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'conjunto' ? -1 : 1;
        return a.label.localeCompare(b.label, 'pt-BR');
      });
      node.children.forEach(sortNode);
    };
    sortNode(root);
    roots.push(root);
  }
  return roots;
}

/** Ids de todos os nós expansíveis (subsistemas e conjuntos). */
export function cadTreeExpandableIds(tree: CadTreeNode[]): string[] {
  const ids: string[] = [];
  const walk = (node: CadTreeNode) => {
    if (node.kind !== 'peca') ids.push(node.id);
    node.children.forEach(walk);
  };
  tree.forEach(walk);
  return ids;
}

/** Ancestrais (subsistema/conjuntos) de um componente, para expandir a
 *  árvore até ele quando a seleção vem do clique no 3D ou da busca. */
export function cadTreeAncestorIds(
  tree: CadTreeNode[],
  componentId: string,
): string[] {
  const search = (node: CadTreeNode, trail: string[]): string[] | null => {
    if (node.kind === 'peca') return node.id === componentId ? trail : null;
    for (const child of node.children) {
      const found = search(child, [...trail, node.id]);
      if (found) return found;
    }
    return null;
  };
  for (const root of tree) {
    const found = search(root, []);
    if (found) return found;
  }
  return [];
}

// ---------------------------------------------------------------------------
// Busca de componente
// ---------------------------------------------------------------------------

export interface CadTreeSearch {
  /** Árvore podada: só ramos com peça que casa com a busca. */
  tree: CadTreeNode[];
  /** Ids dos componentes que casam. */
  matchIds: string[];
  /** Nós para expandir para revelar todos os resultados. */
  expandIds: string[];
}

/**
 * Busca por texto livre (acento/caixa livres, todos os termos precisam
 * casar) sobre nome da peça, conjunto e subsistema. Consulta vazia devolve
 * a árvore inteira sem matches marcados.
 */
export function searchCadTree(
  tree: CadTreeNode[],
  query: string,
): CadTreeSearch {
  const terms = normalizeCadName(query).split(' ').filter(Boolean);
  if (terms.length === 0) return { tree, matchIds: [], expandIds: [] };
  const matchIds: string[] = [];
  const expandIds = new Set<string>();

  const prune = (
    node: CadTreeNode,
    trailLabels: string[],
    trailIds: string[],
  ): CadTreeNode | null => {
    if (node.kind === 'peca') {
      // Busca também pelo detalhe declarado: texto genérico original e
      // pista de material encontram a peça sem nome sem virar título.
      const haystack = normalizeCadName([
        ...trailLabels,
        node.label,
        node.component?.genericName ?? '',
        node.component?.materialHint ?? '',
        node.component?.nameStatus === 'nomeada' ? '' : 'sem nome',
      ].join(' '));
      if (!terms.every((term) => haystack.includes(term))) return null;
      matchIds.push(node.id);
      trailIds.forEach((id) => expandIds.add(id));
      return node;
    }
    const children = node.children
      .map((child) => prune(
        child,
        [...trailLabels, node.label],
        [...trailIds, node.id],
      ))
      .filter((child): child is CadTreeNode => child != null);
    if (children.length === 0) return null;
    return {
      ...node,
      children,
      partCount: children.reduce((sum, child) => sum + child.partCount, 0),
    };
  };

  const pruned = tree
    .map((root) => prune(root, [], []))
    .filter((node): node is CadTreeNode => node != null);
  return { tree: pruned, matchIds, expandIds: [...expandIds] };
}

// ---------------------------------------------------------------------------
// Modos visuais do viewer (three.js existente, sem dependência nova)
// ---------------------------------------------------------------------------

export type CadVisualMode = 'solido' | 'transparente' | 'raio-x' | 'arame';

export const CAD_VISUAL_MODES: { mode: CadVisualMode; label: string }[] = [
  { mode: 'solido', label: 'Sólido' },
  { mode: 'transparente', label: 'Transparente' },
  { mode: 'raio-x', label: 'Raio-X' },
  { mode: 'arame', label: 'Arame' },
];

export interface CadVisualModeSettings {
  opacity: number;
  transparent: boolean;
  depthWrite: boolean;
  wireframe: boolean;
  /** Brilho emissivo base (raio-x realça o contorno interno). */
  emissiveBoost: number;
}

export function cadVisualModeSettings(
  mode: CadVisualMode,
): CadVisualModeSettings {
  switch (mode) {
    case 'transparente':
      return {
        opacity: 0.45, transparent: true, depthWrite: false,
        wireframe: false, emissiveBoost: 0,
      };
    case 'raio-x':
      return {
        opacity: 0.14, transparent: true, depthWrite: false,
        wireframe: false, emissiveBoost: 0.35,
      };
    case 'arame':
      return {
        opacity: 1, transparent: false, depthWrite: true,
        wireframe: true, emissiveBoost: 0,
      };
    case 'solido':
    default:
      return {
        opacity: 1, transparent: false, depthWrite: true,
        wireframe: false, emissiveBoost: 0,
      };
  }
}

// ---------------------------------------------------------------------------
// Associações componente ↔ registros existentes (migration 0021)
// ---------------------------------------------------------------------------

export type CadLinkType =
  | 'tarefa' | 'compra' | 'documento' | 'estoque' | 'subsistema';

export const CAD_LINK_TYPES: { type: CadLinkType; label: string }[] = [
  { type: 'tarefa', label: 'Tarefa' },
  { type: 'compra', label: 'Compra' },
  { type: 'documento', label: 'Documento' },
  { type: 'estoque', label: 'Item de estoque' },
  { type: 'subsistema', label: 'Subsistema' },
];

/** Coluna FK de cad_component_links para cada tipo (0021). */
export const CAD_LINK_FK: Record<CadLinkType, string> = {
  tarefa: 'task_id',
  compra: 'purchase_request_id',
  documento: 'document_id',
  estoque: 'inventory_item_id',
  subsistema: 'subsystem_id',
};

export interface CadComponentLink {
  id: string;
  cadModelId: string;
  componentKey: string;
  componentName: string;
  subsystemSlug: string | null;
  linkType: CadLinkType;
  /** Id do registro associado (na tabela do tipo). */
  targetId: string;
  createdAt: string | null;
}

/** Linha crua de cad_component_links → associação tipada (null se inválida). */
export function cadLinkFromRow(
  row: Record<string, unknown>,
): CadComponentLink | null {
  const linkType = row.link_type as CadLinkType;
  if (!CAD_LINK_TYPES.some((entry) => entry.type === linkType)) return null;
  const targetId = row[CAD_LINK_FK[linkType]];
  if (typeof row.id !== 'string' || typeof targetId !== 'string') return null;
  return {
    id: row.id,
    cadModelId: String(row.cad_model_id ?? ''),
    componentKey: String(row.component_key ?? ''),
    componentName: String(row.component_name ?? ''),
    subsystemSlug: typeof row.subsystem_slug === 'string'
      ? row.subsystem_slug : null,
    linkType,
    targetId,
    createdAt: typeof row.created_at === 'string' ? row.created_at : null,
  };
}

/** Erro de leitura/escrita indica migration 0021 ainda não aplicada? */
export function isMissingCadLinksTable(message: string): boolean {
  return /cad_component_links/.test(message)
    && /(does not exist|not find|schema cache|PGRST205|42P01)/i.test(message);
}
