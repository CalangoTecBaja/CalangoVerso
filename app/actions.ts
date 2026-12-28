'use server';

import { createClient } from '@supabase/supabase-js';
import { getSupabaseServerClient } from '@/lib/supabase/server';
import { exactlyOneAffected } from '@/lib/escritas-seguras';
import {
  SENHA_PADRAO_INICIAL, mensagemErroCriacaoConta,
  validarDadosContaCriada, validarNovaSenha,
  type DadosContaCriada,
} from '@/lib/conta-criada';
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
  if (error) {
    // Detalhe interno fica no log do servidor, nunca na tela.
    console.error(`requirePermission(${permission}): ${error.message}`);
    return { error: 'Erro ao verificar permissão. Tente de novo.' as const };
  }
  if (!allowed) return { error: 'Sem permissão para esta ação.' as const };
  return { supabase, user };
}

/**
 * Erro do convite traduzido, sem detalhe interno nem segredo. Sem
 * SMTP próprio, o mailer embutido do Supabase envia no máximo 2
 * e-mails por hora no projeto todo: o limite é declarado quando é
 * ele que barra, com o caminho alternativo honesto.
 */
function inviteErrorMessage(error: { code?: string; message?: string }): string {
  const code = error.code ?? '';
  const raw = (error.message ?? '').toLowerCase();
  if (
    code.includes('rate_limit')
    || raw.includes('rate limit')
    || raw.includes('too many requests')
  ) {
    return 'Limite de e-mails atingido. Sem SMTP próprio, o mailer embutido envia no máximo 2 e-mails por hora no projeto todo. Aguarde e tente de novo, ou peça para a pessoa se cadastrar pela tela de cadastro e aprove em Administração.';
  }
  if (
    code === 'user_already_exists'
    || code === 'email_exists'
    || raw.includes('already registered')
    || raw.includes('already exists')
  ) {
    return 'Este e-mail já tem conta ou convite pendente. Confira a fila de aprovação em Administração.';
  }
  if (
    code === 'email_address_invalid'
    || code === 'validation_failed'
    || raw.includes('invalid email')
    || raw.includes('unable to validate email')
  ) {
    return 'Informe um e-mail válido para o convite.';
  }
  if (
    raw.includes('fetch')
    || raw.includes('network')
    || raw.includes('failed to load')
  ) {
    return 'Sem conexão com o servidor de autenticação. Tente de novo em alguns minutos.';
  }
  return 'Não foi possível enviar o convite agora. Tente de novo em alguns minutos.';
}

/** Convida um novo membro por e-mail (Supabase Auth Admin). Requer
 *  SUPABASE_SERVICE_ROLE_KEY só no servidor e permissão members.manage.
 *  O convidado nasce com perfil pendente/sem cargo até aprovação. */
