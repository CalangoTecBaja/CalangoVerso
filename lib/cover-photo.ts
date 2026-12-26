// Foto de capa do protótipo e foto de premiação (CP1/CP2, 2026-12-25).
//
// Mesmo espírito da foto de perfil (lib/profile-photo.ts): entrada
// generosa de celular (até 10 MB), otimização no navegador antes de
// gravar e teto declarado do que fica gravado. Diferenças: capa é
// paisagem 16:9 com ponto focal ajustável, lado maior até 1600 px e
// teto em torno de 500 KB; foto de troféu/certificado mantém a
// proporção original. SEM remoção de fundo: o segmentador atual é de
// pessoa, não de carro, e o fundo de oficina, pista e pódio é
// contexto que conta a história.
//
// Onde grava (modo Supabase): bucket privado `prototipos`, caminho
// `<prototype_id>/capa.<ext>` (migration 0039); premiação no bucket
// privado `competicoes`, prefixo `premiacoes/<competition_id>/`.
// Exibição por URL
// assinada curta, com cache na sessão. No demo, quem chama guarda a
// data URL otimizada no próprio registro, marcada [DEMO] pela tela.

import { getSupabaseBrowserClient } from './supabase/client';
import {
  dataUrlBytes, formatPhotoBytes, validateProfilePhotoFile,
} from './profile-photo';

export { formatPhotoBytes };

export const COVER_PHOTO_MAX_INPUT_BYTES = 10 * 1024 * 1024;
export const COVER_PHOTO_MAX_INPUT_LABEL = '10 MB';
export const COVER_PHOTO_MAX_DIMENSION = 1600;
export const COVER_PHOTO_MAX_STORED_BYTES = 500 * 1024;
export const COVER_PHOTO_ACCEPT =
  'image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif';

export const PROTOTYPE_PHOTO_BUCKET = 'prototipos';
export const COMPETITION_PHOTO_BUCKET = 'competicoes';

/** Caminho da capa no bucket privado: um arquivo por carro, sobrescrito. */
export function coverPhotoPath(
  prototypeId: string, extension = 'webp',
): string {
  const ext = extension.replace(/^\./, '').toLowerCase() || 'webp';
  return `${prototypeId}/capa.${ext}`;
}

/** Caminho da foto de premiação: prefixo reservado da 0039, nome único. */
export function awardPhotoPath(competitionId: string): string {
  const unique = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `premiacoes/${competitionId}/${unique}.webp`;
}

/** Erro em português, ou null se o arquivo pode entrar. */
export function validateCoverPhotoFile(file: {
  size: number; type: string; name?: string;
}): string | null {
  // Mesma régua da foto de perfil: 10 MB e tipos de imagem aceitos.
  return validateProfilePhotoFile(file);
}

export interface CoverCropPlan {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  width: number;
  height: number;
}

/**
 * Recorte 16:9 em volta do ponto focal (0 a 1 nos dois eixos), sem
 * ampliar além do original e com lado maior até o teto. Lógica pura,
 * testável sem navegador.
 */
export function planCoverCrop(
  sourceWidth: number,
  sourceHeight: number,
  focusX = 0.5,
  focusY = 0.5,
  maxDimension = COVER_PHOTO_MAX_DIMENSION,
): CoverCropPlan {
  const w = Math.max(1, Math.floor(sourceWidth));
  const h = Math.max(1, Math.floor(sourceHeight));
  const ratio = 16 / 9;
  let sw = w;
  let sh = Math.floor(w / ratio);
  if (sh > h) {
    sh = h;
    sw = Math.floor(h * ratio);
  }
  sw = Math.max(1, sw);
  sh = Math.max(1, sh);
  const fx = Math.min(1, Math.max(0, focusX));
  const fy = Math.min(1, Math.max(0, focusY));
  const sx = Math.min(w - sw, Math.max(0, Math.round(fx * w - sw / 2)));
  const sy = Math.min(h - sh, Math.max(0, Math.round(fy * h - sh / 2)));
  const scale = Math.min(1, maxDimension / Math.max(sw, sh));
  return {
    sx, sy, sw, sh,
    width: Math.max(1, Math.round(sw * scale)),
    height: Math.max(1, Math.round(sh * scale)),
  };
}

