// Regulamento da competição: fonte única de leitura.
//
// O documento oficial mora no cadastro de documentos (semeado na
// 0042 com o PDF público da SAE BRASIL) e a aba Regulamento lê dele:
// atualizar versão e link no documento oficial atualiza a aba, sem
// código novo. Sem documento cadastrado, cai no link oficial
// conhecido, declarado como tal na tela. Arquivo no bucket privado
// (storage_path) tem precedência e só abre por URL assinada.

import { REGULATION_LABEL, REGULATION_URL } from './subsystem-pages';
import type { EngDocument } from './types';

export interface RegulationSource {
  title: string;
  version: string | null;
  /** PDF externo oficial, quando a fonte é link. */
  externalUrl: string | null;
  /** Arquivo no bucket privado documentos, quando a fonte é upload. */
  storagePath: string | null;
  /** true quando veio do documento cadastrado, false no link conhecido. */
  fromRecord: boolean;
  notes: string | null;
}

/** Documento do regulamento: tipo Regulamento aprovado, o mais novo. */
export function findRegulationDocument(
  documents: EngDocument[],
): EngDocument | undefined {
  const candidates = documents.filter((d) =>
    d.doc_type === 'Regulamento'
    || d.title.includes('Regulamento Administrativo e Técnico'));
  const approved = candidates.filter((d) => d.status === 'Aprovado');
  const pool = approved.length > 0 ? approved : candidates;
  return [...pool].sort((a, b) =>
    String(b.created_at).localeCompare(String(a.created_at)))[0];
}

export function regulationSource(documents: EngDocument[]): RegulationSource {
  const doc = findRegulationDocument(documents);
  if (doc && (doc.storage_path || doc.external_url)) {
    return {
      title: doc.title,
      version: doc.version || null,
      externalUrl: doc.storage_path ? null : (doc.external_url ?? null),
      storagePath: doc.storage_path ?? null,
      fromRecord: true,
      notes: doc.notes ?? null,
    };
  }
  return {
    title: REGULATION_LABEL,
    version: 'emenda 06/2025',
    externalUrl: REGULATION_URL,
    storagePath: null,
    fromRecord: false,
    notes: null,
  };
}

/** Host oficial do PDF público da SAE BRASIL. */
export const REGULATION_OFFICIAL_HOST = 'arquivos.saebrasil.org.br';

/**
 * Link de download: PDF do host oficial baixa pela rota própria, que
 * entrega o arquivo como anexo (download entre origens é ignorado
 * pelo navegador). Outro host abre direto, sem fingir download.
 */
export function regulationDownloadHref(externalUrl: string): string {
  try {
    const url = new URL(externalUrl);
    if (url.protocol === 'https:' && url.hostname === REGULATION_OFFICIAL_HOST) {
      return `/api/regulamento/download?url=${encodeURIComponent(externalUrl)}`;
    }
  } catch {
    return externalUrl;
  }
  return externalUrl;
}

export function regulationFileName(externalUrl: string): string {
  try {
    const name = decodeURIComponent(
      new URL(externalUrl).pathname.split('/').filter(Boolean).pop() ?? '');
    if (name.toLowerCase().endsWith('.pdf')) return name;
  } catch {
    // cai no nome padrão abaixo
  }
  return 'regulamento-baja-sae-brasil.pdf';
}
