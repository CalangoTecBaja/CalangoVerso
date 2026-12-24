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
  forwardRef, useEffect, useImperativeHandle, useRef, useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {
  CAD_SUBSYSTEM_BY_SLUG, CAD_UNGROUPED, CAD_UNGROUPED_COLOR, cadDimensions,
  explodeOffset, resolveCadSubsystem,
  type CadDimensions, type CadGroupKey, type CadSubsystemSlug, type CadView,
} from '@/lib/cad';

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
  name: string;
  groupKey: CadGroupKey;
}

export interface CadModelInfo {
  /** true se alguma peça foi reconhecida em subsistema (ou upload forçado). */
  grouped: boolean;
  counts: Partial<Record<CadGroupKey, number>>;
  partCount: number;
  dimensions: CadDimensions | null;
  unitLabel: string;
}

export interface CadViewerHandle {
  /** STL binário da cena atual (usado no download do modelo demo). */
  exportStl: () => Blob | null;
  resetView: () => void;
}

interface CadViewerProps {
  source: CadViewerSource;
  view: CadView;
  /** Explosão alvo 0–100 (animada até o valor). */
  explode: number;
  hidden: CadGroupKey[];
  isolated: CadGroupKey | null;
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

function tagPart(mesh: THREE.Mesh, key: CadGroupKey, name: string): THREE.Mesh {
  mesh.name = name;
  mesh.userData.cadGroup = key;
  mesh.userData.cadPartName = name;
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
  tube(E, 'Estrutura — tubo lateral esquerdo do assoalho [DEMO]', [-halfW, floorY, -1.25], [-halfW, floorY, 1.25], 0.03);
  tube(E, 'Estrutura — tubo lateral direito do assoalho [DEMO]', [halfW, floorY, -1.25], [halfW, floorY, 1.25], 0.03);
  tube(E, 'Estrutura — tubo frontal do assoalho [DEMO]', [-halfW, floorY, -1.25], [halfW, floorY, -1.25], 0.03);
  tube(E, 'Estrutura — tubo traseiro do assoalho [DEMO]', [-halfW, floorY, 1.25], [halfW, floorY, 1.25], 0.03);
  box(E, 'Estrutura — assoalho [DEMO]', [0.8, 0.03, 2.3], [0, floorY - 0.02, 0], [0, 0, 0], 0.55);
  // Arco principal (atrás do banco) e arco frontal
  for (const side of [-1, 1]) {
    const label = side < 0 ? 'esquerdo' : 'direito';
    tube(E, `Estrutura — montante ${label} do arco principal [DEMO]`, [side * halfW, floorY, 0.45], [side * 0.36, 1.32, 0.55], 0.032);
    tube(E, `Estrutura — montante ${label} do arco frontal [DEMO]`, [side * halfW, floorY, -0.85], [side * 0.34, 1.18, -0.55], 0.032);
    tube(E, `Estrutura — tubo ${label} do teto [DEMO]`, [side * 0.34, 1.18, -0.55], [side * 0.36, 1.32, 0.55], 0.03);
    tube(E, `Estrutura — tubo lateral ${label} de proteção [DEMO]`, [side * halfW, 0.72, -0.85], [side * halfW, 0.72, 0.45], 0.028);
    tube(E, `Estrutura — diagonal ${label} traseira [DEMO]`, [side * 0.36, 1.32, 0.55], [side * halfW, floorY, 1.25], 0.028);
    tube(E, `Estrutura — tubo ${label} do bico frontal [DEMO]`, [side * halfW, floorY, -0.85], [side * 0.16, 0.55, -1.45], 0.028);
    tube(E, `Estrutura — tubo superior ${label} do bico [DEMO]`, [side * 0.34, 1.18, -0.55], [side * 0.16, 0.62, -1.45], 0.026);
  }
  tube(E, 'Estrutura — travessa superior do arco principal [DEMO]', [-0.36, 1.32, 0.55], [0.36, 1.32, 0.55], 0.032);
  tube(E, 'Estrutura — travessa superior do arco frontal [DEMO]', [-0.34, 1.18, -0.55], [0.34, 1.18, -0.55], 0.032);
  tube(E, 'Estrutura — travessa do bico frontal [DEMO]', [-0.16, 0.58, -1.45], [0.16, 0.58, -1.45], 0.028);
  box(E, 'Estrutura — parede corta-fogo [DEMO]', [0.8, 0.75, 0.03], [0, 0.72, 0.52], [0, 0, 0], 0.7);

  // --- Powertrain: motor + CVT atrás ---------------------------------------
  const P = 'powertrain' as const;
  box(P, 'Powertrain — bloco do motor [DEMO]', [0.52, 0.42, 0.55], [0, 0.58, 0.98]);
  box(P, 'Powertrain — cabeçote do motor [DEMO]', [0.4, 0.16, 0.42], [0, 0.87, 0.98], [0, 0, 0], 0.75);
  cylinder(P, 'Powertrain — polia primária da CVT [DEMO]', 0.17, 0.09, [0.36, 0.62, 0.82], [0, 0, Math.PI / 2], 0.8);
  cylinder(P, 'Powertrain — polia secundária da CVT [DEMO]', 0.21, 0.09, [0.36, 0.55, 1.22], [0, 0, Math.PI / 2], 0.65);
  box(P, 'Powertrain — caixa de redução [DEMO]', [0.34, 0.3, 0.34], [0, 0.48, 1.28], [0, 0, 0], 0.85);
  tube(P, 'Powertrain — escapamento [DEMO]', [0.2, 0.8, 1.05], [0.34, 0.95, 1.45], 0.045, 0.6);
  box(P, 'Powertrain — tanque de combustível [DEMO]', [0.44, 0.24, 0.3], [0, 1.02, 0.72], [0, 0, 0], 1.15);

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
    cylinder(S, `Suspensão e Direção — pneu/roda ${wheel.label} [DEMO]`,
      wheel.r, 0.24, [wheel.x, wheel.r, wheel.z], [0, 0, Math.PI / 2], 0.4);
    cylinder(S, `Suspensão e Direção — cubo da roda ${wheel.label} [DEMO]`,
      wheel.r * 0.45, 0.26, [wheel.x, wheel.r, wheel.z], [0, 0, Math.PI / 2], 1.15);
    tube(S, `Suspensão e Direção — bandeja inferior ${wheel.label} [DEMO]`,
      [side * 0.4, 0.36, wheel.z - 0.22], [side * 0.66, wheel.r, wheel.z], 0.026);
    tube(S, `Suspensão e Direção — bandeja superior ${wheel.label} [DEMO]`,
      [side * 0.4, 0.62, wheel.z + 0.18], [side * 0.66, wheel.r + 0.08, wheel.z], 0.024);
    tube(S, `Suspensão e Direção — amortecedor ${wheel.label} [DEMO]`,
      [side * 0.34, 0.95, wheel.z + (wheel.z < 0 ? 0.25 : -0.25)],
      [side * 0.64, wheel.r + 0.05, wheel.z], 0.035, 0.8);
  }
  tube(S, 'Suspensão e Direção — barra de direção [DEMO]', [-0.66, 0.36, -0.92], [0.66, 0.36, -0.92], 0.022);
  box(S, 'Suspensão e Direção — caixa de direção [DEMO]', [0.3, 0.14, 0.16], [0, 0.42, -0.92], [0, 0, 0], 0.85);