/** Dimensão de saída mantendo a proporção (foto de premiação). */
export function planFreePhotoSize(
  sourceWidth: number,
  sourceHeight: number,
  maxDimension = COVER_PHOTO_MAX_DIMENSION,
): { width: number; height: number } {
  const w = Math.max(1, Math.floor(sourceWidth));
  const h = Math.max(1, Math.floor(sourceHeight));
  const scale = Math.min(1, maxDimension / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

export interface OptimizedCoverPhoto {
  blob: Blob;
  dataUrl: string;
  mime: string;
  width: number;
  height: number;
  /** Tamanho do binário que será gravado, sem o inchaço do base64. */
  storedBytes: number;
  inputBytes: number;
}

interface DecodedPhoto {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

async function decodePhoto(file: File): Promise<DecodedPhoto> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      } as ImageBitmapOptions);
      return {
        source: bitmap, width: bitmap.width, height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      // Cai para o caminho <img> abaixo (HEIC e afins dependem dele).
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return {
      source: img, width: img.naturalWidth, height: img.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(
      'Não foi possível ler essa imagem neste navegador. Tente JPG ou PNG.',
    );
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  const mime = dataUrl.slice(5, comma).split(';')[0] || 'image/webp';
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export interface OptimizeCoverPhotoOptions {
  /** '16:9' para capa do carro; 'livre' para troféu/certificado. */
  aspect?: '16:9' | 'livre';
  focusX?: number;
  focusY?: number;
  maxDimension?: number;
  maxStoredBytes?: number;
}

/**
 * Otimiza no navegador: recorte (capa), redimensiona e codifica em
 * WebP descendo qualidade e dimensão até caber no teto gravado.
 * Navegador sem WebP de saída cai para JPEG, declarado no mime.
 * Lança Error com mensagem em português pronta para a tela.
 */
export async function optimizeCoverPhoto(
  file: File,
  options: OptimizeCoverPhotoOptions = {},
): Promise<OptimizedCoverPhoto> {
  const invalid = validateCoverPhotoFile(file);
  if (invalid) throw new Error(invalid);
  const aspect = options.aspect ?? '16:9';
  const maxDimension = options.maxDimension ?? COVER_PHOTO_MAX_DIMENSION;
  const maxStoredBytes = options.maxStoredBytes ?? COVER_PHOTO_MAX_STORED_BYTES;
  const decoded = await decodePhoto(file);
  try {
    if (!decoded.width || !decoded.height) {
      throw new Error('Não foi possível ler essa imagem. Tente JPG ou PNG.');
    }
    const draw = (dimension: number): HTMLCanvasElement => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('O navegador não conseguiu otimizar a foto.');
      if (aspect === '16:9') {
        const plan = planCoverCrop(
          decoded.width, decoded.height,
          options.focusX ?? 0.5, options.focusY ?? 0.5, dimension,
        );
        canvas.width = plan.width;
        canvas.height = plan.height;
        // Fundo branco: transparência não vira preto no fallback JPEG.
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, plan.width, plan.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(
          decoded.source, plan.sx, plan.sy, plan.sw, plan.sh,
          0, 0, plan.width, plan.height,
        );
      } else {
        const size = planFreePhotoSize(decoded.width, decoded.height, dimension);
        canvas.width = size.width;
        canvas.height = size.height;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size.width, size.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(decoded.source, 0, 0, size.width, size.height);
      }
      return canvas;
    };
    // Qualidade alta primeiro; só desce se estourar o teto gravado.
    const attempts: Array<{ dimension: number; quality: number }> = [
      { dimension: maxDimension, quality: 0.9 },
      { dimension: maxDimension, quality: 0.82 },
      { dimension: Math.round(maxDimension * 0.8), quality: 0.82 },
      { dimension: Math.round(maxDimension * 0.62), quality: 0.78 },
      { dimension: Math.round(maxDimension * 0.5), quality: 0.72 },
    ];
    let best: OptimizedCoverPhoto | null = null;
    for (const attempt of attempts) {
      const canvas = draw(attempt.dimension);
      let dataUrl = canvas.toDataURL('image/webp', attempt.quality);
      if (!dataUrl.startsWith('data:image/webp')) {
        dataUrl = canvas.toDataURL('image/jpeg', attempt.quality);
      }
      const blob = dataUrlToBlob(dataUrl);
      best = {
        blob,
        dataUrl,
        mime: blob.type,
        width: canvas.width,
        height: canvas.height,
        storedBytes: dataUrlBytes(dataUrl),
        inputBytes: file.size,
      };
      if (best.storedBytes <= maxStoredBytes) break;
    }
    if (!best) throw new Error('O navegador não conseguiu otimizar a foto.');
    return best;
  } finally {
    decoded.release();
  }
}

// ---------------------------------------------------------------------------
// Storage privado: upload e URL assinada curta, com cache na sessão.
// ---------------------------------------------------------------------------

const SIGNED_URL_TTL_SECONDS = 15 * 60;
const signedCache = new Map<string, { url: string; expiresAt: number }>();

function storageErrorText(bucket: string, message: string): string {
  if (/bucket not found/i.test(message)) {
    return bucket === PROTOTYPE_PHOTO_BUCKET
      ? 'Foto indisponível neste ambiente: falta aplicar a migration 0039 (bucket privado de protótipos). Nada foi gravado.'
      : 'Foto indisponível neste ambiente: o bucket privado de competições não foi encontrado. Nada foi gravado.';
  }
  if (/row-level security|unauthorized|permission/i.test(message)) {
    return 'Sem permissão para gravar esta foto com o seu cargo.';
  }
  return `Erro ao gravar a foto: ${message}`;
}

/** Sobe a foto otimizada (sobrescreve a capa do mesmo carro). */
export async function uploadStoredPhoto(
  bucket: string, path: string, photo: OptimizedCoverPhoto,
): Promise<void> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) throw new Error('Sessão Supabase indisponível.');
  const { error } = await supabase.storage.from(bucket).upload(path, photo.blob, {
    contentType: photo.mime,
    upsert: true,
  });
  if (error) throw new Error(storageErrorText(bucket, error.message));
  // Capa trocada no mesmo caminho: a URL assinada em cache mostraria
  // a foto antiga até vencer. Sai do cache na hora.
  signedCache.delete(`${bucket}:${path}`);
}

