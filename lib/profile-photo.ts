// Foto de perfil: entrada generosa, gravação pequena.
//
// Antes o arquivo tinha de caber em 600 KB e era gravado como veio,
// em base64 no perfil, viajando em toda carga do diretório. Agora a
// entrada aceita foto de celular (até 10 MB) e o navegador otimiza
// antes de gravar: recorte quadrado central, 768x768 (foto grande no
// cabeçalho do perfil, com detalhe preservado) e WebP em qualidade
// alta ajustada até caber no teto gravado. O que viaja
// no diretório continua pequeno, menor que o limite antigo.
//
// Migrar para Storage continua sendo a F3: exige bucket, policies e
// migração das fotos atuais. Até lá, base64 otimizado com teto
// declarado é o limite honesto.

export const PROFILE_PHOTO_MAX_INPUT_BYTES = 10 * 1024 * 1024;
export const PROFILE_PHOTO_MAX_INPUT_LABEL = '10 MB';
export const PROFILE_PHOTO_OUTPUT_SIZE = 768;
/** Teto do binário gravado (antes do base64, que infla ~33%). */
export const PROFILE_PHOTO_MAX_STORED_BYTES = 224 * 1024;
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
  /** Variante com fundo original, para alternar na prévia. */
  originalDataUrl: string;
  /** Variante com fundo transparente, quando a remoção rodou. */
  transparentDataUrl: string | null;
  /** true quando dataUrl é a variante transparente. */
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
  /** Tamanho do binário gravado, sem o inchaço do base64. */
  storedBytes: number;
  inputBytes: number;
  width: number;
  height: number;
}

export type ProfilePhotoStage =
  | 'otimizando' | 'baixando-modelo' | 'removendo-fundo';

export interface OptimizeProfilePhotoOptions {
  /** Remover o fundo e gravar com transparência. Padrão: ligado. */
  removeBackground?: boolean;
  onStage?: (stage: ProfilePhotoStage) => void;
}

// ---------------------------------------------------------------------------
// Máscara de pessoa: lógica pura, testável sem navegador.
// ---------------------------------------------------------------------------

export interface AlphaStats {
  /** Fração de pixels com alfa abaixo de 250. */
  nonOpaqueFraction: number;
  /** Fração de pixels praticamente opacos. */
  opaqueFraction: number;
  /** Transparência real: área não opaca relevante, não só a
   * franja de antialiasing de um PNG opaco. */
  hasRealTransparency: boolean;
}

/**
 * Mede o alfa dos pixels decodificados. PNG já recortado (fundo
 * transparente de verdade) tem área ampla com alfa baixo; PNG opaco
 * com canal alfa todo em 255, ou só franja de borda, não conta.
 * Lógica pura, testável sem navegador.
 */
export function alphaStats(rgba: ArrayLike<number>): AlphaStats {
  const total = Math.floor(rgba.length / 4);
  if (total === 0) {
    return { nonOpaqueFraction: 0, opaqueFraction: 0, hasRealTransparency: false };
  }
  let nonOpaque = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 250) nonOpaque += 1;
  }
  const nonOpaqueFraction = nonOpaque / total;
  return {
    nonOpaqueFraction,
    opaqueFraction: 1 - nonOpaqueFraction,
    hasRealTransparency: nonOpaqueFraction >= 0.002,
  };
}

export function hasRealTransparency(rgba: ArrayLike<number>): boolean {
  return alphaStats(rgba).hasRealTransparency;
}

/** Confiança vira alfa com borda suave, sem halo duro. */
export function confidenceToAlpha(confidence: number): number {
  const lo = 0.35;
  const hi = 0.65;
  if (confidence <= lo) return 0;
  if (confidence >= hi) return 1;
  const t = (confidence - lo) / (hi - lo);
  return t * t * (3 - 2 * t);
}

/** Fração de pixels majoritariamente pessoa (confiança acima de 0,5). */
export function maskCoverage(confidence: ArrayLike<number>): number {
  if (confidence.length === 0) return 0;
  let person = 0;
  for (let i = 0; i < confidence.length; i += 1) {
    if (confidence[i] > 0.5) person += 1;
  }
  return person / confidence.length;
}

/**
 * Aplica a máscara de confiança como alfa sobre RGBA, amostrando a
 * máscara (que pode vir menor) com interpolação bilinear. Pixel
 * totalmente transparente zera também a cor: sem franja da cor do
 * fundo antigo ao redor da pessoa.
 */
