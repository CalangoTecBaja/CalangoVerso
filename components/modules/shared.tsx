'use client';

import { Lock, Network, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  civilDateOf, civilDateTimeToIso, fmtDate, fmtDateTime,
  fmtMoneyInput, parseMoneyInput,
} from '@/lib/format';
import { mapDoorAllowedFor, mapHref } from '@/lib/graph';
import { normalizeText } from '@/lib/projects';
import { recordDisplayName } from '@/lib/escritas-seguras';
import { canHierarquia as can } from '@/lib/hierarquia';
import { validateNewSeason } from '@/lib/seasons';
import { SeasonYearSelect } from '../season-year-select';
import { SubsystemIcon } from '../subsystem-icon';
import { colorForSubsystemId } from '@/lib/schedule';
import { useHub } from '@/lib/store';
import type { Collection, GraphEntityType } from '@/lib/types';
import { btnGhost, btnPrimary, cardCls, chipCls, ConfirmDeleteModal, EmptyState, Field, inputCls, labelCls, Modal } from '../ui';
import { ScopeNotice } from './escopo';
import type { ScopeArea } from '@/lib/escopo';

export function useNames() {
  const { data } = useHub();
  return useMemo(() => ({
    member: (id?: string | null) =>
      data.members.find((m) => m.id === id)?.full_name ?? 'Não informado',
    subsystem: (id?: string | null) =>
      data.subsystems.find((s) => s.id === id)?.name ?? 'Não informado',
    prototype: (id?: string | null) =>
      data.prototypes.find((p) => p.id === id)?.name ?? 'Não informado',
    project: (id?: string | null) =>
      data.projects.find((p) => p.id === id)?.name ?? 'Não informado',
    subsystemColor: (id?: string | null) => colorForSubsystemId(data.subsystems, id),
    subsystemSlug: (id?: string | null) =>
      data.subsystems.find((s) => s.id === id)?.slug ?? null,
  }), [data]);
}

// ---------------------------------------------------------------------------
// Padrão visual das abas (reorganização pós-dashboard, 2026-12-24): o mesmo
// desenho do Dashboard do Início (inicio-dashboard.tsx) para todas as abas —
// faixa de indicadores compactos clicáveis derivados de registros reais,
// blocos/seções com título display + ação à direita e estado vazio compacto
// em linha (nunca cartão gigante). Componentes compartilhados para a
// consistência não depender de cada aba reinventar o seu.
// ---------------------------------------------------------------------------

export interface IndicatorItem {
  label: string;
  value: ReactNode;
  hint?: string;
  /** Destino ao clicar (registro de origem). Sem href/onClick = só leitura. */
  href?: string;
  onClick?: () => void;
  tone?: 'neutral' | 'red' | 'yellow' | 'green';
  /**
   * Filtro atualmente aplicado por este cartão (opcional). Com active, o
   * cartão ganha destaque visual e aria-pressed (botão) ou aria-current
   * (link), dispensando chips de filtro duplicados na aba. Sem active,
   * comportamento anterior intacto.
   */
  active?: boolean;
}

/** Teto da faixa (C3, revisão de cabeçalhos): no máximo 4 cartões. */
const MAX_INDICATORS = 4;

/**
 * Zero de verdade no valor exibido: número 0 ou texto que é só zero
 * ("0", "0%", "R$ 0,00"). Valor composto ("0 de 12", "12/40") não é
 * zero neutro automático: quem chama decide o tom dele.
 */
function isZeroValue(value: ReactNode): boolean {
  if (typeof value === 'number') return value === 0;
  if (typeof value !== 'string') return false;
  const plain = value.trim().replace(/^R\$\s?/, '').replace(/%$/, '').trim();
  return /^-?0(?:[.,]0+)?$/.test(plain);
}

/**
 * Hint que declara fila limpa ou conquista ("sem pendências", "nenhuma
 * atrasada", "em dia"): só ele autoriza verde com valor zero.
 */
function hintDeclaresCleanQueue(hint?: string): boolean {
  return !!hint && /sem pend|nenhum|fila limpa|em dia|tudo certo|tudo em ordem/i.test(hint);
}

/**
 * Rótulo da faixa que traz número ou regra de acesso merece texto
 * visível; rótulo que só nomeia a aba ("Estoque em números") vira só
 * nome acessível da região, sem mais uma camada repetindo a aba.
 */
function labelCarriesRule(label?: string): boolean {
  return !!label && (/\d/.test(label)
    || /\b(só|apenas|completo|restrito|restrita|permiss|regra|limite|nunca)\b/i.test(label));
}

/**
 * Faixa de indicadores compactos no topo da aba (padrão do dashboard).
 * Convenção de texto (ondas T1/T2): hint só com critério ou número novo,
 * sem instrução de clique e sem repetir o label; o nome acessível do
 * cartão já diz label, valor e hint.
 *
 * C3 (revisão de cabeçalhos):
 * - Teto de 4 cartões. Se quem chama passar mais, o corte prioriza
 *   item ativo, depois clicável (href/onClick, fila com destino),
 *   por último contagem estática; a ordem de exibição continua a de
 *   quem chama. O excedente não vira texto interno vazado na tela
 *   (auditoria de 2026-12-28): ele abre por botão nomeado com os
 *   números que faltam, e quem chama continua devendo enxugar.
 * - Celular compacto: grade de 2 colunas (no máximo 2 linhas), valor
 *   text-2xl, padding menor (globals.css) e hint integral, também
 *   quando a largura é pequena.
 * - Zero neutro: valor 0 nunca é verde. Verde é conquista ou fila
 *   limpa com valor maior que zero, ou zero cujo hint declara a fila
 *   limpa. Contagem zerada comum fica neutra, sem anunciar vazio.
 */
