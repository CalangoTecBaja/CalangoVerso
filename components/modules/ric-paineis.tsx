'use client';

import {
  CalendarPlus, Check, Download, Paperclip, Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { parseCsv } from '@/lib/csv';
import { civilDateTimeToIso, fmtDate, fmtDateTime, fmtMoney } from '@/lib/format';
import {
  effectiveRicStatus, parseRicImport, ricChecklist, ricChecklistReady,
  ricImportAction, ricRelatedIdeas, ricSuggestedOwner,
  RIC_BENEFIT_HINTS, RIC_BENEFIT_LABELS, RIC_BENEFIT_MAX, RIC_BENEFITS,
  RIC_CHANGE_TYPE_EXAMPLES, RIC_CHANGE_TYPE_LABELS,
  RIC_CHANGE_TYPE_SHORT_LABELS, RIC_CHANGE_TYPES,
  RIC_DESCRIPTION_PROMPTS, RIC_ROLE_LABELS, RIC_STATUS_LABELS,
  type RicImportRow,
} from '@/lib/ric';
import { useHub } from '@/lib/store';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type {
  Idea, IdeaAttachment, IdeaAttachmentKind, RicBenefit, RicChangeType,
} from '@/lib/types';
import { btnGhost, btnPrimary, cardCls, ConfirmModal, Field, inputCls, Modal } from '../ui';
import {
  nextProjectDeadline, projectProgress,
} from '@/lib/projects';
import { parseActionSteps, weightedProgress } from '@/lib/cronogramas';
import { canHierarquia as can } from '@/lib/hierarquia';
import { Pill, useNames } from './shared';

// Painéis do RIC fonte única (0058, R1+R2): detalhe da ideia com os
// campos do template, checklist dos avaliadores, materiais no bucket
// privado, reserva de apresentação, decisão e feedbacks registrados
// na ideia e histórico. Importação conferida da planilha com prévia.
// V4 (revisão visual): detalhe legível, leitura contra edição no
// template, checklist como progresso com faltantes nomeados, reserva
// declarada com remarcação sob demanda, decisão e feedback numa
// seção só e histórico recolhido com os recentes visíveis.

const ATTACHMENT_KIND_LABELS: Record<IdeaAttachmentKind, string> = {
  apresentacao: 'Apresentação',
  foto: 'Foto',
  video: 'Vídeo',
  cad: 'CAD',
  referencia: 'Referência',
  documento_final: 'Documento final',
};

const EVENT_LABELS: Record<string, string> = {
  submetida: 'Submissão',
  adotada: 'Adoção',
  status: 'Status',
  decisao: 'Decisão',
  feedback: 'Feedback',
  apresentacao: 'Apresentação',
  importada: 'Importação',
  reativada: 'Reativação',
  projeto: 'Projeto de execução',
  classificacao: 'Classificação',
};


// ---------------------------------------------------------------------------
// Taxonomia nova do RIC (revisão de tipos, T2 a T4): rótulos, exemplos,
// perguntas guia e benefícios vêm de lib/ric.ts (T1). Aqui ficam só as
// cores das pills e o exemplo concreto curto de cada botão do
// formulário, que são desenho da tela.
// ---------------------------------------------------------------------------

export type RicTypeKey = RicChangeType;

const RIC_TYPE_PILL_CLS: Record<RicChangeType, string> = {
  carro: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  oficina: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  processo_gestao: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  conhecimento: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  pessoas_regras: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  comunidade: 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300',
};

/** Ponto de cor sólido do botão compacto de tipo (F2): a pill usa
 *  fundo tingido, que num ponto pequeno quase some. */
const RIC_TYPE_DOT_CLS: Record<RicChangeType, string> = {
  carro: 'bg-sky-500',
  oficina: 'bg-orange-500',
  processo_gestao: 'bg-violet-500',
  conhecimento: 'bg-emerald-500',
  pessoas_regras: 'bg-rose-500',
  comunidade: 'bg-fuchsia-500',
};

const RIC_TYPE_CONCRETE_EXAMPLE: Record<RicChangeType, string> = {
  carro: 'Ex.: olhal do tanque.',
  oficina: 'Ex.: chanfradora de tubos.',
  processo_gestao: 'Ex.: cronograma geral.',
  conhecimento: 'Ex.: manual de introdução.',
  pessoas_regras: 'Ex.: regra de inatividade.',
  comunidade: 'Ex.: Baja nas Escolas.',
};

export interface RicTypeMeta {
  key: RicChangeType;
  label: string;
  short: string;
  example: string;
  guide: string;
  pillCls: string;
  dotCls: string;
}

export const RIC_TYPE_OPTIONS: RicTypeMeta[] = RIC_CHANGE_TYPES.map((key) => ({
  key,
  label: RIC_CHANGE_TYPE_LABELS[key],
  short: RIC_CHANGE_TYPE_SHORT_LABELS[key],
  example: `${RIC_CHANGE_TYPE_EXAMPLES[key]}. ${RIC_TYPE_CONCRETE_EXAMPLE[key]}`,
  guide: RIC_DESCRIPTION_PROMPTS[key],
  pillCls: RIC_TYPE_PILL_CLS[key],
  dotCls: RIC_TYPE_DOT_CLS[key],
}));

export function ricTypeMeta(value?: string | null): RicTypeMeta | undefined {
  return RIC_TYPE_OPTIONS.find((type) => type.key === value);
}

/** Rótulo do tipo; valor antigo fora da taxonomia aparece como está,
 *  para não sumir da tela antes da migração conferir. */
export function ricTypeLabel(value?: string | null): string {
  if (!value) return 'Sem tipo';
  return ricTypeMeta(value)?.label ?? value;
}

export const RIC_BENEFIT_OPTIONS = RIC_BENEFITS.map((key) => ({
  key, label: RIC_BENEFIT_LABELS[key], hint: RIC_BENEFIT_HINTS[key],
}));

export { RIC_BENEFIT_MAX };

export function ricBenefitLabel(value: string): string {
  return RIC_BENEFIT_LABELS[value as RicBenefit] ?? value;
}

/** Pill do tipo com cor própria e nome curto; sem tipo também aparece,
 *  para a fila de classificação ser visível no card e na lista. */
export function RicTypePill({ value }: { value?: string | null }) {
  const meta = ricTypeMeta(value);
  if (!meta) {
    return (
      <span title={value ? ricTypeLabel(value) : 'Ideia ainda sem tipo declarado'}
        className="inline-flex max-w-full items-center break-words rounded-full border border-dashed border-neutral-400 px-2 py-0.5 text-left text-[11px] font-bold leading-snug text-neutral-600 dark:border-carbon-600 dark:text-neutral-300">
        {value ?? 'Sem tipo'}
      </span>
    );
  }
  return (
    <span title={meta.example}
      className={`inline-flex max-w-full items-center break-words rounded-full px-2 py-0.5 text-left text-[11px] font-bold leading-snug ${meta.pillCls}`}>
      {meta.short}
    </span>
  );
}

const safeFileName = (name: string) => name
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-80) || 'arquivo';