  // --- Freios: discos e pinças ----------------------------------------------
  const F = 'freios' as const;
  for (const wheel of wheels) {
    const side = Math.sign(wheel.x);
    cylinder(F, `Freios — disco de freio ${wheel.label} [DEMO]`,
      0.16, 0.035, [wheel.x - side * 0.15, wheel.r, wheel.z], [0, 0, Math.PI / 2], 1.2);
    box(F, `Freios — pinça de freio ${wheel.label} [DEMO]`,
      [0.09, 0.16, 0.12], [wheel.x - side * 0.15, wheel.r + 0.13, wheel.z + 0.08]);
  }
  cylinder(F, 'Freios — cilindro mestre [DEMO]', 0.05, 0.22, [-0.18, 0.55, -0.78], [Math.PI / 2, 0, 0], 0.85);
  tube(F, 'Freios — linha de freio [DEMO]', [-0.3, 0.45, -0.8], [-0.3, 0.45, 1.0], 0.014, 0.9);

  // --- Eletrônica: caixa, bateria, farol ------------------------------------
  const EL = 'eletronica' as const;
  box(EL, 'Eletrônica — bateria [DEMO]', [0.26, 0.2, 0.18], [-0.22, 0.48, -0.72], [0, 0, 0], 0.8);
  box(EL, 'Eletrônica — caixa eletrônica [DEMO]', [0.3, 0.1, 0.24], [0.2, 0.46, -0.7]);
  for (const side of [-1, 1]) {
    const label = side < 0 ? 'esquerdo' : 'direito';
    const headlight = cylinder(EL, `Eletrônica — farol ${label} [DEMO]`,
      0.07, 0.08, [side * 0.2, 0.66, -1.42], [Math.PI / 2, 0, 0], 1.3);
    (headlight.material as THREE.MeshStandardMaterial).emissive =
      new THREE.Color('#06B6D4');
    (headlight.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.35;
  }
  box(EL, 'Eletrônica — lanterna traseira [DEMO]', [0.4, 0.08, 0.05], [0, 0.78, 1.48], [0, 0, 0], 1.1);
  tube(EL, 'Eletrônica — chicote elétrico [DEMO]', [0.3, 0.55, -0.7], [0.3, 0.55, 0.9], 0.016, 0.75);

  // --- Ergonomia: banco, volante, pedais ------------------------------------
  const ER = 'ergonomia' as const;
  box(ER, 'Ergonomia — assento do banco [DEMO]', [0.5, 0.09, 0.5], [0, 0.48, 0.08], [-0.12, 0, 0]);
  box(ER, 'Ergonomia — encosto do banco [DEMO]', [0.5, 0.72, 0.09], [0, 0.85, 0.38], [0.28, 0, 0]);
  box(ER, 'Ergonomia — apoio de cabeça [DEMO]', [0.3, 0.18, 0.08], [0, 1.24, 0.48], [0.28, 0, 0], 0.85);
  const wheel = new THREE.Mesh(
    new THREE.TorusGeometry(0.17, 0.028, 12, 32), partMaterial(ER),
  );
  wheel.position.set(0, 0.92, -0.42);
  wheel.rotation.x = -0.5;
  groupOf(ER).add(tagPart(wheel, ER, 'Ergonomia — volante [DEMO]'));
  tube(ER, 'Ergonomia — coluna de direção [DEMO]', [0, 0.88, -0.4], [0, 0.5, -0.9], 0.026, 0.8);
  box(ER, 'Ergonomia — pedal do acelerador [DEMO]', [0.09, 0.2, 0.03], [0.14, 0.48, -0.82], [-0.5, 0, 0], 0.85);
  box(ER, 'Ergonomia — pedal de freio [DEMO]', [0.11, 0.16, 0.03], [-0.12, 0.5, -0.82], [-0.5, 0, 0], 0.85);
  box(ER, 'Ergonomia — cinto de segurança [DEMO]', [0.09, 0.62, 0.02], [-0.14, 0.88, 0.3], [0.28, 0, 0.35], 0.55);
  box(ER, 'Ergonomia — cinto de segurança [DEMO]', [0.09, 0.62, 0.02], [0.14, 0.88, 0.3], [0.28, 0, -0.35], 0.55);

  // Gestão: sem peça física — nenhum grupo é criado; a tela declara isso.
  return root;
}

// ---------------------------------------------------------------------------
// Modelo enviado: lê GLB/GLTF/STL/OBJ e agrupa por nome de objeto/grupo.
// ---------------------------------------------------------------------------
async function loadUploadedModel(source: Extract<CadViewerSource, { kind: 'file' }>) {
  const response = await fetch(source.url);
  if (!response.ok) throw new Error(`Não foi possível ler o arquivo (HTTP ${response.status}).`);
  const buffer = await response.arrayBuffer();
  let loaded: THREE.Object3D;
  if (source.format === 'glb' || source.format === 'gltf') {
    const loader = new GLTFLoader();
    // GLB otimizado pelo site pode vir com EXT_meshopt_compression
    // (passada agressiva da otimização): decoder embutido do three.js,
    // sem CDN externo.
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.parseAsync(buffer, '');
    loaded = gltf.scene;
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

  for (const mesh of meshes) {
    const chain: string[] = [];
    let node: THREE.Object3D | null = mesh;
    while (node && node !== loaded.parent) {
      if (node.name) chain.push(node.name);
      node = node.parent;
    }
    const key: CadGroupKey = source.forcedSubsystem
      ?? resolveCadSubsystem(chain)
      ?? CAD_UNGROUPED;
    const partName = mesh.name?.trim()
      || chain.find((name) => name.trim())
      || 'Peça sem nome no arquivo';
    // Cor fixa do subsistema (o material original do arquivo não manda aqui:
    // a leitura por subsistema é o objetivo da aba).
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach((material) => material?.dispose());
    mesh.material = partMaterial(key);
    tagPart(mesh, key, partName);
    groupOf(key).attach(mesh); // preserva a posição no mundo
  }
  return root;
}

function disposeObject(root: THREE.Object3D) {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((material) => material?.dispose());
    }
  });
}

