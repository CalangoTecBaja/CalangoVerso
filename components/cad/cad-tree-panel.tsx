'use client';

// Árvore de montagem (subsistema › conjunto › peça), painel do componente
// selecionado e associações componente ↔ registros existentes do Modelo
// CAD (Fase 4 restante do P2). A seleção é sincronizada com o 3D nos dois
// sentidos: clicar na árvore destaca no viewer (prop selectedComponentId)
// e clicar no 3D expande a árvore até a peça e a marca aqui.
//
// Associações persistem em cad_component_links (migration 0021) por versão
// do modelo. Sem a migration, árvore/busca/painel funcionam e a tela avisa
// qual migration falta — nada é fingido como gravado. No modo demo, as
// associações vivem só nesta sessão, declaradas como tal.

import {
  ChevronDown, ChevronRight, Link2, Search, Trash2, X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CadPartSelection } from '@/components/cad/cad-viewer';
import {
  CAD_SUBSYSTEM_BY_SLUG, CAD_UNGROUPED, CAD_UNGROUPED_COLOR,
  CAD_UNGROUPED_LABEL, cadIdentificationSummary, formatCadMeasure,
  type CadUnit,
} from '@/lib/cad';
import {
  buildCadTree, cadLinkFromRow, cadTreeAncestorIds, cadTreeExpandableIds,
  componentAssemblyPath, isMissingCadLinksTable, searchCadTree,
  CAD_LINK_FK, CAD_LINK_TYPES,
  type CadComponent, type CadComponentLink, type CadLinkType, type CadTreeNode,
} from '@/lib/cad-tree';
import { exactlyOneAffected } from '@/lib/escritas-seguras';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { HubData } from '@/lib/types';
import { btnGhost, btnPrimary, ConfirmDeleteModal, inputCls } from '../ui';
import { SubsystemIcon } from '../subsystem-icon';
import { CompactEmpty, Pill, SectionBlock } from '../modules/shared';

interface CadTreePanelProps {
  /** Inventário do modelo carregado; null enquanto o viewer carrega. */
  components: CadComponent[] | null;
  selected: CadPartSelection | null;
  onSelect: (selection: CadPartSelection | null) => void;
  /** Unidade declarada da versão em prévia (dimensões do painel). */
  unit: CadUnit;
  /** Versão em prévia: associações pertencem a ela. */
  modelVersionId: string;
  modelKind: 'demo' | 'upload';
  mode: 'demo' | 'supabase';
  canManage: boolean;
  currentUserId: string | null;
  data: HubData;
  toast: (message: string, kind?: 'erro') => void;
}

type LinksState =
  | 'carregando' | 'ok' | 'demo-local' | 'sem-modelo-real'
  | 'falta-migration' | 'erro';

function groupLabel(component: CadComponent): string {
  return component.groupKey === CAD_UNGROUPED
    ? CAD_UNGROUPED_LABEL
    : CAD_SUBSYSTEM_BY_SLUG[component.groupKey].name;
}

/** Nome curto só de exibição (demo): sem prefixo do subsistema nem [DEMO].
 *  Dado, busca e reconhecimento seguem com o nome completo. */
function shortDemoName(name: string): string {
  return name.replace(/\s*\[DEMO\]\s*$/, '').split(/\s+[–-]\s+/).slice(-1)[0];
}

function groupColor(component: CadComponent): string {
  return component.groupKey === CAD_UNGROUPED
    ? CAD_UNGROUPED_COLOR
    : CAD_SUBSYSTEM_BY_SLUG[component.groupKey].color;
}

