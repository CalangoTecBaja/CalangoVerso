'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  useEffect, useMemo, useRef, useState, type KeyboardEvent,
} from 'react';
import {
  canHierarquia as can, isNucleoLeader, subsystemGerentesOf,
  subsystemLeadersOf,
} from '@/lib/hierarquia';
import { dependencyState, isTaskOverdue } from '@/lib/schedule';
import { subsystemWipLimit, weekSummary } from '@/lib/cronogramas';
import { fmtDate } from '@/lib/format';
import { useHub } from '@/lib/store';
import { visibleMembers } from '@/lib/conta-oculta';
import {
  GESTAO_NUCLEO_PAGE_TEMPLATES, POWERTRAIN_LIBRARY_URL,
  searchLibrary, subsystemPageTemplate,
} from '@/lib/subsystem-pages';
import { TASK_STATUS_LABELS, type Subsystem } from '@/lib/types';
import { btnGhost, btnPrimary, chipCls, Field, inputCls, Modal } from '../ui';
import { CompactEmpty, Pill, SectionBlock, SubsystemDot } from './shared';
import { ScopeNotice } from './escopo';
import { useScreenEntityReference } from '../contexto-entidade';
import {
  TravandoTravadoPor, useEmbeddedWaitingSummary,
} from './mapa-resumo';
import { hasWaitingResidual } from '@/lib/graph';
import {
  resolveSubsystemSection, subsystemSections,
  type SubsystemSectionId,
} from '@/lib/subsistema-secoes';
import { NAV_ICONS } from '../nav-icons';
import {
  GuidedScheduleImport, LibraryPendingAction, ManualUploadButton,
} from './pt2-subsistema';
import { FreiosDimensionamento } from './freios-dimensionamento';

// PT1 + modelo comum de página de subsistema: oito blocos fixos para
// os sete subsistemas e página de processo por núcleo em Gestão.
// S1 a S3 (2026-12-31): os blocos ganharam abas no padrão do Início,
// Visão geral, Dimensionamento só em Freios, Trabalho, Conhecimento
// e Oficina, com a aba ativa em ?secao=. Todas as seções ficam
// montadas e ocultas, então trocar de aba não perde o digitado na
// calculadora nem na busca da biblioteca. Leitura livre da equipe;
// escrita segue permissão do cargo e cerca H3 no servidor. Conteúdo
// de acervo nasce declarado a confirmar, nunca como especificação
// oficial.

const linkCls =
  'font-bold text-yellow-800 hover:underline dark:text-calango';

function ExternalLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={linkCls}>
      {children}
    </a>
  );
}

