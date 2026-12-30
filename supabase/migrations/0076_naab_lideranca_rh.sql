-- Calangoverso: 0076, lideranca de RH reconhecida no NAAB.
--
-- Defeito relatado por Marcelo em 2026-12-30: ele ajustou o proprio
-- perfil para Lider de Recursos Humanos para testar o NAAB e a tela
-- nao ofereceu publicar horarios. Causa: cargo Lider com nucleo
-- principal Recursos Humanos e a nomeacao separada de lideranca do
-- nucleo (nucleo_members.is_leader) eram duas fontes divergentes.
-- A ficha dizia Lider de RH, mas o NAAB so reconhecia is_leader.
--
-- Correcao na raiz, numa definicao so: lideranca atual de RH e
-- pessoa ativa, nao trainee, com vinculo de lideranca nomeada no
-- nucleo Recursos Humanos OU com cargo Lider e esse nucleo como
-- principal. Vinculo secundario nao basta. Capitania, Vice,
-- Gerente, Orientador e selo de administrador continuam fora sem
-- uma dessas duas condicoes, e a leitura segue so de quem enviou
-- e da lideranca atual de RH, na RLS e nas RPCs da 0055, que ja
-- chamam esta funcao para ler, responder, publicar e reservar.
--
-- Aditiva e idempotente. Aplicar antes do deploy do codigo.

create or replace function public.naab_is_rh_leader(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo'
      and not exists (
        select 1
        from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id and r.slug = 'trainee'
      )
      and exists (
        select 1
        from public.nucleo_members nm
        join public.gestao_nucleos gn on gn.id = nm.nucleo_id
        where nm.user_id = p.id
          and gn.slug = 'recursos-humanos'
          and gn.is_active
          and (
            nm.is_leader
            or (
              nm.is_primary
              and exists (
                select 1
                from public.user_roles ur
                join public.roles r on r.id = ur.role_id
                where ur.user_id = p.id
                  and r.slug = 'lider_subsistema'
              )
            )
          )
      )
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.naab_is_rh_leader(uuid)
  from public, anon;
grant execute on function public.naab_is_rh_leader(uuid)
  to authenticated, service_role;

comment on function public.naab_is_rh_leader(uuid) is
  'Lideranca atual de Recursos Humanos (0055, 0076): pessoa ativa, '
  'nao trainee, com is_leader no nucleo recursos-humanos ou cargo '
  'Lider com esse nucleo como principal. Vinculo secundario, outro '
  'cargo e selo de administrador nao entram.';
