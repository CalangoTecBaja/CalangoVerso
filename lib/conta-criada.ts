// Conta criada por administrador (0069): regras puras da criação com
// dados parciais e da troca de senha do primeiro acesso. A senha
// padrão inicial é a combinada com a equipe e vive só no provedor de
// autenticação: aqui ela é constante de criação no servidor e texto
// de orientação para o administrador passar à pessoa, nunca gravada
// em tabela, log ou auditoria.

import { MEMBER_COURSES } from './members-validacao';

export const SENHA_PADRAO_INICIAL = 'bajeiro123';

/** Cargo inicial seguro da conta criada: promoção segue o fluxo
 *  atual de concessão de cargo, nunca nasce alto nem com selo. */
export const CARGO_INICIAL_CONTA_CRIADA = 'trainee' as const;

export interface DadosContaCriada {
  fullName: string;
  email: string;
  displayName?: string;
  course?: string;
  phone?: string;
  subsystemId?: string;
  entryDate?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Validação dos dados parciais: nome e e-mail são o mínimo para a
 *  conta existir; o resto é opcional e a pessoa completa na ficha.
 *  Curso, quando informado, é um dos nomes exatos da lista. */
export function validarDadosContaCriada(
  dados: DadosContaCriada,
): string | null {
  if (dados.fullName.trim().length < 3) {
    return 'Informe o nome completo da pessoa.';
  }
  if (!EMAIL_RE.test(dados.email.trim())) {
    return 'Informe um e-mail válido para o login.';
  }
  if (dados.course && !(MEMBER_COURSES as readonly string[]).includes(dados.course)) {
    return 'Selecione um curso da lista ou deixe em branco para a pessoa completar.';
  }
  if (dados.entryDate && !DATA_RE.test(dados.entryDate)) {
    return 'Informe a data de ingresso no formato ano, mês e dia ou deixe em branco.';
  }
  const digitos = (dados.phone ?? '').replace(/\D/g, '');
  if (digitos && (digitos.length < 10 || digitos.length > 13)) {
    return 'Confira o telefone ou deixe em branco para a pessoa completar.';
  }
  return null;
}

/** Nova senha do primeiro acesso: forte o bastante e diferente da
 *  padrão, senão a obrigação não sai. Confirmação conferida à parte
 *  na tela e de novo no servidor. */
export function validarNovaSenha(senha: string): string | null {
  if (senha.length < 8) return 'Use ao menos 8 caracteres.';
  if (senha === SENHA_PADRAO_INICIAL) {
    return 'A nova senha precisa ser diferente da senha padrão inicial.';
  }
  return null;
}

/** Erro de criação traduzido, sem vazar dado de terceiro: e-mail já
 *  existente vira mensagem clara e genérica, sem dizer quem é, qual
 *  o cargo ou se aguarda aprovação. */
export function mensagemErroCriacaoConta(error: {
  code?: string;
  message?: string;
}): string {
  const code = error.code ?? '';
  const raw = (error.message ?? '').toLowerCase();
  if (
    code === 'user_already_exists'
    || code === 'email_exists'
    || raw.includes('already registered')
    || raw.includes('already exists')
    || raw.includes('ja tem perfil')
    || raw.includes('já tem perfil')
  ) {
    return 'Este e-mail já tem conta no sistema. Confira o endereço ou peça para a pessoa entrar com a conta que já existe.';
  }
  if (
    code === 'email_address_invalid'
    || code === 'validation_failed'
    || raw.includes('invalid email')
    || raw.includes('unable to validate email')
  ) {
    return 'Informe um e-mail válido para o login.';
  }
  if (raw.includes('selo de administrador')) {
    return 'Só quem tem o selo de administrador cria conta para novo usuário.';
  }
  if (raw.includes('subsistema')) {
    return 'Subsistema inválido. Selecione um da lista ou deixe em branco.';
  }
  if (
    code.includes('rate_limit')
    || raw.includes('rate limit')
    || raw.includes('too many requests')
  ) {
    return 'Muitas criações em pouco tempo. Aguarde alguns minutos e tente de novo.';
  }
  if (
    raw.includes('fetch')
    || raw.includes('network')
    || raw.includes('failed to load')
  ) {
    return 'Sem conexão com o servidor de autenticação. Tente de novo em alguns minutos.';
  }
  return 'Não foi possível criar a conta agora. Tente de novo em alguns minutos.';
}
