// Foto de capa do protótipo e foto de premiação (CP1/CP2, 2026-12-25).
//
// Mesmo espírito da foto de perfil (lib/profile-photo.ts): entrada
// generosa de celular (até 10 MB), otimização no navegador antes de
// gravar e teto declarado do que fica gravado. Diferenças: capa é
// paisagem 16:9 com ponto focal ajustável, lado maior até 1600 px e
// teto em torno de 500 KB; foto de troféu/certificado mantém a
// proporção original.
//
// Fundo transparente (pedido de Marcelo, 2026-12-25): a capa remove
// o fundo por padrão, como a foto de perfil. Fundo uniforme (branco
// de foto de estúdio) sai pelo algoritmo clássico ancorado na cor
// do fundo, em resolução cheia; fundo movimentado vai para a
// segmentação geral DeepLab v3 local (lib/background-removal.ts),
// que mantém veículo e pessoa. A foto nunca sai do aparelho.
// Limite honesto: modelo geral de 257 px erra borda fina (gaiola,
// pneu, suspensão) e carro muito diferente do Pascal VOC pode
// recortar parcial; a prévia quadriculada com alternância
// transparente e original deixa rejeitar resultado ruim, e falha
// total declara em vez de gravar fundo branco calado. Foto de
// premiação nasce com o fundo original (troféu e certificado não
// são classe do modelo), com a mesma caixa disponível para ligar.
//
// Onde grava (modo Supabase): bucket privado `prototipos`, caminho
// `<prototype_id>/capa.<ext>` (migration 0039); premiação no bucket
// privado `competicoes`, prefixo `premiacoes/<competition_id>/`.
// Exibição por URL
// assinada curta, com cache na sessão. No demo, quem chama guarda a
// data URL otimizada no próprio registro, marcada [DEMO] pela tela.

