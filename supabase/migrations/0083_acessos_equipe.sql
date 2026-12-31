-- Calangoverso: 0083, quem ja fez login no sistema.
--
-- Pedido de Marcelo (2026-12-31), ao enviar o link para a equipe:
-- um bloco na Administracao para visualizar quem ja entrou e quem
-- ainda nao entrou. O banco ja sabe: o provedor de autenticacao
-- guarda o ultimo login de cada conta em auth.users.last_sign_in_at,
-- fora do schema publico. Nenhuma tabela nova e nenhum registro de
-- acesso criado aqui: a RPC abaixo so le o que ja existe.
--
-- Quem le: quem abre a Administracao, Capitania e Vice-capitania
-- (members.approve) ou o selo tecnico (admin.access). A resposta
-- traz nome, situacao da conta, ultimo login e se a troca da senha
-- inicial ainda esta pendente. Sem e-mail de login, sem documento,
-- sem saude e sem emergencia: acompanhar a entrada da equipe nao
-- precisa de dado sensivel.
--
-- Entram contas ativas e cadastros aguardando aprovacao, que e o
-- universo de quem recebeu o link. Conta arquivada fica fora.
-- Conta criada por administrador que entrou mas nao trocou a senha
-- inicial aparece com ultimo login e troca pendente, separada de
-- quem nunca entrou.
--
-- Aditiva e idempotente: uma funcao nova, nada apagado ou
-- convertido. Rodar depois da 0082 e antes do deploy do codigo
-- desta onda.

create or replace function public.admin_member_logins()
returns table (
  member_id uuid,
  name text,
  account_state text,
  last_sign_in_at timestamptz,
  must_change_password boolean
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not (public.has_permission('members.approve')
          or public.has_permission('admin.access')) then
    raise exception 'Sem permissao para ver os acessos da equipe.';
  end if;

  return query
  select p.id,
         coalesce(nullif(trim(p.display_name), ''),
                  nullif(trim(p.full_name), ''), 'Sem nome'),
         'ativo'::text,
         u.last_sign_in_at,
         p.must_change_password
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.status = 'ativo'
  union all
  select pr.id,
         coalesce(nullif(trim(pr.full_name), ''), 'Sem nome'),
         'aguardando_aprovacao'::text,
         u.last_sign_in_at,
         false
  from public.pending_registrations pr
  left join auth.users u on u.id = pr.id
  where not exists (
    select 1 from public.profiles p where p.id = pr.id
  )
  order by 4 desc nulls last, 2;
end;
$$;

comment on function public.admin_member_logins() is
  'Acessos da equipe (0083): nome, situacao da conta, ultimo login '
  'do provedor de autenticacao e troca da senha inicial pendente, '
  'para Capitania, Vice-capitania ou selo tecnico. Sem e-mail nem '
  'dado sensivel. Conta arquivada fora da lista.';

revoke execute on function public.admin_member_logins()
  from public, anon;
grant execute on function public.admin_member_logins()
  to authenticated;