export function IndicatorStrip({ items, label }: {
  items: IndicatorItem[]; label?: string;
}) {
  const labelId = useId();
  const [showAll, setShowAll] = useState(false);
  if (!items.length) return null;
  const toneCls = {
    neutral: 'text-neutral-900 dark:text-neutral-50',
    red: 'text-red-600 dark:text-red-400',
    yellow: 'text-yellow-700 dark:text-calango',
    green: 'text-emerald-700 dark:text-emerald-300',
  } as const;
  const rank = (item: IndicatorItem) =>
    item.active ? 0 : item.href || item.onClick ? 1 : 2;
  const ranked = items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index);
  const visible = (showAll ? ranked : ranked.slice(0, MAX_INDICATORS))
    .sort((a, b) => a.index - b.index)
    .map(({ item }) => item);
  const hidden = ranked.slice(MAX_INDICATORS).map(({ item }) => item);
  const overflow = showAll ? 0 : hidden.length;
  const cols = visible.length <= 2
    ? 'grid-cols-2'
    : visible.length === 3
      ? 'grid-cols-2 sm:grid-cols-3'
      : 'grid-cols-2 lg:grid-cols-4';
  const showLabel = labelCarriesRule(label);
  return (
    <section
      aria-label={showLabel ? undefined : label ?? 'Indicadores'}
      aria-labelledby={showLabel ? labelId : undefined}
      className="mb-4"
    >
      {showLabel && (
        <p id={labelId} className="mb-2 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
          {label}
        </p>
      )}
      <div className={`grid gap-2 ${cols}`}>
        {visible.map((item) => {
          // Zero neutro (C3): verde com valor 0 só quando o hint
          // declara fila limpa; nos demais casos vira neutro aqui,
          // mesmo se quem chama pedir green.
          const tone = item.tone === 'green' && isZeroValue(item.value)
            && !hintDeclaresCleanQueue(item.hint)
            ? 'neutral' : item.tone ?? 'neutral';
          const inner = (
            <>
              <span className="block break-words text-[11px] font-bold uppercase leading-snug tracking-widest text-neutral-600 dark:text-neutral-400">
                {item.label}
              </span>
              <span className={`mt-0.5 block break-words font-display text-2xl font-bold leading-none sm:text-3xl ${toneCls[tone]}`}>
                {item.value}
              </span>
              {item.hint && (
                <span className="mt-1 block break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                  {item.hint}
                </span>
              )}
            </>
          );
          const cls = `density-indicator block min-h-10 min-w-0 rounded-lg border px-2.5 text-left shadow-sm dark:shadow-none sm:px-3 ${
            item.active
              ? 'border-neutral-900 bg-neutral-900/5 ring-1 ring-neutral-900 dark:border-neutral-100 dark:bg-neutral-100/10 dark:ring-neutral-100'
              : 'border-neutral-200 bg-white dark:border-carbon-700 dark:bg-carbon-850'
          }`;
          const interactive = 'transition hover:border-calango-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:hover:border-calango dark:focus-visible:ring-calango/50';
          const aria = `${item.label}: ${typeof item.value === 'string' || typeof item.value === 'number' ? item.value : ''}${item.hint ? `. ${item.hint}` : ''}`;
          if (item.href) {
            return (
              <Link key={item.label} href={item.href} aria-label={aria} aria-current={item.active ? 'true' : undefined} className={`${cls} ${interactive}`}>
                {inner}
              </Link>
            );
          }
          if (item.onClick) {
            return (
              <button key={item.label} type="button" onClick={item.onClick} aria-label={aria} aria-pressed={item.active} className={`${cls} ${interactive}`}>
                {inner}
              </button>
            );
          }
          return <div key={item.label} className={cls}>{inner}</div>;
        })}
      </div>
      {hidden.length > 0 && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll((value) => !value)}
          className="density-target mt-2 inline-flex min-h-10 max-w-full items-center gap-1.5 rounded-lg border border-neutral-200 px-3 text-left text-xs font-semibold text-neutral-700 hover:border-calango-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:border-carbon-700 dark:text-neutral-300 dark:hover:border-calango"
        >
          <span aria-hidden className="text-sm leading-none">{showAll ? '−' : '+'}</span>
          {showAll
            ? 'Mostrar menos números'
            : `Ver mais ${overflow} ${overflow === 1 ? 'número' : 'números'}`}
          {!showAll && <span className="sr-only">: {hidden.map((item) => item.label).join(', ')}</span>}
        </button>
      )}
    </section>
  );
}

/**
 * Bloco/seção padrão: cartão com título, subtítulo e ação à direita.
 * C3/C4: o h2 fica um degrau abaixo do h1 da página (text-lg, nunca
 * competindo com ele) e nomeia a região via aria-labelledby, sem
 * aria-label duplicando o próprio título. Subtítulo só existe quando
 * quem chama passa um com regra ou número novo.
 */