import { getSupabaseBrowserClient } from './supabase/client';
import {
  applyConfidenceMask, cornerColorSpread, dataUrlBytes,
  floodFillPersonMask, formatPhotoBytes, hasRealTransparency,
  maskCoverage, validateProfilePhotoFile,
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

export interface CoverPhotoVariant {
  blob: Blob;
  dataUrl: string;
  mime: string;
  width: number;
  height: number;
  storedBytes: number;
}

export interface OptimizedCoverPhoto extends CoverPhotoVariant {
  /** Tamanho do binário que será gravado, sem o inchaço do base64. */
  inputBytes: number;
  /** true quando a variante escolhida é a transparente. */
  transparent: boolean;
  /** Como o fundo saiu: modelo local, algoritmo clássico, já
   * transparente no arquivo enviado, ou nada. */
  backgroundMethod: 'modelo' | 'classico' | 'original' | null;
  /** O arquivo enviado já tinha transparência real e ela foi
   * mantida, sem rodar remoção de fundo. */
  sourceTransparent: boolean;
  /** Remoção pedida e não conseguida: a tela oferece tentar de novo
   * ou manter o original como escolha explícita, nunca silencioso. */
  backgroundFailed: boolean;
  original: CoverPhotoVariant;
  transparentVariant: CoverPhotoVariant | null;
}

/** Troca a variante escolhida sem recodificar: a prévia alterna e o
 * que grava é exatamente a variante mostrada. */
export function chooseCoverVariant(
  photo: OptimizedCoverPhoto,
  transparent: boolean,
): OptimizedCoverPhoto {
  // Arquivo já transparente não tem variante de fundo branco para
  // voltar: a escolha fica na transparente mantida.
  const keep = photo.sourceTransparent || transparent;
  const variant = keep && photo.transparentVariant
    ? photo.transparentVariant
    : photo.original;
  return {
    ...photo,
    ...variant,
    transparent: Boolean(keep && photo.transparentVariant),
  };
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

export type CoverPhotoStage =
  | 'otimizando' | 'baixando-modelo' | 'removendo-fundo';

export interface OptimizeCoverPhotoOptions {
  /** '16:9' para capa do carro; 'livre' para troféu/certificado. */
  aspect?: '16:9' | 'livre';
  focusX?: number;
  focusY?: number;
  maxDimension?: number;
  maxStoredBytes?: number;
  /** Remover o fundo e gravar com transparência. Padrão: ligado na
   * capa 16:9, desligado na foto livre de premiação. */
  removeBackground?: boolean;
  onStage?: (stage: CoverPhotoStage) => void;
}

/**
 * Otimiza no navegador: recorte (capa), redimensiona e codifica em
 * WebP descendo qualidade e dimensão até caber no teto gravado.
 * Com remoção de fundo, devolve as duas variantes (transparente
 * escolhida por padrão e original) para a prévia alternar.
 * Transparente nunca vira JPEG: WebP com alfa, PNG de reserva.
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
  const removeBackground = options.removeBackground ?? aspect === '16:9';
  options.onStage?.('otimizando');
  const decoded = await decodePhoto(file);
  try {
    if (!decoded.width || !decoded.height) {
      throw new Error('Não foi possível ler essa imagem. Tente JPG ou PNG.');
    }
    const draw = (
      dimension: number, whiteBackground: boolean,
    ): HTMLCanvasElement => {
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
        if (whiteBackground) {
          // Fundo branco: transparência não vira preto no fallback JPEG.
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, plan.width, plan.height);
        }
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
        if (whiteBackground) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, size.width, size.height);
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(decoded.source, 0, 0, size.width, size.height);
      }
      return canvas;
    };
    const encode = (
      makeCanvas: (dimension: number) => HTMLCanvasElement,
      transparent: boolean,
    ): CoverPhotoVariant => {
      // Qualidade alta primeiro; só desce se estourar o teto gravado.
      const attempts: Array<{ dimension: number; quality: number }> = [
        { dimension: maxDimension, quality: 0.9 },
        { dimension: maxDimension, quality: 0.82 },
        { dimension: Math.round(maxDimension * 0.8), quality: 0.82 },
        { dimension: Math.round(maxDimension * 0.62), quality: 0.78 },
        { dimension: Math.round(maxDimension * 0.5), quality: 0.72 },
        { dimension: Math.round(maxDimension * 0.38), quality: 0.7 },
      ];
      let best: CoverPhotoVariant | null = null;
      for (const attempt of attempts) {
        const canvas = makeCanvas(attempt.dimension);
        let dataUrl = canvas.toDataURL('image/webp', attempt.quality);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = transparent
            ? canvas.toDataURL('image/png')
            : canvas.toDataURL('image/jpeg', attempt.quality);
        }
        const blob = dataUrlToBlob(dataUrl);
        best = {
          blob,
          dataUrl,
          mime: blob.type,
          width: canvas.width,
          height: canvas.height,
          storedBytes: dataUrlBytes(dataUrl),
        };
        if (best.storedBytes <= maxStoredBytes) break;
      }
      if (!best) throw new Error('O navegador não conseguiu otimizar a foto.');
      return best;
    };
    // Sonda sem fundo branco: PNG já recortado mantém o alfa de
    // ponta a ponta e nenhuma remoção roda. Antes a variante
    // original sempre preenchia branco e, com a remoção desligada
    // (premiação) ou falhando, a foto ganhava fundo branco.
    const probe = draw(maxDimension, false);
    const probeCtx = probe.getContext('2d');
    const sourceTransparent = probeCtx
      ? hasRealTransparency(
        probeCtx.getImageData(0, 0, probe.width, probe.height).data)
      : false;
    let transparentVariant: CoverPhotoVariant | null = null;
    let backgroundMethod: OptimizedCoverPhoto['backgroundMethod'] = null;
    let backgroundFailed = false;
    let original: CoverPhotoVariant;
    if (sourceTransparent) {
      transparentVariant = encode((d) => draw(d, false), true);
      original = transparentVariant;
      backgroundMethod = 'original';
    } else {
      original = encode((d) => draw(d, true), false);
    }
    if (removeBackground && !sourceTransparent) {
      options.onStage?.('removendo-fundo');
      const work = probe;
      const ctx = work.getContext('2d');
      if (!ctx) {
        backgroundFailed = true;
      } else {
        const image = ctx.getImageData(0, 0, work.width, work.height);
        const plausible = (c: ArrayLike<number>) => {
          const coverage = maskCoverage(c);
          return coverage >= 0.02 && coverage <= 0.98;
        };
        let confidence: ArrayLike<number> | null = null;
        let maskWidth = work.width;
        let maskHeight = work.height;
        // Fundo uniforme: o clássico recorta em resolução cheia e
        // dispensa o modelo. Dispersão de canto baixa é a prova.
        const uniform = cornerColorSpread(
          image.data, work.width, work.height) <= 18;
        if (uniform) {
          const classic = floodFillPersonMask(
            image.data, work.width, work.height);
          if (plausible(classic)) {
            confidence = classic;
            backgroundMethod = 'classico';
          }
        }
        if (!confidence) {
          try {
            const { segmentVehicle } = await import('./background-removal');
            const mask = await segmentVehicle(work, options.onStage);
            if (plausible(mask.confidence)) {
              confidence = mask.confidence;
              maskWidth = mask.width;
              maskHeight = mask.height;
              backgroundMethod = 'modelo';
            }
          } catch {
            // Modelo não carregou (rede, CSP, runtime): clássico abaixo.
          }
        }
        if (!confidence && !uniform) {
          const classic = floodFillPersonMask(
            image.data, work.width, work.height);
          if (plausible(classic)) {
            confidence = classic;
            maskWidth = work.width;
            maskHeight = work.height;
            backgroundMethod = 'classico';
          }
        }
        if (!confidence) {
          backgroundFailed = true;
          backgroundMethod = null;
        } else {
          applyConfidenceMask(
            image.data, work.width, work.height,
            confidence, maskWidth, maskHeight);
          ctx.putImageData(image, 0, 0);
          transparentVariant = encode((dimension) => {
            if (dimension >= work.width && dimension >= work.height) {
              return work;
            }
            const scale = dimension / Math.max(work.width, work.height);
            const smaller = document.createElement('canvas');
            smaller.width = Math.max(1, Math.round(work.width * scale));
            smaller.height = Math.max(1, Math.round(work.height * scale));
            const sctx = smaller.getContext('2d');
            if (!sctx) {
              throw new Error('O navegador não conseguiu otimizar a foto.');
            }
            sctx.imageSmoothingEnabled = true;
            sctx.imageSmoothingQuality = 'high';
            sctx.drawImage(work, 0, 0, smaller.width, smaller.height);
            return smaller;
          }, true);
        }
      }
    }
    const chosen = transparentVariant ?? original;
    return {
      ...chosen,
      inputBytes: file.size,
      transparent: Boolean(transparentVariant),
      backgroundMethod: transparentVariant ? backgroundMethod : null,
      sourceTransparent,
      backgroundFailed,
      original,
      transparentVariant,
    };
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
    // A tela só oferece o envio a quem tem a permissão de escrita;
    // recusa do banco aqui é a policy antiga da 0039 sem a correção
    // da 0041 (ambiguidade de coluna), ou cargo sem a permissão.
    return 'O banco recusou gravar esta foto. Se o seu cargo deveria gravar, falta aplicar a migration 0041 no Supabase. Nada foi gravado.';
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
