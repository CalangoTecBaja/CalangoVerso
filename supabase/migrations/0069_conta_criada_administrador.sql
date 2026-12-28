-- Conta criada por administrador (2026-12-28): quem tem o selo
-- tecnico cria a conta de um novo usuario pelo servidor, com os dados
-- que ja tiver em maos. O perfil nasce aprovado pelo administrador
-- que criou, com cargo inicial Trainee, sem selo e com ficha
-- incompleta declarada: a propria pessoa finaliza depois, com as
-- regras atuais de campos obrigatorios. A senha padrao inicial vive
-- so no provedor de autenticacao, nunca em tabela, log ou auditoria;
-- aqui fica so a obrigacao de trocar no primeiro acesso.
--
-- Aditiva e idempotente. Rodar depois da 0068 e antes do deploy do
-- codigo desta onda. Sem permissao nova: criar conta exige o selo
-- (admin.access, fonte unica em system_admins) conferido no servidor
-- e de novo na RPC. A RPC de criacao so executa com service_role,
-- chamado pela server action depois de conferir a sessao do selo.

alter table public.profiles
  add column if not exists must_change_password boolean not null default false,
  add column if not exists account_created_by uuid
    references public.profiles (id) on delete set null,
  add column if not exists account_created_at timestamptz;

comment on column public.profiles.must_change_password is
  'Conta criada por administrador (0069): true ate a pessoa trocar a '
  'senha padrao inicial no primeiro acesso. Sem select direto para '
  'authenticated: quem ainda nao trocou nao aparece no diretorio; a '
  'propria sessao le pela RPC own_must_change_password. Com true, '
  'has_permission devolve false para tudo.';
comment on column public.profiles.account_created_by is
  'Administrador (selo) que criou a conta (0069). Null em conta que '
  'nasceu pelo cadastro ou convite comum. Auditoria sem senha.';
comment on column public.profiles.account_created_at is
  'Quando a conta foi criada pelo administrador (0069).';

-- A propria sessao pergunta se precisa trocar a senha. Security
-- definer porque a coluna nao tem grant de select: a resposta e so
-- sobre quem pergunta, nunca sobre terceiro.
create or replace function public.own_must_change_password()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.must_change_password
    from public.profiles p
    where p.id = auth.uid() and p.status = 'ativo'
  ), false);
$$;

revoke execute on function public.own_must_change_password()
  from public, anon;
grant execute on function public.own_must_change_password()
  to authenticated;

comment on function public.own_must_change_password() is
  'Primeiro acesso (0069): true quando a conta da sessao foi criada '
  'por administrador e ainda nao trocou a senha padrao inicial.';

-- Cerca das colunas da conta criada: sessao autenticada comum nunca
-- altera a obrigacao de troca nem a autoria da criacao, nem na
-- propria ficha. Quem muda e o servidor (service_role, sem
-- auth.uid) depois da troca de senha conferida, ou a RPC de criacao.
create or replace function public.guard_account_created_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null
     and (new.must_change_password is distinct from old.must_change_password
          or new.account_created_by is distinct from old.account_created_by
          or new.account_created_at is distinct from old.account_created_at) then
    raise exception 'A obrigacao de trocar a senha inicial so sai pela troca de senha.';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_account_created_columns()
  from public, anon, authenticated;

drop trigger if exists profiles_account_created_guard on public.profiles;
create trigger profiles_account_created_guard
  before update on public.profiles
  for each row execute function public.guard_account_created_columns();

-- Com a senha padrao ainda vigente, nenhuma permissao vale: a conta
-- existe e esta aprovada, mas nao usa o sistema antes de trocar.
-- Copia da definicao da 0047 com a cerca nova.
create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and not p.must_change_password and (
      case
        when p_permission in ('admin.access', 'settings.manage')
          then public.is_system_admin(p.id)
        when p_permission in ('finance.view', 'finance.manage')
          then public.finance_full_access(p.id)
        else exists (
          select 1
          from public.user_roles ur
          join public.role_permissions rp on rp.role_id = ur.role_id
          join public.permissions perm on perm.id = rp.permission_id
          where ur.user_id = p.id and perm.slug = p_permission
        )
      end
    )
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

revoke execute on function public.has_permission(text) from anon;
grant execute on function public.has_permission(text) to authenticated;

comment on function public.has_permission(text) is
  'Permissao da sessao (0047 + 0069): admin.access/settings.manage '
  'derivam so do selo tecnico; finance.view/finance.manage derivam '
  'so de Capitania, Vice-capitania ou lideranca do nucleo '
  'Financeiro; as demais vem da matriz cargo x permissao. Conta '
  'criada por administrador ainda com a senha padrao inicial '
  '(must_change_password) nao tem permissao nenhuma ate trocar.';

