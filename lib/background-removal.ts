// Remoção de fundo de foto, 100% no navegador.
//
// Foto de perfil: segmentação de pessoa do MediaPipe (modelo
// selfie_segmenter, ~250 KB) rodando local via WebAssembly.
// Foto de protótipo: segmentação geral DeepLab v3 (modelo de
// cerca de 2,8 MB, 21 classes Pascal VOC), mantendo as classes de
// veículo e pessoa (piloto dentro do carro não vira buraco). O
// runtime WASM (~14 MB sem compressão) e o modelo são baixados sob
// demanda, só no primeiro upload com remoção ligada, e ficam no
// cache do navegador. A foto nunca sai do aparelho: nenhum pixel é
// enviado para terceiro, só os arquivos do modelo são baixados.
// Os dois modelos moram no mesmo host já liberado na CSP
// (storage.googleapis.com) e usam o mesmo loader (cdn.jsdelivr.net).
//
// Reserva: se o download ou o runtime falharem (sem rede, navegador
// sem suporte), cai para o algoritmo clássico de preenchimento a
// partir das bordas (lib/profile-photo.ts), que funciona bem com
// fundo uniforme e mal com fundo movimentado. A prévia com alternar
// transparente/original deixa a pessoa rejeitar resultado ruim.

import type { ImageSegmenter } from '@mediapipe/tasks-vision';

export const BACKGROUND_MODEL_LABEL =
  'modelo de segmentação local (primeiro uso baixa cerca de 14 MB, depois fica em cache)';

const WASM_BASE =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const PERSON_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';
const VEHICLE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/deeplab_v3/float32/1/deeplab_v3.tflite';

/**
 * Classes Pascal VOC do DeepLab v3 que ficam na foto do protótipo:
 * avião, bicicleta, barco, ônibus, carro, moto, pessoa e trem.
 * Carro de Baja costuma cair em carro ou moto; pessoa cobre o
 * piloto. O resto (fundo, animal, móvel, planta) sai.
 */
export const VEHICLE_SEGMENT_CLASSES = [1, 2, 4, 6, 7, 14, 15, 19];

/**
 * Soma a confiança das classes mantidas, pixel a pixel, com teto
 * 1. Lógica pura, testável sem navegador. Máscara ausente ou de
 * tamanho divergente é ignorada.
 */
export function combineClassConfidence(
  masks: Array<ArrayLike<number> | null | undefined>,
  classes: readonly number[],
): Float32Array {
  const size = masks.find((m) => m && m.length > 0)?.length ?? 0;
  const out = new Float32Array(size);
  for (const cls of classes) {
    const mask = masks[cls];
    if (!mask || mask.length !== size) continue;
    for (let i = 0; i < size; i += 1) {
      out[i] = Math.min(1, out[i] + (mask[i] || 0));
    }
  }
  return out;
}

const segmenterPromises = new Map<string, Promise<ImageSegmenter>>();

async function createSegmenter(modelUrl: string): Promise<ImageSegmenter> {
  const { FilesetResolver, ImageSegmenter } =
    await import('@mediapipe/tasks-vision');
  const vision = await FilesetResolver.forVisionTasks(WASM_BASE);
  const options = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: modelUrl, delegate },
    runningMode: 'IMAGE' as const,
    outputCategoryMask: false,
    outputConfidenceMasks: true,
  });
  try {
    return await ImageSegmenter.createFromOptions(vision, options('GPU'));
  } catch {
    // GPU indisponível ou bloqueada: CPU resolve, um pouco mais lenta.
    return ImageSegmenter.createFromOptions(vision, options('CPU'));
  }
}

function loadSegmenter(modelUrl: string): Promise<ImageSegmenter> {
  let promise = segmenterPromises.get(modelUrl);
  if (!promise) {
    promise = createSegmenter(modelUrl).catch((error) => {
      // Não cacheia falha: próximo upload tenta de novo.
      segmenterPromises.delete(modelUrl);
      throw error;
    });
    segmenterPromises.set(modelUrl, promise);
  }
  return promise;
}

export interface PersonMask {
  /** Confiança de pessoa por pixel, 0..1, linha a linha. */
  confidence: Float32Array;
  width: number;
  height: number;
}

/**
 * Segmenta a pessoa no canvas e devolve a máscara de confiança.
 * Lança se o modelo/runtime não carregarem; quem chama decide a reserva.
 */
export async function segmentPerson(
  canvas: HTMLCanvasElement,
  onStage?: (stage: 'baixando-modelo' | 'removendo-fundo') => void,
): Promise<PersonMask> {
  onStage?.('baixando-modelo');
  const segmenter = await loadSegmenter(PERSON_MODEL_URL);
  onStage?.('removendo-fundo');
  const result = segmenter.segment(canvas);
  try {
    const mask = result.confidenceMasks?.[0];
    if (!mask) throw new Error('Segmentação sem máscara.');
    return {
      confidence: mask.getAsFloat32Array(),
      width: mask.width,
      height: mask.height,
    };
  } finally {
    result.close();
  }
}

/**
 * Segmenta o veículo no canvas com o DeepLab v3 geral e devolve a
 * confiança combinada das classes mantidas (veículo e pessoa).
 * A máscara sai na resolução do modelo (257 px) e quem aplica
 * interpola. Lança se o modelo/runtime não carregarem; quem chama
 * decide a reserva clássica.
 */
export async function segmentVehicle(
  canvas: HTMLCanvasElement,
  onStage?: (stage: 'baixando-modelo' | 'removendo-fundo') => void,
): Promise<PersonMask> {
  onStage?.('baixando-modelo');
  const segmenter = await loadSegmenter(VEHICLE_MODEL_URL);
  onStage?.('removendo-fundo');
  const result = segmenter.segment(canvas);
  try {
    const masks = result.confidenceMasks ?? [];
    const first = masks.find((m) => m.width > 0);
    if (!first) throw new Error('Segmentação sem máscara.');
    return {
      confidence: combineClassConfidence(
        masks.map((m) => m.getAsFloat32Array()),
        VEHICLE_SEGMENT_CLASSES),
      width: first.width,
      height: first.height,
    };
  } finally {
    result.close();
  }
}
