import { NextResponse } from 'next/server';
import { CALI_LIMITS } from '@/lib/cali';
import { guardCaliRoute } from '@/lib/cali-api-guard';
import {
  fallbackConfigs, providerConfig, streamChat, type ChatMessage,
} from '@/lib/cali-server';

// Chat com provedor real (streaming). O cliente envia a pergunta e o
// contexto já filtrado pelas ferramentas/permissões (lib/cali.ts); o
// servidor verifica sessão+ai.use (com Supabase), aplica rate limit e
// transmite o texto do provedor. Sem provedor: 409 modo local declarado —
// a UI responde deterministicamente, nunca fingindo LLM.
export async function POST(request: Request) {
  const guard = await guardCaliRoute(request, 'ai.use');
  if (!guard.ok) return guard.response;

  const cfg = providerConfig();
  if (!cfg) {
    return NextResponse.json({
      error: 'Nenhum provedor configurado no servidor: CalangoGPT em modo local.',
      mode: 'local',
    }, { status: 409 });
  }

  let body: { messages?: ChatMessage[] };
  try {
    body = await request.json() as { messages?: ChatMessage[] };
  } catch {
    return NextResponse.json({ error: 'JSON inválido.' }, { status: 400 });
  }
  const messages = (body.messages ?? [])
    .filter((m) => ['system', 'user', 'assistant'].includes(m.role)
      && typeof m.content === 'string')
    .slice(-12)
    .map((m) => ({
      role: m.role,
      content: m.content.slice(0, CALI_LIMITS.maxContextCharsToProvider),
    }));
  if (!messages.length) {
    return NextResponse.json({ error: 'Sem mensagens.' }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const configs = [cfg, ...fallbackConfigs()];
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let lastError: unknown = null;
      for (const config of configs) {
        try {
          let sent = false;
          for await (const delta of streamChat(
            config, messages, request.signal,
          )) {
            sent = true;
            controller.enqueue(encoder.encode(delta));
          }
          if (sent) { controller.close(); return; }
          lastError = new Error(`Provedor ${config.slug} não retornou texto.`);
        } catch (err) {
          lastError = err;
          // Fallback só entre autorizados e só antes de enviar texto.
        }
      }
      controller.enqueue(encoder.encode(
        `\n\n[CalangoGPT] Provedor indisponível: ${lastError instanceof Error ? lastError.message : 'erro desconhecido'} `
        + 'Use o modo local ou tente de novo.'));
      controller.close();
    },
  });
  return new Response(stream, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'x-cali-provider': cfg.slug,
      'x-cali-model': cfg.model,
      'cache-control': 'no-store',
    },
  });
}
