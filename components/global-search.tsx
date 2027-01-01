'use client';

/**
 * Busca global (P1, seção 10): Ctrl/Cmd+K, agrupada por categoria e
 * filtrada pelas permissões de quem busca: categoria sem permissão nem
 * aparece (Financeiro/Pilotos não vazam pelo título). Só campos de
 * diretório/registro operacional: nunca CPF/RG/saúde/emergência, nunca
 * e-mail de membro, nunca valor financeiro. O link cai no hub+aba exatos
 * e, onde o módulo já aceita, no registro (?tarefa=, /projetos/<id>,
 * /equipe/membros/<id>, /subsistemas/<id>); nos demais leva ?foco=<id>
 * para o módulo destacar quando consumir o parâmetro.
 * Teclado: setas navegam, Enter abre, Esc fecha.
 */

import { Search } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import {
  useEffect, useMemo, useRef, useState, type KeyboardEvent,
} from 'react';
import {
  ABRIR_ASSISTENTE_EVENT, PERGUNTA_DICA_STORAGE_KEY,
  type AbrirAssistenteDetail,
} from '@/lib/mascote-prefs';
import { prepareSearchQuery, scoreSearchHit } from '@/lib/global-search-score';
import { subsystemSectionHref } from '@/lib/subsistema-secoes';
import { hubEntryHref, searchableTabs, visibleHubs } from '@/lib/nav';
import {
  canHierarquia as can, memberRoleSummary, nucleosOfMember,
} from '@/lib/hierarquia';
import { effectiveRicStatus, RIC_STATUS_LABELS } from '@/lib/ric';
import { useHub } from '@/lib/store';
import { visibleMembers } from '@/lib/conta-oculta';
import {
  FORMULARIOS_DEMO_KEY, normalizeAudience, normalizeAudienceGroup,
  normalizeForm, windowForMember, type FormulariosState,
} from '@/lib/formularios';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { TASK_STATUS_LABELS } from '@/lib/types';
import { subsystemColor } from '@/lib/schedule';
import { SubsystemIcon } from './subsystem-icon';
import { useMascotePrefs } from './mascote-prefs';

interface SearchHit {
  id: string;
  category: string;
  label: string;
  subtitle?: string;
  href: string;
  score: number;
  /** Subsistema do resultado: ícone de 16px antes do nome, com o
   *  nome do subsistema no título ou no subtítulo. */
  subsystemId?: string | null;
  /** Ação do assistente (onda C): ato explícito de quem escolhe na
   *  lista. Texto digitado só vira pergunta por esta escolha. */
  action?: 'perguntar' | 'dicas';
}

const CATEGORY_ORDER = [
  'Assistente', 'Módulos', 'Projetos', 'Atividades', 'Protótipos', 'Subsistemas',
  'Peças (estoque)', 'Documentos', 'Membros', 'Ideias (RIC)',
  'Formulários', 'Competições', 'Eventos',
] as const;

