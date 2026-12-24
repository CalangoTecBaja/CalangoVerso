import { NextResponse } from 'next/server';
import {
  WRITE_TOOLS, describeWrite, validateConfirmation, validateWritePayload,
} from '@/lib/cali';
import { guardCaliRoute, readJsonBody } from '@/lib/cali-api-guard';
import {
  parseCaliConfirmActionRequest, parseWritePayload,
} from '@/lib/cali-contract';
import {
  buildCaliActor, loadCaliMember, loadCaliToolData, recordCaliAudit,
} from '@/lib/cali-context-server';

// Confirmação de ação de escrita do CalangoGPT, revalidada no SERVIDOR
// (P0 §4+§6). O cliente envia só {runId}: ferramenta e payload são
// relidos de ai_action_runs do dono, o payload passa pela allowlist da
// ferramenta (lib/cali-contract.ts), ai.execute_actions + permissão do
// módulo são conferidas no banco, o claim é atômico
// (update ... where status='previa') e o alvo é executado com o cliente
// escopado ao usuário — a RLS do módulo dono continua valendo.
// Idempotência: segunda confirmação de ação já executada devolve o
// resultado gravado sem duplicar o alvo. Todas as 10 ferramentas de
// escrita cabem aqui (mesmo descritor de lib/cali.ts que a UI usava).
export async function POST(request: Request) {
  const guard = await guardCaliRoute(request, {
    route: 'actions-confirm',
    permissions: ['ai.use', 'ai.execute_actions'],
    perMinute: 10,
    demoRequiresSecret: true,
  });
  if (!guard.ok) return guard.response;

  const json = await readJsonBody(request);
  if (!json.ok) return json.response;
  const parsed = parseCaliConfirmActionRequest(json.body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const { runId } = parsed.value;

  if (!guard.supabase || !guard.userId) {
    return NextResponse.json({
      error: 'Confirmação no servidor exige sessão: no modo demonstração '
        + 'a prévia é confirmada localmente na interface, sem banco.',
      mode: 'local',
    }, { status: 403 });
  }
  const supabase = guard.supabase;
  const userId = guard.userId;

  const { data: run, error: runError } = await supabase
    .from('ai_action_runs')
    .select('*')
    .eq('id', runId)
    .eq('owner_id', userId)
    .maybeSingle();
  if (runError) {
    console.error('[cali] leitura de ai_action_runs falhou:', runError.message);
    return NextResponse.json(
      { error: 'Falha ao reler a prévia no servidor.' }, { status: 502 });
  }
  if (!run) {
    return NextResponse.json(
      { error: 'Prévia não encontrada para o seu usuário.' },
      { status: 404 });
  }

  // Idempotência: já executada => mesmo resultado, nada duplicado.
  if (run.status === 'executada') {
    let result: unknown = null;
    try { result = run.result ? JSON.parse(run.result) : null; } catch { /* mantém null */ }
    return NextResponse.json({
      ok: true, alreadyExecuted: true, result,
      message: 'Esta ação já foi executada (idempotência): nada duplicado.',
    });
  }
  if (run.status !== 'previa') {
    return NextResponse.json({
      error: run.status === 'confirmada'
        ? 'Esta prévia já está sendo confirmada.'
        : 'Esta prévia já foi resolvida.',
    }, { status: 409 });
  }
  if (run.expires_at && new Date(run.expires_at).getTime() < Date.now()) {
    await supabase.from('ai_action_runs')
      .update({ status: 'expirada' })
      .eq('id', runId).eq('owner_id', userId).eq('status', 'previa');
    await recordCaliAudit(supabase, userId, 'acao_expirada', run.tool,
      'Prévia expirada na confirmação; nada executado.');
    return NextResponse.json({
      error: 'Prévia expirada: gere uma nova para confirmar.',
    }, { status: 409 });
  }

  const def = WRITE_TOOLS.find((t) => t.name === run.tool);
  if (!def) {
    return NextResponse.json(
      { error: 'Ferramenta de escrita desconhecida na prévia.' },
      { status: 400 });
  }
  if (!(await guard.hasPermission(def.permission))) {
    return NextResponse.json(
      { error: `Sem ${def.permission}: o CalangoGPT não escreve além do seu acesso.` },
      { status: 403 });
  }

  let rawPayload: unknown;
  try {
    rawPayload = JSON.parse(run.payload);
  } catch {
    return NextResponse.json(
      { error: 'Prévia inválida.' }, { status: 400 });
  }
  const payloadResult = parseWritePayload(run.tool, rawPayload);
  if (!payloadResult.ok) {
    return NextResponse.json(
      { error: `Payload fora da allowlist da ferramenta: ${payloadResult.error}` },
      { status: 400 });
  }
  const payload = payloadResult.value;

  const member = await loadCaliMember(supabase, userId);
  const actor = await buildCaliActor(supabase, member, guard.hasPermission);
  const confirmationError = validateConfirmation(run, actor);
  if (confirmationError) {
    return NextResponse.json({ error: confirmationError }, { status: 409 });
  }
  const data = await loadCaliToolData(supabase);
  const payloadError = validateWritePayload(run.tool, payload, actor, data);
  if (payloadError) {
    return NextResponse.json({ error: payloadError }, { status: 403 });
  }

  // Claim atômico: só uma confirmação sai de 'previa'.
  const { data: claimed, error: claimError } = await supabase
    .from('ai_action_runs')
    .update({ status: 'confirmada', updated_at: new Date().toISOString() })
    .eq('id', runId).eq('owner_id', userId).eq('status', 'previa')
    .select('id')
    .maybeSingle();
  if (claimError || !claimed) {
    if (claimError) {
      console.error('[cali] claim da prévia falhou:', claimError.message);
    }
    // Corrida: reler para responder idempotência/estado real.
    const { data: again } = await supabase
      .from('ai_action_runs').select('status, result')
      .eq('id', runId).eq('owner_id', userId).maybeSingle();
    if (again?.status === 'executada') {
      let result: unknown = null;
      try { result = again.result ? JSON.parse(again.result) : null; } catch { /* null */ }
      return NextResponse.json({
        ok: true, alreadyExecuted: true, result,
        message: 'Esta ação já foi executada (idempotência): nada duplicado.',
      });
    }
    return NextResponse.json({
      error: 'Esta prévia já foi resolvida ou está sendo confirmada.',
    }, { status: 409 });
  }

  const descriptor = describeWrite(run.tool, payload, actor);
  const clean = (record: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(record).filter(([, v]) => v !== undefined));

  let targetId: string | null = null;
  let executeError: string | null = null;
  if (descriptor.kind === 'add') {
    const { data: inserted, error } = await supabase
      .from(descriptor.collection)
      .insert(clean(descriptor.record ?? {}))
      .select('id')
      .single();
    if (error) executeError = error.message;
    else targetId = inserted?.id ?? null;
  } else {
    const { data: updated, error } = await supabase
      .from(descriptor.collection)
      .update(clean(descriptor.patch ?? {}))
      .eq('id', descriptor.id!)
      .select('id')
      .maybeSingle();
    if (error) executeError = error.message;
    else if (!updated) executeError = 'registro alvo não encontrado ou sem permissão (RLS)';
    else targetId = updated.id;
  }

  if (executeError) {
    console.error(
      `[cali] execução de ${run.tool} falhou:`, executeError);
    await supabase.from('ai_action_runs')
      .update({
        status: 'falhou',
        result: JSON.stringify({
          summary: descriptor.summary, href: descriptor.href, ok: false,
        }),
        updated_at: new Date().toISOString(),
      })
      .eq('id', runId).eq('owner_id', userId).eq('status', 'confirmada');
    await recordCaliAudit(supabase, userId, 'acao_falhou', run.tool,
      `${descriptor.summary} (falha na gravação; detalhe no log do servidor)`);
    return NextResponse.json({
      error: 'A ação não foi gravada. Verifique permissão e tente pelo módulo.',
      summary: descriptor.summary, href: descriptor.href,
    }, { status: 502 });
  }

  const result = {
    summary: descriptor.summary, href: descriptor.href, ok: true, targetId,
  };
  const { error: finishError } = await supabase.from('ai_action_runs')
    .update({
      status: 'executada',
      result: JSON.stringify(result),
      updated_at: new Date().toISOString(),
    })
    .eq('id', runId).eq('owner_id', userId).eq('status', 'confirmada');
  if (finishError) {
    // Alvo já gravado: não desfaz nem duplica. A prévia fica 'confirmada'
    // e uma nova confirmação responde 409 (não executa de novo).
    console.error(
      '[cali] alvo executado mas ai_action_runs não fechou:', finishError.message);
  }
  await recordCaliAudit(supabase, userId, 'acao_executada', run.tool,
    descriptor.summary);
  return NextResponse.json({
    ...result, alreadyExecuted: false,
  }, { headers: { 'x-cali-rate-limit': guard.rateLimitMode } });
}