const CadViewer = forwardRef<CadViewerHandle, CadViewerProps>(function CadViewer(
  { source, view, explode, hidden, isolated, onSelect, onModelInfo, onError },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'carregando' | 'pronto' | 'erro'>('carregando');
  const [statusMessage, setStatusMessage] = useState('Carregando modelo…');

  const callbacksRef = useRef({ onSelect, onModelInfo, onError });
  callbacksRef.current = { onSelect, onModelInfo, onError };
  const explodeTargetRef = useRef(explode / 100);
  explodeTargetRef.current = explode / 100;
  const visibilityRef = useRef({ hidden, isolated });
  visibilityRef.current = { hidden, isolated };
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
    selected: THREE.Mesh | null;
    applyView: (next: CadView) => void;
    applyVisibility: () => void;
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
    },
  }), []);

  // Cena, câmeras, controles e laço de renderização (uma vez).
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.cursor = 'grab';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x222222, 0.95));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(5, 8, 4);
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
      selected: null as THREE.Mesh | null,
      applyView: (_next: CadView) => undefined as void,
      applyVisibility: () => undefined as void,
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
    };

    state.applyVisibility = () => {
      const { hidden: hiddenNow, isolated: isolatedNow } = visibilityRef.current;
      for (const [key, group] of state.groups) {
        group.visible = isolatedNow ? key === isolatedNow : !hiddenNow.includes(key);
      }
    };

    const resize = () => {
      const width = container.clientWidth || 1;
      const height = container.clientHeight || 1;
      renderer.setSize(width, height);
      persp.aspect = width / height;
      persp.updateProjectionMatrix();
      fitOrtho();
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
      if (state.selected) {
        const material = state.selected.material as THREE.MeshStandardMaterial;
        material.emissiveIntensity = state.selected.userData.cadEmissive ?? 0;
        state.selected = null;
      }
      if (hit) {
        const mesh = hit.object as THREE.Mesh;
        const material = mesh.material as THREE.MeshStandardMaterial;
        if (mesh.userData.cadEmissive === undefined) {
          mesh.userData.cadEmissive = material.emissiveIntensity;
        }
        material.emissive = new THREE.Color(groupColor(mesh.userData.cadGroup as CadGroupKey));
        material.emissiveIntensity = 0.65;
        state.selected = mesh;
        callbacksRef.current.onSelect({
          name: mesh.userData.cadPartName as string,
          groupKey: mesh.userData.cadGroup as CadGroupKey,
        });
      } else {
        callbacksRef.current.onSelect(null);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    let frame = 0;
    const renderLoop = () => {
      frame = requestAnimationFrame(renderLoop);
      const target = explodeTargetRef.current;
      if (Math.abs(state.explodeFactor - target) > 0.0005) {
        state.explodeFactor += (target - state.explodeFactor) * 0.14;
      } else {
        state.explodeFactor = target;
      }
      for (const [key, group] of state.groups) {
        const offset: Vec3 = explodeOffset(key, state.explodeFactor, EXPLODE_SCALE);
        group.position.set(offset.x, offset.y, offset.z);
      }
      grid.position.y = state.groundY;
      controls.update();
      renderer.render(scene, viewRef.current === '3d' ? persp : ortho);
    };
    renderLoop();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      if (state.modelRoot) disposeObject(state.modelRoot);
      renderer.dispose();
      renderer.domElement.remove();
      sceneRef.current = null;
    };
    // Cena montada uma vez; fonte/visão/visibilidade têm efeitos próprios.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Carrega/troca o modelo quando a fonte muda.
  useEffect(() => {
    let cancelled = false;
    setStatus('carregando');
    setStatusMessage(source.kind === 'demo' ? 'Montando modelo demo…' : `Lendo ${source.name}…`);
    callbacksRef.current.onSelect(null);

    (async () => {
      try {
        const model = source.kind === 'demo'
          ? buildDemoModel()
          : await loadUploadedModel(source);
        if (cancelled) { disposeObject(model); return; }
        const state = sceneRef.current;
        if (!state) { disposeObject(model); return; }

        if (state.modelRoot) {
          state.scene.remove(state.modelRoot);
          disposeObject(state.modelRoot);
        }
        state.selected = null;

        // Cotas da caixa envolvente nas unidades originais do modelo.
        const box = new THREE.Box3().setFromObject(model);
        const dimensions = cadDimensions({
          min: { x: box.min.x, y: box.min.y, z: box.min.z },
          max: { x: box.max.x, y: box.max.y, z: box.max.z },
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
            state.meshes.push(object as THREE.Mesh);
            const meshKey = (object.userData.cadGroup ?? CAD_UNGROUPED) as CadGroupKey;
            counts[meshKey] = (counts[meshKey] ?? 0) + 1;
          }
        });
        state.applyVisibility();
        state.applyView(viewRef.current);
        setStatus('pronto');
        callbacksRef.current.onModelInfo({
          grouped: Object.keys(counts).some((key) => key !== CAD_UNGROUPED),
          counts,
          partCount: state.meshes.length,
          dimensions,
          unitLabel: source.kind === 'demo'
            ? 'unidades do modelo demo (esquemático, aprox. metros)'
            : 'unidades do arquivo (sem conversão)',
        });
      } catch (error) {
        if (cancelled) return;
        const message = error instanceof Error
          ? error.message
          : 'Falha ao ler o modelo.';
        setStatus('erro');
        setStatusMessage(
          `${message} Confira o arquivo ou exporte GLB/STL/OBJ do software CAD.`,
        );
        callbacksRef.current.onError(message);
      }
    })();

    return () => { cancelled = true; };
  }, [source]);

  useEffect(() => {
    sceneRef.current?.applyView(view);
  }, [view]);

  useEffect(() => {
    sceneRef.current?.applyVisibility();
  }, [hidden, isolated]);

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
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
          <p className={`max-w-md text-sm ${status === 'erro' ? 'text-red-300' : 'text-neutral-300'}`}>
            {statusMessage}
          </p>
        </div>
      )}
    </div>
  );
});

export default CadViewer;
