// Otimização automática de GLB/GLTF no navegador (pedido de Marcelo,
// 2026-12-24): o GLB real da equipe passa de 100 MB e o Storage do Supabase
// Free recusa arquivo acima de 50 MB. Antes do upload, o modelo é
// simplificado aqui mesmo (dedup/prune/weld/simplify/quantize/texturas) e o
// que sobe para o Storage é a versão leve da prévia; o arquivo completo
// continua no Google Drive, com o link guardado na versão.
//
// Carregado com dynamic import pela tela do Modelo CAD: @gltf-transform e
// meshoptimizer (WASM) só entram no bundle de quem envia modelo.
//
// Honestidade: simplificação é com perda (menos triângulos). A meta é a
// PRÉVIA abrir rápido e caber no Storage; engenharia de verdade continua no
// arquivo completo do Drive. Arquivo de 100+ MB consome memória e tempo no
// navegador de quem envia (pode levar minutos e travar aba fraca).

import { WebIO, type Document } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import {
  dedup, meshopt, prune, quantize, simplify, weld,
} from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import {
  CAD_OPTIMIZE_TARGET_BYTES, CAD_STORAGE_MAX_BYTES, cadExtrasName,
  cadIdentificationReduced, cadIdentificationSummary,
  resolveCadPartIdentity, type CadIdentificationSummary,
} from './cad';

export interface CadOptimizeResult {
  /** GLB otimizado pronto para upload/prévia. */
  blob: Blob;
  originalBytes: number;
  optimizedBytes: number;
  /** 1 = passada leve; 2 = passada agressiva (simplify forte + meshopt). */
  passes: 1 | 2;
  /** Ratio de vértices mantidos no simplify (1 = sem simplificar). */
  simplifyRatio: number;
  /** Peças nomeadas, genéricas e sem nome no original e na prévia. */
  identification: {
    original: CadIdentificationSummary;
    optimized: CadIdentificationSummary;
    /** true quando a otimização reduziu a identificação: avisar. */
    reduced: boolean;
  };
}

/**
 * Conta a identificação das peças do documento: um nó com malha é uma
 * peça, primitivas não multiplicam a contagem. Mesma regra do viewer:
 * nó original, malha e extras; genérico não é nome; material é pista.
 */
export function cadDocumentIdentification(
  document: Document,
): CadIdentificationSummary {
  const statuses = document.getRoot().listNodes()
    .filter((node) => node.getMesh() != null)
    .map((node) => {
      const mesh = node.getMesh();
      const identity = resolveCadPartIdentity([
        { name: node.getName(), source: 'no' },
        { name: mesh?.getName(), source: 'malha' },
        { name: cadExtrasName(node.getExtras()), source: 'extras' },
        { name: cadExtrasName(mesh?.getExtras()), source: 'extras' },
      ], (mesh?.listPrimitives() ?? []).map(
        (primitive) => primitive.getMaterial()?.getName(),
      ));
      return identity.status;
    });
  return cadIdentificationSummary(statuses);
}

function identificationReport(
  original: CadIdentificationSummary,
  document: Document,
): CadOptimizeResult['identification'] {
  const optimized = cadDocumentIdentification(document);
  return {
    original,
    optimized,
    reduced: cadIdentificationReduced(original, optimized),
  };
}

export type CadOptimizeProgress = (stage: string) => void;

async function readDocument(file: File): Promise<Document> {
  const io = new WebIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]);
  const buffer = new Uint8Array(await file.arrayBuffer());
  const isGlb = buffer.length > 4
    && buffer[0] === 0x67 && buffer[1] === 0x6c && buffer[2] === 0x54 && buffer[3] === 0x46;
  if (isGlb) return io.readBinary(buffer);
  // GLTF texto: só abre se for autossuficiente (buffers/imagens embutidos).
  const json = JSON.parse(new TextDecoder().decode(buffer)) as {
    buffers?: { uri?: string }[];
    images?: { uri?: string }[];
  };
  const external = [...(json.buffers ?? []), ...(json.images ?? [])]
    .some((entry) => entry.uri && !entry.uri.startsWith('data:'));
  if (external) {
    throw new Error(
      'Este GLTF referencia arquivos externos (.bin/texturas) e não abre sozinho. '
      + 'Exporte como GLB (arquivo único) do software CAD.',
    );
  }
  return io.readJSON({ json: json as never, resources: {} });
}