export async function inviteMember(email: string, fullName: string) {
  const gate = await requirePermission('members.manage');
  if ('error' in gate) return { ok: false as const, message: gate.error };
  if (!fullName.trim()) {
    return { ok: false as const, message: 'Informe o nome da pessoa convidada.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return { ok: false as const, message: 'Informe um e-mail válido para o convite.' };
  }
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!serviceKey || !url) {
    // Nome da variável fica no log do servidor, não na tela.
    console.error('inviteMember: SUPABASE_SERVICE_ROLE_KEY ou NEXT_PUBLIC_SUPABASE_URL não configurada.');
    return {
      ok: false as const,
      message:
        'Convite por e-mail não configurado no servidor. Peça para a pessoa ' +
        'se cadastrar pela tela de cadastro e aprove em Administração, ou ' +
        'fale com quem administra o sistema.',
    };
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  let data: { user: { id: string } | null };
  try {
    const result = await admin.auth.admin.inviteUserByEmail(email.trim(), {
      data: { full_name: fullName.trim() },
    });
    if (result.error) {
      // Código e mensagem crus só no log do servidor.
      console.error(
        `inviteMember: ${result.error.code ?? 'sem código'} ${result.error.message}`,
      );
      return { ok: false as const, message: inviteErrorMessage(result.error) };
    }
    data = result.data;
  } catch {
    return {
      ok: false as const,
      message: 'Sem conexão com o servidor de autenticação. Tente de novo em alguns minutos.',
    };
  }
  // Sem perfil até a aprovação: cargo e subsistema nascem na aprovação
  // (Administração) e categorias depois que a pessoa entrar. O convite
  // não grava nada disso contra um perfil que ainda não existe.
  return {
    ok: true as const,
    userId: data.user?.id ?? '',
    message: `Convite enviado para ${email.trim()}. Quem aceita entra na fila de aprovação em Administração. O perfil só nasce após a aprovação.`,
  };
}

/** Movimentação de estoque via RPC transacional, com permissão conferida no
 *  servidor antes (a RPC também confere e impede saldo negativo). */
export async function inventoryMoveServer(
  itemId: string,
  type: 'entrada' | 'retirada' | 'devolucao' | 'ajuste',
  quantity: number,
  reason?: string,
) {
  const permission: Permission = type === 'ajuste' ? 'inventory.adjust' : 'inventory.move';
  const gate = await requirePermission(permission);
  if ('error' in gate) return { ok: false, message: gate.error };
  const { error } = await gate.supabase.rpc('inventory_move', {
    p_item_id: itemId, p_type: type, p_quantity: quantity,
    p_reason: reason ?? null,
    // Chave por envio (0030): retry não duplica a movimentação.
    p_idempotency_key: crypto.randomUUID(),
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
  const { data: rows, error } = await gate.supabase
    .from('tasks')
    .update({ status: 'concluido', completed_at: new Date().toISOString() })
    .eq('id', taskId)
    .select('id');
  if (error) return { ok: false, message: error.message };
  // RLS sem linha afetada não é sucesso: exige exatamente 1.
  const zeroError = exactlyOneAffected(rows, 'salvar');
  if (zeroError) return { ok: false, message: zeroError };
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
    const { data: rows, error } = await gate.supabase
      .from('idea_votes').delete().eq('id', existing.id).select('id');
    if (error) return { ok: false, message: error.message };
    const zeroError = exactlyOneAffected(rows, 'excluir');
    if (zeroError) return { ok: false, message: zeroError };
    return { ok: true, message: 'Apoio retirado.' };
  }
  const { data: rows, error } = await gate.supabase
    .from('idea_votes')
    .insert({ idea_id: ideaId, user_id: gate.user.id })
    .select('id');
  if (error) return { ok: false, message: error.message };
  const zeroError = exactlyOneAffected(rows, 'salvar');
  if (zeroError) return { ok: false, message: zeroError };
  return { ok: true, message: 'Você apoiou esta ideia.' };
}

/** Adota uma ideia do RIC como o usuário da sessão (Nome e Sobrenome, Cargo,
 *  Nº do RIC). Exige knowledge.view; a RPC adopt_idea (migration 0058)
 *  vincula o adotante ao membro da sessão e move para Desenvolvimento.
 *  Nome e cargo dos parâmetros são só compatibilidade. */
export async function adoptIdeaServer(ideaId: string, adopterName: string, adopterRole: string) {
  const gate = await requirePermission('knowledge.view');
  if ('error' in gate) return { ok: false, message: gate.error };
  const { error } = await gate.supabase.rpc('adopt_idea', {
    p_idea_id: ideaId, p_adopter_name: adopterName, p_adopter_role: adopterRole,
  });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: 'Ideia adotada: agora está em Desenvolvimento.' };
}

/** Cliente administrativo do servidor. A chave de serviço nunca vai
 *  ao navegador: só server action lê a variável de ambiente. */
function serviceClient() {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!serviceKey || !url) return null;
  return createClient(url, serviceKey, { auth: { persistSession: false } });
}

/** Cria conta para um novo usuário (0069). Só quem tem o selo de
 *  administrador, conferido na sessão do servidor e de novo na RPC.
 *  A conta nasce aprovada pelo administrador, cargo inicial Trainee,
 *  sem selo, ficha incompleta com os dados parciais informados e
 *  senha padrão inicial no provedor de autenticação, com troca
 *  obrigatória no primeiro acesso. A senha nunca é gravada em
 *  tabela, log ou auditoria. */
