'use client';

// Painel Rascunhos do CalangoGPT (OR7: separado de cali-panels.tsx).
// Rascunhos e briefings para revisão humana, nunca oficiais.

import { Download, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DRAFT_KINDS, caliActor, generateBriefing, generateDraft, type BriefingScope, type DraftKind } from '@/lib/cali';
import { downloadText } from '@/lib/download';
import { fmtDate } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { tabHeader } from '@/lib/nav';
import { btnGhost, btnPrimary, cardCls, ConfirmDeleteModal, inputCls, labelCls, PageHeader } from '../ui';
import { CompactEmpty, FilterBar, IndicatorStrip, Pill, SectionBlock } from '../modules/shared';
import { CaliMarkdown } from './markdown';

export function CaliDraftsPanel() {
  const { data, currentUser, addRecord, updateRecord, removeRecord, toast, loadedCollections } = useHub();
  const actor = useMemo(() => caliActor(currentUser), [currentUser]);
  const [kind, setKind] = useState<DraftKind>('relatorio_semanal');
  const [briefingScope, setBriefingScope] = useState<BriefingScope>('diario');
  const [briefingSubsystemId, setBriefingSubsystemId] = useState('');
  const [briefingProjectId, setBriefingProjectId] = useState('');
  const [preview, setPreview] = useState<{
    title: string; content: string; kind: string;
  } | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'rascunho' | 'em_revisao' | 'descartado'>('todos');
  const [confirmDiscardDraft, setConfirmDiscardDraft] = useState<
    (typeof data.ai_drafts)[number] | null>(null);
  const [savingPreview, setSavingPreview] = useState(false);

  const kindLabel = (kind: string) =>
    DRAFT_KINDS.find((d) => d.slug === kind)?.label
    ?? (kind.startsWith('briefing_')
      ? `Briefing ${kind.replace('briefing_', '')}` : kind);
  const statusLabel = (status: string) =>
    status === 'em_revisao' ? 'Em revisão'
      : status === 'descartado' ? 'Descartado' : 'Rascunho';

  const mine = data.ai_drafts.filter((d) => d.owner_id === currentUser?.id);
  const countByStatus = (status: string) =>
    mine.filter((d) => d.status === status).length;
  const filtered = mine.filter((d) =>
    (statusFilter === 'todos' || d.status === statusFilter)
    && (!query.trim()
      || `${d.title} ${d.kind} ${d.content}`
        .toLowerCase().includes(query.trim().toLowerCase())));

  function download(title: string, content: string) {
    downloadText(
      `${title.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.md`,
      content, 'text/markdown',
    );
  }

  return (
    <div>
      <PageHeader {...tabHeader('cali', 'rascunhos')} />
      <IndicatorStrip
        label="Seus rascunhos"
        items={[
          {
            label: 'Salvos', value: mine.length,
          },
          {
            label: 'Rascunhos', value: countByStatus('rascunho'),
            hint: 'Ainda não em revisão',
            tone: countByStatus('rascunho') ? 'yellow' : 'neutral',
          },
          {
            label: 'Em revisão', value: countByStatus('em_revisao'),
          },
          {
            label: 'Descartados', value: countByStatus('descartado'),
            hint: 'Restauráveis na lista',
          },
        ]}
      />
      <SectionBlock title="Gerar rascunho ou briefing">
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block">
            <span className={labelCls}>Tipo de rascunho</span>
            <select value={kind} className={inputCls} aria-label="Tipo de rascunho"
              onChange={(e) => setKind(e.target.value as DraftKind)}>
              {DRAFT_KINDS.map((d) => <option key={d.slug} value={d.slug}>{d.label}</option>)}
            </select>
          </label>
          <div className="flex items-end">
            <button type="button" className={btnPrimary}
              onClick={() => setPreview({
                ...generateDraft(kind, data, actor, [], Date.now(),
                  { loadedCollections }), kind,
              })}>
              Gerar rascunho
            </button>
          </div>
          <label className="block">
            <span className={labelCls}>Briefing sob demanda</span>
            <div className="flex gap-1.5">
              <select value={briefingScope} className={inputCls} aria-label="Escopo do briefing"
                onChange={(e) => setBriefingScope(e.target.value as BriefingScope)}>
                <option value="diario">Diário</option>
                <option value="semanal">Semanal</option>
                <option value="subsistema">Subsistema</option>
                <option value="projeto">Projeto</option>
                <option value="temporada">Temporada</option>
                <option value="competicao">Competição</option>
              </select>
              <button type="button" className={btnGhost}
                onClick={() => setPreview({
                  ...generateBriefing(briefingScope, data, actor,
                    briefingScope === 'subsistema' && briefingSubsystemId
                      ? [{ kind: 'subsistema', id: briefingSubsystemId, label: '' }]
                      : briefingScope === 'projeto' && briefingProjectId
                        ? [{ kind: 'projeto', id: briefingProjectId, label: '' }]
                        : [],
                    Date.now(), { loadedCollections }),
                  kind: `briefing_${briefingScope}`,
                })}>
                Gerar
              </button>
            </div>
          </label>
        </div>
        {briefingScope === 'subsistema' && (
          <label className="mt-3 block max-w-md">
            <span className={labelCls}>Subsistema do briefing</span>
            {can(currentUser, 'subsystems.view') ? (
              <select value={briefingSubsystemId} className={inputCls}
                aria-label="Subsistema do briefing"
                onChange={(e) => setBriefingSubsystemId(e.target.value)}>
                <option value="">Escolher o subsistema…</option>
                {data.subsystems.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            ) : (
              <span className="block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Sem subsystems.view: o briefing sai com a declaração da
                falta, sem dado de subsistema.
              </span>
            )}
          </label>
        )}
        {briefingScope === 'projeto' && (
          <label className="mt-3 block max-w-md">
            <span className={labelCls}>Projeto do briefing</span>
            {can(currentUser, 'projects.view') ? (
              <select value={briefingProjectId} className={inputCls}
                aria-label="Projeto do briefing"
                onChange={(e) => setBriefingProjectId(e.target.value)}>
                <option value="">Escolher o projeto…</option>
                {data.projects.map((x) => (
                  <option key={x.id} value={x.id}>{x.name}</option>
                ))}
              </select>
            ) : (
              <span className="block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Sem projects.view: o briefing sai com a declaração da
                falta, sem dado de projeto.
              </span>
            )}
          </label>
        )}
        <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Diário é o seu dia; semanal é a equipe nos próximos 7 dias.
          Seção sem a sua permissão sai só com a declaração da falta.
          Exportação em Markdown. PDF, DOCX e CSV ainda não.
        </p>
        {preview && (
          <div className="mt-4 min-w-0 rounded-xl border border-calango/50 p-4">
            <h3 className="mb-2 font-title text-xl leading-tight ">
              Prévia: {preview.title}
            </h3>
            <div className="mb-2 flex flex-wrap gap-2">
              <button type="button" className={btnPrimary}
                disabled={savingPreview}
                onClick={async () => {
                  // Salvar uma vez (G1): desabilita durante a gravação
                  // e limpa a prévia ao salvar, sem duplicar no clique
                  // repetido. Gerar de novo é ato explícito.
                  if (savingPreview) return;
                  setSavingPreview(true);
                  try {
                    const ok = await addRecord('ai_drafts', {
                      owner_id: currentUser?.id ?? null, kind: preview.kind,
                      title: preview.title, content: preview.content,
                      status: 'rascunho',
                    });
                    if (ok) {
                      toast('Rascunho salvo para revisão.');
                      setPreview(null);
                    }
                  } finally {
                    setSavingPreview(false);
                  }
                }}>
                {savingPreview ? 'Salvando…' : 'Salvar rascunho'}
              </button>
              <button type="button" className={btnGhost}
                onClick={() => download(preview.title, preview.content)}>
                <Download size={15} aria-hidden /> Exportar (.md)
              </button>
            </div>
            <CaliMarkdown text={preview.content} />
          </div>
        )}
      </SectionBlock>

      <SectionBlock title="Meus rascunhos salvos" className="mt-4">
      <FilterBar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar título ou conteúdo…"
        searchLabel="Buscar rascunhos"
        count={`${filtered.length} de ${mine.length}`}
      >
        <select value={statusFilter} className={`${inputCls} sm:w-56`}
          aria-label="Filtrar por status"
          onChange={(e) => setStatusFilter(
            e.target.value as 'todos' | 'rascunho' | 'em_revisao' | 'descartado')}>
          <option value="todos">Todos os status</option>
          <option value="rascunho">Rascunhos</option>
          <option value="em_revisao">Em revisão</option>
          <option value="descartado">Descartados</option>
        </select>
      </FilterBar>
      {filtered.length === 0 ? (
        <CompactEmpty
          title={mine.length ? 'Nenhum rascunho neste filtro' : 'Nenhum rascunho salvo'}
        />
      ) : (
      <div className="space-y-3">
        {filtered.map((d) => (
          <section key={d.id} className={`${cardCls} min-w-0 p-4`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="min-w-0 flex-1 basis-56 break-words font-bold leading-snug">{d.title}</h3>
              <span className="flex flex-wrap items-center gap-1.5 text-xs uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                <Pill tone={d.status === 'em_revisao' ? 'yellow' : 'neutral'}>{statusLabel(d.status)}</Pill>
                <span className="break-words">{kindLabel(d.kind)} · {fmtDate(d.created_at)}</span>
              </span>
            </div>
            <div className="mt-2 max-h-64 overflow-y-auto">
              <CaliMarkdown text={d.content} />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <button type="button" className={btnGhost}
                onClick={() => download(d.title, d.content)}>
                <Download size={14} aria-hidden /> Markdown
              </button>
              {d.status === 'rascunho' && (
                <button type="button" className={btnGhost}
                  onClick={() => void updateRecord('ai_drafts', d.id, { status: 'em_revisao' })}>
                  Marcar em revisão
                </button>
              )}
              {d.status === 'descartado' ? (
                <>
                  <button type="button" className={btnGhost}
                    onClick={() => void updateRecord('ai_drafts', d.id, { status: 'rascunho' })}>
                    Restaurar
                  </button>
                  <button type="button" className={btnGhost}
                    onClick={() => setConfirmDiscardDraft(d)}>
                    <Trash2 size={14} aria-hidden /> Excluir definitivo
                  </button>
                </>
              ) : (
                <button type="button" className={btnGhost}
                  onClick={async () => {
                    // Descartar é status alcançável e restaurável
                    // (G1), não exclusão disfarçada.
                    const ok = await updateRecord(
                      'ai_drafts', d.id, { status: 'descartado' });
                    if (ok) toast('Rascunho descartado. Dá para restaurar no filtro Descartados.');
                  }}>
                  Descartar
                </button>
              )}
            </div>
          </section>
        ))}
      </div>
      )}
      </SectionBlock>
      <ConfirmDeleteModal
        open={confirmDiscardDraft !== null}
        title="Excluir rascunho definitivo?"
        body={confirmDiscardDraft ? (
          <p>
            Exclui o rascunho descartado{' '}
            <strong>{confirmDiscardDraft.title}</strong>{' '}
            com todo o conteúdo salvo nele. Nada foi publicado a partir
            dele e não há desfazer. Restaurar continua possível até
            confirmar aqui.
          </p>
        ) : null}
        confirmLabel="Excluir definitivo"
        onClose={() => setConfirmDiscardDraft(null)}
        onConfirm={async () => {
          if (!confirmDiscardDraft) return false;
          const ok = await removeRecord('ai_drafts', confirmDiscardDraft.id);
          if (ok) toast('Rascunho excluído.');
          return ok;
        }}
      />
    </div>
  );
}
