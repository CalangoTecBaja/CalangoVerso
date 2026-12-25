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
  CAD_UNGROUPED_LABEL, formatCadMeasure, type CadUnit,
} from '@/lib/cad';
import {
  buildCadTree, cadLinkFromRow, cadTreeAncestorIds, cadTreeExpandableIds,
  componentAssemblyPath, isMissingCadLinksTable, searchCadTree,
  CAD_LINK_FK, CAD_LINK_TYPES,
  type CadComponent, type CadComponentLink, type CadLinkType, type CadTreeNode,
} from '@/lib/cad-tree';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { HubData } from '@/lib/types';
import { btnGhost, btnPrimary, inputCls } from '../ui';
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
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [links, setLinks] = useState<CadComponentLink[]>([]);
  const [linksState, setLinksState] = useState<LinksState>('carregando');
  const [linksError, setLinksError] = useState<string | null>(null);
  const [linkType, setLinkType] = useState<CadLinkType>('tarefa');
  const [linkTargetId, setLinkTargetId] = useState('');
  const [savingLink, setSavingLink] = useState(false);
  // Associações do modo demo, por versão, só nesta sessão do navegador.
  const localLinksRef = useRef(new Map<string, CadComponentLink[]>());
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());

  const tree = useMemo(
    () => buildCadTree(components ?? []),
    [components],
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
      setLinksError('Sessão Supabase indisponível para ler as associações.');
      return undefined;
    }
    setLinksState('carregando');
    void supabase
      .from('cad_component_links')
      .select('*')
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
    ?? `Registro não encontrado na lista atual (${link.targetId.slice(0, 8)}…)`
  );
  const availableTargets = recordsByType[linkType].filter(
    (record) => !selectedLinks.some(
      (link) => link.linkType === linkType && link.targetId === record.id,
    ),
  );

  const addLink = async () => {
    if (!selectedComponent || !linkTargetId || savingLink) return;
    if (!canManage) {
      toast('Associar componente exige a permissão de gerenciar engenharia.', 'erro');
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
      toast('Associação criada só nesta sessão demo (sem Supabase não persiste).');
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !currentUserId) {
      toast('Sessão Supabase indisponível para associar.', 'erro');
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
          ? 'A associação não gravou: rode a migration '
            + '0021_cad_associacoes.sql no Supabase e tente de novo.'
          : `Não foi possível associar: ${error.message}`,
        'erro',
      );
      return;
    }
    const saved = cadLinkFromRow(inserted as Record<string, unknown>);
    if (saved) setLinks((prev) => [...prev, saved]);
    setLinkTargetId('');
    toast('Componente associado ao registro.');
  };

  const removeLink = async (link: CadComponentLink) => {
    if (!canManage) {
      toast('Remover associação exige a permissão de gerenciar engenharia.', 'erro');
      return;
    }
    if (mode === 'demo') {
      const next = links.filter((entry) => entry.id !== link.id);
      localLinksRef.current.set(modelVersionId, next);
      setLinks(next);
      toast('Associação removida (sessão demo).');
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { error } = await supabase
      .from('cad_component_links')
      .delete()
      .eq('id', link.id);
    if (error) {
      toast(`Não foi possível remover a associação: ${error.message}`, 'erro');
      return;
    }
    setLinks((prev) => prev.filter((entry) => entry.id !== link.id));
    toast('Associação removida.');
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
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-sm"
            style={{ backgroundColor: node.color }}
          />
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
            onClick={() => {
              if (node.kind === 'peca' && node.component) {
                onSelect(isSelected ? null : {
                  componentId: node.component.id,
                  name: node.component.name,
                  groupKey: node.component.groupKey,
                  assemblyPath: node.component.assemblyPath,
                  dimensions: node.component.dimensions,
                });
              } else {
                toggleExpanded(node.id);
              }
            }}
          >
            {node.label}
          </button>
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
    ? 'Associações indisponíveis: rode a migration 0021_cad_associacoes.sql '
      + 'no Supabase (depois da 0020, na ordem do README). Árvore, busca e '
      + 'modos visuais funcionam sem ela; nada é gravado até lá.'
    : linksState === 'sem-modelo-real'
      ? 'Associações pertencem a uma versão real do modelo: envie o arquivo '
        + 'do carro para associar componentes a tarefas, compras, documentos, '
        + 'estoque e subsistemas. O demo procedural não grava associação.'
      : linksState === 'erro'
        ? `Não foi possível ler as associações (${linksError ?? 'erro desconhecido'}).`
        : null;

  return (
    <SectionBlock
      title="Árvore de montagem e associações"
      subtitle="Subsistema › conjunto › peça do modelo carregado. Selecione na árvore ou clique na peça no 3D: a seleção é a mesma."
      action={components
        ? <Pill>{components.length} componentes</Pill>
        : undefined}
    >
      {components == null ? (
        <CompactEmpty
          title="Carregando o inventário de componentes…"
          hint="A árvore aparece quando o visualizador termina de ler o modelo."
        />
      ) : components.length === 0 ? (
        <CompactEmpty
          title="Nenhum componente na cena"
          hint="O modelo carregado não trouxe peças reconhecíveis para montar a árvore."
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
                  placeholder="Buscar componente, conjunto ou subsistema…"
                  aria-label="Buscar componente na árvore de montagem"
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
                {search.matchIds.length} componente
                {search.matchIds.length === 1 ? '' : 's'} encontrado
                {search.matchIds.length === 1 ? '' : 's'} para “{query.trim()}”.
              </p>
            )}
            {searching && search.tree.length === 0 ? (
              <CompactEmpty
                title="Nenhum componente casa com a busca"
                hint="Confira o nome da peça no arquivo CAD ou limpe a busca para ver a árvore inteira."
              />
            ) : (
              <ul
                className="max-h-[480px] overflow-y-auto pr-1"
                aria-label="Árvore de montagem do modelo"
              >
                {search.tree.map((node) => renderNode(node, 0))}
              </ul>
            )}
          </div>

          <div className="min-w-0 space-y-3">
            {!selectedComponent ? (
              <CompactEmpty
                title="Nenhum componente selecionado"
                hint="Clique numa peça da árvore ou direto no modelo 3D para ver nome, subsistema, dimensões e associações."
              />
            ) : (
              <div className="rounded-xl border border-calango/50 bg-calango/10 p-3">
                <div className="flex items-start gap-2">
                  <span
                    className="mt-1 h-3 w-3 shrink-0 rounded-sm"
                    style={{ backgroundColor: groupColor(selectedComponent) }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-bold">
                      {selectedComponent.name}
                    </p>
                    <p className="text-xs text-neutral-600 dark:text-neutral-400">
                      {groupLabel(selectedComponent)}
                      {' › '}
                      {componentAssemblyPath(selectedComponent).join(' › ')}
                    </p>
                  </div>
                  <button type="button" className={btnGhost}
                    aria-label="Limpar seleção do componente"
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
                  <div className="flex justify-between gap-3">
                    <dt className="text-neutral-600 dark:text-neutral-400">
                      Dimensões (caixa da peça, aprox.)
                    </dt>
                    <dd className="text-right font-semibold">
                      {selectedComponent.dimensions
                        ? `${formatCadMeasure(selectedComponent.dimensions.width, unit)} × `
                          + `${formatCadMeasure(selectedComponent.dimensions.height, unit)} × `
                          + formatCadMeasure(selectedComponent.dimensions.length, unit)
                        : '—'}
                    </dd>
                  </div>
                </dl>
                {unit === 'desconhecida' && selectedComponent.dimensions && (
                  <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                    Unidade desconhecida: são coordenadas do arquivo, não
                    dimensão física confiável. Declare a unidade da versão
                    para ler em mm/cm/m.
                  </p>
                )}
              </div>
            )}

            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold">
                <Link2 size={15} /> Associações do componente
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
                  Selecione um componente para ver e criar associações com
                  tarefa, compra, documento, item de estoque ou subsistema.
                  {links.length > 0
                    && ` Esta versão já tem ${links.length} associação(ões) no total.`}
                </p>
              ) : (
                <>
                  {selectedLinks.length === 0 ? (
                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                      Nenhuma associação ainda para este componente.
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
                              onClick={() => void removeLink(link)}>
                              <Trash2 size={15} />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {canManage ? (
                    <div className="mt-3 space-y-2">
                      <div className="grid grid-cols-[130px_minmax(0,1fr)] gap-2">
                        <select
                          className={inputCls}
                          aria-label="Tipo de registro associado"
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
                          aria-label="Registro para associar ao componente"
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
                        {savingLink ? 'Associando…' : 'Associar ao componente'}
                      </button>
                      {availableTargets.length === 0 && (
                        <p className="text-xs text-neutral-600 dark:text-neutral-400">
                          Não há registro deste tipo disponível para associar
                          (ou todos já estão associados a este componente).
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                      Criar/remover associação exige a permissão de gerenciar
                      engenharia; a lista acima é só leitura para você.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </SectionBlock>
  );
}