export async function createMemberAccount(dados: DadosContaCriada) {
  const gate = await requirePermission('admin.access');
  if ('error' in gate) {
    return {
      ok: false as const,
      message: gate.error === 'Sem permissão para esta ação.'
        ? 'Só quem tem o selo de administrador cria conta para novo usuário.'
        : gate.error,
    };
  }
  const invalido = validarDadosContaCriada(dados);
  if (invalido) return { ok: false as const, message: invalido };
  const admin = serviceClient();
  if (!admin) {
    console.error('createMemberAccount: SUPABASE_SERVICE_ROLE_KEY ou NEXT_PUBLIC_SUPABASE_URL não configurada.');
    return {
      ok: false as const,
      message: 'Criação de conta não configurada no servidor. Fale com quem administra o sistema.',
    };
  }
  const email = dados.email.trim().toLowerCase();
  let userId = '';
  try {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: SENHA_PADRAO_INICIAL,
      email_confirm: true,
      user_metadata: { full_name: dados.fullName.trim() },
    });
    if (error || !data.user) {
      if (error) {
        console.error(`createMemberAccount: ${error.code ?? 'sem código'} ${error.message}`);
      }
      return {
        ok: false as const,
        message: mensagemErroCriacaoConta(error ?? {}),
      };
    }
    userId = data.user.id;
  } catch {
    return {
      ok: false as const,
      message: 'Sem conexão com o servidor de autenticação. Tente de novo em alguns minutos.',
    };
  }
  const { error: rpcError } = await admin.rpc('admin_create_member_profile', {
    p_user_id: userId,
    p_actor_id: gate.user.id,
    p_full_name: dados.fullName.trim(),
    p_email: email,
    p_display_name: dados.displayName?.trim() || null,
    p_course: dados.course || null,
    p_phone: dados.phone?.trim() || null,
    p_subsystem_id: dados.subsystemId || null,
    p_entry_date: dados.entryDate || null,
  });
  if (rpcError) {
    // Sem perfil, a conta de autenticação recém-criada não fica órfã
    // com senha padrão conhecida: apaga e declara a falha.
    console.error(`createMemberAccount RPC: ${rpcError.message}`);
    await admin.auth.admin.deleteUser(userId).catch(() => undefined);
    return { ok: false as const, message: mensagemErroCriacaoConta(rpcError) };
  }
  return {
    ok: true as const,
    userId,
    message: `Conta criada para ${dados.fullName.trim()} como Trainee, aprovada por você e com ficha incompleta. Passe o e-mail de login e a senha padrão inicial para a pessoa: no primeiro acesso o sistema pede a troca da senha e depois ela completa a ficha no perfil.`,
  };
}

/** Troca a senha padrão inicial no primeiro acesso (0069). A troca
 *  acontece no provedor de autenticação com a sessão da própria
 *  pessoa; só depois o servidor limpa a obrigação no perfil. Sem a
 *  troca conferida, a obrigação não sai. */
export async function changeInitialPassword(
  newPassword: string,
  confirmPassword: string,
) {
  const supabase = await getSupabaseServerClient();
  if (!supabase) return { ok: false as const, message: 'Demo: ação indisponível sem Supabase.' };
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false as const, message: 'Sessão expirada. Entre novamente.' };
  const { data: mustChange, error: flagError } = await supabase
    .rpc('own_must_change_password');
  if (flagError) {
    console.error(`changeInitialPassword: ${flagError.message}`);
    return { ok: false as const, message: 'Erro ao conferir o primeiro acesso. Tente de novo.' };
  }
  if (!mustChange) {
    return { ok: true as const, message: 'Sua senha já foi trocada. Pode entrar.' };
  }
  const invalida = validarNovaSenha(newPassword);
  if (invalida) return { ok: false as const, message: invalida };
  if (newPassword !== confirmPassword) {
    return { ok: false as const, message: 'As senhas não conferem.' };
  }
  const admin = serviceClient();
  if (!admin) {
    console.error('changeInitialPassword: SUPABASE_SERVICE_ROLE_KEY ou NEXT_PUBLIC_SUPABASE_URL não configurada.');
    return {
      ok: false as const,
      message: 'Troca de senha não configurada no servidor. Fale com quem administra o sistema.',
    };
  }
  const { error: updateError } = await supabase.auth.updateUser({
    password: newPassword,
  });
  if (updateError) {
    console.error(`changeInitialPassword updateUser: ${updateError.code ?? 'sem código'} ${updateError.message}`);
    return {
      ok: false as const,
      message: 'Não foi possível trocar a senha agora. Tente de novo em alguns minutos.',
    };
  }
  const { data: rows, error: clearError } = await admin
    .from('profiles')
    .update({ must_change_password: false })
    .eq('id', user.id)
    .eq('must_change_password', true)
    .select('id');
  if (clearError || !rows || rows.length !== 1) {
    if (clearError) console.error(`changeInitialPassword limpar: ${clearError.message}`);
    return {
      ok: false as const,
      message: 'A senha foi trocada, mas a liberação do acesso falhou. Entre de novo e, se a tela voltar, fale com quem administra o sistema.',
    };
  }
  await admin.from('audit_logs').insert({
    actor_id: user.id,
    table_name: 'profiles',
    record_id: user.id,
    action: 'senha_inicial_trocada',
    details: { primeiro_acesso: true },
  });
  return {
    ok: true as const,
    message: 'Senha trocada. Agora complete sua ficha no perfil.',
  };
}
