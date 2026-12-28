'use client';

// Aba Regulamento (pedido do Marcelo, 2026-12-27): hub próprio na
// barra lateral principal, leitura online e download do PDF, para
// todo membro aprovado. Saiu da página de subsistema, onde ficava
// repetido em cada um dos sete. A fonte continua sendo o documento
// oficial cadastrado; arquivo no bucket privado abre só por URL
// assinada, nunca em link público permanente.

import { useEffect, useMemo, useState } from 'react';
import { Download, ExternalLink } from 'lucide-react';
import { useHub } from '@/lib/store';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import {
  regulationDownloadHref, regulationFileName, regulationSource,
} from '@/lib/regulamento';
import { subsystemPageTemplate } from '@/lib/subsystem-pages';
import { btnGhost, btnPrimary } from '../ui';
import { Pill, SectionBlock } from './shared';

const SIGNED_URL_TTL_SECONDS = 60 * 60;

export function RegulamentoModule() {
  const { data, mode } = useHub();
  const source = useMemo(
    () => regulationSource(data.documents), [data.documents]);
  const [signed, setSigned] = useState<{
    read: string; download: string;
  } | null>(null);
  const [signedError, setSignedError] = useState(false);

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
    void Promise.all([
      bucket.createSignedUrl(source.storagePath, SIGNED_URL_TTL_SECONDS),
      bucket.createSignedUrl(source.storagePath, SIGNED_URL_TTL_SECONDS, {
        download: regulationFileName(source.externalUrl ?? ''),
      }),
    ]).then(([read, download]) => {
      if (!alive) return;
      if (read.error || !read.data?.signedUrl) { setSignedError(true); return; }
      setSigned({
        read: read.data.signedUrl,
        download: download.data?.signedUrl ?? read.data.signedUrl,
      });
    }).catch(() => { if (alive) setSignedError(true); });
    return () => { alive = false; };
  }, [source.storagePath, source.externalUrl, mode]);

  const readUrl = source.storagePath ? signed?.read : source.externalUrl;
  const downloadUrl = source.storagePath
    ? signed?.download
    : (source.externalUrl ? regulationDownloadHref(source.externalUrl) : null);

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
        {source.storagePath && <Pill>arquivo da equipe</Pill>}
        {downloadUrl && (
          <a href={downloadUrl} className={btnPrimary}>
            <Download className="h-4 w-4" aria-hidden />
            Baixar PDF
          </a>
        )}
        {readUrl && (
          <a
            href={readUrl} target="_blank" rel="noreferrer"
            className={btnGhost}
          >
            <ExternalLink className="h-4 w-4" aria-hidden />
            Abrir em nova aba
          </a>
        )}
      </div>

      {!source.fromRecord && (
        <p className="text-xs text-neutral-600 dark:text-neutral-400">
          Documento oficial ainda não cadastrado na Documentação: a aba
          mostra o link oficial conhecido da SAE BRASIL. Conferir a cada
          emenda nova.
        </p>
      )}
      {source.notes && (
        <p className="break-words text-xs text-neutral-600 dark:text-neutral-400">
          {source.notes}
        </p>
      )}

      {readUrl ? (
        <iframe
          key={readUrl}
          src={readUrl}
          title={source.title}
          className="h-[75vh] w-full rounded-xl border border-neutral-200 bg-white dark:border-carbon-800"
        />
      ) : (
        <p className="rounded-xl border border-neutral-200 p-4 text-sm dark:border-carbon-800">
          {signedError
            ? 'Não foi possível abrir o arquivo guardado pela equipe. Tente recarregar a aba; se continuar, avise a liderança.'
            : 'Abrindo o regulamento.'}
        </p>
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
    </div>
  );
}