create or replace function public.ai_user_has_permission(
  p_user uuid, p_permission text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and not p.must_change_password and (
      case
        when p_permission in ('admin.access', 'settings.manage')
          then public.is_system_admin(p.id)
        when p_permission in ('finance.view', 'finance.manage')
          then public.finance_full_access(p.id)
        else exists (
          select 1
          from public.user_roles ur
          join public.role_permissions rp on rp.role_id = ur.role_id
          join public.permissions perm on perm.id = rp.permission_id
          where ur.user_id = p.id and perm.slug = p_permission
        )
      end
    )
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.ai_user_has_permission(uuid, text)
  from anon, authenticated, public;
grant execute on function public.ai_user_has_permission(uuid, text)
  to service_role;

comment on function public.ai_user_has_permission(uuid, text) is
  'Mesma cerca de has_permission para um usuario nomeado (uso do '
  'CalangoGPT no servidor). Conta ainda com a senha padrao inicial '
  'nao tem permissao nenhuma (0069).';

-- Criacao do perfil da conta nova. So service_role executa: a server
-- action confere o selo na sessao, cria o usuario no provedor de
-- autenticacao com a senha padrao e chama esta RPC com o ator. A RPC
-- confere o selo de novo, cria perfil ativo aprovado pelo
-- administrador, cargo inicial Trainee, sem selo, dados parciais
-- institucionais e auditoria sem senha. Dado sensivel (documentos,
-- saude, emergencia) nao entra aqui: quem completa e a pessoa.
create or replace function public.admin_create_member_profile(
  p_user_id uuid,
  p_actor_id uuid,
  p_full_name text,
  p_email text,
  p_display_name text default null,
  p_course text default null,
  p_phone text default null,
  p_subsystem_id uuid default null,
  p_entry_date date default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role_id uuid;
begin
  if not public.is_system_admin(p_actor_id) then
    raise exception 'So quem tem o selo de administrador cria conta para novo usuario.';
  end if;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'Informe o nome da pessoa.';
  end if;
  if coalesce(trim(p_email), '') = '' then
    raise exception 'Informe o e-mail de login da pessoa.';
  end if;
  if exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Esta conta ja tem perfil.';
  end if;
  if p_subsystem_id is not null
     and not exists (select 1 from public.subsystems where id = p_subsystem_id) then
    raise exception 'Subsistema invalido.';
  end if;

  select id into v_role_id from public.roles where slug = 'trainee';
  if v_role_id is null then
    raise exception 'Cargo inicial Trainee nao encontrado.';
  end if;

  insert into public.profiles (
    id, full_name, display_name, email, status, course, phone,
    primary_subsystem_id, entry_date,
    must_change_password, account_created_by, account_created_at
  ) values (
    p_user_id, trim(p_full_name),
    nullif(trim(coalesce(p_display_name, '')), ''),
    trim(p_email), 'ativo',
    nullif(trim(coalesce(p_course, '')), ''),
    nullif(trim(coalesce(p_phone, '')), ''),
    p_subsystem_id, p_entry_date,
    true, p_actor_id, now()
  );

  insert into public.user_roles (user_id, role_id, granted_by)
  values (p_user_id, v_role_id, p_actor_id)
  on conflict do nothing;

  if p_subsystem_id is not null then
    insert into public.subsystem_members (user_id, subsystem_id, is_primary)
    values (p_user_id, p_subsystem_id, true)
    on conflict (user_id, subsystem_id) do update set is_primary = true;
  end if;

  -- A conta nasceu aprovada pelo administrador: sai da fila de
  -- cadastro pendente que o trigger de novo usuario criou.
  delete from public.pending_registrations where id = p_user_id;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (
    p_actor_id, 'profiles', p_user_id::text, 'conta_criada_administrador',
    jsonb_build_object(
      'cargo_inicial', 'trainee',
      'aprovado_pelo_administrador', true,
      'ficha', 'incompleta',
      'troca_de_senha_obrigatoria', true
    )
  );

  return p_user_id;
end;
$$;

revoke execute on function public.admin_create_member_profile(
  uuid, uuid, text, text, text, text, text, uuid, date)
  from public, anon, authenticated;
grant execute on function public.admin_create_member_profile(
  uuid, uuid, text, text, text, text, text, uuid, date)
  to service_role;

comment on function public.admin_create_member_profile(
  uuid, uuid, text, text, text, text, text, uuid, date) is
  'Conta criada por administrador (0069): so service_role, chamado '
  'pela server action apos conferir o selo na sessao. Perfil ativo '
  'aprovado pelo administrador, cargo inicial Trainee, sem selo, '
  'ficha incompleta declarada e troca de senha obrigatoria. '
  'Auditoria de quem criou, sem senha.';
