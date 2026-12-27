'use client';

import {
  CalendarPlus, Check, Download, Paperclip, Trash2, Upload,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { parseCsv } from '@/lib/csv';
import { civilDateTimeToIso, fmtDate, fmtDateTime, fmtMoney } from '@/lib/format';
import {
  parseRicImport, ricChecklist, ricChecklistReady, ricImportAction,
  RIC_CHANGE_TYPE_LABELS, RIC_IMPACT_LABELS, RIC_STATUS_LABELS,
  type RicImportRow,
} from '@/lib/ric';
import { useHub } from '@/lib/store';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type {
  Idea, IdeaAttachment, IdeaAttachmentKind,
} from '@/lib/types';
import { btnGhost, btnPrimary, cardCls, Field, inputCls, Modal } from '../ui';
import { CompactEmpty, Pill, useNames } from './shared';

// Painéis do RIC fonte única (0058, R1+R2): detalhe da ideia com os
// campos do template, checklist dos avaliadores, materiais no bucket
// privado, reserva de apresentação, decisão e feedbacks registrados
// na ideia e histórico. Importação conferida da planilha com prévia.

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
};

const safeFileName = (name: string) => name
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-80) || 'arquivo';

export function RicIdeaDetail({
  idea, canModerate, canDecide, onClose,
}: {
  idea: Idea;
  canModerate: boolean;
  canDecide: boolean;
  onClose: () => void;
}) {
  const {
    data, mode, currentUser, updateRecord, addRecord, removeRecord,
    recordRicDecision, scheduleRicPresentation, addRicFeedback, toast,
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
  const checklist = ricChecklist(idea, attachments);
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
    if (ok) toast('Campos do template salvos na ideia.');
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

  return (
    <Modal wide open onClose={onClose}
      title={`RIC nº ${idea.ric_number ?? 's/n'}: ${idea.title}`}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
          <Pill tone="neutral">{RIC_STATUS_LABELS[idea.status]}</Pill>
          {idea.change_type && (
            <Pill tone="yellow">{RIC_CHANGE_TYPE_LABELS[idea.change_type]}</Pill>
          )}
          {(idea.impact_categories ?? []).map((impact) => (
            <Pill key={impact} tone="neutral">{RIC_IMPACT_LABELS[impact]}</Pill>
          ))}
          {idea.estimated_cost != null && (
            <span>Custo estimado: {fmtMoney(idea.estimated_cost)}</span>
          )}
          {presentationEvent && (
            <span>
              Apresentação: {fmtDateTime(presentationEvent.starts_at)}
              {presentationEvent.location ? ` · ${presentationEvent.location}` : ''}
            </span>
          )}
        </div>
        {idea.description && (
          <p className="break-words text-sm leading-relaxed">{idea.description}</p>
        )}

        <section aria-label="Checklist dos avaliadores">
          <h3 className="font-display text-lg font-bold uppercase tracking-wide">
            Checklist dos avaliadores
          </h3>
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            {ricChecklistReady(checklist)
              ? 'Pronta para apresentar: todos os itens conferidos.'
              : 'O que falta aparece aqui antes da reunião, não na hora.'}
          </p>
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
        </section>

        <section aria-label="Campos do template">
          <h3 className="font-display text-lg font-bold uppercase tracking-wide">
            Template da apresentação
          </h3>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <Field label="Objetivo">
              <textarea rows={3} className={inputCls} disabled={!canEdit}
                value={form.objective}
                onChange={(e) => setForm({ ...form, objective: e.target.value })} />
            </Field>
            <Field label="Mapeamento da ação em passos (um por linha)">
              <textarea rows={3} className={inputCls} disabled={!canEdit}
                value={form.action_steps}
                onChange={(e) => setForm({ ...form, action_steps: e.target.value })} />
            </Field>
            <Field label="Próximos passos">
              <textarea rows={3} className={inputCls} disabled={!canEdit}
                value={form.next_steps}
                onChange={(e) => setForm({ ...form, next_steps: e.target.value })} />
            </Field>
            <Field label="Assistência necessária">
              <textarea rows={3} className={inputCls} disabled={!canEdit}
                value={form.assistance_needed}
                onChange={(e) => setForm({ ...form, assistance_needed: e.target.value })} />
            </Field>
            <Field label="Custo estimado (R$)">
              <input inputMode="decimal" className={inputCls} disabled={!canEdit}
                value={form.estimated_cost}
                onChange={(e) => setForm({ ...form, estimated_cost: e.target.value })} />
            </Field>
            <Field label="Data de implementação pretendida">
              <input type="date" className={inputCls} disabled={!canEdit}
                value={form.implementation_date}
                onChange={(e) => setForm({ ...form, implementation_date: e.target.value })} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Links do que precisa comprar (um por linha)">
                <textarea rows={2} className={inputCls} disabled={!canEdit}
                  value={form.cost_links}
                  onChange={(e) => setForm({ ...form, cost_links: e.target.value })} />
              </Field>
            </div>
          </div>
          {canEdit && (
            <div className="mt-3 flex justify-end">
              <button type="button" className={btnPrimary} onClick={saveTemplate}>
                Salvar template
              </button>
            </div>
          )}
        </section>

        <section aria-label="Materiais da ideia">
          <h3 className="font-display text-lg font-bold uppercase tracking-wide">
            Materiais
          </h3>
          {attachments.length === 0 ? (
            <CompactEmpty title="Nenhum material anexado ainda" />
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
          {currentUser && (
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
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
              <button type="button" className={btnPrimary} disabled={busy}
                onClick={uploadAttachment}>
                <Upload size={15} aria-hidden /> Anexar
              </button>
            </div>
          )}
        </section>

        {canEdit && (
          <section aria-label="Reservar apresentação">
            <h3 className="font-display text-lg font-bold uppercase tracking-wide">
              Reservar apresentação
            </h3>
            <div className="mt-2 grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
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
              <button type="button" className={btnPrimary} onClick={submitSchedule}>
                <CalendarPlus size={15} aria-hidden /> Reservar
              </button>
            </div>
          </section>
        )}

        {canDecide && (
          <section aria-label="Registrar decisão">
            <h3 className="font-display text-lg font-bold uppercase tracking-wide">
              Decisão da reunião
            </h3>
            <div className="mt-2 grid gap-3 sm:grid-cols-[auto_1fr] sm:items-end">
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
          </section>
        )}

        <section aria-label="Feedback e histórico">
          <h3 className="font-display text-lg font-bold uppercase tracking-wide">
            Feedbacks e histórico
          </h3>
          {currentUser && (
            <div className="mt-2 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <Field label="Novo feedback">
                <textarea rows={2} className={inputCls} value={feedback}
                  onChange={(e) => setFeedback(e.target.value)} />
              </Field>
              <button type="button" className={btnGhost} onClick={submitFeedback}>
                Registrar feedback
              </button>
            </div>
          )}
          {events.length === 0 ? (
            <CompactEmpty title="Nenhum evento registrado ainda" />
          ) : (
            <ol className="mt-3 space-y-2">
              {events.map((event) => (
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
        </section>
      </div>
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
