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

import { memberPermissions, singleRoleSlug } from './permissions';
import type { AiMemory, Member } from './types';

export function canApproveAiMemory(
  member: Member | null,
  memory: Pick<AiMemory, 'scope' | 'owner_id' | 'proposed_by'>,
): boolean {
  // 0028: ninguém aprova a própria, em qualquer escopo.
  const proposer = memory.proposed_by ?? memory.owner_id;
  if (!member?.id || proposer === member.id) return false;
  if (!memberPermissions(member).has('ai.approve_memories')) return false;
  // H1+H2: memória institucional só a Capitania aprova (Vice e selo
  // técnico não aprovam), espelho do guard_ai_memory da 0033.
  if (memory.scope === 'institucional') {
    return singleRoleSlug(member.roles) === 'capitania';
  }
  return true;
}
