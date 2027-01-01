'use client';

// Aba Modelo CAD (hub Engenharia, /engenharia?aba=modelo-cad; rota antiga
// /modelo-cad redireciona) — evolui a antiga prévia
// "Garagem virtual" do Futuro (que agora redireciona para cá).
//
// Pedido de Marcelo (2026-12-23): baixar o modelo CAD atual do projeto e
// pré-visualizar no site em 3D, 2D, normal, explodida, completo e por
// subsistema. Não há CAD oficial neste pacote: a aba nasce com o modelo demo
// procedural [DEMO] e o fluxo real é o upload pela equipe (GLB/GLTF/STL/OBJ
// com preview; STEP/STP e outros CAD só armazenar/baixar, com aviso honesto).
//
// Permissões existentes, sem permissão nova na matriz (9 cargos/44):
// ver/baixar = engineering.view; enviar/trocar o atual = engineering.manage
// (RLS + RPC da migration 0008 repetem a regra no banco).

import dynamic from 'next/dynamic';
import {
  AlertTriangle, Crosshair, Download, Eye, EyeOff, History, Info,
  RotateCcw, Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CadModelInfo, CadPartSelection, CadViewerHandle, CadViewerSource,
} from '@/components/cad/cad-viewer';
import { CadTreePanel } from '@/components/cad/cad-tree-panel';
import { BrandLoading } from '@/components/brand-loading';
import { SubsystemIcon } from '@/components/subsystem-icon';
import {
  CAD_VISUAL_MODES, type CadVisualMode,
} from '@/lib/cad-tree';
import {
  CAD_ACCEPTED_FORMATS, CAD_DEMO_LABEL, CAD_DEMO_STL_FILENAME,
  CAD_MAX_UPLOAD_BYTES, CAD_QUALITY_PROFILES, CAD_SUBSYSTEMS,
  CAD_SUBSYSTEM_BY_SLUG, CAD_UNGROUPED, CAD_UNGROUPED_COLOR,
  CAD_UNGROUPED_LABEL, CAD_UNITS, cadDimensionReadings, cadFileFormat,
  cadFormatKind, cadUnitLabel, cadViewDimensions, formatCadBytes,
  formatCadDimension, formatCadMeasure, isCadQualityProfile, isValidCadExternalUrl,
  normalizeCadUnit,
  type CadGroupKey, type CadQualityProfile, type CadSubsystemSlug,
  type CadUnit, type CadView,
} from '@/lib/cad';
import { exactlyOneAffected } from '@/lib/escritas-seguras';
import { downloadBlob, downloadUrl } from '@/lib/download';
import { fmtDateTime } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useHub } from '@/lib/store';
import { tabHeader } from '@/lib/nav';
import {
  btnGhost, btnPrimary, chipCls, Field, inputCls, PageHeader, RestrictedNotice,
} from '../ui';
import { CompactEmpty, IndicatorStrip, Pill, SectionBlock } from './shared';

const CadViewer = dynamic(() => import('@/components/cad/cad-viewer'), {
  ssr: false,
  loading: () => (
    <BrandLoading
      label="visualizador 3D"
      className="h-[400px] min-h-0 sm:h-[520px]"
    />
  ),
});

interface CadVersion {
  id: string;
  kind: 'demo' | 'upload';
  name: string;
  format: string;
  sizeBytes: number | null;
  createdAt: string | null;
  uploadedById: string | null;
  uploadedByName: string;
  subsystemSlug: CadSubsystemSlug | null;
  prototypeId: string | null;
  storagePath: string | null;
  bucket: string;
  /** Demo local: object URL da sessão (não persiste sem backend). */
  objectUrl: string | null;
  isCurrent: boolean;
  /** Link do arquivo completo no Google Drive (download baixa dele). */
  externalUrl: string | null;
  /** Tamanho original antes da otimização automática (GLB/GLTF). */
  originalSizeBytes: number | null;
  /** Unidade original declarada (0019); desconhecida = sem medida confiável. */
  unit: CadUnit;
  /** Contagem da cena gravada no registro (0093); null = ainda não
   *  contada, nunca zero. Grava ao abrir a prévia com
   *  engineering.manage e no envio otimizado. */
  partCount: number | null;
  partsNamed: number | null;
  partsGeneric: number | null;
  partsUnnamed: number | null;
  bboxWidth: number | null;
  bboxHeight: number | null;
  bboxLength: number | null;
}

const DEMO_VERSION: CadVersion = {
  id: 'demo-procedural',
  kind: 'demo',
  name: CAD_DEMO_LABEL,
  format: 'stl (gerado da cena)',
  sizeBytes: null,
  createdAt: null,
  uploadedById: null,
  uploadedByName: 'Gerado no navegador',
  subsystemSlug: null,
  prototypeId: null,
  storagePath: null,
  bucket: 'documentos',
  objectUrl: null,
  isCurrent: true,
  externalUrl: null,
  originalSizeBytes: null,
  // Demo esquemático: nenhuma unidade física é declarada para ele.
  unit: 'desconhecida',
  partCount: null,
  partsNamed: null,
  partsGeneric: null,
  partsUnnamed: null,
  bboxWidth: null,
  bboxHeight: null,
  bboxLength: null,
};

const VIEW_LABELS: { view: CadView; label: string }[] = [
  { view: '3d', label: '3D' },
  { view: 'frente', label: '2D Frente' },
  { view: 'topo', label: '2D Topo' },
  { view: 'lateral', label: '2D Lateral' },
];

function groupLabel(key: CadGroupKey): string {
  return key === CAD_UNGROUPED ? CAD_UNGROUPED_LABEL : CAD_SUBSYSTEM_BY_SLUG[key].name;
}

function groupColor(key: CadGroupKey): string {
  return key === CAD_UNGROUPED ? CAD_UNGROUPED_COLOR : CAD_SUBSYSTEM_BY_SLUG[key].color;
}