/** Apaga a foto do bucket. Falha aqui não desfaz o registro já salvo. */
export async function removeStoredPhoto(
  bucket: string, path: string,
): Promise<void> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return;
  signedCache.delete(`${bucket}:${path}`);
  await supabase.storage.from(bucket).remove([path]);
}

/**
 * URL de exibição: data URL (demo) passa direto; caminho de bucket
 * privado vira URL assinada de 15 minutos, reaproveitada do cache da
 * sessão enquanto válida. Erro lança com mensagem pronta para a tela.
 */
export async function storedPhotoUrl(
  bucket: string, path: string,
): Promise<string> {
  if (path.startsWith('data:')) return path;
  const key = `${bucket}:${path}`;
  const cached = signedCache.get(key);
  if (cached && cached.expiresAt > Date.now() + 30_000) return cached.url;
  const supabase = getSupabaseBrowserClient();
  if (!supabase) throw new Error('Sessão Supabase indisponível.');
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
  if (error || !data?.signedUrl) {
    throw new Error(storageErrorText(
      bucket, error?.message ?? 'sem URL assinada'));
  }
  signedCache.set(key, {
    url: data.signedUrl,
    expiresAt: Date.now() + SIGNED_URL_TTL_SECONDS * 1000,
  });
  return data.signedUrl;
}
