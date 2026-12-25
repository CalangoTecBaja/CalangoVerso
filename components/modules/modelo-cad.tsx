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
import {
  CAD_VISUAL_MODES, type CadVisualMode,
} from '@/lib/cad-tree';
import {
  CAD_ACCEPTED_FORMATS, CAD_DEMO_LABEL, CAD_DEMO_STL_FILENAME,
  CAD_MAX_UPLOAD_BYTES, CAD_QUALITY_PROFILES, CAD_SUBSYSTEMS,
  CAD_SUBSYSTEM_BY_SLUG, CAD_UNGROUPED, CAD_UNGROUPED_COLOR,
  CAD_UNGROUPED_LABEL, CAD_UNITS, cadDimensionReadings, cadFileFormat,
  cadFormatKind, cadUnitLabel, cadViewDimensions, formatCadBytes,
  formatCadMeasure, isCadQualityProfile, isValidCadExternalUrl,
  normalizeCadUnit,
  type CadGroupKey, type CadQualityProfile, type CadSubsystemSlug,
  type CadUnit, type CadView,
} from '@/lib/cad';
import { fmtDateTime } from '@/lib/format';
import { can } from '@/lib/permissions';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useHub } from '@/lib/store';
import {
  btnGhost, btnPrimary, Field, inputCls, PageHeader, RestrictedNotice,
} from '../ui';
import { CompactEmpty, IndicatorStrip, Pill, SectionBlock } from './shared';