export function RicIdeaDetail({
  idea, canModerate, canDecide, onClose, onOpenIdea,
}: {
  idea: Idea;
  canModerate: boolean;
  canDecide: boolean;
  onClose: () => void;
  /** Abre outra ideia no detalhe (relacionadas e parecidas). */
  onOpenIdea?: (idea: Idea) => void;
}) {
  const {
    data, mode, currentUser, updateRecord, addRecord, removeRecord,
    recordRicDecision, scheduleRicPresentation, addRicFeedback,
    createProjectFromIdea, toast,
  } = useHub();
  const names = useNames();
  const attachments = useMemo(
    () => data.idea_attachments.filter((a) => a.idea_id === idea.id),
    [data.idea_attachments, idea.id]);
  const events = useMemo(
    () => data.idea_events
      .filter((e) => e.idea_id === idea.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [data.idea_events, idea.id]);
  // Checklist por tipo (T4): os itens do tipo vêm de lib/ric.ts e
  // entram na mesma contagem de prontidão.
  const checklist = ricChecklist(idea, attachments);
  const suggestedOwner = ricSuggestedOwner(
    idea, data.subsystems.find((sub) => sub.id === idea.subsystem_id)?.name);
  // Relacionadas (T4): vínculo gravado em related_idea_ids de um lado
  // só, leitura dos dois lados. O tipo do vínculo, irmã ou
  // conflitante, fica registrado no histórico da ideia, porque a
  // coluna guarda só os ids.
  const relatedKindOf = (targetId: string): 'irma' | 'conflitante' | null => {
    const marker = events.find((event) =>
      event.detail.includes(`(${targetId})`)
      && event.detail.startsWith('Vínculo de ideias'));
    if (!marker || marker.detail.startsWith('Vínculo de ideias removido')) {
      return null;
    }
    return marker.detail.includes('conflitante') ? 'conflitante' : 'irma';
  };
  const relatedIdeas = ricRelatedIdeas(idea, data.ideas)
    .map((target) => ({ target, kind: relatedKindOf(target.id) }));
  const canEdit = canModerate
    || idea.author_id === currentUser?.id
    || idea.adopter_id === currentUser?.id;
  const presentationEvent = data.events.find(
    (e) => e.id === idea.presentation_event_id);

  const [form, setForm] = useState({
    objective: idea.objective ?? '',
    action_steps: idea.action_steps ?? '',
    next_steps: idea.next_steps ?? '',
    assistance_needed: idea.assistance_needed ?? '',
    implementation_date: idea.implementation_date ?? '',
    estimated_cost: idea.estimated_cost != null
      ? String(idea.estimated_cost) : '',
    cost_links: idea.cost_links ?? '',
  });
  const [kind, setKind] = useState<IdeaAttachmentKind>('apresentacao');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [schedule, setSchedule] = useState({ date: '', time: '18:00', location: '' });
  const [decision, setDecision] = useState<'aprovada' | 'rejeitada' | 'ajustes'>('aprovada');
  const [decisionDetail, setDecisionDetail] = useState('');
  const [feedback, setFeedback] = useState('');
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [chain, setChain] = useState(true);
  const [prototypeId, setPrototypeId] = useState('');
  const [confirmProject, setConfirmProject] = useState(false);
  const [confirmPurchase, setConfirmPurchase] = useState(false);
  const [confirmImplemented, setConfirmImplemented] = useState(false);
  const [confirmSystemImplemented, setConfirmSystemImplemented] = useState(false);
  const [systemImplementedDetail, setSystemImplementedDetail] = useState('');
  const [relatedTarget, setRelatedTarget] = useState('');
  const [relatedKind, setRelatedKind] = useState<'irma' | 'conflitante'>('irma');

  const saveTemplate = async () => {
    const cost = form.estimated_cost.trim()
      ? Number(form.estimated_cost.replace(',', '.'))
      : null;
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) {
      toast('Custo estimado inválido.', 'erro');
      return;
    }
    const ok = await updateRecord('ideas', idea.id, {
      objective: form.objective.trim() || null,
      action_steps: form.action_steps.trim() || null,
      next_steps: form.next_steps.trim() || null,
      assistance_needed: form.assistance_needed.trim() || null,
      implementation_date: form.implementation_date || null,
      estimated_cost: cost,
      cost_links: form.cost_links.trim() || null,
    });
    if (ok) {
      toast('Campos do template salvos na ideia.');
      setEditingTemplate(false);
    }
  };

  const uploadAttachment = async () => {
    if (!file || !currentUser) { toast('Escolha o arquivo do material.', 'erro'); return; }
    if (file.size > 50 * 1024 * 1024) {
      toast('Arquivo acima de 50 MB, limite do bucket privado.', 'erro');
      return;
    }
    setBusy(true);
    try {
      let storagePath: string;
      if (mode === 'demo') {
        storagePath = `ideias/${idea.id}/demo-${safeFileName(file.name)}`;
      } else {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error('Sessão Supabase indisponível.');
        storagePath = `ideias/${idea.id}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
        const { error } = await supabase.storage
          .from('ric-materiais')
          .upload(storagePath, file, {
            contentType: file.type || 'application/octet-stream',
            upsert: false,
          });
        if (error) {
          throw new Error(
            `Upload recusado: ${error.message}. Confira se a migration 0058 já foi aplicada.`);
        }
      }
      const ok = await addRecord('idea_attachments', {
        idea_id: idea.id, kind, file_name: file.name,
        storage_path: storagePath,
        mime_type: file.type || null, size_bytes: file.size,
        uploaded_by: currentUser.id,
      });
      if (!ok && mode !== 'demo') {
        await getSupabaseBrowserClient()?.storage
          .from('ric-materiais').remove([storagePath]);
        return;
      }
      toast(mode === 'demo'
        ? 'Material ligado na demonstração, sem arquivo real gravado.'
        : 'Material guardado no bucket privado e ligado à ideia.');
      setFile(null);
      setUploadOpen(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não foi possível subir o material.', 'erro');
    } finally {
      setBusy(false);
    }
  };

  const downloadAttachment = async (attachment: IdeaAttachment) => {
    if (mode === 'demo') {
      toast('Na demonstração o material é fictício e não há arquivo para baixar.');
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) { toast('Sessão Supabase indisponível.', 'erro'); return; }
    const { data: signed, error } = await supabase.storage
      .from('ric-materiais')
      .createSignedUrl(attachment.storage_path, 300, {
        download: attachment.file_name,
      });
    if (error || !signed?.signedUrl) {
      toast(`Não foi possível gerar o link: ${error?.message ?? 'sem URL'}`, 'erro');
      return;
    }
    window.open(signed.signedUrl, '_blank', 'noopener,noreferrer');
  };

  const deleteAttachment = async (attachment: IdeaAttachment) => {
    // Metadado primeiro: se a exclusão for recusada, o registro não
    // fica apontando para arquivo já apagado. Se o arquivo falhar
    // depois, sobra objeto órfão no bucket, sem link na ideia.
    if (!(await removeRecord('idea_attachments', attachment.id))) return;
    if (mode !== 'demo') {
      const supabase = getSupabaseBrowserClient();
      const { error } = supabase
        ? await supabase.storage
          .from('ric-materiais').remove([attachment.storage_path])
        : { error: new Error('Sessão Supabase indisponível.') };
      if (error) {
        toast(`Material desligado da ideia, mas o arquivo não saiu do bucket: ${error.message}`, 'erro');
        return;
      }
    }
    toast('Material removido da ideia.');
  };

  const submitSchedule = async () => {
    const startsAt = civilDateTimeToIso(schedule.date, schedule.time);
    if (!startsAt) { toast('Informe a data da apresentação.', 'erro'); return; }
    if (await scheduleRicPresentation(
      idea.id, startsAt, null, schedule.location.trim() || null)) {
      toast('Apresentação reservada: a ideia entrou na pauta do Calendário.');
      setSchedule({ date: '', time: '18:00', location: '' });
      setScheduleOpen(false);
    }
  };

  const submitDecision = async () => {
    if (!decisionDetail.trim()) {
      toast('Registre a decisão e os feedbacks da reunião.', 'erro');
      return;
    }
    if (await recordRicDecision(idea.id, decision, decisionDetail.trim())) {
      toast('Decisão registrada na ideia.');
      setDecisionDetail('');
    }
  };

  const submitFeedback = async () => {
    if (!feedback.trim()) { toast('Escreva o feedback.', 'erro'); return; }
    if (await addRicFeedback(idea.id, feedback.trim())) {
      toast('Feedback registrado no histórico da ideia.');
      setFeedback('');
    }
  };

  // Destino das ideias sobre o próprio RIC (T4): quem modera marca
  // Implementada pelo sistema, com o evento explicando no histórico,
  // pelo fluxo existente (status pela moderação, explicação como
  // feedback registrado). Nada é apagado: a história fica inteira.
  const markImplementedBySystem = async () => {
    const detail = systemImplementedDetail.trim()
      || 'Implementada pelo sistema: o Calangoverso já faz o que esta ideia pedia.';
    if (!(await updateRecord('ideas', idea.id, { status: 'implementada' }))) {
      return false;
    }
    const explained = await addRicFeedback(idea.id, detail);
    toast(explained
      ? 'Ideia marcada como Implementada pelo sistema, com a explicação no histórico.'
      : 'Status atualizado, mas a explicação não entrou no histórico. Registre um feedback contando o destino.',
    explained ? undefined : 'erro');
    setSystemImplementedDetail('');
    return true;
  };

  // Relacionadas manuais (T4): vincular grava o id nesta ideia e o
  // tipo do vínculo no histórico; desvincular tira dos dois lados,
  // para o vínculo não voltar pela leitura do outro lado.
  const linkRelated = async () => {
    const target = data.ideas.find((other) => other.id === relatedTarget);
    if (!target) { toast('Escolha a ideia para vincular.', 'erro'); return; }
    const ids = [...new Set([...(idea.related_idea_ids ?? []), target.id])];
    if (!(await updateRecord('ideas', idea.id, { related_idea_ids: ids }))) {
      return;
    }
    const recorded = await addRicFeedback(idea.id,
      `Vínculo de ideias: ${relatedKind === 'irma' ? 'irmã' : 'conflitante'} `
      + `da ideia Nº ${target.ric_number ?? 's/n'}: ${target.title} (${target.id}).`);
    toast(recorded
      ? 'Ideia relacionada vinculada.'
      : 'Vínculo gravado, mas o tipo dele não entrou no histórico.',
    recorded ? undefined : 'erro');
    setRelatedTarget('');
  };

  const unlinkRelated = async (target: Idea) => {
    const mine = (idea.related_idea_ids ?? []).filter((id) => id !== target.id);
    if (!(await updateRecord('ideas', idea.id, { related_idea_ids: mine }))) {
      return;
    }
    if ((target.related_idea_ids ?? []).includes(idea.id)) {
      const theirs = (target.related_idea_ids ?? [])
        .filter((id) => id !== idea.id);
      if (!(await updateRecord('ideas', target.id,
        { related_idea_ids: theirs }))) {
        toast('Vínculo tirado só desta ideia: a outra ainda aponta para cá.', 'erro');
        return;
      }
    }
    await addRicFeedback(idea.id,
      `Vínculo de ideias removido: ideia Nº ${target.ric_number ?? 's/n'}: `
      + `${target.title} (${target.id}).`);
    toast('Vínculo removido.');
  };

  const checklistDone = checklist.filter((item) => item.done).length;
  const checklistMissing = checklist.filter((item) => !item.done);
  const templateFields = [
    { label: 'Objetivo', value: idea.objective },
    { label: 'Mapeamento da ação em passos', value: idea.action_steps },
    { label: 'Próximos passos', value: idea.next_steps },
    { label: 'Assistência necessária', value: idea.assistance_needed },
    {
      label: 'Custo estimado',
      value: idea.estimated_cost != null ? fmtMoney(idea.estimated_cost) : null,
    },
    {
      label: 'Data de implementação pretendida',
      value: idea.implementation_date ? fmtDate(idea.implementation_date) : null,
    },
    { label: 'Links do que precisa comprar', value: idea.cost_links },
  ].filter((field) => field.value?.trim());
  const finalStatus = idea.status === 'implementada'
    || idea.status === 'rejeitada';
  const visibleEvents = historyOpen ? events : events.slice(0, 3);
  const linkedProject = idea.project_id
    ? data.projects.find((p) => p.id === idea.project_id) ?? null : null;
  const linkedProgress = linkedProject
    ? projectProgress(linkedProject.id, data.tasks) : null;
  const linkedWeighted = linkedProject
    ? weightedProgress(linkedProject.id, data.tasks) : null;
  const linkedDeadline = linkedProject
    ? nextProjectDeadline(linkedProject, data.tasks) : null;
  const linkedPurchases = linkedProject
    ? data.purchase_requests.filter((p) => p.project_id === linkedProject.id)
    : [];
  const canCreateProject = idea.status === 'execucao' && !idea.project_id
    && (can(currentUser, 'projects.manage') || canModerate
      || idea.adopter_id === currentUser?.id
      || idea.author_id === currentUser?.id);
  const projectDone = Boolean(linkedProgress && linkedProgress.total > 0
    && linkedProgress.done === linkedProgress.total);
  const stepsCount = parseActionSteps(idea.action_steps).length;

  return (
    <Modal wide open onClose={onClose}
      title={`RIC nº ${idea.ric_number ?? 's/n'}: ${idea.title}`}>
      <div className="space-y-5">
        <div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
            <Pill tone="neutral">
              {RIC_STATUS_LABELS[effectiveRicStatus(idea)]}
            </Pill>
            <RicTypePill value={idea.change_type} />
            {(idea.impact_categories ?? []).map((impact) => (
              <Pill key={impact} tone="neutral">{ricBenefitLabel(impact)}</Pill>
            ))}
          </div>
          <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            {idea.author_name ?? names.member(idea.author_id)}
            {idea.author_role ? ` · ${RIC_ROLE_LABELS[idea.author_role]}` : ''}
            {' · '}{fmtDate(idea.created_at)}
            {idea.adopter_name
              ? ` · adotada por ${idea.adopter_name}${
                idea.adopter_role ? ` · ${RIC_ROLE_LABELS[idea.adopter_role]}` : ''}${
                idea.adopted_at ? ` · ${fmtDate(idea.adopted_at)}` : ''}`
              : ''}
          </p>
          {idea.description && (
            <p className="mt-2 break-words text-sm leading-relaxed">{idea.description}</p>
          )}
          {canDecide && (
            <p className="mt-2 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Responsável sugerido para a triagem:{' '}
              <strong>{suggestedOwner.label}</strong>. {suggestedOwner.detail}
              {' '}É só sugestão pelo tipo da ideia, nada é atribuído sozinho.
            </p>
          )}
          {canModerate && !finalStatus && (
            <div className="mt-3">
              <button type="button" className={btnGhost}
                onClick={() => setConfirmSystemImplemented(true)}>
                <Check size={15} aria-hidden /> Implementada pelo sistema
              </button>
              <p className="mt-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Para ideia sobre o próprio RIC que o Calangoverso já
                resolve: fecha como Implementada com a explicação no
                histórico, sem apagar nada.
              </p>
            </div>
          )}
        </div>

        <section aria-label="Execução da ideia">
          <h3 className="font-display text-lg font-bold uppercase tracking-wide">
            Execução
          </h3>
          {linkedProject && linkedProgress && linkedWeighted ? (
            <div className="mt-2 space-y-2 text-sm">
              <p>
                Projeto ligado:{' '}
                <Link href={`/projetos/${linkedProject.id}`}
                  className="font-bold text-yellow-800 hover:underline dark:text-calango">
                  {linkedProject.name}
                </Link>
                {' · '}{linkedProgress.done}/{linkedProgress.total} tarefas
                {' · '}{Math.round(linkedWeighted.ratio * 100)}% ponderado
                {linkedProgress.overdue > 0
                  ? ` · ${linkedProgress.overdue} em atraso` : ''}
                {linkedDeadline
                  ? ` · próximo marco: ${linkedDeadline.title} em ${fmtDate(linkedDeadline.at)}`
                  : ' · sem próximo marco datado'}
              </p>
              <div className="h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-800"
                role="img"
                aria-label={`${Math.round(linkedWeighted.ratio * 100)}% ponderado`}>
                <div className="h-full bg-calango"
                  style={{ width: `${linkedWeighted.ratio * 100}%` }} />
              </div>
              <div className="flex flex-wrap gap-2">
                {idea.estimated_cost != null && idea.estimated_cost > 0
                  && linkedPurchases.length === 0
                  && can(currentUser, 'purchases.request') && (
                  <button type="button" className={btnGhost}
                    onClick={() => setConfirmPurchase(true)}>
                    Sugerir compra do custo estimado
                  </button>
                )}
                {projectDone && idea.status === 'execucao' && canEdit && (
                  <button type="button" className={btnPrimary}
                    onClick={() => setConfirmImplemented(true)}>
                    Projeto concluído: marcar Implementada
                  </button>
                )}
              </div>
            </div>
          ) : canCreateProject ? (
            <div className="mt-2 space-y-2 text-sm">
              <p className="text-neutral-600 dark:text-neutral-400">
                Ideia aprovada em Execução ainda sem projeto. Criar gera o
                projeto com {stepsCount} tarefa(s) rascunho dos passos do
                template, sem prazo nem responsável inventados.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Protótipo do projeto (opcional)">
                  <select className={inputCls} value={prototypeId}
                    onChange={(e) => setPrototypeId(e.target.value)}>
                    <option value="">Sem protótipo</option>
                    {data.prototypes
                      .filter((p) => p.status !== 'Aposentado')
                      .map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                  </select>
                </Field>
                <label className="flex min-h-10 items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={chain}
                    onChange={(e) => setChain(e.target.checked)} />
                  Passos em cadeia, um esperando o anterior
                </label>
                <button type="button" className={btnPrimary}
                  onClick={() => setConfirmProject(true)}>
                  Criar projeto da ideia
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
              {idea.status === 'execucao'
                ? 'Em Execução, aguardando quem gerencia projetos, modera o RIC, adotou ou submeteu criar o projeto.'
                : 'O projeto de execução nasce depois da aprovação em reunião.'}
            </p>
          )}
        </section>

        <section aria-label="Checklist dos avaliadores">
          <h3 className="font-display text-lg font-bold uppercase tracking-wide">
            Checklist dos avaliadores · {checklistDone}/{checklist.length}
          </h3>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            {ricChecklistReady(checklist)
              ? 'Pronta para apresentar: todos os itens conferidos.'
              : `Faltam: ${checklistMissing.map((item) => item.label.toLowerCase()).join(', ')}.`}
          </p>
          <button type="button" className={btnGhost}
            aria-expanded={checklistOpen}
            onClick={() => setChecklistOpen((v) => !v)}>
            {checklistOpen ? 'Recolher checklist' : 'Ver checklist completa'}
          </button>
          {checklistOpen && (
            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {checklist.map((item) => (
                <li key={item.key} className="flex items-center gap-2 text-sm">
                  <span aria-hidden className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${
                    item.done
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-neutral-300 text-transparent dark:border-carbon-600'}`}>
                    <Check size={12} />
                  </span>
                  <span className={item.done ? '' : 'text-neutral-600 dark:text-neutral-400'}>{item.label}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Campos do template">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold uppercase tracking-wide">
              Template da apresentação
            </h3>
            {canEdit && !editingTemplate && (
              <button type="button" className={btnGhost}
                onClick={() => setEditingTemplate(true)}>
                Editar template
              </button>
            )}
          </div>
          {!editingTemplate ? (
            templateFields.length === 0 ? (
              <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
                Template ainda não preenchido.
              </p>
            ) : (
              <dl className="mt-2 grid gap-3 sm:grid-cols-2">
                {templateFields.map((field) => (
                  <div key={field.label} className="min-w-0">
                    <dt className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                      {field.label}
                    </dt>
                    <dd className="mt-0.5 whitespace-pre-line break-words text-sm leading-relaxed">
                      {field.value}
                    </dd>
                  </div>
                ))}
              </dl>
            )
          ) : (
            <>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <Field label="Objetivo">
                  <textarea rows={3} className={inputCls}
                    value={form.objective}
                    onChange={(e) => setForm({ ...form, objective: e.target.value })} />
                </Field>
                <Field label="Mapeamento da ação em passos (um por linha)">
                  <textarea rows={3} className={inputCls}
                    value={form.action_steps}
                    onChange={(e) => setForm({ ...form, action_steps: e.target.value })} />
                </Field>
                <Field label="Próximos passos">
                  <textarea rows={3} className={inputCls}
                    value={form.next_steps}
                    onChange={(e) => setForm({ ...form, next_steps: e.target.value })} />
                </Field>
                <Field label="Assistência necessária">
                  <textarea rows={3} className={inputCls}
                    value={form.assistance_needed}
                    onChange={(e) => setForm({ ...form, assistance_needed: e.target.value })} />
                </Field>
                <Field label="Custo estimado (R$)">
                  <input inputMode="decimal" className={inputCls}
                    value={form.estimated_cost}
                    onChange={(e) => setForm({ ...form, estimated_cost: e.target.value })} />
                </Field>
                <Field label="Data de implementação pretendida">
                  <input type="date" className={inputCls}
                    value={form.implementation_date}
                    onChange={(e) => setForm({ ...form, implementation_date: e.target.value })} />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Links do que precisa comprar (um por linha)">
                    <textarea rows={2} className={inputCls}
                      value={form.cost_links}
                      onChange={(e) => setForm({ ...form, cost_links: e.target.value })} />
                  </Field>
                </div>
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" className={btnGhost}
                  onClick={() => {
                    setForm({
                      objective: idea.objective ?? '',
                      action_steps: idea.action_steps ?? '',
                      next_steps: idea.next_steps ?? '',
                      assistance_needed: idea.assistance_needed ?? '',
                      implementation_date: idea.implementation_date ?? '',
                      estimated_cost: idea.estimated_cost != null
                        ? String(idea.estimated_cost) : '',
                      cost_links: idea.cost_links ?? '',
                    });
                    setEditingTemplate(false);
                  }}>
                  Cancelar
                </button>
                <button type="button" className={btnPrimary} onClick={saveTemplate}>
                  Salvar template
                </button>
              </div>
            </>
          )}
        </section>

        <section aria-label="Ideias relacionadas">
          <h3 className="font-display text-lg font-bold uppercase tracking-wide">
            Relacionadas
          </h3>
          {relatedIdeas.length === 0 ? (
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
              Nenhuma ideia irmã ou conflitante vinculada ainda.
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {relatedIdeas.map(({ kind, target }) => (
                <li key={target.id}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
                  <Pill tone={kind === 'conflitante' ? 'red'
                    : kind === 'irma' ? 'green' : 'neutral'}>
                    {kind === 'conflitante' ? 'Conflitante'
                      : kind === 'irma' ? 'Irmã' : 'Relacionada'}
                  </Pill>
                  <button type="button" disabled={!onOpenIdea}
                    onClick={() => onOpenIdea?.(target)}
                    className="min-h-10 min-w-0 flex-1 break-words text-left font-semibold transition hover:text-yellow-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 disabled:cursor-default dark:hover:text-calango dark:focus-visible:ring-calango/50">
                    Nº {target.ric_number ?? 's/n'}: {target.title}
                  </button>
                  <RicTypePill value={target.change_type} />
                  {canEdit && (
                    <button type="button" className={btnGhost}
                      aria-label={`Desvincular ${target.title}`}
                      onClick={() => void unlinkRelated(target)}>
                      Desvincular
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
              <Field label="Vincular outra ideia">
                <select className={inputCls} value={relatedTarget}
                  onChange={(e) => setRelatedTarget(e.target.value)}>
                  <option value="">Escolha a ideia</option>
                  {data.ideas
                    .filter((other) => other.id !== idea.id
                      && !relatedIdeas.some((row) => row.target.id === other.id))
                    .sort((a, b) => (a.ric_number ?? 0) - (b.ric_number ?? 0))
                    .map((other) => (
                      <option key={other.id} value={other.id}>
                        Nº {other.ric_number ?? 's/n'}: {other.title}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Vínculo">
                <select className={inputCls} value={relatedKind}
                  onChange={(e) => setRelatedKind(
                    e.target.value as 'irma' | 'conflitante')}>
                  <option value="irma">Irmã, se complementam</option>
                  <option value="conflitante">Conflitante, decidir uma direção</option>
                </select>
              </Field>
              <button type="button" className={btnGhost}
                onClick={() => void linkRelated()}>
                Vincular
              </button>
            </div>
          )}
        </section>

        <section aria-label="Materiais da ideia">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold uppercase tracking-wide">
              Materiais
            </h3>
            {currentUser && !uploadOpen && (
              <button type="button" className={btnGhost}
                onClick={() => setUploadOpen(true)}>
                Anexar material
              </button>
            )}
          </div>
          {attachments.length === 0 ? (
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
              Nenhum material anexado ainda.
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {attachments.map((attachment) => (
                <li key={attachment.id}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
                  <Paperclip size={15} aria-hidden className="shrink-0" />
                  <span className="min-w-0 flex-1 break-words">
                    {attachment.file_name}
                    <span className="text-neutral-600 dark:text-neutral-400">
                      {' · '}{ATTACHMENT_KIND_LABELS[attachment.kind]}
                      {' · '}{names.member(attachment.uploaded_by ?? undefined)}
                      {' · '}{fmtDate(attachment.created_at)}
                    </span>
                  </span>
                  <button type="button" className={btnGhost}
                    onClick={() => void downloadAttachment(attachment)}>
                    <Download size={15} aria-hidden /> Baixar
                  </button>
                  {(canModerate || attachment.uploaded_by === currentUser?.id) && (
                    <button type="button" aria-label={`Remover ${attachment.file_name}`}
                      className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 text-red-600 dark:border-carbon-700 dark:text-red-400"
                      onClick={() => void deleteAttachment(attachment)}>
                      <Trash2 size={15} aria-hidden />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {currentUser && uploadOpen && (
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
              <Field label="Arquivo do material">
                <input type="file" className={inputCls}
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </Field>
              <Field label="Tipo">
                <select className={inputCls} value={kind}
                  onChange={(e) => setKind(e.target.value as IdeaAttachmentKind)}>
                  {Object.entries(ATTACHMENT_KIND_LABELS).map(([v, l]) => (
                    <option key={v} value={v}>{l}</option>
                  ))}
                </select>
              </Field>
              <button type="button" className={btnGhost}
                onClick={() => { setUploadOpen(false); setFile(null); }}>
                Cancelar
              </button>
              <button type="button" className={btnPrimary} disabled={busy}
                onClick={uploadAttachment}>
                Anexar
              </button>
            </div>
          )}
        </section>

        {!finalStatus && (presentationEvent || canEdit) && (
          <section aria-label="Apresentação">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-lg font-bold uppercase tracking-wide">
                Apresentação
              </h3>
              {canEdit && !scheduleOpen && (
                <button type="button" className={btnGhost}
                  onClick={() => setScheduleOpen(true)}>
                  {presentationEvent ? 'Remarcar apresentação' : 'Reservar apresentação'}
                </button>
              )}
            </div>
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
              {presentationEvent
                ? `Marcada para ${fmtDateTime(presentationEvent.starts_at)}${
                  presentationEvent.location ? ` · ${presentationEvent.location}` : ''}.`
                : 'Nenhuma apresentação reservada ainda.'}
            </p>
            {canEdit && scheduleOpen && (
              <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto_auto] sm:items-end">
                <Field label="Data">
                  <input type="date" className={inputCls} value={schedule.date}
                    onChange={(e) => setSchedule({ ...schedule, date: e.target.value })} />
                </Field>
                <Field label="Hora">
                  <input type="time" className={inputCls} value={schedule.time}
                    onChange={(e) => setSchedule({ ...schedule, time: e.target.value })} />
                </Field>
                <Field label="Local ou link (opcional)">
                  <input className={inputCls} value={schedule.location}
                    onChange={(e) => setSchedule({ ...schedule, location: e.target.value })} />
                </Field>
                <button type="button" className={btnGhost}
                  onClick={() => setScheduleOpen(false)}>
                  Cancelar
                </button>
                <button type="button" className={btnPrimary} onClick={submitSchedule}>
                  <CalendarPlus size={15} aria-hidden /> Reservar
                </button>
              </div>
            )}
          </section>
        )}

        <section aria-label="Reunião e feedbacks">
          <h3 className="font-display text-lg font-bold uppercase tracking-wide">
            Reunião e feedbacks
          </h3>
          {canDecide && (
            <div className="mt-2">
              <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-end">
                <Field label="Decisão">
                  <select className={inputCls} value={decision}
                    onChange={(e) => setDecision(e.target.value as typeof decision)}>
                    <option value="aprovada">Aprovada para Execução</option>
                    <option value="ajustes">Volta para Desenvolvimento com ajustes</option>
                    <option value="rejeitada">Rejeitada com motivo</option>
                  </select>
                </Field>
                <Field label="Decisão e feedbacks da reunião">
                  <textarea rows={2} className={inputCls} value={decisionDetail}
                    onChange={(e) => setDecisionDetail(e.target.value)} />
                </Field>
              </div>
              <div className="mt-3 flex justify-end">
                <button type="button" className={btnPrimary} onClick={submitDecision}>
                  Registrar decisão
                </button>
              </div>
            </div>
          )}
          {currentUser && (
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <Field label="Novo feedback">
                <textarea rows={2} className={inputCls} value={feedback}
                  onChange={(e) => setFeedback(e.target.value)} />
              </Field>
              <button type="button" className={btnGhost} onClick={submitFeedback}>
                Registrar feedback
              </button>
            </div>
          )}
          <div className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold">
                Histórico ({events.length} {events.length === 1 ? 'evento' : 'eventos'})
              </h4>
              {events.length > 3 && (
                <button type="button" className={btnGhost}
                  aria-expanded={historyOpen}
                  onClick={() => setHistoryOpen((v) => !v)}>
                  {historyOpen ? 'Mostrar recentes' : 'Mostrar histórico completo'}
                </button>
              )}
            </div>
            {events.length === 0 ? (
              <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
                Nenhum evento registrado ainda.
              </p>
            ) : (
              <ol className="mt-2 space-y-2">
                {visibleEvents.map((event) => (
                  <li key={event.id} className={`${cardCls} px-3 py-2 text-sm`}>
                    <span className="font-bold">
                      {EVENT_LABELS[event.event_type] ?? event.event_type}
                    </span>
                    <span className="text-neutral-600 dark:text-neutral-400">
                      {' · '}{names.member(event.actor_id ?? undefined)}
                      {' · '}{fmtDateTime(event.created_at)}
                    </span>
                    <p className="mt-0.5 break-words leading-relaxed">{event.detail}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>
      </div>
      <ConfirmModal
        open={confirmProject}
        title="Criar projeto da ideia?"
        body={`Nasce o projeto com ${stepsCount} tarefa(s) rascunho dos passos do template, sem prazo nem responsável inventados. Quem cria distribui datas e pessoas em Projetos.`}
        confirmLabel="Criar projeto"
        onClose={() => setConfirmProject(false)}
        onConfirm={async () => {
          const projectId = await createProjectFromIdea(idea.id, {
            prototypeId: prototypeId || null, chain,
          });
          if (projectId) {
            toast('Projeto da ideia criado. Distribua prazos e responsáveis em Projetos.');
            setConfirmProject(false);
            return true;
          }
          return false;
        }}
      />
      <ConfirmModal
        open={confirmPurchase}
        title="Sugerir compra do custo estimado?"
        body={`Cria uma solicitação de compra ligada ao projeto, no valor estimado de ${idea.estimated_cost != null ? fmtMoney(idea.estimated_cost) : ''}. Nada é comprado por automação: a compra segue o fluxo normal de aprovação.`}
        confirmLabel="Criar solicitação"
        onClose={() => setConfirmPurchase(false)}
        onConfirm={async () => {
          if (!linkedProject || !currentUser) return false;
          const ok = await addRecord('purchase_requests', {
            title: `RIC nº ${idea.ric_number ?? 's/n'}: ${idea.title}`,
            description: idea.cost_links ?? idea.objective ?? undefined,
            subsystem_id: idea.subsystem_id ?? undefined,
            project_id: linkedProject.id,
            estimated_value: idea.estimated_cost ?? 0,
            status: 'solicitada',
            requested_by: currentUser.id,
          });
          if (ok) {
            toast('Solicitação de compra criada e ligada ao projeto.');
            setConfirmPurchase(false);
          }
          return ok;
        }}
      />
      <ConfirmModal
        open={confirmSystemImplemented}
        danger={false}
        title="Marcar Implementada pelo sistema?"
        body={(
          <span className="block space-y-3">
            <span className="block">
              Fecha a ideia como Implementada porque o Calangoverso já
              faz o que ela pedia. A explicação abaixo entra no
              histórico como evento, e nada da história é apagado.
            </span>
            <Field label="Explicação que fica no histórico">
              <textarea rows={3} className={inputCls}
                value={systemImplementedDetail}
                placeholder="Ex.: o RIC já organiza as ideias por categorias no Calangoverso."
                onChange={(e) => setSystemImplementedDetail(e.target.value)} />
            </Field>
          </span>
        )}
        confirmLabel="Marcar Implementada pelo sistema"
        onClose={() => setConfirmSystemImplemented(false)}
        onConfirm={markImplementedBySystem}
      />
      <ConfirmModal
        open={confirmImplemented}
        title="Marcar ideia como Implementada?"
        body="Todas as tarefas do projeto estão concluídas. Confirmar fecha a ideia como Implementada, com a história completa no RIC."
        confirmLabel="Marcar Implementada"
        onClose={() => setConfirmImplemented(false)}
        onConfirm={async () => {
          const ok = await updateRecord('ideas', idea.id, {
            status: 'implementada',
          });
          if (ok) {
            toast('Ideia marcada como Implementada.');
            setConfirmImplemented(false);
          }
          return ok;
        }}
      />
    </Modal>
  );
}

export function RicImportModal({ onClose }: { onClose: () => void }) {
  const { data, importRicIdeas, toast } = useHub();
  const [rows, setRows] = useState<RicImportRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const existing = useMemo(
    () => new Set(data.ideas
      .map((i) => i.ric_number)
      .filter((n): n is number => typeof n === 'number')),
    [data.ideas]);
  const existingKeys = useMemo(
    () => new Set(data.ideas
      .map((i) => i.import_key)
      .filter((k): k is string => Boolean(k))),
    [data.ideas]);
  const counts = useMemo(() => ({
    criar: rows.filter(
      (r) => ricImportAction(r, existing, existingKeys) === 'criar').length,
    atualizar: rows.filter(
      (r) => ricImportAction(r, existing, existingKeys) === 'atualizar').length,
    erro: rows.filter(
      (r) => ricImportAction(r, existing, existingKeys) === 'erro').length,
  }), [rows, existing, existingKeys]);

  const readFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseRicImport(parseCsv(text));
    setRows(parsed);
    setFileName(file.name);
    if (!parsed.length) {
      toast('Nenhuma linha reconhecida. Exporte a aba da planilha como CSV com cabeçalho.', 'erro');
    }
  };

  const confirm = async () => {
    setBusy(true);
    const result = await importRicIdeas(rows);
    setBusy(false);
    if (result) {
      toast(`Importação concluída: ${result.created} criadas, ${result.updated} atualizadas, ${result.skipped} ignoradas.`);
      onClose();
    }
  };

  return (
    <Modal wide open onClose={onClose} title="Importar planilha do RIC">
      <div className="space-y-4">
        <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          Exporte cada aba da planilha como CSV (principal, Implementadas,
          Rejeitadas e respostas) e importe uma por vez. A prévia mostra o
          que cria e o que atualiza pelo número oficial ou, sem número,
          pela chave da linha: nada grava sem a sua confirmação, e rodar
          o mesmo arquivo de novo não duplica.
        </p>
        <Field label="Arquivo CSV da aba exportada">
          <input type="file" accept=".csv,text/csv" className={inputCls}
            onChange={(e) => void readFile(e.target.files?.[0] ?? null)} />
        </Field>
        {rows.length > 0 && (
          <>
            <p className="text-sm font-bold">
              Prévia de {fileName}: {counts.criar} para criar,{' '}
              {counts.atualizar} para atualizar, {counts.erro} com erro.
            </p>
            <div className="max-h-80 overflow-auto rounded-lg border border-neutral-200 dark:border-carbon-700">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-carbon-700">
                    <th className="px-3 py-2">Nº</th>
                    <th className="px-3 py-2">Título</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => {
                    const action = ricImportAction(row, existing, existingKeys);
                    return (
                      <tr key={index}
                        className="border-b border-neutral-100 dark:border-carbon-800">
                        <td className="px-3 py-1.5">{row.ric_number ?? 'novo'}</td>
                        <td className="break-words px-3 py-1.5">
                          {row.title || '(sem título)'}
                          {row.error && (
                            <span className="block text-xs text-red-600 dark:text-red-400">
                              {row.error}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5">{RIC_STATUS_LABELS[row.status]}</td>
                        <td className="px-3 py-1.5">
                          {action === 'criar' ? 'Criar'
                            : action === 'atualizar' ? 'Atualizar' : 'Ignorar'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className={btnGhost} onClick={onClose}>
                Cancelar
              </button>
              <button type="button" className={btnPrimary} disabled={busy}
                onClick={confirm}>
                Confirmar importação
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
