'use client';

import {
  BellRing, Check, ChevronDown, Clock3, Download, ExternalLink, Gauge,
  GraduationCap, HandHeart, LayoutGrid, List, Megaphone, MoreVertical,
  Pencil, Plus, RotateCcw, ShieldCheck, ThumbsUp, Trash2, Upload, Wallet,
} from 'lucide-react';
import { Fragment, useEffect, useId, useMemo, useState } from 'react';
import {
  civilDateOf, civilDateTimeToIso, civilTimeOf, fmtDate, fmtDateTime,
  fmtMoney,
} from '@/lib/format';
import { reminderDonePatch } from '@/lib/escritas-seguras';
import {
  ownReminders, REMINDER_STATE_LABEL, reminderState, sortReminders,
  type ReminderState,
} from '@/lib/lembretes';
import { canHierarquia as can, singleRoleOf } from '@/lib/hierarquia';
import {
  canAdoptRicIdea, canTransitionRic, effectiveRicStatus, ricAging,
  ricChecklist, RIC_BUTTONS,
  RIC_CHANGE_TYPE_HELP, RIC_CHANGE_TYPE_SHORT_LABELS, RIC_FLOW_STEPS,
  RIC_ROLE_LABELS, RIC_STATUS_LABELS, ricTitleLooksGeneric,
  ricWaitingDays, splitRicIdeas,
} from '@/lib/ric';
import { downloadBlob } from '@/lib/download';
import {
  buildRicExportXlsx, ricExportFilename,
} from '@/lib/ric-exportacao';
import { currentSeasonResolution, seasonLabel } from '@/lib/seasons';
import { useHub } from '@/lib/store';
import type {
  Idea, IdeaStatus, Member, Reminder, RicRole,
} from '@/lib/types';
import { tabHeader } from '@/lib/nav';
import { btnGhost, btnPrimary, cardCls, chipCls, Field, inputCls, Modal, PageHeader } from '../ui';
import {
  RicIdeaDetail, RicImportModal, RicTypePill, RIC_BENEFIT_MAX,
  RIC_BENEFIT_OPTIONS, RIC_TYPE_OPTIONS, ricBenefitLabel, ricTypeLabel,
  ricTypeMeta, type RicTypeKey,
} from './ric-paineis';
import {
  CompactEmpty, FilterBar, IndicatorStrip, Pill, SectionBlock, SubsystemChip, useNames,
} from './shared';

// Hub do Repositório de Ideias (RIC) em /ideias. Desde a 0058 o
// Calangoverso é a fonte única do processo: submissão e adoção
// internas com autor e adotante vinculados ao membro, categorias em
// dois eixos, custo estimado, importação conferida da planilha,
// template e checklist na ideia, pauta no Calendário, decisão e
// feedbacks registrados, materiais no bucket privado e
// envelhecimento derivado com aviso aos 25 dias. A planilha do RIC é
// exportada daqui, atualizada e no molde antigo; do arquivo externo
// restou só a pasta de materiais no Drive, recolhida como histórico,
// sem formulário nem planilha externa no fluxo.
// Lembrete é outra regra desde a 0054: individual, só o dono lê,
// edita e exclui, nem Capitania nem selo de administrador.
// V1 a V4 (revisão visual): topo com quatro indicadores de fila e
// alerta, fileira única de chips de status, card enxuto com teto,
// filtros raros recolhidos, pauta como chip e detalhe legível em
// ric-paineis.tsx. Nenhuma função saiu: cada uma desceu um nível ou
// passou a morar num lugar só. Depois disso, a pedido do Marcelo,
// o Como funciona o RIC subiu para o topo da aba, enxuto e
// recolhível com estado lembrado, e as propostas ganharam
// visualização por lista além dos cards, no mesmo recorte.

/** Cargo do RIC a partir do cargo único da plataforma. */
function ricRoleOf(member: Member | null): RicRole {
  const role = singleRoleOf(member);
  if (role === 'capitania' || role === 'vice-capitania') return 'capitao';
  if (role === 'gerente') return 'gerente';
  if (role === 'lider_subsistema') return 'lider';
  if (role === 'trainee') return 'trainee';
  return 'membro';
}

const RIC_PILL_TONE: Record<IdeaStatus, 'neutral' | 'yellow' | 'green' | 'red'> = {
  em_espera: 'yellow',
  desenvolvimento: 'yellow',
  execucao: 'green',
  velha: 'red',
  implementada: 'green',
  rejeitada: 'neutral',
};

/** Ícone de cada benefício: o significado se lê no desenho e na
 *  linha do título, sem parágrafo permanente no formulário. */
const RIC_BENEFIT_ICONS: Record<string, typeof Gauge> = {
  performance: Gauge,
  custo: Wallet,
  qualidade: ShieldCheck,
  tempo: Clock3,
  formacao: GraduationCap,
  visibilidade: Megaphone,
};

