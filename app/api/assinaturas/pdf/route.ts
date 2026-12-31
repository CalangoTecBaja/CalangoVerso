// PDF das assinaturas (0073 e 0080), gerado no servidor.
// purpose copia gera a via da própria pessoa para baixar e
// assinar no Gov; purpose conferencia gera o retrato da coleta
// com estado, download, subida do assinado e resumo do arquivo.
//
// Autentica pela sessão, lê campanha, participações, respostas e
// assinaturas permitidas com o cliente do usuário (RLS decide o
// recorte; resposta de terceiro só entra pela RPC auditada
// signature_get_responses), gera o PDF com a lib pura
// lib/assinaturas-pdf.ts, sobe no bucket privado 'assinaturas' com
// service_role quando SUPABASE_SERVICE_ROLE_KEY existe, senão com o
// cliente do usuário em caminho próprio (auth.uid() + '/...'),
// registra via signature_register_file e devolve o storage_path.
// O download é por URL assinada curta no cliente, depois de checar
// a linha em signature_files.

import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import {
  ASSINATURAS_BUCKET, MISSING_0073, isMissingAssinaturas,
  normalizeCampaign, normalizeParticipant,
  normalizeSignature, type SignatureAnswers,
} from '@/lib/assinaturas';
import { buildSignaturePdf, type PdfSigner } from '@/lib/assinaturas-pdf';
import { getSupabaseServerClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';

interface PdfRequest {
  campaign_id?: string;
  participant_id?: string | null;
  purpose?: 'copia' | 'conferencia';
}

export async function POST(request: Request) {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    return Response.json(
      { error: 'Supabase não configurado neste ambiente.' }, { status: 503 });
  }
  const { data: auth } = await supabase.auth.getUser();
  const user = auth?.user;
  if (!user) {
    return Response.json({ error: 'Sessão necessária.' }, { status: 401 });
  }
  let body: PdfRequest;
  try {
    body = await request.json() as PdfRequest;
  } catch {
    return Response.json({ error: 'Pedido inválido.' }, { status: 400 });
  }
  const campaignId = body.campaign_id;
  if (!campaignId) {
    return Response.json({ error: 'Informe a coleta.' }, { status: 400 });
  }

  const campaignRes = await supabase.from('signature_campaigns')
    .select('*').eq('id', campaignId).maybeSingle();
  if (campaignRes.error) {
    return Response.json({
      error: isMissingAssinaturas(campaignRes.error)
        ? MISSING_0073 : campaignRes.error.message,
    }, { status: isMissingAssinaturas(campaignRes.error) ? 503 : 400 });
  }
  if (!campaignRes.data) {
    return Response.json(
      { error: 'Coleta não encontrada para você.' }, { status: 404 });
  }
  const campaign = normalizeCampaign(campaignRes.data);

  const participantsRes = await supabase.from('signature_participants')
    .select('*').eq('campaign_id', campaignId)
    .order('created_at', { ascending: true }).limit(1000);
  if (participantsRes.error) {
    return Response.json({ error: participantsRes.error.message }, { status: 400 });
  }
  const participants = (participantsRes.data ?? []).map(normalizeParticipant);
  const ownParticipant = participants.find((p) => p.member_id === user.id);
  const requestedParticipantId = body.participant_id ?? null;
  if (requestedParticipantId
    && !participants.some((p) => p.id === requestedParticipantId)) {
    return Response.json(
      { error: 'Participação não encontrada para você.' }, { status: 404 });
  }
  // PDF individual: a via é da própria pessoa, ou de quem a RLS já
  // deixou ler a participação. Coletivo sem participação pedida é o
  // documento comum com os assinantes visíveis para quem pede.
  const purpose = body.purpose === 'copia' ? 'copia' : 'conferencia';
  const ownParticipantId = purpose === 'copia'
    ? requestedParticipantId ?? ownParticipant?.id ?? null
    : campaign.mode === 'individual'
      ? requestedParticipantId ?? ownParticipant?.id ?? null
      : requestedParticipantId;
  if (purpose === 'copia'
    && (!ownParticipantId
      || !participants.some(
        (p) => p.id === ownParticipantId && p.member_id === user.id))) {
    return Response.json(
      { error: 'A cópia para assinar no Gov é só da própria pessoa.' },
      { status: 403 });
  }
  if (campaign.mode === 'individual' && !ownParticipantId) {
    return Response.json(
      { error: 'Você não participa desta coleta individual.' }, { status: 403 });
  }

  const [signaturesRes, profilesRes, versionRes, filesRes] = await Promise.all([
    supabase.from('signature_signatures').select('*')
      .in('participant_id', participants.map((p) => p.id)).limit(1000),
    supabase.from('profiles').select('id, full_name, display_name')
      .in('id', participants.map((p) => p.member_id)),
    campaign.template_version_id
      ? supabase.from('signature_template_versions')
        .select('version').eq('id', campaign.template_version_id)
        .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from('signature_files').select('*')
      .eq('campaign_id', campaignId).eq('kind', 'assinado_gov')
      .order('created_at', { ascending: false }).limit(1000),
  ]);
  const signatures = (signaturesRes.data ?? []).map(normalizeSignature);
  // Respostas pela RPC auditada, participação a participação: quem
  // não pode ver resposta alheia recebe erro ou recorte sem campo
  // pessoal, e o PDF sai só com o permitido.
  const answersByParticipant = new Map<string, SignatureAnswers>();
  for (const participant of participants) {
    const wantsAnswers = purpose === 'copia'
      ? participant.id === ownParticipantId
      : participant.status === 'assinado';
    if (!wantsAnswers) continue;
    const responsesRes = await supabase.rpc('signature_get_responses', {
      p_participant_id: participant.id,
    });
    if (!responsesRes.error && responsesRes.data
      && typeof responsesRes.data === 'object'
      && !Array.isArray(responsesRes.data)) {
      answersByParticipant.set(
        participant.id, responsesRes.data as SignatureAnswers);
    }
  }
  const names = new Map<string, string>();
  for (const profile of profilesRes.data ?? []) {
    const row = profile as Record<string, unknown>;
    names.set(String(row.id),
      String(row.display_name || row.full_name || 'Pessoa da equipe'));
  }
  const signedFiles = (filesRes.data ?? []) as Record<string, unknown>[];
  const signers: PdfSigner[] = participants.map((participant) => ({
    participant,
    name: names.get(participant.member_id) ?? 'Pessoa da equipe',
    answers: answersByParticipant.get(participant.id),
    signature: signatures.find((s) => s.participant_id === participant.id
      && !s.annulled_at) ?? null,
    signedFileHash: (() => {
      const file = signedFiles.find(
        (f) => f.participant_id === participant.id);
      return typeof file?.sha256 === 'string' ? file.sha256 : null;
    })(),
  }));

  const pdf = buildSignaturePdf({
    campaign,
    signers,
    ownParticipantId,
    versionNumber: (versionRes.data as { version?: number } | null)
      ?.version ?? null,
    inProgress: campaign.status === 'aberta',
    purpose,
  });
  const contentHash = createHash('sha256').update(pdf).digest('hex');
  const kind = purpose === 'copia'
    ? 'copia_para_assinar'
    : ownParticipantId ? 'pdf_individual' : 'pdf_coletivo';
  const storagePath = `${user.id}/${campaign.id}/`
    + `${ownParticipantId ?? 'coletivo'}-${contentHash.slice(0, 16)}.pdf`;

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const uploader = serviceKey && url
    ? createClient(url, serviceKey, { auth: { persistSession: false } })
    : supabase;
  const upload = await uploader.storage.from(ASSINATURAS_BUCKET)
    .upload(storagePath, pdf, {
      contentType: 'application/pdf', upsert: true,
    });
  if (upload.error) {
    return Response.json(
      { error: `Falha ao guardar o PDF: ${upload.error.message}` },
      { status: 400 });
  }

  const registered = await supabase.rpc('signature_register_file', {
    p_campaign_id: campaign.id,
    p_participant_id: ownParticipantId,
    p_kind: kind,
    p_storage_path: storagePath,
    p_sha256: contentHash,
  });
  if (registered.error) {
    return Response.json({
      error: isMissingAssinaturas(registered.error)
        ? MISSING_0073 : registered.error.message,
    }, { status: 400 });
  }
  return Response.json({
    storage_path: storagePath,
    kind,
    content_hash: contentHash,
    verification_code: campaign.verification_code,
  });
}
