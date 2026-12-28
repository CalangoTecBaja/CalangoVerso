'use client';

// Visualizador 3D/2D do Modelo CAD (three.js). Carregado com dynamic import
// ssr:false pela tela (components/modules/modelo-cad.tsx) — nada de three no
// SSR/build das outras rotas.
//
// - 3D: orbitar/zoom/pan (mouse e toque) via OrbitControls, grade técnica,
//   iluminação, fundo escuro da identidade (#0A0A0A).
// - 2D: projeções ortográficas Frente/Topo/Lateral do MESMO modelo (mesmas
//   cores, isolamento e explosão), com zoom/pan.
// - Explosão animada separando os grupos de subsistema nos eixos de
//   lib/cad.ts; clicar numa peça destaca e reporta nome + subsistema.
// - Demo procedural [DEMO] por subsistema quando não há modelo enviado;
//   upload GLB/GLTF/STL/OBJ é lido pelos loaders do three/examples e
//   agrupado por nome de objeto/grupo (lib/cad.ts). STEP não é fingido aqui:
//   nem chega ao viewer (só armazenar/baixar, aviso na tela).

import {
  forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState,
} from 'react';
import Image from 'next/image';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {
  CAD_SUBSYSTEM_BY_SLUG, CAD_UNGROUPED, CAD_UNGROUPED_COLOR, cadDimensions,
  cadExtrasName, cadIdentificationSummary, cadLoadErrorMessage,
  cadLoadProgress, explodeOffset, resolveCadPartIdentity,
  resolveCadSubsystem, resolveCadQuality,
  type CadDimensions, type CadGroupKey, type CadIdentificationSummary,
  type CadPartIdentity, type CadQualityProfile, type CadQualitySettings,
  type CadSubsystemSlug, type CadView,
} from '@/lib/cad';
import {
  assignCadComponentIds, cadVisualModeSettings,
  type CadComponent, type CadVisualMode,
} from '@/lib/cad-tree';

export type CadViewerSource =
  | { kind: 'demo' }
  | {
    kind: 'file';
    url: string;
    format: string;
    name: string;
    /** Upload declarado como sendo de um subsistema só: tudo nele. */
    forcedSubsystem?: CadSubsystemSlug | null;
  };

export interface CadPartSelection {
  /** Id estável do componente no modelo (lib/cad-tree.ts). */
  componentId: string;
  /** Nome real, ou rótulo declarado de peça sem nome no arquivo. */
  name: string;
  groupKey: CadGroupKey;
  /** Conjuntos ancestrais no arquivo (árvore de montagem). */
  assemblyPath: string[];
  /** Caixa envolvente da peça nas unidades ORIGINAIS do arquivo (medição
   *  aproximada declarada na tela; nunca certificação técnica). */
  dimensions: { width: number; height: number; length: number } | null;
  /** Identificação declarada: genérico é detalhe, material é pista. */
  identity: CadPartIdentity;
  /** Primitivas da malha que formam a peça selecionada. */
  primitiveCount: number;
  /** Instâncias do conjunto, quando o arquivo usa instancing. */
  instanceCount?: number;
  /** Instância clicada, contando de 1, quando o clique acerta uma. */
  instanceIndex?: number;
}

export interface CadModelInfo {
  /** true se alguma peça foi reconhecida em subsistema (ou upload forçado). */
  grouped: boolean;
  counts: Partial<Record<CadGroupKey, number>>;
  /** Peças do inventário: primitivas da mesma malha contam uma vez. */
  partCount: number;
  /** Contagem declarada de peças nomeadas, genéricas e sem nome. */
  identification: CadIdentificationSummary;
  /** Peças sem subsistema reconhecido. */
  withoutSubsystemCount: number;
  /** Inventário de componentes p/ a árvore de montagem (subsistema ›
   *  conjunto › peça) e associações. */
  components: CadComponent[];
  /** Caixa envolvente nos números originais do arquivo (escala original
   *  preservada; a normalização é só visual). A unidade declarada vive no
   *  registro do modelo (cad_models.unit), não no viewer. */
  dimensions: CadDimensions | null;
}

export interface CadViewerHandle {
  /** STL binário da cena atual (usado no download do modelo demo). */
  exportStl: () => Blob | null;
  resetView: () => void;
}

interface CadViewerProps {
  source: CadViewerSource;
  view: CadView;
  /** Perfil de qualidade (pixel ratio/antialias/sombras) — lib/cad.ts. */
  quality: CadQualityProfile;
  /** Explosão alvo 0–100 (animada até o valor). */
  explode: number;
  hidden: CadGroupKey[];
  isolated: CadGroupKey | null;
  /** Modo visual: sólido/transparente/raio-x/arame (lib/cad-tree.ts). */
  visualMode: CadVisualMode;
  /** Seleção vinda da árvore: destaca a peça no 3D (sincronização). */
  selectedComponentId: string | null;
  onSelect: (selection: CadPartSelection | null) => void;
  onModelInfo: (info: CadModelInfo) => void;
  onError: (message: string) => void;
}

/** Maior dimensão do modelo normalizado na cena (unidades de exibição). */
const DISPLAY_SIZE = 4.6;
/** Distância máxima de explosão nas unidades de exibição. */
const EXPLODE_SCALE = 1.15;

type Vec3 = { x: number; y: number; z: number };

function groupColor(key: CadGroupKey): string {
  return key === CAD_UNGROUPED ? CAD_UNGROUPED_COLOR : CAD_SUBSYSTEM_BY_SLUG[key].color;
}

function shade(hex: string, factor: number): THREE.Color {
  const color = new THREE.Color(hex);
  color.multiplyScalar(factor);
  return color;
}

function partMaterial(key: CadGroupKey, factor = 1): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: shade(groupColor(key), factor),
    roughness: 0.55,
    metalness: 0.25,
  });
}

interface CadPartTag {
  /** Chave temporária da peça: primitivas da mesma malha compartilham. */
  partKey: string;
  identity: CadPartIdentity;
  primitiveCount: number;
  instanceCount?: number;
}

function tagPart(
  mesh: THREE.Mesh,
  key: CadGroupKey,
  name: string,
  assemblyPath: string[] = [],
  tag?: CadPartTag,
): THREE.Mesh {
  mesh.name = name;
  mesh.userData.cadGroup = key;
  mesh.userData.cadPartName = name;
  // Conjuntos ancestrais no arquivo (árvore de montagem); demo procedural
  // não tem conjunto e a árvore declara "conjunto sem nome".
  mesh.userData.cadAssemblyPath = assemblyPath;
  mesh.userData.cadPartKey = tag?.partKey ?? mesh.uuid;
  mesh.userData.cadIdentity = tag?.identity ?? resolveCadPartIdentity([
    { name, source: 'arquivo' },
  ]);
  mesh.userData.cadPrimitiveCount = tag?.primitiveCount ?? 1;
  mesh.userData.cadInstanceCount = tag?.instanceCount;
  return mesh;
}

