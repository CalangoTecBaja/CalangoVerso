// Regulamento da competição: fonte única de leitura, hospedada no site.
//
// O PDF mora no bucket privado documentos (storage_path no documento
// oficial cadastrado) e a aba Regulamento lê dele por URL assinada da
// sessão. Link externo cadastrado, Google Drive incluído, nunca vira
// incorporação: sem arquivo hospedado, a fonte declara a falta e a aba
// oferece o upload para quem gerencia a documentação. Enquanto isso, a
// emenda oficial conhecida pode ser lida pela rota do próprio site,
// declarada como versão conhecida, sem fingir que é a emenda cadastrada.

import { REGULATION_LABEL, REGULATION_URL } from './subsystem-pages';
import type { EngDocument } from './types';

export interface RegulationSource {
  title: string;
  version: string | null;
  /** Arquivo hospedado no bucket privado documentos, quando existe. */
  storagePath: string | null;
  /** true só com PDF hospedado no site. */
  hosted: boolean;
  /** Documento cadastrado que manda na aba, quando existe. */
  documentId: string | null;
  /** Origem externa cadastrada sem hospedagem, só para declarar. */
  registeredExternal: 'google' | 'externo' | null;
  /** true quando veio do documento cadastrado, false sem cadastro. */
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
  // Rascunhos e documentos em revisão nunca são a versão oficial.
  return [...approved].sort((a, b) =>
    String(b.created_at).localeCompare(String(a.created_at)))[0];
}

function externalKind(url: string | null | undefined): 'google' | 'externo' | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    if (host === 'drive.google.com' || host === 'docs.google.com') return 'google';
  } catch {
    return 'externo';
  }
  return 'externo';
}

export function regulationSource(documents: EngDocument[]): RegulationSource {
  const doc = findRegulationDocument(documents);
  if (doc) {
    return {
      title: doc.title,
      version: doc.version || null,
      storagePath: doc.storage_path ?? null,
      hosted: Boolean(doc.storage_path),
      documentId: doc.id,
      registeredExternal: doc.storage_path
        ? null
        : externalKind(doc.external_url),
      fromRecord: true,
      notes: doc.notes ?? null,
    };
  }
  return {
    title: 'Regulamento Administrativo e Técnico Baja SAE Brasil',
    version: null,
    storagePath: null,
    hosted: false,
    documentId: null,
    registeredExternal: null,
    fromRecord: false,
    notes: null,
  };
}

/** Emenda oficial conhecida, servida só pela rota do próprio site. */
export const REGULATION_KNOWN = {
  label: REGULATION_LABEL,
  version: 'emenda 06/2025',
  url: REGULATION_URL,
};

/** Host oficial do PDF público da SAE BRASIL. */
export const REGULATION_OFFICIAL_HOST = 'arquivos.saebrasil.org.br';

/** Leitura da emenda conhecida pela rota do site, nunca incorporação externa. */
export function regulationKnownReadHref(): string {
  return '/api/regulamento/download?modo=leitura';
}

export function regulationKnownDownloadHref(): string {
  return '/api/regulamento/download';
}

export function regulationFileName(version?: string | null): string {
  const slug = (version ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug
    ? `regulamento-baja-sae-brasil-${slug}.pdf`
    : 'regulamento-baja-sae-brasil.pdf';
}

/** Caminho no bucket privado para o PDF hospedado pela equipe. */
export function regulationStoragePath(fileName: string, unique: string): string {
  const safe = fileName.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
    || 'regulamento.pdf';
  const pdf = safe.toLowerCase().endsWith('.pdf') ? safe : `${safe}.pdf`;
  return `regulamento/${unique}-${pdf}`;
}
