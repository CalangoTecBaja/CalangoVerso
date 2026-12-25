// Remoção de fundo da foto de perfil, 100% no navegador.
//
// Caminho principal: segmentação de pessoa do MediaPipe (modelo
// selfie_segmenter, ~250 KB) rodando local via WebAssembly. O
// runtime WASM (~14 MB sem compressão) e o modelo são baixados sob
// demanda, só no primeiro upload com remoção ligada, e ficam no
// cache do navegador. A foto nunca sai do aparelho: nenhum pixel é
// enviado para terceiro, só os arquivos do modelo são baixados.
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
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

let segmenterPromise: Promise<ImageSegmenter> | null = null;

async function createSegmenter(): Promise<ImageSegmenter> {
  const { FilesetResolver, ImageSegmenter } =
    await import('@mediapipe/tasks-vision');
  const vision = await FilesetResolver.forVisionTasks(WASM_BASE);
  const options = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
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

function loadSegmenter(): Promise<ImageSegmenter> {
  if (!segmenterPromise) {
    segmenterPromise = createSegmenter().catch((error) => {
      // Não cacheia falha: próximo upload tenta de novo.
      segmenterPromise = null;
      throw error;
    });
  }
  return segmenterPromise;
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
  const segmenter = await loadSegmenter();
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