// ---------------------------------------------------------------------------
// Modelo demo procedural [DEMO] — montagem esquemática tipo Baja de
// primitivas, por subsistema. NÃO é o carro oficial da equipe.
// Convenção: X largura, Y altura (chão em y=0), Z comprimento (frente em -Z).
// ---------------------------------------------------------------------------
function buildDemoModel(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Modelo demo procedural [DEMO]';
  const groups = new Map<CadGroupKey, THREE.Group>();
  const groupOf = (key: CadGroupKey): THREE.Group => {
    let group = groups.get(key);
    if (!group) {
      group = new THREE.Group();
      group.name = key === CAD_UNGROUPED ? 'Modelo completo' : CAD_SUBSYSTEM_BY_SLUG[key].name;
      group.userData.cadGroup = key;
      groups.set(key, group);
      root.add(group);
    }
    return group;
  };

  const box = (
    key: CadGroupKey, name: string,
    size: [number, number, number], pos: [number, number, number],
    rotation: [number, number, number] = [0, 0, 0], factor = 1,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), partMaterial(key, factor));
    mesh.position.set(...pos);
    mesh.rotation.set(...rotation);
    groupOf(key).add(tagPart(mesh, key, name));
    return mesh;
  };

  const cylinder = (
    key: CadGroupKey, name: string,
    radius: number, length: number, pos: [number, number, number],
    rotation: [number, number, number] = [0, 0, 0], factor = 1,
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, length, 28), partMaterial(key, factor),
    );
    mesh.position.set(...pos);
    mesh.rotation.set(...rotation);
    groupOf(key).add(tagPart(mesh, key, name));
    return mesh;
  };

  /** Tubo entre dois pontos (gaiola, bandejas, linhas). */
  const tube = (
    key: CadGroupKey, name: string,
    from: [number, number, number], to: [number, number, number],
    radius: number, factor = 1,
  ) => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const direction = b.clone().sub(a);
    const length = direction.length();
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, length, 14), partMaterial(key, factor),
    );
    mesh.position.copy(a.clone().add(b).multiplyScalar(0.5));
    mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), direction.normalize(),
    );
    groupOf(key).add(tagPart(mesh, key, name));
    return mesh;
  };

  // --- Estrutura: gaiola/chassi tubular simplificado -----------------------
  const E = 'estrutura' as const;
  const floorY = 0.32;
  const halfW = 0.42;
  // Quadro do assoalho
  tube(E, 'Estrutura – tubo lateral esquerdo do assoalho [DEMO]', [-halfW, floorY, -1.25], [-halfW, floorY, 1.25], 0.03);
  tube(E, 'Estrutura – tubo lateral direito do assoalho [DEMO]', [halfW, floorY, -1.25], [halfW, floorY, 1.25], 0.03);
  tube(E, 'Estrutura – tubo frontal do assoalho [DEMO]', [-halfW, floorY, -1.25], [halfW, floorY, -1.25], 0.03);
  tube(E, 'Estrutura – tubo traseiro do assoalho [DEMO]', [-halfW, floorY, 1.25], [halfW, floorY, 1.25], 0.03);
  box(E, 'Estrutura – assoalho [DEMO]', [0.8, 0.03, 2.3], [0, floorY - 0.02, 0], [0, 0, 0], 0.55);
  // Arco principal (atrás do banco) e arco frontal
  for (const side of [-1, 1]) {
    const label = side < 0 ? 'esquerdo' : 'direito';
    tube(E, `Estrutura – montante ${label} do arco principal [DEMO]`, [side * halfW, floorY, 0.45], [side * 0.36, 1.32, 0.55], 0.032);
    tube(E, `Estrutura – montante ${label} do arco frontal [DEMO]`, [side * halfW, floorY, -0.85], [side * 0.34, 1.18, -0.55], 0.032);
    tube(E, `Estrutura – tubo ${label} do teto [DEMO]`, [side * 0.34, 1.18, -0.55], [side * 0.36, 1.32, 0.55], 0.03);
    tube(E, `Estrutura – tubo lateral ${label} de proteção [DEMO]`, [side * halfW, 0.72, -0.85], [side * halfW, 0.72, 0.45], 0.028);
    tube(E, `Estrutura – diagonal ${label} traseira [DEMO]`, [side * 0.36, 1.32, 0.55], [side * halfW, floorY, 1.25], 0.028);
    tube(E, `Estrutura – tubo ${label} do bico frontal [DEMO]`, [side * halfW, floorY, -0.85], [side * 0.16, 0.55, -1.45], 0.028);
    tube(E, `Estrutura – tubo superior ${label} do bico [DEMO]`, [side * 0.34, 1.18, -0.55], [side * 0.16, 0.62, -1.45], 0.026);
  }
  tube(E, 'Estrutura – travessa superior do arco principal [DEMO]', [-0.36, 1.32, 0.55], [0.36, 1.32, 0.55], 0.032);
  tube(E, 'Estrutura – travessa superior do arco frontal [DEMO]', [-0.34, 1.18, -0.55], [0.34, 1.18, -0.55], 0.032);
  tube(E, 'Estrutura – travessa do bico frontal [DEMO]', [-0.16, 0.58, -1.45], [0.16, 0.58, -1.45], 0.028);
  box(E, 'Estrutura – parede corta-fogo [DEMO]', [0.8, 0.75, 0.03], [0, 0.72, 0.52], [0, 0, 0], 0.7);

  // --- Powertrain: motor + CVT atrás ---------------------------------------
  const P = 'powertrain' as const;
  box(P, 'Powertrain – bloco do motor [DEMO]', [0.52, 0.42, 0.55], [0, 0.58, 0.98]);
  box(P, 'Powertrain – cabeçote do motor [DEMO]', [0.4, 0.16, 0.42], [0, 0.87, 0.98], [0, 0, 0], 0.75);
  cylinder(P, 'Powertrain – polia primária da CVT [DEMO]', 0.17, 0.09, [0.36, 0.62, 0.82], [0, 0, Math.PI / 2], 0.8);
  cylinder(P, 'Powertrain – polia secundária da CVT [DEMO]', 0.21, 0.09, [0.36, 0.55, 1.22], [0, 0, Math.PI / 2], 0.65);
  box(P, 'Powertrain – caixa de redução [DEMO]', [0.34, 0.3, 0.34], [0, 0.48, 1.28], [0, 0, 0], 0.85);
  tube(P, 'Powertrain – escapamento [DEMO]', [0.2, 0.8, 1.05], [0.34, 0.95, 1.45], 0.045, 0.6);
  box(P, 'Powertrain – tanque de combustível [DEMO]', [0.44, 0.24, 0.3], [0, 1.02, 0.72], [0, 0, 0], 1.15);

  // --- Suspensão e Direção: bandejas + 4 rodas ------------------------------
  const S = 'suspensao-direcao' as const;
  const wheels: { x: number; z: number; r: number; label: string }[] = [
    { x: -0.8, z: -1.08, r: 0.34, label: 'dianteira esquerda' },
    { x: 0.8, z: -1.08, r: 0.34, label: 'dianteira direita' },
    { x: -0.82, z: 1.05, r: 0.38, label: 'traseira esquerda' },
    { x: 0.82, z: 1.05, r: 0.38, label: 'traseira direita' },
  ];
  for (const wheel of wheels) {
    const side = Math.sign(wheel.x);
    cylinder(S, `Suspensão e Direção – pneu/roda ${wheel.label} [DEMO]`,
      wheel.r, 0.24, [wheel.x, wheel.r, wheel.z], [0, 0, Math.PI / 2], 0.4);
    cylinder(S, `Suspensão e Direção – cubo da roda ${wheel.label} [DEMO]`,
      wheel.r * 0.45, 0.26, [wheel.x, wheel.r, wheel.z], [0, 0, Math.PI / 2], 1.15);
    tube(S, `Suspensão e Direção – bandeja inferior ${wheel.label} [DEMO]`,
      [side * 0.4, 0.36, wheel.z - 0.22], [side * 0.66, wheel.r, wheel.z], 0.026);
    tube(S, `Suspensão e Direção – bandeja superior ${wheel.label} [DEMO]`,
      [side * 0.4, 0.62, wheel.z + 0.18], [side * 0.66, wheel.r + 0.08, wheel.z], 0.024);
    tube(S, `Suspensão e Direção – amortecedor ${wheel.label} [DEMO]`,
      [side * 0.34, 0.95, wheel.z + (wheel.z < 0 ? 0.25 : -0.25)],
      [side * 0.64, wheel.r + 0.05, wheel.z], 0.035, 0.8);
  }
  tube(S, 'Suspensão e Direção – barra de direção [DEMO]', [-0.66, 0.36, -0.92], [0.66, 0.36, -0.92], 0.022);
  box(S, 'Suspensão e Direção – caixa de direção [DEMO]', [0.3, 0.14, 0.16], [0, 0.42, -0.92], [0, 0, 0], 0.85);

  // --- Freios: discos e pinças ----------------------------------------------
  const F = 'freios' as const;
  for (const wheel of wheels) {
    const side = Math.sign(wheel.x);
    cylinder(F, `Freios – disco de freio ${wheel.label} [DEMO]`,
      0.16, 0.035, [wheel.x - side * 0.15, wheel.r, wheel.z], [0, 0, Math.PI / 2], 1.2);
    box(F, `Freios – pinça de freio ${wheel.label} [DEMO]`,
      [0.09, 0.16, 0.12], [wheel.x - side * 0.15, wheel.r + 0.13, wheel.z + 0.08]);
  }
  cylinder(F, 'Freios – cilindro mestre [DEMO]', 0.05, 0.22, [-0.18, 0.55, -0.78], [Math.PI / 2, 0, 0], 0.85);
  tube(F, 'Freios – linha de freio [DEMO]', [-0.3, 0.45, -0.8], [-0.3, 0.45, 1.0], 0.014, 0.9);

  // --- Eletrônica: caixa, bateria, farol ------------------------------------
  const EL = 'eletronica' as const;
  box(EL, 'Eletrônica – bateria [DEMO]', [0.26, 0.2, 0.18], [-0.22, 0.48, -0.72], [0, 0, 0], 0.8);
  box(EL, 'Eletrônica – caixa eletrônica [DEMO]', [0.3, 0.1, 0.24], [0.2, 0.46, -0.7]);
  for (const side of [-1, 1]) {
    const label = side < 0 ? 'esquerdo' : 'direito';
    const headlight = cylinder(EL, `Eletrônica – farol ${label} [DEMO]`,
      0.07, 0.08, [side * 0.2, 0.66, -1.42], [Math.PI / 2, 0, 0], 1.3);
    (headlight.material as THREE.MeshStandardMaterial).emissive =
      new THREE.Color('#06B6D4');
    (headlight.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.35;
  }
  box(EL, 'Eletrônica – lanterna traseira [DEMO]', [0.4, 0.08, 0.05], [0, 0.78, 1.48], [0, 0, 0], 1.1);
  tube(EL, 'Eletrônica – chicote elétrico [DEMO]', [0.3, 0.55, -0.7], [0.3, 0.55, 0.9], 0.016, 0.75);

  // --- Cálculo Estrutural (roxo herdado): banco, volante, pedais do demo ------------------------------------
  const ER = 'calculo-estrutural' as const;
  box(ER, 'Cálculo Estrutural – assento do banco [DEMO]', [0.5, 0.09, 0.5], [0, 0.48, 0.08], [-0.12, 0, 0]);
  box(ER, 'Cálculo Estrutural – encosto do banco [DEMO]', [0.5, 0.72, 0.09], [0, 0.85, 0.38], [0.28, 0, 0]);
  box(ER, 'Cálculo Estrutural – apoio de cabeça [DEMO]', [0.3, 0.18, 0.08], [0, 1.24, 0.48], [0.28, 0, 0], 0.85);
  const wheel = new THREE.Mesh(
    new THREE.TorusGeometry(0.17, 0.028, 12, 32), partMaterial(ER),
  );
  wheel.position.set(0, 0.92, -0.42);
  wheel.rotation.x = -0.5;
  groupOf(ER).add(tagPart(wheel, ER, 'Cálculo Estrutural – volante [DEMO]'));
  tube(ER, 'Cálculo Estrutural – coluna de direção [DEMO]', [0, 0.88, -0.4], [0, 0.5, -0.9], 0.026, 0.8);
  box(ER, 'Cálculo Estrutural – pedal do acelerador [DEMO]', [0.09, 0.2, 0.03], [0.14, 0.48, -0.82], [-0.5, 0, 0], 0.85);
  box(ER, 'Cálculo Estrutural – pedal de freio [DEMO]', [0.11, 0.16, 0.03], [-0.12, 0.5, -0.82], [-0.5, 0, 0], 0.85);
  box(ER, 'Cálculo Estrutural – cinto de segurança [DEMO]', [0.09, 0.62, 0.02], [-0.14, 0.88, 0.3], [0.28, 0, 0.35], 0.55);
  box(ER, 'Cálculo Estrutural – cinto de segurança [DEMO]', [0.09, 0.62, 0.02], [0.14, 0.88, 0.3], [0.28, 0, -0.35], 0.55);

  // Gestão: sem peça física — nenhum grupo é criado; a tela declara isso.
  return root;
}

