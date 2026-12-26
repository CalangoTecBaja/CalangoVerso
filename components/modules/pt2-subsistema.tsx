'use client';

// PT2 restante na página do subsistema: manual extraído com login
// sobe para bucket privado e liga ao documento; destino restante da
// biblioteca vira pendência registrável; cronograma e disponibilidade
// entram por importação guiada com prévia e revisão, nunca direto.

import { fmtDate } from '@/lib/format';
import { useMemo, useState } from 'react';
import { canHierarquia as can } from '@/lib/hierarquia';
import { parseGuidedEvents, parseGuidedTasks } from '@/lib/legado';
import { useHub } from '@/lib/store';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import {
  POWERTRAIN_LIBRARY_URL, type LibraryEntry, type SubsystemManual,
} from '@/lib/subsystem-pages';
import type { Subsystem } from '@/lib/types';
import { btnGhost, btnPrimary, Field, inputCls, Modal } from '../ui';
import { Pill } from './shared';
import { ScopeNotice } from './escopo';

const MAX_MANUAL_BYTES = 50 * 1024 * 1024;

function safeFileName(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
    || 'manual.pdf';
}

/**
 * Fluxo do manual atrás de login: a pessoa extrai com a conta dela,
 * sobe aqui e o arquivo fica no bucket privado documentos, prefixo
 * manuais/<subsystem_id>/. Nenhum arquivo é inventado pelo sistema.
 */