export function ModeloCadModule() {
  const { data, currentUser, mode, toast } = useHub();
  const canView = can(currentUser, 'engineering.view');
  const canManage = can(currentUser, 'engineering.manage');

  const [versions, setVersions] = useState<CadVersion[]>(
    mode === 'demo' ? [DEMO_VERSION] : [],
  );
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [view, setView] = useState<CadView>('3d');
  const [visualMode, setVisualMode] = useState<CadVisualMode>('solido');
  const [explode, setExplode] = useState(0);
  const [hidden, setHidden] = useState<CadGroupKey[]>([]);
  const [isolated, setIsolated] = useState<CadGroupKey | null>(null);
  const [selected, setSelected] = useState<CadPartSelection | null>(null);
  const [modelInfo, setModelInfo] = useState<CadModelInfo | null>(null);
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [uploadSubsystem, setUploadSubsystem] = useState<string>('');
  const [uploadPrototype, setUploadPrototype] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const [uploadStage, setUploadStage] = useState<string | null>(null);
  const [uploadExternalUrl, setUploadExternalUrl] = useState('');
  const [uploadUnit, setUploadUnit] = useState<CadUnit>('desconhecida');
  const [quality, setQuality] = useState<CadQualityProfile>('automatico');
  // Preferência de qualidade memorizada neste navegador.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('calangoverso:cad-quality');
      if (isCadQualityProfile(saved)) setQuality(saved);
    } catch { /* armazenamento indisponível: fica o automático */ }
  }, []);
  const changeQuality = (next: CadQualityProfile) => {
    setQuality(next);
    try {
      window.localStorage.setItem('calangoverso:cad-quality', next);
    } catch { /* sem persistência, vale nesta sessão */ }
  };
  const viewerRef = useRef<CadViewerHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const objectUrlsRef = useRef<string[]>([]);

  const currentVersion = versions.find((v) => v.isCurrent) ?? DEMO_VERSION;
  const previewVersion = versions.find((v) => v.id === previewId) ?? currentVersion;
  const previewingPrevious = previewVersion.id !== currentVersion.id;
  const previewKind = previewVersion.kind === 'demo'
    ? 'preview'
    : cadFormatKind(previewVersion.format);

  const loadVersions = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { data: rows, error } = await supabase
      .from('cad_models')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      setVersionsError(
        `Versões indisponíveis (${error.message}). Rode a migration `
        + '0008_modelo_cad.sql após a 0007. Prévia: modelo demo [DEMO].',
      );
      return;
    }
    setVersionsError(null);
    setVersions(((rows ?? []) as Record<string, unknown>[]).map((row) => {
      const subsystem = data.subsystems.find((s) => s.id === row.subsystem_id);
      const slug = subsystem?.slug as CadSubsystemSlug | undefined;
      return {
        id: row.id as string,
        kind: 'upload' as const,
        name: (row.original_filename as string) || (row.name as string),
        format: row.format as string,
        sizeBytes: typeof row.size_bytes === 'number' ? row.size_bytes : null,
        createdAt: (row.created_at as string) ?? null,
        uploadedById: (row.uploaded_by as string) ?? null,
        uploadedByName: '–',
        subsystemSlug: slug && slug in CAD_SUBSYSTEM_BY_SLUG ? slug : null,
        prototypeId: (row.prototype_id as string) ?? null,
        storagePath: (row.storage_path as string) ?? null,
        bucket: (row.bucket as string) || 'documentos',
        objectUrl: null,
        isCurrent: Boolean(row.is_current),
        externalUrl: (row.external_url as string) ?? null,
        originalSizeBytes: typeof row.original_size_bytes === 'number'
          ? row.original_size_bytes : null,
        // Coluna da 0019: ausente/null = desconhecida declarada, sem quebrar.
        unit: normalizeCadUnit(row.unit),
        // Colunas da 0093: ausente/null = cena ainda não contada.
        // numeric pode vir como texto: converte sem inventar zero.
        partCount: row.part_count == null ? null : Number(row.part_count),
        partsNamed: row.parts_named == null ? null : Number(row.parts_named),
        partsGeneric: row.parts_generic == null ? null : Number(row.parts_generic),
        partsUnnamed: row.parts_unnamed == null ? null : Number(row.parts_unnamed),
        bboxWidth: row.bbox_width == null ? null : Number(row.bbox_width),
        bboxHeight: row.bbox_height == null ? null : Number(row.bbox_height),
        bboxLength: row.bbox_length == null ? null : Number(row.bbox_length),
      };
    }));
    // data.subsystems entra só para mapear o slug; recarregar quando mudar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.subsystems.length]);

  useEffect(() => {
    if (mode === 'supabase' && canView) void loadVersions();
  }, [mode, canView, loadVersions]);

  useEffect(() => () => {
    objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  // URL assinada (bucket privado) para pré-visualizar modelo do Supabase.
  useEffect(() => {
    if (mode !== 'supabase' || previewVersion.kind !== 'upload'
      || !previewVersion.storagePath || previewKind !== 'preview'
      || signedUrls[previewVersion.id]) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    let cancelled = false;
    void supabase.storage
      .from(previewVersion.bucket)
      // URL assinada curta (0018): prévia 15 min (era 1h); download 5 min.
      .createSignedUrl(previewVersion.storagePath, 15 * 60)
      .then(({ data: signed, error }) => {
        if (cancelled) return;
        if (error || !signed?.signedUrl) {
          toast(`Não abriu o modelo: ${error?.message ?? 'sem URL assinada'}`, 'erro');
          return;
        }
        setSignedUrls((prev) => ({ ...prev, [previewVersion.id]: signed.signedUrl }));
      });
    return () => { cancelled = true; };
  }, [mode, previewVersion, previewKind, signedUrls, toast]);

  const source: CadViewerSource = useMemo(() => {
    if (previewVersion.kind === 'demo') return { kind: 'demo' };
    const url = previewVersion.objectUrl ?? signedUrls[previewVersion.id];
    if (!url || previewKind !== 'preview') return { kind: 'demo' };
    return {
      kind: 'file',
      url,
      format: previewVersion.format,
      name: previewVersion.name,
      forcedSubsystem: previewVersion.subsystemSlug,
    };
  }, [previewVersion, previewKind, signedUrls]);

  const onSelect = useCallback((selection: CadPartSelection | null) => {
    setSelected(selection);
  }, []);
  const sceneSavedRef = useRef<string | null>(null);
  const onModelInfo = useCallback((info: CadModelInfo) => {
    setViewerError(null);
    setModelInfo(info);
    // Contagem da cena grava no registro (0093) para o CalangoGPT
    // responder o total sem abrir o arquivo. Só quem gerencia o
    // modelo grava, uma vez por versão e contagem, e falha declara
    // sem fingir que gravou. Sem isso, a leitura só tinha as peças
    // associadas e zero virava total falso.
    if (mode !== 'supabase' || !canManage
      || previewVersion.kind !== 'upload') return;
    const dims = info.dimensions;
    const already = previewVersion.partCount === info.partCount
      && previewVersion.partsNamed === info.identification.named
      && previewVersion.bboxLength === (dims?.length ?? null);
    const key = `${previewVersion.id}:${info.partCount}:`
      + `${dims?.length ?? 'sem-caixa'}`;
    if (already || sceneSavedRef.current === key) return;
    sceneSavedRef.current = key;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const versionId = previewVersion.id;
    void supabase
      .from('cad_models')
      .update({
        part_count: info.partCount,
        parts_named: info.identification.named,
        parts_generic: info.identification.generic,
        parts_unnamed: info.identification.unnamed,
        bbox_width: dims?.width ?? null,
        bbox_height: dims?.height ?? null,
        bbox_length: dims?.length ?? null,
        scene_counted_at: new Date().toISOString(),
      })
      .eq('id', versionId)
      .select('id')
      .then(({ data: rows, error }) => {
        const zeroError = error ? null : exactlyOneAffected(rows, 'salvar');
        if (error || zeroError) {
          toast(
            error && /part_count|parts_|bbox_|scene_counted/.test(error.message)
              ? 'Contagem da cena não gravou: rode a migration '
                + '0093_cad_contagem_cena.sql. A prévia segue certa.'
              : `Contagem da cena não gravou: ${error?.message ?? zeroError}`,
            'erro',
          );
          return;
        }
        setVersions((prev) => prev.map((v) => (v.id === versionId
          ? {
            ...v,
            partCount: info.partCount,
            partsNamed: info.identification.named,
            partsGeneric: info.identification.generic,
            partsUnnamed: info.identification.unnamed,
            bboxWidth: dims?.width ?? null,
            bboxHeight: dims?.height ?? null,
            bboxLength: dims?.length ?? null,
          }
          : v)));
      });
  }, [mode, canManage, previewVersion, toast]);
  const onViewerError = useCallback((message: string) => {
    setViewerError(message);
    setModelInfo(null);
    setSelected(null);
    toast(`Pré-visualização: ${message}`, 'erro');
  }, [toast]);

  const resetVisibility = useCallback(() => {
    setHidden([]);
    setIsolated(null);
  }, []);

  const previewVersionById = (id: string | null) => {
    setPreviewId(id);
    setModelInfo(null);
    setViewerError(null);
    resetVisibility();
    setSelected(null);
  };

  const uploaderName = (version: CadVersion): string => {
    if (version.kind === 'demo') return version.uploadedByName;
    return data.members.find((m) => m.id === version.uploadedById)?.full_name
      ?? version.uploadedByName;
  };

  const downloadVersion = async (version: CadVersion) => {
    if (version.kind === 'demo') {
      if (previewVersion.id !== version.id) {
        previewVersionById(version.id === currentVersion.id ? null : version.id);
        toast('Prévia demo: baixe de novo para gerar o STL [DEMO].');
        return;
      }
      const blob = viewerRef.current?.exportStl();
      if (!blob) { toast('O visualizador ainda está carregando o modelo.', 'erro'); return; }
      downloadBlob(blob, CAD_DEMO_STL_FILENAME);
      toast('STL [DEMO] gerado. Não é o CAD oficial.');
      return;
    }
    if (version.externalUrl) {
      // Arquivo completo mora no Drive; o Storage guarda a prévia otimizada.
      window.open(version.externalUrl, '_blank', 'noopener,noreferrer');
      toast('Abrindo o completo no Drive. Prévia aqui é otimizada.');
      return;
    }
    if (version.objectUrl) {
      downloadUrl(version.objectUrl, version.name);
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !version.storagePath) {
      toast('Arquivo indisponível nesta sessão.', 'erro');
      return;
    }
    const { data: signed, error } = await supabase.storage
      .from(version.bucket)
      .createSignedUrl(version.storagePath, 300, { download: version.name });
    if (error || !signed?.signedUrl) {
      toast(`Download indisponível: ${error?.message ?? 'sem URL assinada'}`, 'erro');
      return;
    }
    downloadUrl(signed.signedUrl, version.name);
  };

  const makeCurrent = async (version: CadVersion) => {
    if (!canManage) {
      toast('Sem permissão para trocar o modelo atual.', 'erro');
      return;
    }
    if (mode === 'demo') {
      setVersions((prev) => prev.map((v) => ({ ...v, isCurrent: v.id === version.id })));
      previewVersionById(null);
      toast(`Atual: “${version.name}” (sessão demo).`);
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    // RPC transacional da migration 0008: desmarca o anterior e marca este.
    const { error } = await supabase.rpc('set_current_cad_model', { p_id: version.id });
    if (error) {
      toast(`Não trocou o atual: ${error.message}`, 'erro');
      return;
    }
    previewVersionById(null);
    await loadVersions();
    toast(`Atual: “${version.name}”.`);
  };

  /** Corrige a unidade declarada de uma versão (engineering.manage).
   *  Sem a migration 0019, avisa e não finge que gravou. */
  const saveUnit = async (version: CadVersion, unit: CadUnit) => {
    if (!canManage || version.kind === 'demo') return;
    if (mode === 'demo') {
      setVersions((prev) => prev.map(
        (v) => (v.id === version.id ? { ...v, unit } : v),
      ));
      toast(`Unidade: ${cadUnitLabel(unit)} (sessão demo).`);
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { data: rows, error } = await supabase
      .from('cad_models')
      .update({ unit })
      .eq('id', version.id)
      .select('id');
    if (!error) {
      // RLS sem linha afetada não é sucesso: a unidade exibida só
      // muda com exatamente 1 linha confirmada.
      const zeroError = exactlyOneAffected(rows, 'salvar');
      if (zeroError) { toast(zeroError, 'erro'); return; }
    }
    if (error) {
      toast(
        /unit/.test(error.message)
          ? 'Unidade não gravou: rode a migration 0019_cad_unidade.sql. Segue desconhecida.'
          : `Não salvou a unidade: ${error.message}`,
        'erro',
      );
      return;
    }
    setVersions((prev) => prev.map(
      (v) => (v.id === version.id ? { ...v, unit } : v),
    ));
    toast(`Unidade: ${cadUnitLabel(unit)}.`);
  };

  const handleUpload = async (file: File) => {
    if (!canManage) {
      toast('Sem permissão para enviar modelo.', 'erro');
      return;
    }
    const format = cadFileFormat(file.name);
    const kind = cadFormatKind(format);
    if (kind === 'unsupported') {
      toast(
        `Formato .${format || '?'} não aceito. Envie ${CAD_ACCEPTED_FORMATS.map((f) => `.${f}`).join(', ')}.`,
        'erro',
      );
      return;
    }
    if (file.size === 0) { toast('O arquivo está vazio.', 'erro'); return; }
    if (file.size > CAD_MAX_UPLOAD_BYTES) {
      toast(`Arquivo maior que o limite de ${formatCadBytes(CAD_MAX_UPLOAD_BYTES)}.`, 'erro');
      return;
    }
    const externalUrl = uploadExternalUrl.trim();
    if (externalUrl && !isValidCadExternalUrl(externalUrl)) {
      toast('Link inválido: use https do Google Drive.', 'erro');
      return;
    }
    const subsystemSlug = (uploadSubsystem || null) as CadSubsystemSlug | null;
    setUploading(true);
    try {
      // GLB/GLTF: simplifica/otimiza no navegador antes de subir (o Storage
      // Free recusa >50 MB; a prévia é a versão leve, o completo fica no
      // Drive). STL/OBJ e só-download seguem como estão.
      let uploadFile: Blob = file;
      let uploadFormat = format;
      let originalSizeBytes: number | null = null;
      let sceneCounts: {
        total: number; named: number; generic: number; unnamed: number;
      } | null = null;
      if (format === 'glb' || format === 'gltf') {
        setUploadStage('Otimizando modelo…');
        const { optimizeCadGlb } = await import('@/lib/cad-optimize');
        const optimized = await optimizeCadGlb(file, setUploadStage);
        uploadFile = optimized.blob;
        uploadFormat = 'glb';
        originalSizeBytes = optimized.originalBytes;
        toast(
          `Prévia otimizada: ${formatCadBytes(optimized.originalBytes)}`
          + ` → ${formatCadBytes(optimized.optimizedBytes)}`
          + (optimized.passes === 2 ? ' (simplificação agressiva)' : '')
          + '. Completo segue no Drive/CAD.',
        );
        const report = optimized.identification;
        sceneCounts = report.optimized;
        toast(
          `Identificação: ${report.optimized.named} nomeadas, `
          + `${report.optimized.generic} com nome genérico e `
          + `${report.optimized.unnamed} sem nome, de ${report.optimized.total} peças.`
          + (report.reduced
            ? ' A otimização reduziu a identificação em relação ao original: '
              + 'confira a prévia antes de usar como referência.'
            : ''),
          report.reduced ? 'erro' : undefined,
        );
      }
      setUploadStage('Enviando…');
      if (mode === 'demo') {
        const objectUrl = URL.createObjectURL(uploadFile);
        objectUrlsRef.current.push(objectUrl);
        const version: CadVersion = {
          id: `sessao-${Date.now().toString(36)}`,
          kind: 'upload',
          name: file.name,
          format: uploadFormat,
          sizeBytes: uploadFile.size,
          createdAt: new Date().toISOString(),
          uploadedById: currentUser?.id ?? null,
          uploadedByName: currentUser?.full_name ?? '–',
          subsystemSlug,
          prototypeId: uploadPrototype || null,
          storagePath: null,
          bucket: 'documentos',
          objectUrl,
          isCurrent: true,
          externalUrl: externalUrl || null,
          originalSizeBytes,
          unit: uploadUnit,
          partCount: sceneCounts?.total ?? null,
          partsNamed: sceneCounts?.named ?? null,
          partsGeneric: sceneCounts?.generic ?? null,
          partsUnnamed: sceneCounts?.unnamed ?? null,
          bboxWidth: null,
          bboxHeight: null,
          bboxLength: null,
        };
        setVersions((prev) => [
          version,
          ...prev.map((v) => ({ ...v, isCurrent: false })),
        ]);
        previewVersionById(null);
        toast(
          kind === 'preview'
            ? 'Modelo enviado. Demo: só nesta sessão.'
            : 'Guardado nesta sessão, sem prévia neste formato. Exporte GLB/STL/OBJ para ver.',
        );
        return;
      }

      const supabase = getSupabaseBrowserClient();
      if (!supabase || !currentUser) throw new Error('Sessão Supabase indisponível.');
      const safeName = file.name
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-zA-Z0-9._-]+/g, '-');
      const storageName = uploadFormat !== format
        ? safeName.replace(/\.[^.]+$/, `.${uploadFormat}`)
        : safeName;
      const storagePath = `modelo-cad/${crypto.randomUUID()}-${storageName}`;
      const { error: uploadError } = await supabase.storage
        .from('documentos')
        .upload(storagePath, uploadFile, {
          contentType: uploadFormat === 'glb'
            ? 'model/gltf-binary'
            : file.type || 'application/octet-stream',
          upsert: false,
        });
      if (uploadError) throw new Error(uploadError.message);
      const subsystemId = subsystemSlug
        ? data.subsystems.find((s) => s.slug === subsystemSlug)?.id ?? null
        : null;
      const baseRow = {
        name: file.name.replace(/\.[^.]+$/, ''),
        original_filename: file.name,
        format: uploadFormat,
        size_bytes: uploadFile.size,
        storage_path: storagePath,
        bucket: 'documentos',
        subsystem_id: subsystemId,
        prototype_id: uploadPrototype || null,
        uploaded_by: currentUser.id,
        is_current: false,
      };
      // Degradação por migration pendente (0017: Drive/tamanho original;
      // 0019: unidade): tenta completo e retira só o campo que o banco
      // ainda não tem, avisando o que não gravou — nunca quebra o envio.
      const extras: Record<string, unknown> = {
        external_url: externalUrl || null,
        original_size_bytes: originalSizeBytes,
        unit: uploadUnit,
        // Contagem da cena da prévia otimizada (0093). STL, OBJ e
        // só-download nascem sem contagem e gravam ao abrir a prévia.
        ...(sceneCounts ? {
          part_count: sceneCounts.total,
          parts_named: sceneCounts.named,
          parts_generic: sceneCounts.generic,
          parts_unnamed: sceneCounts.unnamed,
          scene_counted_at: new Date().toISOString(),
        } : {}),
      };
      const dropped: string[] = [];
      let inserted: unknown = null;
      let insertError: { message: string } | null = null;
      for (;;) {
        const attempt = await supabase
          .from('cad_models')
          .insert({ ...baseRow, ...extras })
          .select()
          .single();
        inserted = attempt.data;
        insertError = attempt.error;
        if (!insertError) break;
        const missing = Object.keys(extras).find(
          (field) => insertError && insertError.message.includes(field),
        );
        if (!missing) break;
        delete extras[missing];
        dropped.push(missing);
      }
      if (!insertError && dropped.length > 0) {
        const migrations = [
          ...(dropped.includes('unit') ? ['0019_cad_unidade.sql (unidade)'] : []),
          ...(dropped.some((f) => ['part_count', 'parts_named',
            'parts_generic', 'parts_unnamed', 'scene_counted_at'].includes(f))
            ? ['0093_cad_contagem_cena.sql (contagem da cena)'] : []),
          ...(dropped.some((f) => !['unit', 'part_count', 'parts_named',
            'parts_generic', 'parts_unnamed', 'scene_counted_at'].includes(f))
            ? ['0017_cad_link_drive.sql (link do Drive/tamanho original)'] : []),
        ];
        toast(
          'Versão registrada, mas nem tudo gravou: rode '
          + `${migrations.join(' e ')}. `
          + (dropped.includes('unit') ? 'Unidade segue desconhecida. ' : '')
          + 'Modelo enviado.',
          'erro',
        );
      }
      if (insertError || !inserted) {
        await supabase.storage.from('documentos').remove([storagePath]);
        throw new Error(insertError?.message ?? 'Falha ao registrar a versão.');
      }
      const { error: rpcError } = await supabase.rpc('set_current_cad_model', {
        p_id: (inserted as { id: string }).id,
      });
      if (rpcError) {
        toast(
          `Enviado, mas não virou atual: ${rpcError.message}. Use “Tornar atual” em Versões.`, 
          'erro',
        );
      } else {
        toast(
          kind === 'preview'
            ? 'Modelo atual atualizado.'
            : 'Atual para download, sem prévia neste formato. Exporte GLB/STL/OBJ para ver.',
        );
      }
      previewVersionById(null);
      await loadVersions();
    } catch (error) {
      toast(
        `Upload não concluído: ${error instanceof Error ? error.message : 'erro desconhecido'}`,
        'erro',
      );
    } finally {
      setUploading(false);
      setUploadStage(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  if (!canView) {
    return (
      <div>
        <PageHeader title={tabHeader('engenharia', 'modelo-cad').title} />
        <RestrictedNotice what="ver o modelo CAD do projeto" />
      </div>
    );
  }

  const grouped = modelInfo?.grouped ?? true;
  const counts = modelInfo?.counts ?? {};
  const dims = modelInfo?.dimensions ?? null;
  const viewDims = view !== '3d' && dims ? cadViewDimensions(view, dims) : null;
  // Leituras diferenciadas: original (unidade declarada do arquivo) ×
  // convertida (mm/cm/m). Desconhecida não converte nem finge medida.
  const readings = dims ? cadDimensionReadings(dims, previewVersion.unit) : null;
  const showingDemoScene = source.kind === 'demo';

  return (
    <div>
      <PageHeader
        {...tabHeader('engenharia', 'modelo-cad')}
        actions={(
          <button type="button" className={btnPrimary}
            onClick={() => void downloadVersion(currentVersion)}>
            <Download size={16} />
            Baixar modelo atual
            {currentVersion.kind === 'demo' ? ' [DEMO] (STL)' : ` (.${currentVersion.format})`}
          </button>
        )}
      />

      {/* Indicadores derivados da cena/versões reais (padrão do dashboard).
          Dimensão só vira medida física com unidade declarada; desconhecida
          aparece como coordenada do arquivo, sem conversão fingida. */}
      <IndicatorStrip
        label="Modelo em prévia"
        items={[
          {
            label: 'Versão atual',
            value: currentVersion.kind === 'demo'
              ? '[DEMO]' : `.${currentVersion.format.toUpperCase()}`,
            hint: currentVersion.name,
            tone: currentVersion.kind === 'demo' ? 'yellow' : 'green',
          },
          {
            label: 'Peças na cena',
            value: modelInfo ? modelInfo.partCount : '–',
            hint: !modelInfo
              ? (viewerError ? 'prévia indisponível' : 'carregando')
              : modelInfo.identification.withoutName > 0
                ? `${modelInfo.identification.withoutName} sem nome no arquivo`
                  + (modelInfo.withoutSubsystemCount > 0
                    ? `, ${modelInfo.withoutSubsystemCount} sem subsistema` : '')
                : grouped
                  ? `${Object.values(counts).filter((c) => c > 0).length} ${Object.values(counts).filter((c) => c > 0).length === 1 ? 'grupo' : 'grupos'} com peças`
                  : 'sem agrupamento por subsistema',
            tone: modelInfo && modelInfo.identification.withoutName > 0
              ? 'yellow' : 'neutral',
          },
          {
            label: 'Comprimento',
            value: readings
              ? (readings.unitUnknown
                // Coordenada do arquivo formatada como toda cota:
                // numero cru com quinze casas nao e medida.
                ? formatCadDimension(readings.original.length)
                : formatCadMeasure(readings.original.length, readings.original.unit))
              : '–',
            hint: readings
              ? (readings.unitUnknown
                ? 'unidade desconhecida'
                : `Largura ${formatCadMeasure(readings.original.width, readings.original.unit)} × Altura ${formatCadMeasure(readings.original.height, readings.original.unit)}`)
              : (viewerError ? 'prévia indisponível' : 'carregando'),
            tone: readings?.unitUnknown ? 'yellow' : 'neutral',
          },
          {
            label: 'Unidade',
            value: cadUnitLabel(previewVersion.unit),
            hint: previewVersion.unit === 'desconhecida'
              ? 'sem medida física confiável'
              : undefined,
            tone: previewVersion.unit === 'desconhecida' ? 'yellow' : 'neutral',
          },
          {
            label: 'Versões na lista',
            value: versions.length,
            hint: currentVersion.kind === 'demo'
              ? 'nenhuma real ainda'
              : `${versions.filter((v) => v.kind === 'upload').length} ${versions.filter((v) => v.kind === 'upload').length === 1 ? 'envio' : 'envios'}`, 
          },
        ]}
      />

      {versionsError && (
        <div className="mb-4 flex gap-2 rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <p>{versionsError}</p>
        </div>
      )}

      {currentVersion.kind === 'demo' && (
        <div className="mb-4 flex gap-2 rounded-xl border border-amber-500/70 bg-amber-50 dark:bg-amber-950 p-4 text-sm text-neutral-800 dark:text-neutral-100">
          <Info size={18} className="mt-0.5 shrink-0 text-yellow-800 dark:text-calango" />
          <p>
            Sem modelo real ainda. Cena e download são <strong>[DEMO]</strong>, não o
            carro oficial.{canManage ? ' Envie em “Enviar novo modelo”.' : ''}
          </p>
        </div>
      )}

      {previewingPrevious && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-neutral-300 p-4 text-sm dark:border-carbon-700">
          <History size={18} className="shrink-0" />
          <p className="min-w-0 flex-1">
            Prévia de <strong>{previewVersion.name}</strong>. Atual: <strong>{currentVersion.name}</strong>.
          </p>
          <button type="button" className={btnGhost} onClick={() => previewVersionById(null)}>
            Voltar ao atual
          </button>
        </div>
      )}

      {previewKind === 'storage-only' && (
        <div className="mb-4 flex gap-2 rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <p>
            <strong>{previewVersion.name}</strong> (.{previewVersion.format}): só
            download, <strong>STEP/STP sem prévia</strong> no navegador. Exporte GLB,
            STL ou OBJ para ver. Cena: {showingDemoScene ? '[DEMO]' : 'última prévia'}.
          </p>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <SectionBlock
          title="Prévia"
          action={showingDemoScene ? <Pill tone="yellow">[DEMO]</Pill> : undefined}
        >
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">Vista</span>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Vista">
              {VIEW_LABELS.map(({ view: option, label }) => (
                <button key={option} type="button"
                  aria-pressed={view === option}
                  className={chipCls(view === option)}
                  onClick={() => setView(option)}>
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">Modo</span>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Normal ou explodida">
              <button type="button" aria-pressed={explode === 0}
                className={chipCls(explode === 0)}
                onClick={() => setExplode(0)}>
                Normal
              </button>
              <button type="button" aria-pressed={explode === 100}
                className={chipCls(explode === 100)}
                disabled={!grouped}
                onClick={() => setExplode(100)}>
                Explodida
              </button>
            </div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">Renderização</span>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Modo visual do modelo">
              {CAD_VISUAL_MODES.map(({ mode: option, label }) => (
                <button key={option} type="button"
                  aria-pressed={visualMode === option}
                  className={chipCls(visualMode === option)}
                  onClick={() => setVisualMode(option)}>
                  {label}
                </button>
              ))}
            </div>
            <button type="button" className={btnGhost}
              onClick={() => viewerRef.current?.resetView()}>
              <RotateCcw size={15} /> Recentralizar
            </button>
            <label className="flex items-center gap-1.5 text-sm">
              <span className="font-semibold">Qualidade</span>
              <select className={inputCls} value={quality}
                aria-label="Perfil de qualidade do visualizador"
                onChange={(event) => changeQuality(event.target.value as CadQualityProfile)}>
                {CAD_QUALITY_PROFILES.map(({ profile, label }) => (
                  <option key={profile} value={profile}>{label}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="mb-3 flex flex-wrap items-center gap-3 text-sm">
            <span className="font-semibold">Explosão</span>
            <input
              type="range" min={0} max={100} step={1} value={explode}
              disabled={!grouped}
              onChange={(event) => setExplode(Number(event.target.value))}
              className="min-w-[160px] flex-1 accent-[#FFCC00]"
              aria-label="Explosão do modelo em porcentagem"
            />
            <span className="w-12 text-right font-bold">{explode}%</span>
          </label>
          {!grouped && (
            <p className="mb-3 text-sm text-neutral-600 dark:text-neutral-400">
              Sem subsistema reconhecível nos nomes: modelo completo, sem explosão.
              Nomeie peças com o subsistema (ex.: “Estrutura – gaiola”) e reexporte.
            </p>
          )}

          <CadViewer
            ref={viewerRef}
            source={source}
            view={view}
            quality={quality}
            explode={explode}
            hidden={hidden}
            isolated={isolated}
            visualMode={visualMode}
            selectedComponentId={selected?.componentId ?? null}
            onSelect={onSelect}
            onModelInfo={onModelInfo}
            onError={onViewerError}
          />

          <div className="mt-3 space-y-1.5 text-sm text-neutral-600 dark:text-neutral-300">
            {dims && readings && (
              <>
                <p title="Caixa envolvente do modelo montado, na unidade declarada.">
                  <strong>Medidas</strong> (largura × altura × comprimento):{' '}
                  <strong>
                    {formatCadMeasure(readings.original.width, readings.original.unit)}
                    {' × '}{formatCadMeasure(readings.original.height, readings.original.unit)}
                    {' × '}{formatCadMeasure(readings.original.length, readings.original.unit)}
                  </strong>
                  {viewDims && (
                    <>
                      {' '}· nesta vista: {viewDims.horizontalLabel}{' '}
                      {formatCadMeasure(viewDims.horizontal, readings.original.unit)}
                      {' × '}{viewDims.verticalLabel}{' '}
                      {formatCadMeasure(viewDims.vertical, readings.original.unit)}
                    </>
                  )}
                </p>
                {readings.converted && readings.converted.unit !== readings.original.unit && (
                  <p>
                    Convertida:{' '}
                    <strong>
                      {formatCadMeasure(readings.converted.width, readings.converted.unit)}
                      {' × '}{formatCadMeasure(readings.converted.height, readings.converted.unit)}
                      {' × '}{formatCadMeasure(readings.converted.length, readings.converted.unit)}
                    </strong>{' '}
                    <span title="Conversão da unidade declarada; escala do arquivo não muda.">(só leitura)</span>
                  </p>
                )}
                {readings.unitUnknown && (
                  <p className="flex gap-1.5 text-amber-700 dark:text-amber-300">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                    <span>
                      <strong>Unidade desconhecida:</strong> coordenadas do
                      arquivo, não medida física confiável.
                    </span>
                  </p>
                )}
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Medição aproximada. Não é certificação técnica.
                </p>
              </>
            )}
            <p>
              <span className="text-neutral-600 dark:text-neutral-400" tabIndex={0}
                title={view === '3d'
                  ? 'Arraste para girar, role/aperte para zoom, botão direito ou dois dedos para mover. Clique numa peça para identificar e medir (aprox.).'
                  : 'Vista ortográfica: role/aperte para zoom e arraste para mover. Clique numa peça para identificar e medir (aprox.).'}>
                <Info size={14} className="inline" aria-label="Como navegar na prévia" /> Navegação
              </span>
            </p>
          </div>

          {selected && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2 text-sm">
              <span className="inline-block h-3 w-3 rounded-sm"
                style={{ backgroundColor: groupColor(selected.groupKey) }} />
              <strong className="min-w-0 break-words" title={selected.name}>
                {selected.name.replace(/\s*\[DEMO\]\s*$/, '')}
              </strong>
              {selected.name.includes('[DEMO]') && <Pill tone="yellow">[DEMO]</Pill>}
              {selected.identity.unnamed && <Pill tone="yellow">sem nome</Pill>}
              <span className="text-neutral-600 dark:text-neutral-400">
                {groupLabel(selected.groupKey)}
                {selected.assemblyPath.length > 0
                  ? ` › ${selected.assemblyPath.join(' › ')}` : ''}
              </span>
              {selected.identity.genericName && (
                <span className="text-neutral-600 dark:text-neutral-400">
                  texto no arquivo: {selected.identity.genericName}
                </span>
              )}
              {selected.identity.materialHint && (
                <span className="text-neutral-600 dark:text-neutral-400">
                  pista do material: {selected.identity.materialHint}
                </span>
              )}
              {selected.instanceCount != null && (
                <span className="text-neutral-600 dark:text-neutral-400">
                  {selected.instanceCount} instâncias
                  {selected.instanceIndex != null
                    ? `, clicada a ${selected.instanceIndex}` : ''}
                </span>
              )}
              {selected.dimensions && (
                <span>
                  Medida aprox.:{' '}
                  <strong>
                    {formatCadMeasure(selected.dimensions.width, previewVersion.unit)}
                    {' × '}{formatCadMeasure(selected.dimensions.height, previewVersion.unit)}
                    {' × '}{formatCadMeasure(selected.dimensions.length, previewVersion.unit)}
                  </strong>
                </span>
              )}
              
            </div>
          )}
        </SectionBlock>

        <div className="min-w-0 space-y-4">
          <SectionBlock title="Subsistemas">
            <ul className="space-y-2">
              {CAD_SUBSYSTEMS.map((subsystem) => {
                const count = counts[subsystem.slug] ?? 0;
                const isHidden = hidden.includes(subsystem.slug);
                const isIsolated = isolated === subsystem.slug;
                return (
                  <li key={subsystem.slug}
                    className="flex items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                    <SubsystemIcon slug={subsystem.slug} size={40} color={subsystem.color} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{subsystem.name}</span>
                      <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                        {!modelInfo
                          ? (viewerError ? 'prévia indisponível' : 'aguardando análise')
                          : count > 0
                          ? `${count} peça${count > 1 ? 's' : ''}`
                          : subsystem.slug === 'gestao'
                            ? 'sem peça física (declarado)'
                            : 'sem peça neste modelo'}
                      </span>
                    </span>
                    <button type="button" className={btnGhost}
                      disabled={count === 0 || isIsolated}
                      aria-pressed={isHidden}
                      aria-label={`${isHidden ? 'Mostrar' : 'Ocultar'} ${subsystem.name}`}
                      title={isHidden ? 'Mostrar' : 'Ocultar'}
                      onClick={() => setHidden((prev) => (isHidden
                        ? prev.filter((key) => key !== subsystem.slug)
                        : [...prev, subsystem.slug]))}>
                      {isHidden ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                    <button type="button"
                      className={chipCls(isIsolated)}
                      disabled={count === 0}
                      aria-pressed={isIsolated}
                      aria-label={`Isolar ${subsystem.name}`}
                      title="Isolar"
                      onClick={() => setIsolated(isIsolated ? null : subsystem.slug)}>
                      <Crosshair size={15} />
                    </button>
                  </li>
                );
              })}
              {(counts[CAD_UNGROUPED] ?? 0) > 0 && (
                <li className="flex items-center gap-2 rounded-lg border border-dashed border-neutral-300 px-3 py-2 dark:border-carbon-600">
                  <span className="h-3.5 w-3.5 shrink-0 rounded-sm"
                    style={{ backgroundColor: CAD_UNGROUPED_COLOR }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      Sem subsistema reconhecido
                    </span>
                    <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                      {counts[CAD_UNGROUPED]} peça{(counts[CAD_UNGROUPED] ?? 0) > 1 ? 's' : ''} fora dos grupos
                    </span>
                  </span>
                  <button type="button" className={btnGhost}
                    aria-pressed={hidden.includes(CAD_UNGROUPED)}
                    aria-label="Mostrar ou ocultar peças sem subsistema"
                    onClick={() => setHidden((prev) => (prev.includes(CAD_UNGROUPED)
                      ? prev.filter((key) => key !== CAD_UNGROUPED)
                      : [...prev, CAD_UNGROUPED]))}>
                    {hidden.includes(CAD_UNGROUPED) ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </li>
              )}
            </ul>
            {(isolated || hidden.length > 0) && (
              <button type="button" className={`${btnGhost} mt-3 w-full justify-center`}
                onClick={resetVisibility}>
                Voltar ao modelo completo
              </button>
            )}
          </SectionBlock>

          <SectionBlock title="Modelo atual">
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-neutral-600 dark:text-neutral-400">Arquivo</dt>
                <dd className="min-w-0 break-words text-right font-semibold">
                  {currentVersion.name}
                  {currentVersion.kind === 'demo' && ' [DEMO]'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-neutral-600 dark:text-neutral-400">Formato</dt>
                <dd className="font-semibold uppercase">{currentVersion.format}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-neutral-600 dark:text-neutral-400">Tamanho</dt>
                <dd>{currentVersion.sizeBytes != null
                  ? formatCadBytes(currentVersion.sizeBytes)
                    + (currentVersion.originalSizeBytes
                      && currentVersion.originalSizeBytes !== currentVersion.sizeBytes
                      ? ` (prévia otimizada de ${formatCadBytes(currentVersion.originalSizeBytes)})`
                      : '')
                  : 'gerado na hora'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-neutral-600 dark:text-neutral-400">Enviado em</dt>
                <dd>{currentVersion.createdAt ? fmtDateTime(currentVersion.createdAt) : '–'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-neutral-600 dark:text-neutral-400">Enviado por</dt>
                <dd className="text-right">{uploaderName(currentVersion)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-neutral-600 dark:text-neutral-400">Unidade</dt>
                <dd>
                  {canManage && currentVersion.kind === 'upload' ? (
                    <select className={inputCls} value={currentVersion.unit}
                      aria-label="Unidade do modelo atual"
                      onChange={(event) => void saveUnit(
                        currentVersion, event.target.value as CadUnit,
                      )}>
                      {CAD_UNITS.map(({ unit, label }) => (
                        <option key={unit} value={unit}>{label}</option>
                      ))}
                    </select>
                  ) : (
                    <span className={currentVersion.unit === 'desconhecida'
                      ? 'font-semibold text-amber-700 dark:text-amber-400' : ''}>
                      {cadUnitLabel(currentVersion.unit)}
                    </span>
                  )}
                </dd>
              </div>
              {currentVersion.subsystemSlug && (
                <div className="flex justify-between gap-3">
                  <dt className="text-neutral-600 dark:text-neutral-400">Subsistema</dt>
                  <dd>{CAD_SUBSYSTEM_BY_SLUG[currentVersion.subsystemSlug].name}</dd>
                </div>
              )}
              {currentVersion.prototypeId && (
                <div className="flex justify-between gap-3">
                  <dt className="text-neutral-600 dark:text-neutral-400">Protótipo</dt>
                  <dd className="text-right">
                    {data.prototypes.find((p) => p.id === currentVersion.prototypeId)?.name ?? '–'}
                  </dd>
                </div>
              )}
            </dl>
            {mode === 'demo' && currentVersion.kind === 'upload' && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                Demo: só nesta sessão.
              </p>
            )}
          </SectionBlock>
        </div>
      </div>

      <div className="mt-4">
        <CadTreePanel
          components={modelInfo?.components ?? null}
          selected={selected}
          onSelect={onSelect}
          unit={previewVersion.unit}
          modelVersionId={previewVersion.id}
          modelKind={previewVersion.kind}
          mode={mode}
          canManage={canManage}
          currentUserId={currentUser?.id ?? null}
          data={data}
          toast={toast}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <SectionBlock
          title="Enviar novo modelo"
        >
          <p className="mb-3 text-sm text-neutral-600 dark:text-neutral-400">
            GLB é o preferido. STEP/STP fica sem prévia. Limite:{' '}
            {formatCadBytes(CAD_MAX_UPLOAD_BYTES)} por arquivo. Sem certeza da
            unidade, deixe Desconhecida.
          </p>
          {canManage ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Escopo">
                  <select className={inputCls} value={uploadSubsystem}
                    onChange={(event) => setUploadSubsystem(event.target.value)}>
                    <option value="">Modelo completo</option>
                    {CAD_SUBSYSTEMS.map((subsystem) => (
                      <option key={subsystem.slug} value={subsystem.slug}>
                        Só {subsystem.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Protótipo">
                  <select className={inputCls} value={uploadPrototype}
                    onChange={(event) => setUploadPrototype(event.target.value)}>
                    <option value="">Não vincular</option>
                    {data.prototypes.map((prototype) => (
                      <option key={prototype.id} value={prototype.id}>
                        {prototype.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Unidade">
                <select className={inputCls} value={uploadUnit}
                  onChange={(event) => setUploadUnit(event.target.value as CadUnit)}>
                  {CAD_UNITS.map(({ unit, label }) => (
                    <option key={unit} value={unit}>{label}</option>
                  ))}
                </select>
              </Field>
              <Field label="Link do Drive (opcional)">
                <input className={inputCls} type="url" inputMode="url"
                  placeholder="https://drive.google.com/…"
                  value={uploadExternalUrl}
                  onChange={(event) => setUploadExternalUrl(event.target.value)} />
              </Field>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                accept={CAD_ACCEPTED_FORMATS.map((f) => `.${f}`).join(',')}
                aria-label="Arquivo do modelo CAD"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleUpload(file);
                }}
              />
              <button type="button" className={btnPrimary} disabled={uploading}
                onClick={() => fileInputRef.current?.click()}>
                <Upload size={16} />
                {uploading ? (uploadStage ?? 'Enviando…') : 'Enviar e tornar atual'}
              </button>
            </div>
          ) : (
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Enviar ou trocar o atual exige <strong>gerenciar engenharia</strong>.
            </p>
          )}
          <details className="mt-4">
            <summary className="min-h-10 cursor-pointer text-sm font-bold">
              Como exportar e enviar
            </summary>
            <div className="mt-2 space-y-2 text-sm text-neutral-600 dark:text-neutral-300">
              <p>
                Unidade: declare a da exportação para ler em mm/cm/m. STL/OBJ não
                declaram; GLB segue metros, confira. Sem certeza, deixe
                Desconhecida: a tela avisa em vez de fingir medida, e dá para
                corrigir depois sem reenviar.
              </p>
              <p>
                GLB/GLTF é otimizado no navegador (meta abaixo de 45 MB, teto de
                50 MB): prévia leve aqui, completo no Drive pelo link, e o
                download baixa dele. STL/OBJ têm prévia imediata.
                {mode === 'demo'
                  ? ' Demo: upload só nesta sessão.'
                  : ' Arquivo em armazenamento privado; download por URL assinada.'}
              </p>
              <ol className="list-decimal space-y-1.5 pl-5">
                <li><strong>GLB</strong> preferido: arquivo único, preserva nomes de peças/grupos. GLTF com externos pode não abrir.</li>
                <li>Nomeie peças/grupos com o subsistema: “Estrutura – gaiola”, “Powertrain – motor”, “Freios – pinça”. Sem nome reconhecível, entra completo.</li>
                <li>Nomeie corpo e conjunto no CAD antes de exportar e preserve a hierarquia da montagem. Nome genérico de corpo, tipo Body1 ou Solid1, aparece declarado como peça sem nome, com contagem na árvore. Reenviar depois de nomear muda a chave da peça: associação antiga fica na versão anterior.</li>
                <li><strong>STL</strong>: malha única, separa só pelo nome do arquivo. <strong>OBJ</strong>: separa com grupos exportados.</li>
                <li><strong>STEP/STP</strong>: arquivo de engenharia para arquivar/baixar; prévia pede GLB/STL/OBJ ao lado.</li>
              </ol>
            </div>
          </details>
        </SectionBlock>

        <SectionBlock
          title="Versões"
        >
          {versions.length === 0 ? (
            <CompactEmpty
              title="Nenhuma versão ainda."
              hint="A primeira versão real vira o modelo atual."
            />
          ) : (
            <ul className="space-y-2">
              {versions.map((version) => {
                const kind = version.kind === 'demo'
                  ? 'preview'
                  : cadFormatKind(version.format);
                return (
                  <li key={version.id}
                    className="rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="min-w-0 flex-1 break-words text-sm">
                        {version.name}
                      </strong>
                      {version.isCurrent && <Pill tone="green">atual</Pill>}
                      {version.kind === 'demo' && <Pill tone="yellow">[DEMO]</Pill>}
                      {kind === 'storage-only' && <Pill>sem prévia</Pill>}
                    </div>
                    <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                      {version.format.toUpperCase()}
                      {version.sizeBytes != null && ` · ${formatCadBytes(version.sizeBytes)}`}
                      {version.createdAt && ` · ${fmtDateTime(version.createdAt)}`}
                      {` · ${uploaderName(version)}`}
                      {version.subsystemSlug
                        && ` · só ${CAD_SUBSYSTEM_BY_SLUG[version.subsystemSlug].name}`}
                      {version.originalSizeBytes
                        && version.sizeBytes != null
                        && version.originalSizeBytes !== version.sizeBytes
                        && ` · otimizado de ${formatCadBytes(version.originalSizeBytes)}`}
                      {version.externalUrl && ' · completo no Drive'}
                      {` · unidade: ${cadUnitLabel(version.unit)}`}
                    </p>
                    {canManage && version.kind === 'upload' && (
                      <label className="mt-2 flex items-center gap-2 text-xs">
                        <span className="font-semibold">Unidade</span>
                        <select className={inputCls} value={version.unit}
                          aria-label={`Unidade declarada de ${version.name}`}
                          onChange={(event) => void saveUnit(
                            version, event.target.value as CadUnit,
                          )}>
                          {CAD_UNITS.map(({ unit, label }) => (
                            <option key={unit} value={unit}>{label}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className={btnGhost}
                        onClick={() => void downloadVersion(version)}>
                        <Download size={14} /> Baixar
                      </button>
                      {kind === 'preview' && previewVersion.id !== version.id && (
                        <button type="button" className={btnGhost}
                          onClick={() => previewVersionById(
                            version.id === currentVersion.id ? null : version.id,
                          )}>
                          <Eye size={14} /> Prévia
                        </button>
                      )}
                      {!version.isCurrent && canManage && (
                        <button type="button" className={btnGhost}
                          onClick={() => void makeCurrent(version)}>
                          Tornar atual
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-3 text-xs text-neutral-600 dark:text-neutral-400">
            Trocar o atual exige gerenciar engenharia
            {mode === 'supabase' ? '; nunca ficam dois atuais.' : ' (demo: só nesta sessão).'}
          </p>
        </SectionBlock>
      </div>
    </div>
  );
}
