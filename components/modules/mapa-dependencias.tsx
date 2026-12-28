'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle, ArrowLeft, ArrowRight, Car, CheckSquare, ChevronRight, Cog,
  Crosshair, Download, Expand, ExternalLink, FileCog, Flag, FlaskConical,
  Focus, Gauge, HelpCircle, KanbanSquare, Link2, ListTree, Maximize,
  MoreHorizontal, Network, Package, Pencil, Pin, PinOff, Play, Plus,
  Printer, Redo2, Route, Save, Search, ShoppingCart, Shrink, SlidersHorizontal,
  Sparkles, Trash2, Trophy, Undo2, Users, Workflow, X, ZoomIn, ZoomOut,
  type LucideIcon,
} from 'lucide-react';
import {
  useCallback, useEffect, useMemo, useRef, useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { downloadCsvText } from '@/lib/csv';
import { useScreenEntityReference } from '../contexto-entidade';
import { SubsystemIcon } from '../subsystem-icon';
import { downloadBlob } from '@/lib/download';
import { fmtDate, fmtDateTimeFull } from '@/lib/format';
import {
  applyGraphFilters, applyGraphPreset, bottleneckRadar, canCreateTeamGraphView,
  canEditGraphView, canManageRelation, canSeeGraphView, clusterGraph,
  criticalPath, criticalPathSentence, currentWaitingRelations,
  decodeMapUrlState, degreeMap,
  dependencies, dependents, edgePath, EMPTY_GRAPH_FILTERS,
  encodeMapUrlState, ENTITY_COLORS, ENTITY_LABELS,
  focusSubgraph as focusSet, focusWaitingAnswer, getGraph, GRAPH_PRESETS,
  GRAPH_VIEW_LABELS,
  GRAPH_VIEW_META, graphIndicators, graphListGroups, graphToCsv,
  graphToJson, graphToSvg, groupMembers, hasActiveGraphFilters,
  hasMapUrlState, hoverCard, impactAnalysis, impactSentence, indexGraph,
  initialGraphEntry, layoutGraph, LayoutHistory, lodForZoom, mascotTip,
  memberLoad, neighbors, nodeHierarchy, parseGraphView, parseNodeId,
  pruneToWaiting, RELATION_LABELS, scopeWaitingAnswer, searchGrouped,
  SelectionHistory, serializeGraphView, showEdgeLabel, simulate,
  simulationSentence, sortAnswerNodes, tasksVisibleInGraph,
  TEMPORAL_LABELS, validateManualRelation, validateTemporalDependency,
  viewSubgraph, withoutHistoricalNodes,
  type FocusDirection, type Graph, type GraphEdge, type GraphEvent,
  type GraphFilters, type GraphNode, type GraphPresetId, type GraphViewMode,
  type GraphViewScope, type ImpactResult, type NodePosition,
  type SimulationResult, type SimulationScenario,
} from '@/lib/graph';
import { canHierarquia as can } from '@/lib/hierarquia';
import {
  dicasAtivas, readAssistentePrefs, writeAssistentePrefs,
} from '@/lib/preferences';
import { useHub } from '@/lib/store';
import type {
  GraphEntityType, RelationType, TaskDependency, TemporalDependencyType,
} from '@/lib/types';
import {
  btnGhost, btnPrimary, cardCls, ConfirmDeleteModal, Field, inputCls,
  Modal, PageHeader,
} from '../ui';
import { tabHeader } from '@/lib/nav';
import { CompactEmpty, IndicatorStrip, Pill } from './shared';
import {
  ENTITY_TYPES, NODE_ICONS, RELATION_TYPES, VIEW_ICONS, VIEW_MODES,
  chipCls, selectCls, type BottomTab, type RelationForm, type SideTab,
} from './mapa-dependencias-base';

// ---------------------------------------------------------------------------
// Mapa de Dependências (Projetos › Mapa, desde 2026-12-27).
//
// Canvas próprio em SVG + nós HTML (sem @xyflow/react/ELK/d3-force — decisão
// e custo documentados no README). Lógica pura em lib/graph.ts; aqui só
// interação. M1 (navegação): toolbar flutuante sobre o canvas, seletor
// segmentado de visões (última lembrada por usuário), entrada leve
// (Bloqueios ou protótipo ativo) + "mostrar tudo", clusters recolhíveis por
// subsistema com contagem (sem corte invisível), breadcrumb/histórico de
// seleção, Ctrl+K agrupado, atalhos "?", minimapa clicável + zoom/100%.
// M2 (estética): hierarquia/LOD de nó, arestas curvas, legenda no canvas,
// transição entre layouts, mini-cartão de hover. M3 (função): painel
// inferior em abas, lateral Detalhes|Relações|Histórico, presets de
// pergunta, estado compartilhável na URL, visualização pessoal/equipe,
// conectar arrastando com prévia + menu de tipo, membros agrupados.
// Mantém: 8 visões, Modo Foco, filtros, dependência temporal com ciclo
// recusado, quem trava quem, impacto, simulação, sequência sem folga,
// exportações e mascote. MP1/MP2: perguntas prontas e resposta em lista
// no topo, desenho depois como apoio; recorte padrão do protótipo atual
// só com espera e bloqueio; Ver tudo, exportar, salvar visualização e
// arrastar para conectar no menu secundário.
// ---------------------------------------------------------------------------

export function MapaDependenciasModule() {
  const { data, currentUser, addRecord, updateRecord, removeRecord, toast, mode } = useHub();
  const router = useRouter();
  const searchParams = useSearchParams();
  const has = useCallback(
    (p: Parameters<typeof can>[1]) => can(currentUser, p), [currentUser]);

  const fullGraph = useMemo(
    () => getGraph(data, { has, userId: currentUser?.id }),
    [data, has, currentUser?.id]);
  const fullById = useMemo(() => indexGraph(fullGraph), [fullGraph]);
  // CPM só sobre tarefas visíveis no grafo: tarefa sem permissão não vaza
  // por título/duração na aba Caminho crítico nem nos presets.
  const visibleTasks = useMemo(
    () => tasksVisibleInGraph(fullGraph, data.tasks, data.task_dependencies),
    [fullGraph, data.tasks, data.task_dependencies]);
  const cpm = useMemo(
    () => criticalPath(visibleTasks.tasks, visibleTasks.taskDeps),
    [visibleTasks]);

  // ---- estado da tela -------------------------------------------------------
  const [filters, setFilters] = useState<GraphFilters>(EMPTY_GRAPH_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [viewMode, setViewMode] = useState<GraphViewMode>('global');
  const [focusId, setFocusId] = useState<string | null>(null);
  const [focusDepth, setFocusDepth] = useState<number>(2);
  const [focusDirection, setFocusDirection] = useState<FocusDirection>('ambos');
  const [focusDimOnly, setFocusDimOnly] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [detailed, setDetailed] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [expandedClusters, setExpandedClusters] = useState<Set<string>>(new Set());
  const [membersGrouped, setMembersGrouped] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [entryNote, setEntryNote] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(true);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [hover, setHover] = useState<{ nodeId: string; x: number; y: number } | null>(null);
  const [connectMenu, setConnectMenu] = useState<{
    sourceId: string; targetId: string; x: number; y: number;
  } | null>(null);
  const [connectHoverId, setConnectHoverId] = useState<string | null>(null);
  const [saveScope, setSaveScope] = useState<GraphViewScope>('pessoal');
  const [presetNote, setPresetNote] = useState<string | null>(null);
  const [presetAnswer, setPresetAnswer] = useState<string[]>([]);
  const [questionId, setQuestionId] = useState<GraphPresetId | null>(null);
  const [answerHeading, setAnswerHeading] = useState(
    'O que está travando o carro?');
  const [answerNodes, setAnswerNodes] = useState<GraphNode[]>([]);
  const [showStructure, setShowStructure] = useState(false);
  const currentGraph = useMemo(
    () => withoutHistoricalNodes(fullGraph, {
      includeHistory: filters.includeHistory,
    }),
    [fullGraph, filters.includeHistory]);
  const indicators = useMemo(
    () => graphIndicators(fullGraph, cpm.criticalIds, {
      includeHistory: filters.includeHistory,
    }),
    [fullGraph, cpm.criticalIds, filters.includeHistory]);
  const bottlenecks = useMemo(
    () => bottleneckRadar(currentGraph), [currentGraph]);
  const [connectEnabled, setConnectEnabled] = useState(false);
  const [bottomTab, setBottomTab] = useState<BottomTab>('radar');
  const [animateLayout, setAnimateLayout] = useState(false);
  const [sideTab, setSideTab] = useState<SideTab>('detalhes');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [listMode, setListMode] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const selectionHistoryRef = useRef(new SelectionHistory());
  const [, setSelectionTick] = useState(0);
  const [viewport, setViewport] = useState({ x: 0, y: 0, k: 0.85 });
  const [positions, setPositions] = useState<Record<string, NodePosition>>({});
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(new Set());
  const [contextMenu, setContextMenu] = useState<{ nodeId: string; x: number; y: number } | null>(null);
  const [relationForm, setRelationForm] = useState<RelationForm | null>(null);
  const [confirmDeleteRelation, setConfirmDeleteRelation] = useState<GraphEdge | null>(null);
  const [saveViewName, setSaveViewName] = useState<string | null>(null);
  const [confirmDeleteView, setConfirmDeleteView] = useState<
    (typeof data.graph_views)[number] | null>(null);
  const [impact, setImpact] = useState<ImpactResult | null>(null);
  const [impactDirection, setImpactDirection] = useState<'downstream' | 'upstream' | 'ambos'>('downstream');
  const [impactAlgorithm, setImpactAlgorithm] = useState<'bfs' | 'dfs'>('bfs');
  const [simulation, setSimulation] = useState<SimulationResult | null>(null);
  const [simKind, setSimKind] = useState<SimulationScenario['kind']>('atraso');
  const [simNodeId, setSimNodeId] = useState('');
  const [simDays, setSimDays] = useState('5');
  const [simPredId, setSimPredId] = useState('');
  const [simSuccId, setSimSuccId] = useState('');
  const [simTemporalType, setSimTemporalType] = useState<TemporalDependencyType>('FS');
  const [mascot, setMascot] = useState<{ event: GraphEvent; text: string } | null>(null);
  const [mascotOff, setMascotOff] = useState(false);
  const mascotOffRef = useRef(false);
  const [dark, setDark] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  const canvasRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef(new LayoutHistory({ positions: {}, pinned: [] }));
  const [, setHistoryTick] = useState(0);
  const dragRef = useRef<{
    kind: 'pan' | 'node' | 'connect';
    nodeId?: string;
    startX: number; startY: number;
    origX: number; origY: number;
    moved: boolean;
    currentX?: number; currentY?: number;
  } | null>(null);
  const [connectLine, setConnectLine] = useState<{ from: string; x: number; y: number } | null>(null);
  const initialFocusDone = useRef(false);
  const entryDoneRef = useRef(false);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ dist: number; k: number } | null>(null);
  const lastViewRef = useRef<GraphViewMode>('global');

  const showMascot = useCallback((event: GraphEvent, context?: { count?: number; label?: string }) => {
    if (mascotOff || mascotOffRef.current) return;
    try {
      const seen = JSON.parse(
        localStorage.getItem('calangoverso-mapa-mascote-vistos') ?? '[]',
      ) as string[];
      if (seen.includes(event)) return;
      localStorage.setItem(
        'calangoverso-mapa-mascote-vistos', JSON.stringify([...seen, event]));
    } catch { /* sem localStorage: mostra */ }
    setMascot({ event, text: mascotTip(event, context) });
  }, [mascotOff]);

  useEffect(() => {
    // Dica do Mapa segue a preferência geral do mascote (MP1): sem
    // toggle próprio. Quem ocultou o mascote ou desligou as dicas em
    // Configurações não recebe dica aqui.
    if (currentUser?.id) {
      const prefs = readAssistentePrefs(currentUser.id);
      const off = !prefs.mascoteVisivel || !dicasAtivas(prefs);
      mascotOffRef.current = off;
      setMascotOff(off);
    }
    showMascot('GRAPH_OPENED');
    setDark(document.documentElement.classList.contains('dark'));
    setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const observer = new MutationObserver(() =>
      setDark(document.documentElement.classList.contains('dark')));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Busca com debounce (250ms) -> filtro q.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((f) => (f.q === searchInput ? f : { ...f, q: searchInput }));
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const resolveNodeId = useCallback((id: string | null | undefined): string | null => {
    if (!id) return null;
    if (fullById.has(id)) return id;
    const parsed = parseNodeId(id);
    if (!parsed) return null;
    return fullGraph.nodes.find((n) => n.entityId === parsed.entityId
      && (n.type === 'tarefa' || n.type === 'marco'))?.id ?? null;
  }, [fullById, fullGraph.nodes]);

  // Entrada do mapa (MP1): cada porta entrega o recorte que promete, em
  // lista primeiro. Link com estado restaura o recorte e deriva a lista
  // dele; "Ver no mapa" (?foco=) responde quem o registro trava e quem o
  // trava; indicador de bloqueadas chega filtrado; sem link, abre na
  // pergunta "O que está travando o carro?" no protótipo atual, só com
  // espera e bloqueio. Ver tudo nunca é a tela inicial.
  useEffect(() => {
    if (entryDoneRef.current || fullGraph.nodes.length === 0) return;
    entryDoneRef.current = true;
    initialFocusDone.current = true;
    const params = new URLSearchParams(searchParams.toString());
    if (hasMapUrlState(params)) {
      const state = decodeMapUrlState(params);
      if (state.viewMode) { setViewMode(state.viewMode); lastViewRef.current = state.viewMode; }
      if (state.filters) { setFilters(state.filters); setSearchInput(state.filters.q); }
      const focus = resolveNodeId(state.focusId);
      if (focus) setFocusId(focus);
      else if (state.focusId) {
        toast('Entidade do link não encontrada ou sem permissão.', 'erro');
      }
      if (state.focusDepth) setFocusDepth(state.focusDepth);
      if (state.focusDirection) setFocusDirection(state.focusDirection);
      const selected = resolveNodeId(state.selectedId);
      if (selected) {
        setSelectedIds(new Set([selected]));
        selectionHistoryRef.current.push(selected);
        setSelectionTick((t) => t + 1);
      }
      if (state.zoom) setViewport((v) => ({ ...v, k: state.zoom as number }));
      if (state.expandedClusters) setExpandedClusters(new Set(state.expandedClusters));
      if (state.membersGrouped === false) setMembersGrouped(false);
      if (state.showAll) { setShowAll(true); setShowStructure(true); }
      if (state.showStructure) setShowStructure(true);
      const entryFilters = state.filters ?? EMPTY_GRAPH_FILTERS;
      if (state.scope) {
        // Cadeia completa da seção embutida: recorte do escopo inteiro,
        // não foco do recipiente. O filtro do escopo fica aplicado e a
        // lista responde travando, travado por e bloqueados dele.
        const scopeNode = fullById.get(
          `${state.scope.kind}:${state.scope.id}`);
        const scopeFilters: GraphFilters = {
          ...entryFilters,
          prototypeId: state.scope.kind === 'prototipo'
            ? state.scope.id : entryFilters.prototypeId,
          subsystemId: state.scope.kind === 'subsistema'
            ? state.scope.id : entryFilters.subsystemId,
          projectId: state.scope.kind === 'projeto'
            ? state.scope.id : entryFilters.projectId,
        };
        setFilters(scopeFilters);
        const answer = scopeWaitingAnswer(
          fullGraph, state.scope,
          scopeNode ? `"${scopeNode.label}"` : 'escopo pedido');
        setQuestionId(null);
        setAnswerHeading(answer.heading);
        setPresetAnswer(answer.lines);
        setAnswerNodes(answer.answerNodes);
        setEntryNote('Cadeia completa do escopo, em lista. Desenho depois.');
      } else if (focus && fullById.get(focus)) {
        // Recipiente responde pelo escopo: quem espera são as tarefas
        // dentro dele, não o nó do carro, subsistema ou projeto.
        const node = fullById.get(focus) as GraphNode;
        const answer = focusWaitingAnswer(fullGraph, node);
        setQuestionId(null);
        setAnswerHeading(answer.heading);
        setPresetAnswer(answer.lines);
        setAnswerNodes(answer.answerNodes);
        setEntryNote(`Recorte de "${node.label}", em lista. Desenho depois.`);
        showMascot('GRAPH_FOCUS_MODE');
      } else if (entryFilters.onlyOverdueOrBlocked) {
        const attention = sortAnswerNodes(fullGraph.nodes.filter((n) =>
          (n.overdue || n.blocked)
          && (!entryFilters.subsystemId
            || n.subsystemIds.includes(entryFilters.subsystemId))));
        const overdueCount = attention.filter((n) => n.overdue).length;
        const blockedCount = attention.filter((n) => n.blocked).length;
        const subName = entryFilters.subsystemId
          ? fullById.get(`subsistema:${entryFilters.subsystemId}`)?.label
          : null;
        setQuestionId(null);
        setAnswerHeading(subName
          ? `Em atraso e bloqueadas de ${subName}`
          : 'Em atraso e bloqueadas da equipe');
        setPresetAnswer([
          `${overdueCount} em atraso e ${blockedCount} bloqueadas `
          + `neste recorte, ${attention.length} itens no total. `
          + 'Item nos dois estados aparece uma vez só.',
        ]);
        setAnswerNodes(attention);
        setEntryNote('Recorte do indicador, em lista. Desenho depois.');
      } else if (entryFilters.onlyBlocked) {
        const blocked = sortAnswerNodes(fullGraph.nodes.filter((n) => n.blocked
          && (!entryFilters.subsystemId
            || n.subsystemIds.includes(entryFilters.subsystemId))));
        const subName = entryFilters.subsystemId
          ? fullById.get(`subsistema:${entryFilters.subsystemId}`)?.label
          : null;
        setQuestionId(null);
        setAnswerHeading(subName
          ? `Bloqueadas de ${subName}`
          : 'Bloqueadas da equipe');
        setPresetAnswer([blocked.length
          ? `${blocked.length} ${blocked.length === 1 ? 'item bloqueado' : 'itens bloqueados'} neste recorte, o mesmo número do indicador.`
          : 'Nada bloqueado neste recorte.']);
        setAnswerNodes(blocked);
        setEntryNote('Recorte do indicador, em lista. Desenho depois.');
      } else if (state.showAll) {
        setQuestionId(null);
        setAnswerHeading('Ver tudo');
        setPresetAnswer([
          'Tudo que você pode ver, com estrutura, sem o histórico de '
          + 'registro encerrado. Ligue o filtro Histórico para incluir.',
        ]);
        setAnswerNodes([]);
        setEntryNote('Ver tudo, pedido no link.');
      } else {
        setQuestionId(null);
        setAnswerHeading('Resposta do recorte');
        const recorte = viewSubgraph(
          applyGraphFilters(fullGraph, entryFilters,
            { criticalIds: cpm.criticalIds }),
          state.viewMode ?? 'fluxo', cpm.criticalIds);
        setAnswerNodes(sortAnswerNodes(
          recorte.nodes.filter((n) => n.blocked || n.overdue)));
        setPresetAnswer(['Recorte do link, em lista. Desenho depois.']);
        setEntryNote('Recorte do link restaurado.');
      }
      return;
    }
    const entry = initialGraphEntry(fullGraph);
    const result = applyGraphPreset(entry.questionId, fullGraph, {
      cpm, subsystemName: (id) => (id
        ? fullById.get(`subsistema:${id}`)?.label ?? 'Geral' : 'Geral'),
    });
    setQuestionId(entry.questionId);
    setAnswerHeading('O que está travando o carro?');
    setFilters(result.filters);
    setViewMode(entry.viewMode);
    lastViewRef.current = entry.viewMode;
    setBottomTab(result.bottomTab);
    setPresetAnswer(result.answer);
    setAnswerNodes(result.answerNodes);
    setShowStructure(false);
    setEntryNote(entry.explanation);
    if (result.answerNodes.length) {
      showMascot('GRAPH_BLOCKED_VIEW', { count: result.answerNodes.length });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullGraph.nodes.length]);

  // Estado exato na URL (M3.14), sem recarregar: replaceState com debounce.
  useEffect(() => {
    if (!entryDoneRef.current) return;
    const timer = setTimeout(() => {
      const params = encodeMapUrlState({
        viewMode, filters, focusId, focusDepth, focusDirection,
        selectedId: selectedIds.size === 1 ? [...selectedIds][0] : null,
        zoom: viewport.k, expandedClusters: [...expandedClusters],
        membersGrouped, showAll, showStructure,
      });
      window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
    }, 400);
    return () => clearTimeout(timer);
  }, [viewMode, filters, focusId, focusDepth, focusDirection, selectedIds,
    viewport.k, expandedClusters, membersGrouped, showAll, showStructure]);

  // ---- pipeline: filtros -> visão -> foco -> limite --------------------------
  const visibleGraph = useMemo(() => {
    let graph = applyGraphFilters(fullGraph, filters, {
      criticalIds: cpm.criticalIds,
      keepIds: new Set([
        ...expandedIds, ...selectedIds,
        ...(focusId ? [focusId] : []),
        ...answerNodes.map((n) => n.id),
      ]),
    });
    graph = viewSubgraph(graph, viewMode, cpm.criticalIds);
    // MP1: desenho padrão só com espera e bloqueio. Estrutura óbvia
    // (pertence, contém, responsável) entra só se a pessoa pedir no
    // botão Estrutura ou em Ver tudo. Filtro explícito mantém os itens
    // filtrados e poda só as linhas; recorte de escopo poda os itens
    // sem espera nem bloqueio também.
    if (!showStructure && !showAll) {
      const explicitFilter = Boolean(
        filters.q.trim() || filters.projectId || filters.entityTypes.length
        || filters.relationTypes.length || filters.status || filters.priority
        || filters.assigneeId || filters.onlyOverdue || filters.onlyBlocked
        || filters.onlyCritical || filters.onlyUnassigned
        || filters.onlyIsolated || filters.onlyPendingPurchases
        || filters.onlyLowStock || filters.dueWithinDays > 0);
      if (explicitFilter) {
        const waitingIds = new Set(
          currentWaitingRelations(graph).map((rel) => rel.edge.id));
        graph = {
          nodes: graph.nodes,
          edges: graph.edges.filter((e) => waitingIds.has(e.id)),
        };
      } else {
        graph = pruneToWaiting(graph, new Set([
          ...expandedIds, ...selectedIds,
          ...(focusId ? [focusId] : []),
          ...answerNodes.map((n) => n.id),
        ]));
      }
    }
    if (focusId && !focusDimOnly && graph.nodes.some((n) => n.id === focusId)) {
      const { focusedIds } = focusSet(graph, focusId, focusDepth, focusDirection);
      graph = {
        nodes: graph.nodes.filter((n) => focusedIds.has(n.id) || expandedIds.has(n.id)),
        edges: graph.edges.filter((e) =>
          (focusedIds.has(e.source) || expandedIds.has(e.source))
          && (focusedIds.has(e.target) || expandedIds.has(e.target))),
      };
    }
    if (hiddenIds.size) {
      graph = {
        nodes: graph.nodes.filter((n) => !hiddenIds.has(n.id)),
        edges: graph.edges.filter((e) => !hiddenIds.has(e.source) && !hiddenIds.has(e.target)),
      };
    }
    return graph;
  }, [fullGraph, filters, viewMode, cpm.criticalIds, expandedIds, focusId,
    focusDimOnly, focusDepth, focusDirection, hiddenIds, showStructure,
    showAll, selectedIds, answerNodes]);

  // Nomes resolvidos só pelo grafo visível: área sem permissão de leitura
  // não aparece em filtro, cluster, impacto, radar ou exportação.
  const subsystemName = useCallback(
    (id: string | null) => (id
      ? fullById.get(`subsistema:${id}`)?.label ?? 'Geral'
      : 'Geral'),
    [fullById]);
  const memberLabel = useCallback(
    (id: string) => fullById.get(`membro:${id}`)?.label
      ?? 'responsável (sem permissão de membros)',
    [fullById]);
  const entityLabel = useCallback(
    (type: GraphEntityType, id: string) =>
      fullById.get(`${type}:${id}`)?.label ?? '–',
    [fullById]);
  // Clusters por subsistema + membros agrupados substituem o corte de 120
  // nós: o que está recolhido aparece como nó com contagem (M1.3/M3.16).
  // Foco/selecionados/expandidos nunca são escondidos pelo agrupamento.
  const keepVisibleIds = useMemo(() => new Set<string>([
    ...expandedIds, ...selectedIds, ...(focusId ? [focusId] : []),
  ]), [expandedIds, selectedIds, focusId]);
  const clustered = useMemo(() => {
    const recorteDireto = hasActiveGraphFilters(filters) || Boolean(focusId)
      || viewMode === 'bloqueios' || viewMode === 'caminho-critico';
    const keep = recorteDireto
      ? new Set([...keepVisibleIds, ...visibleGraph.nodes.map((n) => n.id)])
      : keepVisibleIds;
    return clusterGraph(visibleGraph, expandedClusters, subsystemName,
      { keepIds: keep });
  }, [visibleGraph, expandedClusters, subsystemName, keepVisibleIds,
    filters, focusId, viewMode]);
  const grouped = useMemo(
    () => groupMembers(clustered.graph,
      membersGrouped && !filters.q.trim() && !filters.assigneeId,
      subsystemName, { keepIds: keepVisibleIds }),
    [clustered.graph, membersGrouped, filters.q, filters.assigneeId,
      subsystemName, keepVisibleIds]);
  const limitedGraph = grouped.graph;
  const hiddenCount = clustered.hiddenCount + grouped.hiddenCount;
  const visibleById = useMemo(() => indexGraph(limitedGraph), [limitedGraph]);
  const degree = useMemo(() => degreeMap(limitedGraph), [limitedGraph]);
  const neighborIdsOfSelected = useMemo(() => {
    if (selectedIds.size !== 1) return null;
    const id = [...selectedIds][0];
    const ids = new Set<string>([id]);
    for (const e of limitedGraph.edges) {
      if (e.source === id) ids.add(e.target);
      if (e.target === id) ids.add(e.source);
    }
    return ids;
  }, [selectedIds, limitedGraph.edges]);

  const focusDimIds = useMemo(() => {
    if (!focusId || !focusDimOnly) return null;
    return focusSet(limitedGraph, focusId, focusDepth, focusDirection).focusedIds;
  }, [limitedGraph, focusId, focusDimOnly, focusDepth, focusDirection]);

  const highlightIds = useMemo(() => {
    const ids = new Set<string>();
    if (impact?.origin) {
      ids.add(impact.origin.id);
      for (const e of impact.entries) ids.add(e.node.id);
    }
    return ids;
  }, [impact]);

  // Layout: troca de visão recalcula; filtro novo só posiciona quem falta
  // (posição manual do usuário não é destruída por filtrar).
  useEffect(() => {
    const viewChanged = lastViewRef.current !== viewMode;
    const missing = limitedGraph.nodes.filter((n) => !positions[n.id]);
    if (!viewChanged && !missing.length) return;
    const pinned: Record<string, NodePosition> = {};
    for (const id of pinnedIds) if (positions[id]) pinned[id] = positions[id];
    const fresh = layoutGraph(limitedGraph, viewMode, { focusId, pinned });
    if (viewChanged) {
      lastViewRef.current = viewMode;
      if (!reducedMotion) {
        setAnimateLayout(true);
        setTimeout(() => setAnimateLayout(false), 520);
      }
      setPositions((prev) => ({ ...prev, ...fresh }));
      return;
    }
    setPositions((prev) => {
      const next = { ...prev };
      for (const node of missing) next[node.id] = fresh[node.id] ?? { x: 0, y: 0 };
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limitedGraph, viewMode]);

  // Primeiro layout: inicializa o histórico (desfazer nunca volta a um
  // mapa vazio) e ajusta à tela (layouts nascem centrados na origem).
  const fittedRef = useRef(false);
  useEffect(() => {
    if (fittedRef.current || limitedGraph.nodes.length === 0) return;
    const placed = limitedGraph.nodes.filter((n) => positions[n.id]);
    if (placed.length < limitedGraph.nodes.length) return;
    fittedRef.current = true;
    historyRef.current.reset({ positions, pinned: [...pinnedIds] });
    setHistoryTick((t) => t + 1);
    if (!focusId) fitView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limitedGraph.nodes.length, positions]);

  const pushHistory = useCallback((nextPositions: Record<string, NodePosition>, nextPinned: Set<string>) => {
    historyRef.current.push({ positions: nextPositions, pinned: [...nextPinned] });
    setHistoryTick((t) => t + 1);
  }, []);

  const centerOn = useCallback((nodeId: string, zoom?: number) => {
    const pos = positions[nodeId];
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!pos || !rect) return;
    setViewport((v) => {
      const k = zoom ?? Math.max(v.k, 0.9);
      return { k, x: rect.width / 2 - pos.x * k, y: rect.height / 2 - pos.y * k };
    });
  }, [positions]);

  // Centra no foco da URL assim que a posição existe.
  const centeredFocusRef = useRef<string | null>(null);
  useEffect(() => {
    if (focusId && positions[focusId] && centeredFocusRef.current !== focusId) {
      centeredFocusRef.current = focusId;
      centerOn(focusId, 0.95);
    }
  }, [focusId, positions, centerOn]);

  const fitView = useCallback(() => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const placed = limitedGraph.nodes.map((n) => positions[n.id]).filter(Boolean);
    if (!rect || !placed.length) return;
    const xs = placed.map((p) => p.x);
    const ys = placed.map((p) => p.y);
    const width = Math.max(240, Math.max(...xs) - Math.min(...xs) + 280);
    const height = Math.max(200, Math.max(...ys) - Math.min(...ys) + 220);
    const k = Math.min(1.4, Math.max(0.12, Math.min(rect.width / width, rect.height / height)));
    setViewport({
      k,
      x: rect.width / 2 - ((Math.min(...xs) + Math.max(...xs)) / 2) * k,
      y: rect.height / 2 - ((Math.min(...ys) + Math.max(...ys)) / 2) * k,
    });
  }, [limitedGraph.nodes, positions]);

  const selectNode = useCallback((node: GraphNode, additive = false) => {
    if (node.clusterKey) {
      setExpandedClusters((prev) => new Set([...prev, node.clusterKey as string]));
      toast(`"${node.label}" expandido: ${node.clusterCount ?? 0} itens.`);
      return;
    }
    if (node.memberGroupKey) {
      setMembersGrouped(false);
      toast('Membros expandidos.');
      return;
    }
    setSelectedEdgeId(null);
    setSelectedIds((prev) => {
      if (additive) {
        const next = new Set(prev);
        if (next.has(node.id)) next.delete(node.id); else next.add(node.id);
        return next;
      }
      return new Set([node.id]);
    });
    if (!additive) {
      selectionHistoryRef.current.push(node.id);
      setSelectionTick((t) => t + 1);
    }
    setSideTab('detalhes');
    if (focusId && !additive) setFocusId(node.id); // navegar mantendo foco
    showMascot('GRAPH_NODE_SELECTED', { label: node.label });
  }, [focusId, showMascot, toast]);

  const goSelection = useCallback((id: string | null) => {
    if (!id) return;
    const node = fullById.get(id);
    if (!node) return;
    setSelectedEdgeId(null);
    setSelectedIds(new Set([id]));
    setSideTab('detalhes');
    setExpandedIds((prev) => new Set([...prev, id]));
    if (focusId) setFocusId(id);
    setSelectionTick((t) => t + 1);
    centerOn(id);
  }, [fullById, focusId, centerOn]);

  const selectedNode = selectedIds.size === 1
    ? fullById.get([...selectedIds][0]) ?? null : null;
  // Nó único selecionado vira referência do launcher (G3): só tipos
  // que o contexto do CalangoGPT resolve; membro nunca vira contexto.
  const selectedContextKind = selectedNode
    ? ({
      tarefa: 'atividade', projeto: 'projeto',
      subsistema: 'subsistema', prototipo: 'prototipo',
      competicao: 'competicao', documento: 'documento',
    } as Record<string, string>)[selectedNode.type]
    : undefined;
  useScreenEntityReference('mapa-dependencias',
    selectedNode && selectedContextKind
      ? [{ kind: selectedContextKind, id: selectedNode.entityId }]
      : []);
  const selectedEdge = selectedEdgeId
    ? fullGraph.edges.find((e) => e.id === selectedEdgeId) ?? null : null;

  const applyFiltersPatch = (patch: Partial<GraphFilters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    setQuestionId(null);
    setAnswerHeading('Resposta do recorte');
    const recorte = applyGraphFilters(fullGraph, next, {
      criticalIds: cpm.criticalIds,
    });
    setAnswerNodes(sortAnswerNodes(
      recorte.nodes.filter((n) => n.blocked || n.overdue)));
    setPresetAnswer([
      `${recorte.nodes.length} ${recorte.nodes.length === 1 ? 'item' : 'itens'} neste recorte. Lista: bloqueados e atrasados primeiro.`,
    ]);
    setShowAll(false);
    showMascot('GRAPH_FILTERS_APPLIED');
  };

  // ---- interação do canvas --------------------------------------------------
  const toGraphCoords = (clientX: number, clientY: number): NodePosition => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - viewport.x) / viewport.k,
      y: (clientY - rect.top - viewport.y) / viewport.k,
    };
  };

  const onCanvasPointerDown = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-node]')) return;
    setContextMenu(null);
    dragRef.current = {
      kind: 'pan', startX: e.clientX, startY: e.clientY,
      origX: viewport.x, origY: viewport.y, moved: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onNodePointerDown = (e: ReactPointerEvent, node: GraphNode) => {
    e.stopPropagation();
    setContextMenu(null);
    const pos = positions[node.id] ?? { x: 0, y: 0 };
    dragRef.current = {
      kind: 'node', nodeId: node.id, startX: e.clientX, startY: e.clientY,
      origX: pos.x, origY: pos.y, moved: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onConnectPointerDown = (e: ReactPointerEvent, node: GraphNode) => {
    e.stopPropagation();
    dragRef.current = {
      kind: 'connect', nodeId: node.id, startX: e.clientX, startY: e.clientY,
      origX: 0, origY: 0, moved: true,
    };
    const coords = toGraphCoords(e.clientX, e.clientY);
    setConnectLine({ from: node.id, x: coords.x, y: coords.y });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (!pinchRef.current) {
        pinchRef.current = { dist, k: viewport.k };
        dragRef.current = null;
        setConnectLine(null);
      } else if (pinchRef.current.dist > 0) {
        const k = Math.min(2.5, Math.max(0.12,
          pinchRef.current.k * (dist / pinchRef.current.dist)));
        setViewport((v) => ({ ...v, k }));
      }
      return;
    }
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (drag.kind === 'pan') {
      setViewport((v) => ({ ...v, x: drag.origX + dx, y: drag.origY + dy }));
    } else if (drag.kind === 'node' && drag.nodeId && drag.moved) {
      const id = drag.nodeId;
      setPositions((prev) => ({
        ...prev,
        [id]: { x: drag.origX + dx / viewport.k, y: drag.origY + dy / viewport.k },
      }));
    } else if (drag.kind === 'connect' && drag.nodeId) {
      const coords = toGraphCoords(e.clientX, e.clientY);
      setConnectLine({ from: drag.nodeId, x: coords.x, y: coords.y });
      const target = limitedGraph.nodes.find((n) => {
        if (n.id === drag.nodeId || n.clusterKey || n.memberGroupKey) return false;
        const pos = positions[n.id];
        return pos && Math.abs(pos.x - coords.x) < 110 && Math.abs(pos.y - coords.y) < 55;
      });
      setConnectHoverId(target?.id ?? null);
    }
  };

  const onPointerUp = (e: ReactPointerEvent) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (drag.kind === 'node' && drag.nodeId) {
      const node = fullById.get(drag.nodeId);
      if (!drag.moved && node) {
        selectNode(node, e.shiftKey || e.metaKey || e.ctrlKey);
      } else if (drag.moved) {
        // Mover nó NÃO altera relação: só layout (desfazível).
        setPositions((prev) => {
          pushHistory(prev, pinnedIds);
          return prev;
        });
      }
    }
    if (drag.kind === 'connect' && drag.nodeId) {
      setConnectLine(null);
      setConnectHoverId(null);
      const coords = toGraphCoords(e.clientX, e.clientY);
      const target = limitedGraph.nodes.find((n) => {
        if (n.id === drag.nodeId || n.clusterKey || n.memberGroupKey) return false;
        const pos = positions[n.id];
        return pos && Math.abs(pos.x - coords.x) < 110 && Math.abs(pos.y - coords.y) < 55;
      });
      if (target) {
        const rect = canvasRef.current?.getBoundingClientRect();
        setConnectMenu({
          sourceId: drag.nodeId, targetId: target.id,
          x: rect ? e.clientX - rect.left : 0,
          y: rect ? e.clientY - rect.top : 0,
        });
      } else toast('Solte sobre outro nó para criar a conexão.', 'erro');
    }
    if (drag.kind === 'pan' && !drag.moved) {
      setSelectedIds(new Set());
      setSelectedEdgeId(null);
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setViewport((v) => {
      const k = Math.min(2.5, Math.max(0.12, v.k * factor));
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      return {
        k,
        x: mx - ((mx - v.x) / v.k) * k,
        y: my - ((my - v.y) / v.k) * k,
      };
    });
  };

  const onCanvasKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 40 : 12;
    const moveSelected = (dx: number, dy: number) => {
      if (!selectedIds.size) return;
      setPositions((prev) => {
        const next = { ...prev };
        for (const id of selectedIds) {
          if (next[id]) next[id] = { x: next[id].x + dx, y: next[id].y + dy };
        }
        pushHistory(next, pinnedIds);
        return next;
      });
    };
    if (e.key === 'ArrowLeft') { e.preventDefault(); moveSelected(-step, 0); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); moveSelected(step, 0); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSelected(0, -step); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); moveSelected(0, step); }
    else if (e.key === '+' || e.key === '=') setViewport((v) => ({ ...v, k: Math.min(2.5, v.k * 1.15) }));
    else if (e.key === '-') setViewport((v) => ({ ...v, k: Math.max(0.12, v.k * 0.87) }));
    else if (e.key === '0') fitView();
    else if (e.key === 'Escape') { setSelectedIds(new Set()); setSelectedEdgeId(null); setContextMenu(null); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undoLayout();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redoLayout();
    }
  };

  const undoLayout = () => {
    const snap = historyRef.current.undo();
    setPositions(snap.positions);
    setPinnedIds(new Set(snap.pinned));
    setHistoryTick((t) => t + 1);
  };
  const redoLayout = () => {
    const snap = historyRef.current.redo();
    setPositions(snap.positions);
    setPinnedIds(new Set(snap.pinned));
    setHistoryTick((t) => t + 1);
  };

  const autoLayout = () => {
    const pinned: Record<string, NodePosition> = {};
    for (const id of pinnedIds) if (positions[id]) pinned[id] = positions[id];
    const fresh = layoutGraph(limitedGraph, viewMode, { focusId, pinned });
    if (!reducedMotion) {
      setAnimateLayout(true);
      setTimeout(() => setAnimateLayout(false), 520);
    }
    const next = { ...positions, ...fresh };
    setPositions(next);
    pushHistory(next, pinnedIds);
    toast('Layout aplicado. Fixados ficam.');
  };

  const togglePin = (nodeId: string) => {
    setPinnedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId); else next.add(nodeId);
      pushHistory(positions, next);
      return next;
    });
  };

  const expandNeighbors = (nodeId: string) => {
    const ids = neighbors(fullGraph, nodeId).map((n) => n.node.id);
    setExpandedIds((prev) => new Set([...prev, nodeId, ...ids]));
    setHiddenIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
    toast(`${ids.length} ${ids.length === 1 ? 'vizinho expandido' : 'vizinhos expandidos'}.`);
  };

  const collapseNeighbors = (nodeId: string) => {
    const ids = neighbors(fullGraph, nodeId)
      .map((n) => n.node.id)
      .filter((id) => id !== focusId && !selectedIds.has(id));
    setHiddenIds((prev) => new Set([...prev, ...ids]));
    setExpandedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
    toast('Vizinhos recolhidos.');
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await wrapRef.current?.requestFullscreen();
    } catch {
      toast('Tela cheia não disponível neste navegador.', 'erro');
    }
  };

  // ---- relações: criar / editar / excluir -----------------------------------
  const isTaskNode = (id: string) => {
    const node = fullById.get(id);
    return node?.type === 'tarefa' || node?.type === 'marco';
  };

  const openRelationForm = (sourceId: string, targetId: string) => {
    const temporal = isTaskNode(sourceId) && isTaskNode(targetId);
    setRelationForm({
      mode: 'criar', sourceId, targetId,
      type: temporal ? 'DEPENDE_DE' : 'RELACIONADO_A',
      notes: '', temporalType: 'FS', lagDays: '0',
      justification: '', criticality: 'media',
    });
  };

  const openEditEdge = (edge: GraphEdge) => {
    if (edge.origin === 'manual' && edge.manualId) {
      setRelationForm({
        mode: 'editar-manual', manualId: edge.manualId,
        sourceId: edge.source, targetId: edge.target, type: edge.type,
        notes: edge.notes ?? '', temporalType: 'FS', lagDays: '0',
        justification: '', criticality: 'media',
      });
    } else if (edge.origin === 'temporal') {
      setRelationForm({
        mode: 'temporal', sourceId: edge.source, targetId: edge.target,
        type: 'DEPENDE_DE', notes: '',
        temporalType: edge.temporalType ?? 'FS',
        lagDays: String(edge.lagDays ?? 0),
        justification: edge.justification ?? '',
        criticality: edge.criticality ?? 'media',
      });
    }
  };

  const canEditEdge = (edge: GraphEdge): boolean => {
    const source = fullById.get(edge.source);
    const target = fullById.get(edge.target);
    if (!source || !target) return false;
    if (edge.origin === 'temporal') return has('tasks.manage');
    if (edge.origin === 'manual') return canManageRelation(has, source.type, target.type);
    return false;
  };

  const saveRelation = async () => {
    if (!relationForm) return;
    const source = fullById.get(relationForm.sourceId);
    const target = fullById.get(relationForm.targetId);
    if (!source || !target) { toast('Entidade não encontrada.', 'erro'); return; }
    const bothTasks = isTaskNode(source.id) && isTaskNode(target.id);
    const wantsTemporal = bothTasks
      && (relationForm.type === 'DEPENDE_DE' || relationForm.type === 'BLOQUEIA');

    if (wantsTemporal || relationForm.mode === 'temporal') {
      if (!has('tasks.manage')) {
        toast('Sem permissão para dependência temporal.', 'erro');
        return;
      }
      const error = validateTemporalDependency({
        predecessorId: source.entityId, successorId: target.entityId,
        dependencyType: relationForm.temporalType,
        lagDays: Number(relationForm.lagDays),
        justification: relationForm.justification,
      }, data.tasks, data.task_dependencies);
      if (error) {
        toast(error, 'erro');
        if (error.includes('ciclo')) showMascot('GRAPH_CYCLE_PREVENTED');
        return;
      }
      const existing = data.task_dependencies.find((d) =>
        d.predecessor_id === source.entityId && d.successor_id === target.entityId);
      const payload = {
        predecessor_id: source.entityId, successor_id: target.entityId,
        dependency_type: relationForm.temporalType,
        lag_days: Number(relationForm.lagDays),
        justification: relationForm.justification || null,
        criticality: relationForm.criticality,
      };
      const ok = existing
        ? await updateRecord('task_dependencies', existing.id, payload)
        : await addRecord('task_dependencies', { ...payload, created_by: currentUser?.id });
      if (!ok) return;
      // Sem segunda escrita em tasks.depends_on_ids por snapshot: no
      // Supabase o trigger sync_task_dependency_membership (0010)
      // grava o array na mesma transação, e snapshot velho apagaria
      // dependência criada por outra pessoa no meio do caminho. O
      // store espelha a membresia só na memória da tela (demo
      // inclusive), sem escrever de novo.
      toast(existing ? 'Dependência temporal atualizada.' : 'Dependência temporal criada.');
      showMascot('GRAPH_RELATION_CREATED');
      setRelationForm(null);
      return;
    }

    if (!canManageRelation(has, source.type, target.type)) {
      toast('Sem permissão para relação manual.', 'erro');
      return;
    }
    if (relationForm.mode === 'criar') {
      const error = validateManualRelation(fullGraph, {
        sourceId: source.id, targetId: target.id, type: relationForm.type,
      });
      if (error) {
        toast(error, 'erro');
        if (error.includes('ciclo')) showMascot('GRAPH_CYCLE_PREVENTED');
        return;
      }
      const ok = await addRecord('entity_relationships', {
        source_type: source.type, source_id: source.entityId,
        target_type: target.type, target_id: target.entityId,
        relation_type: relationForm.type,
        notes: relationForm.notes || null,
        created_by: currentUser?.id,
      });
      if (!ok) return;
      toast('Relação criada.');
      showMascot('GRAPH_RELATION_CREATED');
    } else if (relationForm.manualId) {
      const graphWithoutSelf: Graph = {
        nodes: fullGraph.nodes,
        edges: fullGraph.edges.filter((e) => e.manualId !== relationForm.manualId),
      };
      const error = validateManualRelation(graphWithoutSelf, {
        sourceId: source.id, targetId: target.id, type: relationForm.type,
      });
      if (error) { toast(error, 'erro'); return; }
      const ok = await updateRecord('entity_relationships', relationForm.manualId, {
        relation_type: relationForm.type,
        notes: relationForm.notes || null,
      });
      if (!ok) return;
      toast('Relação manual atualizada.');
    }
    setRelationForm(null);
  };

  /** Menu de tipo ao soltar a conexão: manual grava direto (validando
   *  duplicada/ciclo/permissão); temporal abre o formulário FS/SS/FF/SF. */
  const createRelationOfType = async (sourceId: string, targetId: string, type: RelationType) => {
    setConnectMenu(null);
    const source = fullById.get(sourceId);
    const target = fullById.get(targetId);
    if (!source || !target) return;
    if (isTaskNode(sourceId) && isTaskNode(targetId)
      && (type === 'DEPENDE_DE' || type === 'BLOQUEIA')) {
      openRelationForm(sourceId, targetId);
      setRelationForm((form) => (form ? { ...form, type } : form));
      return;
    }
    if (!canManageRelation(has, source.type, target.type)) {
      toast('Sem permissão para relação manual.', 'erro');
      return;
    }
    const error = validateManualRelation(fullGraph, { sourceId, targetId, type });
    if (error) {
      toast(error, 'erro');
      if (error.includes('ciclo')) showMascot('GRAPH_CYCLE_PREVENTED');
      return;
    }
    const ok = await addRecord('entity_relationships', {
      source_type: source.type, source_id: source.entityId,
      target_type: target.type, target_id: target.entityId,
      relation_type: type, notes: null, created_by: currentUser?.id,
    });
    if (!ok) return;
    toast(`Relação ${type} criada.`);
    showMascot('GRAPH_RELATION_CREATED');
  };

  const deleteRelation = async (edge: GraphEdge) => {
    if (edge.origin === 'manual' && edge.manualId) {
      // Exclusão lógica registrada (deleted_at/deleted_by + auditoria).
      const ok = await updateRecord('entity_relationships', edge.manualId, {
        deleted_at: new Date().toISOString(),
        deleted_by: currentUser?.id ?? null,
      });
      if (!ok) return; // erro já declarado; modal segue aberto
      toast('Relação excluída.');
    } else if (edge.origin === 'temporal') {
      if (!edge.taskDependencyId) {
        toast('Dependência sem registro gravado: nada foi removido. Recarregue o mapa.', 'erro');
        return;
      }
      // Só a primeira escrita: o trigger sync_task_dependency_membership
      // (0010) tira a predecessora de depends_on_ids na mesma transação.
      // Se ela não confirmar, nada mais segue e o erro fica visível.
      const ok = await removeRecord('task_dependencies', edge.taskDependencyId);
      if (!ok) return;
      toast('Dependência removida.');
    }
    setConfirmDeleteRelation(null);
    setSelectedEdgeId(null);
  };

  // ---- impacto, what if, exportação, visualizações salvas -------------------
  const runImpact = (originId?: string) => {
    const id = originId ?? selectedNode?.id;
    if (!id) { toast('Selecione um nó.', 'erro'); return; }
    const result = impactAnalysis(fullGraph, id, {
      direction: impactDirection, algorithm: impactAlgorithm,
    });
    setImpact(result);
    setBottomTab('impacto');
    showMascot('GRAPH_IMPACT_RUN');
  };

  const runSimulation = () => {
    let scenario: SimulationScenario;
    if (simKind === 'atraso' || simKind === 'compra_atrasada') {
      const nodeId = simNodeId || selectedNode?.id || '';
      if (!nodeId) { toast('Escolha a entidade do atraso.', 'erro'); return; }
      scenario = { kind: simKind, nodeId, days: Number(simDays) };
    } else if (simKind === 'remocao_tarefa') {
      const taskId = fullById.get(simNodeId)?.entityId
        ?? (selectedNode && isTaskNode(selectedNode.id) ? selectedNode.entityId : '');
      if (!taskId) { toast('Escolha a tarefa.', 'erro'); return; }
      scenario = { kind: 'remocao_tarefa', taskId };
    } else {
      if (!simPredId || !simSuccId) {
        toast('Escolha quem vem antes e quem espera.', 'erro');
        return;
      }
      scenario = {
        kind: 'nova_dependencia', predecessorId: simPredId,
        successorId: simSuccId, dependencyType: simTemporalType,
        lagDays: Number(simDays) || 0,
      };
    }
    const result = simulate(fullGraph, visibleTasks.tasks, visibleTasks.taskDeps, scenario);
    setSimulation(result);
    if (!result.ok && result.error) toast(result.error, 'erro');
    showMascot('GRAPH_WHAT_IF_RUN');
  };

  const saveSimulation = async () => {
    if (!simulation) return;
    const ok = await addRecord('impact_simulations', {
      owner_id: currentUser?.id,
      name: `E se atrasar? ${simKind} (${fmtDateTimeFull()})`,
      scenario: JSON.stringify({
        kind: simKind, nodeId: simNodeId, days: simDays,
        durationBefore: simulation.durationBefore,
        durationAfter: simulation.durationAfter,
        deltaDays: simulation.deltaDays,
        affected: simulation.affected.map((a) => a.node.id),
      }),
    });
    if (ok) toast('Simulação salva. Nada aplicado.');
  };

  const applyPreset = (preset: GraphPresetId) => {
    const result = applyGraphPreset(preset, fullGraph, {
      cpm, selectedId: selectedNode?.id ?? null, subsystemName,
    });
    setFilters(result.filters);
    setSearchInput('');
    setViewMode(result.viewMode);
    if (result.focusDirection) setFocusDirection(result.focusDirection);
    if (result.focusDepth) setFocusDepth(result.focusDepth);
    setFocusDimOnly(false);
    setExpandedIds(new Set());
    setHiddenIds(new Set());
    setBottomTab(result.bottomTab);
    setMembersGrouped(result.membersGrouped);
    if (result.expandAllClusters) {
      setExpandedClusters(new Set([
        ...fullGraph.nodes.filter((n) => n.type === 'subsistema')
          .map((n) => n.entityId),
        'geral',
      ]));
    }
    setPresetNote(result.explanation);
    setPresetAnswer(result.answer);
    setQuestionId(preset);
    setAnswerHeading(
      GRAPH_PRESETS.find((item) => item.id === preset)?.label ?? 'Resposta');
    setAnswerNodes(result.answerNodes);
    setShowStructure(result.showStructure);
    setShowAll(false);
    const presetSelected = result.selectedId ?? result.focusId;
    if (presetSelected) {
      const node = fullById.get(presetSelected);
      if (node) selectNode(node);
    }
    // Depois da seleção: o foco final é o do preset (selectNode manteria
    // um foco anterior apontando para o nó selecionado).
    setFocusId(result.focusId);
    if (result.impact) {
      setImpactDirection(result.impact.direction);
      const impactResult = impactAnalysis(
        fullGraph, result.impact.originId, {
          direction: result.impact.direction, algorithm: impactAlgorithm,
        });
      setImpact(impactResult);
      setPresetAnswer((lines) => [...lines, impactSentence(impactResult)]);
    }
    if (result.simulation) {
      const scenario = result.simulation;
      if (scenario.kind === 'atraso' || scenario.kind === 'compra_atrasada') {
        setSimKind(scenario.kind);
        setSimNodeId(scenario.nodeId);
        setSimDays(String(scenario.days));
      }
      const simulationResult = simulate(
        fullGraph, visibleTasks.tasks, visibleTasks.taskDeps, scenario);
      setSimulation(simulationResult);
      const target = scenario.kind === 'atraso'
        || scenario.kind === 'compra_atrasada'
        ? fullById.get(scenario.nodeId) : undefined;
      if (target && (scenario.kind === 'atraso'
        || scenario.kind === 'compra_atrasada')) {
        setPresetAnswer((lines) => [...lines,
          simulationSentence(simulationResult, target.label, scenario.days)]);
      }
      showMascot('GRAPH_WHAT_IF_RUN');
    }
    toast(GRAPH_PRESETS.find((item) => item.id === preset)?.label ?? 'Pergunta aplicada');
  };

  const showEverything = () => {
    setFilters(EMPTY_GRAPH_FILTERS);
    setSearchInput('');
    setViewMode('global');
    setFocusId(null);
    setExpandedIds(new Set());
    setHiddenIds(new Set());
    setExpandedClusters(new Set());
    setMembersGrouped(true);
    setPresetNote(null);
    setQuestionId(null);
    setAnswerHeading('Ver tudo');
    setPresetAnswer([
      'Tudo que você pode ver, com estrutura, sem o histórico de '
      + 'registro encerrado. Ligue o filtro Histórico para incluir. '
      + 'Use as perguntas no topo para voltar à lista.',
    ]);
    setAnswerNodes([]);
    setShowStructure(true);
    setShowAll(true);
    setEntryNote('Ver tudo, agrupado por subsistema.');
    centeredFocusRef.current = null;
  };

  const copyMapLink = async () => {
    const params = encodeMapUrlState({
      viewMode, filters, focusId, focusDepth, focusDirection,
      selectedId: selectedIds.size === 1 ? [...selectedIds][0] : null,
      zoom: viewport.k, expandedClusters: [...expandedClusters],
      membersGrouped, showAll, showStructure,
    });
    const url = `${window.location.origin}${window.location.pathname}?${params.toString()}`;
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copiado.');
    } catch {
      toast('Não copiou. Copie a URL da barra de endereços.', 'erro');
    }
  };

  const filtersDescription = (): string => {
    const parts: string[] = [`visão ${GRAPH_VIEW_LABELS[viewMode]}`];
    if (filters.q) parts.push(`busca "${filters.q}"`);
    if (filters.subsystemId) parts.push(`subsistema ${entityLabel('subsistema', filters.subsystemId)}`);
    if (filters.prototypeId) parts.push(`protótipo ${entityLabel('prototipo', filters.prototypeId)}`);
    if (filters.projectId) parts.push(`projeto ${entityLabel('projeto', filters.projectId)}`);
    if (filters.entityTypes.length) parts.push(`tipos ${filters.entityTypes.map((t) => ENTITY_LABELS[t]).join(', ')}`);
    if (filters.relationTypes.length) parts.push(`relações ${filters.relationTypes.join(', ')}`);
    if (filters.onlyBlocked) parts.push('só bloqueadas');
    if (filters.onlyOverdue) parts.push('só atrasadas');
    if (filters.onlyOverdueOrBlocked) {
      parts.push('atrasadas ou bloqueadas');
    }
    if (filters.includeHistory) parts.push('com histórico');
    if (filters.onlyCritical) parts.push('só críticas');
    if (filters.onlyUnassigned) parts.push('só sem responsável');
    if (filters.onlyIsolated) parts.push('só sem conexões');
    if (filters.onlyPendingPurchases) parts.push('só compras pendentes');
    if (filters.onlyLowStock) parts.push('só estoque no mínimo');
    if (filters.dueWithinDays > 0) parts.push(`vence em até ${filters.dueWithinDays} dias`);
    if (focusId) parts.push(`foco ${fullById.get(focusId)?.label ?? focusId} profundidade ${focusDepth === Infinity ? 'todos' : focusDepth}`);
    return parts.join('; ');
  };

  const exportMeta = () => ({
    title: 'Mapa de Dependências · Calangoverso',
    exportedAt: fmtDateTimeFull(),
    filters: filtersDescription(),
    dark,
  });

  const exportSvg = () => {
    const svg = graphToSvg(limitedGraph, positions, exportMeta());
    downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
      'calangoverso-mapa-dependencias.svg');
    showMascot('GRAPH_EXPORTED');
    toast(`SVG exportado: ${limitedGraph.nodes.length} nós.`);
  };

  const exportPng = () => {
    const svg = graphToSvg(limitedGraph, positions, exportMeta());
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const img = new window.Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width * 2;
      canvas.height = img.height * 2;
      const ctx2d = canvas.getContext('2d');
      if (!ctx2d) { toast('PNG não disponível neste navegador.', 'erro'); return; }
      ctx2d.scale(2, 2);
      ctx2d.drawImage(img, 0, 0);
      canvas.toBlob((blob) => {
        if (blob) {
          downloadBlob(blob, 'calangoverso-mapa-dependencias.png');
          showMascot('GRAPH_EXPORTED');
          toast('PNG exportado.');
        }
        URL.revokeObjectURL(url);
      }, 'image/png');
    };
    img.onerror = () => toast('Falha ao gerar o PNG.', 'erro');
    img.src = url;
  };

  const exportCsv = () => {
    downloadCsvText('calangoverso-mapa-dependencias.csv',
      graphToCsv(limitedGraph));
    showMascot('GRAPH_EXPORTED');
    toast(`CSV exportado: ${limitedGraph.edges.length} relações.`);
  };

  const exportJson = () => {
    downloadBlob(new Blob([graphToJson(limitedGraph, exportMeta())],
      { type: 'application/json;charset=utf-8' }),
    'calangoverso-mapa-dependencias.json');
    showMascot('GRAPH_EXPORTED');
    toast('JSON exportado.');
  };

  /** PDF via impressão do navegador (declarado): abre o SVG numa janela de
   *  impressão; salvar como PDF é do navegador, sem biblioteca nova. */
  const exportPdfPrint = () => {
    const svg = graphToSvg(limitedGraph, positions, { ...exportMeta(), dark: false });
    const frame = document.createElement('iframe');
    frame.style.position = 'fixed';
    frame.style.right = '0';
    frame.style.bottom = '0';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    document.body.appendChild(frame);
    const doc = frame.contentWindow?.document;
    if (!doc) { toast('Impressão não disponível neste navegador.', 'erro'); return; }
    doc.open();
    doc.write(`<!doctype html><html><head><title>Mapa de Dependências · Calangoverso</title></head><body>${svg}</body></html>`);
    doc.close();
    setTimeout(() => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 1000);
    }, 250);
    showMascot('GRAPH_EXPORTED');
  };

  const visibleViews = data.graph_views.filter(
    (v) => canSeeGraphView(v, currentUser?.id, has));
  const myViews = visibleViews.filter((v) => (v.scope ?? 'pessoal') === 'pessoal');
  const teamViews = visibleViews.filter((v) => v.scope === 'equipe');
  const mySimulations = data.impact_simulations
    .filter((s) => !s.owner_id || s.owner_id === currentUser?.id);

  const saveView = async () => {
    const name = (saveViewName ?? '').trim();
    if (!name) { toast('Dê um nome à visão.', 'erro'); return; }
    if (saveScope === 'equipe' && !canCreateTeamGraphView(has)) {
      toast('Visualização da equipe exige gerenciar engenharia.', 'erro');
      return;
    }
    const config = serializeGraphView({
      scope: saveScope, expandedClusters: [...expandedClusters], membersGrouped,
      filters, viewMode, viewport, positions,
      pinned: [...pinnedIds], focusId,
      focusDepth: focusDepth === Infinity ? 3 : focusDepth,
    });
    const ok = await addRecord('graph_views', {
      owner_id: currentUser?.id, scope: saveScope, name, config,
    });
    if (!ok) return;
    // Posições/fixados vão no config (jsonb) da visualização;
    // graph_node_positions (0010) fica para posição por nó em evolução.
    setSaveViewName(null);
    toast(saveScope === 'equipe'
      ? 'Visualização da equipe salva.'
      : 'Visualização pessoal salva.');
  };

  const applySavedView = (viewId: string) => {
    const view = data.graph_views.find((v) => v.id === viewId);
    if (!view) return;
    const config = parseGraphView(view.config);
    if (!config) { toast('Visualização salva inválida.', 'erro'); return; }
    setFilters(config.filters);
    setSearchInput(config.filters.q);
    setViewMode(config.viewMode);
    lastViewRef.current = config.viewMode;
    setViewport(config.viewport);
    setPositions((prev) => ({ ...prev, ...config.positions }));
    setPinnedIds(new Set(config.pinned));
    setFocusId(config.focusId);
    setFocusDepth(config.focusDepth);
    setExpandedClusters(new Set(config.expandedClusters ?? []));
    setMembersGrouped(config.membersGrouped !== false);
    setQuestionId(null);
    setAnswerHeading(view.name);
    setAnswerNodes(sortAnswerNodes(applyGraphFilters(
      fullGraph, config.filters, { criticalIds: cpm.criticalIds },
    ).nodes.filter((n) => n.blocked || n.overdue)));
    setPresetAnswer(['Visualização salva aplicada. Lista: bloqueados e atrasados do recorte.']);
    toast(`Visualização "${view.name}" aplicada.`);
  };

  const statusOptions = useMemo(
    () => [...new Set(fullGraph.nodes.map((n) => n.status))].sort(),
    [fullGraph.nodes]);
  const taskNodes = fullGraph.nodes.filter((n) => n.type === 'tarefa' || n.type === 'marco');
  const searchGroups = useMemo(
    () => searchGrouped(fullGraph, searchInput, 5), [fullGraph, searchInput]);
  const paletteGroups = useMemo(
    () => searchGrouped(fullGraph, paletteQuery, 6), [fullGraph, paletteQuery]);
  const paletteFlat = useMemo(
    () => paletteGroups.flatMap((group) => group.nodes), [paletteGroups]);
  const loadRanking = useMemo(() => memberLoad(fullGraph), [fullGraph]);

  const lod = lodForZoom(viewport.k, detailed);
  const nodeWidth = lod === 'detalhado' ? 218 : lod === 'icone' ? 128 : 168;
  const showDetailed = lod === 'detalhado';

  // Atalhos globais reais (M1.5): Ctrl+K busca, ? lista, Alt+setas histórico.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT'
        || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT'
        || target.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(true);
        setPaletteQuery('');
        setPaletteIndex(0);
      } else if (!typing && e.key === '?') {
        e.preventDefault();
        setShortcutsOpen(true);
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        goSelection(selectionHistoryRef.current.back());
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        goSelection(selectionHistoryRef.current.forward());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goSelection]);


  const menuItem = (label: string, action: () => void, disabled = false) => (
    <button key={label} type="button" role="menuitem" disabled={disabled}
      className="flex min-h-10 w-full items-center rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-neutral-100 disabled:opacity-40 dark:hover:bg-carbon-800"
      onClick={() => { action(); setMenuOpen(false); }}>
      {label}
    </button>
  );

  // Toolbar flutuante sobre o canvas (M1.1): busca, visões segmentadas,
  // filtros, foco e menu ⋯. No celular quebra em linhas dentro do canvas.
  const floatingToolbar = (
    <div className="pointer-events-none absolute inset-x-2 top-2 z-30 flex flex-col items-stretch gap-1.5 sm:inset-x-3 sm:top-3">
      <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-2xl border border-neutral-200 bg-white/95 p-1.5 shadow-lg backdrop-blur dark:border-carbon-700 dark:bg-carbon-850/95">
        <div className="relative min-w-0 flex-1 basis-40 sm:max-w-60">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-600 dark:text-neutral-400" />
          <input value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Buscar… (Ctrl+K)"
            aria-label="Buscar entidade no mapa"
            className="min-h-10 w-full rounded-lg border border-neutral-300 bg-white py-1.5 pl-8 pr-2 text-sm dark:border-carbon-700 dark:bg-carbon-900" />
          {searchGroups.length > 0 && searchInput.trim() && (
            <div className="absolute left-0 top-full z-40 mt-1 max-h-72 w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
              {searchGroups.map((group) => (
                <div key={group.type}>
                  <p className="px-3 pb-0.5 pt-2 text-[10px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                    {group.label}
                  </p>
                  {group.nodes.map((node) => (
                    <button key={node.id} type="button"
                      className="flex min-h-10 w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                      onClick={() => {
                        selectNode(node);
                        setExpandedIds((prev) => new Set([...prev, node.id]));
                        centerOn(node.id, 1);
                      }}>
                      {node.type === 'subsistema' ? (
                        <SubsystemIcon
                          slug={data.subsystems.find((sub) => sub.id === node.entityId)?.slug}
                          size={17}
                          color={node.color}
                        />
                      ) : (
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: node.color }} />
                      )}
                      <span className="min-w-0 flex-1 truncate">{node.label}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl border border-neutral-200 p-0.5 dark:border-carbon-700"
          role="group" aria-label="Visão do mapa">
          {VIEW_MODES.map((modeKey) => {
            const Icon = VIEW_ICONS[modeKey];
            const active = viewMode === modeKey;
            return (
              <button key={modeKey} type="button" aria-pressed={active}
                title={`${GRAPH_VIEW_LABELS[modeKey]}: ${GRAPH_VIEW_META[modeKey].description}`}
                className={`flex min-h-10 shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold transition ${
                  active ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-black' : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-carbon-800'}`}
                onClick={() => {
                  setViewMode(modeKey);
                  if (modeKey === 'bloqueios') {
                    showMascot('GRAPH_BLOCKED_VIEW', {
                      count: fullGraph.nodes.filter((n) => n.blocked).length,
                    });
                  }
                  if (modeKey === 'caminho-critico') showMascot('GRAPH_CRITICAL_PATH');
                }}>
                <Icon size={14} /> {GRAPH_VIEW_META[modeKey].short}
              </button>
            );
          })}
        </div>
        <button type="button" className={btnGhost} aria-pressed={filtersOpen}
          onClick={() => { setFiltersOpen((v) => !v); setFocusOpen(false); setMenuOpen(false); }}>
          <SlidersHorizontal size={15} /> Filtros{hasActiveGraphFilters(filters) ? ' ●' : ''}
        </button>
        <button type="button" className={btnGhost} aria-pressed={focusOpen || Boolean(focusId)}
          onClick={() => { setFocusOpen((v) => !v); setFiltersOpen(false); setMenuOpen(false); }}>
          <Focus size={15} /> Foco{focusId ? ' ●' : ''}
        </button>
        <button type="button" className={btnGhost} aria-pressed={showStructure}
          title="Pertence, contém e responsável. Fora do padrão: só espera e bloqueio"
          onClick={() => setShowStructure((v) => !v)}>
          Estrutura{showStructure ? ' ●' : ''}
        </button>
        <div className="relative">
          <button type="button" className={btnGhost} aria-haspopup="menu" aria-expanded={menuOpen}
            aria-label="Mais ações do mapa"
            onClick={() => { setMenuOpen((v) => !v); setFiltersOpen(false); setFocusOpen(false); }}>
            <MoreHorizontal size={16} />
          </button>
          {menuOpen && (
            <div className="absolute right-0 top-full z-40 mt-1 max-h-[70dvh] w-64 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-neutral-200 bg-white p-1.5 shadow-2xl dark:border-carbon-700 dark:bg-carbon-850"
              role="menu" aria-label="Ações do mapa">
              <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">Ver tudo e desenho</p>
              {menuItem('Ver tudo', showEverything)}
              {menuItem(connectEnabled
                ? 'Arrastar para conectar: desligar'
                : 'Arrastar para conectar: ligar',
              () => setConnectEnabled((v) => !v))}
              <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">Exportar</p>
              {menuItem('PNG', exportPng)}
              {menuItem('SVG', exportSvg)}
              {menuItem('CSV', exportCsv)}
              {menuItem('JSON', exportJson)}
              {menuItem('PDF', exportPdfPrint)}
              <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">Link e visualizações</p>
              {menuItem('Copiar link', () => void copyMapLink())}
              {menuItem('Salvar visualização', () => setSaveViewName(''))}
              {menuItem(listMode ? 'Ver canvas' : 'Lista/árvore', () => setListMode((v) => !v))}
              {menuItem(detailed ? 'Nós compactos' : 'Nós detalhados', () => setDetailed((v) => !v))}
              {menuItem(`Rótulos das relações: ${showLabels ? 'ligados' : 'desligados'}`, () => setShowLabels((v) => !v))}
              {menuItem(membersGrouped ? 'Expandir membros' : 'Agrupar membros', () => setMembersGrouped((v) => !v))}
              {menuItem('Expandir agrupados', () => setExpandedClusters(new Set(clustered.clusters.map((c) => c.key))))}
              {menuItem('Recolher agrupados', () => setExpandedClusters(new Set()))}
              <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">Layout</p>
              {menuItem('Layout automático', autoLayout)}
              {menuItem('Desfazer layout (Ctrl+Z)', undoLayout, !historyRef.current.canUndo)}
              {menuItem('Refazer layout (Ctrl+Y)', redoLayout, !historyRef.current.canRedo)}
              {menuItem('Tela cheia', () => void toggleFullscreen())}
              {(myViews.length > 0 || teamViews.length > 0) && (
                <label className="block px-2.5 py-1.5 text-sm">
                  Visualização salva
                  <select aria-label="Aplicar visualização salva" className={`${selectCls} mt-1 w-full`}
                    defaultValue="" onChange={(e) => { if (e.target.value) { applySavedView(e.target.value); setMenuOpen(false); } }}>
                    <option value="">Escolher…</option>
                    {myViews.length > 0 && (
                      <optgroup label="Pessoais">
                        {myViews.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}
                      </optgroup>
                    )}
                    {teamViews.length > 0 && (
                      <optgroup label="Da equipe">
                        {teamViews.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}
                      </optgroup>
                    )}
                  </select>
                </label>
              )}
            </div>
          )}
        </div>
        <button type="button" className={btnGhost} aria-label="Atalhos de teclado"
          title="Atalhos de teclado (?)"
          onClick={() => setShortcutsOpen(true)}>
          <HelpCircle size={15} />
        </button>
        <span className="hidden w-full px-1 text-[11px] text-neutral-600 dark:text-neutral-400 sm:block sm:w-auto" aria-live="polite">
          {limitedGraph.nodes.length} nós · {visibleGraph.nodes.length} no recorte
          {' · '}{limitedGraph.edges.length} relações
          {hiddenCount > 0 && ` · ${hiddenCount} recolhidos`}
        </span>
        {hasActiveGraphFilters(filters) && (
          <button type="button" className={btnGhost} onClick={() => {
            setFilters(EMPTY_GRAPH_FILTERS);
            setSearchInput('');
            setExpandedIds(new Set());
            setHiddenIds(new Set());
            setPresetNote(null);
            setPresetAnswer([]);
          }}>
            <X size={14} /> Limpar filtros
          </button>
        )}
      </div>
      {filtersOpen && (
        <div className="pointer-events-auto max-h-[55dvh] overflow-y-auto rounded-2xl border border-neutral-200 bg-white/95 p-3 shadow-lg backdrop-blur dark:border-carbon-700 dark:bg-carbon-850/95">
        {true && (
          <div className="space-y-2 border-t border-neutral-200 pt-2 dark:border-carbon-700">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <label className="flex min-w-0 flex-wrap items-center gap-1.5">Protótipo
                <select aria-label="Filtrar por protótipo" className={selectCls}
                  value={filters.prototypeId}
                  onChange={(e) => applyFiltersPatch({ prototypeId: e.target.value })}>
                  <option value="">Todos</option>
                  {fullGraph.nodes.filter((n) => n.type === 'prototipo').map((n) => <option key={n.id} value={n.entityId}>{n.label}</option>)}
                </select>
              </label>
              <label className="flex min-w-0 flex-wrap items-center gap-1.5">Subsistema
                <select aria-label="Filtrar por subsistema" className={selectCls}
                  value={filters.subsystemId}
                  onChange={(e) => applyFiltersPatch({ subsystemId: e.target.value })}>
                  <option value="">Todos</option>
                  {fullGraph.nodes.filter((n) => n.type === 'subsistema').map((n) => <option key={n.id} value={n.entityId}>{n.label}</option>)}
                </select>
              </label>
              <label className="flex min-w-0 flex-wrap items-center gap-1.5">Projeto
                <select aria-label="Filtrar por projeto" className={selectCls}
                  value={filters.projectId}
                  onChange={(e) => applyFiltersPatch({ projectId: e.target.value })}>
                  <option value="">Todos</option>
                  {fullGraph.nodes.filter((n) => n.type === 'projeto').map((n) => <option key={n.id} value={n.entityId}>{n.label}</option>)}
                </select>
              </label>
              <label className="flex min-w-0 flex-wrap items-center gap-1.5">Status
                <select aria-label="Filtrar por status" className={selectCls}
                  value={filters.status}
                  onChange={(e) => applyFiltersPatch({ status: e.target.value })}>
                  <option value="">Todos</option>
                  {statusOptions.map((status) => <option key={status} value={status}>{status}</option>)}
                </select>
              </label>
              <label className="flex min-w-0 flex-wrap items-center gap-1.5">Prioridade
                <select aria-label="Filtrar por prioridade" className={selectCls}
                  value={filters.priority}
                  onChange={(e) => applyFiltersPatch({ priority: e.target.value as GraphFilters['priority'] })}>
                  <option value="">Todas</option>
                  <option value="critica">Crítica</option>
                  <option value="alta">Alta</option>
                  <option value="media">Média</option>
                  <option value="baixa">Baixa</option>
                </select>
              </label>
              <label className="flex min-w-0 flex-wrap items-center gap-1.5">Responsável
                <select aria-label="Filtrar por responsável" className={selectCls}
                  value={filters.assigneeId}
                  onChange={(e) => applyFiltersPatch({ assigneeId: e.target.value })}>
                  <option value="">Todos</option>
                  {fullGraph.nodes.filter((n) => n.type === 'membro').map((n) => (
                    <option key={n.id} value={n.entityId}>{n.label}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">Entidades</span>
              {ENTITY_TYPES.map((type) => {
                const active = filters.entityTypes.includes(type);
                return (
                  <button key={type} type="button" className={chipCls(active)} aria-pressed={active}
                    onClick={() => applyFiltersPatch({
                      entityTypes: active
                        ? filters.entityTypes.filter((t) => t !== type)
                        : [...filters.entityTypes, type],
                    })}>
                    {ENTITY_LABELS[type]}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">Relações</span>
              {RELATION_TYPES.map((type) => {
                const active = filters.relationTypes.includes(type);
                return (
                  <button key={type} type="button" className={chipCls(active)} aria-pressed={active}
                    title={RELATION_LABELS[type]}
                    onClick={() => applyFiltersPatch({
                      relationTypes: active
                        ? filters.relationTypes.filter((t) => t !== type)
                        : [...filters.relationTypes, type],
                    })}>
                    {RELATION_LABELS[type]}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                ['onlyOverdue', 'Atrasadas'], ['onlyBlocked', 'Bloqueadas'],
                ['onlyOverdueOrBlocked', 'Atrasadas ou bloqueadas'],
                ['onlyCritical', 'Críticas'], ['onlyUnassigned', 'Sem responsável'],
                ['onlyIsolated', 'Sem conexões'],
                ['onlyPendingPurchases', 'Compras pendentes'],
                ['onlyLowStock', 'Estoque no mínimo'],
                ['includeHistory', 'Histórico'],
              ] as [keyof GraphFilters, string][]).map(([key, label]) => (
                <button key={key} type="button" className={chipCls(Boolean(filters[key]))}
                  aria-pressed={Boolean(filters[key])}
                  onClick={() => applyFiltersPatch({ [key]: !filters[key] } as Partial<GraphFilters>)}>
                  {label}
                </button>
              ))}
            </div>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              {filters.includeHistory
                ? 'Histórico ligado: registro encerrado aparece no desenho, declarado como histórico.'
                : 'Histórico desligado: registro encerrado fica fora do desenho, salvo ponta de relação manual de espera.'}
            </p>
          </div>
        )}
        </div>
      )}
      {focusOpen && (
        <div className="pointer-events-auto rounded-2xl border border-neutral-200 bg-white/95 p-3 shadow-lg backdrop-blur dark:border-carbon-700 dark:bg-carbon-850/95">
        {/* Modo Foco */}
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="flex items-center gap-1 font-bold">
            <Focus size={15} /> Recorte num item
          </span>
          {focusId && fullById.get(focusId) ? (
            <>
              <Pill tone="yellow">{fullById.get(focusId)?.label}</Pill>
              {[1, 2, 3].map((depth) => (
                <button key={depth} type="button" className={chipCls(focusDepth === depth)}
                  aria-pressed={focusDepth === depth}
                  onClick={() => setFocusDepth(depth)}>
                  {depth} {depth === 1 ? 'passo' : 'passos'}
                </button>
              ))}
              <button type="button" className={chipCls(focusDepth === Infinity)}
                aria-pressed={focusDepth === Infinity}
                onClick={() => setFocusDepth(Infinity)}>
                Todos
              </button>
              {(['ambos', 'predecessores', 'sucessores'] as FocusDirection[]).map((dir) => (
                <button key={dir} type="button" className={chipCls(focusDirection === dir)}
                  aria-pressed={focusDirection === dir}
                  onClick={() => setFocusDirection(dir)}>
                  {dir === 'ambos' ? 'Os dois lados' : dir === 'predecessores' ? 'Quem ele espera' : 'Quem espera por ele'}
                </button>
              ))}
              <button type="button" className={chipCls(focusDimOnly)}
                aria-pressed={focusDimOnly}
                onClick={() => setFocusDimOnly((v) => !v)}
                title="Manter o grafo inteiro, esmaecendo fora do foco">
                Esmaecer fora do foco
              </button>
              <button type="button" className={btnGhost} onClick={() => {
                setFocusId(null);
                centeredFocusRef.current = null;
                router.replace('/projetos?aba=mapa-dependencias', { scroll: false });
              }}>
                <X size={14} /> Sair do recorte
              </button>
            </>
          ) : (
            <span className="text-neutral-600 dark:text-neutral-400">
              Selecione um item e recorte nele.
              {selectedNode && (
                <button type="button" className={`${chipCls(false)} ml-2`}
                  onClick={() => {
                    setFocusId(selectedNode.id);
                    centeredFocusRef.current = null;
                    showMascot('GRAPH_FOCUS_MODE');
                  }}>
                  Recortar em {selectedNode.label}
                </button>
              )}
            </span>
          )}
        </div>
        </div>
      )}
      {(entryNote || presetNote) && (
        <p className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-1.5 text-xs backdrop-blur">
          <span className="min-w-0 flex-1">{presetNote ?? entryNote}</span>
          {!showStructure && (
            <button type="button" className="font-bold underline"
              onClick={() => setShowStructure(true)}>
              Mostrar estrutura
            </button>
          )}
          <button type="button" aria-label="Fechar aviso do recorte"
            onClick={() => { setEntryNote(null); setPresetNote(null); }}>
            <X size={13} />
          </button>
        </p>
      )}
    </div>
  );

  return (
    <div ref={wrapRef} className="min-w-0 max-w-full overflow-x-clip bg-transparent">
      <PageHeader {...tabHeader('projetos', 'mapa-dependencias')} />

      {mode === 'demo' && (
        <p className="mb-3 rounded-xl border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2 text-xs">
          Demonstração: dados [DEMO], sem login real.
        </p>
      )}


      {/* MP1: perguntas prontas no topo, resposta em lista primeiro e o
          desenho depois como apoio. */}
      <section className={`${cardCls} mb-3 p-3`}
        aria-label="Perguntas prontas do Mapa">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
            Perguntas prontas
          </span>
          {GRAPH_PRESETS.map((preset) => (
            <button key={preset.id} type="button"
              className={chipCls(questionId === preset.id)}
              aria-pressed={questionId === preset.id}
              title={preset.hint}
              onClick={() => applyPreset(preset.id)}>
              {preset.label}
            </button>
          ))}
        </div>
        <div className="mt-3 rounded-xl border border-amber-500/70 bg-amber-50 dark:bg-amber-950 p-3"
          role="status" aria-label="Resposta em lista">
          <h2 className="font-title text-xl leading-tight">{answerHeading}</h2>
          {presetAnswer.length > 0 ? (
            <ul className="mt-1 space-y-1 text-sm">
              {presetAnswer.map((line, i) => (
                <li key={`${i}-${line}`}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm">
              {fullGraph.nodes.length === 0
                ? 'Nada cadastrado para responder ainda. Sem dependência cadastrada, a lista fica vazia em vez de inventar espera.'
                : 'Escolha uma pergunta acima. A resposta vem em lista e o desenho confirma.'}
            </p>
          )}
          {answerNodes.length > 0 && (
            <ol className="mt-2 space-y-1">
              {answerNodes.slice(0, 12).map((node) => (
                <li key={node.id}
                  className="flex flex-wrap items-center gap-1.5 text-sm">
                  <button type="button"
                    className="inline-flex min-h-10 min-w-0 items-center text-left font-semibold hover:text-yellow-800 dark:hover:text-calango"
                    onClick={() => {
                      selectNode(node);
                      setExpandedIds((prev) => new Set([...prev, node.id]));
                      centerOn(node.id, 1);
                    }}>
                    <span className="break-words">{node.label}</span>
                  </button>
                  <span className="text-xs text-neutral-600 dark:text-neutral-400">
                    {ENTITY_LABELS[node.type]} · {node.status}
                    {node.dueAt
                      ? ` · prazo ${fmtDate(node.dueAt)}`
                      : ''}
                    {node.assigneeIds.length
                      ? ` · ${node.assigneeIds.map(memberLabel).join(', ')}`
                      : (node.type === 'tarefa' || node.type === 'marco')
                        ? ' · sem responsável' : ''}
                  </span>
                  {node.blocked && <Pill tone="red">bloqueado</Pill>}
                  {node.overdue && <Pill tone="red">em atraso</Pill>}
                  <Link href={node.href}
                    className="text-xs font-bold text-yellow-800 hover:underline dark:text-calango">
                    Abrir registro
                  </Link>
                </li>
              ))}
              {answerNodes.length > 12 && (
                <li className="text-xs text-neutral-600 dark:text-neutral-400">
                  Mais {answerNodes.length - 12} itens no desenho abaixo.
                </li>
              )}
            </ol>
          )}
        </div>
      </section>

      {/* Indicadores derivados do grafo visível (graphIndicators), no
          padrão do dashboard: clicar filtra o recorte; Entidades limpa os
          filtros e Relações é só leitura. */}
      <IndicatorStrip
        label="Indicadores do mapa"
        items={indicators.map((indicator) => ({
          label: indicator.label,
          value: indicator.value,
          hint: indicator.hint,
          tone: indicator.value === 0
            ? 'neutral' as const
            : indicator.key === 'bloqueadas' || indicator.key === 'atrasadas'
              || indicator.key === 'criticas'
              ? 'red' as const
              : indicator.key === 'sem-responsavel' || indicator.key === 'sem-conexoes'
                || indicator.key === 'compras-pendentes' || indicator.key === 'estoque-baixo'
                ? 'yellow' as const
                : 'neutral' as const,
          onClick: indicator.filter ? () => {
            const nextFilters = {
              ...EMPTY_GRAPH_FILTERS,
              includeHistory: filters.includeHistory,
              ...indicator.filter,
            };
            setFilters(nextFilters);
            setSearchInput('');
            setFocusId(null);
            setSelectedIds(new Set());
            setSelectedEdgeId(null);
            setExpandedIds(new Set());
            setHiddenIds(new Set());
            setPresetNote(null);
            setQuestionId(null);
            setAnswerHeading(indicator.label);
            const recorte = applyGraphFilters(fullGraph, nextFilters, {
              criticalIds: cpm.criticalIds,
            });
            setAnswerNodes(sortAnswerNodes(recorte.nodes));
            setPresetAnswer([`${indicator.value} ${indicator.value === 1 ? 'item' : 'itens'} neste recorte, o mesmo número do indicador.`]);
            setShowAll(false);
            if (viewMode === 'bloqueios' || viewMode === 'caminho-critico'
              || viewMode === 'global') {
              setViewMode('fluxo');
            }
            showMascot('GRAPH_FILTERS_APPLIED');
          } : undefined,
        }))}
      />

      {mascot && !mascotOff && (
        <div className={`${cardCls} mb-3 flex items-start gap-3 p-3`} role="status">
          <Image src="/mascote-calangotec.png" alt="Mascote da CalangoTec"
            width={54} height={80} sizes="35px" className="h-16 w-auto shrink-0 object-contain" />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
              Dica
            </p>
            <p className="text-sm">{mascot.text}</p>
            <button type="button" aria-label="Não mostrar dicas do mascote"
              className="mt-1 text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:underline"
              onClick={() => {
                setMascotOff(true);
                mascotOffRef.current = true;
                setMascot(null);
                if (currentUser?.id) {
                  writeAssistentePrefs(currentUser.id, {
                    ...readAssistentePrefs(currentUser.id),
                    quaisDicas: 'desligado',
                  });
                }
              }}>
              Não mostrar dicas
            </button>
            <span className="ml-2 text-xs text-neutral-600 dark:text-neutral-400">
              Vale para o mascote todo. Volta em Configurações.
            </span>
          </div>
          <button type="button" aria-label="Fechar dica" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700"
            onClick={() => setMascot(null)}>
            <X size={15} />
          </button>
        </div>
      )}

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div>
          {listMode ? (
            <div className="relative">
              {floatingToolbar}
            <div className={`${cardCls} max-h-[82dvh] overflow-y-auto p-3 pt-48 sm:pt-36`}
              aria-label="Lista/árvore de entidades do mapa">
              {graphListGroups(limitedGraph, (id) =>
                subsystemName(id)).map((group) => (
                <section key={group.title} className="mb-3">
                  <h3 className="mb-1 font-title text-xl ">{group.title}</h3>
                  <ul className="space-y-1">
                    {group.nodes.map((node) => {
                      const Icon = NODE_ICONS[node.type];
                      return (
                        <li key={node.id}>
                          <button type="button"
                            className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-sm ${
                              selectedIds.has(node.id)
                                ? 'border-neutral-900 bg-neutral-900/5 dark:border-neutral-100 dark:bg-neutral-100/10'
                                : 'border-neutral-200 dark:border-carbon-700'}`}
                            onClick={() => selectNode(node)}>
                            <Icon size={15} aria-hidden className="shrink-0 text-neutral-600 dark:text-neutral-300" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-semibold">{node.label}</span>
                              <span className="block text-xs text-neutral-600 dark:text-neutral-400">{node.subtitle}</span>
                            </span>
                            {node.blocked && <Pill tone="red">bloqueado</Pill>}
                            {node.overdue && <Pill tone="red">atraso</Pill>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
              {limitedGraph.nodes.length === 0 && (
                <CompactEmpty
                  title="Nada neste recorte."
                  action={(
                    <button type="button" className={btnGhost}
                      onClick={() => { setFilters(EMPTY_GRAPH_FILTERS); setSearchInput(''); }}>
                      Limpar filtros e busca
                    </button>
                  )}
                />
              )}
            </div>
            </div>
          ) : (
            <div
              ref={canvasRef}
              tabIndex={0}
              role="application"
              aria-label="Canvas do Mapa de Dependências. Setas movem o nó selecionado, mais e menos dão zoom, zero ajusta, Escape limpa a seleção."
              style={{
                backgroundImage: dark
                  ? 'radial-gradient(circle, rgba(245,245,245,0.07) 1px, transparent 1px)'
                  : 'radial-gradient(circle, rgba(23,23,23,0.08) 1px, transparent 1px)',
                backgroundSize: '26px 26px',
              }}
              className={`relative h-[78dvh] min-h-[440px] touch-none sm:min-h-[540px] select-none overflow-hidden rounded-2xl border border-neutral-200 bg-neutral-50 outline-none dark:border-carbon-700 dark:bg-carbon-900 ${reducedMotion ? '' : 'transition-shadow'}`}
              onPointerDown={onCanvasPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onWheel={onWheel}
              onKeyDown={onCanvasKeyDown}
              onContextMenu={(e) => e.preventDefault()}
            >
              <div className="pointer-events-none absolute inset-0 z-0"
                style={{ background: 'radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.22) 100%)' }} />
              {floatingToolbar}
              {/* Breadcrumb de foco + histórico de seleção (M1.4) */}
              {selectionHistoryRef.current.breadcrumb.length > 0 && (
                <nav aria-label="Histórico de seleção no mapa"
                  className="absolute left-2 top-40 z-30 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-1 rounded-xl border border-neutral-200 bg-white/92 px-1.5 py-1 shadow backdrop-blur dark:border-carbon-700 dark:bg-carbon-850/92 sm:left-3 sm:top-32">
                  <button type="button" className="grid h-10 w-10 place-items-center rounded-lg disabled:opacity-30"
                    aria-label="Voltar ao nó anterior (Alt+←)"
                    disabled={!selectionHistoryRef.current.canBack}
                    onClick={() => goSelection(selectionHistoryRef.current.back())}>
                    <ArrowLeft size={14} />
                  </button>
                  <button type="button" className="grid h-10 w-10 place-items-center rounded-lg disabled:opacity-30"
                    aria-label="Avançar ao próximo nó (Alt+→)"
                    disabled={!selectionHistoryRef.current.canForward}
                    onClick={() => goSelection(selectionHistoryRef.current.forward())}>
                    <ArrowRight size={14} />
                  </button>
                  {selectionHistoryRef.current.breadcrumb.slice(-5).map((id, i, arr) => (
                    <span key={`${id}-${i}`} className="flex items-center gap-1">
                      {i > 0 && <ChevronRight size={12} className="text-neutral-600 dark:text-neutral-400" />}
                      <button type="button"
                        className={`min-h-10 max-w-36 truncate rounded-lg px-2 py-1 text-xs font-semibold ${
                          id === selectionHistoryRef.current.current
                            ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-black' : 'hover:bg-neutral-100 dark:hover:bg-carbon-800'}`}
                        onClick={() => goSelection(selectionHistoryRef.current.jumpTo(id))}>
                        {fullById.get(id)?.label ?? id}
                      </button>
                      {i === arr.length - 1 && focusId === id && (
                        <Pill tone="yellow">recorte</Pill>
                      )}
                    </span>
                  ))}
                </nav>
              )}
              <div
                className="absolute left-0 top-0 origin-top-left"
                style={{
                  transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.k})`,
                  width: 1, height: 1,
                }}
              >
                <svg className="absolute overflow-visible" width="1" height="1" aria-hidden>
                  <defs>
                    <marker id="mapa-seta" markerWidth="6.5" markerHeight="6.5" refX="5.5" refY="2.5" orient="auto">
                      <path d="M0,0 L6,2.5 L0,5 Z" fill={dark ? '#A3A3A3' : '#737373'} />
                    </marker>
                    <marker id="mapa-seta-vermelha" markerWidth="6.5" markerHeight="6.5" refX="5.5" refY="2.5" orient="auto">
                      <path d="M0,0 L6,2.5 L0,5 Z" fill="#EF4444" />
                    </marker>
                    <marker id="mapa-seta-amarela" markerWidth="6.5" markerHeight="6.5" refX="5.5" refY="2.5" orient="auto">
                      <path d="M0,0 L6,2.5 L0,5 Z" fill="#FFCC00" />
                    </marker>
                  </defs>
                  {limitedGraph.edges.map((edge) => {
                    const a = positions[edge.source];
                    const b = positions[edge.target];
                    if (!a || !b) return null;
                    const selected = edge.id === selectedEdgeId;
                    const highlighted = impact?.highlightedEdgeIds.has(edge.id);
                    const inSelection = neighborIdsOfSelected
                      && neighborIdsOfSelected.has(edge.source)
                      && neighborIdsOfSelected.has(edge.target);
                    const dimmed = (focusDimIds
                      && !(focusDimIds.has(edge.source) && focusDimIds.has(edge.target)))
                      || (neighborIdsOfSelected && !inSelection && !selected && !highlighted);
                    const stroke = selected || highlighted
                      ? '#FFCC00'
                      : edge.activeBlock ? '#EF4444' : dark ? '#8A8A8A' : '#737373';
                    const curve = edgePath(a, b);
                    return (
                      <g key={edge.id} opacity={dimmed ? 0.13 : selected || highlighted || edge.activeBlock ? 1 : 0.62}
                        className={edge.activeBlock && !reducedMotion ? 'mapa-blocked-pulse' : undefined}>
                        <path d={curve.d} fill="none"
                          stroke="transparent" strokeWidth={16}
                          className="cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedEdgeId(edge.id);
                            setSelectedIds(new Set());
                            setSideTab('detalhes');
                          }}>
                          <title>{`${visibleById.get(edge.source)?.label ?? fullById.get(edge.source)?.label} → ${visibleById.get(edge.target)?.label ?? fullById.get(edge.target)?.label}: ${edge.label}${edge.origin === 'derivada' ? ' (derivada do cadastro)' : edge.origin === 'manual' ? ' (manual)' : ' (temporal)'}`}</title>
                        </path>
                        <path d={curve.d} fill="none"
                          stroke={stroke}
                          strokeWidth={selected || highlighted || edge.activeBlock ? 2.4 : 1.3}
                          strokeDasharray={edge.category === 'temporal'
                            ? '8 5'
                            : edge.category === 'informativa' ? '2 5' : undefined}
                          markerEnd={`url(#${selected || highlighted ? 'mapa-seta-amarela' : edge.activeBlock ? 'mapa-seta-vermelha' : 'mapa-seta'})`}
                          pointerEvents="none" />
                        {showEdgeLabel(viewport.k, selected, showLabels) && (
                          <text x={curve.midX} y={curve.midY - 4} textAnchor="middle"
                            fontSize={11} fontWeight={selected ? 800 : 600}
                            fill={edge.activeBlock ? '#EF4444' : dark ? '#D4D4D4' : '#404040'}
                            pointerEvents="none">
                            {edge.activeBlock ? `⚠ ${edge.label}` : edge.label}
                          </text>
                        )}
                      </g>
                    );
                  })}
                  {connectLine && positions[connectLine.from] && (
                    <path
                      d={edgePath(positions[connectLine.from],
                        { x: connectLine.x, y: connectLine.y }).d}
                      fill="none"
                      stroke="#FFCC00" strokeWidth={2.5} strokeDasharray="6 4"
                      pointerEvents="none" />
                  )}
                </svg>

                {limitedGraph.nodes.map((node) => {
                  const pos = positions[node.id];
                  if (!pos) return null;
                  const Icon = NODE_ICONS[node.type];
                  const selected = selectedIds.has(node.id);
                  const hierarchy = nodeHierarchy(node, degree.get(node.id) ?? 0, cpm.criticalIds);
                  const width = Math.round(nodeWidth * hierarchy.scale);
                  const dimmed = (focusDimIds && !focusDimIds.has(node.id))
                    || (neighborIdsOfSelected && !neighborIdsOfSelected.has(node.id));
                  const highlighted = highlightIds.has(node.id);
                  const connectTarget = connectHoverId === node.id;
                  return (
                    <div
                      key={node.id}
                      data-node={node.id}
                      role="button"
                      tabIndex={-1}
                      aria-label={`${ENTITY_LABELS[node.type]}: ${node.label}, ${node.status}${node.blocked ? ', bloqueado' : ''}${node.overdue ? ', em atraso' : ''}${node.clusterKey ? ', cluster recolhido, clique para expandir' : ''}${node.memberGroupKey ? ', membros agrupados, clique para expandir' : ''}`}
                      className={`absolute rounded-xl border-2 bg-white shadow-md dark:bg-carbon-850 ${
                        selected ? 'ring-4 ring-calango' : ''
                      } ${connectTarget ? 'ring-4 ring-calango/80' : ''} ${
                        highlighted && !selected ? 'ring-2 ring-calango/50' : ''}`}
                      style={{
                        left: pos.x - width / 2,
                        top: pos.y - (showDetailed ? 44 : lod === 'icone' ? 24 : 32),
                        width,
                        borderColor: selected || connectTarget ? '#FFCC00' : node.color,
                        borderStyle: node.clusterKey || node.memberGroupKey ? 'dashed' : 'solid',
                        opacity: dimmed ? 0.2 : 1,
                        cursor: 'grab',
                        zIndex: selected ? 5 : hierarchy.tier === 'destaque' ? 3 : 1,
                        transition: reducedMotion || !animateLayout
                          ? 'opacity 0.25s ease'
                          : 'left 0.45s ease, top 0.45s ease, opacity 0.25s ease',
                      }}
                      onPointerDown={(e) => onNodePointerDown(e, node)}
                      onMouseEnter={(e) => {
                        const rect = canvasRef.current?.getBoundingClientRect();
                        if (rect) setHover({
                          nodeId: node.id,
                          x: e.clientX - rect.left, y: e.clientY - rect.top,
                        });
                      }}
                      onMouseLeave={() => setHover(null)}
                      onDoubleClick={() => {
                        if (node.clusterKey || node.memberGroupKey) { selectNode(node); return; }
                        setFocusId(node.id);
                        centeredFocusRef.current = null;
                        showMascot('GRAPH_FOCUS_MODE');
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const rect = canvasRef.current?.getBoundingClientRect();
                        setContextMenu({
                          nodeId: node.id,
                          x: rect ? e.clientX - rect.left : 0,
                          y: rect ? e.clientY - rect.top : 0,
                        });
                        if (!node.clusterKey && !node.memberGroupKey) {
                          setSelectedIds(new Set([node.id]));
                        }
                      }}
                    >
                      <div className="flex items-start gap-2 p-2">
                        <span className="mt-0.5 shrink-0 rounded-lg p-1.5 text-neutral-700 dark:text-neutral-100"
                          style={{ backgroundColor: `${node.color}26` }}>
                          <Icon size={hierarchy.tier === 'destaque' ? 19 : 16} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={`block leading-tight ${hierarchy.tier === 'destaque' ? 'font-extrabold' : 'font-semibold'} ${showDetailed ? 'text-sm' : 'truncate text-[13px]'}`}>
                            {node.label}
                          </span>
                          {lod !== 'icone' && (
                            <span className="block truncate text-[11px] text-neutral-600 dark:text-neutral-400">
                              {node.subtitle}
                            </span>
                          )}
                          {showDetailed && (
                            <span className="mt-1 flex flex-wrap gap-1">
                              <Pill tone={node.blocked || node.overdue ? 'red' : 'neutral'}>
                                {node.status}
                              </Pill>
                              {node.blocked && <Pill tone="red">bloqueado</Pill>}
                              {node.overdue && <Pill tone="red">atraso</Pill>}
                              {cpm.criticalIds.has(node.id) && <Pill tone="yellow">não pode atrasar</Pill>}
                              {pinnedIds.has(node.id) && <Pill>fixado</Pill>}
                            </span>
                          )}
                        </span>
                        {(node.blocked || node.overdue) && (
                          <AlertTriangle size={15} className="shrink-0 text-red-600 dark:text-red-400" />
                        )}
                      </div>
                      {connectEnabled && !node.clusterKey && !node.memberGroupKey && (
                        <button
                          type="button"
                          aria-label={`Arrastar para criar conexão a partir de ${node.label}`}
                          title="Arraste até outro nó para criar conexão"
                          className="absolute -right-5 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-crosshair items-center justify-center text-calango"
                          onPointerDown={(e) => onConnectPointerDown(e, node)}
                        >
                          <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-calango bg-carbon-900">
                            <Plus size={12} />
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {limitedGraph.nodes.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center p-6">
                  <div className="w-full max-w-md">
                    <CompactEmpty
                      title="Nada neste recorte."
                      hint={viewMode === 'caminho-critico'
                        ? 'Sem caminho crítico calculável. Confira datas e FS.'
                        : undefined}
                      action={(
                        <button type="button" className={btnGhost}
                          onClick={() => { setFilters(EMPTY_GRAPH_FILTERS); setSearchInput(''); }}>
                          Limpar filtros e busca
                        </button>
                      )}
                    />
                  </div>
                </div>
              )}

              {/* Minimapa */}
              {limitedGraph.nodes.length > 0 && (
                <div className="absolute bottom-3 right-3 hidden rounded-xl border border-neutral-300 bg-white/90 p-1 shadow dark:border-carbon-700 dark:bg-carbon-850/90 sm:block"
                  aria-label="Minimapa">
                  <svg width="168" height="112" className="block cursor-pointer"
                      role="button" aria-label="Minimapa"
                      onClick={(e) => {
                        const rectSvg = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
                        const placedNow = limitedGraph.nodes
                          .map((n) => positions[n.id]).filter(Boolean);
                        if (!placedNow.length) return;
                        const xsNow = placedNow.map((pos) => pos.x);
                        const ysNow = placedNow.map((pos) => pos.y);
                        const minXNow = Math.min(...xsNow) - 120;
                        const maxXNow = Math.max(...xsNow) + 120;
                        const minYNow = Math.min(...ysNow) - 90;
                        const maxYNow = Math.max(...ysNow) + 90;
                        const gx = minXNow + ((e.clientX - rectSvg.left) / 168) * (maxXNow - minXNow);
                        const gy = minYNow + ((e.clientY - rectSvg.top) / 112) * (maxYNow - minYNow);
                        const rectCanvas = canvasRef.current?.getBoundingClientRect();
                        if (!rectCanvas) return;
                        setViewport((v) => ({
                          ...v,
                          x: rectCanvas.width / 2 - gx * v.k,
                          y: rectCanvas.height / 2 - gy * v.k,
                        }));
                      }}>
                    {(() => {
                      const placed = limitedGraph.nodes
                        .map((n) => ({ node: n, pos: positions[n.id] }))
                        .filter((x) => x.pos);
                      if (!placed.length) return null;
                      const xs = placed.map((x) => x.pos.x);
                      const ys = placed.map((x) => x.pos.y);
                      const minX = Math.min(...xs) - 120;
                      const maxX = Math.max(...xs) + 120;
                      const minY = Math.min(...ys) - 90;
                      const maxY = Math.max(...ys) + 90;
                      const sx = 168 / Math.max(1, maxX - minX);
                      const sy = 112 / Math.max(1, maxY - minY);
                      const rect = canvasRef.current?.getBoundingClientRect();
                      const viewW = rect ? rect.width / viewport.k : 800;
                      const viewH = rect ? rect.height / viewport.k : 500;
                      const viewX = -viewport.x / viewport.k;
                      const viewY = -viewport.y / viewport.k;
                      return (
                        <>
                          {placed.map(({ node, pos }) => (
                            <rect key={node.id}
                              x={(pos.x - minX) * sx - 3} y={(pos.y - minY) * sy - 2}
                              width="6" height="4" rx="1"
                              fill={selectedIds.has(node.id) ? '#FFCC00' : node.color}
                              className="cursor-pointer"
                              onClick={() => { selectNode(node); centerOn(node.id); }}>
                              <title>{node.label}</title>
                            </rect>
                          ))}
                          <rect
                            x={(viewX - minX) * sx} y={(viewY - minY) * sy}
                            width={viewW * sx} height={viewH * sy}
                            fill="none" stroke="#FFCC00" strokeWidth="1.5" />
                        </>
                      );
                    })()}
                  </svg>
                </div>
              )}

              {/* Legenda recolhível no canvas (M2.9) */}
              <div className="absolute bottom-3 left-3 z-20 max-w-[min(16rem,calc(100%-8.5rem))] rounded-xl border border-neutral-200 bg-white/92 shadow backdrop-blur dark:border-carbon-700 dark:bg-carbon-850/92 sm:max-w-64">
                <button type="button" aria-expanded={legendOpen}
                  className="flex min-h-10 w-full items-center justify-between gap-2 px-2.5 py-1.5 text-xs font-bold"
                  onClick={() => setLegendOpen((v) => !v)}>
                  Legenda {legendOpen ? '▾' : '▸'}
                </button>
                {legendOpen && (
                  <div className="space-y-1 px-2.5 pb-2 text-[11px] text-neutral-600 dark:text-neutral-300">
                    <p className="flex flex-wrap gap-x-2 gap-y-0.5">
                      {(Object.keys(ENTITY_LABELS) as GraphEntityType[])
                        .filter((type) => limitedGraph.nodes.some((n) => n.type === type))
                        .map((type) => (
                          <span key={type} className="flex items-center gap-1">
                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: ENTITY_COLORS[type] }} />
                            {ENTITY_LABELS[type]}
                          </span>
                        ))}
                    </p>
                    <p>━━ estrutura · ╌ espera · ┈ só referência</p>
                    <p><span className="font-bold text-red-600 dark:text-red-400">━━ ⚠</span> bloqueio ativo · <span className="font-bold text-yellow-800 dark:text-calango">anel amarelo</span> selecionado</p>
                    <p>Tracejado = agrupado recolhido.</p>
                    <p className="text-neutral-600 dark:text-neutral-400">
                      Arraste o fundo · roda ou pinça dá zoom · Shift e clique seleciona vários ·
                      botão direito abre o menu · duplo clique recorta no item.
                      {connectEnabled
                        ? ' Arraste do botão + para conectar.'
                        : ' Conectar arrastando fica no menu de ações.'}
                    </p>
                  </div>
                )}
              </div>

              {/* Zoom com indicador e 100% (M1.6) */}
              <div className="absolute bottom-3 right-3 z-20 flex items-center gap-0.5 rounded-xl border border-neutral-200 bg-white/92 p-1 shadow backdrop-blur dark:border-carbon-700 dark:bg-carbon-850/92 sm:bottom-36"
                aria-label="Controles de zoom">
                <button type="button" className="grid h-10 w-10 place-items-center rounded-lg hover:bg-neutral-100 dark:hover:bg-carbon-800"
                  aria-label="Afastar"
                  onClick={() => setViewport((v) => ({ ...v, k: Math.max(0.12, v.k * 0.83) }))}>
                  <ZoomOut size={15} />
                </button>
                <span className="min-w-11 text-center text-xs font-bold" aria-live="polite">
                  {Math.round(viewport.k * 100)}%
                </span>
                <button type="button" className="grid h-10 w-10 place-items-center rounded-lg hover:bg-neutral-100 dark:hover:bg-carbon-800"
                  aria-label="Aproximar"
                  onClick={() => setViewport((v) => ({ ...v, k: Math.min(2.5, v.k * 1.2) }))}>
                  <ZoomIn size={15} />
                </button>
                <button type="button" className="min-h-10 rounded-lg px-2 py-1 text-xs font-bold hover:bg-neutral-100 dark:hover:bg-carbon-800"
                  title="Zoom 100%"
                  onClick={() => setViewport((v) => ({ ...v, k: 1 }))}>
                  100%
                </button>
                <button type="button" className="grid h-10 w-10 place-items-center rounded-lg hover:bg-neutral-100 dark:hover:bg-carbon-800"
                  aria-label="Ajustar à tela (tecla 0)" title="Ajustar à tela (0)"
                  onClick={fitView}>
                  <Crosshair size={15} />
                </button>
              </div>

              {/* Mini-cartão de hover (M2.11) */}
              {hover && visibleById.get(hover.nodeId) && (() => {
                const node = visibleById.get(hover.nodeId) as GraphNode;
                const card = hoverCard(limitedGraph, node,
                  memberLabel);
                return (
                  <div className="pointer-events-none absolute z-40 w-60 rounded-xl border border-neutral-200 bg-white p-2.5 shadow-2xl dark:border-carbon-700 dark:bg-carbon-850"
                    style={{
                      left: `min(${hover.x + 14}px, calc(100% - 15.5rem))`,
                      top: Math.max(8, hover.y + 14),
                    }} role="status">
                    <p className="truncate text-sm font-bold">{card.title}</p>
                    <p className="text-[11px] uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                      {card.typeLabel} · {card.status}
                    </p>
                    <dl className="mt-1 space-y-0.5 text-xs">
                      <div className="flex justify-between gap-2">
                        <dt className="text-neutral-600 dark:text-neutral-400">Prazo</dt>
                        <dd className="font-semibold">{card.dueLabel ?? 'sem prazo'}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-neutral-600 dark:text-neutral-400">Responsáveis</dt>
                        <dd className="truncate text-right font-semibold">{card.assigneesLabel}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-neutral-600 dark:text-neutral-400">Conexões</dt>
                        <dd className="font-semibold">{card.connections}</dd>
                      </div>
                    </dl>
                    {(card.blocked || card.overdue) && (
                      <p className="mt-1 flex gap-1">
                        {card.blocked && <Pill tone="red">bloqueado</Pill>}
                        {card.overdue && <Pill tone="red">em atraso</Pill>}
                      </p>
                    )}
                  </div>
                );
              })()}

              {/* Menu de tipo ao soltar a conexão (M3.15) */}
              {connectMenu && fullById.get(connectMenu.sourceId) && fullById.get(connectMenu.targetId) && (
                <div className="absolute z-40 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-neutral-200 bg-white p-1.5 shadow-2xl dark:border-carbon-700 dark:bg-carbon-850"
                  style={{ left: `min(${connectMenu.x}px, calc(100% - 16.5rem))`, top: Math.min(connectMenu.y, 420) }}
                  role="menu" aria-label="Tipo da nova conexão">
                  <p className="truncate px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                    {fullById.get(connectMenu.sourceId)?.label} → {fullById.get(connectMenu.targetId)?.label}
                  </p>
                  {(['DEPENDE_DE', 'BLOQUEIA', 'RELACIONADO_A', 'UTILIZA', 'REQUER',
                    'DOCUMENTADO_POR', 'VALIDADO_POR', 'RESPONSAVEL_POR', 'ASSOCIADO_A'] as RelationType[])
                    .map((type) => (
                      <button key={type} type="button" role="menuitem"
                        className="flex min-h-10 w-full items-center rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                        onClick={() => void createRelationOfType(
                          connectMenu.sourceId, connectMenu.targetId, type)}>
                        <strong>{type}</strong>: {RELATION_LABELS[type]}
                      </button>
                    ))}
                  <button type="button" role="menuitem"
                    className="flex min-h-10 w-full items-center rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                    onClick={() => {
                      openRelationForm(connectMenu.sourceId, connectMenu.targetId);
                      setConnectMenu(null);
                    }}>
                    Outro tipo / com observações…
                  </button>
                  <button type="button"
                    className="block w-full rounded-lg px-2.5 py-1.5 text-left text-sm text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-carbon-800"
                    onClick={() => setConnectMenu(null)}>
                    Cancelar
                  </button>
                </div>
              )}

              {contextMenu && fullById.get(contextMenu.nodeId) && (
                <div className="absolute z-40 max-h-[70dvh] w-60 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-neutral-200 bg-white p-1.5 shadow-2xl dark:border-carbon-700 dark:bg-carbon-850"
                  style={{ left: `min(${contextMenu.x}px, calc(100% - 15.5rem))`, top: contextMenu.y }}
                  role="menu" aria-label="Menu do nó">
                  {(() => {
                    const node = fullById.get(contextMenu.nodeId) as GraphNode;
                    const item = (label: string, action: () => void) => (
                      <button key={label} type="button" role="menuitem"
                        className="flex min-h-10 w-full items-center rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                        onClick={() => { action(); setContextMenu(null); }}>
                        {label}
                      </button>
                    );
                    return (
                      <>
                        <p className="truncate px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                          {node.label}
                        </p>
                        {item('Recortar neste item', () => {
                          setFocusId(node.id);
                          centeredFocusRef.current = null;
                          showMascot('GRAPH_FOCUS_MODE');
                        })}
                        {item('Expandir vizinhos', () => expandNeighbors(node.id))}
                        {item('Recolher vizinhos', () => collapseNeighbors(node.id))}
                        {item(pinnedIds.has(node.id) ? 'Desafixar nó' : 'Fixar nó', () => togglePin(node.id))}
                        {item('Analisar impacto', () => runImpact(node.id))}
                        {item('Simular atraso: e se atrasar?', () => {
                          setSimKind(node.type === 'compra' ? 'compra_atrasada' : 'atraso');
                          setSimNodeId(node.id);
                          setBottomTab('whatif');
                        })}
                        {item('Criar conexão a partir daqui…', () => {
                          const other = fullGraph.nodes.find((n) => n.id !== node.id);
                          if (other) openRelationForm(node.id, other.id);
                        })}
                        <Link href={node.href} role="menuitem"
                          className="flex min-h-10 items-center rounded-lg px-2.5 py-1.5 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-carbon-800">
                          Abrir registro original
                        </Link>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Painel Detalhes|Relações|Histórico: lateral no xl; folha
            inferior (bottom sheet) abaixo do xl quando há seleção. */}
        <aside className={`${cardCls} max-h-[86dvh] overflow-y-auto p-3 ${reducedMotion ? '' : 'mapa-slide-in'} ${(selectedNode || selectedEdge)
            ? 'max-xl:fixed max-xl:inset-x-0 max-xl:bottom-0 max-xl:z-40 max-xl:max-h-[72dvh] max-xl:rounded-b-none max-xl:rounded-t-3xl max-xl:shadow-2xl'
            : ''}`}
          aria-label="Painel do Mapa de Dependências">
          {(selectedNode || selectedEdge) && (
            <div className="mb-2 flex items-center justify-between xl:hidden">
              <span aria-hidden className="mx-auto h-1.5 w-12 rounded-full bg-neutral-300 dark:bg-carbon-700" />
              <button type="button" aria-label="Fechar painel de detalhes"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700"
                onClick={() => { setSelectedIds(new Set()); setSelectedEdgeId(null); }}>
                <X size={16} />
              </button>
            </div>
          )}
          <div className="mb-3 flex flex-wrap gap-1" role="group" aria-label="Painel lateral do mapa">
            {([
              ['detalhes', 'Detalhes'], ['relacoes', 'Relações'],
              ['historico', 'Histórico'],
            ] as [SideTab, string][]).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={sideTab === key}
                className={chipCls(sideTab === key)}
                onClick={() => setSideTab(key)}>
                {label}
              </button>
            ))}
          </div>

          {(sideTab === 'relacoes' || sideTab === 'historico') && !selectedNode && !selectedEdge && (
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Selecione um nó.
            </p>
          )}

          {true && (
            <div>
              {selectedEdge && sideTab !== 'historico' && (
                <section className="mb-4 rounded-xl border border-amber-500/70 bg-amber-50 dark:bg-amber-950 p-3">
                  <h3 className="font-title text-lg ">Relação selecionada</h3>
                  <p className="mt-1 text-sm">
                    <strong>{fullById.get(selectedEdge.source)?.label}</strong>
                    {' → '}
                    <strong>{fullById.get(selectedEdge.target)?.label}</strong>
                  </p>
                  <dl className="mt-2 space-y-1 text-sm">
                    <div className="flex justify-between gap-2"><dt className="text-neutral-600 dark:text-neutral-400">Tipo</dt><dd className="font-semibold">{selectedEdge.type} · {RELATION_LABELS[selectedEdge.type]}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-neutral-600 dark:text-neutral-400">Categoria</dt><dd>{selectedEdge.category}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-neutral-600 dark:text-neutral-400">Origem</dt><dd>{selectedEdge.origin === 'derivada' ? 'derivada do cadastro' : selectedEdge.origin === 'temporal' ? 'dependência temporal' : 'manual'}</dd></div>
                    {selectedEdge.temporalType && (
                      <div className="flex justify-between gap-2"><dt className="text-neutral-600 dark:text-neutral-400">Temporal</dt><dd>{TEMPORAL_LABELS[selectedEdge.temporalType]} · lag {selectedEdge.lagDays ?? 0}d</dd></div>
                    )}
                    {selectedEdge.justification && (
                      <div><dt className="text-neutral-600 dark:text-neutral-400">Justificativa</dt><dd>{selectedEdge.justification}</dd></div>
                    )}
                    {selectedEdge.notes && (
                      <div><dt className="text-neutral-600 dark:text-neutral-400">Observações</dt><dd>{selectedEdge.notes}</dd></div>
                    )}
                    <div className="flex justify-between gap-2"><dt className="text-neutral-600 dark:text-neutral-400">Bloqueio ativo</dt><dd>{selectedEdge.activeBlock ? 'sim' : 'não'}</dd></div>
                  </dl>
                  {selectedEdge.origin === 'derivada' && (
                    <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                      Derivada do cadastro: edite o registro original.
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {canEditEdge(selectedEdge) && (
                      <>
                        <button type="button" className={btnGhost} onClick={() => openEditEdge(selectedEdge)}>
                          <Pencil size={14} /> Editar
                        </button>
                        <button type="button"
                          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-red-400 px-3 py-2 text-sm font-bold text-red-600 dark:text-red-400"
                          onClick={() => setConfirmDeleteRelation(selectedEdge)}>
                          <Trash2 size={14} /> Excluir relação
                        </button>
                      </>
                    )}
                    {!canEditEdge(selectedEdge) && selectedEdge.origin !== 'derivada' && (
                      <p className="text-xs text-neutral-600 dark:text-neutral-400">
                        Sem permissão para editar esta relação.
                      </p>
                    )}
                  </div>
                </section>
              )}

              {sideTab === 'detalhes' && !selectedNode && !selectedEdge && (
                <div className="text-sm text-neutral-600 dark:text-neutral-400">
                  <p className="font-semibold text-neutral-700 dark:text-neutral-200">
                    Selecione um nó ou uma relação.
                  </p>
                  <button type="button" className={`${btnPrimary} mt-3`}
                    onClick={() => {
                      const first = fullGraph.nodes[0];
                      const second = fullGraph.nodes[1];
                      if (first && second) openRelationForm(first.id, second.id);
                    }}>
                    <Plus size={15} /> Nova relação manual
                  </button>
                </div>
              )}

              {sideTab === 'detalhes' && selectedIds.size > 1 && (
                <p className="mb-3 rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2 text-sm">
                  {selectedIds.size} nós selecionados.
                </p>
              )}

              {selectedNode && (() => {
                const node = selectedNode;
                const directDeps = dependencies(fullGraph, node.id);
                const directDependents = dependents(fullGraph, node.id);
                const nodeNeighbors = neighbors(fullGraph, node.id);
                const documents = nodeNeighbors
                  .filter((n) => n.node.type === 'documento')
                  .map((n) => n.node);
                const indirect = impactAnalysis(fullGraph, node.id);
                const history = (node.type === 'tarefa' || node.type === 'marco')
                  ? data.task_history
                    .filter((h) => h.task_id === node.entityId)
                    .sort((a, b) => b.created_at.localeCompare(a.created_at))
                    .slice(0, 8)
                  : [];
                const manualRelations = nodeNeighbors.filter((n) => n.edge.origin === 'manual');
                return (
                  <section>
                    <div className="flex items-start gap-2">
                      <span className="rounded-lg p-2 text-neutral-700 dark:text-neutral-100" style={{ backgroundColor: `${node.color}26` }}>
                        {(() => { const Icon = NODE_ICONS[node.type]; return <Icon size={20} />; })()}
                      </span>
                      <div className="min-w-0">
                        <h3 className="font-bold leading-tight">{node.label}</h3>
                        {(sideTab !== 'detalhes' || node.details.length === 0) && (
                          <p className="text-xs text-neutral-600 dark:text-neutral-400">{node.subtitle}</p>
                        )}
                        <p className="mt-1 flex flex-wrap gap-1">
                          {node.demo && <Pill tone="yellow">[DEMO]</Pill>}
                          {node.blocked && <Pill tone="red">bloqueado</Pill>}
                          {node.overdue && <Pill tone="red">em atraso</Pill>}
                          {cpm.criticalIds.has(node.id) && <Pill tone="yellow">crítico no CPM</Pill>}
                        </p>
                      </div>
                    </div>
                    {sideTab === 'detalhes' && (<>
                    <dl className="mt-3 space-y-1.5 text-sm">
                      {node.details.map((detail) => (
                        <div key={detail.label} className="flex justify-between gap-3">
                          <dt className="shrink-0 text-neutral-600 dark:text-neutral-400">{detail.label}</dt>
                          <dd className="text-right font-medium">{detail.value}</dd>
                        </div>
                      ))}
                    </dl>

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <Link href={node.href} className={btnPrimary}>
                        <ExternalLink size={14} /> Abrir original
                      </Link>
                      <button type="button" className={btnGhost} onClick={() => {
                        setFocusId(node.id);
                        centeredFocusRef.current = null;
                        centerOn(node.id, 1);
                        showMascot('GRAPH_FOCUS_MODE');
                      }}>
                        <Focus size={14} /> Focar
                      </button>
                      <button type="button" className={btnGhost} onClick={() => expandNeighbors(node.id)}>
                        <Expand size={14} /> Expandir vizinhos
                      </button>
                      <button type="button" className={btnGhost} onClick={() => collapseNeighbors(node.id)}>
                        <Shrink size={14} /> Recolher
                      </button>
                      <button type="button" className={btnGhost} onClick={() => togglePin(node.id)}>
                        {pinnedIds.has(node.id) ? <PinOff size={14} /> : <Pin size={14} />}
                        {pinnedIds.has(node.id) ? 'Desafixar' : 'Fixar'}
                      </button>
                      <button type="button" className={btnGhost} onClick={() => runImpact(node.id)}>
                        <Route size={14} /> Impacto
                      </button>
                      <button type="button" className={btnGhost} onClick={() => {
                        const other = fullGraph.nodes.find((n) => n.id !== node.id);
                        if (other) openRelationForm(node.id, other.id);
                      }}>
                        <Plus size={14} /> Criar conexão
                      </button>
                    </div>

                    <h4 className="mb-1 mt-4 font-title text-xl ">
                      Dependências diretas ({directDeps.length})
                    </h4>
                    {directDeps.length === 0
                      ? <p className="text-sm text-neutral-600 dark:text-neutral-400">Sem predecessora.</p>
                      : (
                        <ul className="space-y-1 text-sm">
                          {directDeps.map((dep) => (
                            <li key={dep.id}>
                              <button type="button" className="inline-flex min-h-10 items-center text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                                onClick={() => { selectNode(dep); centerOn(dep.id); }}>
                                ← {dep.label}
                              </button>{' '}
                              <Pill tone={dep.status === 'Concluído' ? 'green' : 'red'}>{dep.status}</Pill>
                            </li>
                          ))}
                        </ul>
                      )}

                    <h4 className="mb-1 mt-4 font-title text-xl ">
                      Dependentes diretos ({directDependents.length})
                    </h4>
                    {directDependents.length === 0
                      ? <p className="text-sm text-neutral-600 dark:text-neutral-400">Sem dependentes.</p>
                      : (
                        <ul className="space-y-1 text-sm">
                          {directDependents.map((dep) => (
                            <li key={dep.id}>
                              <button type="button" className="inline-flex min-h-10 items-center text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                                onClick={() => { selectNode(dep); centerOn(dep.id); }}>
                                → {dep.label}
                              </button>{' '}
                              <Pill>{dep.status}</Pill>
                            </li>
                          ))}
                        </ul>
                      )}

                    <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
                      Impacto indireto: {indirect.indirect.length} itens
                      {' '}({indirect.entries.filter((e) => e.classification === 'confirmado').length} confirmados,{' '}
                      {indirect.entries.filter((e) => e.classification === 'potencial').length} potenciais,{' '}
                      {indirect.unknown.length} desconhecidos).
                    </p>

                    <h4 className="mb-1 mt-4 font-title text-xl ">
                      Documentos ligados ({documents.length})
                    </h4>
                    {documents.length === 0
                      ? <p className="text-sm text-neutral-600 dark:text-neutral-400">Sem documento ligado.</p>
                      : (
                        <ul className="space-y-1 text-sm">
                          {documents.map((doc) => (
                            <li key={doc.id}>
                              <button type="button" className="inline-flex min-h-10 items-center text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                                onClick={() => selectNode(doc)}>
                                {doc.label}
                              </button>{' '}
                              <span className="text-xs text-neutral-600 dark:text-neutral-400">{doc.status}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                    </>)}
                    {sideTab === 'relacoes' && (<>
                    <h4 className="mb-1 mt-4 font-title text-xl ">
                      Relações ({nodeNeighbors.length})
                    </h4>
                    <ul className="space-y-1 text-sm">
                      {nodeNeighbors.slice(0, 14).map(({ node: other, edge, direction }) => (
                        <li key={edge.id} className="flex flex-wrap items-center gap-1.5">
                          <span className="text-neutral-600 dark:text-neutral-400">{direction === 'saida' ? '→' : '←'}</span>
                          <button type="button" className="inline-flex min-h-10 items-center text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                            onClick={() => {
                              setSelectedEdgeId(edge.id);
                              setSelectedIds(new Set());
                            }}>
                            {edge.type}
                          </button>
                          <span className="min-w-0 truncate">{other.label}</span>
                          <Pill>{edge.origin}</Pill>
                          {edge.activeBlock && <Pill tone="red">bloqueio ativo</Pill>}
                        </li>
                      ))}
                      {nodeNeighbors.length > 14 && (
                        <li className="text-xs text-neutral-600 dark:text-neutral-400">
                          + {nodeNeighbors.length - 14} relações.
                        </li>
                      )}
                    </ul>
                    {manualRelations.length > 0 && (
                      <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                        {manualRelations.length} {manualRelations.length === 1 ? 'relação manual' : 'relações manuais'}.
                      </p>
                    )}

                    </>)}
                    {sideTab === 'historico' && (<>
                    <h4 className="mb-1 mt-4 font-title text-xl ">Histórico</h4>
                    {history.length > 0 ? (
                      <ul className="space-y-1.5 text-sm">
                        {history.map((event) => (
                          <li key={event.id} className="border-b border-neutral-100 pb-1.5 dark:border-carbon-800">
                            {event.detail}
                            <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                              {fmtDateTimeFull(event.created_at)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-neutral-600 dark:text-neutral-400">
                        {node.createdAt
                          ? `Cadastrado em ${fmtDate(node.createdAt)}.`
                          : 'Sem histórico.'}
                      </p>
                    )}
                    </>)}
                  </section>
                );
              })()}
            </div>
          )}

        </aside>
      </div>

      {/* Análises abaixo do desenho: lista decide, desenho confirma.
          As perguntas prontas moram no topo (MP1). */}
      <section className={`${cardCls} mt-3 p-3`} aria-label="Análises do Mapa de Dependências">
        {filters.entityTypes.includes('membro') && loadRanking.length > 0 && (
          <div className="mb-3 rounded-xl border border-amber-500/70 bg-amber-50 dark:bg-amber-950 p-3">
            <h3 className="font-title text-xl ">
              Carga por membro
            </h3>
            <p className="mb-2 text-xs text-neutral-600 dark:text-neutral-400"
              title="Tarefas abertas, com peso para bloqueadas e atrasadas.">
              Não é avaliação de desempenho.
            </p>
            <ol className="grid gap-1 text-sm sm:grid-cols-2 xl:grid-cols-4">
              {loadRanking.slice(0, 8).map((item) => (
                <li key={item.node.id}>
                  <button type="button" className="inline-flex min-h-10 items-center text-left font-semibold hover:text-yellow-800 dark:hover:text-calango"
                    onClick={() => { selectNode(item.node); centerOn(item.node.id, 1); }}>
                    {item.node.label}
                  </button>{' '}
                  <span className="text-xs text-neutral-600 dark:text-neutral-400">
                    {item.openTasks} abertas · {item.blockedTasks} bloqueadas · {item.overdueTasks} atrasadas · carga {item.score}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
        <div className="mb-3 flex flex-wrap gap-1" role="group" aria-label="Análises do mapa">
          {([
            ['radar', 'Quem trava quem'],
            ['impacto', 'Se atrasar, o que atrasa junto'],
            ['whatif', 'E se atrasar?'], ['cpm', 'Não pode atrasar'],
          ] as [BottomTab, string][]).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={bottomTab === key}
              className={chipCls(bottomTab === key)}
              onClick={() => setBottomTab(key)}>
              {label}
            </button>
          ))}
        </div>
          {bottomTab === 'radar' && (
            <div>
              <h3 className="flex items-center gap-2 font-title text-lg ">
                <Gauge size={18} /> Quem trava quem
              </h3>
              <p className="mb-1 text-xs text-neutral-600 dark:text-neutral-400">
                Pontuação do cadastro atual, não é previsão.
              </p>
              <details className="mb-3 text-xs text-neutral-600 dark:text-neutral-400">
                <summary className="min-h-10 cursor-pointer font-bold">Como pontua</summary>
                <p>Dependentes travados, atraso, estoque no mínimo, compra pendente, sobrecarga e marco liberador, do cadastro atual.</p>
              </details>
              {bottlenecks.length === 0
                ? <p className="text-sm text-neutral-600 dark:text-neutral-400">Ninguém segurando os outros acima do limiar neste cadastro.</p>
                : (
                  <ul className="space-y-2">
                    {bottlenecks.map((item) => (
                      <li key={item.node.id}>
                        <button type="button"
                          className="w-full rounded-xl border border-neutral-200 p-3 text-left transition hover:border-calango-dark dark:border-carbon-700"
                          onClick={() => {
                            selectNode(item.node);
                            setExpandedIds((prev) => new Set([...prev, item.node.id]));
                            centerOn(item.node.id, 1);
                            showMascot('GRAPH_BOTTLENECK_FOUND');
                          }}>
                          <span className="flex flex-wrap items-center gap-1.5">
                            <Pill tone={item.severity === 'alta' ? 'red' : item.severity === 'media' ? 'yellow' : 'neutral'}>
                              {item.severity} · {item.score}
                            </Pill>
                            <span className="font-semibold">{item.node.label}</span>
                          </span>
                          <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                            {item.reasons.join(' · ')}
                          </span>
                          <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                            {item.affectedCount} itens esperam por ele, direta ou indiretamente
                            {item.dueAt ? ` · prazo ${fmtDate(item.dueAt)}` : ''}
                            {item.assigneeIds.length
                              ? ` · ${item.assigneeIds.map(memberLabel).join(', ')}`
                              : ''}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
            </div>
          )}

          {bottomTab === 'impacto' && (
            <div>
              <h3 className="flex items-center gap-2 font-title text-lg ">
                <Route size={18} /> Se atrasar, o que atrasa junto
              </h3>
              <div className="mb-2 flex flex-wrap gap-1.5">
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold" title="Espera ou estrutura cadastrada">Confirmado</span>
                <span className="rounded-full bg-yellow-500/15 px-2 py-0.5 text-[11px] font-bold" title="Só referência cadastrada">Potencial</span>
                <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-bold" title="Sem prazo nem responsável">Desconhecido</span>
              </div>
              <details className="mb-3 text-xs text-neutral-600 dark:text-neutral-400">
                <summary className="min-h-10 cursor-pointer font-bold">Método</summary>
                <p>Segue as relações cadastradas a partir da origem. Direto é quem espera sem intermediário; indireto espera pela fila.</p>
              </details>
              <div className="space-y-2 text-sm">
                <label className="block">Origem
                  <select aria-label="Origem do impacto" className={`${selectCls} mt-1 w-full`}
                    value={selectedNode?.id ?? ''}
                    onChange={(e) => {
                      const node = fullById.get(e.target.value);
                      if (node) selectNode(node);
                    }}>
                    <option value="">Selecione um nó…</option>
                    {fullGraph.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {ENTITY_LABELS[node.type]}: {node.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(['downstream', 'upstream', 'ambos'] as const).map((dir) => (
                    <button key={dir} type="button" className={chipCls(impactDirection === dir)}
                      aria-pressed={impactDirection === dir}
                      onClick={() => setImpactDirection(dir)}>
                      {dir === 'downstream' ? 'Quem espera por ele' : dir === 'upstream' ? 'Quem ele espera' : 'Os dois lados'}
                    </button>
                  ))}
                  {([['bfs', 'Fila por distância'], ['dfs', 'Uma cadeia por vez']] as const).map(([algo, label]) => (
                    <button key={algo} type="button" className={chipCls(impactAlgorithm === algo)}
                      aria-pressed={impactAlgorithm === algo}
                      onClick={() => setImpactAlgorithm(algo)}>
                      {label}
                    </button>
                  ))}
                </div>
                <button type="button" className={btnPrimary} onClick={() => runImpact()}>
                  <Play size={15} /> Ver quem atrasa junto
                </button>
              </div>

              {impact?.origin && (
                <div className="mt-4 space-y-3 text-sm">
                  <p className="rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2">
                    {impactSentence(impact)}
                  </p>
                  <p>
                    Origem: <strong>{impact.origin.label}</strong> ·{' '}
                    {impact.direct.length} diretos, {impact.indirect.length} indiretos
                  </p>
                  <dl className="space-y-1">
                    <div className="flex justify-between gap-2">
                      <dt className="text-neutral-600 dark:text-neutral-400">Subsistemas afetados</dt>
                      <dd className="min-w-0 break-words text-right">{impact.subsystemIds.map((id) => entityLabel('subsistema', id)).join(', ') || '–'}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-neutral-600 dark:text-neutral-400">Projetos afetados</dt>
                      <dd className="min-w-0 break-words text-right">{impact.projectIds.map((id) => entityLabel('projeto', id)).join(', ') || '–'}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-neutral-600 dark:text-neutral-400">Marcos afetados</dt>
                      <dd>{impact.milestoneIds.length}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-neutral-600 dark:text-neutral-400">Responsáveis envolvidos</dt>
                      <dd className="min-w-0 break-words text-right">{impact.assigneeIds.map(memberLabel).join(', ') || '–'}</dd>
                    </div>
                  </dl>
                  {(['direct', 'indirect'] as const).map((group) => (
                    <div key={group}>
                      <h4 className="mb-1 font-title text-xl ">
                        {group === 'direct' ? 'Diretos' : 'Indiretos'} ({impact[group].length})
                      </h4>
                      <ul className="space-y-1">
                        {impact[group].slice(0, 30).map((entry) => (
                          <li key={entry.node.id} className="flex flex-wrap items-center gap-1.5">
                            <button type="button" className="inline-flex min-h-10 items-center text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                              onClick={() => { selectNode(entry.node); centerOn(entry.node.id); }}
                              title={`Caminho: ${entry.path.map((id) => fullById.get(id)?.label ?? id).join(' → ')}`}>
                              {entry.node.label}
                            </button>
                            <Pill tone={entry.classification === 'confirmado' ? 'green' : entry.classification === 'potencial' ? 'yellow' : 'red'}>
                              {entry.classification}
                            </Pill>
                            <span className="text-xs text-neutral-600 dark:text-neutral-400">
                              {ENTITY_LABELS[entry.node.type]} · {entry.depth === 1 ? 'espera direto' : `a ${entry.depth} passos na fila`}
                            </span>
                          </li>
                        ))}
                        {impact[group].length > 30 && (
                          <li className="text-xs text-neutral-600 dark:text-neutral-400">+ {impact[group].length - 30} itens…</li>
                        )}
                        {impact[group].length === 0 && (
                          <li className="text-neutral-600 dark:text-neutral-400">Nenhum.</li>
                        )}
                      </ul>
                    </div>
                  ))}
                  <button type="button" className={btnGhost} onClick={() => setImpact(null)}>
                    Limpar
                  </button>
                </div>
              )}
            </div>
          )}

          {bottomTab === 'whatif' && (
            <div>
              <h3 className="font-title text-lg ">E se atrasar?</h3>
              <p className="mb-1 text-xs text-neutral-600 dark:text-neutral-400">
                Simulação isolada. Nada é aplicado ao cadastro.
              </p>
              <details className="mb-3 text-xs text-neutral-600 dark:text-neutral-400">
                <summary className="min-h-10 cursor-pointer font-bold">Cenários</summary>
                <p>Atraso, compra atrasada, remoção ou dependência nova: atual e simulado. Aplicar é editar o cadastro nos módulos.</p>
              </details>
              <div className="space-y-2 text-sm">
                <label className="block">Cenário
                  <select aria-label="Cenário da simulação" className={`${selectCls} mt-1 w-full`}
                    value={simKind}
                    onChange={(e) => setSimKind(e.target.value as SimulationScenario['kind'])}>
                    <option value="atraso">Atraso (dias)</option>
                    <option value="compra_atrasada">Compra atrasada</option>
                    <option value="remocao_tarefa">Remoção de tarefa</option>
                    <option value="nova_dependencia">Dependência nova</option>
                  </select>
                </label>
                {(simKind === 'atraso' || simKind === 'compra_atrasada' || simKind === 'remocao_tarefa') && (
                  <label className="block">Entidade
                    <select aria-label="Entidade da simulação" className={`${selectCls} mt-1 w-full`}
                      value={simNodeId}
                      onChange={(e) => setSimNodeId(e.target.value)}>
                      <option value="">Usar nó selecionado…</option>
                      {(simKind === 'compra_atrasada'
                        ? fullGraph.nodes.filter((n) => n.type === 'compra')
                        : simKind === 'remocao_tarefa'
                          ? taskNodes
                          : fullGraph.nodes).map((node) => (
                        <option key={node.id} value={node.id}>
                          {ENTITY_LABELS[node.type]}: {node.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {simKind === 'nova_dependencia' && (
                  <>
                    <label className="block">Quem vem antes
                      <select aria-label="Quem vem antes na simulação" className={`${selectCls} mt-1 w-full`}
                        value={simPredId} onChange={(e) => setSimPredId(e.target.value)}>
                        <option value="">Selecione…</option>
                        {taskNodes.map((node) => (
                          <option key={node.id} value={node.entityId}>{node.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block">Quem espera
                      <select aria-label="Quem espera na simulação" className={`${selectCls} mt-1 w-full`}
                        value={simSuccId} onChange={(e) => setSimSuccId(e.target.value)}>
                        <option value="">Selecione…</option>
                        {taskNodes.map((node) => (
                          <option key={node.id} value={node.entityId}>{node.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block">Tipo temporal
                      <select aria-label="Tipo temporal da simulação" className={`${selectCls} mt-1 w-full`}
                        value={simTemporalType}
                        onChange={(e) => setSimTemporalType(e.target.value as TemporalDependencyType)}>
                        {(Object.keys(TEMPORAL_LABELS) as TemporalDependencyType[]).map((type) => (
                          <option key={type} value={type}>{TEMPORAL_LABELS[type]}</option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                {simKind !== 'remocao_tarefa' && (
                  <label className="block">
                    {simKind === 'nova_dependencia' ? 'Espera extra (dias)' : 'Atraso (dias)'}
                    <input type="number" className={`${inputCls} mt-1`} value={simDays}
                      onChange={(e) => setSimDays(e.target.value)} />
                  </label>
                )}
                <button type="button" className={btnPrimary} onClick={runSimulation}>
                  <Play size={15} /> Simular (sem aplicar)
                </button>
              </div>

              {simulation && (
                <div className="mt-4 space-y-2 text-sm">
                  {!simulation.ok && simulation.error && (
                    <p className="rounded-lg border border-red-400 bg-red-500/10 px-3 py-2 text-red-700 dark:text-red-300">
                      {simulation.error}
                    </p>
                  )}
                  {(fullById.get(simNodeId) ?? selectedNode) && (
                    <p className="rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2">
                      {simulationSentence(
                        simulation,
                        (fullById.get(simNodeId) ?? selectedNode)?.label ?? '',
                        Number(simDays) || 0)}
                    </p>
                  )}
                  <dl className="space-y-1">
                    <div className="flex justify-between gap-2">
                      <dt className="text-neutral-600 dark:text-neutral-400">Sequência atual</dt>
                      <dd className="font-bold">{simulation.durationBefore === null ? 'não calculável' : `${simulation.durationBefore} ${simulation.durationBefore === 1 ? 'dia' : 'dias'}`}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-neutral-600 dark:text-neutral-400">Duração simulada</dt>
                      <dd className="font-bold">{simulation.durationAfter === null ? 'não estimável sem datas completas' : `${simulation.durationAfter} ${simulation.durationAfter === 1 ? 'dia' : 'dias'}`}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-neutral-600 dark:text-neutral-400">Diferença</dt>
                      <dd className="font-bold">{simulation.deltaDays === null ? '–' : `${simulation.deltaDays > 0 ? '+' : ''}${simulation.deltaDays} ${Math.abs(simulation.deltaDays) === 1 ? 'dia' : 'dias'}`}</dd>
                    </div>
                  </dl>
                  <h4 className="font-title text-xl ">
                    Afetados ({simulation.affected.length})
                  </h4>
                  <ul className="space-y-1">
                    {simulation.affected.slice(0, 30).map((item) => (
                      <li key={item.node.id} className="flex flex-wrap items-center gap-1.5">
                        <button type="button" className="inline-flex min-h-10 items-center text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                          onClick={() => { selectNode(item.node); centerOn(item.node.id); }}>
                          {item.node.label}
                        </button>
                        <Pill tone={item.classification === 'confirmado' ? 'green' : item.classification === 'potencial' ? 'yellow' : 'red'}>
                          {item.classification}
                        </Pill>
                        <span className="text-xs text-neutral-600 dark:text-neutral-400">
                          {item.shiftDays === null
                            ? 'deslocamento não estimável'
                            : `desloca +${item.shiftDays} ${item.shiftDays === 1 ? 'dia' : 'dias'}`}
                        </span>
                      </li>
                    ))}
                    {simulation.affected.length === 0 && (
                      <li className="text-neutral-600 dark:text-neutral-400">Ninguém atrasa junto neste cadastro.</li>
                    )}
                  </ul>
                  <ul className="space-y-1 text-xs text-neutral-600 dark:text-neutral-400">
                    {simulation.notes.map((note) => <li key={note}>• {note}</li>)}
                  </ul>
                  <button type="button" className={btnGhost} onClick={saveSimulation}>
                    <Save size={14} /> Salvar simulação
                  </button>
                </div>
              )}

              {mySimulations.length > 0 && (
                <div className="mt-4">
                  <h4 className="mb-1 font-title text-xl ">
                    Simulações salvas
                  </h4>
                  <ul className="space-y-1 text-sm">
                    {mySimulations.map((sim) => (
                      <li key={sim.id} className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate">{sim.name}</span>
                        <button type="button" aria-label={`Excluir simulação ${sim.name}`}
                          className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 text-red-600 dark:border-carbon-700 dark:text-red-400"
                          onClick={async () => {
                            if (await removeRecord('impact_simulations', sim.id)) {
                              toast('Simulação excluída.');
                            }
                          }}>
                          <Trash2 size={13} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {bottomTab === 'cpm' && (
            <div>
              <h3 className="font-title text-lg ">
                Sequência que não pode atrasar
              </h3>
              <p className="mb-2 rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2 text-sm">
                {criticalPathSentence(cpm, fullGraph)}
              </p>
              <p className="mb-1 text-xs text-neutral-600 dark:text-neutral-400">
                {cpm.notes[0]}
              </p>
              {cpm.notes.length > 1 && (
                <details className="mb-3 text-xs text-neutral-600 dark:text-neutral-400">
                  <summary className="min-h-10 cursor-pointer font-bold">O que ficou fora</summary>
                  <ul className="space-y-1">
                    {cpm.notes.slice(1).map((note) => <li key={note}>• {note}</li>)}
                  </ul>
                </details>
              )}
              {!cpm.ok ? (
                <p className="rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2 text-sm">
                  Ainda não calculável, sem inventar duração. Cadastre início, prazo e dependências nas tarefas do caminho.
                </p>
              ) : (
                <>
                  <p className="text-sm">
                    Duração estimada: <strong>{cpm.durationDays} {cpm.durationDays === 1 ? 'dia' : 'dias'}</strong> ·{' '}
                    {cpm.entries.filter((e) => e.critical).length} críticos
                  </p>
                  {cpm.pathIds.length > 0 && (
                    <p className="mt-2 text-sm">
                      <span className="font-bold">Sequência: </span>
                      {cpm.pathIds.map((id) => fullById.get(id)?.label ?? id).join(' → ')}
                    </p>
                  )}
                  <button type="button" className={`${btnGhost} mt-2`}
                    onClick={() => setViewMode('caminho-critico')}>
                    Ver no desenho: não pode atrasar
                  </button>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[520px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 text-[10px] uppercase tracking-widest text-neutral-600 dark:text-neutral-400 dark:border-carbon-700">
                          <th className="py-2 pr-2">Tarefa</th>
                          <th className="py-2 pr-2">Dur.</th>
                          <th className="py-2 pr-2">Começa cedo</th>
                          <th className="py-2 pr-2">Começa tarde</th>
                          <th className="py-2 pr-2">Folga total</th>
                          <th className="py-2">Folga livre</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...cpm.entries]
                          .sort((a, b) => a.earlyStart - b.earlyStart || a.title.localeCompare(b.title))
                          .map((entry) => (
                            <tr key={entry.taskId}
                              className={`border-b border-neutral-100 dark:border-carbon-800 ${entry.critical ? 'bg-calango/10 font-semibold' : ''}`}>
                              <td className="py-1.5 pr-2">
                                <button type="button" className="inline-flex min-h-10 items-center text-left hover:text-yellow-800 dark:hover:text-calango"
                                  onClick={() => {
                                    const node = fullById.get(entry.nodeId);
                                    if (node) { selectNode(node); centerOn(node.id); }
                                  }}>
                                  {entry.title}
                                </button>
                                {entry.critical && <Pill tone="yellow">crítica</Pill>}
                              </td>
                              <td className="py-1.5 pr-2">{entry.durationDays}d</td>
                              <td className="py-1.5 pr-2">{entry.earlyStart}→{entry.earlyFinish}</td>
                              <td className="py-1.5 pr-2">{entry.lateStart}→{entry.lateFinish}</td>
                              <td className="py-1.5 pr-2">{entry.totalFloat}d</td>
                              <td className="py-1.5">{entry.freeFloat}d</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
      </section>

      {/* Criar/editar relação */}
      <Modal
        open={relationForm !== null}
        onClose={() => setRelationForm(null)}
        title={relationForm?.mode === 'criar'
          ? 'Criar conexão'
          : relationForm?.mode === 'temporal'
            ? 'Dependência temporal'
            : 'Editar relação manual'}
        wide
      >
        {relationForm && (() => {
          const bothTasks = isTaskNode(relationForm.sourceId) && isTaskNode(relationForm.targetId);
          const temporal = bothTasks
            && (relationForm.type === 'DEPENDE_DE' || relationForm.type === 'BLOQUEIA'
              || relationForm.mode === 'temporal');
          const sourceNode = fullById.get(relationForm.sourceId);
          const targetNode = fullById.get(relationForm.targetId);
          const permitted = temporal
            ? has('tasks.manage')
            : sourceNode && targetNode
              ? canManageRelation(has, sourceNode.type, targetNode.type)
              : false;
          return (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Origem">
                  <select className={inputCls} value={relationForm.sourceId}
                    disabled={relationForm.mode !== 'criar'}
                    onChange={(e) => setRelationForm({ ...relationForm, sourceId: e.target.value })}>
                    {fullGraph.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {ENTITY_LABELS[node.type]}: {node.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Destino">
                  <select className={inputCls} value={relationForm.targetId}
                    disabled={relationForm.mode !== 'criar'}
                    onChange={(e) => setRelationForm({ ...relationForm, targetId: e.target.value })}>
                    {fullGraph.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {ENTITY_LABELS[node.type]}: {node.label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Tipo de relação">
                <select className={inputCls} value={relationForm.type}
                  disabled={relationForm.mode === 'temporal'}
                  onChange={(e) => setRelationForm({
                    ...relationForm, type: e.target.value as RelationType,
                  })}>
                  {RELATION_TYPES.map((type) => (
                    <option key={type} value={type}>{type}: {RELATION_LABELS[type]}</option>
                  ))}
                </select>
              </Field>
              {temporal ? (
                <>
                  <p className="rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2 text-xs">
                    Dependência temporal entre tarefas. Ciclo é recusado.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Tipo temporal">
                      <select className={inputCls} value={relationForm.temporalType}
                        onChange={(e) => setRelationForm({
                          ...relationForm,
                          temporalType: e.target.value as TemporalDependencyType,
                        })}>
                        {(Object.keys(TEMPORAL_LABELS) as TemporalDependencyType[]).map((type) => (
                          <option key={type} value={type}>{TEMPORAL_LABELS[type]}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Lag (dias)">
                      <input type="number" className={inputCls} value={relationForm.lagDays}
                        onChange={(e) => setRelationForm({ ...relationForm, lagDays: e.target.value })} />
                    </Field>
                    <Field label="Criticidade">
                      <select className={inputCls} value={relationForm.criticality}
                        onChange={(e) => setRelationForm({
                          ...relationForm,
                          criticality: e.target.value as TaskDependency['criticality'],
                        })}>
                        <option value="baixa">Baixa</option>
                        <option value="media">Média</option>
                        <option value="alta">Alta</option>
                        <option value="critica">Crítica</option>
                      </select>
                    </Field>
                  </div>
                  <Field label="Justificativa">
                    <textarea rows={2} className={inputCls} value={relationForm.justification}
                      placeholder="Por que esta dependência existe?"
                      onChange={(e) => setRelationForm({ ...relationForm, justification: e.target.value })} />
                  </Field>
                </>
              ) : (
                <Field label="Observações">
                  <textarea rows={2} className={inputCls} value={relationForm.notes}
                    onChange={(e) => setRelationForm({ ...relationForm, notes: e.target.value })} />
                </Field>
              )}
              {!permitted && (
                <p className="rounded-lg border border-red-400 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
                  Sem permissão: {temporal
                    ? 'dependência temporal exige gerenciar tarefas.'
                    : 'relação manual exige gestão de uma das áreas.'}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" className={btnGhost} onClick={() => setRelationForm(null)}>
                  Cancelar
                </button>
                <button type="button" className={btnPrimary} disabled={!permitted}
                  onClick={() => void saveRelation()}>
                  Salvar relação
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal open={confirmDeleteRelation !== null}
        onClose={() => setConfirmDeleteRelation(null)}
        title="Excluir relação?">
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          {confirmDeleteRelation?.origin === 'temporal'
            ? 'A sucessora deixa de esperar pela predecessora.'
            : 'A exclusão fica registrada em auditoria.'}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={btnGhost}
            onClick={() => setConfirmDeleteRelation(null)}>
            Cancelar
          </button>
          <button type="button"
            className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700"
            onClick={() => confirmDeleteRelation && void deleteRelation(confirmDeleteRelation)}>
            Excluir relação
          </button>
        </div>
      </Modal>

      <Modal open={saveViewName !== null} onClose={() => setSaveViewName(null)}
        title="Salvar visualização">
        <div className="space-y-3">
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Salva filtros, visão e posições. Pessoal: só você. Equipe: a equipe
            lê, só você edita. Restrito não vaza: permissão vale ao aplicar.
          </p>
          <div className="flex gap-1.5" role="group" aria-label="Escopo da visão">
            {(['pessoal', 'equipe'] as GraphViewScope[]).map((scope) => (
              <button key={scope} type="button" aria-pressed={saveScope === scope}
                className={chipCls(saveScope === scope)}
                disabled={scope === 'equipe' && !canCreateTeamGraphView(has)}
                title={scope === 'equipe' && !canCreateTeamGraphView(has)
                  ? 'Sem permissão' : undefined}
                onClick={() => setSaveScope(scope)}>
                {scope === 'pessoal' ? 'Pessoal' : 'Da equipe'}
              </button>
            ))}
          </div>
          <Field label="Nome">
            <input className={inputCls} value={saveViewName ?? ''}
              placeholder="Ex.: Bloqueios do chassi"
              onChange={(e) => setSaveViewName(e.target.value)} />
          </Field>
          {(myViews.length > 0 || teamViews.length > 0) && (
            <div>
              <p className="mb-1 text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                Visões salvas
              </p>
              <ul className="space-y-1 text-sm">
                {[...myViews, ...teamViews].map((view) => (
                  <li key={view.id} className="flex items-center justify-between gap-2">
                    <button type="button" className="inline-flex min-h-10 items-center text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                      onClick={() => { applySavedView(view.id); setSaveViewName(null); }}>
                      {view.name}{' '}
                      <Pill tone={view.scope === 'equipe' ? 'yellow' : 'neutral'}>
                        {view.scope === 'equipe' ? 'equipe' : 'pessoal'}
                      </Pill>
                    </button>
                    {canEditGraphView(view, currentUser?.id) && (
                      <button type="button" aria-label={`Excluir visualização ${view.name}`}
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 text-red-600 dark:border-carbon-700 dark:text-red-400"
                        onClick={() => setConfirmDeleteView(view)}>
                        <Trash2 size={13} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={() => setSaveViewName(null)}>
              Cancelar
            </button>
            <button type="button" className={btnPrimary} onClick={() => void saveView()}>
              Salvar
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDeleteModal
        open={confirmDeleteView !== null}
        title="Excluir visualização salva?"
        body={confirmDeleteView ? (
          <p>
            Exclui a visualização <strong>{confirmDeleteView.name}</strong>
            {confirmDeleteView.scope === 'equipe'
              ? ', que é da equipe: todo mundo perde o acesso a ela'
              : ', que é pessoal'}
            , com os filtros e as posições salvas nela. Os registros do
            mapa não apagam. Não há desfazer.
          </p>
        ) : null}
        onClose={() => setConfirmDeleteView(null)}
        onConfirm={async () => {
          if (!confirmDeleteView) return false;
          const ok = await removeRecord('graph_views', confirmDeleteView.id);
          if (ok) toast('Visualização excluída.');
          return ok;
        }}
      />

      {/* Busca Ctrl+K agrupada por tipo, com teclado (M1.5) */}
      <Modal open={paletteOpen} onClose={() => setPaletteOpen(false)}
        title="Buscar no mapa (Ctrl+K)" wide>
        <div className="space-y-2">
          <input autoFocus value={paletteQuery}
            onChange={(e) => { setPaletteQuery(e.target.value); setPaletteIndex(0); }}
            placeholder="Nome, tipo, status…"
            aria-label="Buscar entidade agrupada por tipo"
            className={inputCls}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setPaletteIndex((i) => Math.min(paletteFlat.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setPaletteIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                const node = paletteFlat[paletteIndex];
                if (node) {
                  selectNode(node);
                  setExpandedIds((prev) => new Set([...prev, node.id]));
                  centerOn(node.id, 1);
                  setPaletteOpen(false);
                }
              }
            }} />
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            ↑↓ navega · Enter seleciona · Esc fecha.
          </p>
          <div className="max-h-[50dvh] overflow-y-auto">
            {paletteQuery.trim() && paletteGroups.length === 0 && (
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Nada encontrado.
              </p>
            )}
            {paletteGroups.map((group) => (
              <div key={group.type}>
                <p className="pb-0.5 pt-2 text-[10px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                  {group.label}
                </p>
                {group.nodes.map((node) => {
                  const flatIndex = paletteFlat.indexOf(node);
                  return (
                    <button key={node.id} type="button"
                      aria-current={flatIndex === paletteIndex}
                      className={`flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm ${
                        flatIndex === paletteIndex
                          ? 'bg-calango/20 font-semibold' : 'hover:bg-neutral-100 dark:hover:bg-carbon-800'}`}
                      onMouseEnter={() => setPaletteIndex(flatIndex)}
                      onClick={() => {
                        selectNode(node);
                        setExpandedIds((prev) => new Set([...prev, node.id]));
                        centerOn(node.id, 1);
                        setPaletteOpen(false);
                      }}>
                      {node.type === 'subsistema' ? (
                        <SubsystemIcon
                          slug={data.subsystems.find((sub) => sub.id === node.entityId)?.slug}
                          size={17}
                          color={node.color}
                        />
                      ) : (
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: node.color }} />
                      )}
                      <span className="min-w-0 flex-1 truncate">{node.label}</span>
                      <span className="text-xs text-neutral-600 dark:text-neutral-400">{node.status}</span>
                      {node.blocked && <Pill tone="red">bloqueado</Pill>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </Modal>

      {/* Atalhos reais (?) — só o que a tela implementa (M1.5) */}
      <Modal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)}
        title="Atalhos de teclado do mapa">
        <dl className="space-y-1.5 text-sm">
          {([
            ['Ctrl+K / Cmd+K', 'Busca agrupada por tipo (↑↓ + Enter)'],
            ['?', 'Esta lista de atalhos'],
            ['Alt+← / Alt+→', 'Voltar/avançar entre nós selecionados'],
            ['Setas (canvas focado)', 'Movem os nós selecionados; Shift = passo maior'],
            ['+ / − (canvas focado)', 'Zoom in/out'],
            ['0 (canvas focado)', 'Ajustar o mapa à tela'],
            ['Esc (canvas focado)', 'Limpa seleção e fecha menu de contexto'],
            ['Ctrl+Z / Ctrl+Y (canvas focado)', 'Desfazer/refazer layout'],
            ['Shift+clique', 'Seleciona vários nós'],
            ['Duplo clique no nó', 'Recorta naquele item'],
            ['Arrastar do botão +', 'Criar conexão com prévia e menu de tipo'],
          ] as [string, string][]).map(([key, action]) => (
            <div key={key} className="flex justify-between gap-3 border-b border-neutral-100 pb-1 dark:border-carbon-800">
              <dt className="font-mono font-bold">{key}</dt>
              <dd className="text-right text-neutral-600 dark:text-neutral-400">{action}</dd>
            </div>
          ))}
        </dl>
      </Modal>
    </div>
  );
}