export function SubsistemaPaginaComum({ subsystem }: { subsystem: Subsystem }) {
  // Entidade em tela para o launcher (G3), sem botão de perguntar aqui.
  useScreenEntityReference('subsistema-pagina', [
    { kind: 'subsistema', id: subsystem.id },
  ]);
  const {
    data, currentUser, addRecord, updateRecord, toast,
    gestaoNucleos, nucleoMembers,
  } = useHub();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const rawSection = searchParams.get('secao');
  const section = resolveSubsystemSection(subsystem.slug, rawSection);
  const sections = subsystemSections(subsystem.slug);
  // URL inválida ou de outro subsistema canonicaliza para Visão
  // geral preservando os demais parâmetros, ponto fixo sem laço.
  useEffect(() => {
    if (rawSection === null || rawSection === section) return;
    const params = new URLSearchParams(window.location.search);
    if (section === 'visao-geral') params.delete('secao');
    else params.set('secao', section);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname,
      { scroll: false });
  }, [rawSection, section, pathname, router]);
  const sectionHref = (id: SubsystemSectionId) => {
    const params = new URLSearchParams(searchParams.toString());
    if (id === 'visao-geral') params.delete('secao');
    else params.set('secao', id);
    const query = params.toString();
    return query ? `${pathname}?${query}` : pathname;
  };
  const barRef = useRef<HTMLUListElement>(null);
  const sectionLinkRefs = useRef(new Map<string, HTMLAnchorElement>());
  // Aba ativa sempre visível na barra rolável do celular, sem
  // arrastar a rolagem da página junto.
  useEffect(() => {
    const bar = barRef.current;
    const link = sectionLinkRefs.current.get(section);
    if (!bar || !link) return;
    const left = link.offsetLeft - (bar.clientWidth - link.clientWidth) / 2;
    bar.scrollLeft = Math.max(0, left);
  }, [section]);
  const onBarKeyDown = (event: KeyboardEvent) => {
    const order = sections.map((item) => item.id);
    const current = order.find(
      (id) => sectionLinkRefs.current.get(id) === document.activeElement);
    if (!current) return;
    const index = order.indexOf(current);
    const focusAt = (id: SubsystemSectionId | undefined) => {
      if (!id) return;
      event.preventDefault();
      sectionLinkRefs.current.get(id)?.focus();
    };
    if (event.key === 'ArrowRight') {
      focusAt(order[Math.min(index + 1, order.length - 1)]);
    } else if (event.key === 'ArrowLeft') {
      focusAt(order[Math.max(index - 1, 0)]);
    } else if (event.key === 'Home') focusAt(order[0]);
    else if (event.key === 'End') focusAt(order[order.length - 1]);
  };
  const waitingSummary = useEmbeddedWaitingSummary(
    'subsistema', subsystem.id);
  const template = subsystemPageTemplate(subsystem);
  const isGestao = subsystem.slug === 'gestao';
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryCategory, setLibraryCategory] = useState('');
  const [nucleoSlug, setNucleoSlug] = useState<string | null>(null);
  const [articleForm, setArticleForm] = useState<null | {
    title: string; category: string; body: string; external_url: string;
    publish: boolean;
  }>(null);
  const [documentForm, setDocumentForm] = useState<null | {
    title: string; external_url: string; notes: string;
  }>(null);
  const [supplierForm, setSupplierForm] = useState<null | {
    name: string; segment: string; website_url: string; notes: string;
  }>(null);

  // Conta oculta (0084) fora da apresentação para os outros.
  const teamMembers = visibleMembers(data.members, currentUser?.id);
  const members = teamMembers.filter(
    (m) => m.status === 'ativo' && m.subsystem_ids.includes(subsystem.id));
  // Gerente e Líder valem só no subsistema principal. Quem participa
  // deste como secundário continua na lista de membros, sem liderança.
  const managers = subsystemGerentesOf(subsystem.id, teamMembers);
  const leaders = subsystemLeadersOf(subsystem, teamMembers);
  const projects = data.projects.filter((p) => p.subsystem_id === subsystem.id);
  const tasks = data.tasks.filter((t) => t.subsystem_id === subsystem.id);
  const openTasks = tasks.filter((t) => t.status !== 'concluido');
  const items = data.inventory_items.filter((i) => i.subsystem_id === subsystem.id);
  const docs = data.documents.filter((d) => d.subsystem_id === subsystem.id);
  const articles = data.knowledge_articles.filter(
    (a) => a.subsystem_id === subsystem.id);
  const fichaArticles = articles.filter((a) => a.category === 'Ficha técnica');
  const libraryArticles = articles.filter((a) => a.category.startsWith('Biblioteca'));
  const suppliers = (data.suppliers ?? []).filter(
    (s) => s.subsystem_id === subsystem.id && s.is_active);
  const archiveSuppliersPending = template.suppliers.filter(
    (s) => !suppliers.some(
      (registered) => registered.name.toLowerCase() === s.name.toLowerCase()));
  const validations = data.validation_records.filter(
    (v) => v.subsystem_id === subsystem.id);
  // Selo só na exceção: atraso em Trabalho, estoque baixo em Oficina.
  const overdueCount = openTasks.filter((t) => isTaskOverdue(t)).length;
  const lowStockCount = items.filter(
    (i) => i.is_active && i.quantity <= i.min_quantity).length;
  const sectionBadge = (id: SubsystemSectionId) => {
    if (id === 'trabalho' && overdueCount > 0) {
      return {
        count: overdueCount, tone: 'red' as const,
        label: `${overdueCount} em atraso`,
      };
    }
    if (id === 'oficina' && lowStockCount > 0) {
      return {
        count: lowStockCount, tone: 'yellow' as const,
        label: `${lowStockCount} no mínimo ou abaixo`,
      };
    }
    return null;
  };
  // Linha de trabalho da Visão geral: o resumo que abria o bloco
  // Projetos e tarefas, agora com link para a aba dona da lista.
  const week = weekSummary({
    tasks: data.tasks, settings: data.schedule_settings,
    wipLimits: data.subsystem_wip_limits,
  });
  const doingCount = tasks.filter((t) => t.status === 'em_andamento').length;
  const wipLimit = subsystemWipLimit(subsystem.id, data.subsystem_wip_limits);
  const nextMilestone = tasks
    .filter((t) => t.is_milestone && t.status !== 'concluido' && t.due_at)
    .sort((a, b) => String(a.due_at).localeCompare(String(b.due_at)))[0];
  const frontsCount = projects.filter((p) => p.prototype_id).length;
  const weekCount = week.committed.filter(
    (t) => t.subsystem_id === subsystem.id).length;

  const libraryEntries = useMemo(
    () => searchLibrary(template.library, libraryQuery, libraryCategory || undefined),
    [template.library, libraryQuery, libraryCategory]);
  const libraryCategories = useMemo(
    () => [...new Set(template.library.map((entry) => entry.category))],
    [template.library]);

  const canKnowledge = can(currentUser, 'knowledge.manage');
  const canDocuments = can(currentUser, 'engineering.manage');
  const canSuppliers = can(currentUser, 'purchases.approve')
    || (currentUser?.nucleo_ids ?? []).some((id) =>
      gestaoNucleos.find((n) => n.id === id)?.slug
        === 'financeiro-compras-logistica');

  const selectedNucleo = isGestao
    ? gestaoNucleos.find((n) => n.slug === nucleoSlug) ?? gestaoNucleos[0]
    : undefined;
  const nucleoTemplate = selectedNucleo
    ? GESTAO_NUCLEO_PAGE_TEMPLATES[selectedNucleo.slug]
    : undefined;
  const nucleoLinks = selectedNucleo
    ? nucleoMembers.filter((link) => link.nucleo_id === selectedNucleo.id)
    : [];
  const nucleoPeople = nucleoLinks
    .map((link) => ({
      link,
      member: teamMembers.find((m) => m.id === link.user_id),
    }))
    .filter((row) => row.member && row.member.status === 'ativo');

  const saveArticle = async () => {
    if (!articleForm?.title.trim() || !articleForm.body.trim()) {
      toast('Preencha título e conteúdo do artigo.', 'erro');
      return;
    }
    const ok = await addRecord('knowledge_articles', {
      title: articleForm.title.trim(),
      category: articleForm.category,
      body: articleForm.body.trim(),
      subsystem_id: subsystem.id,
      author_id: currentUser?.id,
      is_published: articleForm.publish,
      external_url: articleForm.external_url.trim() || undefined,
      updated_at: new Date().toISOString(),
    });
    if (ok) {
      toast(articleForm.publish
        ? 'Artigo publicado. Entra na base do CalangoGPT com citação.'
        : 'Artigo salvo como rascunho, fora da base do CalangoGPT.');
      setArticleForm(null);
    }
  };

  const saveDocument = async () => {
    if (!documentForm?.title.trim() || !documentForm.external_url.trim()) {
      toast('Preencha título e link do documento.', 'erro');
      return;
    }
    const ok = await addRecord('documents', {
      title: documentForm.title.trim(),
      doc_type: 'Manual',
      subsystem_id: subsystem.id,
      version: 'acervo',
      status: 'Em revisão',
      external_url: documentForm.external_url.trim(),
      notes: documentForm.notes.trim() || undefined,
    });
    if (ok) { toast('Documento ligado ao subsistema.'); setDocumentForm(null); }
  };

  const saveSupplier = async (form = supplierForm) => {
    if (!form?.name.trim()) {
      toast('Informe o nome do fornecedor.', 'erro');
      return;
    }
    const ok = await addRecord('suppliers', {
      name: form.name.trim(),
      segment: form.segment.trim() || undefined,
      subsystem_id: subsystem.id,
      website_url: form.website_url.trim() || undefined,
      notes: form.notes.trim() || undefined,
      is_active: true,
    });
    if (ok) { toast('Fornecedor cadastrado para o subsistema.'); setSupplierForm(null); }
  };

  return (
    <div className="mt-4 space-y-4">
      <nav aria-label={`Seções de ${subsystem.name}`}>
        <ul
          ref={barRef} onKeyDown={onBarKeyDown}
          className="flex items-center gap-1.5 overflow-x-auto border-b border-neutral-200 pb-2 dark:border-carbon-700"
        >
          {sections.map((item) => {
            const Icon = NAV_ICONS[item.icon];
            const active = item.id === section;
            const badge = sectionBadge(item.id);
            return (
              <li key={item.id} className="shrink-0">
                <Link
                  ref={(el) => {
                    if (el) sectionLinkRefs.current.set(item.id, el);
                    else sectionLinkRefs.current.delete(item.id);
                  }}
                  href={sectionHref(item.id)} scroll={false}
                  aria-current={active ? 'page' : undefined}
                  aria-label={badge
                    ? `${item.label}, ${badge.label}` : item.label}
                  className={`flex min-h-10 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition ${
                    active
                      ? 'bg-neutral-900 font-bold text-white dark:bg-neutral-100 dark:text-black'
                      : 'font-medium text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-carbon-800 dark:hover:text-white'
                  }`}
                >
                  {Icon && <Icon size={16} className="shrink-0" aria-hidden />}
                  {item.label}
                  {badge && (
                    <span
                      aria-hidden
                      className={`rounded-full px-1.5 text-[11px] font-bold ${
                        badge.tone === 'red'
                          ? 'bg-red-500/20 text-red-700 dark:text-red-300'
                          : 'bg-yellow-500/25 text-yellow-800 dark:text-yellow-300'
                      }`}
                    >
                      {badge.count}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div hidden={section !== 'visao-geral'} className="space-y-4">
      <SectionBlock
        title="Apresentação"
        subtitle="Gerente é dono da página, líder mantém. Os dois valem no subsistema principal; secundário é participação. Leitura livre, escrita cercada ao subsistema."
        action={template.archiveHref ? (
          <ExternalLink href={template.archiveHref}>
            {template.archiveLabel ?? 'Acervo'}
          </ExternalLink>
        ) : undefined}
      >
        <p className="break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-200">
          {subsystem.description || template.presentation}
        </p>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">Gerente</dt>
            <dd className="break-words font-medium">
              {managers.map((m) => m.display_name || m.full_name).join(', ')
                || 'A definir'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">Líder</dt>
            <dd className="break-words font-medium">
              {leaders.map((m) => m.display_name || m.full_name).join(', ')
                || 'A definir'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">Membros ativos</dt>
            <dd className="font-medium">{members.length}</dd>
          </div>
        </dl>
        {members.length > 0 && (
          <p className="mt-3 flex flex-wrap gap-1.5">
            {members.map((member) => (
              <Pill key={member.id}>{member.display_name || member.full_name}</Pill>
            ))}
          </p>
        )}
        {isGestao && gestaoNucleos.length > 0 && (
          <div className="mt-4">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Núcleos de Gestão">
              {gestaoNucleos.map((nucleo) => (
                <button
                  key={nucleo.id} type="button"
                  aria-pressed={selectedNucleo?.id === nucleo.id}
                  className={chipCls(selectedNucleo?.id === nucleo.id)}
                  onClick={() => setNucleoSlug(nucleo.slug)}
                >
                  {nucleo.name}
                </button>
              ))}
            </div>
            {selectedNucleo && nucleoTemplate && (
              <div className="mt-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                <h3 className="font-title text-lg leading-tight">{selectedNucleo.name}</h3>
                <p className="mt-1 break-words text-sm text-neutral-700 dark:text-neutral-200">
                  {nucleoTemplate.presentation}
                </p>
                <p className="mt-2 flex flex-wrap gap-1.5">
                  {nucleoTemplate.processItems.map((item) => (
                    <Pill key={item}>{item}</Pill>
                  ))}
                  {nucleoTemplate.closedArea && <Pill tone="yellow">área fechada</Pill>}
                </p>
                <p className="mt-2 break-words text-xs text-neutral-600 dark:text-neutral-400">
                  Líder do núcleo:{' '}
                  {nucleoPeople.filter((row) => row.member
                      && isNucleoLeader(row.member, selectedNucleo.id,
                        nucleoMembers, data.subsystems))
                    .map((row) => row.member?.display_name || row.member?.full_name)
                    .join(', ') || 'a definir'}
                  {' · '}Pessoas: {nucleoPeople.length}
                </p>
              </div>
            )}
          </div>
        )}
          </SectionBlock>

        {hasWaitingResidual(waitingSummary) && (
          <TravandoTravadoPor
            kind="subsistema" id={subsystem.id} label={subsystem.name}
            summary={waitingSummary} />
        )}

        <SectionBlock
          title="Trabalho"
          action={(
            <Link href={sectionHref('trabalho')} scroll={false} className={linkCls}>
              Abrir Trabalho
            </Link>
          )}
        >
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            {frontsCount} frente(s) no macro · {doingCount} de {wipLimit} em andamento
            {doingCount > wipLimit ? ' (acima do WIP, aviso sem trava)' : ''}
            {' · '}{weekCount} no compromisso da semana
            {nextMilestone
              ? ` · próximo marco: ${nextMilestone.title} em ${fmtDate(nextMilestone.due_at)}`
              : ' · sem próximo marco datado'}
          </p>
        </SectionBlock>
      </div>

      {subsystem.slug === 'freios' && (
        <div hidden={section !== 'dimensionamento'}>
          <FreiosDimensionamento subsystem={subsystem} />
        </div>
      )}

      <div hidden={section !== 'trabalho'} className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
        <SectionBlock
          title={`Projetos e tarefas (${projects.length + tasks.length})`}
          action={<Link href="/projetos" className={linkCls}>Abrir Projetos</Link>}
        >
          {projects.length === 0 && tasks.length === 0 ? (
            <CompactEmpty title="Nada cadastrado ainda" />
          ) : (
            <ul className="space-y-2 text-sm">
              {projects.map((project) => (
                <li key={project.id} className="flex flex-wrap items-center gap-1.5">
                  <Pill tone="yellow">Projeto</Pill>
                  <Link href={`/projetos/${project.id}`} className="break-words font-medium hover:underline">
                    {project.name}
                  </Link>
                </li>
              ))}
              {openTasks.slice(0, 8).map((task) => (
                <li key={task.id} className="flex flex-wrap items-center gap-1.5">
                  <SubsystemDot subsystemId={task.subsystem_id} />
                  <Pill>{TASK_STATUS_LABELS[task.status]}</Pill>
                  <Link href={`/projetos?tarefa=${task.id}`} className="break-words hover:underline">
                    {task.title}
                  </Link>
                  {task.is_milestone && <Pill tone="yellow">Marco</Pill>}
                  {isTaskOverdue(task) && <Pill tone="red">Em atraso</Pill>}
                  {dependencyState(task, data.tasks).blocked && (
                    <Pill tone="yellow">Bloqueada</Pill>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs">
            <Link href="/projetos?visao=semana" className={linkCls}>
              Quadro da semana
            </Link>
          </p>
        </SectionBlock>
        <GuidedScheduleImport subsystem={subsystem} />

        </div>
      </div>

      <div hidden={section !== 'conhecimento'} className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
        <SectionBlock
          title={template.fichaTitle}
          subtitle="Acervo a confirmar pelo gerente. Nada aqui é especificação oficial sem confirmação."
          action={canKnowledge ? (
            <button
              type="button" className={btnGhost}
              onClick={() => setArticleForm({
                title: '', category: 'Ficha técnica', body: '',
                external_url: '', publish: false,
              })}
            >
              Novo artigo da ficha
            </button>
          ) : undefined}
        >
          <ul className="space-y-3 text-sm">
            {template.ficha.map((item) => (
              <li key={item.name} className="min-w-0">
                <p className="font-semibold">{item.name}</p>
                <p className="break-words text-neutral-700 dark:text-neutral-200">{item.detail}</p>
                <p className="break-words text-xs text-yellow-800 dark:text-calango">
                  Pendência: {item.pending}
                </p>
              </li>
            ))}
          </ul>
          {fichaArticles.length > 0 && (
            <ul className="mt-3 divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
              {fichaArticles.map((article) => (
                <li key={article.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="min-w-0 flex-1 break-words font-medium">{article.title}</span>
                  <Pill tone={article.is_published ? 'green' : 'yellow'}>
                    {article.is_published ? 'publicado' : 'rascunho'}
                  </Pill>
                  {article.external_url && (
                    <ExternalLink href={article.external_url}>Abrir</ExternalLink>
                  )}
                  {canKnowledge && (
                    <button
                      type="button" className={btnGhost}
                      onClick={async () => {
                        const ok = await updateRecord('knowledge_articles', article.id, {
                          is_published: !article.is_published,
                          updated_at: new Date().toISOString(),
                        });
                        if (ok) toast(article.is_published
                          ? 'Artigo despublicado e fora da base do CalangoGPT.'
                          : 'Artigo publicado na base do CalangoGPT.');
                      }}
                    >
                      {article.is_published ? 'Despublicar' : 'Publicar'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </SectionBlock>

        <SectionBlock
          title="Documentos e manuais"
          subtitle="Manual de fabricante é referência ligada. Cópia no bucket só com direito confirmado."
          action={canDocuments ? (
            <button
              type="button" className={btnGhost}
              onClick={() => setDocumentForm({ title: '', external_url: '', notes: '' })}
            >
              Ligar documento
            </button>
          ) : undefined}
        >
          {template.manuals.length === 0 && docs.length === 0 ? (
            <CompactEmpty title="Manuais a levantar pelo gerente do subsistema" />
          ) : (
            <ul className="space-y-2 text-sm">
              {template.manuals.map((manual) => (
                <li key={manual.title} className="min-w-0">
                  <ExternalLink href={manual.href}>{manual.title}</ExternalLink>
                  <span className="ml-2">
                    <Pill tone={manual.access === 'publico' ? 'green' : 'yellow'}>
                      {manual.access === 'publico' ? 'público' : 'acervo com login'}
                    </Pill>
                  </span>
                  <p className="break-words text-xs text-neutral-600 dark:text-neutral-400">
                    {manual.note}
                  </p>
                  {manual.access === 'acervo-login' && (
                    <span className="mt-1 block">
                      <ManualUploadButton subsystem={subsystem} manual={manual} />
                    </span>
                  )}
                </li>
              ))}
              {docs.map((doc) => (
                <li key={doc.id} className="flex flex-wrap items-center gap-2">
                  {doc.external_url ? (
                    <ExternalLink href={doc.external_url}>{doc.title}</ExternalLink>
                  ) : (
                    <span className="break-words font-medium">{doc.title}</span>
                  )}
                  <Pill tone="yellow">{doc.version}</Pill>
                  {doc.storage_path && <Pill tone="green">{doc.storage_path.includes('/demo-') ? 'demo sem arquivo' : 'bucket privado'}</Pill>}
                  <span className="text-neutral-600 dark:text-neutral-400">{doc.status}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs">
            <Link href="/engenharia?aba=documentacao" className={linkCls}>
              Abrir Documentação
            </Link>
          </p>
        </SectionBlock>

          <div className="lg:col-span-2">
        <SectionBlock
            title="Biblioteca"
            subtitle={template.library.length
              ? `${template.library.length} referências do acervo, ${template.library.filter((entry) => !entry.exactFileLink).length} destinos a extrair. Livro comercial só como referência.`
              : 'Biblioteca a levantar pelo gerente do subsistema.'}
            action={canKnowledge ? (
              <button
                type="button" className={btnGhost}
                onClick={() => setArticleForm({
                  title: '', category: 'Biblioteca', body: '',
                  external_url: '', publish: true,
                })}
              >
                Indexar referência
              </button>
            ) : undefined}
          >
            {template.library.some((entry) => !entry.exactFileLink) && (
              <p className="mb-3 text-xs">
                <ExternalLink href={POWERTRAIN_LIBRARY_URL}>
                  Abrir acervo da biblioteca
                </ExternalLink>
              </p>
            )}
            {(template.library.length > 0 || libraryArticles.length > 0) && (
              <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_auto]">
                <input
                  className={inputCls} value={libraryQuery}
                  aria-label="Buscar na biblioteca do subsistema"
                  placeholder="Buscar título ou tema"
                  onChange={(event) => setLibraryQuery(event.target.value)}
                />
                <select
                  className={inputCls} value={libraryCategory}
                  aria-label="Filtrar tema da biblioteca"
                  onChange={(event) => setLibraryCategory(event.target.value)}
                >
                  <option value="">Todos os temas</option>
                  {libraryCategories.map((category) => (
                    <option key={category} value={category}>{category}</option>
                  ))}
                </select>
              </div>
            )}
            {template.library.length === 0 && libraryArticles.length === 0 ? (
              <CompactEmpty title="Nenhuma referência indexada ainda" />
            ) : (
              <ul className="max-h-96 space-y-2 overflow-y-auto pr-1 text-sm">
                {libraryArticles
                  .filter((article) => !libraryQuery
                    || article.title.toLowerCase().includes(libraryQuery.toLowerCase()))
                  .map((article) => (
                    <li key={article.id} className="min-w-0">
                      {article.external_url ? (
                        <ExternalLink href={article.external_url}>{article.title}</ExternalLink>
                      ) : (
                        <span className="break-words font-medium">{article.title}</span>
                      )}
                      <span className="ml-2"><Pill>{article.category}</Pill></span>
                    </li>
                  ))}
                {libraryEntries.map((entry) => (
                  <li key={`${entry.category}-${entry.title}`} className="min-w-0">
                    <ExternalLink href={entry.href}>{entry.title}</ExternalLink>
                    <span className="ml-2"><Pill>{entry.category}</Pill></span>
                    {entry.kind === 'livro-referencia' && (
                      <span className="ml-1.5"><Pill tone="yellow">só referência</Pill></span>
                    )}
                    <LibraryPendingAction subsystem={subsystem} entry={entry} />
                  </li>
                ))}
                {libraryEntries.length === 0 && libraryArticles.length === 0 && (
                  <li className="text-sm text-neutral-600 dark:text-neutral-400">
                    Nenhuma referência nesta busca.
                  </li>
                )}
              </ul>
            )}
          </SectionBlock>

          </div>
        </div>
      </div>

      <div hidden={section !== 'oficina'} className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
        <SectionBlock
          title="Estoque do subsistema"
          action={(
            <Link href="/oficina-e-estoque?aba=estoque" className={linkCls}>
              Abrir estoque
            </Link>
          )}
        >
          {items.length === 0 ? (
            <CompactEmpty title="Nenhum item ligado" />
          ) : (
            <ul className="divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
              {items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="break-words font-medium">{item.name}</span>
                  <span className="text-neutral-600 dark:text-neutral-400">
                    {item.quantity} {item.unit} · {item.location}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionBlock>

        <SectionBlock
          title="Fornecedores recomendados"
          subtitle="Cadastro usado por compras. Contato e condições a confirmar antes de comprar."
          action={canSuppliers ? (
            <button
              type="button" className={btnGhost}
              onClick={() => setSupplierForm({
                name: '', segment: '', website_url: '', notes: '',
              })}
            >
              Novo fornecedor
            </button>
          ) : undefined}
        >
          {suppliers.length === 0 && archiveSuppliersPending.length === 0 ? (
            <CompactEmpty title="Fornecedores a levantar pelo gerente do subsistema" />
          ) : (
            <ul className="divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
              {suppliers.map((supplier) => (
                <li key={supplier.id} className="flex flex-wrap items-center gap-2 py-2">
                  {supplier.website_url ? (
                    <ExternalLink href={supplier.website_url}>{supplier.name}</ExternalLink>
                  ) : (
                    <span className="break-words font-medium">{supplier.name}</span>
                  )}
                  {supplier.segment && <Pill>{supplier.segment}</Pill>}
                </li>
              ))}
              {archiveSuppliersPending.map((supplier) => (
                <li key={supplier.name} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="break-words font-medium">{supplier.name}</span>
                  <Pill>{supplier.segment}</Pill>
                  <Pill tone="yellow">acervo a cadastrar</Pill>
                  {canSuppliers && (
                    <button
                      type="button" className={btnGhost}
                      onClick={() => saveSupplier({
                        name: supplier.name, segment: supplier.segment,
                        website_url: '', notes: 'Levantado no site antigo de Powertrain.',
                      })}
                    >
                      Cadastrar
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {template.slug === 'powertrain' && (
            <p className="mt-3 text-xs">
              <ExternalLink href="https://sites.google.com/aln.senaicimatec.edu.br/powertrain-calangotecbaja/lojas">
                Página Lojas do acervo
              </ExternalLink>
            </p>
          )}
        </SectionBlock>

        {(template.optionalBlocks.length > 0 || validations.length > 0) && (
          <SectionBlock
            title="Plano de testes e indicadores"
            subtitle="Bloco opcional do modelo comum, só onde faz sentido."
          >
            <p className="flex flex-wrap gap-1.5">
              {template.optionalBlocks.map((block) => (
                <Pill key={block}>{block}</Pill>
              ))}
            </p>
            {validations.length === 0 ? (
              <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
                Plano a levantar pelo gerente e pelo líder, ligado a Testes e Validações.
              </p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {validations.map((validation) => (
                  <li key={validation.id} className="flex flex-wrap gap-2">
                    <span className="break-words font-medium">{validation.title}</span>
                    <Pill>{validation.result}</Pill>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs">
              <Link href="/engenharia?aba=testes" className={linkCls}>
                Abrir Testes
              </Link>
            </p>
          </SectionBlock>
        )}
        </div>
      </div>

      <Modal
        open={articleForm !== null} onClose={() => setArticleForm(null)}
        title="Artigo do subsistema" wide
      >
        {articleForm && (
          <div className="space-y-3">
            <Field label="Título *">
              <input
                className={inputCls} value={articleForm.title}
                onChange={(event) => setArticleForm({ ...articleForm, title: event.target.value })}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Categoria">
                <select
                  className={inputCls} value={articleForm.category}
                  onChange={(event) => setArticleForm({ ...articleForm, category: event.target.value })}
                >
                  <option>Ficha técnica</option>
                  <option>Biblioteca</option>
                  <option>Procedimentos</option>
                  <option>Engenharia</option>
                </select>
              </Field>
              <Field label="Link externo">
                <input
                  className={inputCls} value={articleForm.external_url}
                  placeholder="https://"
                  onChange={(event) => setArticleForm({ ...articleForm, external_url: event.target.value })}
                />
              </Field>
            </div>
            <Field label="Conteúdo *">
              <textarea
                rows={8} className={inputCls} value={articleForm.body}
                onChange={(event) => setArticleForm({ ...articleForm, body: event.target.value })}
              />
            </Field>
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <input
                type="checkbox" checked={articleForm.publish}
                onChange={(event) => setArticleForm({ ...articleForm, publish: event.target.checked })}
              />
              Publicar e alimentar a base do CalangoGPT com citação
            </label>
            <ScopeNotice target={{
              area: 'conhecimento', action: 'criar', subsystemId: subsystem.id,
            }} />
            <div className="flex justify-end gap-2">
              <button type="button" className={btnGhost} onClick={() => setArticleForm(null)}>
                Cancelar
              </button>
              <button type="button" className={btnPrimary} onClick={saveArticle}>
                Salvar artigo
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={documentForm !== null} onClose={() => setDocumentForm(null)}
        title="Ligar documento ou manual"
      >
        {documentForm && (
          <div className="space-y-3">
            <Field label="Título *">
              <input
                className={inputCls} value={documentForm.title}
                onChange={(event) => setDocumentForm({ ...documentForm, title: event.target.value })}
              />
            </Field>
            <Field label="Link externo *">
              <input
                className={inputCls} value={documentForm.external_url}
                placeholder="https://"
                onChange={(event) => setDocumentForm({ ...documentForm, external_url: event.target.value })}
              />
            </Field>
            <Field label="Observações">
              <textarea
                rows={3} className={inputCls} value={documentForm.notes}
                onChange={(event) => setDocumentForm({ ...documentForm, notes: event.target.value })}
              />
            </Field>
            <ScopeNotice target={{
              area: 'engenharia', action: 'criar', subsystemId: subsystem.id,
            }} />
            <div className="flex justify-end gap-2">
              <button type="button" className={btnGhost} onClick={() => setDocumentForm(null)}>
                Cancelar
              </button>
              <button type="button" className={btnPrimary} onClick={saveDocument}>
                Ligar documento
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={supplierForm !== null} onClose={() => setSupplierForm(null)}
        title="Fornecedor recomendado"
      >
        {supplierForm && (
          <div className="space-y-3">
            <Field label="Nome *">
              <input
                className={inputCls} value={supplierForm.name}
                onChange={(event) => setSupplierForm({ ...supplierForm, name: event.target.value })}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Segmento">
                <input
                  className={inputCls} value={supplierForm.segment}
                  onChange={(event) => setSupplierForm({ ...supplierForm, segment: event.target.value })}
                />
              </Field>
              <Field label="Site">
                <input
                  className={inputCls} value={supplierForm.website_url}
                  placeholder="https://"
                  onChange={(event) => setSupplierForm({ ...supplierForm, website_url: event.target.value })}
                />
              </Field>
            </div>
            <Field label="Observações">
              <textarea
                rows={3} className={inputCls} value={supplierForm.notes}
                onChange={(event) => setSupplierForm({ ...supplierForm, notes: event.target.value })}
              />
            </Field>
            <ScopeNotice target={{
              area: 'compra', action: 'criar', subsystemId: subsystem.id,
            }} />
            <div className="flex justify-end gap-2">
              <button type="button" className={btnGhost} onClick={() => setSupplierForm(null)}>
                Cancelar
              </button>
              <button type="button" className={btnPrimary} onClick={() => saveSupplier()}>
                Cadastrar fornecedor
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