export function GlobalSearch() {
  const { data, currentUser, gestaoNucleos, nucleoMembers, mode } = useHub();
  const { prefs: assistentePrefs, prefsLoaded: assistenteLoaded } =
    useMascotePrefs(currentUser?.id);
  const router = useRouter();
  const pathname = usePathname();
  const inCali = pathname?.startsWith('/cali') ?? false;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  // Formulários (0085 e P2): busca só pelo título de formulário
  // com a janela aberta para a pessoa. Antes da janela não
  // aparece, nem com anúncio antecipado. Leitura por demanda ao
  // abrir o painel, fora do store global; resposta nunca entra
  // na busca e público alheio também não: só a própria linha e
  // o próprio grupo.
  const [formTitles, setFormTitles] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => {
    if (!open || !currentUser?.id) return;
    let alive = true;
    const userId = currentUser.id;
    if (mode === 'demo') {
      try {
        const raw = window.localStorage.getItem(FORMULARIOS_DEMO_KEY);
        const state = raw ? JSON.parse(raw) as FormulariosState : null;
        if (alive) {
          setFormTitles((state?.forms ?? [])
            .filter((form) => windowForMember(
              form, state?.audience ?? [],
              state?.audience_groups ?? [], userId,
            ).state === 'aberto')
            .map((form) => ({ id: form.id, title: form.title })));
        }
      } catch { if (alive) setFormTitles([]); }
      return () => { alive = false; };
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    void (async () => {
      const audience = await supabase.from('form_audience')
        .select('*').eq('member_id', userId).limit(200);
      if (!alive || audience.error || !audience.data?.length) return;
      const ownAudience = audience.data.map(
        (row) => normalizeAudience(row as Record<string, unknown>));
      const ids = [...new Set(ownAudience.map((row) => row.form_id))];
      const [forms, groups] = await Promise.all([
        supabase.from('form_surveys').select('*')
          .in('id', ids).eq('status', 'aberto').limit(200),
        supabase.from('form_audience_groups').select('*')
          .in('form_id', ids).limit(200),
      ]);
      if (!alive || forms.error) return;
      const ownGroupIds = new Set(ownAudience
        .map((row) => row.group_id).filter(Boolean));
      const ownGroups = groups.error ? []
        : (groups.data ?? [])
          .map((row) => normalizeAudienceGroup(
            row as Record<string, unknown>))
          .filter((group) => ownGroupIds.has(group.id));
      setFormTitles((forms.data ?? [])
        .map((row) => normalizeForm(row as Record<string, unknown>))
        .filter((form) => windowForMember(
          form, ownAudience, ownGroups, userId,
        ).state === 'aberto')
        .map((form) => ({ id: form.id, title: form.title })));
    })();
    return () => { alive = false; };
  }, [open, mode, currentUser?.id]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const has = (p: Parameters<typeof can>[1]) => can(currentUser, p);

  // Ctrl/Cmd+K de qualquer tela (sem roubar de campo de texto alheio:
  // se o foco já está num input/textarea diferente, ainda assim abre:
  // é o atalho esperado de busca global).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const groups = useMemo(() => {
    // A busca é da casca: não percorre registros quando o painel está fechado.
    if (!open) return [];
    const q = query.trim();
    const prepared = prepareSearchQuery(q);
    const hits: SearchHit[] = [];
    const push = (
      category: string, id: string, label: string,
      href: string, subtitle?: string, extra = '',
      subsystemId?: string | null,
    ) => {
      const score = scoreSearchHit(prepared, label, `${subtitle ?? ''} ${extra}`);
      if (score !== null) {
        hits.push({
          id: `${category}:${id}`, category, label, subtitle, href, score,
          subsystemId,
        });
      }
    };

    // Assistente (onda C + G1): porta adicional pelo Ctrl+K. Dicas só
    // com o modo visível e fora de /cali. Perguntar aparece sempre
    // para quem tem ai.use, mesmo com o launcher totalmente oculto:
    // sem painel visível, ou já dentro de /cali, o caminho é a
    // conversa completa com a pergunta preenchida, sem enviar. Em
    // /cali nada sai pelo painel escondido, fora do histórico.
    if (assistenteLoaded) {
      if (assistentePrefs.visible && assistentePrefs.dicasVisible
        && !q && !inCali) {
        hits.push({
          id: 'Assistente:dicas', category: 'Assistente',
          label: 'Ver dicas desta tela', href: '', score: 0,
          action: 'dicas',
          subtitle: 'Dicas do assistente para a tela atual',
        });
      }
      if (has('ai.use')) {
        const panelPath = assistentePrefs.visible
          && assistentePrefs.perguntarVisible && !inCali;
        hits.push({
          id: 'Assistente:perguntar', category: 'Assistente',
          label: q
            ? `Perguntar ao CalangoGPT: “${q}”`
            : 'Perguntar ao CalangoGPT',
          href: '', score: 0,
          action: 'perguntar',
          subtitle: panelPath
            ? 'Abre o assistente e envia esta pergunta'
            : inCali
              ? 'Preenche a conversa completa, sem enviar'
              : 'Abre a conversa completa com a pergunta preenchida, sem enviar',
        });
      }
    }

    if (!q) {
      // Sem texto: atalhos de módulo permitidos (o Ctrl+K vira lançador).
      for (const hub of visibleHubs(has)) {
        const href = hubEntryHref(hub, has);
        if (href) {
          hits.push({
            id: `Módulos:${hub.slug}`, category: 'Módulos',
            label: hub.label, href, score: 0,
          });
        }
      }
    } else {
      for (const { hub, tab, href } of searchableTabs(has)) {
        push('Módulos', `${hub.slug}:${tab.slug}`,
          hub.tabs.length > 1 && tab.label !== hub.label
            ? `${hub.label} › ${tab.label}` : tab.label,
          href, tab.description);
      }

      const subsystems = new Map(data.subsystems.map((s) => [s.id, s]));
      const prototypes = new Map(data.prototypes.map((p) => [p.id, p]));
      const seasons = new Map(data.seasons.map((s) => [s.id, s]));
      const projects = new Map(data.projects.map((p) => [p.id, p]));
      const subsystemName = (id?: string | null) => id ? subsystems.get(id)?.name : undefined;
      const prototypeName = (id?: string | null) => id ? prototypes.get(id)?.name : undefined;
      const seasonName = (id?: string | null) => id ? seasons.get(id)?.name : undefined;
      const projectName = (id?: string | null) => id ? projects.get(id)?.name : undefined;

      if (has('projects.view')) {
        for (const p of data.projects) {
          const proto = p.prototype_id ? prototypes.get(p.prototype_id) : undefined;
          push('Projetos', p.id, p.name, `/projetos/${p.id}`,
            [subsystemName(p.subsystem_id), proto?.name,
              proto ? seasonName(proto.season_id) : undefined, p.status]
              .filter(Boolean).join(' · '), '', p.subsystem_id);
        }
        for (const t of data.tasks) {
          push('Atividades', t.id, t.title, `/projetos?tarefa=${encodeURIComponent(t.id)}`,
            [TASK_STATUS_LABELS[t.status], projectName(t.project_id),
              subsystemName(t.subsystem_id)].filter(Boolean).join(' · '),
            '', t.subsystem_id);
        }
      }
      if (has('prototypes.view')) {
        for (const p of data.prototypes) {
          push('Protótipos', p.id, p.name,
            `/prototipos?foco=${encodeURIComponent(p.id)}`,
            [seasonName(p.season_id), p.status].filter(Boolean).join(' · '));
        }
      }
      if (has('subsystems.view')) {
        for (const s of data.subsystems) {
          push('Subsistemas', s.id, s.name, `/subsistemas/${s.id}`,
            s.is_active ? undefined : 'Inativo', s.description ?? '', s.id);
          // S3: a função própria de Freios cai na aba dona, não no topo.
          if (s.slug === 'freios' && s.is_active) {
            push('Subsistemas', 'freios-dimensionamento',
              'Dimensionamento de freios',
              subsystemSectionHref(s.id, 'dimensionamento'),
              'Freios · margem, pressão, pedal e vereditos',
              'calculadora dimensionamento freio', s.id);
          }
        }
      }
      if (has('inventory.view')) {
        for (const item of data.inventory_items) {
          if (!item.is_active) continue;
          push('Peças (estoque)', item.id, item.name,
            `/oficina-e-estoque?aba=estoque&foco=${encodeURIComponent(item.id)}`,
            `${item.location} · ${item.quantity} ${item.unit} · ${item.category}`,
            item.sku ?? '');
        }
      }
      if (has('engineering.view')) {
        for (const doc of data.documents) {
          push('Documentos', doc.id, doc.title,
            `/engenharia?aba=documentacao&foco=${encodeURIComponent(doc.id)}`,
            [doc.doc_type, doc.version, prototypeName(doc.prototype_id),
              subsystemName(doc.subsystem_id)].filter(Boolean).join(' · '),
            '', doc.subsystem_id);
        }
      }
      if (has('knowledge.view')) {
        for (const article of data.knowledge_articles) {
          if (!article.is_published) continue;
          push('Documentos', `artigo:${article.id}`, article.title,
            `/engenharia?aba=conhecimento&foco=${encodeURIComponent(article.id)}`,
            `Conhecimento · ${article.category}`);
        }
      }
      if (has('members.view_directory')) {
        const linksByMember = new Map<string, typeof nucleoMembers[number][]>();
        for (const link of nucleoMembers) {
          const existing = linksByMember.get(link.user_id);
          if (existing) existing.push(link);
          else linksByMember.set(link.user_id, [link]);
        }
        // Conta oculta (0084) fora da busca para os outros.
        for (const m of visibleMembers(data.members, currentUser?.id)) {
          // Diretório apenas: nome de exibição, cargos e subsistemas.
          // E-mail/CPF/RG/saúde/emergência nunca entram na busca.
          const label = m.display_name?.trim() || m.full_name;
          const subtitle = [
            memberRoleSummary(m),
            m.subsystem_ids.map((id) => subsystemName(id)).filter(Boolean).join(', '),
            nucleosOfMember(m, gestaoNucleos, linksByMember.get(m.id) ?? [], data.subsystems)
              .map((row) => row.nucleo.name).join(', '),
            m.status !== 'ativo' ? m.status : undefined,
          ].filter(Boolean).join(' · ');
          push('Membros', m.id, label, `/equipe/membros/${m.id}`, subtitle,
            label === m.full_name ? '' : m.full_name);
        }
      }
      if (has('dashboard.view')) {
        for (const idea of data.ideas) {
          const label = idea.ric_number
            ? `RIC nº ${idea.ric_number}: ${idea.title}` : idea.title;
          push('Ideias (RIC)', idea.id, label,
            `/ideias?foco=${encodeURIComponent(idea.id)}`,
            [RIC_STATUS_LABELS[effectiveRicStatus(idea)],
              subsystemName(idea.subsystem_id)].filter(Boolean).join(' · '),
            idea.title, idea.subsystem_id);
        }
      }
      if (has('dashboard.view')) {
        for (const form of formTitles) {
          push('Formulários', form.id, form.title,
            '/formularios-e-pesquisas?aba=para-responder',
            'Formulário aberto para você');
        }
      }
      if (has('competitions.view')) {
        for (const c of data.competitions) {
          push('Competições', c.id, c.name,
            `/competicoes?foco=${encodeURIComponent(c.id)}`,
            [c.location, c.status].filter(Boolean).join(' · '));
        }
      }
      if (has('calendar.view')) {
        for (const ev of data.events) {
          push('Eventos', ev.id, ev.title,
            `/inicio?aba=calendario&foco=${encodeURIComponent(ev.id)}`,
            [ev.category, ev.location, subsystemName(ev.subsystem_id)]
              .filter(Boolean).join(' · '), '', ev.subsystem_id);
        }
      }
    }

    const byCategory = new Map<string, SearchHit[]>();
    for (const hit of hits) {
      const category = byCategory.get(hit.category);
      if (category) category.push(hit);
      else byCategory.set(hit.category, [hit]);
    }
    return CATEGORY_ORDER
      .filter((category) => byCategory.has(category))
      .map((category) => ({
        category,
        hits: (byCategory.get(category) ?? [])
          .sort((a, b) => a.score - b.score || a.label.localeCompare(b.label, 'pt-BR'))
          .slice(0, category === 'Módulos' && !q ? 12 : 5),
      }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query, data, currentUser, gestaoNucleos, nucleoMembers, assistenteLoaded, assistentePrefs, inCali, formTitles]);

  const flat = useMemo(() => groups.flatMap((g) => g.hits), [groups]);

  useEffect(() => { setActiveIndex(0); }, [query, open]);

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-search-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const go = (hit: SearchHit | undefined) => {
    if (!hit) return;
    const text = query.trim();
    setOpen(false);
    setQuery('');
    if (hit.action === 'dicas') {
      window.dispatchEvent(new CustomEvent<AbrirAssistenteDetail>(
        ABRIR_ASSISTENTE_EVENT, { detail: { mode: 'dicas' } },
      ));
      return;
    }
    if (hit.action === 'perguntar') {
      if (assistentePrefs.visible && assistentePrefs.perguntarVisible
        && !inCali) {
        window.dispatchEvent(new CustomEvent<AbrirAssistenteDetail>(
          ABRIR_ASSISTENTE_EVENT,
          { detail: { mode: 'perguntar', question: text || undefined } },
        ));
      } else {
        // Launcher oculto, modo oculto ou já em /cali (G1): painel
        // escondido nunca recebe pergunta. Conversa completa com a
        // pergunta preenchida, sem autoSend; enviar é ato da pessoa.
        if (text) {
          try {
            sessionStorage.setItem(
              PERGUNTA_DICA_STORAGE_KEY,
              JSON.stringify({ question: text, tipId: '', createdAt: Date.now() }),
            );
          } catch { /* sem sessionStorage: abre sem pergunta */ }
        }
        if (inCali) {
          window.dispatchEvent(new Event('calango:abrir-cali'));
        } else {
          router.push('/cali');
        }
      }
      return;
    }
    router.push(hit.href);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      if (!flat.length) return;
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((i) => (i + delta + flat.length) % flat.length);
    } else if (e.key === 'Enter') {
      if (open && flat[activeIndex]) {
        e.preventDefault();
        go(flat[activeIndex]);
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
      } else if (query) {
        setQuery('');
      }
    }
  };

  let runningIndex = -1;

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1 max-[479px]:min-w-[8rem] sm:max-w-sm">
      <Search
        size={16}
        aria-hidden
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
      />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder="Buscar módulo, projeto, peça, membro…"
        aria-label="Busca global (Ctrl+K)"
        role="combobox"
        aria-expanded={open}
        aria-controls="busca-global-resultados"
        aria-activedescendant={open && flat[activeIndex]
          ? `busca-global-opcao-${activeIndex}` : undefined}
        autoComplete="off"
        className="min-h-10 w-full rounded-lg border border-neutral-300 bg-white py-2 pl-9 pr-3 text-sm outline-none sm:pr-14 focus:border-yellow-700 focus:ring-2 focus:ring-yellow-600/40 dark:border-carbon-700 dark:bg-carbon-850 dark:focus:border-calango dark:focus:ring-calango/40"
      />
      <kbd
        aria-hidden
        className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-neutral-300 px-1.5 py-0.5 text-[10px] font-bold text-neutral-600 dark:border-carbon-600 dark:text-neutral-400 sm:block"
      >
        Ctrl+K
      </kbd>

      {open && (
        <div
          className="absolute left-0 top-full z-40 mt-1 w-[min(34rem,calc(100vw-5rem))] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-carbon-700 dark:bg-carbon-850 sm:w-[min(34rem,90vw)]"
        >
          <div
            ref={listRef}
            id="busca-global-resultados"
            role="listbox"
            aria-label="Resultados da busca global"
            className="max-h-[min(70dvh,32rem)] overflow-y-auto p-1.5"
          >
            {flat.length === 0 && (
              <p className="px-3 py-4 text-sm text-neutral-600 dark:text-neutral-400">
                Nada encontrado para “{query.trim()}” no que você pode acessar.
              </p>
            )}
            {groups.map((group) => (
              <div key={group.category} role="group" aria-label={group.category}>
                <p
                  aria-hidden
                  className="px-3 pb-1 pt-2.5 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400"
                >
                  {group.category}
                </p>
                <ul>
                  {group.hits.map((hit) => {
                    runningIndex += 1;
                    const index = runningIndex;
                    const active = index === activeIndex;
                    return (
                      <li key={hit.id}>
                        <button
                          type="button"
                          id={`busca-global-opcao-${index}`}
                          data-search-index={index}
                          role="option"
                          aria-selected={active}
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => go(hit)}
                          className={`block min-h-10 w-full rounded-lg px-3 py-2 text-left ${
                            active
                              ? 'bg-calango/20 dark:bg-calango/15'
                              : 'hover:bg-neutral-100 dark:hover:bg-carbon-800'
                          }`}
                        >
                          <span className="flex items-start gap-2">
                            {hit.subsystemId && (() => {
                              const sub = data.subsystems
                                .find((s) => s.id === hit.subsystemId);
                              return sub ? (
                                <span className="mt-0.5 shrink-0">
                                  <SubsystemIcon
                                    slug={sub.slug} size={16}
                                    color={subsystemColor(sub)} />
                                </span>
                              ) : null;
                            })()}
                            <span className="min-w-0">
                              <span className="line-clamp-2 break-words text-sm font-semibold leading-snug">
                                {hit.label}
                              </span>
                              {hit.subtitle && (
                                <span className="line-clamp-2 break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                                  {hit.subtitle}
                                </span>
                              )}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          <p className="border-t border-neutral-200 px-3 py-1.5 text-[11px] text-neutral-600 dark:border-carbon-700 dark:text-neutral-400">
            ↑↓ · Enter · Esc · só o que seu cargo pode acessar
          </p>
        </div>
      )}
    </div>
  );
}