export function CadTreePanel({
  components, selected, onSelect, unit, modelVersionId, modelKind, mode,
  canManage, currentUserId, data, toast,
}: CadTreePanelProps) {
  const [query, setQuery] = useState('');
  const [onlyUnnamed, setOnlyUnnamed] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [links, setLinks] = useState<CadComponentLink[]>([]);
  const [linksState, setLinksState] = useState<LinksState>('carregando');
  const [linksError, setLinksError] = useState<string | null>(null);
  const [linkType, setLinkType] = useState<CadLinkType>('tarefa');
  const [linkTargetId, setLinkTargetId] = useState('');
  const [savingLink, setSavingLink] = useState(false);
  const [confirmRemoveLink, setConfirmRemoveLink] = useState<CadComponentLink | null>(null);
  // Associações do modo demo, por versão, só nesta sessão do navegador.
  const localLinksRef = useRef(new Map<string, CadComponentLink[]>());
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());

  const identification = useMemo(
    () => cadIdentificationSummary(
      (components ?? []).map((c) => c.nameStatus ?? 'sem-nome'),
    ),
    [components],
  );
  const withoutSubsystem = useMemo(
    () => (components ?? []).filter((c) => c.groupKey === CAD_UNGROUPED).length,
    [components],
  );
  const visibleComponents = useMemo(
    () => (onlyUnnamed
      ? (components ?? []).filter((c) => c.nameStatus !== 'nomeada')
      : (components ?? [])),
    [components, onlyUnnamed],
  );
  const tree = useMemo(
    () => buildCadTree(visibleComponents),
    [visibleComponents],
  );
  const search = useMemo(() => searchCadTree(tree, query), [tree, query]);
  const searching = query.trim() !== '';
  const effectiveExpanded = expanded;

  const selectedComponent = useMemo(
    () => (selected
      ? (components ?? []).find((c) => c.id === selected.componentId) ?? null
      : null),
    [components, selected],
  );
  const selectedLinks = useMemo(
    () => (selected
      ? links.filter((link) => link.componentKey === selected.componentId)
      : []),
    [links, selected],
  );
  const linkCountByComponent = useMemo(() => {
    const counts = new Map<string, number>();
    for (const link of links) {
      counts.set(link.componentKey, (counts.get(link.componentKey) ?? 0) + 1);
    }
    return counts;
  }, [links]);

  // Trocar de versão: busca/expansão recomeçam (subsistemas abertos,
  // conjuntos fechados — 349 peças não nascem todas expandidas). Espera a
  // árvore da versão existir; recarregar a mesma versão não fecha o que a
  // pessoa abriu.
  const initializedVersionRef = useRef<string | null>(null);
  useEffect(() => {
    if (tree.length === 0 || initializedVersionRef.current === modelVersionId) {
      return;
    }
    initializedVersionRef.current = modelVersionId;
    setQuery('');
    setOnlyUnnamed(false);
    setLinkTargetId('');
    setExpanded(new Set(tree.map((root) => root.id)));
  }, [modelVersionId, tree]);

  // Buscar expande os ramos dos resultados (e recolher continua manual).
  useEffect(() => {
    if (query.trim() !== '') setExpanded(new Set(search.expandIds));
    // Só quando o texto muda; expandir/recolher manual não é desfeito.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // Seleção vinda do clique no 3D: expande até a peça e rola até ela.
  useEffect(() => {
    if (!selected) return;
    const ancestors = cadTreeAncestorIds(tree, selected.componentId);
    if (ancestors.length > 0) {
      setExpanded((prev) => new Set([...prev, ...ancestors]));
    }
    // Rola no próximo quadro, quando a linha já foi renderizada expandida.
    const frame = requestAnimationFrame(() => {
      rowRefs.current.get(selected.componentId)
        ?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [selected, tree]);

  // Associações da versão em prévia.
  useEffect(() => {
    let cancelled = false;
    setLinksError(null);
    if (mode === 'demo') {
      setLinks(localLinksRef.current.get(modelVersionId) ?? []);
      setLinksState('demo-local');
      return undefined;
    }
    if (modelKind === 'demo') {
      setLinks([]);
      setLinksState('sem-modelo-real');
      return undefined;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setLinks([]);
      setLinksState('erro');
      setLinksError('sessão indisponível');
      return undefined;
    }
    setLinksState('carregando');
    void supabase
      .from('cad_component_links')
      .select('id, cad_model_id, component_key, component_name, subsystem_slug, link_type, task_id, purchase_request_id, document_id, inventory_item_id, subsystem_id, created_by, created_at')
      .eq('cad_model_id', modelVersionId)
      .order('created_at', { ascending: true })
      .then(({ data: rows, error }) => {
        if (cancelled) return;
        if (error) {
          setLinks([]);
          if (isMissingCadLinksTable(error.message)) {
            setLinksState('falta-migration');
          } else {
            setLinksState('erro');
            setLinksError(error.message);
          }
          return;
        }
        setLinks(((rows ?? []) as Record<string, unknown>[])
          .map(cadLinkFromRow)
          .filter((link): link is CadComponentLink => link != null));
        setLinksState('ok');
      });
    return () => { cancelled = true; };
  }, [mode, modelKind, modelVersionId]);

  const recordsByType: Record<CadLinkType, { id: string; label: string }[]> = {
    tarefa: data.tasks.map((task) => ({ id: task.id, label: task.title })),
    compra: data.purchase_requests.map((purchase) => ({
      id: purchase.id, label: purchase.title,
    })),
    documento: data.documents.map((document) => ({
      id: document.id, label: document.title,
    })),
    estoque: data.inventory_items.map((item) => ({
      id: item.id, label: item.name,
    })),
    subsistema: data.subsystems.map((subsystem) => ({
      id: subsystem.id, label: subsystem.name,
    })),
  };
  const recordLabel = (link: CadComponentLink): string => (
    recordsByType[link.linkType].find((record) => record.id === link.targetId)
      ?.label
    ?? `Registro não encontrado (${link.targetId.slice(0, 8)}…)`
  );
  const availableTargets = recordsByType[linkType].filter(
    (record) => !selectedLinks.some(
      (link) => link.linkType === linkType && link.targetId === record.id,
    ),
  );

  const addLink = async () => {
    if (!selectedComponent || !linkTargetId || savingLink) return;
    if (!canManage) {
      toast('Sem permissão para associar.', 'erro');
      return;
    }
    const draft: CadComponentLink = {
      id: crypto.randomUUID(),
      cadModelId: modelVersionId,
      componentKey: selectedComponent.id,
      componentName: selectedComponent.name.slice(0, 300),
      subsystemSlug: selectedComponent.groupKey,
      linkType,
      targetId: linkTargetId,
      createdAt: new Date().toISOString(),
    };
    if (mode === 'demo') {
      const next = [...links, draft];
      localLinksRef.current.set(modelVersionId, next);
      setLinks(next);
      setLinkTargetId('');
      toast('Associação criada (sessão demo).');
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !currentUserId) {
      toast('Sessão indisponível para associar.', 'erro');
      return;
    }
    setSavingLink(true);
    const { data: inserted, error } = await supabase
      .from('cad_component_links')
      .insert({
        cad_model_id: modelVersionId,
        component_key: draft.componentKey,
        component_name: draft.componentName,
        subsystem_slug: draft.subsystemSlug,
        link_type: linkType,
        [CAD_LINK_FK[linkType]]: linkTargetId,
        created_by: currentUserId,
      })
      .select()
      .single();
    setSavingLink(false);
    if (error) {
      if (isMissingCadLinksTable(error.message)) setLinksState('falta-migration');
      toast(
        isMissingCadLinksTable(error.message)
          ? 'Não gravou: rode a migration 0021_cad_associacoes.sql e tente de novo.'
          : `Não associou: ${error.message}`,
        'erro',
      );
      return;
    }
    const saved = cadLinkFromRow(inserted as Record<string, unknown>);
    if (saved) setLinks((prev) => [...prev, saved]);
    setLinkTargetId('');
    toast('Associado.');
  };

  const removeLink = async (link: CadComponentLink): Promise<boolean> => {
    if (!canManage) {
      toast('Sem permissão para remover associação.', 'erro');
      return false;
    }
    if (mode === 'demo') {
      const next = links.filter((entry) => entry.id !== link.id);
      localLinksRef.current.set(modelVersionId, next);
      setLinks(next);
      toast('Associação removida (sessão demo).');
      return true;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return false;
    const { data: rows, error } = await supabase
      .from('cad_component_links')
      .delete()
      .eq('id', link.id)
      .select('id');
    if (error) {
      toast(`Não removeu: ${error.message}`, 'erro');
      return false;
    }
    const zeroError = exactlyOneAffected(rows, 'excluir');
    if (zeroError) { toast(zeroError, 'erro'); return false; }
    setLinks((prev) => prev.filter((entry) => entry.id !== link.id));
    toast('Associação removida.');
    return true;
  };

  const toggleExpanded = (nodeId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  const renderNode = (node: CadTreeNode, depth: number): React.ReactNode => {
    const isExpanded = effectiveExpanded.has(node.id);
    const isSelected = node.kind === 'peca'
      && selected?.componentId === node.id;
    const linkCount = node.kind === 'peca'
      ? (linkCountByComponent.get(node.id) ?? 0) : 0;
    return (
      <li key={node.id}>
        <div
          className={`flex items-center gap-1 rounded-lg px-1.5 py-1 ${
            isSelected
              ? 'bg-calango/15 outline outline-1 outline-yellow-700 dark:outline-calango'
              : 'hover:bg-neutral-500/10'
          }`}
          style={{ marginLeft: depth * 16 }}
        >
          {node.kind !== 'peca' ? (
            <button
              type="button"
              className="density-target grid min-w-10 shrink-0 place-items-center rounded"
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? 'Recolher' : 'Expandir'} ${node.label}`}
              onClick={() => toggleExpanded(node.id)}
            >
              {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button>
          ) : (
            <span className="w-10 shrink-0" aria-hidden />
          )}
          {node.kind === 'subsistema' && node.groupKey !== CAD_UNGROUPED ? (
            <SubsystemIcon slug={node.groupKey} size={18} color={node.color} />
          ) : (
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-sm"
              style={{ backgroundColor: node.color }}
            />
          )}
          <button
            type="button"
            ref={node.kind === 'peca'
              ? (element) => {
                if (element) rowRefs.current.set(node.id, element);
                else rowRefs.current.delete(node.id);
              }
              : undefined}
            className={`density-target flex min-w-0 flex-1 items-center break-words text-left text-sm ${
              node.kind === 'subsistema' ? 'font-bold' : ''
            } ${isSelected ? 'font-bold' : ''}`}
            aria-pressed={node.kind === 'peca' ? isSelected : undefined}
            aria-label={node.kind === 'peca' ? node.label : undefined}
            title={node.kind === 'peca' && modelKind === 'demo' ? node.label : undefined}
            onClick={() => {
              if (node.kind === 'peca' && node.component) {
                onSelect(isSelected ? null : {
                  componentId: node.component.id,
                  name: node.component.name,
                  groupKey: node.component.groupKey,
                  assemblyPath: node.component.assemblyPath,
                  dimensions: node.component.dimensions,
                  identity: {
                    name: node.component.name,
                    status: node.component.nameStatus ?? 'sem-nome',
                    unnamed: node.component.nameStatus !== 'nomeada',
                    genericName: node.component.genericName ?? null,
                    nameSource: node.component.nameSource ?? null,
                    materialHint: node.component.materialHint ?? null,
                  },
                  primitiveCount: node.component.primitiveCount ?? 1,
                  instanceCount: node.component.instanceCount,
                });
              } else {
                toggleExpanded(node.id);
              }
            }}
          >
            <span className="min-w-0">
              <span className="block break-words">
                {node.kind === 'peca' && modelKind === 'demo'
                  ? shortDemoName(node.label) : node.label}
              </span>
              {node.kind === 'peca' && node.component?.genericName && (
                <span className="block text-xs font-normal text-neutral-600 dark:text-neutral-400">
                  texto no arquivo: {node.component.genericName}
                </span>
              )}
            </span>
          </button>
          {node.kind === 'peca' && node.component
            && node.component.nameStatus !== 'nomeada' && (
            <Pill tone="yellow">sem nome</Pill>
          )}
          {linkCount > 0 && (
            <Pill tone="yellow">
              {linkCount} associação{linkCount > 1 ? 'ões' : ''}
            </Pill>
          )}
          {node.kind !== 'peca' && (
            <span className="shrink-0 text-xs text-neutral-600 dark:text-neutral-400">
              {node.partCount} peça{node.partCount > 1 ? 's' : ''}
            </span>
          )}
        </div>
        {node.kind !== 'peca' && isExpanded && node.children.length > 0 && (
          <ul>{node.children.map((child) => renderNode(child, depth + 1))}</ul>
        )}
      </li>
    );
  };

  const linksBlockedReason = linksState === 'falta-migration'
    ? 'Associações indisponíveis até a migration 0021. Árvore e busca funcionam.'
    : linksState === 'sem-modelo-real'
      ? 'Associação só em versão real. Demo não grava.'
      : linksState === 'erro'
        ? `Associações indisponíveis (${linksError ?? 'erro desconhecido'}).`
        : null;

  return (
    <SectionBlock
      title="Árvore de montagem e associações"
      subtitle="Subsistema, conjunto e peça. Seleção igual no 3D."
      action={components ? (
        <span className="flex flex-wrap gap-1.5">
          <Pill>
            {components.length} {components.length === 1 ? 'peça' : 'peças'}
          </Pill>
          {identification.withoutName > 0 && (
            <Pill tone="yellow">
              {identification.withoutName} sem nome
            </Pill>
          )}
          {withoutSubsystem > 0 && (
            <Pill>{withoutSubsystem} sem subsistema</Pill>
          )}
        </span>
      ) : undefined}
    >
      {components == null ? (
        <CompactEmpty
          title="Carregando componentes…"
        />
      ) : components.length === 0 ? (
        <CompactEmpty
          title="Sem peças reconhecíveis neste modelo."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <label className="flex min-w-[220px] flex-1 items-center gap-2">
                <Search size={15} className="shrink-0 text-neutral-600 dark:text-neutral-400" />
                <input
                  className={inputCls}
                  type="search"
                  placeholder="Buscar componente…"
                  aria-label="Buscar componente"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              {searching && (
                <button type="button" className={btnGhost}
                  onClick={() => setQuery('')}>
                  <X size={15} /> Limpar busca
                </button>
              )}
              {identification.withoutName > 0 && (
                <button type="button" className={btnGhost}
                  aria-pressed={onlyUnnamed}
                  onClick={() => {
                    setOnlyUnnamed((value) => !value);
                    setExpanded(new Set(tree.map((root) => root.id)));
                  }}>
                  {onlyUnnamed
                    ? 'Mostrar todas'
                    : `Só sem nome (${identification.withoutName})`}
                </button>
              )}
              <button type="button" className={btnGhost}
                onClick={() => setExpanded(new Set(cadTreeExpandableIds(tree)))}>
                Expandir tudo
              </button>
              <button type="button" className={btnGhost}
                onClick={() => setExpanded(new Set(tree.map((root) => root.id)))}>
                Recolher conjuntos
              </button>
            </div>
            {searching && (
              <p className="mb-2 text-sm text-neutral-600 dark:text-neutral-400"
                role="status">
                {search.matchIds.length} {search.matchIds.length === 1 ? 'componente encontrado' : 'componentes encontrados'} para “{query.trim()}”.
              </p>
            )}
            {searching && search.tree.length === 0 ? (
              <CompactEmpty
                title="Nenhum componente nesta busca."
              />
            ) : (
              <ul
                className="max-h-[480px] overflow-y-auto pr-1"
                aria-label="Árvore de montagem"
              >
                {search.tree.map((node) => renderNode(node, 0))}
              </ul>
            )}
          </div>

          <div className="min-w-0 space-y-3">
            {!selectedComponent ? (
              <CompactEmpty
                title="Selecione uma peça."
              />
            ) : (
              <div className="rounded-xl border border-amber-500/70 bg-amber-50 dark:bg-amber-950 p-3">
                <div className="flex items-start gap-2">
                  <span
                    className="mt-1 h-3 w-3 shrink-0 rounded-sm"
                    style={{ backgroundColor: groupColor(selectedComponent) }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 break-words text-sm font-bold"
                      title={selectedComponent.name}>
                      {selectedComponent.name.replace(/\s*\[DEMO\]\s*$/, '')}
                      {selectedComponent.name.includes('[DEMO]')
                        && <Pill tone="yellow">[DEMO]</Pill>}
                    </p>
                    <p className="text-xs text-neutral-600 dark:text-neutral-400">
                      {groupLabel(selectedComponent)}
                      {' › '}
                      {componentAssemblyPath(selectedComponent).join(' › ')}
                    </p>
                  </div>
                  <button type="button" className={btnGhost}
                    aria-label="Limpar seleção"
                    onClick={() => onSelect(null)}>
                    <X size={15} />
                  </button>
                </div>
                <dl className="mt-2 space-y-1 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-neutral-600 dark:text-neutral-400">Subsistema</dt>
                    <dd className="text-right font-semibold">
                      {groupLabel(selectedComponent)}
                    </dd>
                  </div>
                  {selectedComponent.nameStatus !== 'nomeada' && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-neutral-600 dark:text-neutral-400">Nome</dt>
                      <dd className="text-right font-semibold">
                        sem nome no arquivo
                        {selectedComponent.genericName
                          ? ` (texto: ${selectedComponent.genericName})` : ''}
                      </dd>
                    </div>
                  )}
                  {selectedComponent.materialHint && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-neutral-600 dark:text-neutral-400">
                        Pista do material
                      </dt>
                      <dd className="text-right font-semibold">
                        {selectedComponent.materialHint}
                      </dd>
                    </div>
                  )}
                  {(selectedComponent.primitiveCount ?? 1) > 1 && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-neutral-600 dark:text-neutral-400">
                        Primitivas
                      </dt>
                      <dd className="text-right font-semibold">
                        {selectedComponent.primitiveCount} numa peça só
                      </dd>
                    </div>
                  )}
                  {selectedComponent.instanceCount != null && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-neutral-600 dark:text-neutral-400">
                        Instâncias
                      </dt>
                      <dd className="text-right font-semibold">
                        {selectedComponent.instanceCount}
                        {selected?.instanceIndex != null
                          ? `, clicada a ${selected.instanceIndex}` : ''}
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <dt className="text-neutral-600 dark:text-neutral-400">
                      Dimensões aprox.
                    </dt>
                    <dd className="text-right font-semibold">
                      {selectedComponent.dimensions
                        ? `${formatCadMeasure(selectedComponent.dimensions.width, unit)} × `
                          + `${formatCadMeasure(selectedComponent.dimensions.height, unit)} × `
                          + formatCadMeasure(selectedComponent.dimensions.length, unit)
                        : '–'}
                    </dd>
                  </div>
                </dl>
                {unit === 'desconhecida' && selectedComponent.dimensions && (
                  <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                    Unidade desconhecida: coordenadas do arquivo, não medida
                    física confiável.
                  </p>
                )}
              </div>
            )}

            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold">
                <Link2 size={15} /> Associações
                {linksState === 'demo-local' && (
                  <Pill tone="yellow">só nesta sessão demo</Pill>
                )}
              </h3>
              {linksBlockedReason ? (
                <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
                  {linksBlockedReason}
                </p>
              ) : !selectedComponent ? (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Selecione um componente.
                  {links.length > 0
                    && ` ${links.length} ${links.length === 1 ? 'associação' : 'associações'} nesta versão.`}
                </p>
              ) : (
                <>
                  {selectedLinks.length === 0 ? (
                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                      Sem associações.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {selectedLinks.map((link) => (
                        <li key={link.id}
                          className="flex items-center gap-2 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-sm dark:border-carbon-700">
                          <Pill>
                            {CAD_LINK_TYPES.find((entry) => entry.type === link.linkType)?.label}
                          </Pill>
                          <span className="min-w-0 flex-1 break-words">
                            {recordLabel(link)}
                          </span>
                          {canManage && (
                            <button type="button" className={btnGhost}
                              aria-label={`Remover associação com ${recordLabel(link)}`}
                              title="Remover associação"
                              onClick={() => setConfirmRemoveLink(link)}>
                              <Trash2 size={15} />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {selectedComponent.nameStatus !== 'nomeada' && (
                    <p className="mt-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-200">
                      Peça sem nome pode ser associada, mas nomear no CAD e
                      reenviar muda a chave: a associação antiga fica na
                      versão anterior, sem reapontar sozinha.
                    </p>
                  )}
                  {canManage ? (
                    <div className="mt-3 space-y-2">
                      <div className="grid grid-cols-[130px_minmax(0,1fr)] gap-2">
                        <select
                          className={inputCls}
                          aria-label="Tipo de registro"
                          value={linkType}
                          onChange={(event) => {
                            setLinkType(event.target.value as CadLinkType);
                            setLinkTargetId('');
                          }}
                        >
                          {CAD_LINK_TYPES.map(({ type, label }) => (
                            <option key={type} value={type}>{label}</option>
                          ))}
                        </select>
                        <select
                          className={inputCls}
                          aria-label="Registro"
                          value={linkTargetId}
                          onChange={(event) => setLinkTargetId(event.target.value)}
                        >
                          <option value="">
                            {availableTargets.length === 0
                              ? 'Nenhum registro disponível'
                              : 'Escolher registro…'}
                          </option>
                          {availableTargets.map((record) => (
                            <option key={record.id} value={record.id}>
                              {record.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="button"
                        className={btnPrimary}
                        disabled={!linkTargetId || savingLink
                          || linksState === 'carregando'}
                        onClick={() => void addLink()}
                      >
                        <Link2 size={15} />
                        {savingLink ? 'Associando…' : 'Associar'}
                      </button>
                      {availableTargets.length === 0 && (
                        <p className="text-xs text-neutral-600 dark:text-neutral-400">
                          Sem registro deste tipo disponível.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                      Sem permissão para associar. Lista em leitura.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
      <ConfirmDeleteModal
        open={confirmRemoveLink !== null}
        title="Remover associação?"
        body={confirmRemoveLink ? (
          <p>
            Remove a associação do componente{' '}
            <strong>{confirmRemoveLink.componentName}</strong> com{' '}
            <strong>{recordLabel(confirmRemoveLink)}</strong>. Só o
            vínculo apaga: o modelo CAD e o registro associado ficam
            como estão. Não há desfazer.
          </p>
        ) : null}
        confirmLabel="Remover associação"
        onClose={() => setConfirmRemoveLink(null)}
        onConfirm={async () => (confirmRemoveLink
          ? removeLink(confirmRemoveLink) : false)}
      />
    </SectionBlock>
  );
}
