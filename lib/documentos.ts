// Idade de documento técnico para destaque proporcional
// (auditoria de 2026-12-28: documento sem revisão há mais de um
// ano aparecia igual aos demais).
//
// A idade conta da última atualização registrada, ou da criação
// quando não há atualização. Documento obsoleto não cobra revisão:
// ele já saiu de uso. Os limiares são de leitura, não de validade
// oficial: nenhum documento "vence" por esta regra sozinha.

export interface DocumentAge {
  days: number;
  level: 'recente' | 'atencao' | 'vencida';
  label: string;
}

export const DOCUMENT_REVIEW_ATTENTION_DAYS = 180;
export const DOCUMENT_REVIEW_OVERDUE_DAYS = 365;

export function documentAge(
  doc: {
    status: string;
    created_at?: string | null;
    updated_at?: string | null;
  },
  now: Date = new Date(),
): DocumentAge | null {
  if (doc.status === 'Obsoleto') return null;
  const stamp = doc.updated_at ?? doc.created_at;
  if (!stamp) return null;
  const time = new Date(stamp).getTime();
  if (!Number.isFinite(time)) return null;
  const days = Math.max(
    0, Math.floor((now.getTime() - time) / 86_400_000));
  if (days > DOCUMENT_REVIEW_OVERDUE_DAYS) {
    return {
      days,
      level: 'vencida',
      label: `sem revisão há ${days} dias`,
    };
  }
  if (days > DOCUMENT_REVIEW_ATTENTION_DAYS) {
    return {
      days,
      level: 'atencao',
      label: `sem revisão há ${days} dias`,
    };
  }
  return { days, level: 'recente', label: `revisado há ${days} dias` };
}

export function documentsNeedingReview<T extends {
  status: string;
  created_at?: string | null;
  updated_at?: string | null;
}>(docs: readonly T[], now: Date = new Date()): T[] {
  return docs.filter(
    (doc) => documentAge(doc, now)?.level === 'vencida');
}
