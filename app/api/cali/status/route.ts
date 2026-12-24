import { NextResponse } from 'next/server';
import { caliStatus } from '@/lib/cali-server';

// Status honesto do CalangoGPT: modo local × provedor (nome/modelo, nunca chave).
// Não expõe segredo; serve para a UI declarar o modo antes da pergunta.
export async function GET() {
  return NextResponse.json(caliStatus());
}
