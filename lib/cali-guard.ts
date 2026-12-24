// Guarda de aprovação de memória do CalangoGPT para o store
// (Fase 10 — performance).
//
// lib/store.tsx roda em TODAS as rotas (provider no layout raiz,
// inclusive login). Importar lib/cali.ts de lá arrastava o motor
// inteiro do CalangoGPT — ferramentas, RAG, rascunhos e, via ele,
// lib/graph.ts — para o bundle de qualquer tela, só por esta regra de
// dez linhas. A regra mora aqui, pura e sem dependência pesada, e o
// store a usa; lib/cali.ts mantém canApproveMemory para os módulos do
// CalangoGPT. As duas implementações são a MESMA regra e
// scripts/test-performance.mjs confere a equivalência caso a caso —
// se uma mudar sem a outra, o teste quebra.

import { memberPermissions } from './permissions';
import type { AiMemory, Member } from './types';

export function canApproveAiMemory(
  member: Member | null,
  memory: Pick<AiMemory, 'scope' | 'owner_id' | 'proposed_by'>,
): boolean {
  if (memory.scope === 'conversa' || memory.scope === 'individual') {
    return member?.id === memory.owner_id;
  }
  if (memory.scope === 'institucional') {
    return Boolean(member?.roles.some(
      (r) => r === 'capitania' || r === 'administrador'));
  }
  return memberPermissions(member).has('ai.approve_memories');
}