export function applyConfidenceMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  confidence: ArrayLike<number>,
  maskWidth: number,
  maskHeight: number,
): void {
  for (let y = 0; y < height; y += 1) {
    const my = maskHeight === height
      ? y : (y / Math.max(1, height - 1)) * (maskHeight - 1);
    const y0 = Math.floor(my);
    const y1 = Math.min(maskHeight - 1, y0 + 1);
    const fy = my - y0;
    for (let x = 0; x < width; x += 1) {
      const mx = maskWidth === width
        ? x : (x / Math.max(1, width - 1)) * (maskWidth - 1);
      const x0 = Math.floor(mx);
      const x1 = Math.min(maskWidth - 1, x0 + 1);
      const fx = mx - x0;
      const top = confidence[y0 * maskWidth + x0] * (1 - fx)
        + confidence[y0 * maskWidth + x1] * fx;
      const bottom = confidence[y1 * maskWidth + x0] * (1 - fx)
        + confidence[y1 * maskWidth + x1] * fx;
      const alpha = confidenceToAlpha(top * (1 - fy) + bottom * fy);
      const i = (y * width + x) * 4;
      rgba[i + 3] = Math.round(rgba[i + 3] * alpha);
      if (alpha === 0) {
        rgba[i] = 0;
        rgba[i + 1] = 0;
        rgba[i + 2] = 0;
      }
    }
  }
}

/**
 * Algoritmo clássico de reserva: preenchimento a partir das bordas
 * ancorado na cor do fundo.
 *
 * A versão anterior semeava TODOS os pixels da borda como fundo e
 * avançava por passos de cor parecida: pessoa encostando na borda
 * (ombros no recorte quadrado) virava semente e o preenchimento
 * vazava pelo degrade da pele e da roupa, apagando a pessoa inteira;
 * a guarda de cobertura então mantinha o original com fundo branco.
 *
 * Agora a cor do fundo é estimada pela mediana dos cantos, só
 * semeia borda parecida com ela, e o avanço exige as duas coisas:
 * passo local pequeno E cor ainda perto da cor do fundo. Degrade da
 * pessoa se afasta da cor do fundo e o vazamento para. Bom com
 * fundo uniforme (branco de foto de documento inclusive), fraco com
 * fundo movimentado ou roupa da cor do fundo. Devolve confiança de
 * pessoa por pixel, com rampa suave perto da cor do fundo.
 */
/**
 * Dispersão da cor nos quatro cantos: distância média de cada pixel
 * de canto até a cor mediana dos cantos. Fundo uniforme (branco de
 * foto de estúdio, parede lisa) fica perto de zero e o algoritmo
 * clássico recorta em resolução cheia, melhor que a máscara do
 * modelo. Fundo movimentado dispersa e pede o modelo. Lógica pura.
 */
export function cornerColorSpread(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): number {
  const corner: number[] = [];
  const patch = Math.max(2, Math.floor(Math.min(width, height) * 0.06));
  for (const [cx, cy] of [[0, 0], [width - patch, 0],
    [0, height - patch], [width - patch, height - patch]]) {
    for (let y = cy; y < cy + patch; y += 1) {
      for (let x = cx; x < cx + patch; x += 1) corner.push(y * width + x);
    }
  }
  if (!corner.length) return 0;
  const median = (channel: number) => {
    const values = corner.map((i) => rgba[i * 4 + channel])
      .sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  };
  const bg = [median(0), median(1), median(2)];
  let sum = 0;
  for (const i of corner) {
    sum += Math.hypot(
      rgba[i * 4] - bg[0], rgba[i * 4 + 1] - bg[1], rgba[i * 4 + 2] - bg[2]);
  }
  return sum / corner.length;
}