export function SectionBlock({
  title, subtitle, action, children, className = '', id,
}: {
  title: string; subtitle?: string; action?: ReactNode;
  children: ReactNode; className?: string; id?: string;
}) {
  const titleId = useId();
  return (
    <section id={id} aria-labelledby={titleId} className={`${cardCls} density-card min-w-0 ${className}`}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={titleId} className="font-title text-lg leading-tight text-neutral-900 dark:text-neutral-50">
            {title}
          </h2>
          {subtitle && (
            <p className="mt-0.5 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">{subtitle}</p>
          )}
        </div>
        {action && <div className="flex min-w-0 flex-wrap items-center gap-2">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** Estado vazio compacto em linha, com ação opcional (sem cartão gigante). */
export function CompactEmpty({ title, hint, action }: {
  title: string; hint?: string; action?: ReactNode;
}) {
  return (
    <div className="density-indicator flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed border-neutral-300 px-3 dark:border-carbon-700">
      <div className="min-w-0 flex-1 basis-56">
        <p className="break-words text-sm font-semibold text-neutral-800 dark:text-neutral-100">{title}</p>
        {hint && <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

/**
 * Barra de filtros padrão: busca à esquerda, filtros no meio, contagem e
 * ação primária à direita, mesma ordem em todas as abas.
 * C3/C4: no celular a busca ocupa a largura toda na primeira linha e
 * todo alvo da barra (busca, chips, selects, ação) tem no mínimo 40px
 * de altura, imposto também em globals.css (.filter-bar) para chip de
 * módulo não nascer pequeno.
 */
export function FilterBar({
  query, onQuery, placeholder = 'Buscar…', searchLabel = 'Buscar registros',
  count, children, action,
}: {
  query?: string; onQuery?: (value: string) => void;
  placeholder?: string; searchLabel?: string;
  count?: ReactNode; children?: ReactNode; action?: ReactNode;
}) {
  return (
    <div className="filter-bar mb-4 flex flex-wrap items-center gap-2">
      {onQuery && (
        <div className="relative w-full min-w-0 basis-full sm:w-auto sm:min-w-52 sm:flex-1 sm:basis-auto sm:max-w-xs">
          <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-600 dark:text-neutral-400" />
          <input
            value={query ?? ''}
            onChange={(e) => onQuery(e.target.value)}
            placeholder={placeholder}
            aria-label={searchLabel}
            className={`${inputCls} min-h-10 w-full pl-9`}
          />
        </div>
      )}
      {children}
      {count !== undefined && (
        <span className="text-sm text-neutral-600 dark:text-neutral-400" aria-live="polite">{count}</span>
      )}
      {action && <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

export type Rec = Record<string, unknown> & { id: string };

export interface CrudField {
  key: string;
  label: string;
  /** botoes: opções visíveis em botões (poucas opções, sem abrir
   *  lista). moeda: prefixo R$, teclado decimal e vírgula aceita,
   *  gravando número como sempre. */
  type?: 'text' | 'number' | 'date' | 'textarea' | 'select' | 'season'
    | 'botoes' | 'moeda';
  options?: { value: string; label: string }[];
  required?: boolean;
  step?: string;
  /** Grade do formulário largo: metade divide a linha com o campo
   *  vizinho no desktop; sem declarar, linha inteira como sempre. */
  span?: 'metade' | 'inteira';
  /** Rótulo da opção vazia do select (ex.: equipe toda). Sem
   *  declarar, "Selecione…" como sempre. */
  emptyLabel?: string;
  /** Valor atual fora das opções continua selecionável ao editar
   *  (categoria antiga), sem voltar a ser oferecido em registro novo. */
  keepCurrentOption?: boolean;
}

export interface CrudColumn {
  key: string;
  label: string;
  render?: (row: Rec) => ReactNode;
  /** Largura declarada da coluna (ex.: '9rem'). Declarar em alguma
   *  coluna liga a grade fixa da tabela; sem declarar, o mínimo
   *  genérico de sempre. */
  width?: string;
  align?: 'left' | 'right' | 'center';
  /** Valor, data e pill nunca quebram no meio. */
  nowrap?: boolean;
  /** normal: quebra só entre palavras. Sem declarar, quebra em
   *  qualquer ponto como sempre. */
  wrap?: 'normal';
  /** false tira o rótulo repetido do cartão do celular, quando a
   *  célula já se explica (valor, pill de situação). */
  mobileLabel?: boolean;
  /** Área da grade do cartão do celular (globals.css), para a aba
   *  que declara tableClassName próprio. */
  mobileArea?: string;
}

/** Grupo de registros dentro do SimpleCrud (ex.: competições futuras e
 *  passadas): uma busca e um CRUD só, seções separadas na tela. */
export interface CrudGroup {
  key: string;
  title: string;
  subtitle?: string;
  rows: Rec[];
  /** destaque: cartões maiores; discreto: tabela com texto mais leve. */
  variant?: 'destaque' | 'padrao' | 'discreto';
  emptyTitle: string;
  emptyHint?: string;
}

/**
 * C2: botão primário da aba no cabeçalho, abrindo o formulário do
 * SimpleCrud correspondente (mesma coleção e mesmo rótulo). Quem
 * chama só renderiza com a permissão de gerenciar; o SimpleCrud
 * confere canManage de novo ao receber o evento.
 */
export function CrudNewButton({ collection, newLabel }: {
  collection: Collection; newLabel: string;
}) {
  return (
    <button type="button" className={btnPrimary}
      onClick={() => window.dispatchEvent(new CustomEvent('calango:crud-new', {
        detail: { collection, newLabel },
      }))}>
      <Plus size={16} aria-hidden /> {newLabel}
    </button>
  );
}

/** CRUD simples e real (demo: localStorage; Supabase: tabela) para os módulos
 *  parciais: listar, buscar, criar, editar e excluir com confirmação. */
export function SimpleCrud({
  collection, rows, columns, fields, canManage, newLabel, emptyTitle, emptyHint,
  searchKeys, defaults, extraActions, detailActions, groups, rowLocked, transformPayload,
  viewMode = 'tabela', renderCard, hideSearch = false, newInHeader = false,
  toolbar, searchText, searchPlaceholder, searchLabel,
  modalWide = false, scopeNoticeCompact = false,
  tableClassName, actionsWidth,
}: {
  collection: Collection;
  rows: Rec[];
  columns: CrudColumn[];
  fields: CrudField[];
  canManage: boolean;
  newLabel: string;
  emptyTitle: string;
  emptyHint?: string;
  searchKeys: string[];
  defaults?: Record<string, unknown>;
  /** Ações extras da linha. A variante diz onde elas serão
   *  desenhadas: cartão próprio pode já trazer a ação primária e
   *  usa a variante para não ganhar a mesma porta de novo vinda
   *  daqui (card do protótipo, 2026-12-27). */
  extraActions?: (row: Rec, variant: 'tabela' | 'cartao') => ReactNode;
  /** Ações só do detalhe do registro (MP2): fora da linha, dentro do
   *  modal de leitura que o botão Detalhes abre. Quem passa isto ganha
   *  o botão; as demais abas não mudam. */
  detailActions?: (row: Rec) => ReactNode;
  /** Quando presente, lista em seções (busca filtra todas). */
  groups?: CrudGroup[];
  /** Linha travada para edição e exclusão genéricas (ex.: lançamento
   *  ligado a compra, 0030): retorna o motivo exibido no lugar dos
   *  botões, ou null quando a linha é editável normalmente. */
  rowLocked?: (row: Rec) => string | null;
  /** Ajuste final do payload antes de gravar (ex.: ferramenta fora
   *  de uso limpa responsible_id com null explícito, 0030). */
  transformPayload?: (
    payload: Record<string, unknown>, editing: Rec | 'new',
  ) => Record<string, unknown>;
  /** Lista principal em cartões ou tabela densa (R3, Protótipos). */
  viewMode?: 'tabela' | 'cartoes';
  /** Cartão próprio da aba; ações de editar e excluir continuam do CRUD. */
  renderCard?: (row: Rec, actions: ReactNode) => ReactNode;
  /** A aba já filtra fora; sem segunda caixa de busca. */
  hideSearch?: boolean;
  /** C2: ação primária mora no cabeçalho da aba (CrudNewButton);
   *  aqui some o botão do FilterBar para não duplicar. */
  newInHeader?: boolean;
  /** Chips/filtros da aba na mesma linha da busca e da contagem,
   *  sem segunda linha de filtro acima da lista. */
  toolbar?: ReactNode;
  /** Texto extra da busca além das searchKeys (nome resolvido de
   *  vínculo, rótulo de situação), sem acento e sem caixa. */
  searchText?: (row: Rec) => string;
  searchPlaceholder?: string;
  searchLabel?: string;
  /** Modal largo do formulário em duas colunas (campos com span). */
  modalWide?: boolean;
  /** Aviso de escopo em uma linha curta dentro do formulário. */
  scopeNoticeCompact?: boolean;
  /** Classe própria da tabela, para o cartão do celular da aba. */
  tableClassName?: string;
  /** Largura declarada da coluna de ações, na grade fixa. */
  actionsWidth?: string;
}) {
  const { addRecord, updateRecord, removeRecord, toast } = useHub();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Rec | 'new' | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState<Rec | null>(null);
  const [detail, setDetail] = useState<Rec | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const matches = (r: Rec, q: string) =>
    !q || searchKeys.some((k) => normalizeText(String(r[k] ?? '')).includes(q))
    || (searchText ? normalizeText(searchText(r)).includes(q) : false);
  const filtered = useMemo(() => {
    const q = normalizeText(query);
    return rows.filter((r) => matches(r, q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, query, searchKeys, searchText]);
  const filteredGroups = useMemo(() => {
    if (!groups) return null;
    const q = normalizeText(query);
    return groups.map((g) => ({ ...g, rows: g.rows.filter((r) => matches(r, q)) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, query, searchKeys, searchText]);
  const filteredTotal = filteredGroups
    ? filteredGroups.reduce((sum, g) => sum + g.rows.length, 0)
    : filtered.length;

  const total = groups ? groups.reduce((sum, g) => sum + g.rows.length, 0) : rows.length;
  const searching = Boolean(normalizeText(query));
  const closeForm = () => { if (!savingRef.current) setEditing(null); };

  const openForm = (row: Rec | 'new') => {
    if (!canManage || savingRef.current) return;
    const initial: Record<string, string> = {};
    for (const f of fields) {
      const v = row === 'new' ? defaults?.[f.key] : row[f.key];
      initial[f.key] = v === undefined || v === null
        ? ''
        : f.type === 'date'
          ? civilDateOf(String(v)) ?? ''
          : f.type === 'moeda' && Number.isFinite(Number(v))
            ? fmtMoneyInput(Number(v))
            : String(v);
    }
    setForm(initial);
    setEditing(row);
  };

  // C2: o botão primário do cabeçalho (CrudNewButton) abre este
  // formulário pelo evento nomeado da coleção e do rótulo. Sem
  // canManage, o evento é ignorado: permissão continua daqui.
  const openFormRef = useRef(openForm);
  openFormRef.current = openForm;
  useEffect(() => {
    if (!newInHeader) return;
    const onNew = (event: Event) => {
      const detail = (event as CustomEvent<{ collection: string; newLabel: string }>).detail;
      if (canManage && detail?.collection === collection
        && detail?.newLabel === newLabel) openFormRef.current('new');
    };
    window.addEventListener('calango:crud-new', onNew);
    return () => window.removeEventListener('calango:crud-new', onNew);
  }, [newInHeader, canManage, collection, newLabel]);

  const submit = async () => {
    if (editing === null || !canManage || savingRef.current) return;
    const payload: Record<string, unknown> = { ...(editing === 'new' ? defaults : {}) };
    for (const f of fields) {
      const raw = form[f.key]?.trim() ?? '';
      if (f.required && !raw) { toast(`Preencha: ${f.label}`, 'erro'); return; }
      if (f.type === 'number') {
        if (raw !== '' && !Number.isFinite(Number(raw))) {
          toast(`Informe um número válido: ${f.label}`, 'erro'); return;
        }
        payload[f.key] = raw === '' ? undefined : Number(raw);
      } else if (f.type === 'moeda') {
        // Vírgula decimal e milhar com ponto viram o mesmo número
        // gravado de sempre; texto inválido não vira zero.
        const parsed = raw === '' ? null : parseMoneyInput(raw);
        if (raw !== '' && parsed === null) {
          toast(`Informe um valor válido: ${f.label}`, 'erro'); return;
        }
        payload[f.key] = parsed === null ? undefined : parsed;
      }
      // Select/data vazios viram null EXPLÍCITO: é o que limpa vínculo
      // (ex.: projeto do documento) no update; undefined não limparia.
      else if (f.type === 'date') payload[f.key] = raw === '' ? null : civilDateTimeToIso(raw, '12:00');
      else if (f.type === 'select' || f.type === 'season' || f.type === 'botoes') payload[f.key] = raw === '' ? null : raw;
      else payload[f.key] = raw === '' ? undefined : raw;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const finalPayload = transformPayload ? transformPayload(payload, editing) : payload;
      const ok = editing === 'new'
        ? await addRecord(collection, finalPayload as never)
        : await updateRecord(collection, editing.id, finalPayload as never);
      if (ok) {
        toast(editing === 'new' ? 'Registro criado.' : 'Registro atualizado.');
        setEditing(null);
      }
    } catch {
      toast('Não foi possível confirmar o salvamento. Confira a lista antes de tentar novamente.', 'erro');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const rowActions = (row: Rec, variant: 'tabela' | 'cartao' = 'tabela') => {
    const locked = rowLocked?.(row) ?? null;
    return (
    <div className={`flex flex-wrap items-center justify-end gap-1.5 ${variant === 'tabela' ? 'lg:flex-nowrap' : ''}`}>
      {detailActions && (
        <button type="button"
          className="density-target inline-flex min-h-10 shrink-0 items-center rounded-lg border border-neutral-300 px-2.5 py-1 text-xs font-bold text-neutral-600 hover:border-calango-dark hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white"
          onClick={() => setDetail(row)}>
          Detalhes
        </button>
      )}
      {extraActions?.(row, variant)}
      {locked ? (
        // Linha travada (L1): cadeado no lugar do motivo longo, que
        // mora no detalhe e no nome acessível. Altura igual à das
        // outras linhas, sem texto quebrando na coluna de ações.
        <button type="button"
          aria-label={`Registro travado. ${locked} Abrir detalhe.`}
          title={locked}
          className="density-target grid min-w-10 place-items-center rounded-lg border border-neutral-300 px-2 text-neutral-600 hover:border-calango-dark hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white"
          onClick={() => setDetail(row)}>
          <Lock size={15} aria-hidden />
        </button>
      ) : canManage && (
        <>
          <button type="button" aria-label={`Editar ${recordDisplayName(row, columns[0]?.key) ?? 'registro'}`} className="density-target grid min-w-10 place-items-center rounded-lg border border-neutral-300 px-2 dark:border-carbon-700" onClick={() => openForm(row)}>
            <Pencil size={15} />
          </button>
          <button type="button" aria-label={`Excluir ${recordDisplayName(row, columns[0]?.key) ?? 'registro'}`} className="density-target grid min-w-10 place-items-center rounded-lg border border-neutral-300 px-2 text-red-600 dark:border-carbon-700 dark:text-red-400" onClick={() => setConfirmDelete(row)}>
            <Trash2 size={15} />
          </button>
        </>
      )}
    </div>
    );
  };

  const renderTable = (list: Rec[], discreet = false) => {
    // L1: largura declarada em alguma coluna liga a grade fixa com
    // as larguras de quem declarou; quem não declara nada continua
    // no mínimo genérico de sempre.
    const declared = columns.some((c) => c.width) || Boolean(actionsWidth);
    const alignCls = (c: CrudColumn) => (c.align === 'right'
      ? 'text-right' : c.align === 'center' ? 'text-center' : '');
    const wrapCls = (c: CrudColumn) => (c.nowrap
      ? 'crud-col-nowrap whitespace-nowrap'
      : c.wrap === 'normal'
        ? 'crud-col-wrap-normal'
        : 'break-words');
    return (
    <div className={`${cardCls} overflow-x-auto`}>
      {/* OR6: no celular a tabela genérica vira cartão (globals.css,
          .table-cards-mobile), sem rolagem de lado nem DOM duplicado. */}
      <table className={`table-cards-mobile w-full min-w-[480px] text-left text-sm ${declared ? 'table-fixed' : ''} ${tableClassName ?? ''} ${discreet ? 'text-neutral-600 dark:text-neutral-400' : ''}`}>
        {declared && (
          <colgroup>
            {columns.map((c) => (
              <col key={c.key} style={c.width ? { width: c.width } : undefined} />
            ))}
            <col style={actionsWidth ? { width: actionsWidth } : undefined} />
          </colgroup>
        )}
        <thead>
          <tr className="border-b border-neutral-200 text-[11px] uppercase tracking-widest text-neutral-600 dark:border-carbon-700 dark:text-neutral-400">
            {columns.map((c, index) => <th key={c.key} scope="col" className={`density-cell px-3 font-bold leading-snug ${wrapCls(c)} ${alignCls(c)} ${index === 0 ? 'crud-primary-col' : 'crud-meta-col'} ${declared ? 'crud-col-declared' : ''}`}>{c.label}</th>)}
            <th scope="col" className={`density-cell px-3 text-right font-bold ${declared ? 'crud-col-declared' : ''}`}>Ações</th>
          </tr>
        </thead>
        <tbody>
          {list.map((row) => (
            <tr key={row.id} className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
              {columns.map((c, index) => (
                <td key={c.key}
                  data-label={c.mobileLabel === false ? '' : c.label}
                  data-mobile-area={c.mobileArea}
                  className={`density-cell px-3 align-top leading-snug ${wrapCls(c)} ${alignCls(c)} ${index === 0 ? 'crud-primary-col' : 'crud-meta-col'} ${declared ? 'crud-col-declared' : ''}`}>
                  {c.render ? c.render(row) : String(row[c.key] ?? 'Não informado')}
                </td>
              ))}
              <td data-label="" data-mobile-area="acoes" className={`density-cell px-3 align-middle ${declared ? 'crud-col-declared' : ''}`}>{rowActions(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    );
  };

  const renderCards = (list: Rec[]) => (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {list.map((row) => renderCard ? (
        <div key={row.id} className="min-w-0">
          {renderCard(row, rowActions(row, 'cartao'))}
        </div>
      ) : (
        <article key={row.id}
          className="density-card min-w-0 rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-carbon-700 dark:bg-carbon-850 dark:shadow-none">
          <div className="flex items-start justify-between gap-2">
            {/* C4: h3 de cartão nunca maior que o h2 da seção (text-lg). */}
            <h3 className="min-w-0 font-title text-lg leading-tight text-neutral-900 dark:text-neutral-50">
              {columns[0]?.render ? columns[0].render(row) : String(row[columns[0]?.key] ?? '')}
            </h3>
            {rowActions(row, 'cartao')}
          </div>
          <dl className="mt-2 space-y-1 text-sm">
            {columns.slice(1).map((c) => (
              <div key={c.key} className="flex flex-wrap items-baseline gap-x-2">
                <dt className="text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">{c.label}</dt>
                <dd className="min-w-0 break-words">{c.render ? c.render(row) : String(row[c.key] ?? 'Não informado')}</dd>
              </div>
            ))}
          </dl>
        </article>
      ))}
    </div>
  );

  return (
    <div>
      <FilterBar
        query={hideSearch ? undefined : query}
        onQuery={hideSearch ? undefined : setQuery}
        placeholder={searchPlaceholder}
        searchLabel={searchLabel}
        count={searching
          ? `${filteredTotal} de ${total} ${total === 1 ? 'registro' : 'registros'}`
          : `${filteredTotal} ${filteredTotal === 1 ? 'registro' : 'registros'}`}
        action={canManage && !newInHeader ? (
          <button type="button" className={btnPrimary} onClick={() => openForm('new')}>
            <Plus size={16} /> {newLabel}
          </button>
        ) : undefined}
      >
        {toolbar}
      </FilterBar>

      {searching && filteredTotal === 0 ? (
        <CompactEmpty title="Nada encontrado para a busca"
          action={<button type="button" className={btnGhost} onClick={() => setQuery('')}>Limpar busca</button>} />
      ) : filteredGroups ? (
          <div className="space-y-4">
            {filteredGroups.filter((group) => !searching || group.rows.length > 0).map((group) => (
              <SectionBlock key={group.key} title={group.title} subtitle={group.subtitle}
                className={group.variant === 'destaque' ? 'border-calango/60' : ''}>
                {group.rows.length === 0 ? (
                  <CompactEmpty title={group.emptyTitle} hint={group.emptyHint} />
                ) : group.variant === 'destaque' ? (
                  renderCards(group.rows)
                ) : (
                  renderTable(group.rows, group.variant === 'discreto')
                )}
              </SectionBlock>
            ))}
          </div>
      ) : filtered.length === 0 ? (
        <EmptyState title={emptyTitle} hint={emptyHint} />
      ) : viewMode === 'cartoes' ? (
        renderCards(filtered)
      ) : (
        renderTable(filtered)
      )}

      <Modal
        open={editing !== null}
        onClose={closeForm}
        title={editing === 'new' ? newLabel : 'Editar registro'}
        wide={modalWide}
      >
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }} aria-busy={saving}>
          {/* L3: campo com span metade liga a grade de duas colunas
              no desktop e uma no celular; sem span, pilha de sempre. */}
          <fieldset disabled={saving} className={`min-w-0 ${fields.some((f) => f.span === 'metade') ? 'grid gap-3 sm:grid-cols-2' : 'space-y-3'}`}>
          {fields.map((f) => {
            const spanCls = f.span === 'metade' ? 'min-w-0' : 'min-w-0 sm:col-span-2';
            if (f.type === 'season') {
              return (
                <div key={f.key} className={spanCls}>
                  <span className={labelCls}>{f.label}{f.required ? ' *' : ''}</span>
                  <SeasonSelect
                    value={form[f.key] ?? ''}
                    required={f.required}
                    onChange={(v) => setForm({ ...form, [f.key]: v })}
                  />
                </div>
              );
            }
            if (f.type === 'botoes') {
              return (
                <div key={f.key} className={spanCls} role="group"
                  aria-label={`${f.label}${f.required ? ' (obrigatório)' : ''}`}>
                  <span className={labelCls} aria-hidden>
                    {f.label}{f.required ? ' *' : ''}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(f.options ?? []).map((o) => (
                      <button key={o.value} type="button"
                        className={`${chipCls(form[f.key] === o.value)} flex-1 whitespace-nowrap px-2`}
                        aria-pressed={form[f.key] === o.value}
                        onClick={() => setForm({ ...form, [f.key]: o.value })}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            }
            const original = editing !== 'new' && editing !== null
              ? String(editing[f.key] ?? '') : '';
            const options = f.keepCurrentOption && original
              && !(f.options ?? []).some((o) => o.value === original)
              ? [{ value: original, label: original }, ...(f.options ?? [])]
              : (f.options ?? []);
            return (
            <div key={f.key} className={spanCls}>
            <Field label={`${f.label}${f.required ? ' *' : ''}`}>
              {f.type === 'textarea' ? (
                <textarea rows={4} className={inputCls} required={f.required} value={form[f.key] ?? ''}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
              ) : f.type === 'select' ? (
                <select className={inputCls} required={f.required} value={form[f.key] ?? ''}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>
                  <option value="">{f.emptyLabel ?? 'Selecione…'}</option>
                  {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : f.type === 'moeda' ? (
                <span className="relative block">
                  <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-neutral-600 dark:text-neutral-400">
                    R$
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0,00"
                    required={f.required}
                    className={`${inputCls} pl-10 tabular-nums`}
                    value={form[f.key] ?? ''}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                  />
                </span>
              ) : (
                <input
                  type={f.type ?? 'text'}
                  step={f.step ?? (f.type === 'number' ? 'any' : undefined)}
                  required={f.required}
                  className={inputCls}
                  value={form[f.key] ?? ''}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                />
              )}
            </Field>
            </div>
            );
          })}
          {(() => {
            const area: Partial<Record<Collection, ScopeArea>> = {
              documents: 'engenharia', validation_records: 'engenharia',
              nonconformities: 'qualidade', sponsors: 'patrocinio',
              financial_transactions: 'financeiro', tools: 'oficina',
              candidates: 'seletivo', recruitment_processes: 'seletivo',
              prototypes: 'prototipo', competitions: 'calendario',
              driver_records: 'membros',
            };
            const found = area[collection];
            if (!found) return null;
            const row = editing === 'new' ? null : editing;
            const subsystemId = form.subsystem_id
              || (typeof row?.subsystem_id === 'string' ? row.subsystem_id : '');
            return (
              <div className="min-w-0 sm:col-span-2">
                <ScopeNotice compact={scopeNoticeCompact} target={{
                  area: found,
                  action: editing === 'new' ? 'criar' : 'editar',
                  subsystemId: subsystemId || null,
                  nucleoId: typeof row?.nucleo_id === 'string' ? row.nucleo_id : null,
                  ownerId: typeof row?.member_id === 'string' ? row.member_id : null,
                  emergency: collection === 'nonconformities'
                    && (form.severity === 'critica' || row?.severity === 'critica'),
                }} />
              </div>
            );
          })()}
          {/* Rodapé estático no fim do formulário, como no RIC. */}
          <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
            <button type="button" className={btnGhost} disabled={saving} onClick={closeForm}>Cancelar</button>
            <button type="submit" className={btnPrimary} disabled={saving || !canManage}>
              {saving ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
          </fieldset>
        </form>
      </Modal>

      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        title={detail
          ? String(detail[columns[0]?.key] ?? 'Detalhes do registro')
          : 'Detalhes do registro'}
      >
        {detail && (
          <div className="space-y-3">
            {rowLocked?.(detail) && (
              <p className="flex items-start gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm leading-relaxed text-neutral-700 dark:border-carbon-700 dark:text-neutral-300">
                <Lock size={15} aria-hidden className="mt-0.5 shrink-0" />
                <span><strong>Registro travado.</strong> {rowLocked(detail)}</span>
              </p>
            )}
            <dl className="space-y-2 text-sm">
              {columns.map((c) => (
                <div key={c.key} className="flex flex-wrap items-baseline gap-x-2">
                  <dt className="text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                    {c.label}
                  </dt>
                  <dd className="min-w-0 break-words">
                    {c.render ? c.render(detail) : String(detail[c.key] ?? 'Não informado')}
                  </dd>
                </div>
              ))}
            </dl>
            {detailActions?.(detail) && (
              <div className="flex flex-wrap gap-2 border-t border-neutral-200 pt-3 dark:border-carbon-700">
                {detailActions(detail)}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={confirmDelete !== null}
        title="Excluir registro?"
        body={confirmDelete ? (() => {
          const name = recordDisplayName(
            confirmDelete, columns[0]?.key);
          const cascade: Partial<Record<Collection, string>> = {
            documents: ' Versões, associações CAD e o trecho indexado dele no CalangoGPT apagam junto.',
            competitions: ' Participações, resultados por prova, premiações, participantes e o checklist da competição apagam junto; lembretes ligados ficam, desvinculados.',
            recruitment_processes: ' Os candidatos do processo apagam junto.',
            financial_transactions: ' O vínculo com compra, se houver, sai junto.',
          };
          return (
            <p>
              {name
                ? <>Exclui <strong>{name}</strong> de forma definitiva.</>
                : 'Exclui este registro de forma definitiva.'}
              {cascade[collection] ?? ''}
              {' '}Com histórico, prefira arquivar. Não há desfazer.
            </p>
          );
        })() : null}
        onClose={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!confirmDelete) return false;
          const ok = await removeRecord(collection, confirmDelete.id);
          if (ok) toast('Registro excluído.');
          return ok;
        }}
      />
    </div>
  );
}

/** Campo de temporada em formulário: pede só o ano, um item por
 *  ano (SeasonYearSelect). Ano ainda não listado entra por "Outro
 *  ano…", pedindo só o ano, para comando (members.approve) ou selo
 *  técnico (admin.access), com a mesma validação da Administração;
 *  nome nasce padrão e período se ajusta na Administração, nunca
 *  neste campo. Sem permissão, declara o caminho em vez de botão
 *  morto. */
export function SeasonSelect({ value, onChange, emptyLabel = 'Selecione…', required }: {
  value: string;
  onChange: (seasonId: string) => void;
  emptyLabel?: string;
  required?: boolean;
}) {
  const { data, currentUser, saveSeason, toast } = useHub();
  const [creating, setCreating] = useState(false);
  const [year, setYear] = useState('');
  const [saving, setSaving] = useState(false);
  const canCreate = can(currentUser, 'members.approve')
    || can(currentUser, 'admin.access');
  const listedYears = new Set(data.seasons
    .filter((season) => !season.archived_at)
    .map((season) => season.year));
  const typedYear = Number(year);
  const yearListed = Number.isInteger(typedYear) && listedYears.has(typedYear);

  const create = async () => {
    const check = validateNewSeason(
      data.seasons, `Temporada ${year.trim()}`, year);
    if (!check.ok) { toast(check.error, 'erro'); return; }
    setSaving(true);
    const id = await saveSeason(check.value);
    setSaving(false);
    if (id) {
      onChange(id);
      setCreating(false);
      setYear('');
      toast(`Ano ${check.value.year} criado e selecionado.`);
    }
  };

  return (
    <div className="space-y-2">
      <SeasonYearSelect
        seasons={data.seasons}
        value={value}
        onChange={onChange}
        emptyLabel={emptyLabel}
        ariaLabel="Ano da temporada"
        required={required}
        extraOption={canCreate ? {
          value: '__outro_ano__',
          label: 'Outro ano…',
          onSelect: () => setCreating(true),
        } : undefined}
      />
      {!canCreate && (
        <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Falta um ano? Capitania e Vice-capitania criam em
          Administração, bloco Temporadas.
        </p>
      )}
      {canCreate && creating && (
        <div className="space-y-2 rounded-xl border border-neutral-200 p-3 dark:border-carbon-700">
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-32 flex-1">
              <span className={labelCls}>Ano</span>
              <input
                className={inputCls}
                type="number"
                inputMode="numeric"
                min={2000}
                max={2100}
                placeholder="Ex.: 2028"
                aria-label="Ano ainda não listado"
                onKeyDown={(event) => {
                  // Enter neste campo não deve enviar o formulário do registro.
                  if (event.key === 'Enter') event.preventDefault();
                }}
                value={year}
                onChange={(e) => setYear(e.target.value)}
              />
            </label>
            <button type="button" className={btnGhost}
              onClick={() => setCreating(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className={btnPrimary}
              disabled={saving || !year.trim() || yearListed}
              onClick={create}
            >
              {saving ? 'Criando…' : 'Criar e selecionar'}
            </button>
          </div>
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            {yearListed
              ? `O ano ${typedYear} já está na lista: selecione ele acima.`
              : 'As datas se ajustam depois, na Administração.'}
          </p>
        </div>
      )}
    </div>
  );
}

export function dateCell(value: unknown): string {
  return fmtDate(typeof value === 'string' ? value : null);
}

export function Pill({ children, tone = 'neutral' }: {
  children: ReactNode; tone?: 'neutral' | 'yellow' | 'green' | 'red';
}) {
  const tones = {
    neutral: 'bg-neutral-500/15 text-neutral-600 dark:text-neutral-300',
    yellow: 'bg-calango/20 text-yellow-800 dark:text-calango',
    green: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    red: 'bg-red-500/15 text-red-700 dark:text-red-300',
  } as const;
  return (
    <span className={`inline-flex max-w-full items-center break-words rounded-full px-2 py-0.5 text-left text-[11px] font-bold leading-snug ${tones[tone]}`}>
      {children}
    </span>
  );
}

/**
 * Ícone do subsistema na cor fixa dele (lib/schedule.ts), no lugar
 * do ponto genérico de antes. Sem subsistema ou sem desenho para o
 * slug, volta o ponto, para nenhuma tela perder a marca de cor.
 */
export function SubsystemDot({ subsystemId, size = 10 }: { subsystemId?: string | null; size?: number }) {
  const names = useNames();
  const slug = names.subsystemSlug(subsystemId);
  if (slug) {
    return (
      <SubsystemIcon
        slug={slug}
        size={Math.max(size + 6, 16)}
        color={names.subsystemColor(subsystemId)}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, backgroundColor: names.subsystemColor(subsystemId) }}
    />
  );
}

/** Chip do subsistema com ícone e cor fixa dele (borda + desenho). */
export function SubsystemChip({ subsystemId }: { subsystemId?: string | null }) {
  const names = useNames();
  const color = names.subsystemColor(subsystemId);
  return (
    <span
      className="inline-flex max-w-full items-center gap-1.5 break-words rounded-full border px-2 py-0.5 text-left text-[11px] font-bold leading-snug text-neutral-800 dark:text-neutral-100"
      style={{ borderColor: color }}
    >
      {subsystemId && names.subsystemSlug(subsystemId) ? (
        <SubsystemIcon slug={names.subsystemSlug(subsystemId)} size={14} color={color} />
      ) : (
        <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      )}
      {subsystemId ? names.subsystem(subsystemId) : 'Geral'}
    </span>
  );
}

/**
 * Atalho "Ver no mapa": abre Projetos › Mapa
 * centrado/focado na entidade via ?foco=tipo:id. Só aparece para quem tem
 * engineering.view (a aba do mapa exige essa permissão; atalho para tela
 * restrita seria botão morto) e só no estado em que o registro ainda
 * pode travar ou esperar alguém (P1: protótipo aposentado, tarefa
 * concluída, compra encerrada e afins não ganham porta para tela que
 * responde vazia ou conta história). A regra mora em
 * lib/graph-portas.ts e lê o estado real daqui, para nenhum chamador
 * esquecer de cercar.
 */
export function ViewInMapLink({ type, id, compact }: {
  type: GraphEntityType; id: string; compact?: boolean;
}) {
  const { data, currentUser } = useHub();
  if (!can(currentUser, 'engineering.view')) return null;
  if (!mapDoorAllowedFor(data, type, id)) return null;
  return (
    <Link
      href={mapHref(type, id)}
      aria-label="Ver no mapa"
      className={compact
        ? 'density-target inline-flex min-h-10 items-center gap-1 rounded-lg border border-neutral-300 px-2.5 py-1 text-xs font-bold text-neutral-600 hover:border-calango-dark hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white'
        : btnGhost}
    >
      <Network size={compact ? 13 : 15} /> Ver no mapa
    </Link>
  );
}