export function IdeiasModule() {
  const {
    data, mode, currentUser, gestaoNucleos, addRecord, updateRecord,
    removeRecord, adoptIdea, toast, collectionLoadInfo,
  } = useHub();
  const names = useNames();
  const [flowOpen, setFlowOpen] = useState(true);
  const [visibleCount, setVisibleCount] = useState(12);
  const [view, setView] = useState<'cards' | 'lista'>('cards');
  const [planilhaOpen, setPlanilhaOpen] = useState(false);
  const [moreFilters, setMoreFilters] = useState(false);
  const [openCardMenu, setOpenCardMenu] = useState<string | null>(null);
  // Porta única de status (V1): chip ativo é o filtro. 'ativas' é
  // tudo que não implementou, 'aviso' é perto de virar Velha e
  // 'pauta' é apresentação futura reservada.
  const [statusChip, setStatusChip] = useState<
    'ativas' | 'aviso' | 'pauta' | IdeaStatus>('ativas');
  const [order, setOrder] = useState<
    'recentes' | 'apoiadas' | 'velha' | 'numero' | 'tipo'>('recentes');
  // Fila de classificação da moderação (T3): sem tipo ou sem benefício.
  const [classificationQueue, setClassificationQueue] = useState(false);
  const [query, setQuery] = useState('');
  const [subsystemFilter, setSubsystemFilter] = useState('');
  const [changeTypeFilter, setChangeTypeFilter] = useState('');
  const [impactFilter, setImpactFilter] = useState('');
  const [editing, setEditing] = useState<Idea | 'new' | null>(null);
  const [adopting, setAdopting] = useState<Idea | null>(null);
  const [detail, setDetail] = useState<Idea | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Idea | null>(null);
  const [form, setForm] = useState({
    title: '', description: '', subsystem_id: '',
    change_type: '' as '' | RicTypeKey,
    impact_categories: [] as string[],
    estimated_cost: '', cost_links: '',
  });
  // Faixa de detalhes opcionais do formulário enxuto (F3): recolhida
  // por padrão e aberta sozinha quando subsistema, custo ou links já
  // vêm preenchidos, para nada preenchido ficar escondido.
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Benefício em foco ou último tocado: o significado curto dele
  // mora na linha do título. O aviso de teto nasce do gesto de
  // tentar marcar o terceiro, não de botão desabilitado mudo.
  const [benefitFocus, setBenefitFocus] = useState<string | null>(null);
  const [benefitCapNotice, setBenefitCapNotice] = useState(false);
  const typeHelpId = useId();
  const benefitHelpId = useId();
  const detailsId = useId();
  const canModerate = can(currentUser, 'knowledge.manage');
  // Responsável do RIC por função: liderança do núcleo Qualidade,
  // Processos e Gestão do Conhecimento. Sem liderança, Capitania e
  // Vice. O banco repete a regra em ric_responsible_ids (0058).
  const qualityNucleo = gestaoNucleos.find(
    (n) => n.slug === 'qualidade-processos-gestao-conhecimento');
  const isRicResponsible = Boolean(currentUser && (
    (qualityNucleo
      && (currentUser.nucleo_leader_ids ?? []).includes(qualityNucleo.id))
    || singleRoleOf(currentUser) === 'capitania'
    || singleRoleOf(currentUser) === 'vice-capitania'));
  const canDecide = canModerate || isRicResponsible;
  const [now] = useState(() => new Date());
  const season = currentSeasonResolution(data.seasons).season;
  const ideasLoad = collectionLoadInfo.ideas;
  const ideasPartial = ideasLoad?.state === 'parcial';
  const ideasFailed = ideasLoad?.state === 'erro';

  // Planilha do RIC gerada pelo sistema, no molde antigo e com os
  // dados vivos carregados. Mesma permissão da importação
  // (knowledge.manage): quem modera o RIC importa e exporta. Leitura
  // parcial ou com falha nunca vira arquivo apresentado como
  // atualizado: parcial avisa no toast, falha desabilita o botão.
  const exportRicSpreadsheet = () => {
    const options = {
      now: new Date(),
      seasonName: season?.name ?? null,
      memberNames: Object.fromEntries(data.members.map((member) => [
        member.id, member.display_name ?? member.full_name,
      ])),
      events: data.idea_events,
    };
    const bytes = buildRicExportXlsx(data.ideas, options);
    downloadBlob(
      new Blob([bytes as BlobPart], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      ricExportFilename(options),
    );
    toast(ideasPartial
      ? `Planilha parcial gerada: ${data.ideas.length} de ${ideasLoad?.total ?? 'mais'} ideias carregadas.`
      : `Planilha do RIC gerada com ${data.ideas.length} ${data.ideas.length === 1 ? 'ideia' : 'ideias'}.`);
  };

  const votesOf = (ideaId: string) => data.idea_votes.filter((v) => v.idea_id === ideaId);
  const { active, implemented } = useMemo(
    () => splitRicIdeas(data.ideas, now), [data.ideas, now]);
  const countByStatus = (status: IdeaStatus) =>
    data.ideas.filter((i) => effectiveRicStatus(i, now) === status).length;
  const agingWarning = active.filter((i) => ricAging(i, now) === 'aviso');
  const pauta = useMemo(() => data.ideas
    .map((idea) => ({
      idea,
      event: data.events.find((e) => e.id === idea.presentation_event_id),
    }))
    .filter((row) => row.event
      && new Date(row.event.starts_at).getTime() >= now.getTime() - 86400000)
    .sort((a, b) => (a.event!.starts_at).localeCompare(b.event!.starts_at)),
  [data.ideas, data.events, now]);

  const pautaIds = useMemo(
    () => new Set(pauta.map((row) => row.idea.id)), [pauta]);
  // Recorte sem o filtro de tipo: é a base das contagens dos chips
  // de tipo (T3), para cada chip dizer quantas ideias ele mostra.
  const baseRows = useMemo(() => data.ideas
    .filter((idea) => {
      if (statusChip === 'ativas') {
        return effectiveRicStatus(idea, now) !== 'implementada';
      }
      if (statusChip === 'aviso') return ricAging(idea, now) === 'aviso';
      if (statusChip === 'pauta') return pautaIds.has(idea.id);
      return effectiveRicStatus(idea, now) === statusChip;
    })
    .filter((idea) => !classificationQueue
      || !ricTypeMeta(idea.change_type)
      || (idea.impact_categories ?? []).length === 0)
    .filter((idea) => !subsystemFilter || idea.subsystem_id === subsystemFilter)
    .filter((idea) => !impactFilter
      || (idea.impact_categories ?? []).includes(impactFilter as never))
    .filter((idea) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return `${idea.ric_number ?? ''} ${idea.title} ${idea.description ?? ''} `
        .concat(`${idea.author_name ?? ''} ${idea.adopter_name ?? ''}`)
        .toLowerCase().includes(q);
    }),
  [data.ideas, statusChip, pautaIds, classificationQueue, subsystemFilter,
    impactFilter, query, now]);
  const typeCount = (key: string) => baseRows.filter((idea) =>
    key === 'sem_tipo'
      ? !ricTypeMeta(idea.change_type)
      : idea.change_type === key).length;
  const classificationCount = active.filter((idea) =>
    !ricTypeMeta(idea.change_type)
    || (idea.impact_categories ?? []).length === 0).length;
  const rows = useMemo(() => baseRows
    .filter((idea) => !changeTypeFilter
      || (changeTypeFilter === 'sem_tipo'
        ? !ricTypeMeta(idea.change_type)
        : idea.change_type === changeTypeFilter))
    .sort((a, b) => {
      if (order === 'tipo') {
        // Agrupar por tipo (T3): blocos na ordem da taxonomia, sem
        // tipo por último, recentes dentro de cada bloco.
        const rank = (idea: Idea) => {
          const index = RIC_TYPE_OPTIONS.findIndex(
            (type) => type.key === idea.change_type);
          return index === -1 ? RIC_TYPE_OPTIONS.length : index;
        };
        return rank(a) - rank(b)
          || (b.ric_number ?? 0) - (a.ric_number ?? 0);
      }
      if (order === 'numero') {
        return (a.ric_number ?? 0) - (b.ric_number ?? 0);
      }
      if (order === 'apoiadas') {
        const diff = votesOf(b.id).length - votesOf(a.id).length;
        return diff || (b.ric_number ?? 0) - (a.ric_number ?? 0);
      }
      if (order === 'velha') {
        const rank = (idea: Idea) => {
          const aging = ricAging(idea, now);
          return aging === 'velha' ? 0 : aging === 'aviso' ? 1 : 2;
        };
        return rank(a) - rank(b)
          || ricWaitingDays(b, now) - ricWaitingDays(a, now)
          || (b.ric_number ?? 0) - (a.ric_number ?? 0);
      }
      return (b.ric_number ?? 0) - (a.ric_number ?? 0)
        || b.created_at.localeCompare(a.created_at);
    }),
  // votesOf lê data.idea_votes, que entra pela dependência abaixo.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [baseRows, data.idea_votes, changeTypeFilter, order, now]);
  // O total e os filtros consideram todas as ideias carregadas.
  // Renderizamos apenas o primeiro lote para reduzir a altura e o custo da tela.
  const visibleRows = rows.slice(0, visibleCount);
  useEffect(() => {
    setVisibleCount(12);
  }, [statusChip, subsystemFilter, changeTypeFilter, impactFilter, query, order]);


  const openForm = (idea: Idea | 'new') => {
    const nextForm = idea === 'new'
      ? {
          title: '', description: '',
          subsystem_id: currentUser?.primary_subsystem_id
            ?? currentUser?.subsystem_ids[0] ?? '',
          change_type: '' as '' | RicTypeKey, impact_categories: [] as string[],
          estimated_cost: '', cost_links: '',
        }
      : {
          title: idea.title, description: idea.description ?? '',
          subsystem_id: idea.subsystem_id ?? '',
          // Tipo antigo não entra no formulário novo: a pessoa
          // reclassifica escolhendo um dos seis para salvar.
          change_type: ricTypeMeta(idea.change_type)?.key ?? '' as '' | RicTypeKey,
          impact_categories: (idea.impact_categories ?? [])
            .filter((benefit) => RIC_BENEFIT_OPTIONS
              .some((option) => option.key === benefit))
            .slice(0, RIC_BENEFIT_MAX),
          estimated_cost: idea.estimated_cost != null
            ? String(idea.estimated_cost) : '',
          cost_links: idea.cost_links ?? '',
        };
    setForm(nextForm);
    // Detalhes opcionais abrem sozinhos quando algo já vem
    // preenchido (F3), inclusive o subsistema que a criação herda
    // do perfil: valor preenchido nunca nasce escondido.
    setDetailsOpen(Boolean(nextForm.subsystem_id
      || nextForm.estimated_cost.trim() || nextForm.cost_links.trim()));
    setBenefitFocus(null);
    setBenefitCapNotice(false);
    setEditing(idea);
  };

  // Benefício esperado com teto de 2 (T2): o botão do terceiro
  // continua clicável para o gesto explicar o teto na linha do
  // título, em vez de botão desabilitado sem dizer nada.
  const toggleBenefit = (benefit: string) => {
    setBenefitFocus(benefit);
    if (form.impact_categories.includes(benefit)) {
      setBenefitCapNotice(false);
      setForm({
        ...form,
        impact_categories: form.impact_categories
          .filter((i) => i !== benefit),
      });
      return;
    }
    if (form.impact_categories.length >= RIC_BENEFIT_MAX) {
      setBenefitCapNotice(true);
      return;
    }
    setBenefitCapNotice(false);
    setForm({
      ...form,
      impact_categories: [...form.impact_categories, benefit],
    });
  };

  // Ideias parecidas pelo título (T2): palavras significativas em
  // comum com ideias ativas, para apoiar a existente em vez de
  // duplicar. Aviso não bloqueia: salvar mesmo assim continua aberto.
  const similarIdeas = useMemo(() => {
    if (!editing) return [];
    const stop = new Set(['para', 'com', 'sem', 'uma', 'uns', 'das', 'dos',
      'que', 'por', 'pelo', 'pela', 'como', 'mais', 'novo', 'nova',
      'criar', 'criacao', 'implementar', 'melhorar', 'sistema']);
    const tokens = (value: string) => new Set(value
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ')
      .filter((word) => word.length > 2 && !stop.has(word)));
    const mine = tokens(form.title);
    if (mine.size < 2) return [];
    const selfId = editing === 'new' ? null : editing.id;
    return active
      .filter((idea) => idea.id !== selfId
        && effectiveRicStatus(idea, now) !== 'rejeitada')
      .map((idea) => {
        const theirs = tokens(idea.title);
        const shared = [...mine].filter((word) => theirs.has(word)).length;
        return { idea, shared, ratio: shared / Math.min(mine.size, theirs.size || 1) };
      })
      .filter((row) => row.shared >= 2 && row.ratio >= 0.5)
      .sort((a, b) => b.ratio - a.ratio || b.shared - a.shared)
      .slice(0, 3)
      .map((row) => row.idea);
  }, [editing, form.title, active, now]);

  const submit = async () => {
    if (!form.title.trim()) { toast('Informe o título da ideia.', 'erro'); return; }
    if (!form.change_type) {
      toast('Escolha o tipo da ideia: o que ela entrega quando termina.', 'erro');
      return;
    }
    if (!form.description.trim()) {
      toast('Descreva a ideia respondendo à pergunta do tipo escolhido.', 'erro');
      return;
    }
    const cost = form.estimated_cost.trim()
      ? Number(form.estimated_cost.replace(',', '.'))
      : null;
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) {
      toast('Custo estimado inválido.', 'erro');
      return;
    }
    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      subsystem_id: form.subsystem_id || undefined,
      change_type: form.change_type,
      impact_categories: form.impact_categories
        .slice(0, RIC_BENEFIT_MAX) as Idea['impact_categories'],
      estimated_cost: cost,
      cost_links: form.cost_links.trim() || null,
    };
    const ok = editing === 'new'
      ? await addRecord('ideas', {
          ...payload,
          status: 'em_espera' as IdeaStatus,
          author_id: currentUser?.id,
          author_name: currentUser?.display_name ?? currentUser?.full_name,
          author_role: ricRoleOf(currentUser),
          waiting_since: new Date().toISOString(),
        })
      : await updateRecord('ideas', (editing as Idea).id, payload);
    if (ok) {
      toast(editing === 'new'
        ? 'Ideia registrada no RIC, numerada e em espera.'
        : 'Ideia atualizada.');
      setEditing(null);
    }
  };

  const submitAdopt = async () => {
    if (!adopting) return;
    if (await adoptIdea(adopting.id)) {
      toast(`Ideia Nº ${adopting.ric_number ?? 'não informado'} adotada: agora está em Desenvolvimento. Reserve a apresentação nos detalhes.`);
      setAdopting(null);
    }
  };

  const toggleVote = async (idea: Idea) => {
    if (!currentUser) return;
    const mine = data.idea_votes.find(
      (v) => v.idea_id === idea.id && v.user_id === currentUser.id);
    const ok = mine
      ? await removeRecord('idea_votes', mine.id)
      : await addRecord('idea_votes', { idea_id: idea.id, user_id: currentUser.id });
    if (ok && !mine && mode === 'demo' && ricAging(idea, now) === 'velha') {
      // Espelho demo do gatilho: apoio reativa a ideia velha.
      await updateRecord('ideas', idea.id, {
        waiting_since: new Date().toISOString(),
      });
      await addRecord('idea_events', {
        idea_id: idea.id, actor_id: currentUser.id,
        event_type: 'reativada',
        detail: 'Apoio reativou a ideia velha: o relógio dos 30 dias recomeçou.',
      });
    }
    if (ok) toast(mine ? 'Apoio retirado.' : 'Você apoiou esta ideia.');
  };

  const canEditIdea = (idea: Idea) => canModerate
    || idea.author_id === currentUser?.id
    || idea.adopter_id === currentUser?.id;
  const detailIdea = detail
    ? data.ideas.find((i) => i.id === detail.id) ?? detail
    : null;
  // Formulário enxuto (F1 a F3): tipo selecionado para a linha de
  // definição, aviso de título genérico só quando o título parece
  // vago e selo de preenchido na faixa de detalhes recolhida.
  const selectedType = ricTypeMeta(form.change_type);
  const genericTitle = ricTitleLooksGeneric(form.title);
  const detailsFilled = Boolean(form.subsystem_id
    || form.estimated_cost.trim() || form.cost_links.trim());
  // Linha do benefício: aviso de teto quando o gesto esbarra nele,
  // significado do benefício em foco ou tocado, senão o convite
  // curto com o teto. Uma linha só, na altura do título.
  const focusedBenefit = RIC_BENEFIT_OPTIONS
    .find((benefit) => benefit.key === benefitFocus);
  const benefitHelp = benefitCapNotice
    ? `Já são ${RIC_BENEFIT_MAX}: desmarque um para trocar.`
    : focusedBenefit
      ? `${focusedBenefit.label}: ${focusedBenefit.hint.toLowerCase()}.`
      : `Escolha até ${RIC_BENEFIT_MAX}, o que a ideia melhora primeiro.`;

  // Como funciona aberto ou recolhido e Cards ou Lista ficam
  // lembrados neste navegador; sem armazenamento, vale a sessão.
  useEffect(() => {
    try {
      const flow = window.localStorage.getItem('calangoverso:ric-como-funciona');
      if (flow === 'fechado') setFlowOpen(false);
      if (flow === 'aberto') setFlowOpen(true);
      const savedView = window.localStorage.getItem('calangoverso:ric-visualizacao');
      if (savedView === 'cards' || savedView === 'lista') setView(savedView);
    } catch { /* armazenamento indisponível: ficam os padrões */ }
  }, []);
  const toggleFlow = () => {
    setFlowOpen((open) => {
      try {
        window.localStorage.setItem(
          'calangoverso:ric-como-funciona', open ? 'fechado' : 'aberto');
      } catch { /* sem persistência, vale nesta sessão */ }
      return !open;
    });
  };
  const changeView = (next: 'cards' | 'lista') => {
    setView(next);
    try {
      window.localStorage.setItem('calangoverso:ric-visualizacao', next);
    } catch { /* sem persistência, vale nesta sessão */ }
  };

  // Menus do cabeçalho (Planilha) e do card fecham com Esc e clique
  // fora, no padrão do menu do cartão de tarefa.
  useEffect(() => {
    if (!planilhaOpen && !openCardMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setPlanilhaOpen(false); setOpenCardMenu(null); }
    };
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('[data-ric-menu]')) {
        setPlanilhaOpen(false); setOpenCardMenu(null);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [planilhaOpen, openCardMenu]);

  // Menu de três pontos e ações Apoiar/Adotar num lugar só: card e
  // linha da lista usam os mesmos, sem porta duplicada divergindo.
  const ideaMenu = (idea: Idea, status: IdeaStatus) => (
    (canModerate || canEditIdea(idea)) ? (
        <span className="relative" data-ric-menu>
          <button type="button"
            aria-label={`Ações da ideia ${idea.title}`}
            aria-haspopup="menu"
            aria-expanded={openCardMenu === idea.id}
            className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 text-neutral-700 transition hover:border-calango-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:border-carbon-700 dark:text-neutral-300 dark:focus-visible:ring-calango/50"
            onClick={() => setOpenCardMenu(
              openCardMenu === idea.id ? null : idea.id)}>
            <MoreVertical size={16} aria-hidden />
          </button>
          {openCardMenu === idea.id && (
            <span role="menu" aria-label={`Ações da ideia ${idea.title}`}
              className="absolute right-0 z-30 mt-1 block w-56 rounded-xl border border-neutral-200 bg-white p-1.5 shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
              {canEditIdea(idea) && (
                <button type="button" role="menuitem"
                  className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                  onClick={() => { setOpenCardMenu(null); openForm(idea); }}>
                  <Pencil size={15} aria-hidden /> Editar ideia
                </button>
              )}
              {canModerate && (
                <label className="block px-3 py-2 text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                  Status (moderação)
                  <select
                    aria-label={`Status do RIC ${idea.ric_number ?? ''}: ${idea.title}`}
                    className="mt-1 min-h-10 w-full rounded-md border border-neutral-300 bg-white px-1.5 py-1.5 text-sm font-normal normal-case tracking-normal text-neutral-900 dark:border-carbon-700 dark:bg-carbon-850 dark:text-neutral-100"
                    value={status}
                    onChange={async (e) => {
                      const next = e.target.value as IdeaStatus;
                      const patch = {
                        status: next === 'velha' ? 'velha' as IdeaStatus : next,
                        ...(next === 'em_espera'
                          ? { waiting_since: new Date().toISOString() }
                          : {}),
                      };
                      if (await updateRecord('ideas', idea.id, patch)) {
                        toast(`Status atualizado para ${RIC_STATUS_LABELS[next]}.`);
                        setOpenCardMenu(null);
                      }
                    }}>
                    {Object.entries(RIC_STATUS_LABELS)
                      .filter(([v]) => canTransitionRic(idea.status, v as IdeaStatus)
                        || v === status)
                      .map(([v, l]) => (
                        <option key={v} value={v}>{l}</option>
                      ))}
                  </select>
                </label>
              )}
              {canEditIdea(idea) && (
                <button type="button" role="menuitem"
                  className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-400"
                  onClick={() => { setOpenCardMenu(null); setConfirmDelete(idea); }}>
                  <Trash2 size={15} aria-hidden /> Excluir ideia
                </button>
              )}
            </span>
          )}
      </span>
    ) : null
  );
  const ideaActions = (idea: Idea, votes: { id: string }[], mine: boolean) => (
    <>
      <button type="button" aria-pressed={mine}
        onClick={() => void toggleVote(idea)}
        className={`inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold transition ${
          mine
            ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-black'
            : 'border border-neutral-300 text-neutral-700 hover:border-calango-dark dark:border-carbon-700 dark:text-neutral-300'
        }`}>
        <ThumbsUp size={15} aria-hidden /> Apoiar ({votes.length})
      </button>
      {currentUser && canAdoptRicIdea(idea, now) && (
        <button type="button" onClick={() => setAdopting(idea)}
          className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-calango px-3 py-1.5 text-sm font-bold text-yellow-800 transition hover:bg-neutral-900 hover:text-white dark:text-calango dark:hover:bg-neutral-100 dark:hover:text-black">
          <HandHeart size={15} aria-hidden /> Adotar ideia
        </button>
      )}
    </>
  );

  // Metadados em itens separados, num lugar só para lista e card:
  // autor, data, custo, checklist e adotante em ordem fixa, com
  // quebra apenas entre itens. Autor longo trunca com o nome
  // completo no title e no detalhe.
  const ideaMeta = (idea: Idea, status: IdeaStatus,
    checklistDone: number, checklistLength: number) => {
    const author = idea.author_name ?? names.member(idea.author_id);
    return (
      <p className="ric-meta text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        <span className="ric-meta-item ric-meta-autor" title={author}>
          {author}
        </span>
        <span className="ric-meta-item">{fmtDate(idea.created_at)}</span>
        {idea.estimated_cost != null && (
          <span className="ric-meta-item">
            custo estimado {fmtMoney(idea.estimated_cost)}
          </span>
        )}
        {(status === 'desenvolvimento' || status === 'execucao') && (
          <span className="ric-meta-item">
            checklist {checklistDone}/{checklistLength}
          </span>
        )}
        {idea.adopter_name && (
          <span className="ric-meta-item">
            adotada por {idea.adopter_name}
          </span>
        )}
      </p>
    );
  };

  // Cabeçalho do bloco quando a ordenação agrupa por tipo (T3):
  // aparece na troca de tipo dentro do lote visível, com a contagem
  // do recorte inteiro daquele tipo.
  const groupHeader = (idea: Idea, index: number, cls: string) => {
    if (order !== 'tipo') return null;
    const key = ricTypeMeta(idea.change_type)?.key ?? 'sem_tipo';
    const previous = visibleRows[index - 1];
    const previousKey = previous
      ? ricTypeMeta(previous.change_type)?.key ?? 'sem_tipo' : null;
    if (key === previousKey) return null;
    const count = rows.filter((row) =>
      (ricTypeMeta(row.change_type)?.key ?? 'sem_tipo') === key).length;
    return (
      <h3 className={cls}>
        {idea.change_type
          ? RIC_CHANGE_TYPE_SHORT_LABELS[idea.change_type]
          : 'Sem tipo'}
        <span className="font-semibold text-neutral-600 dark:text-neutral-400">
          {' '}({count} {count === 1 ? 'ideia' : 'ideias'})
        </span>
      </h3>
    );
  };

  return (
    <div>
      <PageHeader
        {...tabHeader('ideias', 'ideias')}
        eyebrow={(
          <span className="mb-1.5 inline-flex rounded-full border border-neutral-300 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:border-carbon-600 dark:text-neutral-400">
            {season ? seasonLabel(season) : 'sem temporada atual'}
          </span>
        )}
        actions={currentUser && (
          <>
            {canModerate && (
              <div className="relative" data-ric-menu>
                <button type="button" className={btnGhost}
                  aria-haspopup="menu" aria-expanded={planilhaOpen}
                  onClick={() => setPlanilhaOpen((v) => !v)}>
                  Planilha
                  <ChevronDown size={15} aria-hidden
                    className={`transition-transform ${planilhaOpen ? 'rotate-180' : ''}`} />
                </button>
                {planilhaOpen && (
                  <div role="menu" aria-label="Planilha do RIC"
                    className="absolute right-0 z-30 mt-1 w-64 rounded-xl border border-neutral-200 bg-white p-1.5 shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
                    <button type="button" role="menuitem"
                      className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                      onClick={() => { setPlanilhaOpen(false); setImportOpen(true); }}>
                      <Upload size={15} aria-hidden /> Importar planilha
                    </button>
                    <button type="button" role="menuitem"
                      disabled={ideasFailed}
                      title={ideasFailed
                        ? 'Leitura das ideias falhou: recarregue a página antes de exportar.'
                        : ideasPartial
                          ? 'Leitura parcial das ideias: o arquivo sai com o que está carregado.'
                          : 'Baixar a planilha do RIC atualizada, no molde antigo.'}
                      className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-carbon-800"
                      onClick={() => { setPlanilhaOpen(false); exportRicSpreadsheet(); }}>
                      <Download size={15} aria-hidden /> Exportar planilha
                      {ideasPartial ? ' (parcial)' : ''}
                    </button>
                    {(ideasFailed || ideasPartial) && (
                      <p className="px-3 py-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                        {ideasFailed
                          ? 'Leitura das ideias falhou: recarregue a página antes de exportar.'
                          : 'Leitura parcial: o arquivo sai com o que está carregado.'}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
            <button type="button" className={btnPrimary}
              onClick={() => openForm('new')}>
              <Plus size={16} aria-hidden /> Nova ideia
            </button>
          </>
        )}
      />

      {/* Como funciona o RIC no topo da aba, fácil de ver sem
          empurrar a lista: resumo sempre visível, passos em grade
          compacta e recolhível com estado lembrado. O Drive fica
          ao lado, só como arquivo histórico. */}
      <div className={`${cardCls} mb-4`}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
          <button type="button" aria-expanded={flowOpen}
            onClick={toggleFlow}
            className="flex min-h-10 min-w-56 flex-1 items-center gap-2 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50">
            <span className="min-w-0">
              <span className="block text-sm font-bold">Como funciona o RIC</span>
              <span className="block text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                Fonte única: submissão, adoção, apresentação e decisão acontecem aqui dentro.
              </span>
            </span>
            <ChevronDown size={16} aria-hidden
              className={`ml-auto shrink-0 transition-transform ${flowOpen ? 'rotate-180' : ''}`} />
          </button>
          {RIC_BUTTONS.map((button) => (
            <a key={button.label} href={button.href}
              target="_blank" rel="noopener noreferrer"
              title="Pasta de materiais antigos no Drive, só arquivo histórico"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-bold text-neutral-800 transition hover:border-neutral-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:border-carbon-700 dark:text-neutral-100 dark:focus-visible:ring-calango/50">
              {button.label}
              <span className="hidden text-xs font-semibold text-neutral-600 dark:text-neutral-400 sm:inline">
                arquivo histórico
              </span>
              <ExternalLink size={14} aria-hidden />
            </a>
          ))}
        </div>
        {flowOpen && (
          <ol className="grid gap-3 border-t border-neutral-100 px-4 py-3 dark:border-carbon-800 sm:grid-cols-2 xl:grid-cols-5">
            {RIC_FLOW_STEPS.map((step, index) => (
              <li key={step.title} className="flex min-w-0 gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-xs font-bold text-white dark:bg-neutral-100 dark:text-black">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold leading-snug">{step.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {step.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* Quatro números de fila e alerta (V1): Ativas e Implementadas
          moram nos chips da lista, com contagem, num lugar só. */}
      <IndicatorStrip
        label="Ideias por status"
        items={[
          {
            label: 'Em espera', value: countByStatus('em_espera'),
            tone: countByStatus('em_espera') ? 'yellow' : 'neutral',
            active: statusChip === 'em_espera',
            onClick: () => setStatusChip('em_espera'),
          },
          {
            label: 'Desenvolvimento', value: countByStatus('desenvolvimento'),
            active: statusChip === 'desenvolvimento',
            onClick: () => setStatusChip('desenvolvimento'),
          },
          {
            label: 'Execução', value: countByStatus('execucao'),
            tone: countByStatus('execucao') ? 'green' : 'neutral',
            active: statusChip === 'execucao',
            onClick: () => setStatusChip('execucao'),
          },
          {
            label: 'Velhas', value: countByStatus('velha'),
            tone: countByStatus('velha') ? 'red' : 'neutral',
            hint: '30 dias em espera sem evoluir',
            active: statusChip === 'velha',
            onClick: () => setStatusChip('velha'),
          },
        ]}
      />

      <SectionBlock title="Lista do RIC">
        {/* Fileira única de chips de status com contagem (V1), com
            aviso de envelhecimento e pauta como chips (V3). */}
        <div className="mb-3 flex flex-wrap gap-1.5" role="group"
          aria-label="Filtrar ideias por status">
          {([
            ['ativas', `Todas as ativas (${active.length})`],
            ['em_espera', `Em espera (${countByStatus('em_espera')})`],
            ['desenvolvimento', `Desenvolvimento (${countByStatus('desenvolvimento')})`],
            ['execucao', `Execução (${countByStatus('execucao')})`],
            ['velha', `Velhas (${countByStatus('velha')})`],
            ['implementada', `Implementadas (${implemented.length})`],
            ['rejeitada', `Rejeitadas (${countByStatus('rejeitada')})`],
          ] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={statusChip === key}
              onClick={() => setStatusChip(key)}
              className={`${chipCls(statusChip === key)} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}>
              {label}
            </button>
          ))}
          {agingWarning.length > 0 && (
            <button type="button" aria-pressed={statusChip === 'aviso'}
              title="A partir de 25 dias em espera. Apoiar ou adotar recomeça o relógio dos 30 dias."
              onClick={() => setStatusChip('aviso')}
              className={`density-target inline-flex min-h-10 max-w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-bold leading-snug transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${
                statusChip === 'aviso'
                  ? 'border-amber-600 bg-amber-500/20 text-amber-800 dark:text-amber-300'
                  : 'border-amber-500/60 text-amber-700 hover:border-amber-600 dark:text-amber-400'
              }`}>
              Perto de virar Velha ({agingWarning.length})
            </button>
          )}
          {pauta.length > 0 && (
            <button type="button" aria-pressed={statusChip === 'pauta'}
              onClick={() => setStatusChip('pauta')}
              className={`${chipCls(statusChip === 'pauta')} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}>
              Na pauta ({pauta.length})
            </button>
          )}
        </div>
        {/* Tipo visível com contagem do recorte (T3), fora do Mais
            filtros: clicar num tipo mostra a fila de quem tria ele.
            Sem tipo aparece enquanto houver ideia sem classificação. */}
        <div className="mb-3 flex flex-wrap gap-1.5" role="group"
          aria-label="Filtrar ideias por tipo">
          <button type="button" aria-pressed={!changeTypeFilter}
            onClick={() => setChangeTypeFilter('')}
            className={`${chipCls(!changeTypeFilter)} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}>
            Todos os tipos ({baseRows.length})
          </button>
          {RIC_TYPE_OPTIONS.map((type) => (
            <button key={type.key} type="button"
              aria-pressed={changeTypeFilter === type.key}
              title={type.example}
              onClick={() => setChangeTypeFilter(
                changeTypeFilter === type.key ? '' : type.key)}
              className={`${chipCls(changeTypeFilter === type.key)} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}>
              <span aria-hidden
                className={`h-2 w-2 shrink-0 rounded-full ${type.pillCls}`} />
              {type.short} ({typeCount(type.key)})
            </button>
          ))}
          {typeCount('sem_tipo') > 0 && (
            <button type="button"
              aria-pressed={changeTypeFilter === 'sem_tipo'}
              title="Ideias ainda sem tipo declarado, aguardando classificação"
              onClick={() => setChangeTypeFilter(
                changeTypeFilter === 'sem_tipo' ? '' : 'sem_tipo')}
              className={`${chipCls(changeTypeFilter === 'sem_tipo')} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}>
              Sem tipo ({typeCount('sem_tipo')})
            </button>
          )}
          {canModerate && classificationCount > 0 && (
            <button type="button" aria-pressed={classificationQueue}
              title="Recorte da moderação: ideias ativas sem tipo ou sem benefício declarado"
              onClick={() => {
                setClassificationQueue((v) => !v);
                setStatusChip('ativas');
                setChangeTypeFilter('');
                setVisibleCount(12);
              }}
              className={`${chipCls(classificationQueue)} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}>
              Fila de classificação ({classificationCount})
            </button>
          )}
        </div>
        {pauta.length > 0 && (
          <p className="mb-3 text-sm text-neutral-600 dark:text-neutral-400">
            Próxima apresentação:{' '}
            <button type="button"
              className="font-bold text-neutral-800 underline decoration-calango-dark decoration-2 underline-offset-2 hover:text-neutral-950 dark:text-neutral-100 dark:hover:text-white"
              onClick={() => setDetail(pauta[0].idea)}>
              {fmtDateTime(pauta[0].event!.starts_at)} · RIC nº{' '}
              {pauta[0].idea.ric_number ?? 's/n'}: {pauta[0].idea.title}
            </button>
          </p>
        )}
        <FilterBar
          query={query}
          onQuery={setQuery}
          placeholder="Buscar por Nº, título, autor…"
          searchLabel="Buscar ideias do RIC"
          count={`${rows.length} ${rows.length === 1 ? 'ideia' : 'ideias'}`}
        >
          <select aria-label="Filtrar por subsistema" value={subsystemFilter}
            onChange={(e) => setSubsystemFilter(e.target.value)}
            className="min-h-10 rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm text-neutral-900 dark:border-carbon-700 dark:bg-carbon-850 dark:text-neutral-100">
            <option value="">Todos os subsistemas</option>
            {data.subsystems.map((sub) => (
              <option key={sub.id} value={sub.id}>{sub.name}</option>
            ))}
          </select>
          <select aria-label="Ordenar ideias do RIC" value={order}
            onChange={(e) => setOrder(e.target.value as typeof order)}
            className="min-h-10 rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm text-neutral-900 dark:border-carbon-700 dark:bg-carbon-850 dark:text-neutral-100">
            <option value="recentes">Mais recentes</option>
            <option value="apoiadas">Mais apoiadas</option>
            <option value="velha">Perto de virar Velha</option>
            <option value="numero">Número do RIC</option>
            <option value="tipo">Agrupar por tipo</option>
          </select>
          <button type="button" aria-expanded={moreFilters}
            onClick={() => setMoreFilters((v) => !v)}
            className={`${chipCls(moreFilters || Boolean(impactFilter))} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}>
            Mais filtros
            {impactFilter ? ' (1)' : ''}
            <ChevronDown size={15} aria-hidden
              className={`transition-transform ${moreFilters ? 'rotate-180' : ''}`} />
          </button>
          {moreFilters && (
            <select aria-label="Filtrar por benefício esperado" value={impactFilter}
              onChange={(e) => setImpactFilter(e.target.value)}
              className="min-h-10 rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm text-neutral-900 dark:border-carbon-700 dark:bg-carbon-850 dark:text-neutral-100">
              <option value="">Todos os benefícios</option>
              {RIC_BENEFIT_OPTIONS.map((benefit) => (
                <option key={benefit.key} value={benefit.key}>{benefit.label}</option>
              ))}
            </select>
          )}
          <div className="flex flex-wrap gap-1.5" role="group"
            aria-label="Visualização das propostas do RIC">
            {([['cards', 'Cards', LayoutGrid], ['lista', 'Lista', List]] as const).map(([key, label, Icon]) => (
              <button key={key} type="button" aria-pressed={view === key}
                onClick={() => changeView(key)}
                className={`${chipCls(view === key)} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}>
                <Icon size={15} aria-hidden /> {label}
              </button>
            ))}
          </div>
        </FilterBar>

        {rows.length === 0 ? (
          <CompactEmpty
            title={statusChip === 'implementada'
              ? 'Nenhuma ideia implementada ainda'
              : 'Nenhuma ideia encontrada neste recorte'}
            action={(query || statusChip !== 'ativas' || subsystemFilter
              || changeTypeFilter || impactFilter || classificationQueue) ? (
              <button type="button" className={btnGhost}
                onClick={() => {
                  setQuery(''); setStatusChip('ativas'); setSubsystemFilter('');
                  setChangeTypeFilter(''); setImpactFilter('');
                  setClassificationQueue(false);
                }}>
                Limpar filtros
              </button>
              ) : undefined}
          />
        ) : view === 'lista' ? (
          <div className={`ric-lista ${cardCls} divide-y divide-neutral-100 px-3.5 dark:divide-carbon-800${
            visibleRows.some((idea) => canModerate || canEditIdea(idea))
              ? '' : ' ric-lista-sem-menu'}`}>
            {/* Cabeçalho fino de colunas, só na grade completa (L1). */}
            <div aria-hidden
              className="ric-lista-cabecalho border-b border-neutral-100 py-2 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:border-carbon-800 dark:text-neutral-400">
              <span className="ric-zona-numero text-center">Nº</span>
              <span className="ric-zona-ideia">Ideia</span>
              <span className="ric-zona-estado">Estado</span>
              <span className="ric-zona-acoes">Ações</span>
              <span className="ric-zona-menu" />
            </div>
            {visibleRows.map((idea) => {
              const votes = votesOf(idea.id);
              const mine = currentUser
                ? votes.some((v) => v.user_id === currentUser.id)
                : false;
              const status = effectiveRicStatus(idea, now);
              const waitingDays = ricWaitingDays(idea, now);
              const aging = ricAging(idea, now);
              const checklist = ricChecklist(idea, data.idea_attachments);
              const checklistDone = checklist.filter((item) => item.done).length;
              return (
                <Fragment key={idea.id}>
                {groupHeader(idea, visibleRows.indexOf(idea),
                  'border-b border-neutral-100 pb-1 pt-4 text-sm font-bold uppercase tracking-wide first:pt-2 dark:border-carbon-800')}
                <article key={idea.id} className="ric-lista-linha py-3">
                  <span className="ric-zona-numero">
                    <span className="flex w-full items-center justify-center rounded-md bg-neutral-900 px-1 py-0.5 text-xs font-bold tabular-nums text-white dark:bg-neutral-100 dark:text-black">
                      Nº {idea.ric_number ?? 's/n'}
                    </span>
                  </span>
                  <div className="ric-zona-ideia">
                    <h3 className="text-base font-semibold leading-tight text-neutral-900 dark:text-neutral-50">
                      <button type="button" title={idea.title}
                        onClick={() => setDetail(idea)}
                        className="line-clamp-2 min-h-10 w-full text-left transition hover:text-yellow-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:hover:text-calango dark:focus-visible:ring-calango/50">
                        {idea.title}
                      </button>
                    </h3>
                    {ideaMeta(idea, status, checklistDone, checklist.length)}
                  </div>
                  <span className="ric-zona-classificacao flex flex-wrap items-start gap-1.5">
                    <SubsystemChip subsystemId={idea.subsystem_id} />
                    <RicTypePill value={idea.change_type} />
                  </span>
                  <span className="ric-zona-estado flex flex-col items-start gap-1">
                    <Pill tone={RIC_PILL_TONE[status]}>{RIC_STATUS_LABELS[status]}</Pill>
                    {aging === 'aviso' && (
                      <span className="inline-flex rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold leading-snug text-amber-700 dark:text-amber-400">
                        {waitingDays} dias em espera
                      </span>
                    )}
                    {status === 'velha' && idea.status === 'em_espera' && (
                      <Pill tone="red">{waitingDays} dias em espera</Pill>
                    )}
                  </span>
                  <span className="ric-zona-acoes ric-lista-acoes">
                    {ideaActions(idea, votes, mine)}
                  </span>
                  <span className="ric-zona-menu">
                    {ideaMenu(idea, status)}
                  </span>
                </article>
                </Fragment>
              );
            })}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleRows.map((idea) => {
              const votes = votesOf(idea.id);
              const mine = currentUser
                ? votes.some((v) => v.user_id === currentUser.id)
                : false;
              const status = effectiveRicStatus(idea, now);
              const waitingDays = ricWaitingDays(idea, now);
              const aging = ricAging(idea, now);
              const checklist = ricChecklist(idea, data.idea_attachments);
              const checklistDone = checklist.filter((item) => item.done).length;
              const impacts = idea.impact_categories ?? [];
              return (
                <Fragment key={idea.id}>
                {groupHeader(idea, visibleRows.indexOf(idea),
                  'col-span-full pt-2 text-sm font-bold uppercase tracking-wide first:pt-0')}
                <article key={idea.id}
                  className={`${cardCls} flex min-w-0 flex-col p-3.5`}>
                  <div className="flex items-start gap-2">
                    <span className="inline-flex shrink-0 rounded-md bg-neutral-900 px-2 py-0.5 text-xs font-bold text-white dark:bg-neutral-100 dark:text-black">
                      Nº {idea.ric_number ?? 's/n'}
                    </span>
                    <span className="ml-auto flex shrink-0 items-center gap-1.5">
                      <Pill tone={RIC_PILL_TONE[status]}>{RIC_STATUS_LABELS[status]}</Pill>
                      {ideaMenu(idea, status)}
                    </span>
                  </div>
                  <h3 className="mt-2 font-title text-lg leading-tight text-neutral-900 dark:text-neutral-50">
                    <button type="button" title={idea.title}
                      onClick={() => setDetail(idea)}
                      className="line-clamp-2 min-h-10 text-left transition hover:text-yellow-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:hover:text-calango dark:focus-visible:ring-calango/50">
                      {idea.title}
                    </button>
                  </h3>
                  {idea.description && (
                    <p className="mt-1 line-clamp-2 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                      {idea.description}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <SubsystemChip subsystemId={idea.subsystem_id} />
                    <RicTypePill value={idea.change_type} />
                    {impacts.slice(0, 2).map((impact) => (
                      <Pill key={impact} tone="neutral">
                        {ricBenefitLabel(impact)}
                      </Pill>
                    ))}
                    {impacts.length > 2 && (
                      <span title={impacts.slice(2)
                        .map((impact) => ricBenefitLabel(impact)).join(', ')}>
                        <Pill tone="neutral">+{impacts.length - 2}</Pill>
                      </span>
                    )}
                    {aging === 'aviso' && (
                      <span className="inline-flex rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold leading-snug text-amber-700 dark:text-amber-400">
                        {waitingDays} dias em espera
                      </span>
                    )}
                    {status === 'velha' && idea.status === 'em_espera' && (
                      <Pill tone="red">{waitingDays} dias em espera</Pill>
                    )}
                  </div>
                  <div className="mt-2">
                    {ideaMeta(idea, status, checklistDone, checklist.length)}
                  </div>
                  <div className="min-h-3 flex-1" aria-hidden />
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2 border-t border-neutral-100 pt-3 dark:border-carbon-800">
                    {ideaActions(idea, votes, mine)}
                  </div>
                </article>
                </Fragment>
              );
            })}
          </div>
        )}
        {rows.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-neutral-600 dark:text-neutral-400" aria-live="polite">
              Exibindo {visibleRows.length} de {rows.length} ideias do recorte
            </p>
            {visibleRows.length < rows.length && (
              <button type="button" className={btnGhost}
                onClick={() => setVisibleCount((count) => count + 12)}>
                Mostrar mais ideias
              </button>
            )}
          </div>
        )}
      </SectionBlock>

      {/* Formulário enxuto (F1 a F3): modal largo, obrigatório no
          topo, benefício visível, opcionais recolhidos e ações
          estáticas no fim. Nenhuma regra mudou. */}
      <Modal open={editing !== null} onClose={() => setEditing(null)} wide
        title={editing === 'new'
          ? 'Nova ideia no RIC'
          : `Editar ideia Nº do RIC ${(editing as Idea)?.ric_number ?? 'não informado'}`}>
        <div className="space-y-3">
          <Field label="Nome da ideia *">
            <input className={inputCls} value={form.title}
              placeholder="Ex.: Criação de documento de capacitação padronizado por subsistema"
              onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          {genericTitle && (
            <p className="-mt-1.5 text-xs text-neutral-600 dark:text-neutral-400">
              Evite ideia genérica. Em vez de melhorar capacitação, nomeie a
              entrega concreta que a equipe vai executar.
            </p>
          )}
          {similarIdeas.length > 0 && (
            <div role="status"
              className="rounded-lg border border-amber-500/60 bg-amber-500/10 px-3 py-2 text-sm">
              <p className="font-bold text-amber-800 dark:text-amber-300">
                Já existe ideia parecida ativa. Vale apoiar a existente?
              </p>
              <ul className="mt-1 space-y-0.5">
                {similarIdeas.map((idea) => (
                  <li key={idea.id}>
                    <button type="button" onClick={() => setDetail(idea)}
                      className="min-h-10 break-words text-left font-semibold text-neutral-800 underline decoration-amber-600 decoration-2 underline-offset-2 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 dark:text-neutral-100 dark:hover:text-white">
                      RIC nº {idea.ric_number ?? 's/n'}: {idea.title}
                    </button>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Se a sua é outra entrega, salve mesmo assim pelo botão abaixo.
              </p>
            </div>
          )}
          <fieldset aria-describedby={typeHelpId}>
            <legend className="mb-1.5 text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
              Tipo da ideia, o que ela entrega *
            </legend>
            {editing !== 'new' && editing
              && !ricTypeMeta((editing as Idea).change_type)
              && (editing as Idea).change_type && (
              <p className="mb-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
                Esta ideia tinha o tipo antigo{' '}
                {ricTypeLabel((editing as Idea).change_type)}. Escolha um
                dos seis tipos novos para salvar.
              </p>
            )}
            {/* Tipo compacto (F2): uma linha por botão, ponto de cor
                e nome, três colunas no modal largo e duas no
                celular. A definição mora na linha abaixo, só a do
                selecionado, e no título de cada botão. */}
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {RIC_TYPE_OPTIONS.map((type) => {
                const selected = form.change_type === type.key;
                return (
                  <button key={type.key} type="button" aria-pressed={selected}
                    title={type.example}
                    onClick={() => setForm({ ...form, change_type: type.key })}
                    className={`flex min-h-10 items-center gap-1.5 rounded-lg border px-3 py-2 text-left text-sm font-bold leading-snug transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50 ${
                      selected
                        ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-black'
                        : 'border-neutral-300 text-neutral-700 hover:border-calango-dark dark:border-carbon-700 dark:text-neutral-300'
                    }`}>
                    <span aria-hidden
                      className={`h-2 w-2 shrink-0 rounded-full ${type.dotCls}`} />
                    <span className="break-normal">{type.label}</span>
                  </button>
                );
              })}
            </div>
            <p id={typeHelpId}
              className="mt-1.5 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              {selectedType ? (
                <>
                  <strong className="text-neutral-800 dark:text-neutral-200">
                    {selectedType.label}:
                  </strong>{' '}
                  {selectedType.example}
                </>
              ) : RIC_CHANGE_TYPE_HELP}
            </p>
          </fieldset>
          <Field label="Descrição *">
            <textarea rows={4} className={inputCls} value={form.description}
              placeholder={selectedType
                ? selectedType.guide
                : 'Escolha o tipo acima e responda à pergunta dele aqui.'}
              onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          {/* Benefício em grade de três colunas e duas linhas no
              modal largo, duas colunas no celular: seis colunas
              partiam Performance, Qualidade, Formação e
              Visibilidade no meio. Nome inteiro sem quebra, ícone
              e visto no fluxo, significado curto na linha do
              título ao passar, focar ou tocar, vagas do teto ao
              lado e aviso de teto nascido do gesto de marcar o
              terceiro. Selecionado é amarelo com visto, diferente
              do tipo, que é escolha única. */}
          <fieldset aria-describedby={benefitHelpId}>
            <legend className="mb-1 flex w-full items-center gap-2 text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
              <span className="shrink-0">
                Benefício esperado{' '}
                <span className="font-semibold normal-case tracking-normal">
                  (opcional)
                </span>
              </span>
              <span id={benefitHelpId} aria-live="polite"
                className={`hidden min-w-0 flex-1 truncate text-right text-xs normal-case tracking-normal sm:block ${
                  benefitCapNotice
                    ? 'font-bold text-amber-700 dark:text-amber-400'
                    : 'font-semibold text-neutral-600 dark:text-neutral-400'
                }`}>
                {benefitHelp}
              </span>
              <span aria-hidden className="ml-auto flex shrink-0 items-center gap-1 sm:ml-0">
                {Array.from({ length: RIC_BENEFIT_MAX }, (_, slot) => (
                  <span key={slot}
                    className={`h-2 w-2 rounded-full border ${
                      slot < form.impact_categories.length
                        ? 'border-calango-dark bg-calango'
                        : 'border-neutral-400 dark:border-carbon-500'
                    }`} />
                ))}
                <span className="ml-0.5 text-xs font-bold normal-case tracking-normal">
                  {form.impact_categories.length}/{RIC_BENEFIT_MAX}
                </span>
              </span>
              <span className="sr-only">
                {form.impact_categories.length} de {RIC_BENEFIT_MAX} escolhidos
              </span>
            </legend>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {RIC_BENEFIT_OPTIONS.map((benefit) => {
                const selected = form.impact_categories.includes(benefit.key);
                const full = !selected
                  && form.impact_categories.length >= RIC_BENEFIT_MAX;
                const Icon = RIC_BENEFIT_ICONS[benefit.key];
                return (
                  <button key={benefit.key} type="button" aria-pressed={selected}
                    aria-disabled={full || undefined}
                    title={`${benefit.label}: ${benefit.hint.toLowerCase()}.`}
                    onMouseEnter={() => setBenefitFocus(benefit.key)}
                    onFocus={() => setBenefitFocus(benefit.key)}
                    onClick={() => toggleBenefit(benefit.key)}
                    className={`flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-bold leading-tight transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50 ${
                      selected
                        ? 'border-calango-dark bg-calango text-black'
                        : full
                          ? 'border-neutral-200 text-neutral-600 hover:border-amber-500 dark:border-carbon-800 dark:text-neutral-400'
                          : 'border-neutral-300 text-neutral-700 hover:border-calango-dark dark:border-carbon-700 dark:text-neutral-300'
                    }`}>
                    <Icon size={15} aria-hidden className="shrink-0" />
                    <span className="whitespace-nowrap">{benefit.label}</span>
                    {/* Visto no fluxo, com vaga reservada sempre:
                        absoluto cobria a última letra e, sem vaga,
                        marcar empurrava o nome. */}
                    <span aria-hidden className="flex w-[13px] shrink-0 justify-center">
                      {selected && <Check size={13} strokeWidth={3} />}
                    </span>
                    <span className="sr-only">: {benefit.hint}</span>
                  </button>
                );
              })}
            </div>
            {(benefitCapNotice || benefitFocus) && (
              <p aria-live="polite"
                className={`mt-1 text-xs sm:hidden ${
                  benefitCapNotice
                    ? 'font-bold text-amber-700 dark:text-amber-400'
                    : 'font-semibold text-neutral-600 dark:text-neutral-400'
                }`}>
                {benefitHelp}
              </p>
            )}
          </fieldset>
          {/* Opcionais agrupados numa faixa só (F3): a faixa declara
              o opcional uma vez e abre sozinha quando algo já vem
              preenchido. Recolher na mão com valor dentro deixa o
              selo de preenchido à vista. */}
          <div className="rounded-lg border border-neutral-200 dark:border-carbon-800">
            <button type="button" aria-expanded={detailsOpen}
              aria-controls={detailsId}
              onClick={() => setDetailsOpen((open) => !open)}
              className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm font-bold text-neutral-700 transition hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:text-neutral-300 dark:hover:text-white dark:focus-visible:ring-calango/50">
              <span>
                Detalhes opcionais: subsistema, custo e links
                {!detailsOpen && detailsFilled && (
                  <span className="ml-2 rounded-full border border-neutral-300 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-neutral-600 dark:border-carbon-600 dark:text-neutral-300">
                    preenchido
                  </span>
                )}
              </span>
              <ChevronDown size={16} aria-hidden
                className={`shrink-0 transition ${detailsOpen ? 'rotate-180' : ''}`} />
            </button>
            {detailsOpen && (
              <div id={detailsId}
                className="grid gap-3 border-t border-neutral-200 px-3 py-3 dark:border-carbon-800 sm:grid-cols-2">
                <Field label="Subsistema">
                  <select className={inputCls} value={form.subsystem_id}
                    onChange={(e) => setForm({ ...form, subsystem_id: e.target.value })}>
                    <option value="">Geral</option>
                    {data.subsystems.map((sub) => (
                      <option key={sub.id} value={sub.id}>{sub.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Custo estimado (R$)">
                  <input inputMode="decimal" className={inputCls}
                    value={form.estimated_cost}
                    onChange={(e) => setForm({ ...form, estimated_cost: e.target.value })} />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Links do que precisa comprar">
                    <textarea rows={2} className={inputCls} value={form.cost_links}
                      placeholder="Um link por linha"
                      onChange={(e) => setForm({ ...form, cost_links: e.target.value })} />
                  </Field>
                </div>
              </div>
            )}
          </div>
          {editing === 'new' && (
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Autor e cargo vêm do seu perfil ({currentUser?.display_name ?? currentUser?.full_name ?? ''}, {RIC_ROLE_LABELS[ricRoleOf(currentUser)]}). A ideia nasce numerada e em espera; materiais entram nos detalhes.
            </p>
          )}
          {/* Ações estáticas no fim do formulário: o sticky da F3
              flutuava acima da base do painel e cobria os campos
              de baixo durante a rolagem. Sem sticky, o rodapé só
              aparece depois do último campo, como nos outros
              modais. */}
          <div className="flex justify-end gap-2 border-t border-neutral-200 pt-3 dark:border-carbon-800">
            <button type="button" className={btnGhost}
              onClick={() => setEditing(null)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={submit}>
              {similarIdeas.length > 0 ? 'Salvar mesmo assim' : 'Salvar'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={adopting !== null} onClose={() => setAdopting(null)}
        title="Adotar ideia">
        {adopting && (
          <div className="space-y-3">
            <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
              Você, {currentUser?.display_name ?? currentUser?.full_name}
              {' '}({RIC_ROLE_LABELS[ricRoleOf(currentUser)]}), adota a ideia{' '}
              <strong>{adopting.title}</strong> (Nº {adopting.ric_number ?? 's/n'})
              e ela passa para Desenvolvimento na hora. Depois, preencha o
              template e reserve a apresentação nos detalhes.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className={btnGhost}
                onClick={() => setAdopting(null)}>Cancelar</button>
              <button type="button" className={btnPrimary} onClick={submitAdopt}>
                Adotar ideia
              </button>
            </div>
          </div>
        )}
      </Modal>

      {detailIdea && (
        <RicIdeaDetail
          key={detailIdea.id}
          idea={detailIdea}
          canModerate={canModerate}
          canDecide={canDecide}
          onClose={() => setDetail(null)}
          onOpenIdea={(idea) => setDetail(idea)}
        />
      )}
      {importOpen && <RicImportModal onClose={() => setImportOpen(false)} />}

      <Modal open={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)} title="Excluir ideia?">
        <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
          Esta ação remove a ideia Nº do RIC{' '}
          {confirmDelete?.ric_number ?? 'não informado'}, os apoios, o
          histórico e os materiais dela. Para só tirar de circulação, use
          o status Velha ou Rejeitada; concluída, Implementada.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={btnGhost}
            onClick={() => setConfirmDelete(null)}>Cancelar</button>
          <button type="button"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-red-700"
            onClick={async () => {
              if (confirmDelete
                && await removeRecord('ideas', confirmDelete.id)) {
                toast('Ideia excluída.');
              }
              setConfirmDelete(null);
            }}>
            Excluir
          </button>
        </div>
      </Modal>
    </div>
  );
}


const REMINDER_STATE_TONE: Record<ReminderState, 'red' | 'yellow' | 'neutral' | 'green'> = {
  vencido: 'red',
  hoje: 'yellow',
  futuro: 'neutral',
  feito: 'green',
};

// Faixa lateral do card com a cor da função do estado: vermelho
// vencido, amarelo hoje, neutro futuro, verde feito.
const REMINDER_STATE_BORDER: Record<ReminderState, string> = {
  vencido: 'border-l-4 border-l-red-500',
  hoje: 'border-l-4 border-l-calango',
  futuro: 'border-l-4 border-l-neutral-300 dark:border-l-carbon-600',
  feito: 'border-l-4 border-l-emerald-500',
};

export function LembretesModule() {
  const { data, currentUser, addRecord, updateRecord, removeRecord, toast } = useHub();
  const [filter, setFilter] = useState<'pendentes' | 'feitos' | 'todos'>('pendentes');
  const [focus, setFocus] = useState<'' | 'vencidos' | 'hoje' | 'semana'>('');
  const [view, setView] = useState<'cards' | 'lista'>('cards');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Reminder | 'new' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Reminder | null>(null);
  const [form, setForm] = useState({
    title: '', notes: '', date: '', time: '18:00',
    task_id: '', competition_id: '',
  });
  const [now] = useState(() => new Date());

  // Só os próprios, sempre: a RLS já entrega assim, e o recorte aqui
  // cobre demo e carga antiga sem mostrar lembrete alheio.
  const mine = useMemo(
    () => ownReminders(data.reminders, currentUser?.id),
    [data.reminders, currentUser?.id]);
  const pending = mine.filter((r) => !r.is_done);
  const overdue = pending.filter((r) => reminderState(r, now) === 'vencido');
  const dueToday = pending.filter((r) => reminderState(r, now) === 'hoje');
  const dueSoon = pending.filter((r) => {
    const due = new Date(r.due_at).getTime();
    return due >= now.getTime() && due <= now.getTime() + 7 * 86400000;
  });
  const doneCount = mine.filter((r) => r.is_done).length;

  const rows = useMemo(() => sortReminders(mine
    .filter((r) => filter === 'todos' || (filter === 'feitos' ? r.is_done : !r.is_done))
    .filter((r) => {
      if (focus === 'vencidos') return reminderState(r, now) === 'vencido';
      if (focus === 'hoje') return reminderState(r, now) === 'hoje';
      if (focus === 'semana') {
        const due = new Date(r.due_at).getTime();
        return !r.is_done && due >= now.getTime()
          && due <= now.getTime() + 7 * 86400000;
      }
      return true;
    })
    .filter((r) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      const linkedTask = data.tasks.find((t) => t.id === r.task_id)?.title ?? '';
      const linkedCompetition = data.competitions.find((c) => c.id === r.competition_id)?.name ?? '';
      return `${r.title} ${r.notes ?? ''} ${linkedTask} ${linkedCompetition}`
        .toLowerCase().includes(q);
    })),
  [mine, data.tasks, data.competitions, filter, focus, query, now]);
  const focusLabel = { vencidos: 'Vencidos', hoje: 'Hoje', semana: 'Vencem em 7 dias' } as const;

  const openForm = (reminder: Reminder | 'new') => {
    if (reminder === 'new') {
      setForm({
        title: '', notes: '', date: '', time: '18:00',
        task_id: '', competition_id: '',
      });
    } else {
      setForm({
        title: reminder.title, notes: reminder.notes ?? '',
        // Dia e hora civis da Bahia: lembrete noturno editado não
        // anda um dia a cada salvamento.
        date: civilDateOf(reminder.due_at) ?? '',
        time: civilTimeOf(reminder.due_at) ?? '18:00',
        task_id: reminder.task_id ?? '',
        competition_id: reminder.competition_id ?? '',
      });
    }
    setEditing(reminder);
  };
  const submit = async () => {
    if (!form.title.trim() || !form.date) { toast('Preencha título e data.', 'erro'); return; }
    const dueAt = civilDateTimeToIso(form.date, form.time || '18:00');
    if (!dueAt) { toast('Data ou hora do lembrete inválida.', 'erro'); return; }
    // Sem responsável para escolher: lembrete é seu, o banco força o
    // dono para quem grava e recusa transferência.
    const payload = {
      title: form.title,
      notes: form.notes || undefined,
      due_at: dueAt,
      owner_id: currentUser?.id,
      assignee_id: currentUser?.id,
      task_id: form.task_id || undefined,
      competition_id: form.competition_id || undefined,
    };
    const ok = editing === 'new'
      ? await addRecord('reminders', { ...payload, is_done: false, created_by: currentUser?.id })
      : await updateRecord('reminders', (editing as Reminder).id, payload);
    if (ok) { toast(editing === 'new' ? 'Lembrete criado.' : 'Lembrete atualizado.'); setEditing(null); }
  };
  const toggleDone = async (reminder: Reminder) => {
    // Reabrir limpa done_at com null explícito, sem carimbo velho.
    const ok = await updateRecord('reminders', reminder.id,
      reminderDonePatch(!reminder.is_done, new Date().toISOString()));
    if (ok) toast(reminder.is_done ? 'Lembrete reaberto.' : 'Lembrete feito.');
  };

  const linkedLine = (reminder: Reminder) => {
    const linkedTask = data.tasks.find((t) => t.id === reminder.task_id);
    const linkedCompetition = data.competitions.find((c) => c.id === reminder.competition_id);
    const parts = [
      linkedTask ? `Tarefa: ${linkedTask.title}` : '',
      linkedCompetition ? `Competição: ${linkedCompetition.name}` : '',
      reminder.notes ?? '',
    ].filter(Boolean);
    return parts.join(' · ');
  };

  const actions = (reminder: Reminder) => (
    <>
      <button type="button"
        aria-label={reminder.is_done ? `Reabrir ${reminder.title}` : `Marcar como feito: ${reminder.title}`}
        className={btnGhost}
        onClick={() => void toggleDone(reminder)}>
        {reminder.is_done
          ? <><RotateCcw size={15} aria-hidden /> Reabrir</>
          : <><Check size={15} aria-hidden /> Feito</>}
      </button>
      <button type="button" aria-label={`Editar ${reminder.title}`}
        className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 text-neutral-700 transition hover:border-calango-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:border-carbon-700 dark:text-neutral-300 dark:focus-visible:ring-calango/50"
        onClick={() => openForm(reminder)}>
        <Pencil size={15} aria-hidden />
      </button>
      <button type="button" aria-label={`Excluir ${reminder.title}`}
        className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 text-red-600 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/50 dark:border-carbon-700 dark:text-red-400"
        onClick={() => setConfirmDelete(reminder)}>
        <Trash2 size={15} aria-hidden />
      </button>
    </>
  );

  return (
    <div>
      <PageHeader
        {...tabHeader('inicio', 'lembretes')}
        actions={currentUser && (
          <button type="button" className={btnPrimary} onClick={() => openForm('new')}>
            <Plus size={16} aria-hidden /> Novo lembrete
          </button>
        )}
      />
      <IndicatorStrip
        label="Seus lembretes"
        items={[
          {
            label: 'Pendentes', value: pending.length,
          },
          {
            label: 'Vencidos', value: overdue.length,
            tone: overdue.length ? 'red' : 'neutral',
            onClick: () => { setFilter('pendentes'); setFocus('vencidos'); },
          },
          {
            label: 'Hoje', value: dueToday.length,
            tone: dueToday.length ? 'yellow' : 'neutral',
            onClick: () => { setFilter('pendentes'); setFocus('hoje'); },
          },
          {
            label: 'Vencem em 7 dias', value: dueSoon.length,
            tone: dueSoon.length ? 'yellow' : 'neutral',
            onClick: () => { setFilter('pendentes'); setFocus('semana'); },
          },
          {
            label: 'Feitos', value: doneCount,
            tone: doneCount ? 'green' : 'neutral',
            onClick: () => { setFilter('feitos'); setFocus(''); },
          },
        ]}
      />
      <FilterBar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar nos seus lembretes…"
        searchLabel="Buscar nos seus lembretes"
        count={`${rows.length} ${rows.length === 1 ? 'lembrete seu' : 'lembretes seus'}`}
      >
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtro de lembretes">
          {([['pendentes', 'Pendentes'], ['feitos', 'Feitos'], ['todos', 'Todos']] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={filter === key && !focus}
              onClick={() => { setFilter(key); setFocus(''); }}
              className={`${chipCls(filter === key && !focus)} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}>
              {label}
            </button>
          ))}
          {focus && (
            <button
              type="button" aria-pressed
              onClick={() => setFocus('')}
              title="Limpar este recorte"
              className={`${chipCls(true)} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}
            >
              {focusLabel[focus]} ×
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Visualização de lembretes">
          {([['cards', 'Cards', LayoutGrid], ['lista', 'Lista', List]] as const).map(([key, label, Icon]) => (
            <button key={key} type="button" aria-pressed={view === key}
              onClick={() => setView(key)}
              className={`${chipCls(view === key)} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 dark:focus-visible:ring-calango/50`}>
              <Icon size={15} aria-hidden /> {label}
            </button>
          ))}
        </div>
      </FilterBar>

      <SectionBlock
        title={focus ? focusLabel[focus] : filter === 'feitos' ? 'Feitos' : filter === 'todos' ? 'Todos os seus lembretes' : 'Pendentes'}
      >
      {rows.length === 0 ? (
        <CompactEmpty
          title="Nenhum lembrete seu aqui"
          action={query || focus || filter !== 'pendentes' ? (
            <button
              type="button" className={btnGhost}
              onClick={() => { setQuery(''); setFocus(''); setFilter('pendentes'); }}
            >
              Ver pendentes
            </button>
          ) : undefined}
        />
      ) : view === 'cards' ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((reminder) => {
            const state = reminderState(reminder, now);
            const linked = linkedLine(reminder);
            return (
              <article key={reminder.id}
                className={`${cardCls} ${REMINDER_STATE_BORDER[state]} flex min-w-0 flex-col gap-2 p-4`}>
                <div className="flex items-start justify-between gap-2">
                  <h3 title={reminder.title}
                    className={`min-w-0 break-words font-semibold leading-snug ${reminder.is_done ? 'text-neutral-600 line-through dark:text-neutral-400' : 'text-neutral-900 dark:text-neutral-50'}`}>
                    {reminder.title}
                  </h3>
                  <Pill tone={REMINDER_STATE_TONE[state]}>
                    {state === 'hoje' && <BellRing size={11} aria-hidden />}
                    {REMINDER_STATE_LABEL[state]}
                  </Pill>
                </div>
                <p className="text-sm font-bold text-neutral-700 dark:text-neutral-200">
                  {fmtDateTime(reminder.due_at)}
                </p>
                {linked && (
                  <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {linked}
                  </p>
                )}
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                  {actions(reminder)}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="divide-y divide-neutral-100 dark:divide-carbon-800">
          {rows.map((reminder) => {
            const state = reminderState(reminder, now);
            const linked = linkedLine(reminder);
            return (
              <div key={reminder.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-52 flex-1">
                  <p title={reminder.title} className={`break-words font-semibold leading-snug ${reminder.is_done ? 'text-neutral-600 dark:text-neutral-400 line-through' : 'text-neutral-900 dark:text-neutral-50'}`}>
                    {reminder.title}
                  </p>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {fmtDateTime(reminder.due_at)}
                    {linked ? ` · ${linked}` : ''}
                  </p>
                </div>
                <Pill tone={REMINDER_STATE_TONE[state]}>
                  {state === 'hoje' && <BellRing size={11} aria-hidden />}
                  {REMINDER_STATE_LABEL[state]}
                </Pill>
                {actions(reminder)}
              </div>
            );
          })}
        </div>
      )}
      </SectionBlock>
      <Modal open={editing !== null} onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Novo lembrete' : 'Editar lembrete'}>
        <div className="space-y-3">
          <Field label="Título *">
            <input className={inputCls} value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Data *">
              <input type="date" className={inputCls} value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            <Field label="Hora">
              <input type="time" className={inputCls} value={form.time}
                onChange={(e) => setForm({ ...form, time: e.target.value })} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tarefa ligada">
              <select className={inputCls} value={form.task_id}
                onChange={(e) => setForm({ ...form, task_id: e.target.value })}>
                <option value="">Nenhuma</option>
                {data.tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            </Field>
            <Field label="Competição ligada">
              <select className={inputCls} value={form.competition_id}
                onChange={(e) => setForm({ ...form, competition_id: e.target.value })}>
                <option value="">Nenhuma</option>
                {data.competitions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Observações">
            <textarea rows={2} className={inputCls} value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Lembrete é individual: só você vê, edita e exclui. Não dá para
            criar para outra pessoa.
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={() => setEditing(null)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={submit}>Salvar</button>
          </div>
        </div>
      </Modal>
      <Modal open={confirmDelete !== null} onClose={() => setConfirmDelete(null)} title="Excluir lembrete?">
        <p className="break-words text-sm text-neutral-600 dark:text-neutral-300">
          Exclui o seu lembrete “{confirmDelete?.title}”. Não há desfazer.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={() => setConfirmDelete(null)}>Cancelar</button>
          <button type="button"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/50"
            onClick={async () => {
              if (confirmDelete && await removeRecord('reminders', confirmDelete.id)) {
                toast('Lembrete excluído.');
              }
              setConfirmDelete(null);
            }}>
            Excluir
          </button>
        </div>
      </Modal>
    </div>
  );
}
