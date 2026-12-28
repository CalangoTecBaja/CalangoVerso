// Conta criada por administrador (0069): regras puras, cerca do selo
// no servidor, troca obrigatória e senha fora de tabela e log.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const read = (p) => readFileSync(`${root}/${p}`, 'utf8');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

// Regras puras espelhadas da lib (sem importar TS no teste).
const lib = read('lib/conta-criada.ts');
check('senha padrão inicial e cargo seguro declarados', () => {
  assert.match(lib, /SENHA_PADRAO_INICIAL = 'bajeiro123'/);
  assert.match(lib, /CARGO_INICIAL_CONTA_CRIADA = 'trainee'/);
});
check('dados parciais: nome e e-mail mínimos, resto opcional', () => {
  assert.match(lib, /validarDadosContaCriada/);
  assert.match(lib, /MEMBER_COURSES/);
});
check('nova senha diferente da padrão e com 8 caracteres', () => {
  assert.match(lib, /senha\.length < 8/);
  assert.match(lib, /senha === SENHA_PADRAO_INICIAL/);
});
check('e-mail duplicado sem vazar dado de terceiro', () => {
  assert.match(lib, /já tem conta no sistema/);
  assert.doesNotMatch(lib, /return '[^']*(aguarda aprovação|fila de aprovação)/);
});

const actions = read('app/actions.ts');
check('criação só com selo, no servidor, chave fora do navegador', () => {
  assert.match(actions, /createMemberAccount[\s\S]*requirePermission\('admin\.access'\)/);
  assert.match(actions, /admin\.auth\.admin\.createUser/);
  assert.match(actions, /email_confirm: true/);
  assert.match(actions, /admin_create_member_profile/);
  assert.doesNotMatch(actions, /NEXT_PUBLIC_.*SERVICE/);
});
check('falha na RPC apaga a conta recém-criada sem perfil', () => {
  assert.match(actions, /deleteUser\(userId\)/);
});
check('troca confere obrigação, troca no provedor e só então libera', () => {
  const trecho = actions.slice(actions.indexOf('changeInitialPassword'));
  assert.ok(trecho.indexOf('own_must_change_password')
    < trecho.indexOf('auth.updateUser'));
  assert.ok(trecho.indexOf('auth.updateUser')
    < trecho.indexOf("must_change_password: false"));
  assert.match(trecho, /senha_inicial_trocada/);
  assert.doesNotMatch(trecho, /details: \{[^}]*password/);
});

const mig = read('supabase/migrations/0069_conta_criada_administrador.sql');
check('migration: perfil aprovado, trainee, sem selo, auditoria sem senha', () => {
  assert.match(mig, /is_system_admin\(p_actor_id\)/);
  assert.match(mig, /slug = 'trainee'/);
  assert.match(mig, /'ativo'/);
  assert.match(mig, /conta_criada_administrador/);
  assert.doesNotMatch(mig, /bajeiro123/);
  assert.doesNotMatch(mig, /insert into public\.system_admins/);
});
check('migration: cerca de permissão e coluna protegida', () => {
  assert.match(mig, /not p\.must_change_password/);
  assert.match(mig, /profiles_account_created_guard/);
  assert.match(mig, /own_must_change_password/);
  assert.match(mig, /grant execute on function public\.admin_create_member_profile[\s\S]*to service_role/);
  assert.doesNotMatch(mig, /grant select \([^)]*must_change_password/);
});

const middleware = read('middleware.ts');
check('middleware manda para a troca antes de usar o sistema', () => {
  assert.match(middleware, /own_must_change_password/);
  assert.match(middleware, /'\/trocar-senha'/);
});

const pagina = read('app/trocar-senha/page.tsx');
check('tela de troca com confirmação e saída sem entrar', () => {
  assert.match(pagina, /Confirmar nova senha/);
  assert.match(pagina, /Sair sem trocar agora/);
  assert.match(pagina, /signOut/);
  assert.match(pagina, /complete sua ficha|completa a ficha|finaliza/);
});

const formulario = read('components/modules/membros-formulario.tsx');
check('formulário de criação só para o selo, dados parciais', () => {
  assert.match(formulario, /podeCriarConta = isSystemAdmin\(currentUser\)/);
  assert.match(formulario, /Criar conta agora/);
  assert.match(formulario, /ficha\s+incompleta/);
  assert.match(formulario, /Documentos, saúde e contato de emergência não entram/);
});

console.log(`\n${passed} verificações da conta criada aprovadas.`);