/** Redimensiona texturas grandes via canvas (só navegador). */
async function resizeTextures(document: Document, maxSize: number): Promise<void> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return;
  for (const texture of document.getRoot().listTextures()) {
    const size = texture.getSize();
    const image = texture.getImage();
    if (!size || !image || Math.max(size[0], size[1]) <= maxSize) continue;
    try {
      const bitmap = await createImageBitmap(
        new Blob([image as BlobPart], { type: texture.getMimeType() }),
      );
      const scale = maxSize / Math.max(bitmap.width, bitmap.height);
      const canvas = window.document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) continue;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/jpeg', 0.85);
      });
      if (!blob) continue;
      texture.setImage(new Uint8Array(await blob.arrayBuffer()));
      texture.setMimeType('image/jpeg');
    } catch {
      // Textura que não decodifica fica como está; o resto do pipeline segue.
    }
  }
}

async function writeGlb(document: Document): Promise<Uint8Array> {
  const io = new WebIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]);
  return io.writeBinary(document);
}

export async function optimizeCadGlb(
  file: File,
  onProgress?: CadOptimizeProgress,
): Promise<CadOptimizeResult> {
  const originalBytes = file.size;
  await MeshoptSimplifier.ready;
  await MeshoptEncoder.ready;

  // Passada 1: limpeza + weld + quantização (sem decoder externo além do
  // KHR_mesh_quantization, que o three.js lê nativamente) e simplify só na
  // medida de caber na meta — modelo já leve não perde triângulo à toa.
  onProgress?.('Otimizando modelo… (passada 1: limpeza e simplificação)');
  const ratio1 = originalBytes > CAD_OPTIMIZE_TARGET_BYTES
    ? Math.min(0.85, Math.max(0.08, (CAD_OPTIMIZE_TARGET_BYTES / originalBytes) * 1.15))
    : 1;
  let document = await readDocument(file);
  const originalIdentification = cadDocumentIdentification(document);
  await document.transform(
    dedup({ keepUniqueNames: true }),
    prune({ keepLeaves: true, keepExtras: true }),
    weld(),
    ...(ratio1 < 1
      ? [simplify({ simplifier: MeshoptSimplifier, ratio: ratio1, error: 0.001 })]
      : []),
  );
  await resizeTextures(document, 2048);
  await document.transform(quantize(), dedup({ keepUniqueNames: true }), prune({ keepLeaves: true, keepExtras: true }));
  let bytes = await writeGlb(document);

  if (bytes.byteLength <= CAD_OPTIMIZE_TARGET_BYTES) {
    return {
      blob: new Blob([bytes as BlobPart], { type: 'model/gltf-binary' }),
      originalBytes,
      optimizedBytes: bytes.byteLength,
      passes: 1,
      simplifyRatio: ratio1,
      identification: identificationReport(originalIdentification, document),
    };
  }

  // Passada 2, agressiva: relê o original, simplify bem mais forte, textura
  // menor e compressão meshopt (EXT_meshopt_compression; o visualizador tem
  // o decoder embutido do three.js, sem CDN).
  onProgress?.('Otimizando modelo… (passada 2: simplificação agressiva)');
  const ratio2 = Math.max(0.02, ratio1 * 0.35);
  document = await readDocument(file);
  await document.transform(
    dedup({ keepUniqueNames: true }),
    prune({ keepLeaves: true, keepExtras: true }),
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: ratio2, error: 0.01 }),
  );
  await resizeTextures(document, 1024);
  await document.transform(
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    dedup({ keepUniqueNames: true }),
    prune({ keepLeaves: true, keepExtras: true }),
  );
  bytes = await writeGlb(document);

  if (bytes.byteLength > CAD_STORAGE_MAX_BYTES) {
    throw new Error(
      `Mesmo otimizado, o modelo ficou acima do teto de 50 MB do Storage `
      + `(${(bytes.byteLength / 1024 / 1024).toFixed(1)} MB). Exporte do CAD com `
      + 'malha mais leve (menos tessellation) ou sem peças internas de detalhe '
      + 'e tente de novo; o arquivo completo pode ficar no Google Drive.',
    );
  }
  return {
    blob: new Blob([bytes as BlobPart], { type: 'model/gltf-binary' }),
    originalBytes,
    optimizedBytes: bytes.byteLength,
    passes: 2,
    simplifyRatio: ratio2,
    identification: identificationReport(originalIdentification, document),
  };
}