// ---------------------------------------------------------------------------
// Modelo enviado: lê GLB/GLTF/STL/OBJ e agrupa por nome de objeto/grupo.
// ---------------------------------------------------------------------------
async function loadUploadedModel(
  source: Extract<CadViewerSource, { kind: 'file' }>,
  onProgress: (percent: number | null, receivedBytes: number) => void,
) {
  const response = await fetch(source.url);
  if (!response.ok) throw new Error(`Não foi possível ler o arquivo (HTTP ${response.status}).`);
  // Download em fluxo para progresso real; sem Content-Length o percentual
  // é null (indeterminado declarado, nunca % inventado).
  const totalHeader = Number(response.headers.get('content-length'));
  const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : null;
  let buffer: ArrayBuffer;
  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    onProgress(cadLoadProgress(0, total), 0);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        onProgress(cadLoadProgress(received, total), received);
      }
    }
    const joined = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.byteLength; }
    buffer = joined.buffer;
  } else {
    buffer = await response.arrayBuffer();
    onProgress(100, buffer.byteLength);
  }
  let loaded: THREE.Object3D;
  // glTF: associações e JSON originais do loader guardam nome de nó, nome
  // de malha, extras e material sem o sufixo de unicidade e sem o nome
  // sintético mesh_<índice> virar identificação (ondas N1 e N2).
  type GltfParserInfo = {
    json: {
      nodes?: { name?: string; mesh?: number; extras?: unknown }[];
      meshes?: {
        name?: string; extras?: unknown;
        primitives?: { material?: number }[];
      }[];
      materials?: { name?: string }[];
      scenes?: { name?: string }[];
    };
    associations: Map<THREE.Object3D, {
      nodes?: number; meshes?: number; primitives?: number;
    }>;
  };
  let gltfParser: GltfParserInfo | null = null;
  if (source.format === 'glb' || source.format === 'gltf') {
    const loader = new GLTFLoader();
    // GLB otimizado pelo site pode vir com EXT_meshopt_compression
    // (passada agressiva da otimização): decoder embutido do three.js,
    // sem CDN externo.
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.parseAsync(buffer, '');
    loaded = gltf.scene;
    gltfParser = gltf.parser as unknown as GltfParserInfo;
  } else if (source.format === 'stl') {
    const geometry = new STLLoader().parse(buffer);
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
    mesh.name = source.name.replace(/\.[^.]+$/, '');
    loaded = mesh;
  } else if (source.format === 'obj') {
    loaded = new OBJLoader().parse(new TextDecoder().decode(buffer));
  } else {
    throw new Error(`Formato .${source.format} não tem pré-visualização no navegador.`);
  }
  loaded.updateMatrixWorld(true);

  const meshes: THREE.Mesh[] = [];
  loaded.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  if (meshes.length === 0) throw new Error('O arquivo não contém malhas (peças) reconhecíveis.');

  const root = new THREE.Group();
  root.name = source.name;
  const groups = new Map<CadGroupKey, THREE.Group>();
  const groupOf = (key: CadGroupKey): THREE.Group => {
    let group = groups.get(key);
    if (!group) {
      group = new THREE.Group();
      group.name = key === CAD_UNGROUPED ? 'Modelo completo' : CAD_SUBSYSTEM_BY_SLUG[key].name;
      group.userData.cadGroup = key;
      groups.set(key, group);
      root.add(group);
    }
    return group;
  };

  const originalNameOf = (object: THREE.Object3D): string => {
    const association = gltfParser?.associations.get(object);
    if (association?.nodes != null) {
      return gltfParser?.json.nodes?.[association.nodes]?.name ?? '';
    }
    const userDataName = object.userData.name;
    return typeof userDataName === 'string' ? userDataName : object.name;
  };

  // Peça é o nó com malha: primitivas da mesma malha e instâncias do
  // mesmo nó são uma peça só no inventário. Sem glTF, cada malha é uma
  // peça e ancestral nomeado é conjunto, nunca nome promovido.
  interface PartGroup {
    partKey: string;
    partRoot: THREE.Object3D;
    meshes: THREE.Mesh[];
    nodeIndex: number | null;
    meshIndex: number | null;
  }
  const partGroups = new Map<string, PartGroup>();
  for (const mesh of meshes) {
    let partRoot: THREE.Object3D = mesh;
    let nodeIndex: number | null = null;
    let meshIndex: number | null = null;
    if (gltfParser) {
      let node: THREE.Object3D | null = mesh;
      while (node) {
        const association = gltfParser.associations.get(node);
        if (association?.nodes != null
          && gltfParser.json.nodes?.[association.nodes]?.mesh != null) {
          partRoot = node;
          nodeIndex = association.nodes;
          meshIndex = gltfParser.json.nodes[association.nodes].mesh ?? null;
          break;
        }
        if (node === loaded) break;
        node = node.parent;
      }
      if (nodeIndex == null) {
        meshIndex = gltfParser.associations.get(mesh)?.meshes ?? null;
      }
    }
    const partKey = nodeIndex != null ? `no-${nodeIndex}` : mesh.uuid;
    let group = partGroups.get(partKey);
    if (!group) {
      group = { partKey, partRoot, meshes: [], nodeIndex, meshIndex };
      partGroups.set(partKey, group);
    }
    group.meshes.push(mesh);
  }

  for (const group of partGroups.values()) {
    const nodeDef = group.nodeIndex != null
      ? gltfParser?.json.nodes?.[group.nodeIndex] : undefined;
    const meshDef = group.meshIndex != null
      ? gltfParser?.json.meshes?.[group.meshIndex] : undefined;
    const materialNames = [
      ...(meshDef?.primitives ?? []).map((primitive) => (
        primitive.material != null
          ? gltfParser?.json.materials?.[primitive.material]?.name
          : undefined
      )),
      ...group.meshes.flatMap((mesh) => (
        Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      ).map((material) => material?.name)),
    ];
    const identity = gltfParser
      ? resolveCadPartIdentity([
        { name: nodeDef?.name, source: 'no' },
        { name: meshDef?.name, source: 'malha' },
        { name: cadExtrasName(nodeDef?.extras), source: 'extras' },
        { name: cadExtrasName(meshDef?.extras), source: 'extras' },
      ], materialNames)
      : resolveCadPartIdentity([
        { name: group.meshes[0].name, source: 'arquivo' },
      ], materialNames);

    // Conjuntos ancestrais acima da peça, do mais externo ao mais
    // interno, com nome original. Nome só no conjunto não vira nome da
    // peça: ela aparece sem nome dentro dele, com o caminho preservado.
    const assemblyPath: string[] = [];
    let ancestor = group.partRoot.parent;
    while (ancestor) {
      const name = originalNameOf(ancestor).trim();
      if (name) assemblyPath.unshift(name);
      if (ancestor === loaded) break;
      ancestor = ancestor.parent;
    }
    const key: CadGroupKey = source.forcedSubsystem
      ?? resolveCadSubsystem([
        ...(identity.unnamed ? [] : [identity.name]),
        ...[...assemblyPath].reverse(),
      ])
      ?? CAD_UNGROUPED;
    const instanceCounts = group.meshes
      .filter((mesh) => (mesh as THREE.InstancedMesh).isInstancedMesh)
      .map((mesh) => (mesh as THREE.InstancedMesh).count);
    const tag: CadPartTag = {
      partKey: group.partKey,
      identity,
      primitiveCount: group.meshes.length,
      instanceCount: instanceCounts.length > 0
        ? Math.max(...instanceCounts) : undefined,
    };
    for (const mesh of group.meshes) {
      // Cor fixa do subsistema (o material original do arquivo não manda
      // aqui: a leitura por subsistema é o objetivo da aba). O nome do
      // material já foi lido como pista antes do descarte.
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((material) => material?.dispose());
      mesh.material = partMaterial(key);
      tagPart(mesh, key, identity.name, assemblyPath, tag);
      groupOf(key).attach(mesh); // preserva a posição no mundo
    }
  }
  return root;
}