export function floodFillPersonMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance = 42,
): Float32Array {
  const total = width * height;
  // Cor do fundo: mediana de cada canal nos quatro cantos.
  const corner: number[] = [];
  const patch = Math.max(2, Math.floor(Math.min(width, height) * 0.06));
  for (const [cx, cy] of [[0, 0], [width - patch, 0],
    [0, height - patch], [width - patch, height - patch]]) {
    for (let y = cy; y < cy + patch; y += 1) {
      for (let x = cx; x < cx + patch; x += 1) corner.push(y * width + x);
    }
  }
  const median = (channel: number) => {
    const values = corner.map((i) => rgba[i * 4 + channel])
      .sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  };
  const bg = [median(0), median(1), median(2)];
  const distToBg = (idx: number) => Math.hypot(
    rgba[idx * 4] - bg[0], rgba[idx * 4 + 1] - bg[1],
    rgba[idx * 4 + 2] - bg[2]);
  // Fundo uniforme varia pouco; 72 cobre sombra e vinheta de fundo
  // branco sem alcançar tom de pele.
  const bgLimit = 72;
  const background = new Uint8Array(total);
  const queue: number[] = [];
  const push = (idx: number) => {
    if (!background[idx] && distToBg(idx) <= bgLimit) {
      background[idx] = 1;
      queue.push(idx);
    }
  };
  for (let x = 0; x < width; x += 1) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    push(y * width);
    push(y * width + width - 1);
  }
  const dist = (a: number, b: number) => Math.hypot(
    rgba[a * 4] - rgba[b * 4], rgba[a * 4 + 1] - rgba[b * 4 + 1],
    rgba[a * 4 + 2] - rgba[b * 4 + 2]);
  while (queue.length > 0) {
    const idx = queue.pop()!;
    const x = idx % width;
    const y = Math.floor(idx / width);
    const neighbors = [
      x > 0 ? idx - 1 : -1,
      x < width - 1 ? idx + 1 : -1,
      y > 0 ? idx - width : -1,
      y < height - 1 ? idx + width : -1,
    ];
    for (const next of neighbors) {
      if (next >= 0 && !background[next]
        && dist(idx, next) <= tolerance) {
        push(next);
      }
    }
  }
  const confidence = new Float32Array(total);
  for (let i = 0; i < total; i += 1) {
    if (!background[i]) {
      confidence[i] = 1;
    } else {
      // Rampa: pixel de fundo quase na cor estimada some de vez;
      // pixel no limite do fundo fica parcial, sem franja branca.
      const d = distToBg(i);
      confidence[i] = d <= 36 ? 0 : Math.min(0.72, (d - 36) / 60);
    }
  }
  // Suaviza a fronteira: pessoa encostada em fundo vira borda parcial.
  const soft = new Float32Array(confidence);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      if (confidence[idx] === 1) {
        const touchesBackground =
          (x > 0 && background[idx - 1])
          || (x < width - 1 && background[idx + 1])
          || (y > 0 && background[idx - width])
          || (y < height - 1 && background[idx + width]);
        if (touchesBackground) soft[idx] = 0.72;
      }
    }
  }
  return soft;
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

function drawCropped(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  size: number,
  whiteBackground: boolean,
): HTMLCanvasElement {
  const plan = planProfilePhotoCrop(sourceWidth, sourceHeight, size);
  const canvas = document.createElement('canvas');
  canvas.width = plan.size;
  canvas.height = plan.size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('O navegador não conseguiu otimizar a foto.');
  if (whiteBackground) {
    // Fundo branco: transparência de PNG/GIF não vira preto no
    // fallback JPEG, e no WebP o fundo só aparece onde era vazado.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, plan.size, plan.size);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    source,
    plan.sx, plan.sy, plan.side, plan.side,
    0, 0, plan.size, plan.size,
  );
  return canvas;
}

interface EncodedPhoto {
  dataUrl: string;
  storedBytes: number;
  width: number;
  height: number;
}

/**
 * Codifica descendo qualidade e dimensão até caber no teto gravado.
 * Com transparência, nunca JPEG: WebP com alfa, PNG de reserva.
 */
function encodeWithinCap(
  makeCanvas: (size: number) => HTMLCanvasElement,
  transparent: boolean,
): EncodedPhoto {
  // Qualidade alta primeiro: detalhe preservado na foto grande do
  // perfil. Só desce qualidade e dimensão se estourar o teto.
  const attempts: Array<{ size: number; quality: number }> = [
    { size: PROFILE_PHOTO_OUTPUT_SIZE, quality: 0.92 },
    { size: PROFILE_PHOTO_OUTPUT_SIZE, quality: 0.86 },
    { size: 640, quality: 0.86 },
    { size: 512, quality: 0.8 },
  ];
  let best: EncodedPhoto | null = null;
  for (const attempt of attempts) {
    const canvas = makeCanvas(attempt.size);
    let dataUrl = canvas.toDataURL('image/webp', attempt.quality);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = transparent
        ? canvas.toDataURL('image/png')
        : canvas.toDataURL('image/jpeg', attempt.quality);
    }
    best = {
      dataUrl,
      storedBytes: dataUrlBytes(dataUrl),
      width: canvas.width,
      height: canvas.height,
    };
    if (best.storedBytes <= PROFILE_PHOTO_MAX_STORED_BYTES) break;
  }
  if (!best) throw new Error('O navegador não conseguiu otimizar a foto.');
  return best;
}

/**
 * Otimiza a foto no navegador e devolve as variantes prontas para
 * gravar: transparente (padrão) e original, para alternar na prévia.
 * Lança Error com mensagem em português pronta para a tela.
 */
