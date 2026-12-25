// Foto de perfil: entrada generosa, gravação pequena.
//
// Antes o arquivo tinha de caber em 600 KB e era gravado como veio,
// em base64 no perfil, viajando em toda carga do diretório. Agora a
// entrada aceita foto de celular (até 10 MB) e o navegador otimiza
// antes de gravar: recorte quadrado central, 320x320 (o maior uso é
// 88px no perfil e a carteirinha; 320 cobre retina com folga) e
// WebP com qualidade ajustada até caber no teto gravado. O que viaja
// no diretório continua pequeno, menor que o limite antigo.
//
// Migrar para Storage continua sendo a F3: exige bucket, policies e
// migração das fotos atuais. Até lá, base64 otimizado com teto
// declarado é o limite honesto.

export const PROFILE_PHOTO_MAX_INPUT_BYTES = 10 * 1024 * 1024;
export const PROFILE_PHOTO_MAX_INPUT_LABEL = '10 MB';
export const PROFILE_PHOTO_OUTPUT_SIZE = 320;
/** Teto do binário gravado (antes do base64, que infla ~33%). */
export const PROFILE_PHOTO_MAX_STORED_BYTES = 120 * 1024;
export const PROFILE_PHOTO_ACCEPT =
  'image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif';

const ACCEPTED_TYPES = new Set(PROFILE_PHOTO_ACCEPT.split(','));

export interface ProfilePhotoFileLike {
  size: number;
  type: string;
  name?: string;
}

/** Erro em português, ou null se o arquivo pode entrar. */
export function validateProfilePhotoFile(
  file: ProfilePhotoFileLike,
): string | null {
  if (file.size <= 0) return 'O arquivo da foto está vazio.';
  if (file.size > PROFILE_PHOTO_MAX_INPUT_BYTES) {
    return `Foto acima de ${PROFILE_PHOTO_MAX_INPUT_LABEL}: escolha uma imagem menor.`;
  }
  // Alguns navegadores entregam type vazio para HEIC; a decodificação
  // decide. Type presente e fora da lista é recusa imediata.
  if (file.type && !ACCEPTED_TYPES.has(file.type)) {
    return 'O arquivo não é uma imagem aceita. Use JPG, PNG, WebP, GIF ou HEIC.';
  }
  return null;
}

export interface PhotoCropPlan {
  sx: number;
  sy: number;
  side: number;
  size: number;
}

/** Recorte quadrado central, sem ampliar imagem menor que a saída. */
export function planProfilePhotoCrop(
  width: number,
  height: number,
  targetSize = PROFILE_PHOTO_OUTPUT_SIZE,
): PhotoCropPlan {
  const side = Math.max(1, Math.floor(Math.min(width, height)));
  return {
    sx: Math.floor((width - side) / 2),
    sy: Math.floor((height - side) / 2),
    side,
    size: Math.max(1, Math.min(targetSize, side)),
  };
}

/** Bytes do binário por trás de uma data URL base64. */
export function dataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return 0;
  const payload = dataUrl.slice(comma + 1);
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((payload.length * 3) / 4) - padding);
}

export function formatPhotoBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export interface OptimizedProfilePhoto {
  dataUrl: string;
  /** Tamanho do binário gravado, sem o inchaço do base64. */
  storedBytes: number;
  inputBytes: number;
  width: number;
  height: number;
}

async function decodePhoto(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}> {
  // createImageBitmap aplica a orientação do EXIF: foto de celular
  // em pé não entra deitada.
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      // Cai para o caminho do <img>, que também decodifica HEIC
      // onde o navegador suporta.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(
      'Não foi possível ler essa imagem. Tente JPG ou PNG.',
    );
  }
}

/**
 * Otimiza a foto no navegador e devolve a data URL pronta para
 * gravar. Lança Error com mensagem em português pronta para a tela.
 */
export async function optimizeProfilePhoto(
  file: File,
): Promise<OptimizedProfilePhoto> {
  const invalid = validateProfilePhotoFile(file);
  if (invalid) throw new Error(invalid);
  const decoded = await decodePhoto(file);
  try {
    if (!decoded.width || !decoded.height) {
      throw new Error('Não foi possível ler essa imagem. Tente JPG ou PNG.');
    }
    // Qualidade e dimensão descem até caber no teto gravado. Foto
    // comum de rosto cabe já na primeira tentativa.
    const attempts: Array<{ size: number; quality: number }> = [
      { size: PROFILE_PHOTO_OUTPUT_SIZE, quality: 0.82 },
      { size: PROFILE_PHOTO_OUTPUT_SIZE, quality: 0.68 },
      { size: 256, quality: 0.62 },
      { size: 192, quality: 0.55 },
    ];
    let best: OptimizedProfilePhoto | null = null;
    for (const attempt of attempts) {
      const plan = planProfilePhotoCrop(
        decoded.width, decoded.height, attempt.size);
      const canvas = document.createElement('canvas');
      canvas.width = plan.size;
      canvas.height = plan.size;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('O navegador não conseguiu otimizar a foto.');
      // Fundo branco: transparência de PNG/GIF não vira preto no
      // fallback JPEG, e no WebP o fundo só aparece onde era vazado.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, plan.size, plan.size);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        decoded.source,
        plan.sx, plan.sy, plan.side, plan.side,
        0, 0, plan.size, plan.size,
      );
      let dataUrl = canvas.toDataURL('image/webp', attempt.quality);
      if (!dataUrl.startsWith('data:image/webp')) {
        dataUrl = canvas.toDataURL('image/jpeg', attempt.quality);
      }
      const storedBytes = dataUrlBytes(dataUrl);
      best = {
        dataUrl,
        storedBytes,
        inputBytes: file.size,
        width: plan.size,
        height: plan.size,
      };
      if (storedBytes <= PROFILE_PHOTO_MAX_STORED_BYTES) break;
    }
    if (!best) throw new Error('O navegador não conseguiu otimizar a foto.');
    return best;
  } finally {
    decoded.release();
  }
}
