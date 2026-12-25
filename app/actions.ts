'use server';

import { createClient } from '@supabase/supabase-js';
import { getSupabaseServerClient } from '@/lib/supabase/server';
import type { Permission } from '@/lib/types';

// Server actions: a permissão é verificada NO SERVIDOR (sessão + função
// has_permission do banco, a mesma usada pelas políticas RLS). Esconder botão
// na UI nunca é a barreira. Em modo demonstração estas ações retornam erro
// explícito — o demo não finge servidor.

async function requirePermission(permission: Permission) {
  const supabase = await getSupabaseServerClient();
  if (!supabase) return { error: 'Demo: ação indisponível sem Supabase.' as const };
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Sessão expirada. Entre novamente.' as const };
  const { data: allowed, error } = await supabase.rpc('has_permission', { p_permission: permission });
  if (error) return { error: `Erro ao verificar permissão: ${error.message}` as const };
  if (!allowed) return { error: 'Sem permissão para esta ação.' as const };
  return { supabase, user };
}

/** Convida um novo membro por e-mail (Supabase Auth Admin). Requer
 *  SUPABASE_SERVICE_ROLE_KEY só no servidor e permissão members.manage.
 *  O convidado nasce com perfil pendente/sem cargo até aprovação. */
export async function inviteMember(email: string, fullName: string) {
  const gate = await requirePermission('members.manage');
  if ('error' in gate) return { ok: false as const, message: gate.error };
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!serviceKey || !url) {
    // Nome da variável fica no log do servidor, não na tela.
    console.error('inviteMember: SUPABASE_SERVICE_ROLE_KEY ou NEXT_PUBLIC_SUPABASE_URL não configurada.');
    return {
      ok: false as const,
      message:
        'Convite por e-mail não configurado no servidor. Configure a chave de serviço ' +
        'na Vercel ou convide pelo painel do Supabase (Authentication → Users → Invite).',
    };
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName },
  });
  if (error) return { ok: false as const, message: error.message };
  // userId permite ao cadastro/importação gravar cargos e categorias do novo
  // membro (RLS continua decidindo cada escrita). Sem perfil até aprovação.
  return {
    ok: true as const,
    userId: data.user?.id ?? '',
    message: `Convite enviado para ${email}. Novo membro aguarda aprovação na Administração.`,
  };
}

/** Movimentação de estoque via RPC transacional, com permissão conferida no
 *  servidor antes (a RPC também confere e impede saldo negativo). */
export async function inventoryMoveServer(
  itemId: string,
  type: 'entrada' | 'retirada' | 'devolucao' | 'reserva' | 'ajuste',
  quantity: number,
  reason?: string,
) {
  const permission: Permission = type === 'ajuste' ? 'inventory.adjust' : 'inventory.move';
  const gate = await requirePermission(permission);
  if ('error' in gate) return { ok: false, message: gate.error };
  const { error } = await gate.supabase.rpc('inventory_move', {
    p_item_id: itemId, p_type: type, p_quantity: quantity, p_reason: reason ?? null,
  });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: 'Movimentação registrada.' };
}

/** Conclui uma tarefa pelo servidor (tasks.manage). A regra de bloqueio por
 *  dependência/marco é repetida pelo trigger da migration 0006: tarefa
 *  bloqueada retorna erro do banco, nunca conclui em silêncio. */
export async function completeTaskServer(taskId: string) {
  const gate = await requirePermission('tasks.manage');
  if ('error' in gate) return { ok: false, message: gate.error };
  const { error } = await gate.supabase
    .from('tasks')
    .update({ status: 'concluido', completed_at: new Date().toISOString() })
    .eq('id', taskId);
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: 'Tarefa concluída.' };
}

/** Apoia (ou retira o apoio de) uma ideia do Repositório de Ideias como o
 *  usuário da sessão. Exige knowledge.view; a RLS da 0006 garante que o
 *  voto é sempre do próprio usuário (user_id = auth.uid()). */
export async function toggleIdeaVoteServer(ideaId: string) {
  const gate = await requirePermission('knowledge.view');
  if ('error' in gate) return { ok: false, message: gate.error };
  const { data: existing, error: readError } = await gate.supabase
    .from('idea_votes')
    .select('id')
    .eq('idea_id', ideaId)
    .eq('user_id', gate.user.id)
    .maybeSingle();
  if (readError) return { ok: false, message: readError.message };
  if (existing) {
    const { error } = await gate.supabase.from('idea_votes').delete().eq('id', existing.id);
    if (error) return { ok: false, message: error.message };
    return { ok: true, message: 'Apoio retirado.' };
  }
  const { error } = await gate.supabase
    .from('idea_votes')
    .insert({ idea_id: ideaId, user_id: gate.user.id });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: 'Você apoiou esta ideia.' };
}

/** Adota uma ideia do RIC como o usuário da sessão (Nome e Sobrenome, Cargo,
 *  Nº do RIC). Exige knowledge.view; a RPC adopt_idea (migration 0007)
 *  confere membro ativo, registra adotante/data e move para Desenvolvimento. */
export async function adoptIdeaServer(ideaId: string, adopterName: string, adopterRole: string) {
  const gate = await requirePermission('knowledge.view');
  if ('error' in gate) return { ok: false, message: gate.error };
  const { error } = await gate.supabase.rpc('adopt_idea', {
    p_idea_id: ideaId, p_adopter_name: adopterName, p_adopter_role: adopterRole,
  });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: 'Ideia adotada: agora está em Desenvolvimento.' };
}