export async function optimizeProfilePhoto(
  file: File,
  options: OptimizeProfilePhotoOptions = {},
): Promise<OptimizedProfilePhoto> {
  const invalid = validateProfilePhotoFile(file);
  if (invalid) throw new Error(invalid);
  const removeBackground = options.removeBackground ?? true;
  options.onStage?.('otimizando');
  const decoded = await decodePhoto(file);
  try {
    if (!decoded.width || !decoded.height) {
      throw new Error('Não foi possível ler essa imagem. Tente JPG ou PNG.');
    }
    // Sonda sem fundo branco: se o arquivo já veio transparente,
    // o alfa é mantido de ponta a ponta e nenhuma remoção roda.
    // Antes a variante original sempre preenchia branco e, com a
    // remoção desligada ou falhando, o PNG recortado ganhava fundo
    // branco na gravação.
    const probe = drawCropped(
      decoded.source, decoded.width, decoded.height,
      PROFILE_PHOTO_OUTPUT_SIZE, false);
    const probeCtx = probe.getContext('2d');
    const sourceTransparent = probeCtx
      ? hasRealTransparency(
        probeCtx.getImageData(0, 0, probe.width, probe.height).data)
      : false;
    let transparent: EncodedPhoto | null = null;
    let backgroundMethod: OptimizedProfilePhoto['backgroundMethod'] = null;
    let backgroundFailed = false;
    let original: EncodedPhoto;
    if (sourceTransparent) {
      transparent = encodeWithinCap(
        (size) => drawCropped(
          decoded.source, decoded.width, decoded.height, size, false),
        true,
      );
      original = transparent;
      backgroundMethod = 'original';
    } else {
      original = encodeWithinCap(
        (size) => drawCropped(decoded.source, decoded.width, decoded.height, size, true),
        false,
      );
    }
    if (removeBackground && !sourceTransparent) {
      // Canvas de trabalho no tamanho de saída: segmenta nele e
      // aplica a máscara nos pixels dele.
      const work = drawCropped(
        decoded.source, decoded.width, decoded.height,
        PROFILE_PHOTO_OUTPUT_SIZE, false);
      const ctx = work.getContext('2d');
      if (ctx) {
        const image = ctx.getImageData(0, 0, work.width, work.height);
        const plausible = (c: ArrayLike<number>) => {
          const coverage = maskCoverage(c);
          return coverage >= 0.02 && coverage <= 0.98;
        };
        let confidence: ArrayLike<number> | null = null;
        let maskWidth = work.width;
        let maskHeight = work.height;
        try {
          const { segmentPerson } = await import('./background-removal');
          const mask = await segmentPerson(work, options.onStage);
          if (plausible(mask.confidence)) {
            confidence = mask.confidence;
            maskWidth = mask.width;
            maskHeight = mask.height;
            backgroundMethod = 'modelo';
          }
        } catch {
          // Modelo não carregou (rede, CSP, runtime): clássico abaixo.
        }
        if (!confidence) {
          // Reserva clássica, também quando o modelo devolveu máscara
          // vazia ou cheia: fundo uniforme sai sem modelo.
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
          // Nem modelo nem clássico: declara a falha para a tela
          // oferecer tentar de novo ou manter o original por escolha.
          backgroundFailed = true;
          backgroundMethod = null;
        } else {
          applyConfidenceMask(
            image.data, work.width, work.height,
            confidence, maskWidth, maskHeight);
          ctx.putImageData(image, 0, 0);
          transparent = encodeWithinCap((size) => {
            if (size >= work.width) return work;
            const smaller = document.createElement('canvas');
            smaller.width = size;
            smaller.height = size;
            const sctx = smaller.getContext('2d');
            if (!sctx) throw new Error('O navegador não conseguiu otimizar a foto.');
            sctx.imageSmoothingEnabled = true;
            sctx.imageSmoothingQuality = 'high';
            sctx.drawImage(work, 0, 0, size, size);
            return smaller;
          }, true);
        }
      } else {
        backgroundFailed = true;
      }
    }
    const chosen = transparent ?? original;
    return {
      dataUrl: chosen.dataUrl,
      originalDataUrl: original.dataUrl,
      transparentDataUrl: transparent?.dataUrl ?? null,
      transparent: Boolean(transparent),
      backgroundMethod: transparent ? backgroundMethod : null,
      sourceTransparent,
      backgroundFailed,
      storedBytes: chosen.storedBytes,
      inputBytes: file.size,
      width: chosen.width,
      height: chosen.height,
    };
  } finally {
    decoded.release();
  }
}