export function ManualUploadButton({
  subsystem, manual,
}: {
  subsystem: Subsystem;
  manual: SubsystemManual;
}) {
  const { data, mode, currentUser, addRecordReturning, updateRecord, toast } = useHub();
  const canManage = can(currentUser, 'engineering.manage');
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const existing = data.documents.find(
    (doc) => doc.subsystem_id === subsystem.id
      && doc.title.toLowerCase() === manual.title.toLowerCase());
  if (!canManage) return null;
  if (existing?.storage_path) {
    return <Pill tone="green">arquivo no bucket privado</Pill>;
  }

  const save = async () => {
    if (!file) { toast('Escolha o arquivo extraído do acervo.', 'erro'); return; }
    if (file.size > MAX_MANUAL_BYTES) {
      toast('Arquivo acima de 50 MB, limite do bucket privado.', 'erro');
      return;
    }
    setBusy(true);
    try {
      let storagePath: string | null = null;
      if (mode === 'demo') {
        storagePath = `manuais/${subsystem.id}/demo-${safeFileName(file.name)}`;
      } else {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error('Sessão Supabase indisponível.');
        storagePath = `manuais/${subsystem.id}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
        const { error } = await supabase.storage
          .from('documentos')
          .upload(storagePath, file, {
            contentType: file.type || 'application/octet-stream',
            upsert: false,
          });
        if (error) {
          throw new Error(
            `Upload recusado: ${error.message}. Confira se a migration 0043 já foi aplicada.`);
        }
      }
      const payload = {
        title: manual.title,
        doc_type: 'Manual',
        subsystem_id: subsystem.id,
        version: 'acervo',
        status: 'Em revisão',
        external_url: manual.href,
        storage_path: storagePath,
        notes: 'Arquivo extraído com login pela equipe e guardado no bucket privado. Conferir direito de guardar cópia interna.',
      };
      const ok = existing
        ? await updateRecord('documents', existing.id, payload as never)
        : (await addRecordReturning('documents', payload)) !== null;
      if (!ok) {
        if (mode !== 'demo' && storagePath) {
          await getSupabaseBrowserClient()?.storage
            .from('documentos').remove([storagePath]);
        }
        return;
      }
      toast(mode === 'demo'
        ? 'Manual ligado na demonstração, sem arquivo real gravado.'
        : 'Manual guardado no bucket privado e ligado ao documento.');
      setOpen(false); setFile(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não foi possível subir o manual.', 'erro');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className={btnGhost} onClick={() => setOpen(true)}>
        Subir arquivo extraído
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={manual.title}>
        <div className="space-y-3">
          <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
            Baixe o manual com a sua conta institucional no link de
            acervo e suba o arquivo aqui. Ele fica no bucket privado
            de documentos, ligado a este subsistema. O sistema não
            inventa arquivo nem guarda credencial.
          </p>
          <Field label="Arquivo do manual">
            <input
              type="file" className={inputCls}
              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.zip,image/png,image/jpeg,image/webp"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </Field>
          {file && (
            <p className="break-words text-sm">
              {file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB
            </p>
          )}
          <ScopeNotice target={{
            area: 'engenharia', action: 'criar', subsystemId: subsystem.id,
          }} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={btnGhost} onClick={() => setOpen(false)}>
              Cancelar
            </button>
            <button type="button" className={btnPrimary}
              disabled={!file || busy} onClick={save}>
              {busy ? 'Subindo manual' : 'Guardar no bucket privado'}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}

/** Destino restante da biblioteca: pendência com acervo e registro. */
export function LibraryPendingAction({
  subsystem, entry,
}: {
  subsystem: Subsystem;
  entry: LibraryEntry;
}) {
  const { data, currentUser, addRecordReturning, toast } = useHub();
  const canManage = can(currentUser, 'knowledge.manage');
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const registered = data.knowledge_articles.some(
    (article) => article.subsystem_id === subsystem.id
      && article.title.toLowerCase() === entry.title.toLowerCase()
      && article.external_url);
  if (entry.exactFileLink) return null;
  if (registered) return <Pill tone="green">destino registrado</Pill>;

  return (
    <span className="block space-y-1">
      <span className="block text-xs text-neutral-600 dark:text-neutral-400">
        Link do arquivo a extrair do acervo. O título já está indexado.
        {' '}
        <a href={POWERTRAIN_LIBRARY_URL} target="_blank" rel="noreferrer"
          className="font-bold text-yellow-800 hover:underline dark:text-calango">
          Abrir acervo da biblioteca
        </a>
      </span>
      {canManage && (
        <button type="button" className={btnGhost} onClick={() => setOpen(true)}>
          Registrar destino extraído
        </button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Destino da biblioteca">
        <div className="space-y-3">
          <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
            Cole o link exato do arquivo extraído do acervo para
            “{entry.title}”. Livro comercial continua só referência,
            sem redistribuir arquivo.
          </p>
          <Field label="Link exato do arquivo">
            <input className={inputCls} value={url} placeholder="https://"
              onChange={(event) => setUrl(event.target.value)} />
          </Field>
          <ScopeNotice target={{
            area: 'conhecimento', action: 'criar', subsystemId: subsystem.id,
          }} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={btnGhost} onClick={() => setOpen(false)}>
              Cancelar
            </button>
            <button
              type="button" className={btnPrimary}
              disabled={!/^https:\/\//.test(url.trim())}
              onClick={async () => {
                const id = await addRecordReturning('knowledge_articles', {
                  title: entry.title,
                  category: `Biblioteca ${entry.category}`,
                  body: 'Referência da biblioteca do subsistema. Destino extraído do acervo e registrado após conferência humana.',
                  subsystem_id: subsystem.id,
                  author_id: currentUser?.id,
                  is_published: true,
                  external_url: url.trim(),
                  updated_at: new Date().toISOString(),
                });
                if (id) {
                  toast('Destino da biblioteca registrado e indexado.');
                  setOpen(false);
                }
              }}
            >
              Registrar destino
            </button>
          </div>
        </div>
      </Modal>
    </span>
  );
}

/**
 * Cronograma e disponibilidade absorvidos sem importar sem revisão:
 * colar linhas, ver prévia com duplicados e erros, gravar só o novo.
 */
export function GuidedScheduleImport({ subsystem }: { subsystem: Subsystem }) {
  const { data, currentUser, addRecordReturning, toast } = useHub();
  const canTasks = can(currentUser, 'tasks.manage');
  const canCalendar = can(currentUser, 'calendar.manage');
  const [kind, setKind] = useState<'tarefas' | 'calendario'>('tarefas');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const taskRows = useMemo(
    () => parseGuidedTasks(text, data.tasks, subsystem.id),
    [text, data.tasks, subsystem.id]);
  const eventRows = useMemo(
    () => parseGuidedEvents(text, data.events, subsystem.id),
    [text, data.events, subsystem.id]);
  if (!canTasks && !canCalendar) return null;

  const importRows = async () => {
    setBusy(true);
    let created = 0;
    if (kind === 'tarefas') {
      for (const row of taskRows.filter((item) => !item.error && !item.duplicate)) {
        const id = await addRecordReturning('tasks', {
          title: row.title,
          subsystem_id: subsystem.id,
          status: 'a_fazer',
          priority: row.priority,
          assignee_ids: [],
          due_at: row.due_at,
          created_by: currentUser?.id,
          is_milestone: false,
          depends_on_ids: [],
          description: 'Importada do cronograma do acervo após revisão humana.',
        });
        if (id) created += 1;
      }
    } else {
      for (const row of eventRows.filter((item) => !item.error && !item.duplicate)) {
        const id = await addRecordReturning('events', {
          title: row.title,
          description: 'Importado da disponibilidade do acervo após revisão humana.',
          category: 'Reunião',
          starts_at: row.starts_at ?? undefined,
          ends_at: row.ends_at ?? undefined,
          subsystem_id: subsystem.id,
          created_by: currentUser?.id,
        });
        if (id) created += 1;
      }
    }
    setBusy(false);
    toast(created
      ? `${created} registros importados após revisão. Duplicados e erros ficaram fora.`
      : 'Nenhuma linha nova e válida na prévia.');
    if (created) setText('');
  };

  const rows = kind === 'tarefas' ? taskRows : eventRows;
  return (
    <div className="mt-4 space-y-3 rounded-lg border lg:col-span-2 border-neutral-200 p-3 dark:border-carbon-700">
      <h3 className="font-display text-lg font-bold leading-tight">
        Importação guiada do cronograma e da disponibilidade
      </h3>
      <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        Cole linhas da planilha do acervo, confira a prévia e grave só
        o que estiver certo. Nada importa direto: duplicado e linha com
        erro ficam fora, e o trabalho novo nasce em tarefas e calendário.
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de importação">
        <button type="button" aria-pressed={kind === 'tarefas'}
          className={kind === 'tarefas' ? btnPrimary : btnGhost}
          disabled={!canTasks}
          onClick={() => setKind('tarefas')}>
          Cronograma para tarefas
        </button>
        <button type="button" aria-pressed={kind === 'calendario'}
          className={kind === 'calendario' ? btnPrimary : btnGhost}
          disabled={!canCalendar}
          onClick={() => setKind('calendario')}>
          Disponibilidade para calendário
        </button>
      </div>
      <textarea
        rows={6} className={inputCls} value={text}
        aria-label="Linhas para importar com revisão"
        placeholder={kind === 'tarefas'
          ? 'Estudar CVT; 2026-05-10; alta'
          : 'Reunião do subsistema; 2026-05-14; 2026-05-14'}
        onChange={(event) => setText(event.target.value)}
      />
      {rows.length > 0 && (
        <ul className="space-y-1 text-sm">
          {kind === 'tarefas'
            ? taskRows.map((row, index) => (
              <li key={index} className="break-words">
                {row.title || 'Sem título'} · prioridade {row.priority}
                {row.due_at ? ` · prazo ${fmtDate(row.due_at)}` : ' · sem prazo'}
                {row.duplicate ? ' · duplicada, fora da importação' : ''}
                {row.error ? ` · erro: ${row.error}` : ''}
              </li>
            ))
            : eventRows.map((row, index) => (
              <li key={index} className="break-words">
                {row.title || 'Sem título'}
                {row.starts_at ? ` · ${fmtDate(row.starts_at)}` : ''}
                {row.duplicate ? ' · duplicado, fora da importação' : ''}
                {row.error ? ` · erro: ${row.error}` : ''}
              </li>
            ))}
        </ul>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={btnGhost} onClick={() => setText('')}>
          Limpar prévia
        </button>
        <button type="button" className={btnPrimary} disabled={busy || !rows.length}
          onClick={importRows}>
          {busy ? 'Importando' : 'Gravar linhas revisadas'}
        </button>
      </div>
    </div>
  );
}
