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
import { dependencyState } from '@/lib/schedule';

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
// Prévia exata revalidada aqui: expiração obrigatória, evento exige a
// data confirmada (nunca nasce hoje em silêncio), subsistema/projeto e
// entidades da relação precisam existir nos registros visíveis,
// concluir tarefa com predecessora aberta é recusado e reabrir limpa
// a conclusão anterior. Recusa relevante vira auditoria acao_recusada,
// sem conteúdo do payload no detalhe.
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
      error: 'Confirmação exige sessão. No demo, confirme na interface.',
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
      { error: 'Erro ao reler a prévia.' }, { status: 502 });
  }
  if (!run) {
    return NextResponse.json(
      { error: 'Prévia não encontrada.' },
      { status: 404 });
  }

  // Idempotência: já executada => mesmo resultado, nada duplicado.
  if (run.status === 'executada') {
    let result: unknown = null;
    try { result = run.result ? JSON.parse(run.result) : null; } catch { /* mantém null */ }
    return NextResponse.json({
      ok: true, alreadyExecuted: true, result,
      message: 'Já executada, sem duplicar.',
    });
  }
  if (run.status !== 'previa') {
    return NextResponse.json({
      error: run.status === 'confirmada'
        ? 'Esta prévia já está sendo confirmada.'
        : 'Esta prévia já foi resolvida.',
    }, { status: 409 });
  }
  if (!run.expires_at) {
    await recordCaliAudit(supabase, userId, 'acao_recusada', run.tool,
      'Prévia sem expiração recusada; nada executado.');
    return NextResponse.json({
      error: 'Prévia sem expiração: gere uma nova para confirmar.',
    }, { status: 409 });
  }
  if (new Date(run.expires_at).getTime() < Date.now()) {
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
      { error: 'Ferramenta desconhecida na prévia.' },
      { status: 400 });
  }
  if (!(await guard.hasPermission(def.permission))) {
    return NextResponse.json(
      { error: `Sem ${def.permission}: escrita fora do seu acesso.` },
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
    console.error('[cali] payload fora da allowlist:', payloadResult.error);
    return NextResponse.json(
      { error: 'Prévia inválida.' }, { status: 400 });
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
    await recordCaliAudit(supabase, userId, 'acao_recusada', run.tool,
      'Prévia recusada na revalidação do servidor; nada executado.');
    return NextResponse.json({ error: payloadError }, { status: 403 });
  }
  if (!actor.member) {
    return NextResponse.json(
      { error: 'Perfil de membro necessário para confirmar.' },
      { status: 403 });
  }
  // Alvos nomeados na prévia precisam existir nos registros visíveis
  // para quem confirma: id inventado ou fora do acesso não executa.
  const exactError = ((): string | null => {
    if (payload.subsystem_id
      && !data.subsystems.some((x) => x.id === payload.subsystem_id)) {
      return 'Subsistema da prévia não encontrado nos registros visíveis.';
    }
    if (payload.project_id
      && !data.projects.some((x) => x.id === payload.project_id)) {
      return 'Projeto da prévia não encontrado nos registros visíveis.';
    }
    if (run.tool === 'criar_evento' && !payload.starts_at) {
      return 'Informe a data e a hora do evento na prévia.';
    }
    if (run.tool === 'sugerir_relacao_mapa') {
      const collections: Record<string, { id: string }[]> = {
        prototipo: data.prototypes,
        subsistema: data.subsystems,
        projeto: data.projects,
        tarefa: data.tasks,
        marco: data.tasks.filter((t) => t.is_milestone),
        item_estoque: data.inventory_items,
        documento: data.documents,
        compra: data.purchase_requests,
        membro: data.members,
        competicao: data.competitions,
        validacao: data.validation_records,
      };
      const source = collections[String(payload.source_type)] ?? [];
      const target = collections[String(payload.target_type)] ?? [];
      if (!source.some((x) => x.id === payload.source_id)
        || !target.some((x) => x.id === payload.target_id)) {
        return 'Entidade da relação não encontrada nos registros visíveis.';
      }
    }
    if (run.tool === 'atualizar_atividade'
      && payload.status === 'concluido') {
      const task = data.tasks.find((t) => t.id === payload.task_id);
      if (task && dependencyState(task, data.tasks).blocked) {
        return 'Atividade bloqueada por predecessora aberta: conclua a '
          + 'predecessora antes de concluir esta.';
      }
    }
    return null;
  })();
  if (exactError) {
    await recordCaliAudit(supabase, userId, 'acao_recusada', run.tool,
      'Prévia recusada na validação exata do servidor; nada executado.');
    return NextResponse.json({ error: exactError }, { status: 409 });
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
        message: 'Já executada, sem duplicar.',
      });
    }
    return NextResponse.json({
      error: 'Esta prévia já foi resolvida ou está sendo confirmada.',
    }, { status: 409 });
  }

  const descriptor = describeWrite(run.tool, payload, actor);
  // Reabrir limpa a conclusão anterior: status diferente de concluido
  // não pode manter completed_at/completed_by de uma conclusão antiga.
  if (run.tool === 'atualizar_atividade' && payload.status
    && payload.status !== 'concluido' && descriptor.patch) {
    descriptor.patch = {
      ...descriptor.patch, completed_at: null, completed_by: null,
    };
  }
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
      error: 'Ação não gravada. Tente pelo módulo.',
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
