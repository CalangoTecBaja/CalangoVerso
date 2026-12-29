'use client';

// Aba Regulamento: hub próprio na barra lateral principal, leitura
// online e download do PDF hospedado no site, para todo membro
// aprovado. Link externo cadastrado, Google Drive incluído, nunca é
// incorporado: sem PDF hospedado, a aba declara a falta, oferece o
// upload para quem gerencia a documentação e mostra a emenda oficial
// conhecida pela rota do próprio site, declarada como versão anterior
// conhecida quando não é a cadastrada.

import { useEffect, useMemo, useState } from 'react';
import { Download, ExternalLink, Upload } from 'lucide-react';
import { canHierarquia as can } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import {
  REGULATION_KNOWN, regulationFileName, regulationKnownDownloadHref,
  regulationKnownReadHref, regulationSource, regulationStoragePath,
} from '@/lib/regulamento';
import { subsystemPageTemplate } from '@/lib/subsystem-pages';
import { btnGhost, btnPrimary, Field, inputCls, Modal } from '../ui';
import { Pill, SectionBlock } from './shared';

const SIGNED_URL_TTL_SECONDS = 60 * 60;
const MAX_PDF_BYTES = 50 * 1024 * 1024;

export function RegulamentoModule() {
  const {
    data, mode, currentUser, addRecordReturning, updateRecord, toast,
  } = useHub();
  const source = useMemo(
    () => regulationSource(data.documents), [data.documents]);
  const canManage = can(currentUser, 'engineering.manage');
  const [signed, setSigned] = useState<{
    read: string; download: string;
  } | null>(null);
  const [signedError, setSignedError] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [version, setVersion] = useState('');
  const [busy, setBusy] = useState(false);

  // Bucket privado: URL assinada de leitura e outra de download,
  // geradas na sessão de quem abriu a aba.
  useEffect(() => {
    let alive = true;
    setSigned(null);
    setSignedError(false);
    if (!source.storagePath) return;
    if (mode === 'demo') { setSignedError(true); return; }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) { setSignedError(true); return; }
    const bucket = supabase.storage.from('documentos');
    const path = source.storagePath;
    const renew = () => void Promise.all([
      bucket.createSignedUrl(path, SIGNED_URL_TTL_SECONDS),
      bucket.createSignedUrl(path, SIGNED_URL_TTL_SECONDS, {
        download: regulationFileName(source.version),
      }),
    ]).then(([read, download]) => {
      if (!alive) return;
      if (read.error || !read.data?.signedUrl) { setSignedError(true); return; }
      setSignedError(false);
      setSigned({
        read: read.data.signedUrl,
        download: download.data?.signedUrl ?? read.data.signedUrl,
      });
    }).catch(() => { if (alive) setSignedError(true); });
    renew();
    const timer = window.setInterval(renew, (SIGNED_URL_TTL_SECONDS - 60) * 1000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [source.storagePath, source.version, mode]);

  const openUpload = () => {
    setVersion(source.version ?? '');
    setFile(null);
    setUploadOpen(true);
  };

  const saveUpload = async () => {
    if (!file) { toast('Escolha o PDF do regulamento.', 'erro'); return; }
    if (!file.name.toLowerCase().endsWith('.pdf')
      && file.type !== 'application/pdf') {
      toast('O arquivo precisa ser o PDF do regulamento.', 'erro');
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      toast('Arquivo acima de 50 MB, limite do bucket privado.', 'erro');
      return;
    }
    if (!version.trim()) {
      toast('Informe a versão ou emenda do PDF.', 'erro');
      return;
    }
    setBusy(true);
    try {
      let storagePath: string;
      if (mode === 'demo') {
        storagePath = regulationStoragePath(file.name, 'demo');
      } else {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) throw new Error('Sessão Supabase indisponível.');
        storagePath = regulationStoragePath(file.name, crypto.randomUUID());
        const { error } = await supabase.storage
          .from('documentos')
          .upload(storagePath, file, {
            contentType: 'application/pdf',
            upsert: false,
          });
        if (error) {
          throw new Error(
            `Upload recusado: ${error.message}. Confira se a migration 0068 já foi aplicada.`);
        }
      }
      const payload = {
        title: 'Regulamento Administrativo e Técnico Baja SAE Brasil',
        doc_type: 'Regulamento',
        version: version.trim(),
        status: 'Aprovado',
        external_url: null,
        storage_path: storagePath,
        notes: 'PDF hospedado no site, no bucket privado de documentos. '
          + 'Leitura e download saem daqui, sem link do Google.',
      };
      const ok = source.documentId
        ? await updateRecord('documents', source.documentId, payload as never)
        : (await addRecordReturning('documents', payload)) !== null;
      if (!ok) {
        if (mode !== 'demo') {
          await getSupabaseBrowserClient()?.storage
            .from('documentos').remove([storagePath]);
        }
        return;
      }
      toast(mode === 'demo'
        ? 'Regulamento ligado na demonstração, sem arquivo real gravado.'
        : 'PDF do regulamento hospedado no site.');
      setUploadOpen(false);
      setFile(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não foi possível hospedar o PDF.', 'erro');
    } finally {
      setBusy(false);
    }
  };

  const hostedRead = source.hosted ? signed?.read : null;
  const hostedDownload = source.hosted ? signed?.download : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 break-words text-sm">
          <span className="font-bold">{source.title}</span>
          {source.version && (
            <span className="text-neutral-600 dark:text-neutral-400">
              {' '}· {source.version}
            </span>
          )}
        </p>
        {source.hosted && <Pill tone="green">PDF hospedado no site</Pill>}
        {hostedDownload && (
          <a href={hostedDownload} className={btnPrimary}>
            <Download className="h-4 w-4" aria-hidden />
            Baixar PDF
          </a>
        )}
        {hostedRead && (
          <a
            href={hostedRead} target="_blank" rel="noreferrer"
            className={btnGhost}
          >
            <ExternalLink className="h-4 w-4" aria-hidden />
            Abrir em nova aba
          </a>
        )}
        {canManage && (
          <button type="button" className={btnGhost} onClick={openUpload}>
            <Upload className="h-4 w-4" aria-hidden />
            {source.hosted ? 'Atualizar PDF' : 'Hospedar PDF'}
          </button>
        )}
      </div>

      {source.notes && (
        <p className="break-words text-xs text-neutral-600 dark:text-neutral-400">
          {source.notes}
        </p>
      )}

      {source.hosted ? (
        hostedRead ? (
          <iframe
            key={hostedRead}
            src={hostedRead}
            title={source.title}
            className="h-[75vh] w-full rounded-xl border border-neutral-200 bg-white dark:border-carbon-800"
          />
        ) : (
          <p className="rounded-xl border border-neutral-200 p-4 text-sm dark:border-carbon-800">
            {signedError
              ? 'Não foi possível abrir o PDF hospedado no site. Tente recarregar a aba; se continuar, avise a liderança.'
              : 'Abrindo o regulamento.'}
          </p>
        )
      ) : (
        <>
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950/40">
            <p className="font-bold">Falta hospedar o PDF no site.</p>
            <p className="mt-1 break-words">
              {source.fromRecord
                ? `A versão cadastrada${source.version ? ` (${source.version})` : ''} `
                  + (source.registeredExternal === 'google'
                    ? 'está só num link do Google, que o site não incorpora. '
                    : 'está só num link externo, que o site não incorpora. ')
                : 'Ainda não há documento do regulamento cadastrado. '}
              {canManage
                ? 'Use Hospedar PDF e suba o arquivo da emenda vigente: leitura e download passam a sair daqui para toda a equipe.'
                : 'Quem gerencia a documentação precisa subir o arquivo da emenda vigente na aba. Até lá, vale a leitura declarada abaixo.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 break-words text-sm">
              <span className="font-bold">{REGULATION_KNOWN.label}</span>
              <span className="text-neutral-600 dark:text-neutral-400">
                {' '}· versão oficial conhecida, servida pelo site
                {source.version && source.version !== REGULATION_KNOWN.version
                  ? `, anterior à cadastrada (${source.version})`
                  : ''}
              </span>
            </p>
            <a href={regulationKnownDownloadHref()} className={btnPrimary}>
              <Download className="h-4 w-4" aria-hidden />
              Baixar PDF
            </a>
            <a
              href={regulationKnownReadHref()}
              target="_blank" rel="noreferrer" className={btnGhost}
            >
              <ExternalLink className="h-4 w-4" aria-hidden />
              Abrir em nova aba
            </a>
          </div>
          <iframe
            src={regulationKnownReadHref()}
            title={REGULATION_KNOWN.label}
            className="h-[75vh] w-full rounded-xl border border-neutral-200 bg-white dark:border-carbon-800"
          />
        </>
      )}

      <SectionBlock
        title="Trechos por subsistema"
        subtitle="O que mais afeta cada subsistema, para ir direto ao ponto no PDF."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {data.subsystems.map((subsystem) => {
            const template = subsystemPageTemplate(subsystem);
            return (
            <details
              key={subsystem.id}
              className="rounded-lg border border-neutral-200 p-3 dark:border-carbon-800"
            >
              <summary className="cursor-pointer break-words text-sm font-bold">
                {subsystem.name}
              </summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-700 dark:text-neutral-200">
                {template.regulationTopics.map((topic) => (
                  <li key={topic} className="break-words">{topic}</li>
                ))}
              </ul>
            </details>
            );
          })}
        </div>
      </SectionBlock>

      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Hospedar o PDF do regulamento"
      >
        <div className="space-y-3">
          <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
            Suba o PDF da emenda vigente. O arquivo fica no bucket
            privado de documentos do site, ligado ao documento oficial,
            e leitura e download passam a sair daqui para todo membro
            aprovado, sem link do Google.
          </p>
          <Field label="Versão ou emenda">
            <input
              className={inputCls}
              value={version}
              onChange={(event) => setVersion(event.target.value)}
              placeholder="Ex.: Emenda 07"
            />
          </Field>
          <Field label="Arquivo PDF">
            <input
              type="file" className={inputCls}
              accept="application/pdf,.pdf"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </Field>
          {file && (
            <p className="break-words text-sm">
              {file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button" className={btnGhost}
              onClick={() => setUploadOpen(false)}
            >
              Cancelar
            </button>
            <button
              type="button" className={btnPrimary}
              onClick={() => void saveUpload()} disabled={busy}
            >
              {busy ? 'Hospedando' : 'Hospedar PDF'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