const TEXTURE_SLOTS = [
  'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap',
  'aoMap', 'alphaMap', 'bumpMap', 'displacementMap', 'envMap', 'lightMap',
] as const;

/** Descarte de GPU ao trocar de modelo/sair da página: geometrias,
 *  materiais e texturas (o material original do arquivo já é descartado
 *  no agrupamento; aqui vai o que está na cena). */
function disposeObject(root: THREE.Object3D) {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((material) => {
        if (!material) return;
        const withMaps = material as unknown as Record<string, unknown>;
        for (const slot of TEXTURE_SLOTS) {
          const texture = withMaps[slot] as THREE.Texture | undefined;
          texture?.dispose?.();
        }
        material.dispose();
      });
    }
  });
}

const CadViewer = forwardRef<CadViewerHandle, CadViewerProps>(function CadViewer(
  {
    source, view, quality, explode, hidden, isolated, visualMode,
    selectedComponentId, onSelect, onModelInfo, onError,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'carregando' | 'pronto' | 'erro'>('carregando');
  const [statusMessage, setStatusMessage] = useState('Carregando modelo…');
  const [progress, setProgress] = useState<{ percent: number | null; bytes: number } | null>(null);
  // Recriar a cena (antialias muda, WebGL caiu, "tentar de novo") remonta
  // renderer + modelo; sceneEpoch avisa o efeito de carga que há cena nova.
  const [sceneEpoch, setSceneEpoch] = useState(0);
  const [retry, setRetry] = useState(0);

  const qualitySettings: CadQualitySettings = useMemo(
    () => resolveCadQuality(quality, {
      devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio : 1,
      hardwareConcurrency: typeof navigator !== 'undefined'
        ? navigator.hardwareConcurrency : undefined,
      deviceMemoryGb: typeof navigator !== 'undefined'
        ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
        : undefined,
    }),
    [quality],
  );
  const qualityRef = useRef(qualitySettings);
  qualityRef.current = qualitySettings;

  const callbacksRef = useRef({ onSelect, onModelInfo, onError });
  callbacksRef.current = { onSelect, onModelInfo, onError };
  const explodeTargetRef = useRef(explode / 100);
  explodeTargetRef.current = explode / 100;
  const visibilityRef = useRef({ hidden, isolated });
  visibilityRef.current = { hidden, isolated };
  const visualModeRef = useRef(visualMode);
  visualModeRef.current = visualMode;
  const viewRef = useRef(view);
  viewRef.current = view;

  const sceneRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    persp: THREE.PerspectiveCamera;
    ortho: THREE.OrthographicCamera;
    controls: OrbitControls;
    modelRoot: THREE.Group | null;
    groups: Map<CadGroupKey, THREE.Group>;
    meshes: THREE.Mesh[];
    normalized: CadDimensions | null;
    groundY: number;
    explodeFactor: number;
    selectedComponentId: string | null;
    /** Escala só de exibição; dimensões originais = mundo / displayScale. */
    displayScale: number;
    applyView: (next: CadView) => void;
    applyVisibility: () => void;
    applyQuality: (settings: CadQualitySettings) => void;
    applyVisualMode: () => void;
    /** Destaca (ou limpa) a peça pelo id do componente, sem callback:
     *  usado pelo clique no 3D e pela seleção vinda da árvore. */
    highlightComponent: (componentId: string | null) => THREE.Mesh | null;
    requestRender: () => void;
  } | null>(null);

  useImperativeHandle(ref, () => ({
    exportStl: () => {
      const state = sceneRef.current;
      if (!state?.modelRoot) return null;
      const { modelRoot, groups } = state;
      // Exporta montado, completo e na escala original do modelo (não na
      // escala de exibição nem explodido/oculto).
      const savedScale = modelRoot.scale.clone();
      const savedPosition = modelRoot.position.clone();
      const savedGroups = [...groups.values()].map((group) => ({
        group, position: group.position.clone(), visible: group.visible,
      }));
      modelRoot.scale.setScalar(1);
      modelRoot.position.set(0, 0, 0);
      for (const { group } of savedGroups) {
        group.position.set(0, 0, 0);
        group.visible = true;
      }
      modelRoot.updateMatrixWorld(true);
      const data = new STLExporter().parse(modelRoot, { binary: true });
      modelRoot.scale.copy(savedScale);
      modelRoot.position.copy(savedPosition);
      for (const { group, position, visible } of savedGroups) {
        group.position.copy(position);
        group.visible = visible;
      }
      modelRoot.updateMatrixWorld(true);
      return new Blob([data], { type: 'model/stl' });
    },
    resetView: () => {
      const state = sceneRef.current;
      if (!state) return;
      state.persp.position.set(4.8, 3.1, 5.4);
      state.applyView(viewRef.current);
      state.controls.target.set(0, 0, 0);
      state.controls.update();
      state.requestRender();
    },
  }), []);

  // Cena, câmeras e controles. Remonta só quando o antialias resolvido
  // muda (não dá para trocar antialias de renderer vivo) ou no retry.
  // Renderização SOB DEMANDA: quadro só quando algo muda (interação com
  // damping, explosão animando, resize, vista/visibilidade/seleção/modelo).
  const antialias = qualitySettings.antialias;
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias, alpha: true });
    } catch {
      setStatus('erro');
      setStatusMessage(
        'WebGL indisponível: prévia 3D não abre. Ative aceleração de hardware, '
        + 'use qualidade Econômica ou baixe e abra no CAD.',
      );
      callbacksRef.current.onError('WebGL indisponível para a prévia 3D.');
      return undefined;
    }
    renderer.setPixelRatio(qualityRef.current.pixelRatio);
    renderer.shadowMap.enabled = qualityRef.current.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.cursor = 'grab';
    container.appendChild(renderer.domElement);

    const onContextLost = (event: Event) => {
      event.preventDefault();
      setStatus('erro');
      setStatusMessage(
        'WebGL caiu. Recarregue, use qualidade Econômica ou baixe e abra no CAD.',
      );
      callbacksRef.current.onError('Contexto WebGL perdido.');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x222222, 0.95));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(5, 8, 4);
    key.castShadow = qualityRef.current.shadows;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -4;
    key.shadow.camera.right = 4;
    key.shadow.camera.top = 4;
    key.shadow.camera.bottom = -4;
    key.shadow.camera.far = 30;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xffcc00, 0.55);
    fill.position.set(-6, 3, -5);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, 0.8);
    rim.position.set(0, 4, -8);
    scene.add(rim);

    const grid = new THREE.GridHelper(14, 28, 0x444444, 0x2a2a2a);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.55;
    scene.add(grid);

    // Chão receptor de sombra (só aparece com sombras ligadas).
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.ShadowMaterial({ opacity: 0.35 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    ground.visible = qualityRef.current.shadows;
    scene.add(ground);

    const persp = new THREE.PerspectiveCamera(42, 1, 0.05, 200);
    persp.position.set(4.8, 3.1, 5.4);
    const ortho = new THREE.OrthographicCamera(-3, 3, 3, -3, 0.05, 200);

    const controls = new OrbitControls(persp, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = true;
    controls.minDistance = 1.2;
    controls.maxDistance = 30;
    controls.target.set(0, 0, 0);

    const state = {
      renderer, scene, persp, ortho, controls,
      modelRoot: null as THREE.Group | null,
      groups: new Map<CadGroupKey, THREE.Group>(),
      meshes: [] as THREE.Mesh[],
      normalized: null as CadDimensions | null,
      groundY: -1.2,
      explodeFactor: explodeTargetRef.current,
      selectedComponentId: null as string | null,
      displayScale: 1,
      applyView: (_next: CadView) => undefined as void,
      applyVisibility: () => undefined as void,
      applyQuality: (_settings: CadQualitySettings) => undefined as void,
      applyVisualMode: () => undefined as void,
      highlightComponent: (_componentId: string | null): THREE.Mesh | null => null,
      requestRender: () => undefined as void,
    };
    sceneRef.current = state;

    const fitOrtho = () => {
      const width = container.clientWidth || 1;
      const height = container.clientHeight || 1;
      const aspect = width / height;
      const dims = state.normalized;
      const view = viewRef.current;
      const size = dims
        ? (view === 'frente'
          ? { w: dims.width, h: dims.height }
          : view === 'topo'
            ? { w: dims.width, h: dims.length }
            : { w: dims.length, h: dims.height })
        : { w: DISPLAY_SIZE, h: DISPLAY_SIZE };
      // Folga para a explosão não sair do quadro de imediato.
      const halfH = Math.max(size.h, size.w / aspect) / 2 * 1.45;
      ortho.left = -halfH * aspect;
      ortho.right = halfH * aspect;
      ortho.top = halfH;
      ortho.bottom = -halfH;
      ortho.updateProjectionMatrix();
    };

    state.applyView = (next: CadView) => {
      // OrbitControls é tipado para PerspectiveCamera; a troca para a
      // ortográfica (vistas 2D) é suportada em runtime.
      const setCamera = (camera: THREE.Camera) => {
        (controls as unknown as { object: THREE.Camera }).object = camera;
      };
      if (next === '3d') {
        setCamera(persp);
        controls.enableRotate = true;
        grid.visible = true;
      } else {
        setCamera(ortho);
        controls.enableRotate = false;
        grid.visible = next === 'topo';
        if (next === 'frente') {
          ortho.position.set(0, 0, 14);
          ortho.up.set(0, 1, 0);
        } else if (next === 'topo') {
          ortho.position.set(0, 14, 0);
          ortho.up.set(0, 0, -1);
        } else {
          ortho.position.set(14, 0, 0);
          ortho.up.set(0, 1, 0);
        }
        ortho.lookAt(0, 0, 0);
        fitOrtho();
      }
      controls.target.set(0, 0, 0);
      controls.update();
      state.requestRender();
    };

    state.applyVisibility = () => {
      const { hidden: hiddenNow, isolated: isolatedNow } = visibilityRef.current;
      for (const [key, group] of state.groups) {
        group.visible = isolatedNow ? key === isolatedNow : !hiddenNow.includes(key);
      }
      state.requestRender();
    };

    // Modo visual (sólido/transparente/raio-x/arame) sobre os materiais
    // existentes, preservando cor fixa do subsistema e o destaque da peça
    // selecionada. Emissivo original (farol do demo) é restaurado no
    // sólido a partir do retrato guardado no inventário.
    state.applyVisualMode = () => {
      const settings = cadVisualModeSettings(visualModeRef.current);
      for (const mesh of state.meshes) {
        const material = mesh.material as THREE.MeshStandardMaterial;
        const isSelected = state.selectedComponentId != null
          && mesh.userData.cadComponentId === state.selectedComponentId;
        material.opacity = settings.opacity;
        material.transparent = settings.transparent;
        material.depthWrite = settings.depthWrite;
        material.wireframe = settings.wireframe;
        if (isSelected) {
          material.emissive = new THREE.Color(
            groupColor(mesh.userData.cadGroup as CadGroupKey),
          );
          material.emissiveIntensity = 0.65;
        } else if (settings.emissiveBoost > 0) {
          material.emissive = new THREE.Color(
            groupColor(mesh.userData.cadGroup as CadGroupKey),
          );
          material.emissiveIntensity = settings.emissiveBoost;
        } else {
          material.emissive = new THREE.Color(
            (mesh.userData.cadEmissiveColor as string | undefined) ?? '#000000',
          );
          material.emissiveIntensity =
            (mesh.userData.cadEmissive as number | undefined) ?? 0;
        }
        material.needsUpdate = true;
      }
      state.requestRender();
    };

    state.highlightComponent = (componentId: string | null) => {
      const mesh = componentId
        ? state.meshes.find(
          (candidate) => candidate.userData.cadComponentId === componentId,
        ) ?? null
        : null;
      state.selectedComponentId = componentId;
      state.applyVisualMode();
      return mesh;
    };

    // Pixel ratio/sombras aplicam ao vivo; antialias remonta a cena.
    state.applyQuality = (settings: CadQualitySettings) => {
      renderer.setPixelRatio(settings.pixelRatio);
      const shadowsChanged = renderer.shadowMap.enabled !== settings.shadows;
      renderer.shadowMap.enabled = settings.shadows;
      key.castShadow = settings.shadows;
      ground.visible = settings.shadows;
      if (shadowsChanged) {
        state.scene.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh) return;
          const materials = Array.isArray(mesh.material)
            ? mesh.material : [mesh.material];
          materials.forEach((material) => { if (material) material.needsUpdate = true; });
        });
      }
      resize();
      state.requestRender();
    };

    const resize = () => {
      const width = container.clientWidth || 1;
      const height = container.clientHeight || 1;
      renderer.setSize(width, height);
      persp.aspect = width / height;
      persp.updateProjectionMatrix();
      fitOrtho();
      state.requestRender();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);

    // Clique (sem arrastar) seleciona a peça; arrastar orbita.
    let downAt: { x: number; y: number; t: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      downAt = { x: event.clientX, y: event.clientY, t: Date.now() };
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!downAt) return;
      const moved = Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y);
      const elapsed = Date.now() - downAt.t;
      downAt = null;
      if (moved > 6 || elapsed > 600) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const pointer = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      const camera = viewRef.current === '3d' ? persp : ortho;
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(pointer, camera);
      const visibleMeshes = state.meshes.filter((mesh) => {
        let node: THREE.Object3D | null = mesh;
        while (node) {
          if (!node.visible) return false;
          node = node.parent;
        }
        return true;
      });
      const hit = raycaster.intersectObjects(visibleMeshes, false)[0];
      if (hit) {
        const mesh = hit.object as THREE.Mesh;
        const componentId = mesh.userData.cadComponentId as string;
        state.highlightComponent(componentId);
        callbacksRef.current.onSelect({
          componentId,
          name: mesh.userData.cadPartName as string,
          groupKey: mesh.userData.cadGroup as CadGroupKey,
          assemblyPath:
            (mesh.userData.cadAssemblyPath as string[] | undefined) ?? [],
          // Medição aproximada do inventário: caixa envolvente da peça nas
          // unidades originais do arquivo (antes da escala de exibição).
          dimensions:
            (mesh.userData.cadDimensions as CadPartSelection['dimensions'])
            ?? null,
          identity: mesh.userData.cadIdentity as CadPartIdentity,
          primitiveCount:
            (mesh.userData.cadPrimitiveCount as number | undefined) ?? 1,
          instanceCount:
            mesh.userData.cadInstanceCount as number | undefined,
          // Instância clicada identificada como instância do conjunto,
          // contando de 1 para a tela.
          instanceIndex: hit.instanceId != null ? hit.instanceId + 1 : undefined,
        });
      } else {
        state.highlightComponent(null);
        callbacksRef.current.onSelect(null);
      }
      state.requestRender();
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // Renderização sob demanda: sem mudança, nenhum quadro é desenhado
    // (nem rAF girando). Interação/damping/explosão reagendam quadros até
    // assentar; controls.update() dispara 'change' enquanto o damping move.
    let frame = 0;
    let scheduled = false;
    let disposed = false;
    const renderFrame = () => {
      scheduled = false;
      if (disposed) return;
      const target = explodeTargetRef.current;
      let animating = false;
      if (Math.abs(state.explodeFactor - target) > 0.0005) {
        state.explodeFactor += (target - state.explodeFactor) * 0.14;
        animating = true;
      } else {
        state.explodeFactor = target;
      }
      for (const [key, group] of state.groups) {
        const offset: Vec3 = explodeOffset(key, state.explodeFactor, EXPLODE_SCALE);
        group.position.set(offset.x, offset.y, offset.z);
      }
      grid.position.y = state.groundY;
      ground.position.y = state.groundY - 0.001;
      controls.update();
      renderer.render(scene, viewRef.current === '3d' ? persp : ortho);
      if (animating) state.requestRender();
    };
    state.requestRender = () => {
      if (scheduled || disposed) return;
      scheduled = true;
      frame = requestAnimationFrame(renderFrame);
    };
    controls.addEventListener('change', state.requestRender);
    state.requestRender();
    setSceneEpoch((epoch) => epoch + 1);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.removeEventListener('change', state.requestRender);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      if (state.modelRoot) disposeObject(state.modelRoot);
      disposeObject(grid);
      disposeObject(ground);
      renderer.dispose();
      try { renderer.forceContextLoss(); } catch { /* contexto já caiu */ }
      renderer.domElement.remove();
      if (sceneRef.current === state) sceneRef.current = null;
    };
    // Fonte/visão/visibilidade/qualidade têm efeitos próprios; aqui só
    // antialias (remonta renderer) e retry (WebGL/erro: saída do usuário).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [antialias, retry]);

  // Carrega/troca o modelo quando a fonte muda (ou a cena remonta).
  // Trocar de modelo descarta geometrias/materiais/texturas do anterior.
  useEffect(() => {
    if (sceneEpoch === 0) return undefined; // cena ainda não montou
    let cancelled = false;
    setStatus('carregando');
    setProgress(null);
    setStatusMessage(source.kind === 'demo' ? 'Montando demo…' : `Baixando ${source.name}…`);
    callbacksRef.current.onSelect(null);

    (async () => {
      try {
        const model = source.kind === 'demo'
          ? buildDemoModel()
          : await loadUploadedModel(source, (percent, bytes) => {
            if (cancelled) return;
            setProgress({ percent, bytes });
            setStatusMessage(percent != null && percent < 100
              ? `Baixando ${source.name}… ${percent}%`
              : `Lendo ${source.name}…`);
          });
        if (cancelled) { disposeObject(model); return; }
        const state = sceneRef.current;
        if (!state) { disposeObject(model); return; }

        if (state.modelRoot) {
          state.scene.remove(state.modelRoot);
          disposeObject(state.modelRoot);
        }
        state.selectedComponentId = null;

        // Cotas da caixa envolvente nas unidades originais do modelo.
        const box = new THREE.Box3().setFromObject(model);
        const dimensions = cadDimensions({
          min: { x: box.min.x, y: box.min.y, z: box.min.z },
          max: { x: box.max.x, y: box.max.y, z: box.max.z },
        });
        // Inventário de componentes (árvore de montagem/associações) nas
        // unidades ORIGINAIS, antes da escala só de exibição: id estável,
        // conjunto ancestral, caixa da peça e retrato do emissivo original
        // (para o modo sólido restaurar o material como nasceu).
        model.updateMatrixWorld(true);
        // Peça é a unidade do inventário: primitivas da mesma malha
        // entram uma vez, com caixa unida e o mesmo id em todas elas,
        // para clique, destaque e isolamento valerem para a peça inteira.
        const partMeshes = new Map<string, THREE.Mesh[]>();
        model.traverse((object) => {
          if (!(object as THREE.Mesh).isMesh) return;
          const mesh = object as THREE.Mesh;
          const material = mesh.material as THREE.MeshStandardMaterial;
          mesh.userData.cadEmissive = material.emissiveIntensity;
          mesh.userData.cadEmissiveColor = `#${material.emissive.getHexString()}`;
          const partKey = (mesh.userData.cadPartKey as string | undefined)
            ?? mesh.uuid;
          const list = partMeshes.get(partKey) ?? [];
          list.push(mesh);
          partMeshes.set(partKey, list);
        });
        const rawComponents: Omit<CadComponent, 'id'>[] = [];
        const componentMeshes: THREE.Mesh[][] = [];
        for (const meshesOfPart of partMeshes.values()) {
          const partBox = new THREE.Box3();
          for (const mesh of meshesOfPart) {
            partBox.union(new THREE.Box3().setFromObject(mesh));
          }
          const partDimensions = partBox.isEmpty() ? null : {
            width: Math.abs(partBox.max.x - partBox.min.x),
            height: Math.abs(partBox.max.y - partBox.min.y),
            length: Math.abs(partBox.max.z - partBox.min.z),
          };
          const first = meshesOfPart[0];
          const identity = first.userData.cadIdentity as CadPartIdentity;
          for (const mesh of meshesOfPart) {
            mesh.userData.cadDimensions = partDimensions;
          }
          rawComponents.push({
            name: identity.name,
            groupKey: (first.userData.cadGroup ?? CAD_UNGROUPED) as CadGroupKey,
            assemblyPath:
              (first.userData.cadAssemblyPath as string[] | undefined) ?? [],
            dimensions: partDimensions,
            nameStatus: identity.status,
            genericName: identity.genericName,
            nameSource: identity.nameSource,
            materialHint: identity.materialHint,
            primitiveCount: meshesOfPart.length,
            instanceCount:
              first.userData.cadInstanceCount as number | undefined,
          });
          componentMeshes.push(meshesOfPart);
        }
        const components = assignCadComponentIds(rawComponents);
        components.forEach((component, index) => {
          for (const mesh of componentMeshes[index]) {
            mesh.userData.cadComponentId = component.id;
          }
        });

        const scale = dimensions.maxDimension > 0
          ? DISPLAY_SIZE / dimensions.maxDimension
          : 1;
        const wrapper = new THREE.Group();
        wrapper.add(model);
        wrapper.scale.setScalar(scale);
        wrapper.position.set(
          -dimensions.center.x * scale,
          -dimensions.center.y * scale,
          -dimensions.center.z * scale,
        );
        state.scene.add(wrapper);
        state.modelRoot = wrapper;
        state.displayScale = scale;
        state.normalized = {
          ...dimensions,
          width: dimensions.width * scale,
          height: dimensions.height * scale,
          length: dimensions.length * scale,
          maxDimension: dimensions.maxDimension * scale,
        };
        state.groundY = -state.normalized.height / 2 - 0.02;

        state.groups = new Map();
        state.meshes = [];
        const counts: Partial<Record<CadGroupKey, number>> = {};
        model.traverse((object) => {
          const key = object.userData.cadGroup as CadGroupKey | undefined;
          if (key && (object as THREE.Group).isGroup && object !== model) {
            state.groups.set(key, object as THREE.Group);
          }
          if ((object as THREE.Mesh).isMesh) {
            const mesh = object as THREE.Mesh;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            state.meshes.push(mesh);
          }
        });
        state.applyVisibility();
        state.applyVisualMode();
        state.applyView(viewRef.current);
        state.requestRender();
        setProgress(null);
        setStatus('pronto');
        for (const component of components) {
          counts[component.groupKey] = (counts[component.groupKey] ?? 0) + 1;
        }
        callbacksRef.current.onModelInfo({
          grouped: Object.keys(counts).some((key) => key !== CAD_UNGROUPED),
          counts,
          partCount: components.length,
          identification: cadIdentificationSummary(
            components.map((component) => component.nameStatus ?? 'sem-nome'),
          ),
          withoutSubsystemCount: counts[CAD_UNGROUPED] ?? 0,
          components,
          dimensions,
        });
      } catch (error) {
        if (cancelled) return;
        const message = cadLoadErrorMessage(
          error, source.kind === 'file' ? source.format : undefined,
        );
        setProgress(null);
        setStatus('erro');
        setStatusMessage(message);
        callbacksRef.current.onError(message);
      }
    })();

    return () => { cancelled = true; };
  }, [source, sceneEpoch]);

  useEffect(() => {
    sceneRef.current?.applyView(view);
  }, [view]);

  useEffect(() => {
    sceneRef.current?.applyVisibility();
  }, [hidden, isolated]);

  // Modo visual aplicado ao vivo nos materiais da cena.
  useEffect(() => {
    sceneRef.current?.applyVisualMode();
  }, [visualMode, sceneEpoch]);

  // Seleção vinda da árvore de montagem destaca a peça no 3D (e limpar na
  // árvore limpa aqui). Sem callback: quem chamou já sabe da seleção.
  useEffect(() => {
    sceneRef.current?.highlightComponent(selectedComponentId);
  }, [selectedComponentId, sceneEpoch]);

  // Explosão: alvo mudou, anima sob demanda até assentar.
  useEffect(() => {
    sceneRef.current?.requestRender();
  }, [explode]);

  // Qualidade ao vivo (pixel ratio/sombras); antialias remonta a cena.
  useEffect(() => {
    sceneRef.current?.applyQuality(qualitySettings);
  }, [qualitySettings, sceneEpoch]);

  return (
    <div
      className="relative h-[400px] w-full overflow-hidden rounded-xl border border-carbon-700 bg-carbon-950 sm:h-[520px]"
      style={{
        backgroundImage:
          'linear-gradient(rgba(255,204,0,0.05) 1px, transparent 1px),'
          + 'linear-gradient(90deg, rgba(255,204,0,0.05) 1px, transparent 1px)',
        backgroundSize: '36px 36px',
      }}
      role="application"
      aria-label="Visualizador do modelo CAD: arraste para girar, role ou aperte para zoom, clique numa peça para identificar"
    >
      <div ref={containerRef} className="absolute inset-0" />
      {status !== 'pronto' && (
        <div className="absolute inset-0 flex items-center justify-center bg-carbon-950/70 p-6 text-center">
          <div className="max-w-md">
            {status === 'carregando' && (
              <Image
                src="/logo-calangotec-baja.png"
                alt=""
                aria-hidden
                width={96}
                height={88}
                className="brand-loading-logo mx-auto mb-4 h-16 w-auto"
              />
            )}
            <p className={`text-sm ${status === 'erro' ? 'text-red-300' : 'text-neutral-300'}`}
              role={status === 'erro' ? 'alert' : 'status'}>
              {statusMessage}
            </p>
            {status === 'carregando' && progress && (
              <div className="mt-3">
                <div className="h-2 overflow-hidden rounded bg-neutral-800"
                  role="progressbar"
                  aria-valuemin={0} aria-valuemax={100}
                  aria-valuenow={progress.percent ?? undefined}
                  aria-label="Progresso do carregamento">
                  <div className="h-full bg-calango transition-[width]"
                    style={{
                      width: progress.percent != null
                        ? `${progress.percent}%` : '33%',
                    }} />
                </div>
                <p className="mt-1 text-xs text-neutral-400">
                  {progress.percent != null
                    ? `${progress.percent}%`
                    : 'tamanho não informado'}
                  {` · ${(progress.bytes / 1048576).toFixed(1)} MB baixados`}
                </p>
              </div>
            )}
            {status === 'erro' && (
              <button type="button"
                className="mt-3 rounded-lg bg-calango px-4 py-2 text-sm font-bold text-black"
                onClick={() => setRetry((value) => value + 1)}>
                Tentar de novo
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

export default CadViewer;