const CadViewer = dynamic(() => import('@/components/cad/cad-viewer'), {
  ssr: false,
  loading: () => (
    <div className="flex h-[400px] items-center justify-center rounded-xl border dark border-carbon-700 bg-carbon-950 text-sm text-neutral-300 sm:h-[520px]">
      Carregando visualizador 3D…
    </div>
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
}

const DEMO_VERSION: CadVersion = {
  id: 'demo-procedural',
  kind: 'demo',
  name: CAD_DEMO_LABEL,
  format: 'stl (gerado da cena)',
  sizeBytes: null,
  createdAt: null,
  uploadedById: null,
  uploadedByName: '— (gerado no navegador)',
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

function downloadUrl(url: string, filename: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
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
        `Não foi possível ler as versões do modelo CAD (${error.message}). `
        + 'Se a migration 0008_modelo_cad.sql ainda não rodou neste projeto '
        + 'Supabase, rode-a depois da 0007 (ordem no README). Enquanto isso, '
        + 'a pré-visualização abaixo é o modelo demo [DEMO].',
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
        uploadedByName: '—',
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
          toast(`Não foi possível abrir o modelo: ${error?.message ?? 'sem URL assinada'}`, 'erro');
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
  const onModelInfo = useCallback((info: CadModelInfo) => setModelInfo(info), []);
  const onViewerError = useCallback((message: string) => {
    toast(`Pré-visualização: ${message}`, 'erro');
  }, [toast]);

  const resetVisibility = useCallback(() => {
    setHidden([]);
    setIsolated(null);
  }, []);

  const previewVersionById = (id: string | null) => {
    setPreviewId(id);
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
        toast('Pré-visualizando o modelo demo: clique em baixar de novo para gerar o STL [DEMO].');
        return;
      }
      const blob = viewerRef.current?.exportStl();
      if (!blob) { toast('O visualizador ainda está carregando o modelo.', 'erro'); return; }
      const url = URL.createObjectURL(blob);
      downloadUrl(url, CAD_DEMO_STL_FILENAME);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('STL do modelo demo [DEMO] gerado da cena. Não é o CAD oficial.');
      return;
    }
    if (version.externalUrl) {
      // Arquivo completo mora no Drive; o Storage guarda a prévia otimizada.
      window.open(version.externalUrl, '_blank', 'noopener,noreferrer');
      toast('Abrindo o arquivo completo no Google Drive (a prévia do site é a versão otimizada).');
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
      toast(`Não foi possível gerar o download: ${error?.message ?? 'sem URL assinada'}`, 'erro');
      return;
    }
    downloadUrl(signed.signedUrl, version.name);
  };

  const makeCurrent = async (version: CadVersion) => {
    if (!canManage) {
      toast('Trocar o modelo atual exige a permissão de gerenciar engenharia.', 'erro');
      return;
    }
    if (mode === 'demo') {
      setVersions((prev) => prev.map((v) => ({ ...v, isCurrent: v.id === version.id })));
      previewVersionById(null);
      toast(`Modelo atual agora é “${version.name}” (só nesta sessão demo).`);
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    // RPC transacional da migration 0008: desmarca o anterior e marca este.
    const { error } = await supabase.rpc('set_current_cad_model', { p_id: version.id });
    if (error) {
      toast(`Não foi possível trocar o modelo atual: ${error.message}`, 'erro');
      return;
    }
    previewVersionById(null);
    await loadVersions();
    toast(`Modelo atual agora é “${version.name}”.`);
  };

  /** Corrige a unidade declarada de uma versão (engineering.manage).
   *  Sem a migration 0019, avisa e não finge que gravou. */
  const saveUnit = async (version: CadVersion, unit: CadUnit) => {
    if (!canManage || version.kind === 'demo') return;
    if (mode === 'demo') {
      setVersions((prev) => prev.map(
        (v) => (v.id === version.id ? { ...v, unit } : v),
      ));
      toast(`Unidade de “${version.name}” agora é ${cadUnitLabel(unit)} (só nesta sessão demo).`);
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    const { error } = await supabase
      .from('cad_models')
      .update({ unit })
      .eq('id', version.id);
    if (error) {
      toast(
        /unit/.test(error.message)
          ? 'A unidade não gravou: rode a migration 0019_cad_unidade.sql no '
            + 'Supabase e tente de novo. Até lá ela aparece como desconhecida.'
          : `Não foi possível salvar a unidade: ${error.message}`,
        'erro',
      );
      return;
    }
    setVersions((prev) => prev.map(
      (v) => (v.id === version.id ? { ...v, unit } : v),
    ));
    toast(`Unidade de “${version.name}” agora é ${cadUnitLabel(unit)}.`);
  };

  const handleUpload = async (file: File) => {
    if (!canManage) {
      toast('Enviar modelo exige a permissão de gerenciar engenharia.', 'erro');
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
      toast('Link do arquivo completo inválido: use um link https do Google Drive (drive.google.com).', 'erro');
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
      if (format === 'glb' || format === 'gltf') {
        setUploadStage('Otimizando modelo…');
        const { optimizeCadGlb } = await import('@/lib/cad-optimize');
        const optimized = await optimizeCadGlb(file, setUploadStage);
        uploadFile = optimized.blob;
        uploadFormat = 'glb';
        originalSizeBytes = optimized.originalBytes;
        toast(
          `Modelo otimizado para a prévia: ${formatCadBytes(optimized.originalBytes)}`
          + ` → ${formatCadBytes(optimized.optimizedBytes)}`
          + (optimized.passes === 2 ? ' (simplificação agressiva)' : '')
          + '. O arquivo completo continua sendo o do Drive/CAD.',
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
          uploadedByName: currentUser?.full_name ?? '—',
          subsystemSlug,
          prototypeId: uploadPrototype || null,
          storagePath: null,
          bucket: 'documentos',
          objectUrl,
          isCurrent: true,
          externalUrl: externalUrl || null,
          originalSizeBytes,
          unit: uploadUnit,
        };
        setVersions((prev) => [
          version,
          ...prev.map((v) => ({ ...v, isCurrent: false })),
        ]);
        previewVersionById(null);
        toast(
          kind === 'preview'
            ? 'Modelo enviado e pré-visualizado. Demo local: fica só nesta sessão do navegador, sem Supabase não persiste.'
            : 'Arquivo guardado nesta sessão para download. Sem pré-visualização neste formato (exporte GLB/STL/OBJ para ver) e sem persistência sem Supabase.',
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
          ...(dropped.some((f) => f !== 'unit')
            ? ['0017_cad_link_drive.sql (link do Drive/tamanho original)'] : []),
        ];
        toast(
          'Versão registrada, mas nem tudo gravou: rode '
          + `${migrations.join(' e ')} no Supabase. `
          + (dropped.includes('unit')
            ? 'Até lá a unidade aparece como desconhecida e pode ser '
              + 'declarada depois na lista de versões. '
            : '')
          + 'O modelo em si foi enviado normalmente.',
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
          `Arquivo enviado e registrado, mas não virou o atual: ${rpcError.message}. `
          + 'Use “Tornar atual” na lista de versões.',
          'erro',
        );
      } else {
        toast(
          kind === 'preview'
            ? 'Modelo atual atualizado e pré-visualizado.'
            : 'Arquivo enviado como modelo atual (download). Sem pré-visualização neste formato: exporte GLB/STL/OBJ para ver no site.',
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
        <PageHeader title="Modelo CAD" status="parcial" />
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
        title="Modelo CAD"
        status="parcial"
        description="Download do modelo atual e pré-visualização 3D/2D, normal e explodida, completa ou por subsistema. Sem CAD oficial cadastrado, a cena é o modelo demo procedural [DEMO]."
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
        label="Modelo em pré-visualização"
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
            value: modelInfo ? modelInfo.partCount : '—',
            hint: !modelInfo
              ? 'carregando o visualizador'
              : grouped
                ? `${Object.values(counts).filter((c) => c > 0).length} grupo(s) com peças`
                : 'sem agrupamento por subsistema neste arquivo',
          },
          {
            label: 'Comprimento (caixa envolvente)',
            value: readings
              ? (readings.unitUnknown
                ? String(readings.original.length)
                : formatCadMeasure(readings.original.length, readings.original.unit))
              : '—',
            hint: readings
              ? (readings.unitUnknown
                ? 'coordenada do arquivo — unidade desconhecida, sem medida física confiável'
                : `Largura ${formatCadMeasure(readings.original.width, readings.original.unit)} × Altura ${formatCadMeasure(readings.original.height, readings.original.unit)}`)
              : 'dimensões aparecem quando a cena carrega',
            tone: readings?.unitUnknown ? 'yellow' : 'neutral',
          },
          {
            label: 'Unidade declarada',
            value: cadUnitLabel(previewVersion.unit),
            hint: previewVersion.unit === 'desconhecida'
              ? (previewVersion.kind === 'demo'
                ? 'o demo é esquemático e não declara unidade'
                : 'declare na lista de versões para ler em mm/cm/m')
              : 'unidade original do arquivo em prévia',
            tone: previewVersion.unit === 'desconhecida' ? 'yellow' : 'neutral',
          },
          {
            label: 'Versões na lista',
            value: versions.length,
            hint: currentVersion.kind === 'demo'
              ? 'nenhuma versão real enviada ainda'
              : `${versions.filter((v) => v.kind === 'upload').length} envio(s) no histórico`,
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
        <div className="mb-4 flex gap-2 rounded-xl border border-calango/50 bg-calango/10 p-4 text-sm text-neutral-800 dark:text-neutral-100">
          <Info size={18} className="mt-0.5 shrink-0 text-yellow-800 dark:text-calango" />
          <p>
            <strong>Nenhum modelo CAD real foi enviado ainda.</strong> A cena abaixo é o{' '}
            <strong>modelo demo procedural [DEMO]</strong> (montagem esquemática tipo Baja,
            não é o carro oficial) e o download gera um STL dessa cena, nomeado como demo.
            {canManage
              ? ' Para publicar o modelo atual de verdade, envie o arquivo em “Enviar novo modelo” abaixo (GLB é o formato preferido).'
              : ' Quem tem a permissão de gerenciar engenharia pode enviar o modelo atual de verdade.'}
          </p>
        </div>
      )}

      {previewingPrevious && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-neutral-300 p-4 text-sm dark:border-carbon-700">
          <History size={18} className="shrink-0" />
          <p className="min-w-0 flex-1">
            Pré-visualizando a versão <strong>{previewVersion.name}</strong>. O modelo
            atual continua sendo <strong>{currentVersion.name}</strong>.
          </p>
          <button type="button" className={btnGhost} onClick={() => previewVersionById(null)}>
            Voltar ao modelo atual
          </button>
        </div>
      )}

      {previewKind === 'storage-only' && (
        <div className="mb-4 flex gap-2 rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <p>
            <strong>{previewVersion.name}</strong> (.{previewVersion.format}) está guardado
            para <strong>download</strong>, mas <strong>não tem pré-visualização no
            navegador</strong> — STEP/STP e outros formatos CAD nativos não são lidos aqui.
            Para ver no site, exporte <strong>GLB, STL ou OBJ</strong> do software CAD e
            envie essa versão. A cena abaixo continua sendo{' '}
            {showingDemoScene ? 'o modelo demo [DEMO]' : 'a última pré-visualização'}.
          </p>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <SectionBlock
          title="Pré-visualização"
          subtitle={showingDemoScene
            ? 'Cena do modelo demo procedural [DEMO] — não é o carro oficial.'
            : `Pré-visualizando ${previewVersion.name}.`}
          action={showingDemoScene ? <Pill tone="yellow">[DEMO] não é o carro oficial</Pill> : undefined}
        >
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">Vista</span>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Vista">
              {VIEW_LABELS.map(({ view: option, label }) => (
                <button key={option} type="button"
                  aria-pressed={view === option}
                  className={view === option ? btnPrimary : btnGhost}
                  onClick={() => setView(option)}>
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">Modo</span>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Normal ou explodida">
              <button type="button" aria-pressed={explode === 0}
                className={explode === 0 ? btnPrimary : btnGhost}
                onClick={() => setExplode(0)}>
                Normal
              </button>
              <button type="button" aria-pressed={explode === 100}
                className={explode === 100 ? btnPrimary : btnGhost}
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
                  className={visualMode === option ? btnPrimary : btnGhost}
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
              Separação por subsistema indisponível neste arquivo: nenhuma peça ou grupo
              traz o nome de um subsistema reconhecível, então o modelo é tratado como
              completo (sem agrupamento inventado) e a explosão não se aplica. Nomeie
              peças/grupos no CAD contendo o subsistema (ex.: “Estrutura – gaiola”,
              “Freios – pinça”) e exporte de novo para separar.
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
                <p>
                  <strong>Caixa envolvente (modelo montado)</strong> — dimensão
                  original do arquivo:{' '}
                  <strong>
                    Largura {formatCadMeasure(readings.original.width, readings.original.unit)}
                    {' × '}Altura {formatCadMeasure(readings.original.height, readings.original.unit)}
                    {' × '}Comprimento {formatCadMeasure(readings.original.length, readings.original.unit)}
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
                    Convertida para leitura:{' '}
                    <strong>
                      {formatCadMeasure(readings.converted.width, readings.converted.unit)}
                      {' × '}{formatCadMeasure(readings.converted.height, readings.converted.unit)}
                      {' × '}{formatCadMeasure(readings.converted.length, readings.converted.unit)}
                    </strong>{' '}
                    (conversão aritmética da unidade declarada; a escala
                    original do arquivo não muda)
                  </p>
                )}
                {readings.unitUnknown && (
                  <p className="flex gap-1.5 text-amber-700 dark:text-amber-300">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                    <span>
                      <strong>Unidade desconhecida:</strong> estes números são
                      as coordenadas do arquivo, <strong>não</strong> uma
                      dimensão física confiável.
                      {previewVersion.kind === 'demo'
                        ? ' O modelo demo é esquemático e não declara unidade.'
                        : canManage
                          ? ' Declare a unidade na lista de versões para converter e ler em mm/cm/m.'
                          : ' Quem gerencia engenharia pode declarar a unidade do modelo.'}
                    </span>
                  </p>
                )}
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Medição aproximada da caixa envolvente da malha
                  (simplificação da prévia pode deslocar milímetros) — não é
                  certificação técnica nem substitui a cota do desenho CAD.
                </p>
              </>
            )}
            <p className="flex flex-wrap gap-x-4">
              {modelInfo && <span>{modelInfo.partCount} peças na cena</span>}
              <span className="text-neutral-600 dark:text-neutral-400">
                {view === '3d'
                  ? 'Arraste para girar, role/aperte para zoom, botão direito ou dois dedos para mover. Clique numa peça para identificar e medir (aprox.).'
                  : 'Vista ortográfica: role/aperte para zoom e arraste para mover. Clique numa peça para identificar e medir (aprox.).'}
              </span>
            </p>
          </div>

          {selected && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-calango/50 bg-calango/10 px-3 py-2 text-sm">
              <span className="inline-block h-3 w-3 rounded-sm"
                style={{ backgroundColor: groupColor(selected.groupKey) }} />
              <strong className="min-w-0 break-words">{selected.name}</strong>
              <span className="text-neutral-600 dark:text-neutral-400">
                Subsistema: {groupLabel(selected.groupKey)}
              </span>
              {selected.dimensions && (
                <span>
                  Medição aproximada (caixa da peça):{' '}
                  <strong>
                    {formatCadMeasure(selected.dimensions.width, previewVersion.unit)}
                    {' × '}{formatCadMeasure(selected.dimensions.height, previewVersion.unit)}
                    {' × '}{formatCadMeasure(selected.dimensions.length, previewVersion.unit)}
                  </strong>
                </span>
              )}
              <span className="text-xs text-neutral-600 dark:text-neutral-400">Clique no fundo para limpar.</span>
            </div>
          )}
        </SectionBlock>

        <div className="min-w-0 space-y-4">
          <SectionBlock
            title="Subsistemas"
            subtitle="Mostrar, ocultar ou isolar cada grupo do modelo."
            action={(
              <button type="button" className={btnGhost} onClick={resetVisibility}>
                Modelo completo
              </button>
            )}
          >
            <ul className="space-y-2">
              {CAD_SUBSYSTEMS.map((subsystem) => {
                const count = counts[subsystem.slug] ?? 0;
                const isHidden = hidden.includes(subsystem.slug);
                const isIsolated = isolated === subsystem.slug;
                return (
                  <li key={subsystem.slug}
                    className="flex items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                    <span className="h-3.5 w-3.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: subsystem.color }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{subsystem.name}</span>
                      <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                        {count > 0
                          ? `${count} peça${count > 1 ? 's' : ''}`
                          : subsystem.slug === 'gestao'
                            ? 'sem peça física no modelo (declarado)'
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
                      className={isIsolated ? btnPrimary : btnGhost}
                      disabled={count === 0}
                      aria-pressed={isIsolated}
                      aria-label={`Isolar ${subsystem.name}`}
                      title="Isolar (mostrar só este)"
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

          <SectionBlock title="Modelo atual" subtitle="Arquivo vigente, unidade declarada e download.">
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
                <dd>{currentVersion.createdAt ? fmtDateTime(currentVersion.createdAt) : '—'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-neutral-600 dark:text-neutral-400">Enviado por</dt>
                <dd className="text-right">{uploaderName(currentVersion)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-neutral-600 dark:text-neutral-400">Unidade original</dt>
                <dd>
                  {canManage && currentVersion.kind === 'upload' ? (
                    <select className={inputCls} value={currentVersion.unit}
                      aria-label="Unidade original declarada do modelo atual"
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
                    {data.prototypes.find((p) => p.id === currentVersion.prototypeId)?.name ?? '—'}
                  </dd>
                </div>
              )}
            </dl>
            <button type="button" className={`${btnPrimary} mt-4 w-full justify-center`}
              onClick={() => void downloadVersion(currentVersion)}>
              <Download size={16} />
              {currentVersion.externalUrl
                ? 'Baixar arquivo completo (Drive)'
                : 'Baixar modelo atual'}
            </button>
            {mode === 'demo' && currentVersion.kind === 'upload' && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                Demo local sem Supabase: este arquivo vive só nesta sessão do navegador
                e some ao recarregar. Com Supabase, ele fica no Storage privado da equipe.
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
          subtitle="O envio vira o modelo atual; GLB/GLTF é otimizado para a prévia."
        >
          {canManage ? (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Escopo do arquivo">
                  <select className={inputCls} value={uploadSubsystem}
                    onChange={(event) => setUploadSubsystem(event.target.value)}>
                    <option value="">Modelo completo (agrupar por nome)</option>
                    {CAD_SUBSYSTEMS.map((subsystem) => (
                      <option key={subsystem.slug} value={subsystem.slug}>
                        Só {subsystem.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Protótipo (opcional)">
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
              <Field label="Unidade original do arquivo">
                <select className={inputCls} value={uploadUnit}
                  onChange={(event) => setUploadUnit(event.target.value as CadUnit)}>
                  {CAD_UNITS.map(({ unit, label }) => (
                    <option key={unit} value={unit}>{label}</option>
                  ))}
                </select>
              </Field>
              <p className="-mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                Declare a unidade em que o modelo foi exportado: é ela que
                torna as medidas da tela legíveis em mm/cm/m. STL/OBJ não
                declaram unidade; GLB segue a especificação em metros, mas
                confira a exportação. Sem certeza, deixe
                “Desconhecida” — a tela avisa em vez de fingir medida, e dá
                para corrigir depois sem reenviar o arquivo.
              </p>
              <Field label="Link do arquivo completo no Google Drive (opcional)">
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
                {uploading ? (uploadStage ?? 'Enviando…') : 'Escolher arquivo e tornar atual'}
              </button>
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                <strong>GLB/GLTF</strong> são <strong>otimizados/simplificados
                automaticamente no navegador</strong> antes de subir (meta abaixo de
                45 MB, teto de 50 MB do Storage): a prévia é a versão leve e o arquivo
                completo fica no Google Drive, pelo link acima — o botão de download
                baixa dele. <strong>STL e OBJ</strong> têm pré-visualização imediata.{' '}
                <strong>STEP/STP</strong> e outros CAD nativos são aceitos para guardar e
                baixar, <strong>sem pré-visualização</strong> no navegador. Limite de{' '}
                {formatCadBytes(CAD_MAX_UPLOAD_BYTES)} por arquivo enviado.
                {mode === 'demo'
                  ? ' No demo local, o upload fica só nesta sessão (não persiste sem Supabase).'
                  : ' O arquivo vai para o bucket privado do Supabase e o download usa URL assinada.'}
              </p>
            </div>
          ) : (
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Seu cargo pode ver e baixar o modelo, mas enviar ou trocar o atual exige a
              permissão de <strong>gerenciar engenharia</strong> (gerente, líder de
              subsistema, capitania ou administrador). Peça a quem tem a permissão para
              publicar a nova versão.
            </p>
          )}
          <h3 className="mb-2 mt-5 font-display text-lg font-bold uppercase tracking-wide">
            Como exportar do CAD
          </h3>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-neutral-600 dark:text-neutral-300">
            <li>
              <strong>GLB</strong> é o preferido: arquivo único e preserva nomes de
              peças/grupos, que é o que separa por subsistema aqui. (GLTF com arquivos
              externos pode não abrir; prefira GLB.)
            </li>
            <li>
              Nomeie peças ou grupos contendo o subsistema — ex.: “Estrutura – gaiola”,
              “Powertrain – motor”, “Freios – pinça”. Sem nome reconhecível, o modelo
              entra como completo, sem separação.
            </li>
            <li>
              <strong>STL</strong> é malha única (sem grupos): serve para ver/baixar, e a
              separação só acontece se o nome do arquivo trouxer o subsistema.
              <strong> OBJ</strong> separa quando os grupos são exportados.
            </li>
            <li>
              <strong>STEP/STP</strong> continua sendo o arquivo de engenharia para
              arquivar e baixar aqui, mas a pré-visualização pede a exportação
              GLB/STL/OBJ ao lado.
            </li>
          </ol>
        </SectionBlock>

        <SectionBlock
          title="Versões"
          subtitle="Histórico de envios, com download e unidade declarada de cada um."
        >
          {versions.length === 0 ? (
            <CompactEmpty
              title="Nenhuma versão enviada ainda"
              hint="A pré-visualização é o modelo demo procedural [DEMO]; a primeira versão real enviada vira o modelo atual e as seguintes entram aqui como histórico."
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
                      {kind === 'storage-only' && <Pill>sem preview</Pill>}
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
                        <span className="font-semibold">Unidade declarada</span>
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
                          <Eye size={14} /> Pré-visualizar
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
            Trocar o modelo atual exige a permissão de gerenciar engenharia
            {mode === 'supabase'
              ? ' e é transacional no banco (RPC da migration 0008): nunca ficam dois “atuais”.'
              : ' (no demo local, vale só nesta sessão).'}
          </p>
        </SectionBlock>
      </div>
    </div>
  );
}
