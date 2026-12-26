'use client';

// Base do Mapa de Dependências (OR7: separado de
// mapa-dependencias.tsx): ícones por tipo de nó e visão, abas
// inferior/lateral, classes de seletor e o formulário de relação.
// O componente do mapa continua um só porque canvas, painéis e
// estado de seleção compartilham o mesmo estado; fatiar o JSX
// exigiria dezenas de props sem separar responsabilidade real.

import { AlertTriangle, Car, CheckSquare, Cog, Crosshair, FileCog, Flag, FlaskConical, KanbanSquare, ListTree, Network, Package, Route, ShoppingCart, Sparkles, Trophy, Users, Workflow, type LucideIcon } from 'lucide-react';
import { ENTITY_LABELS, GRAPH_VIEW_LABELS, RELATION_LABELS, type GraphViewMode } from '@/lib/graph';
import type { GraphEntityType, RelationType, TaskDependency, TemporalDependencyType } from '@/lib/types';

export const NODE_ICONS: Record<GraphEntityType, LucideIcon> = {
  prototipo: Car, subsistema: Cog, projeto: KanbanSquare, tarefa: CheckSquare,
  marco: Flag, item_estoque: Package, documento: FileCog,
  compra: ShoppingCart, membro: Users, competicao: Trophy,
  validacao: FlaskConical,
};

// Ver tudo fica fora da barra: só no menu secundário (MP1/MP2).
export const VIEW_MODES = (Object.keys(GRAPH_VIEW_LABELS) as GraphViewMode[])
  .filter((mode) => mode !== 'global');
export const RELATION_TYPES = Object.keys(RELATION_LABELS) as RelationType[];
export const ENTITY_TYPES = Object.keys(ENTITY_LABELS) as GraphEntityType[];
export const VIEW_ICONS: Record<GraphViewMode, LucideIcon> = {
  global: Network, hierarquica: ListTree, organica: Sparkles,
  radial: Crosshair, fluxo: Workflow, subsistema: Cog,
  bloqueios: AlertTriangle, 'caminho-critico': Route,
};
export type BottomTab = 'radar' | 'impacto' | 'whatif' | 'cpm';
export type SideTab = 'detalhes' | 'relacoes' | 'historico';

export const selectCls = 'min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-carbon-700 dark:bg-carbon-850';
export const chipCls = (active: boolean) =>
  `inline-flex min-h-10 items-center justify-center rounded-full border px-3 py-1 text-xs font-bold transition ${
    active
      ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-black'
      : 'border-neutral-300 text-neutral-600 hover:border-calango-dark dark:border-carbon-700 dark:text-neutral-300'}`;

export interface RelationForm {
  mode: 'criar' | 'editar-manual' | 'temporal';
  manualId?: string;
  sourceId: string;
  targetId: string;
  type: RelationType;
  notes: string;
  temporalType: TemporalDependencyType;
  lagDays: string;
  justification: string;
  criticality: TaskDependency['criticality'];
}
